import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import { Types } from "mongoose"

import { getInitialMessages } from "@/services/initialMessages.service"
import { authoriseRooms } from "@/services/roomAuthorisation.service"

import {
  findLatestRoomMessages,
  countRoomMessages,
  type RecentMessage,
} from "@/repositories/message.repository"

import type { AuthenticatedUser } from "@/types/auth.types"

import { toMessageDto } from "@/lib/messaging/toMessageDto"

import { AppError } from "@/lib/errors/appError"
import { MESSAGING_CONFIG } from "@/lib/config/messaging"

vi.mock("@/services/roomAuthorisation.service", () => ({
  authoriseRooms: vi.fn(),
}))

vi.mock("@/repositories/message.repository", () => ({
  findLatestRoomMessages: vi.fn(),
  countRoomMessages: vi.fn(),
}))

const mockAuthoriseRooms = vi.mocked(authoriseRooms)
const mockFindLatest = vi.mocked(findLatestRoomMessages)
const mockCount = vi.mocked(countRoomMessages)

const user: AuthenticatedUser = {
  id: "T001",
  firstName: "Test",
  lastName: "Tutor",
  type: "Tutor",
}

const room1 = "T001__P001"
const room2 = "T001__P002"
const room3 = "T001__PL001"

const now = new Date("2026-11-28T12:00:00.000Z")

function createMessage(
  roomId: string,
  index: number,
  dateTime = now
): RecentMessage {
  return {
    _id: new Types.ObjectId(),
    id: `message-${index}`,
    roomId,
    senderId: user.id,
    senderName: "Test Tutor",
    roomName: "Test Room",
    type: "onetoone",
    text: `Test message ${index}`,
    dateTime,
    files: [],
    status: "moderated",
    sendStatus: "sent",
    receivedBy: [],
    readBy: [],
    createdAt: dateTime,
    updatedAt: dateTime,
  }
}

function createRoomIds(count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `T001__P${index + 1}`
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(now)

  mockAuthoriseRooms.mockImplementation(
    async roomIds => roomIds
  )

  mockFindLatest.mockResolvedValue([])
  mockCount.mockResolvedValue(0)
})

afterEach(() => {
  vi.useRealTimers()
})

