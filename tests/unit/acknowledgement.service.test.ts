import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import {
  acknowledgeUserMessages,
} from "@/services/acknowledgement.service"

import {
  findAcknowledgementTargets,
  acknowledgeMessages,
} from "@/repositories/acknowledgement.repository"

import {
  authoriseRooms,
} from "@/services/roomAuthorisation.service"

import { AppError } from "@/lib/errors/appError"

import type {
  AuthenticatedUser,
} from "@/types/auth.types"

vi.mock(
  "@/repositories/acknowledgement.repository",
  () => ({
    findAcknowledgementTargets: vi.fn(),
    acknowledgeMessages: vi.fn(),
  })
)

vi.mock(
  "@/services/roomAuthorisation.service",
  () => ({
    authoriseRooms: vi.fn(),
  })
)

const mockFindTargets = vi.mocked(
  findAcknowledgementTargets
)

const mockAcknowledge = vi.mocked(
  acknowledgeMessages
)

const mockAuthoriseRooms = vi.mocked(
  authoriseRooms
)

const messageId1 = "674823abc123456789012345"
const messageId2 = "674823abc123456789012346"
const messageId3 = "674823abc123456789012347"

const roomId1 = "T001__P001"
const roomId2 = "T001__PL001"

const user: AuthenticatedUser = {
  id: "T001",
  firstName: "Test",
  lastName: "Tutor",
  type: "Tutor",
}

const pupil: AuthenticatedUser = {
  id: "P001",
  firstName: "Test",
  lastName: "Pupil",
  type: "Pupil",
}

beforeEach(() => {
  vi.resetAllMocks()

  mockFindTargets.mockResolvedValue([
    {
      _id: messageId1,
      roomId: roomId1,
    },
  ])

  mockAuthoriseRooms.mockResolvedValue([
    roomId1,
  ])

  mockAcknowledge.mockResolvedValue(1)
})

