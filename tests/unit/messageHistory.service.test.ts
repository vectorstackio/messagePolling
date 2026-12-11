import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import { Types } from "mongoose"

import { toMessageDto } from "@/lib/messaging/toMessageDto"

import { getMessageHistory } from "@/services/messageHistory.service"

import { authoriseRoom } from "@/services/roomAuthorisation.service"

import {
  findMessageHistory,
  type RecentMessage,
} from "@/repositories/message.repository"

import type { AuthenticatedUser } from "@/types/auth.types"

vi.mock("@/services/roomAuthorisation.service", () => ({
  authoriseRoom: vi.fn(),
}))

vi.mock("@/repositories/message.repository", () => ({
  findMessageHistory: vi.fn(),
}))

const mockAuthoriseRoom = vi.mocked(authoriseRoom)

const mockFindMessageHistory = vi.mocked(findMessageHistory)

const roomId = "T001__P001"

const user: AuthenticatedUser = {
  id: "T001",
  firstName: "Test",
  lastName: "Tutor",
  type: "Tutor",
}

const cursorDate = "2026-11-25T10:00:00.000Z"

const cursorId = "6ab157de1f188eb393796e43"

function createMessage(
  index: number,
  overrides: Partial<RecentMessage> = {}
): RecentMessage {
  const timestamp = new Date(
    Date.UTC(2026, 10, 25, 10, 0, 0) - index * 1000
  )

  return {
    _id: new Types.ObjectId(),
    id: `message-${index}`,
    roomId,
    senderId: user.id,
    senderName: "Test Tutor",
    roomName: "Test Room",
    type: "onetoone",
    text: `Test message ${index}`,
    status: "moderated",
    sendStatus: "sent",
    files: [],
    receivedBy: [],
    readBy: [],
    dateTime: timestamp,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  } as RecentMessage
}

function createMessages(count: number): RecentMessage[] {
  return Array.from(
    { length: count },
    (_, index) => createMessage(index + 1)
  )
}

