import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import {
  connectToDatabase,
} from "@/lib/db/mongodb"

import {
  BlockedMessageModel,
} from "@/models/blockedMessage.model"

import {
  upsertBlockedMessage,
} from "@/repositories/blockedMessage.repository"

import type {
  NewBlockedMessageData,
} from "@/types/blockedMessage.types"

vi.mock("@/lib/db/mongodb", () => ({
  connectToDatabase: vi.fn(),
}))

vi.mock("@/models/blockedMessage.model", () => ({
  BlockedMessageModel: {
    updateOne: vi.fn(),
    exists: vi.fn(),
  },
}))

const connectMock = vi.mocked(connectToDatabase)

const updateOneMock = vi.mocked(
  BlockedMessageModel.updateOne
)

const existsMock = vi.mocked(
  BlockedMessageModel.exists
)

const updateExecMock = vi.fn()

const existsExecMock = vi.fn()

const data: NewBlockedMessageData = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  roomId: "T001__P001",
  senderId: "T001",
  senderName: "Test Tutor",
  type: "onetoone",
  text: '<span class="bg-warning">badword</span>',
  status: "in moderation",
  badWords: ["badword"],
  containsNumber: false,
  containsEmail: false,
  containsLink: false,
}

const duplicateIdError = {
  code: 11000,
  keyPattern: {
    id: 1,
  },
}

const expectedFilter = {
  id: data.id,
  roomId: data.roomId,
  senderId: data.senderId,
}

describe("Blocked message repository", () => {
  beforeEach(() => {
    vi.resetAllMocks()

    updateExecMock.mockResolvedValue({
      acknowledged: true,
      matchedCount: 0,
      modifiedCount: 0,
      upsertedCount: 1,
    })

    existsExecMock.mockResolvedValue(null)

    updateOneMock.mockReturnValue({
      exec: updateExecMock,
    } as unknown as ReturnType<
      typeof BlockedMessageModel.updateOne
    >)

    existsMock.mockReturnValue({
      exec: existsExecMock,
    } as unknown as ReturnType<
      typeof BlockedMessageModel.exists
    >)
  })

  describe("normal persistence", () => {
    it("connects to MongoDB", async () => {
      await upsertBlockedMessage(data)

      expect(connectMock).toHaveBeenCalledOnce()

      expect(
        connectMock
      ).toHaveBeenCalledBefore(updateOneMock)
    })

    it("matches the message ID, room and sender", async () => {
      await upsertBlockedMessage(data)

      expect(updateOneMock).toHaveBeenCalledWith(
        expectedFilter,
        expect.any(Object),
        expect.any(Object)
      )
    })

    it("uses insert-only updates", async () => {
      await upsertBlockedMessage(data)

      expect(updateOneMock).toHaveBeenCalledWith(
        expectedFilter,
        {
          $setOnInsert: {
            ...data,
            createdAt: expect.any(Date),
            updatedAt: expect.any(Date),
          },
        },
        {
          upsert: true,
          timestamps: false,
          runValidators: true,
        }
      )
    })

    it("does not overwrite existing moderation decisions", async () => {
      await upsertBlockedMessage(data)

      const calls = updateOneMock.mock.calls as unknown[][]

      const update = calls[0]?.[1]

      expect(update).toBeDefined()

      expect(update).not.toHaveProperty("$set")

      expect(update).toHaveProperty("$setOnInsert")
    })

    it("does not perform an additional lookup after success", async () => {
      await upsertBlockedMessage(data)

      expect(existsMock).not.toHaveBeenCalled()
    })
  })

  describe("concurrent upsert handling", () => {
    it("accepts a matching record inserted concurrently", async () => {
      updateExecMock.mockRejectedValueOnce(
        duplicateIdError
      )

      existsExecMock.mockResolvedValueOnce({
        _id: "existing-record",
      })

      await expect(
        upsertBlockedMessage(data)
      ).resolves.toBeUndefined()

      expect(existsMock).toHaveBeenCalledWith(
        expectedFilter
      )
    })

    it("rejects a conflicting duplicate identifier", async () => {
      updateExecMock.mockRejectedValueOnce(
        duplicateIdError
      )

      existsExecMock.mockResolvedValueOnce(null)

      await expect(
        upsertBlockedMessage(data)
      ).rejects.toBe(duplicateIdError)

      expect(existsMock).toHaveBeenCalledWith(
        expectedFilter
      )
    })

    it("propagates a failed duplicate verification query", async () => {
      const error = new Error(
        "Database unavailable"
      )

      updateExecMock.mockRejectedValueOnce(
        duplicateIdError
      )

      existsExecMock.mockRejectedValueOnce(error)

      await expect(
        upsertBlockedMessage(data)
      ).rejects.toBe(error)
    })
  })

  describe("unexpected database errors", () => {
    it("propagates ordinary database errors", async () => {
      const error = new Error(
        "Database unavailable"
      )

      updateExecMock.mockRejectedValueOnce(error)

      await expect(
        upsertBlockedMessage(data)
      ).rejects.toBe(error)

      expect(existsMock).not.toHaveBeenCalled()
    })

    it("propagates duplicate errors for other indexes", async () => {
      const error = {
        code: 11000,
        keyPattern: {
          roomId: 1,
        },
      }

      updateExecMock.mockRejectedValueOnce(error)

      await expect(
        upsertBlockedMessage(data)
      ).rejects.toBe(error)

      expect(existsMock).not.toHaveBeenCalled()
    })

    it("propagates duplicate errors without a key pattern", async () => {
      const error = {
        code: 11000,
      }

      updateExecMock.mockRejectedValueOnce(error)

      await expect(
        upsertBlockedMessage(data)
      ).rejects.toBe(error)

      expect(existsMock).not.toHaveBeenCalled()
    })

    it("propagates errors with a different error code", async () => {
      const error = {
        code: 12345,
        keyPattern: {
          id: 1,
        },
      }

      updateExecMock.mockRejectedValueOnce(error)

      await expect(
        upsertBlockedMessage(data)
      ).rejects.toBe(error)

      expect(existsMock).not.toHaveBeenCalled()
    })

    it("does not attempt persistence if connection fails", async () => {
      const error = new Error(
        "Connection unavailable"
      )

      connectMock.mockRejectedValueOnce(error)

      await expect(
        upsertBlockedMessage(data)
      ).rejects.toBe(error)

      expect(updateOneMock).not.toHaveBeenCalled()

      expect(existsMock).not.toHaveBeenCalled()
    })
  })
})