describe("getInitialMessages", () => {
  describe("request validation", () => {
    it.each([
      ["undefined request", undefined],
      ["null request", null],
      ["empty object", {}],
      ["missing room IDs", { limit: 20 }],
      ["empty room IDs", { roomIds: [] }],
      ["invalid room ID", { roomIds: ["invalid"] }],
      ["room IDs as string", { roomIds: room1 }],
      ["zero limit", { roomIds: [room1], limit: 0 }],
      ["negative limit", { roomIds: [room1], limit: -1 }],
      ["fractional limit", { roomIds: [room1], limit: 1.5 }],
      ["string limit", { roomIds: [room1], limit: "20" }],
      ["null limit", { roomIds: [room1], limit: null }],
      ["excessive limit", { roomIds: [room1], limit: 51 }],
    ])("rejects %s", async (_description, data) => {
      await expect(
        getInitialMessages(data, user)
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      })

      expect(mockAuthoriseRooms).not.toHaveBeenCalled()
      expect(mockFindLatest).not.toHaveBeenCalled()
      expect(mockCount).not.toHaveBeenCalled()
    })

    it("rejects too many rooms", async () => {
      await expect(
        getInitialMessages(
          {
            roomIds: createRoomIds(251),
            limit: 1,
          },
          user
        )
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      })
    })

    it("rejects excessive total message allowance", async () => {
      await expect(
        getInitialMessages(
          {
            roomIds: createRoomIds(101),
            limit: 20,
          },
          user
        )
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      })

      expect(mockFindLatest).not.toHaveBeenCalled()
    })

    it("accepts the maximum total message allowance", async () => {
      const roomIds = createRoomIds(100)

      const result = await getInitialMessages(
        { roomIds, limit: 20 },
        user
      )

      expect(Object.keys(result.rooms)).toHaveLength(100)
      expect(mockFindLatest).toHaveBeenCalledTimes(100)
      expect(mockCount).toHaveBeenCalledTimes(100)
    })

    it("removes duplicate room IDs", async () => {
      await getInitialMessages(
        {
          roomIds: [room1, room1, room2],
        },
        user
      )

      expect(mockAuthoriseRooms).toHaveBeenCalledWith(
        [room1, room2],
        user
      )

      expect(mockFindLatest).toHaveBeenCalledTimes(2)
      expect(mockCount).toHaveBeenCalledTimes(2)
    })
  })

  describe("room authorisation", () => {
    it("authorises all requested rooms", async () => {
      await getInitialMessages(
        { roomIds: [room1, room2, room3] },
        user
      )

      expect(mockAuthoriseRooms).toHaveBeenCalledOnce()

      expect(mockAuthoriseRooms).toHaveBeenCalledWith(
        [room1, room2, room3],
        user
      )
    })

    it("authorises rooms before retrieving messages", async () => {
      mockAuthoriseRooms.mockImplementationOnce(
        async roomIds => {
          expect(mockFindLatest).not.toHaveBeenCalled()
          expect(mockCount).not.toHaveBeenCalled()

          return roomIds
        }
      )

      await getInitialMessages(
        { roomIds: [room1, room2] },
        user
      )
    })

    it("propagates authorisation failures", async () => {
      mockAuthoriseRooms.mockRejectedValueOnce(
        new AppError("FORBIDDEN", "Access denied")
      )

      await expect(
        getInitialMessages(
          { roomIds: [room1, room2] },
          user
        )
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      })

      expect(mockFindLatest).not.toHaveBeenCalled()
      expect(mockCount).not.toHaveBeenCalled()
    })
  })

  describe("message retrieval", () => {
    it("uses the default limit", async () => {
      await getInitialMessages(
        { roomIds: [room1] },
        user
      )

      expect(mockFindLatest).toHaveBeenCalledWith(
        room1,
        MESSAGING_CONFIG.initialisation.defaultLimit + 1
      )
    })

    it("uses a custom limit", async () => {
      await getInitialMessages(
        {
          roomIds: [room1, room2],
          limit: 10,
        },
        user
      )

      expect(mockFindLatest).toHaveBeenCalledWith(
        room1,
        11
      )

      expect(mockFindLatest).toHaveBeenCalledWith(
        room2,
        11
      )
    })

    it("accepts the maximum per-room limit", async () => {
      await getInitialMessages(
        {
          roomIds: [room1],
          limit: 50,
        },
        user
      )

      expect(mockFindLatest).toHaveBeenCalledWith(
        room1,
        51
      )
    })

    it("retrieves messages independently for every room", async () => {
      const records1 = [
        createMessage(room1, 1),
        createMessage(room1, 2),
      ]

      const records2 = [
        createMessage(room2, 3),
      ]

      mockFindLatest.mockImplementation(
        async roomId => {
          if (roomId === room1) return records1
          if (roomId === room2) return records2

          return []
        }
      )

      mockCount.mockImplementation(async roomId => {
        if (roomId === room1) return 100
        if (roomId === room2) return 1

        return 0
      })

      const result = await getInitialMessages(
        { roomIds: [room1, room2, room3] },
        user
      )

      expect(result.rooms).toEqual({
        [room1]: {
          records: records1.map(toMessageDto),
          total: 100,
          hasMore: false,
          nextCursor: null,
        },
        [room2]: {
          records: records2.map(toMessageDto),
          total: 1,
          hasMore: false,
          nextCursor: null,
        },
        [room3]: {
          records: [],
          total: 0,
          hasMore: false,
          nextCursor: null,
        },
      })
    })

    it("includes empty rooms", async () => {
      const result = await getInitialMessages(
        { roomIds: [room1] },
        user
      )

      expect(result.rooms[room1]).toEqual({
        records: [],
        total: 0,
        hasMore: false,
        nextCursor: null,
      })
    })

    it("does not discard historical messages", async () => {
      const historicalMessage = createMessage(
        room1,
        1,
        new Date("2023-09-01T10:00:00.000Z")
      )

      mockFindLatest.mockResolvedValueOnce([
        historicalMessage,
      ])

      mockCount.mockResolvedValueOnce(1)

      const result = await getInitialMessages(
        { roomIds: [room1] },
        user
      )

      expect(result.rooms[room1]?.records).toEqual([
        toMessageDto(historicalMessage),
      ])
    })

    it("preserves repository message ordering", async () => {
      const records = [
        createMessage(
          room1,
          2,
          new Date("2026-11-28T11:00:00.000Z")
        ),
        createMessage(
          room1,
          1,
          new Date("2026-11-27T11:00:00.000Z")
        ),
      ]

      mockFindLatest.mockResolvedValueOnce(records)
      mockCount.mockResolvedValueOnce(2)

      const result = await getInitialMessages(
        { roomIds: [room1] },
        user
      )

      expect(result.rooms[room1]?.records).toEqual(records.map(toMessageDto))
    })
  })

  describe("message totals and pagination", () => {
    it("returns hasMore when additional messages exist", async () => {
      mockFindLatest.mockResolvedValueOnce([
        createMessage(room1, 2),
        createMessage(room1, 1),
      ])

      mockCount.mockResolvedValueOnce(100)

      const result = await getInitialMessages(
        {
          roomIds: [room1],
          limit: 1,
        },
        user
      )

      expect(result.rooms[room1]?.total).toBe(100)
      expect(result.rooms[room1]?.hasMore).toBe(true)
    })

    it("returns false when all messages are retrieved", async () => {
      mockFindLatest.mockResolvedValueOnce([
        createMessage(room1, 1),
      ])

      mockCount.mockResolvedValueOnce(1)

      const result = await getInitialMessages(
        { roomIds: [room1] },
        user
      )

      expect(result.rooms[room1]?.hasMore).toBe(false)
    })

    it("returns false when fewer than the limit are retrieved even if the count is lower", async () => {
      mockFindLatest.mockResolvedValueOnce([
        createMessage(room1, 1),
        createMessage(room1, 2),
      ])

      mockCount.mockResolvedValueOnce(1)

      const result = await getInitialMessages(
        { roomIds: [room1] },
        user
      )

      expect(result.rooms[room1]?.hasMore).toBe(false)
    })

    it("generates a cursor from the last returned record", async () => {
      const records = Array.from({ length: 21 }, (_, index) =>
        createMessage(room1, 21 - index, new Date(now.getTime() - index * 1000))
      )

      mockFindLatest.mockResolvedValueOnce(records)
      mockCount.mockResolvedValueOnce(100)

      const result = await getInitialMessages({ roomIds: [room1] }, user)

      expect(result.rooms[room1]).toEqual({
        records: records.slice(0, 20).map(toMessageDto),
        total: 100,
        hasMore: true,
        nextCursor: {
          beforeCreatedAt: records[19]!.createdAt.toISOString(),
          beforeId: records[19]!._id.toString(),
        },
      })
      expect(result.nextCursor).toBe(now.toISOString())
    })

    it("returns no cursor when exactly the limit is retrieved", async () => {
      const records = Array.from({ length: 20 }, (_, index) =>
        createMessage(room1, index + 1)
      )
      mockFindLatest.mockResolvedValueOnce(records)
      mockCount.mockResolvedValueOnce(20)

      const result = await getInitialMessages({ roomIds: [room1] }, user)

      expect(result.rooms[room1]).toEqual({
        records: records.map(toMessageDto),
        total: 20,
        hasMore: false,
        nextCursor: null,
      })
    })

    it("does not infer older messages from an increased count", async () => {
      const records = Array.from({ length: 20 }, (_, index) =>
        createMessage(room1, index + 1)
      )
      mockFindLatest.mockResolvedValueOnce(records)
      mockCount.mockResolvedValueOnce(21)

      const result = await getInitialMessages({ roomIds: [room1] }, user)

      expect(result.rooms[room1]).toEqual({
        records: records.map(toMessageDto),
        total: 21,
        hasMore: false,
        nextCursor: null,
      })
    })

    it("generates a cursor even when the count has decreased", async () => {
      const records = Array.from({ length: 21 }, (_, index) =>
        createMessage(room1, index + 1)
      )
      mockFindLatest.mockResolvedValueOnce(records)
      mockCount.mockResolvedValueOnce(20)

      const result = await getInitialMessages({ roomIds: [room1] }, user)

      expect(result.rooms[room1]).toEqual({
        records: records.slice(0, 20).map(toMessageDto),
        total: 20,
        hasMore: true,
        nextCursor: {
          beforeCreatedAt: records[19]!.createdAt.toISOString(),
          beforeId: records[19]!._id.toString(),
        },
      })
    })

    it("generates independent cursors for rooms with a custom limit", async () => {
      const records1 = [createMessage(room1, 2), createMessage(room1, 1)]
      const records2 = [createMessage(room2, 4), createMessage(room2, 3)]
      mockFindLatest.mockImplementation(async roomId =>
        roomId === room1 ? records1 : records2
      )
      mockCount.mockResolvedValue(2)

      const result = await getInitialMessages({ roomIds: [room1, room2], limit: 1 }, user)

      for (const [roomId, records] of [[room1, records1], [room2, records2]] as const) {
        expect(mockFindLatest).toHaveBeenCalledWith(roomId, 2)
        expect(result.rooms[roomId]).toEqual({
          records: records.slice(0, 1).map(toMessageDto),
          total: 2,
          hasMore: true,
          nextCursor: {
            beforeCreatedAt: records[0]!.createdAt.toISOString(),
            beforeId: records[0]!._id.toString(),
          },
        })
      }
    })

  })

  describe("polling cursor", () => {
    it("returns a server-generated ISO timestamp", async () => {
      const result = await getInitialMessages(
        { roomIds: [room1] },
        user
      )

      expect(result.nextCursor).toBe(now.toISOString())
    })

    it("captures the cursor before authorisation", async () => {
      mockAuthoriseRooms.mockImplementationOnce(
        async roomIds => {
          vi.setSystemTime(
            new Date(now.getTime() + 5000)
          )

          return roomIds
        }
      )

      const result = await getInitialMessages(
        { roomIds: [room1] },
        user
      )

      expect(result.nextCursor).toBe(now.toISOString())
    })

    it("does not advance the cursor during retrieval", async () => {
      mockFindLatest.mockImplementationOnce(async () => {
        vi.setSystemTime(
          new Date(now.getTime() + 10000)
        )

        return []
      })

      const result = await getInitialMessages(
        { roomIds: [room1] },
        user
      )

      expect(result.nextCursor).toBe(now.toISOString())
    })
  })

  describe("bounded concurrency", () => {
    it("limits concurrent database operations", async () => {
      let activeQueries = 0
      let maxActiveQueries = 0

      async function simulateQuery<T>(
        result: T
      ): Promise<T> {
        activeQueries++

        maxActiveQueries = Math.max(
          maxActiveQueries,
          activeQueries
        )

        await new Promise<void>(resolve => {
          setTimeout(resolve, 10)
        })

        activeQueries--

        return result
      }

      mockFindLatest.mockImplementation(
        () => simulateQuery([])
      )

      mockCount.mockImplementation(
        () => simulateQuery(0)
      )

      const roomIds = createRoomIds(15)

      const pending = getInitialMessages(
        { roomIds },
        user
      )

      await vi.runAllTimersAsync()

      const result = await pending

      expect(maxActiveQueries).toBe(
        MESSAGING_CONFIG.initialisation.concurrency
      )

      expect(activeQueries).toBe(0)
      expect(mockFindLatest).toHaveBeenCalledTimes(15)
      expect(mockCount).toHaveBeenCalledTimes(15)
      expect(Object.keys(result.rooms)).toHaveLength(15)
    })

    it("processes a final incomplete batch", async () => {
      const roomIds = createRoomIds(7)

      const result = await getInitialMessages(
        { roomIds },
        user
      )

      expect(Object.keys(result.rooms)).toHaveLength(7)
      expect(mockFindLatest).toHaveBeenCalledTimes(7)
      expect(mockCount).toHaveBeenCalledTimes(7)
    })
  })

  describe("repository failures", () => {
    it("propagates message retrieval failures", async () => {
      mockFindLatest.mockRejectedValueOnce(
        new Error("Database unavailable")
      )

      await expect(
        getInitialMessages(
          { roomIds: [room1] },
          user
        )
      ).rejects.toThrow("Database unavailable")

      expect(mockCount).not.toHaveBeenCalled()
    })

    it("propagates message count failures", async () => {
      mockCount.mockRejectedValueOnce(
        new Error("Count failed")
      )

      await expect(
        getInitialMessages(
          { roomIds: [room1] },
          user
        )
      ).rejects.toThrow("Count failed")
    })

    it("does not start subsequent batches after a failure", async () => {
      mockFindLatest.mockRejectedValueOnce(
        new Error("Database unavailable")
      )

      await expect(
        getInitialMessages(
          { roomIds: createRoomIds(15) },
          user
        )
      ).rejects.toThrow("Database unavailable")

      expect(mockFindLatest).toHaveBeenCalledTimes(5)
    })
  })
})