describe("getMessageHistory", () => {
  beforeEach(() => {
    vi.resetAllMocks()

    mockAuthoriseRoom.mockResolvedValue(undefined)

    mockFindMessageHistory.mockResolvedValue([])
  })

  describe("request validation", () => {
    it.each([
      ["undefined request", undefined],
      ["null request", null],
      ["empty request", {}],
      ["missing room ID", { limit: "20" }],
      ["empty room ID", { roomId: "" }],
      ["invalid room ID", { roomId: "invalid" }],
      ["numeric room ID", { roomId: 123 }],
      ["zero limit", { roomId, limit: "0" }],
      ["negative limit", { roomId, limit: "-1" }],
      ["decimal limit", { roomId, limit: "2.5" }],
      ["excessive limit", { roomId, limit: "51" }],
      ["non-numeric limit", { roomId, limit: "abc" }],
      ["empty limit", { roomId, limit: "" }],
      ["numeric limit", { roomId, limit: 20 }],
      ["null limit", { roomId, limit: null }],
      [
        "missing cursor ID",
        { roomId, beforeCreatedAt: cursorDate },
      ],
      [
        "missing cursor timestamp",
        { roomId, beforeId: cursorId },
      ],
      [
        "invalid cursor timestamp",
        {
          roomId,
          beforeCreatedAt: "invalid",
          beforeId: cursorId,
        },
      ],
      [
        "invalid cursor ID",
        {
          roomId,
          beforeCreatedAt: cursorDate,
          beforeId: "invalid",
        },
      ],
      [
        "empty cursor ID",
        {
          roomId,
          beforeCreatedAt: cursorDate,
          beforeId: "",
        },
      ],
    ])("rejects %s", async (_description, data) => {
      await expect(
        getMessageHistory(data, user)
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        statusCode: 400,
        message: "Invalid message history parameters",
      })

      expect(mockAuthoriseRoom).not.toHaveBeenCalled()

      expect(mockFindMessageHistory).not.toHaveBeenCalled()
    })
  })

  describe("room authorisation", () => {
    it("authorises access to the requested room", async () => {
      await getMessageHistory({ roomId }, user)

      expect(mockAuthoriseRoom).toHaveBeenCalledExactlyOnceWith(
        roomId,
        user
      )
    })

    it("propagates room authorisation errors", async () => {
      const error = new Error("Access denied")

      mockAuthoriseRoom.mockRejectedValue(error)

      await expect(
        getMessageHistory({ roomId }, user)
      ).rejects.toBe(error)

      expect(mockFindMessageHistory).not.toHaveBeenCalled()
    })

    it("authorises the room before retrieving messages", async () => {
      await getMessageHistory({ roomId }, user)

      expect(
        mockAuthoriseRoom.mock.invocationCallOrder[0]
      ).toBeLessThan(
        mockFindMessageHistory.mock.invocationCallOrder[0]!
      )
    })

    it("passes the authenticated pupil to authorisation", async () => {
      const pupil: AuthenticatedUser = {
        id: "P001",
        firstName: "Test",
        lastName: "Pupil",
        type: "Pupil",
      }

      await getMessageHistory({ roomId }, pupil)

      expect(mockAuthoriseRoom).toHaveBeenCalledExactlyOnceWith(
        roomId,
        pupil
      )
    })
  })

  describe("repository options", () => {
    it("uses the default limit plus one", async () => {
      await getMessageHistory({ roomId }, user)

      expect(
        mockFindMessageHistory
      ).toHaveBeenCalledExactlyOnceWith({
        roomId,
        limit: 21,
      })
    })

    it("uses a custom limit plus one", async () => {
      await getMessageHistory(
        { roomId, limit: "10" },
        user
      )

      expect(
        mockFindMessageHistory
      ).toHaveBeenCalledExactlyOnceWith({
        roomId,
        limit: 11,
      })
    })

    it("accepts the minimum limit", async () => {
      await getMessageHistory(
        { roomId, limit: "1" },
        user
      )

      expect(
        mockFindMessageHistory
      ).toHaveBeenCalledExactlyOnceWith({
        roomId,
        limit: 2,
      })
    })

    it("accepts the maximum limit", async () => {
      await getMessageHistory(
        { roomId, limit: "50" },
        user
      )

      expect(
        mockFindMessageHistory
      ).toHaveBeenCalledExactlyOnceWith({
        roomId,
        limit: 51,
      })
    })

    it("passes the history cursor to the repository", async () => {
      await getMessageHistory(
        {
          roomId,
          beforeCreatedAt: cursorDate,
          beforeId: cursorId,
        },
        user
      )

      expect(
        mockFindMessageHistory
      ).toHaveBeenCalledExactlyOnceWith({
        roomId,
        limit: 21,
        before: {
          createdAt: new Date(cursorDate),
          id: cursorId,
        },
      })
    })

    it("supports a custom limit with a history cursor", async () => {
      await getMessageHistory(
        {
          roomId,
          limit: "5",
          beforeCreatedAt: cursorDate,
          beforeId: cursorId,
        },
        user
      )

      expect(
        mockFindMessageHistory
      ).toHaveBeenCalledExactlyOnceWith({
        roomId,
        limit: 6,
        before: {
          createdAt: new Date(cursorDate),
          id: cursorId,
        },
      })
    })
  })

  describe("message retrieval", () => {
    it("returns an empty response when no messages exist", async () => {
      const result = await getMessageHistory(
        { roomId },
        user
      )

      expect(result).toEqual({
        roomId,
        records: [],
        hasMore: false,
        nextCursor: null,
      })
    })

    it("returns all messages when fewer than the limit exist", async () => {
      const messages = createMessages(12)

      mockFindMessageHistory.mockResolvedValue(messages)

      const result = await getMessageHistory(
        { roomId },
        user
      )

      expect(result).toEqual({
        roomId,
        records: messages.map(toMessageDto),
        hasMore: false,
        nextCursor: null,
      })
    })

    it("returns hasMore false when exactly the limit exists", async () => {
      const messages = createMessages(20)

      mockFindMessageHistory.mockResolvedValue(messages)

      const result = await getMessageHistory(
        { roomId },
        user
      )

      expect(result.records).toEqual(messages.map(toMessageDto))

      expect(result.hasMore).toBe(false)

      expect(result.nextCursor).toBeNull()
    })

    it("returns hasMore true when an additional message exists", async () => {
      const messages = createMessages(21)

      mockFindMessageHistory.mockResolvedValue(messages)

      const result = await getMessageHistory(
        { roomId },
        user
      )

      expect(result.records).toHaveLength(20)

      expect(result.hasMore).toBe(true)

      expect(result.nextCursor).not.toBeNull()
    })

    it("does not return the additional message", async () => {
      const messages = createMessages(21)

      mockFindMessageHistory.mockResolvedValue(messages)

      const result = await getMessageHistory(
        { roomId },
        user
      )

      expect(result.records).toEqual(
        messages.slice(0, 20).map(toMessageDto)
      )

      expect(
        result.records.some(
          message => message.id === "message-21"
        )
      ).toBe(false)
    })

    it("preserves the repository message ordering", async () => {
      const messages = [
        createMessage(3),
        createMessage(1),
        createMessage(2),
      ]

      mockFindMessageHistory.mockResolvedValue(messages)

      const result = await getMessageHistory(
        { roomId },
        user
      )

      expect(
        result.records.map(message => message.id)
      ).toEqual([
        "message-3",
        "message-1",
        "message-2",
      ])
    })

    it("applies a custom page size", async () => {
      const messages = createMessages(6)

      mockFindMessageHistory.mockResolvedValue(messages)

      const result = await getMessageHistory(
        { roomId, limit: "5" },
        user
      )

      expect(result.records).toEqual(
        messages.slice(0, 5).map(toMessageDto)
      )

      expect(result.hasMore).toBe(true)
    })

    it("does not modify the repository results", async () => {
      const messages = createMessages(21)

      mockFindMessageHistory.mockResolvedValue(messages)

      await getMessageHistory({ roomId }, user)

      expect(messages).toHaveLength(21)

      expect(messages[20]?.id).toBe("message-21")
    })
  })

  describe("cursor generation", () => {
    it("generates the cursor from the last returned message", async () => {
      const messages = createMessages(21)

      mockFindMessageHistory.mockResolvedValue(messages)

      const result = await getMessageHistory(
        { roomId },
        user
      )

      const lastReturnedMessage = messages[19]!

      expect(result.nextCursor).toEqual({
        beforeCreatedAt:
          lastReturnedMessage.createdAt.toISOString(),
        beforeId:
          lastReturnedMessage._id.toString(),
      })
    })

    it("does not generate the cursor from the additional message", async () => {
      const messages = createMessages(21)

      mockFindMessageHistory.mockResolvedValue(messages)

      const result = await getMessageHistory(
        { roomId },
        user
      )

      expect(result.nextCursor?.beforeId).not.toBe(
        messages[20]?._id.toString()
      )
    })

    it("uses createdAt rather than dateTime or updatedAt", async () => {
      const message = createMessage(1, {
        createdAt: new Date("2026-11-20T10:00:00.000Z"),
        dateTime: new Date("2026-11-21T10:00:00.000Z"),
        updatedAt: new Date("2026-11-22T10:00:00.000Z"),
      })

      mockFindMessageHistory.mockResolvedValue([
        message,
        createMessage(2),
      ])

      const result = await getMessageHistory(
        { roomId, limit: "1" },
        user
      )

      expect(result.nextCursor).toEqual({
        beforeCreatedAt: "2026-11-20T10:00:00.000Z",
        beforeId: message._id.toString(),
      })
    })

    it("supports messages with identical creation timestamps", async () => {
      const createdAt = new Date(cursorDate)

      const messages = createMessages(3).map(message => ({
        ...message,
        createdAt,
      }))

      mockFindMessageHistory.mockResolvedValue(messages)

      const result = await getMessageHistory(
        { roomId, limit: "2" },
        user
      )

      expect(result.nextCursor).toEqual({
        beforeCreatedAt: cursorDate,
        beforeId: messages[1]!._id.toString(),
      })
    })

    it("generates a cursor for a single-message page", async () => {
      const messages = createMessages(2)

      mockFindMessageHistory.mockResolvedValue(messages)

      const result = await getMessageHistory(
        { roomId, limit: "1" },
        user
      )

      expect(result.records).toHaveLength(1)

      expect(result.hasMore).toBe(true)

      expect(result.nextCursor).toEqual({
        beforeCreatedAt:
          messages[0]!.createdAt.toISOString(),
        beforeId:
          messages[0]!._id.toString(),
      })
    })

    it("returns a null cursor on the final page", async () => {
      mockFindMessageHistory.mockResolvedValue(
        createMessages(5)
      )

      const result = await getMessageHistory(
        {
          roomId,
          beforeCreatedAt: cursorDate,
          beforeId: cursorId,
        },
        user
      )

      expect(result.hasMore).toBe(false)

      expect(result.nextCursor).toBeNull()
    })

    it("returns a null cursor when the history is exhausted", async () => {
      const result = await getMessageHistory(
        {
          roomId,
          beforeCreatedAt: cursorDate,
          beforeId: cursorId,
        },
        user
      )

      expect(result.records).toEqual([])

      expect(result.hasMore).toBe(false)

      expect(result.nextCursor).toBeNull()
    })
  })

  describe("error handling", () => {
    it("propagates repository errors", async () => {
      const error = new Error("Database unavailable")

      mockFindMessageHistory.mockRejectedValue(error)

      await expect(
        getMessageHistory({ roomId }, user)
      ).rejects.toBe(error)
    })

    it("rejects a missing creation timestamp when generating a cursor", async () => {
      const message = createMessage(1)

      Reflect.deleteProperty(message, "createdAt")

      mockFindMessageHistory.mockResolvedValue([
        message,
        createMessage(2),
      ])

      await expect(
        getMessageHistory(
          { roomId, limit: "1" },
          user
        )
      ).rejects.toMatchObject({
        code: "INTERNAL_ERROR",
        statusCode: 500,
        message: "Unable to generate message history cursor",
      })
    })

    it("rejects an invalid Date when generating a cursor", async () => {
      mockFindMessageHistory.mockResolvedValue([
        createMessage(1, {
          createdAt: new Date("invalid"),
        }),
        createMessage(2),
      ])

      await expect(
        getMessageHistory(
          { roomId, limit: "1" },
          user
        )
      ).rejects.toMatchObject({
        code: "INTERNAL_ERROR",
        statusCode: 500,
      })
    })

    it("rejects a non-Date creation timestamp", async () => {
      const message = createMessage(1)

      Reflect.set(message, "createdAt", cursorDate)

      mockFindMessageHistory.mockResolvedValue([
        message,
        createMessage(2),
      ])

      await expect(
        getMessageHistory(
          { roomId, limit: "1" },
          user
        )
      ).rejects.toMatchObject({
        code: "INTERNAL_ERROR",
        statusCode: 500,
      })
    })

    it("rejects a missing cursor message", async () => {
      const messages = new Array<RecentMessage>(2)

      messages[1] = createMessage(2)

      mockFindMessageHistory.mockResolvedValue(messages)

      await expect(
        getMessageHistory(
          { roomId, limit: "1" },
          user
        )
      ).rejects.toMatchObject({
        code: "INTERNAL_ERROR",
        statusCode: 500,
      })
    })
  })
})
