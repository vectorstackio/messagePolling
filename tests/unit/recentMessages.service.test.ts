import {
  describe,
  expect,
  it,
  vi,
  beforeEach,
  afterEach,
} from "vitest"

import { Types } from "mongoose"

import { getRecentMessages } from "@/services/recentMessages.service"
import { authoriseRooms } from "@/services/roomAuthorisation.service"
import { findRecentMessages } from "@/repositories/message.repository"
import { AppError } from "@/lib/errors/appError"
import { MESSAGING_CONFIG } from "@/lib/config/messaging"

import {
  toMessageDto,
} from "@/lib/messaging/toMessageDto"

import type {
  RecentMessage,
} from "@/repositories/message.repository"

import type {
  AuthenticatedUser,
} from "@/types/auth.types"

vi.mock("@/services/roomAuthorisation.service", () => ({
  authoriseRooms: vi.fn(),
}))

vi.mock("@/repositories/message.repository", () => ({
  findRecentMessages: vi.fn(),
}))

const mockAuthoriseRooms = vi.mocked(authoriseRooms)
const mockFindRecentMessages = vi.mocked(findRecentMessages)

const NOW = "2026-11-27T12:00:10.000Z"
const SINCE = "2026-11-27T12:00:05.000Z"
const FROM = "2026-11-27T12:00:03.000Z"

const ROOM_IDS = [
  "T001__P001",
  "T001__PL001",
]

const user: AuthenticatedUser = {
  id: "T001",
  firstName: "Test",
  lastName: "Tutor",
  type: "Tutor",
}

const validQuery = {
  roomIds: ROOM_IDS.join(","),
  since: SINCE,
}

const {
  pageSize,
  maxWindowMs,
} = MESSAGING_CONFIG.polling

function createMessage(
  index: number,
  updatedAt = "2026-11-27T12:00:06.000Z",
): RecentMessage {
  return {
    _id: new Types.ObjectId(
      index.toString(16).padStart(24, "0"),
    ),
    id: `message-${index}`,
    roomId: "T001__P001",
    senderId: "T001",
    senderName: "Test Tutor",
    roomName: "Test Room",
    type: "onetoone",
    text: `Test message ${index}`,
    dateTime: new Date(updatedAt),
    files: [],
    status: "moderated",
    sendStatus: "sent",
    receivedBy: ["T001"],
    readBy: ["T001"],
    createdAt: new Date(updatedAt),
    updatedAt: new Date(updatedAt),
  }
}

function createMessages(count: number): RecentMessage[] {
  return Array.from(
    { length: count },
    (_, index) => createMessage(index + 1),
  )
}

function createContinuation() {
  return {
    until: "2026-11-27T12:00:08.000Z",
    afterUpdatedAt: "2026-11-27T12:00:06.000Z",
    afterId: "000000000000000000000001",
  }
}