describe("acknowledgeUserMessages", () => {
  describe("request validation", () => {
    it.each([
      ["undefined body", undefined],
      ["null body", null],
      ["empty object", {}],
      ["empty array", { messageIds: [] }],
      ["string instead of array", {
        messageIds: messageId1,
      }],
      ["numeric identifier", {
        messageIds: [123],
      }],
      ["null identifier", {
        messageIds: [null],
      }],
      ["empty identifier", {
        messageIds: [""],
      }],
      ["short identifier", {
        messageIds: ["123"],
      }],
      ["non-hexadecimal identifier", {
        messageIds: ["z".repeat(24)],
      }],
      ["UUID instead of ObjectId", {
        messageIds: [
          "550e8400-e29b-41d4-a716-446655440000",
        ],
      }],
      ["mixed valid and invalid identifiers", {
        messageIds: [messageId1, "invalid"],
      }],
      ["additional userId", {
        messageIds: [messageId1],
        userId: "P001",
      }],
      ["additional updateType", {
        messageIds: [messageId1],
        updateType: "readBy",
      }],
      ["additional roomIds", {
        messageIds: [messageId1],
        roomIds: [roomId1],
      }],
      ["more than 500 identifiers", {
        messageIds: Array.from(
          { length: 501 },
          (_, index) =>
            index.toString(16).padStart(24, "0")
        ),
      }],
      ["more than 500 duplicate identifiers", {
        messageIds: Array(501).fill(messageId1),
      }],
    ])("rejects %s", async (_name, data) => {
      await expect(
        acknowledgeUserMessages(
          data,
          user,
          "received"
        )
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        statusCode: 400,
      })

      expect(mockFindTargets)
        .not.toHaveBeenCalled()

      expect(mockAuthoriseRooms)
        .not.toHaveBeenCalled()

      expect(mockAcknowledge)
        .not.toHaveBeenCalled()
    })

    it("accepts exactly 500 identifiers", async () => {
      const messageIds = Array.from(
        { length: 500 },
        (_, index) =>
          index.toString(16).padStart(24, "0")
      )

      mockFindTargets.mockResolvedValue(
        messageIds.map(_id => ({
          _id,
          roomId: roomId1,
        }))
      )

      mockAcknowledge.mockResolvedValue(500)

      const result = await acknowledgeUserMessages(
        { messageIds },
        user,
        "received"
      )

      expect(result).toEqual({
        requestedCount: 500,
        modifiedCount: 500,
        unchangedCount: 0,
      })

      expect(mockFindTargets)
        .toHaveBeenCalledWith(messageIds)
    })
  })

  describe("identifier normalisation", () => {
    it("deduplicates repeated message identifiers", async () => {
      const result = await acknowledgeUserMessages(
        {
          messageIds: [
            messageId1,
            messageId1,
            messageId1,
          ],
        },
        user,
        "received"
      )

      expect(mockFindTargets)
        .toHaveBeenCalledWith([messageId1])

      expect(mockAcknowledge)
        .toHaveBeenCalledWith({
          messageIds: [messageId1],
          roomIds: [roomId1],
          userId: user.id,
          type: "received",
        })

      expect(result.requestedCount).toBe(1)
    })

    it("normalises uppercase ObjectIds", async () => {
      await acknowledgeUserMessages(
        {
          messageIds: [
            messageId1.toUpperCase(),
          ],
        },
        user,
        "received"
      )

      expect(mockFindTargets)
        .toHaveBeenCalledWith([messageId1])
    })

    it("deduplicates mixed-case ObjectIds", async () => {
      const result = await acknowledgeUserMessages(
        {
          messageIds: [
            messageId1,
            messageId1.toUpperCase(),
          ],
        },
        user,
        "read"
      )

      expect(mockFindTargets)
        .toHaveBeenCalledWith([messageId1])

      expect(result.requestedCount).toBe(1)
    })
  })

  describe("message availability", () => {
    it("rejects a message that does not exist", async () => {
      mockFindTargets.mockResolvedValue([])

      await expect(
        acknowledgeUserMessages(
          { messageIds: [messageId1] },
          user,
          "received"
        )
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        statusCode: 403,
      })

      expect(mockAuthoriseRooms)
        .not.toHaveBeenCalled()

      expect(mockAcknowledge)
        .not.toHaveBeenCalled()
    })

    it("rejects the entire batch when one message is unavailable", async () => {
      await expect(
        acknowledgeUserMessages(
          {
            messageIds: [
              messageId1,
              messageId2,
            ],
          },
          user,
          "read"
        )
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        statusCode: 403,
      })

      expect(mockAuthoriseRooms)
        .not.toHaveBeenCalled()

      expect(mockAcknowledge)
        .not.toHaveBeenCalled()
    })

    it("rejects unexpected message identifiers returned by the repository when a requested ID is missing", async () => {
      mockFindTargets.mockResolvedValue([
        {
          _id: messageId2,
          roomId: roomId1,
        },
      ])

      await expect(
        acknowledgeUserMessages(
          { messageIds: [messageId1] },
          user,
          "received"
        )
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      })

      expect(mockAcknowledge)
        .not.toHaveBeenCalled()
    })
  })

  describe("room authorisation", () => {
    it("authorises the associated room", async () => {
      await acknowledgeUserMessages(
        { messageIds: [messageId1] },
        user,
        "received"
      )

      expect(mockAuthoriseRooms)
        .toHaveBeenCalledExactlyOnceWith(
          [roomId1],
          user
        )
    })

    it("deduplicates room identifiers", async () => {
      mockFindTargets.mockResolvedValue([
        {
          _id: messageId1,
          roomId: roomId1,
        },
        {
          _id: messageId2,
          roomId: roomId1,
        },
      ])

      await acknowledgeUserMessages(
        {
          messageIds: [
            messageId1,
            messageId2,
          ],
        },
        user,
        "received"
      )

      expect(mockAuthoriseRooms)
        .toHaveBeenCalledExactlyOnceWith(
          [roomId1],
          user
        )
    })

    it("authorises multiple rooms in one call", async () => {
      mockFindTargets.mockResolvedValue([
        {
          _id: messageId1,
          roomId: roomId1,
        },
        {
          _id: messageId2,
          roomId: roomId2,
        },
        {
          _id: messageId3,
          roomId: roomId1,
        },
      ])

      mockAuthoriseRooms.mockResolvedValue([
        roomId1,
        roomId2,
      ])

      await acknowledgeUserMessages(
        {
          messageIds: [
            messageId1,
            messageId2,
            messageId3,
          ],
        },
        user,
        "read"
      )

      expect(mockAuthoriseRooms)
        .toHaveBeenCalledExactlyOnceWith(
          [roomId1, roomId2],
          user
        )

      expect(mockAcknowledge)
        .toHaveBeenCalledWith({
          messageIds: [
            messageId1,
            messageId2,
            messageId3,
          ],
          roomIds: [
            roomId1,
            roomId2,
          ],
          userId: user.id,
          type: "read",
        })
    })

    it("does not update messages when room authorisation fails", async () => {
      mockAuthoriseRooms.mockRejectedValue(
        new AppError(
          "FORBIDDEN",
          "Access to one or more rooms is denied"
        )
      )

      await expect(
        acknowledgeUserMessages(
          { messageIds: [messageId1] },
          user,
          "received"
        )
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        statusCode: 403,
      })

      expect(mockAcknowledge)
        .not.toHaveBeenCalled()
    })

    it("rejects the entire batch when one room is unauthorised", async () => {
      mockFindTargets.mockResolvedValue([
        {
          _id: messageId1,
          roomId: roomId1,
        },
        {
          _id: messageId2,
          roomId: roomId2,
        },
      ])

      mockAuthoriseRooms.mockRejectedValue(
        new AppError(
          "FORBIDDEN",
          "Access to one or more rooms is denied"
        )
      )

      await expect(
        acknowledgeUserMessages(
          {
            messageIds: [
              messageId1,
              messageId2,
            ],
          },
          pupil,
          "read"
        )
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      })

      expect(mockAcknowledge)
        .not.toHaveBeenCalled()
    })

    it("completes authorisation before updating messages", async () => {
      await acknowledgeUserMessages(
        { messageIds: [messageId1] },
        user,
        "received"
      )

      const findOrder =
        mockFindTargets.mock.invocationCallOrder[0]!

      const authoriseOrder =
        mockAuthoriseRooms.mock.invocationCallOrder[0]!

      const updateOrder =
        mockAcknowledge.mock.invocationCallOrder[0]!

      expect(findOrder)
        .toBeLessThan(authoriseOrder)

      expect(authoriseOrder)
        .toBeLessThan(updateOrder)
    })
  })

  describe("repository options", () => {
    it("passes the received acknowledgement type", async () => {
      await acknowledgeUserMessages(
        { messageIds: [messageId1] },
        user,
        "received"
      )

      expect(mockAcknowledge)
        .toHaveBeenCalledExactlyOnceWith({
          messageIds: [messageId1],
          roomIds: [roomId1],
          userId: user.id,
          type: "received",
        })
    })

    it("passes the read acknowledgement type", async () => {
      await acknowledgeUserMessages(
        { messageIds: [messageId1] },
        user,
        "read"
      )

      expect(mockAcknowledge)
        .toHaveBeenCalledExactlyOnceWith({
          messageIds: [messageId1],
          roomIds: [roomId1],
          userId: user.id,
          type: "read",
        })
    })

    it("uses the authenticated pupil identifier", async () => {
      await acknowledgeUserMessages(
        { messageIds: [messageId1] },
        pupil,
        "read"
      )

      expect(mockAuthoriseRooms)
        .toHaveBeenCalledWith(
          [roomId1],
          pupil
        )

      expect(mockAcknowledge)
        .toHaveBeenCalledWith({
          messageIds: [messageId1],
          roomIds: [roomId1],
          userId: pupil.id,
          type: "read",
        })
    })
  })

  describe("response counts", () => {
    beforeEach(() => {
      mockFindTargets.mockResolvedValue([
        {
          _id: messageId1,
          roomId: roomId1,
        },
        {
          _id: messageId2,
          roomId: roomId1,
        },
        {
          _id: messageId3,
          roomId: roomId1,
        },
      ])
    })

    it("returns counts when all messages are modified", async () => {
      mockAcknowledge.mockResolvedValue(3)

      const result = await acknowledgeUserMessages(
        {
          messageIds: [
            messageId1,
            messageId2,
            messageId3,
          ],
        },
        user,
        "received"
      )

      expect(result).toEqual({
        requestedCount: 3,
        modifiedCount: 3,
        unchangedCount: 0,
      })
    })

    it("returns counts when some messages are unchanged", async () => {
      mockAcknowledge.mockResolvedValue(2)

      const result = await acknowledgeUserMessages(
        {
          messageIds: [
            messageId1,
            messageId2,
            messageId3,
          ],
        },
        user,
        "read"
      )

      expect(result).toEqual({
        requestedCount: 3,
        modifiedCount: 2,
        unchangedCount: 1,
      })
    })

    it("returns counts when no messages are modified", async () => {
      mockAcknowledge.mockResolvedValue(0)

      const result = await acknowledgeUserMessages(
        {
          messageIds: [
            messageId1,
            messageId2,
            messageId3,
          ],
        },
        user,
        "received"
      )

      expect(result).toEqual({
        requestedCount: 3,
        modifiedCount: 0,
        unchangedCount: 3,
      })
    })

    it("calculates counts using unique identifiers", async () => {
      mockFindTargets.mockResolvedValue([
        {
          _id: messageId1,
          roomId: roomId1,
        },
        {
          _id: messageId2,
          roomId: roomId1,
        },
      ])

      mockAcknowledge.mockResolvedValue(1)

      const result = await acknowledgeUserMessages(
        {
          messageIds: [
            messageId1,
            messageId1,
            messageId2,
            messageId2,
          ],
        },
        user,
        "read"
      )

      expect(result).toEqual({
        requestedCount: 2,
        modifiedCount: 1,
        unchangedCount: 1,
      })
    })

    it("returns unchanged counts for a repeated acknowledgement", async () => {
      mockFindTargets.mockResolvedValue([
        {
          _id: messageId1,
          roomId: roomId1,
        },
      ])

      mockAcknowledge
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(0)

      const data = {
        messageIds: [messageId1],
      }

      const firstResult =
        await acknowledgeUserMessages(
          data,
          user,
          "received"
        )

      const secondResult =
        await acknowledgeUserMessages(
          data,
          user,
          "received"
        )

      expect(firstResult).toEqual({
        requestedCount: 1,
        modifiedCount: 1,
        unchangedCount: 0,
      })

      expect(secondResult).toEqual({
        requestedCount: 1,
        modifiedCount: 0,
        unchangedCount: 1,
      })
    })
  })

  describe("error handling", () => {
    it("propagates target retrieval errors", async () => {
      const error = new Error(
        "Database connection failed"
      )

      mockFindTargets.mockRejectedValue(error)

      await expect(
        acknowledgeUserMessages(
          { messageIds: [messageId1] },
          user,
          "received"
        )
      ).rejects.toBe(error)

      expect(mockAuthoriseRooms)
        .not.toHaveBeenCalled()

      expect(mockAcknowledge)
        .not.toHaveBeenCalled()
    })

    it("propagates unexpected authorisation errors", async () => {
      const error = new Error(
        "Room lookup failed"
      )

      mockAuthoriseRooms.mockRejectedValue(error)

      await expect(
        acknowledgeUserMessages(
          { messageIds: [messageId1] },
          user,
          "read"
        )
      ).rejects.toBe(error)

      expect(mockAcknowledge)
        .not.toHaveBeenCalled()
    })

    it("propagates database update errors", async () => {
      const error = new Error(
        "Database update failed"
      )

      mockAcknowledge.mockRejectedValue(error)

      await expect(
        acknowledgeUserMessages(
          { messageIds: [messageId1] },
          user,
          "received"
        )
      ).rejects.toBe(error)
    })
  })
})
