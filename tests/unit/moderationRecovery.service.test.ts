import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import { Types } from "mongoose"

import {
  clearModerationRecovery,
  findMessagesAwaitingRecovery,
  type RecentMessage,
} from "@/repositories/message.repository"

import {
  upsertBlockedMessage,
} from "@/repositories/blockedMessage.repository"

import {
  completeModeration,
  recoverPendingModeration,
} from "@/services/moderationRecovery.service"

vi.mock("@/repositories/message.repository", () => ({
  clearModerationRecovery: vi.fn(),
  findMessagesAwaitingRecovery: vi.fn(),
}))

vi.mock(
  "@/repositories/blockedMessage.repository",
  () => ({
    upsertBlockedMessage: vi.fn(),
  })
)

vi.mock("@/lib/logging/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    error: vi.fn(),
  }),
}))

const clearRecoveryMock = vi.mocked(
  clearModerationRecovery
)

const findPendingMock = vi.mocked(
  findMessagesAwaitingRecovery
)

const upsertBlockedMock = vi.mocked(
  upsertBlockedMessage
)

const MESSAGE_ID =
  "550e8400-e29b-41d4-a716-446655440000"

const TIMESTAMP = new Date(
  "2026-12-04T10:00:00.000Z"
)

const recoveryData = {
  highlightedText:
    '<span class="bg-warning">badword</span>',
  badWords: ["badword"],
  containsNumber: false,
  containsEmail: false,
  containsLink: false,
}

function createPendingMessage(
  overrides: Partial<RecentMessage> = {}
): RecentMessage {
  return {
    _id: new Types.ObjectId(),
    id: MESSAGE_ID,
    roomId: "T001__P001",
    senderId: "T001",
    senderName: "Test Tutor",
    type: "onetoone",
    text: "badword",
    files: [],
    status: "in moderation",
    sendStatus: "sent",
    receivedBy: ["T001"],
    readBy: ["T001"],
    dateTime: TIMESTAMP,
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    moderationRecovery: recoveryData,
    ...overrides,
  }
}