describe("getRecentMessages", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(NOW))

    vi.resetAllMocks()

    mockAuthoriseRooms.mockResolvedValue(ROOM_IDS)
    mockFindRecentMessages.mockResolvedValue([])
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe("request validation", () => {
    it.each([
      ["undefined input", undefined],
      ["null input", null],
      ["empty object", {}],
      ["missing room IDs", { since: SINCE }],
      ["missing timestamp", { roomIds: ROOM_IDS.join(",") }],
      ["empty room IDs", { ...validQuery, roomIds: "" }],
      ["invalid room ID", { ...validQuery, roomIds: "invalid" }],
      ["invalid timestamp", { ...validQuery, since: "invalid" }],
      [
        "timestamp without timezone",
        { ...validQuery, since: "2026-11-27T12:00:05" },
      ],
      [
        "too many rooms",
        {
          ...validQuery,
          roomIds: Array.from(
            { length: 251 },
            (_, index) => `T001__P${index}`,
          ).join(","),
        },
      ],
    ])("rejects %s", async (_description, data) => {
      await expect(
        getRecentMessages(data, user),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        statusCode: 400,
      })

      expect(mockAuthoriseRooms).not.toHaveBeenCalled()
      expect(mockFindRecentMessages).not.toHaveBeenCalled()
    })

    it("rejects a future polling timestamp", async () => {
      await expect(
        getRecentMessages(
          {
            ...validQuery,
            since: "2026-11-27T12:00:11.000Z",
          },
          user,
        ),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        statusCode: 400,
      })

      expect(mockAuthoriseRooms).not.toHaveBeenCalled()
      expect(mockFindRecentMessages).not.toHaveBeenCalled()
    })

    it("removes duplicate room IDs", async () => {
      await getRecentMessages(
        {
          ...validQuery,
          roomIds: "T001__P001,T001__PL001,T001__P001",
        },
        user,
      )

      expect(mockAuthoriseRooms).toHaveBeenCalledWith(
        ROOM_IDS,
        user,
      )
    })
  })

  describe("room authorisation", () => {
    it("authorises all requested rooms", async () => {
      await getRecentMessages(validQuery, user)

      expect(mockAuthoriseRooms).toHaveBeenCalledTimes(1)

      expect(mockAuthoriseRooms).toHaveBeenCalledWith(
        ROOM_IDS,
        user,
      )
    })

    it("uses the authorised room IDs in the repository query", async () => {
      const authorisedIds = ["T001__P001"]

      mockAuthoriseRooms.mockResolvedValue(authorisedIds)

      await getRecentMessages(validQuery, user)

      expect(mockFindRecentMessages).toHaveBeenCalledWith(
        expect.objectContaining({
          roomIds: authorisedIds,
        }),
      )
    })

    it("rejects unauthorised room access", async () => {
      mockAuthoriseRooms.mockRejectedValue(
        new AppError(
          "FORBIDDEN",
          "Access to one or more rooms is denied",
        ),
      )

      await expect(
        getRecentMessages(validQuery, user),
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
        statusCode: 403,
      })

      expect(mockFindRecentMessages).not.toHaveBeenCalled()
    })
  })

  describe("polling windows", () => {
    it("applies the configured polling overlap", async () => {
      await getRecentMessages(validQuery, user)

      expect(mockFindRecentMessages).toHaveBeenCalledWith({
        roomIds: ROOM_IDS,
        from: new Date(FROM),
        to: new Date(NOW),
        limit: pageSize + 1,
      })
    })

    it("captures the polling boundary before asynchronous operations", async () => {
      mockAuthoriseRooms.mockImplementation(async () => {
        vi.setSystemTime(
          new Date("2026-11-27T12:00:15.000Z"),
        )

        return ROOM_IDS
      })

      const response = await getRecentMessages(
        validQuery,
        user,
      )

      expect(mockFindRecentMessages).toHaveBeenCalledWith(
        expect.objectContaining({
          to: new Date(NOW),
        }),
      )

      expect(response.nextCursor).toBe(NOW)
    })

    it("requires initialisation when the polling window has expired", async () => {
      const expiredTimestamp = new Date(
        new Date(NOW).getTime() - maxWindowMs - 1,
      ).toISOString()

      const response = await getRecentMessages(
        {
          ...validQuery,
          since: expiredTimestamp,
        },
        user,
      )

      expect(response).toEqual({
        records: [],
        nextCursor: null,
        hasMore: false,
        requiresInitialisation: true,
        continuation: null,
      })

      expect(mockFindRecentMessages).not.toHaveBeenCalled()
    })

    it("accepts a timestamp exactly at the maximum polling window", async () => {
      const timestamp = new Date(
        new Date(NOW).getTime() - maxWindowMs,
      ).toISOString()

      const response = await getRecentMessages(
        {
          ...validQuery,
          since: timestamp,
        },
        user,
      )

      expect(response.requiresInitialisation).toBe(false)
      expect(mockFindRecentMessages).toHaveBeenCalledTimes(1)
    })

    it("still checks authorisation for expired polling windows", async () => {
      mockAuthoriseRooms.mockRejectedValue(
        new AppError("FORBIDDEN", "Access denied"),
      )

      await expect(
        getRecentMessages(
          {
            ...validQuery,
            since: "2026-11-25T12:00:00.000Z",
          },
          user,
        ),
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      })

      expect(mockFindRecentMessages).not.toHaveBeenCalled()
    })

    it("does not allow the overlap to extend before the Unix epoch", async () => {
      vi.setSystemTime(
        new Date("1970-01-01T00:00:10.000Z"),
      )

      await getRecentMessages(
        {
          ...validQuery,
          since: "1970-01-01T00:00:01.000Z",
        },
        user,
      )

      expect(mockFindRecentMessages).toHaveBeenCalledWith(
        expect.objectContaining({
          from: new Date(0),
        }),
      )
    })
  })

  describe("polling responses", () => {
    it("returns an empty successful polling response", async () => {
      const response = await getRecentMessages(
        validQuery,
        user,
      )

      expect(response).toEqual({
        records: [],
        nextCursor: NOW,
        hasMore: false,
        requiresInitialisation: false,
        continuation: null,
      })
    })

    it("returns available messages", async () => {
      const messages = createMessages(3)

      mockFindRecentMessages.mockResolvedValue(messages)

      const response = await getRecentMessages(
        validQuery,
        user,
      )

      expect(response).toEqual({
        records: messages.map(toMessageDto),
        nextCursor: NOW,
        hasMore: false,
        requiresInitialisation: false,
        continuation: null,
      })
    })

    it("returns a complete page without a continuation when exactly full", async () => {
      const messages = createMessages(pageSize)

      mockFindRecentMessages.mockResolvedValue(messages)

      const response = await getRecentMessages(
        validQuery,
        user,
      )

      expect(response.records).toHaveLength(pageSize)
      expect(response.hasMore).toBe(false)
      expect(response.nextCursor).toBe(NOW)
      expect(response.continuation).toBeNull()
    })

    it("returns a continuation when more messages are available", async () => {
      const messages = createMessages(pageSize + 1)
      const lastReturnedMessage = messages[pageSize - 1]!

      mockFindRecentMessages.mockResolvedValue(messages)

      const response = await getRecentMessages(
        validQuery,
        user,
      )

      expect(response.records).toHaveLength(pageSize)
      expect(response.records).toEqual(
        messages.slice(0, pageSize).map(toMessageDto)
      )

      expect(response.hasMore).toBe(true)
      expect(response.nextCursor).toBeNull()
      expect(response.requiresInitialisation).toBe(false)

      expect(response.continuation).toEqual({
        until: NOW,
        afterUpdatedAt:
          lastReturnedMessage.updatedAt.toISOString(),
        afterId: lastReturnedMessage._id.toString(),
      })
    })
  })

  describe("continuation cursors", () => {
    it("retains the original polling window", async () => {
      const continuation = createContinuation()

      await getRecentMessages(
        {
          ...validQuery,
          continuation,
        },
        user,
      )

      expect(mockFindRecentMessages).toHaveBeenCalledWith({
        roomIds: ROOM_IDS,
        from: new Date(FROM),
        to: new Date(continuation.until),
        limit: pageSize + 1,
        after: {
          updatedAt: new Date(
            continuation.afterUpdatedAt,
          ),
          id: continuation.afterId,
        },
      })
    })

    it("advances to the original window boundary after the final page", async () => {
      const continuation = createContinuation()

      mockFindRecentMessages.mockResolvedValue(
        createMessages(3),
      )

      const response = await getRecentMessages(
        {
          ...validQuery,
          continuation,
        },
        user,
      )

      expect(response.records).toHaveLength(3)
      expect(response.nextCursor).toBe(continuation.until)
      expect(response.hasMore).toBe(false)
      expect(response.continuation).toBeNull()
    })

    it("retains the original boundary across multiple continuation pages", async () => {
      const continuation = createContinuation()

      mockFindRecentMessages.mockResolvedValue(
        createMessages(pageSize + 1),
      )

      const response = await getRecentMessages(
        {
          ...validQuery,
          continuation,
        },
        user,
      )

      expect(response.hasMore).toBe(true)
      expect(response.nextCursor).toBeNull()
      expect(response.continuation?.until).toBe(
        continuation.until,
      )
    })

    it("accepts a continuation timestamp at the lower window boundary", async () => {
      await getRecentMessages(
        {
          ...validQuery,
          continuation: {
            ...createContinuation(),
            afterUpdatedAt: FROM,
          },
        },
        user,
      )

      expect(mockFindRecentMessages).toHaveBeenCalledTimes(1)
    })

    it.each([
      [
        "window ending in the future",
        {
          ...createContinuation(),
          until: "2026-11-27T12:00:11.000Z",
        },
      ],
      [
        "window ending before since",
        {
          ...createContinuation(),
          until: "2026-11-27T12:00:04.000Z",
        },
      ],
      [
        "cursor before the polling window",
        {
          ...createContinuation(),
          afterUpdatedAt: "2026-11-27T12:00:02.999Z",
        },
      ],
      [
        "cursor at the upper window boundary",
        {
          ...createContinuation(),
          afterUpdatedAt: "2026-11-27T12:00:08.000Z",
        },
      ],
      [
        "cursor beyond the upper window boundary",
        {
          ...createContinuation(),
          afterUpdatedAt: "2026-11-27T12:00:09.000Z",
        },
      ],
    ])("rejects %s", async (_description, continuation) => {
      await expect(
        getRecentMessages(
          {
            ...validQuery,
            continuation,
          },
          user,
        ),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        statusCode: 400,
      })

      expect(mockFindRecentMessages).not.toHaveBeenCalled()
    })

    it.each([
      [
        "invalid ObjectId",
        {
          ...createContinuation(),
          afterId: "invalid",
        },
      ],
      [
        "invalid window timestamp",
        {
          ...createContinuation(),
          until: "invalid",
        },
      ],
      [
        "invalid continuation timestamp",
        {
          ...createContinuation(),
          afterUpdatedAt: "invalid",
        },
      ],
      [
        "incomplete continuation",
        {
          until: NOW,
        },
      ],
    ])("rejects %s", async (_description, continuation) => {
      await expect(
        getRecentMessages(
          {
            ...validQuery,
            continuation,
          },
          user,
        ),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        statusCode: 400,
      })

      expect(mockAuthoriseRooms).not.toHaveBeenCalled()
      expect(mockFindRecentMessages).not.toHaveBeenCalled()
    })
  })

  describe("error handling", () => {
    it("propagates repository errors", async () => {
      const error = new Error("Database unavailable")

      mockFindRecentMessages.mockRejectedValue(error)

      await expect(
        getRecentMessages(validQuery, user),
      ).rejects.toBe(error)
    })

    it("propagates unexpected authorisation errors", async () => {
      const error = new Error("Authorisation unavailable")

      mockAuthoriseRooms.mockRejectedValue(error)

      await expect(
        getRecentMessages(validQuery, user),
      ).rejects.toBe(error)

      expect(mockFindRecentMessages).not.toHaveBeenCalled()
    })

    it("rejects a continuation when the last message has no updatedAt", async () => {
      const messages = createMessages(pageSize + 1)

      const lastMessage = messages[pageSize - 1]!

      Reflect.deleteProperty(lastMessage, "updatedAt")

      mockFindRecentMessages.mockResolvedValue(messages)

      await expect(
        getRecentMessages(validQuery, user),
      ).rejects.toMatchObject({
        code: "INTERNAL_ERROR",
        statusCode: 500,
      })
    })
  })
})
