import {
  beforeEach,
  describe,
  expect,
  it,
} from "vitest"

import mongoose, { Types } from "mongoose"

import { POST } from "@/app/api/v01/messages/initial/route"

import {
  fixtureIds,
  assertTestEnvironment,
} from "../fixtures/messaging.fixture"

const privateRoom = fixtureIds.privateRoom
const groupRoom = fixtureIds.groupRoom
const secondPrivateRoom = "T001__P002"

let tutorToken: string

function getDatabase() {
  assertTestEnvironment()

  const database = mongoose.connection.db

  if (!database || database.databaseName !== "messaging_test") {
    throw new Error("Invalid integration test database")
  }

  return database
}

async function getToken(userId: string): Promise<string> {
  const session = await getDatabase()
    .collection("apisessions")
    .findOne({ "user.Id": userId })

  if (!session || typeof session.token !== "string") {
    throw new Error("Test session not found")
  }

  return session.token
}

function createRequest(
  data: unknown,
  token?: string
): Request {
  const headers = new Headers({
    "Content-Type": "application/json",
  })

  if (token) {
    headers.set("Authorization", `Bearer ${token}`)
  }

  return new Request(
    "http://localhost:3000/api/v01/messages/initial",
    {
      method: "POST",
      headers,
      body: JSON.stringify(data),
    }
  )
}

function createMessage(
  index: number,
  overrides: Record<string, unknown> = {}
) {
  const dateTime = new Date(
    Date.now() - 1000000 + index * 1000
  )

  return {
    _id: new Types.ObjectId(),
    id: `message-${index}`,
    roomId: privateRoom,
    senderId: fixtureIds.tutor,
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
    ...overrides,
  }
}

beforeEach(async () => {
  const database = getDatabase()

  tutorToken = await getToken(fixtureIds.tutor)

  await database.collection("rooms").updateOne(
    { id: privateRoom },
    {
      $set: {
        memberIds: [
          fixtureIds.tutor,
          fixtureIds.pupil1,
        ],
      },
    }
  )

  await database.collection("rooms").insertMany([
    {
      id: groupRoom,
      type: "group",
      memberIds: [
        fixtureIds.tutor,
        fixtureIds.pupil1,
        fixtureIds.pupil2,
      ],
    },
    {
      id: secondPrivateRoom,
      type: "onetoone",
      memberIds: [
        fixtureIds.tutor,
        fixtureIds.pupil2,
      ],
    },
  ])
})