describe("Moderation recovery service", () => {
  beforeEach(() => {
    vi.resetAllMocks()

    findPendingMock.mockResolvedValue([])

    upsertBlockedMock.mockResolvedValue(undefined)

    clearRecoveryMock.mockResolvedValue(undefined)
  })

  describe("individual message recovery", () => {
    it("ignores messages without recovery data", async () => {
      const {
        moderationRecovery: _recovery,
        ...message
      } = createPendingMessage()

      await completeModeration(message)

      expect(upsertBlockedMock).not.toHaveBeenCalled()

      expect(clearRecoveryMock).not.toHaveBeenCalled()
    })

    it("creates the missing blocked message", async () => {
      const message = createPendingMessage()

      await completeModeration(message)

      expect(upsertBlockedMock).toHaveBeenCalledWith({
        id: MESSAGE_ID,
        roomId: "T001__P001",
        senderId: "T001",
        senderName: "Test Tutor",
        type: "onetoone",
        text: recoveryData.highlightedText,
        status: "in moderation",
        badWords: ["badword"],
        containsNumber: false,
        containsEmail: false,
        containsLink: false,
      })
    })

    it("clears recovery data after successful persistence", async () => {
      const message = createPendingMessage()

      await completeModeration(message)

      expect(clearRecoveryMock).toHaveBeenCalledWith(
        message._id.toString()
      )

      expect(
        upsertBlockedMock
      ).toHaveBeenCalledBefore(clearRecoveryMock)
    })

    it.each(["moderated", "blocked"])(
      "preserves an existing moderation decision: %s",
      async status => {
        const message = createPendingMessage({
          status,
        })

        await completeModeration(message)

        expect(
          upsertBlockedMock
        ).not.toHaveBeenCalled()

        expect(
          clearRecoveryMock
        ).toHaveBeenCalledWith(
          message._id.toString()
        )
      }
    )

    it.each([
      "id",
      "roomId",
      "type",
      "senderId",
      "senderName",
    ] as const)(
      "rejects invalid persisted field: %s",
      async field => {
        const message = createPendingMessage({
          [field]: "",
        })

        await expect(
          completeModeration(message)
        ).rejects.toMatchObject({
          code: "INTERNAL_ERROR",
        })

        expect(
          upsertBlockedMock
        ).not.toHaveBeenCalled()

        expect(
          clearRecoveryMock
        ).not.toHaveBeenCalled()
      }
    )

    it("retains recovery data when persistence fails", async () => {
      upsertBlockedMock.mockRejectedValue(
        new Error("Simulated database failure")
      )

      await expect(
        completeModeration(createPendingMessage())
      ).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
      })

      expect(clearRecoveryMock).not.toHaveBeenCalled()
    })

    it("returns a retryable error when cleanup fails", async () => {
      clearRecoveryMock.mockRejectedValue(
        new Error("Simulated cleanup failure")
      )

      await expect(
        completeModeration(createPendingMessage())
      ).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
      })

      expect(upsertBlockedMock).toHaveBeenCalledOnce()
    })
  })

  describe("batch recovery", () => {
    it("returns zero counts when no recovery is needed", async () => {
      const result = await recoverPendingModeration()

      expect(result).toEqual({
        processed: 0,
        recovered: 0,
        failed: 0,
      })

      expect(upsertBlockedMock).not.toHaveBeenCalled()

      expect(clearRecoveryMock).not.toHaveBeenCalled()
    })

    it("uses the default batch size of 100", async () => {
      await recoverPendingModeration()

      expect(findPendingMock).toHaveBeenCalledWith(100)
    })

    it("accepts a custom batch size", async () => {
      await recoverPendingModeration(25)

      expect(findPendingMock).toHaveBeenCalledWith(25)
    })

    it.each([1, 500])(
      "accepts the boundary batch size %s",
      async batchSize => {
        await recoverPendingModeration(batchSize)

        expect(findPendingMock).toHaveBeenCalledWith(
          batchSize
        )
      }
    )

    it.each([
      0,
      -1,
      501,
      1.5,
      NaN,
      Infinity,
    ])(
      "rejects invalid batch size %s",
      async batchSize => {
        await expect(
          recoverPendingModeration(batchSize)
        ).rejects.toMatchObject({
          code: "VALIDATION_ERROR",
        })

        expect(findPendingMock).not.toHaveBeenCalled()
      }
    )

    it("recovers a single pending message", async () => {
      const message = createPendingMessage()

      findPendingMock.mockResolvedValue([message])

      const result = await recoverPendingModeration()

      expect(result).toEqual({
        processed: 1,
        recovered: 1,
        failed: 0,
      })

      expect(clearRecoveryMock).toHaveBeenCalledWith(
        message._id.toString()
      )
    })

    it("recovers multiple pending messages", async () => {
      const messages = Array.from(
        { length: 3 },
        () => createPendingMessage()
      )

      findPendingMock.mockResolvedValue(messages)

      const result = await recoverPendingModeration()

      expect(result).toEqual({
        processed: 3,
        recovered: 3,
        failed: 0,
      })

      expect(upsertBlockedMock).toHaveBeenCalledTimes(3)

      expect(clearRecoveryMock).toHaveBeenCalledTimes(3)
    })

    it("continues processing after an individual failure", async () => {
      const first = createPendingMessage()

      const second = createPendingMessage()

      const third = createPendingMessage()

      findPendingMock.mockResolvedValue([
        first,
        second,
        third,
      ])

      upsertBlockedMock.mockRejectedValueOnce(
        new Error("Simulated persistence failure")
      )

      const result = await recoverPendingModeration()

      expect(result).toEqual({
        processed: 3,
        recovered: 2,
        failed: 1,
      })

      expect(upsertBlockedMock).toHaveBeenCalledTimes(3)

      expect(clearRecoveryMock).not.toHaveBeenCalledWith(
        first._id.toString()
      )

      expect(clearRecoveryMock).toHaveBeenCalledWith(
        second._id.toString()
      )

      expect(clearRecoveryMock).toHaveBeenCalledWith(
        third._id.toString()
      )
    })

    it("counts cleanup failures correctly", async () => {
      findPendingMock.mockResolvedValue([
        createPendingMessage(),
      ])

      clearRecoveryMock.mockRejectedValueOnce(
        new Error("Simulated cleanup failure")
      )

      const result = await recoverPendingModeration()

      expect(result).toEqual({
        processed: 1,
        recovered: 0,
        failed: 1,
      })
    })

    it("handles a mixture of pending and moderated messages", async () => {
      findPendingMock.mockResolvedValue([
        createPendingMessage(),
        createPendingMessage({
          status: "moderated",
        }),
        createPendingMessage({
          status: "blocked",
        }),
      ])

      const result = await recoverPendingModeration()

      expect(result).toEqual({
        processed: 3,
        recovered: 3,
        failed: 0,
      })

      expect(upsertBlockedMock).toHaveBeenCalledOnce()

      expect(clearRecoveryMock).toHaveBeenCalledTimes(3)
    })

    it("propagates failures when querying pending messages", async () => {
      findPendingMock.mockRejectedValue(
        new Error("Database unavailable")
      )

      await expect(
        recoverPendingModeration()
      ).rejects.toThrow("Database unavailable")

      expect(upsertBlockedMock).not.toHaveBeenCalled()

      expect(clearRecoveryMock).not.toHaveBeenCalled()
    })
  })
})