describe("POST /api/v01/messages/initial", () => {
  describe("authentication and validation", () => {
    it("rejects unauthenticated requests", async () => {
      const response = await POST(
        createRequest({
          roomIds: [privateRoom],
        })
      )

      expect(response.status).toBe(401)
    })

    it("rejects invalid tokens", async () => {
      const response = await POST(
        createRequest(
          { roomIds: [privateRoom] },
          "invalid-token"
        )
      )

      expect(response.status).toBe(401)
    })

    it("rejects malformed JSON", async () => {
      const request = new Request(
        "http://localhost:3000/api/v01/messages/initial",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${tutorToken}`,
            "Content-Type": "application/json",
          },
          body: "{invalid-json",
        }
      )

      const response = await POST(request)

      expect(response.status).toBe(400)
    })

    it("rejects an empty room list", async () => {
      const response = await POST(
        createRequest(
          { roomIds: [] },
          tutorToken
        )
      )

      expect(response.status).toBe(400)
    })

    it("rejects an invalid room ID", async () => {
      const response = await POST(
        createRequest(
          { roomIds: ["invalid"] },
          tutorToken
        )
      )

      expect(response.status).toBe(400)
    })

    it("rejects an excessive per-room limit", async () => {
      const response = await POST(
        createRequest(
          {
            roomIds: [privateRoom],
            limit: 51,
          },
          tutorToken
        )
      )

      expect(response.status).toBe(400)
    })

    it("rejects an excessive total message allowance", async () => {
      const roomIds = Array.from(
        { length: 101 },
        (_, index) => `T001__P${index + 1}`
      )

      const response = await POST(
        createRequest(
          { roomIds, limit: 20 },
          tutorToken
        )
      )

      expect(response.status).toBe(400)
    })
  })

  describe("room authorisation", () => {
    it("allows a tutor to initialise multiple rooms", async () => {
      const response = await POST(
        createRequest(
          {
            roomIds: [
              privateRoom,
              groupRoom,
              secondPrivateRoom,
            ],
          },
          tutorToken
        )
      )

      const body = await response.json()

      expect(response.status).toBe(200)

      expect(Object.keys(body.data.rooms)).toHaveLength(3)
    })

    it("allows a pupil to initialise their own rooms", async () => {
      const token = await getToken(fixtureIds.pupil1)

      const response = await POST(
        createRequest(
          {
            roomIds: [privateRoom, groupRoom],
          },
          token
        )
      )

      expect(response.status).toBe(200)
    })

    it("denies access to another pupil's private room", async () => {
      const token = await getToken(fixtureIds.pupil1)

      const response = await POST(
        createRequest(
          {
            roomIds: [secondPrivateRoom],
          },
          token
        )
      )

      expect(response.status).toBe(403)
    })

    it("rejects the entire request if one room is unauthorised", async () => {
      const token = await getToken(fixtureIds.pupil1)

      const response = await POST(
        createRequest(
          {
            roomIds: [
              privateRoom,
              secondPrivateRoom,
            ],
          },
          token
        )
      )

      const body = await response.json()

      expect(response.status).toBe(403)
      expect(body.success).toBe(false)
      expect(body.data).toBeUndefined()
    })

    it("denies access to a nonexistent room", async () => {
      const response = await POST(
        createRequest(
          {
            roomIds: ["T001__UNKNOWN"],
          },
          tutorToken
        )
      )

      expect(response.status).toBe(403)
    })

    it("denies access to rooms without memberIds", async () => {
      await getDatabase()
        .collection("rooms")
        .updateOne(
          { id: privateRoom },
          {
            $unset: { memberIds: "" },
          }
        )

      const response = await POST(
        createRequest(
          { roomIds: [privateRoom] },
          tutorToken
        )
      )

      expect(response.status).toBe(403)
    })
  })

  describe("message retrieval", () => {
    it("orders messages by createdAt rather than dateTime", async () => {
      await getDatabase()
        .collection("messages")
        .insertMany([
          createMessage(1, {
            createdAt: new Date("2026-11-25T10:00:00.000Z"),
            dateTime: new Date("2026-11-27T10:00:00.000Z"),
          }),
          createMessage(2, {
            createdAt: new Date("2026-11-26T10:00:00.000Z"),
            dateTime: new Date("2026-11-26T10:00:00.000Z"),
          }),
          createMessage(3, {
            createdAt: new Date("2026-11-27T10:00:00.000Z"),
            dateTime: new Date("2026-11-25T10:00:00.000Z"),
          }),
        ])

      const response = await POST(
        createRequest(
          { roomIds: [privateRoom] },
          tutorToken
        )
      )

      const body = await response.json()
      const room = body.data.rooms[privateRoom]

      expect(response.status).toBe(200)

      expect(
        room.records.map(
          (record: { id: string }) => record.id
        )
      ).toEqual([
        "message-3",
        "message-2",
        "message-1",
      ])
    })

    it("returns an entry for every empty room", async () => {
      const response = await POST(
        createRequest(
          {
            roomIds: [privateRoom, groupRoom],
          },
          tutorToken
        )
      )

      const body = await response.json()

      expect(response.status).toBe(200)

      expect(body.data.rooms).toEqual({
        [privateRoom]: {
          records: [],
          total: 0,
          hasMore: false,
          nextCursor: null,
        },
        [groupRoom]: {
          records: [],
          total: 0,
          hasMore: false,
          nextCursor: null,
        },
      })
    })

    it("returns the latest 20 messages by default", async () => {
      await getDatabase()
        .collection("messages")
        .insertMany(
          Array.from(
            { length: 50 },
            (_, index) => createMessage(index)
          )
        )

      const response = await POST(
        createRequest(
          { roomIds: [privateRoom] },
          tutorToken
        )
      )

      const body = await response.json()
      const room = body.data.rooms[privateRoom]

      expect(response.status).toBe(200)
      expect(room.records).toHaveLength(20)
      expect(room.total).toBe(50)
      expect(room.hasMore).toBe(true)
      expect(room.nextCursor).toEqual({
        beforeCreatedAt: room.records.at(-1).createdAt,
        beforeId: room.records.at(-1)._id,
      })

      expect(room.records[0].id).toBe("message-49")
      expect(room.records[19].id).toBe("message-30")
    })

    it("respects a custom message limit", async () => {
      await getDatabase()
        .collection("messages")
        .insertMany(
          Array.from(
            { length: 30 },
            (_, index) => createMessage(index)
          )
        )

      const response = await POST(
        createRequest(
          {
            roomIds: [privateRoom],
            limit: 10,
          },
          tutorToken
        )
      )

      const body = await response.json()
      const room = body.data.rooms[privateRoom]

      expect(response.status).toBe(200)
      expect(room.records).toHaveLength(10)
      expect(room.total).toBe(30)
      expect(room.hasMore).toBe(true)
      expect(room.nextCursor).toEqual({
        beforeCreatedAt: room.records.at(-1).createdAt,
        beforeId: room.records.at(-1)._id,
      })
    })

    it("retrieves all messages when fewer than the limit exist", async () => {
      await getDatabase()
        .collection("messages")
        .insertMany([
          createMessage(1),
          createMessage(2),
          createMessage(3),
        ])

      const response = await POST(
        createRequest(
          { roomIds: [privateRoom] },
          tutorToken
        )
      )

      const body = await response.json()
      const room = body.data.rooms[privateRoom]

      expect(response.status).toBe(200)
      expect(room.records).toHaveLength(3)
      expect(room.total).toBe(3)
      expect(room.hasMore).toBe(false)
      expect(room.nextCursor).toBeNull()
    })

    it("retrieves historical messages independently of recent messages in other rooms", async () => {
      const recentMessages = Array.from(
        { length: 600 },
        (_, index) => createMessage(index)
      )

      const historicalMessages = Array.from(
        { length: 25 },
        (_, index) => {
          const dateTime = new Date(
            Date.UTC(2023, 8, 1, 10, index)
          )

          return createMessage(index + 1000, {
            roomId: groupRoom,
            dateTime,
            createdAt: dateTime,
            updatedAt: dateTime,
          })
        }
      )

      await getDatabase()
        .collection("messages")
        .insertMany([
          ...recentMessages,
          ...historicalMessages,
        ])

      const response = await POST(
        createRequest(
          {
            roomIds: [
              privateRoom,
              groupRoom,
              secondPrivateRoom,
            ],
            limit: 20,
          },
          tutorToken
        )
      )

      const body = await response.json()

      expect(response.status).toBe(200)

      const recent = body.data.rooms[privateRoom]
      const historical = body.data.rooms[groupRoom]
      const empty = body.data.rooms[secondPrivateRoom]

      expect(recent.records).toHaveLength(20)
      expect(recent.total).toBe(600)
      expect(recent.hasMore).toBe(true)
      expect(recent.nextCursor).toEqual({
        beforeCreatedAt: recent.records.at(-1).createdAt,
        beforeId: recent.records.at(-1)._id,
      })

      expect(historical.records).toHaveLength(20)
      expect(historical.total).toBe(25)
      expect(historical.hasMore).toBe(true)
      expect(historical.nextCursor).toEqual({
        beforeCreatedAt: historical.records.at(-1).createdAt,
        beforeId: historical.records.at(-1)._id,
      })

      expect(historical.records[0].id).toBe(
        "message-1024"
      )

      expect(historical.records[19].id).toBe(
        "message-1005"
      )

      expect(empty).toEqual({
        records: [],
        total: 0,
        hasMore: false,
        nextCursor: null,
      })
    })

    it("excludes blocked and unmoderated messages", async () => {
      await getDatabase()
        .collection("messages")
        .insertMany([
          createMessage(1),
          createMessage(2),
          createMessage(3, {
            status: "blocked",
          }),
          createMessage(4, {
            status: "in moderation",
          }),
        ])

      const response = await POST(
        createRequest(
          { roomIds: [privateRoom] },
          tutorToken
        )
      )

      const body = await response.json()
      const room = body.data.rooms[privateRoom]

      expect(response.status).toBe(200)
      expect(room.records).toHaveLength(2)
      expect(room.total).toBe(2)

      expect(
        room.records.map(
          (record: { id: string }) => record.id
        )
      ).toEqual([
        "message-2",
        "message-1",
      ])
    })

    it("does not return messages from unrequested rooms", async () => {
      await getDatabase()
        .collection("messages")
        .insertMany([
          createMessage(1),
          createMessage(2, {
            roomId: groupRoom,
          }),
          createMessage(3, {
            roomId: secondPrivateRoom,
          }),
        ])

      const response = await POST(
        createRequest(
          { roomIds: [privateRoom] },
          tutorToken
        )
      )

      const body = await response.json()

      expect(response.status).toBe(200)

      expect(Object.keys(body.data.rooms)).toEqual([
        privateRoom,
      ])

      expect(
        body.data.rooms[privateRoom].records
      ).toHaveLength(1)

      expect(
        body.data.rooms[privateRoom].total
      ).toBe(1)
    })

    it("uses ObjectId ordering when createdAt timestamps are identical", async () => {
      const dateTime = new Date(
        "2026-01-01T10:00:00.000Z"
      )

      const messages = Array.from(
        { length: 25 },
        (_, index) => createMessage(index, {
          dateTime,
          createdAt: dateTime,
          updatedAt: dateTime,
        })
      )

      const expectedIds = messages
        .map(message => message._id.toString())
        .sort()
        .reverse()
        .slice(0, 20)

      await getDatabase()
        .collection("messages")
        .insertMany(messages)

      const response = await POST(
        createRequest(
          { roomIds: [privateRoom] },
          tutorToken
        )
      )

      const body = await response.json()
      const room = body.data.rooms[privateRoom]

      expect(response.status).toBe(200)

      expect(
        room.records.map(
          (record: { _id: string }) => record._id
        )
      ).toEqual(expectedIds)
    })

    it("deduplicates requested room IDs", async () => {
      const response = await POST(
        createRequest(
          {
            roomIds: [
              privateRoom,
              privateRoom,
              groupRoom,
            ],
          },
          tutorToken
        )
      )

      const body = await response.json()

      expect(response.status).toBe(200)

      expect(Object.keys(body.data.rooms)).toHaveLength(2)
    })
  })

  describe("history cursor boundaries", () => {
    it("returns a null history cursor when exactly 20 messages exist", async () => {
      await getDatabase()
        .collection("messages")
        .insertMany(Array.from({ length: 20 }, (_, index) => createMessage(index)))

      const response = await POST(
        createRequest({ roomIds: [privateRoom] }, tutorToken)
      )

      expect(response.status).toBe(200)
      const body = await response.json()
      const room = body.data.rooms[privateRoom]

      expect(room.records).toHaveLength(20)
      expect(room.total).toBe(20)
      expect(room.hasMore).toBe(false)
      expect(room.nextCursor).toBeNull()
    })
  })

  describe("response metadata", () => {
    it("returns a server-generated polling cursor", async () => {
      const before = Date.now()

      const response = await POST(
        createRequest(
          { roomIds: [privateRoom] },
          tutorToken
        )
      )

      const after = Date.now()
      const body = await response.json()

      const cursor = Date.parse(body.data.nextCursor)

      expect(response.status).toBe(200)
      expect(cursor).toBeGreaterThanOrEqual(before)
      expect(cursor).toBeLessThanOrEqual(after)
    })

    it("prevents caching of private messages", async () => {
      const response = await POST(
        createRequest(
          { roomIds: [privateRoom] },
          tutorToken
        )
      )

      expect(response.status).toBe(200)

      expect(
        response.headers.get("Cache-Control")
      ).toBe("no-store")
    })

    it("does not modify stored messages", async () => {
      const database = getDatabase()

      await database
        .collection("messages")
        .insertOne(createMessage(1))

      const before = await database
        .collection("messages")
        .findOne({ id: "message-1" })

      const response = await POST(
        createRequest(
          { roomIds: [privateRoom] },
          tutorToken
        )
      )

      const after = await database
        .collection("messages")
        .findOne({ id: "message-1" })

      expect(response.status).toBe(200)
      expect(after).toEqual(before)
    })
  })
})
