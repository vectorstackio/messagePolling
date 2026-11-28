import {
  beforeEach,
  describe,
  expect,
  it,
} from "vitest"

import mongoose, { Types } from "mongoose"

import { GET } from "@/app/api/v01/messages/route"

import { fixtureIds } from "../fixtures/messaging.fixture"

const roomId = fixtureIds.privateRoom

const groupRoomId = fixtureIds.groupRoom

const otherPrivateRoomId =
  `${fixtureIds.tutor}__${fixtureIds.pupil2}`

const baseTimestamp = new Date(
  "2026-01-01T10:00:00.000Z"
).getTime()

function getDatabase() {
  const database = mongoose.connection.db

  if (
    !database ||
    database.databaseName !== "messaging_test"
  ) {
    throw new Error("Invalid integration test database")
  }

  return database
}

async function getToken(userId: string): Promise<string> {
  const session = await getDatabase()
    .collection("apisessions")
    .findOne({
      "user.Id": userId,
    })

  if (!session || typeof session.token !== "string") {
    throw new Error("Test session not found")
  }

  return session.token
}

function createRequest(
  params: Record<string, string>,
  token?: string
): Request {
  const searchParams = new URLSearchParams(params)

  const headers = new Headers()

  if (token) {
    headers.set("Authorization", `Bearer ${token}`)
  }

  return new Request(
    `http://localhost:3000/api/v01/messages?${searchParams}`,
    {
      method: "GET",
      headers,
    }
  )
}

function createMessage(
  index: number,
  overrides: Record<string, unknown> = {}
) {
  const timestamp = new Date(
    baseTimestamp + index * 1000
  )

  return {
    _id: new Types.ObjectId(),
    id: `message-${index}`,
    roomId,
    senderId: fixtureIds.tutor,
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
  }
}

async function insertMessages(count: number) {
  const messages = Array.from(
    { length: count },
    (_, index) => createMessage(index + 1)
  )

  await getDatabase()
    .collection("messages")
    .insertMany(messages)

  return messages
}

describe("GET /api/v01/messages", () => {
  let tutorToken: string

  beforeEach(async () => {
    tutorToken = await getToken(fixtureIds.tutor)

    const database = getDatabase()

    await database.collection("rooms").updateOne(
      { id: roomId },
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
        id: groupRoomId,
        memberIds: [
          fixtureIds.tutor,
          fixtureIds.pupil1,
          fixtureIds.pupil2,
        ],
        type: "group",
      },
      {
        id: otherPrivateRoomId,
        memberIds: [
          fixtureIds.tutor,
          fixtureIds.pupil2,
        ],
        type: "onetoone",
      },
    ])
  })

  describe("authentication and validation", () => {
    it("rejects unauthenticated requests", async () => {
      const response = await GET(
        createRequest({ roomId })
      )

      expect(response.status).toBe(401)

      const body = await response.json()

      expect(body.success).toBe(false)

      expect(body.error.code).toBe("UNAUTHENTICATED")
    })

    it("rejects an invalid authentication token", async () => {
      const response = await GET(
        createRequest({ roomId }, "invalid-token")
      )

      expect(response.status).toBe(401)
    })

    it("rejects a missing room ID", async () => {
      const response = await GET(
        createRequest({}, tutorToken)
      )

      expect(response.status).toBe(400)

      const body = await response.json()

      expect(body.error.code).toBe("VALIDATION_ERROR")
    })

    it("rejects an invalid room ID", async () => {
      const response = await GET(
        createRequest(
          { roomId: "invalid-room" },
          tutorToken
        )
      )

      expect(response.status).toBe(400)
    })

    it.each([
      "0",
      "-1",
      "51",
      "2.5",
      "abc",
      "",
    ])("rejects invalid limit %s", async limit => {
      const response = await GET(
        createRequest(
          { roomId, limit },
          tutorToken
        )
      )

      expect(response.status).toBe(400)
    })

    it("rejects a cursor without an ObjectId", async () => {
      const response = await GET(
        createRequest(
          {
            roomId,
            beforeCreatedAt:
              "2026-01-01T10:00:00.000Z",
          },
          tutorToken
        )
      )

      expect(response.status).toBe(400)
    })

    it("rejects a cursor without a timestamp", async () => {
      const response = await GET(
        createRequest(
          {
            roomId,
            beforeId: new Types.ObjectId().toString(),
          },
          tutorToken
        )
      )

      expect(response.status).toBe(400)
    })

    it("rejects an invalid cursor timestamp", async () => {
      const response = await GET(
        createRequest(
          {
            roomId,
            beforeCreatedAt: "invalid",
            beforeId: new Types.ObjectId().toString(),
          },
          tutorToken
        )
      )

      expect(response.status).toBe(400)
    })

    it("rejects an invalid cursor ObjectId", async () => {
      const response = await GET(
        createRequest(
          {
            roomId,
            beforeCreatedAt:
              "2026-01-01T10:00:00.000Z",
            beforeId: "invalid",
          },
          tutorToken
        )
      )

      expect(response.status).toBe(400)
    })
  })

  describe("room authorisation", () => {
    it("allows a tutor to retrieve private room history", async () => {
      await insertMessages(5)

      const response = await GET(
        createRequest({ roomId }, tutorToken)
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(5)
    })

    it("allows a pupil to retrieve their private room history", async () => {
      await insertMessages(5)

      const pupilToken = await getToken(
        fixtureIds.pupil1
      )

      const response = await GET(
        createRequest({ roomId }, pupilToken)
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(5)
    })

    it("allows a pupil to retrieve group room history", async () => {
      await getDatabase()
        .collection("messages")
        .insertOne(
          createMessage(1, {
            roomId: groupRoomId,
          })
        )

      const pupilToken = await getToken(
        fixtureIds.pupil2
      )

      const response = await GET(
        createRequest(
          { roomId: groupRoomId },
          pupilToken
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(1)
    })

    it("denies access to another pupil's private room", async () => {
      await insertMessages(5)

      const pupilToken = await getToken(
        fixtureIds.pupil2
      )

      const response = await GET(
        createRequest({ roomId }, pupilToken)
      )

      expect(response.status).toBe(403)

      const body = await response.json()

      expect(body.error.code).toBe("FORBIDDEN")

      expect(body.data).toBeUndefined()
    })

    it("denies access to an unknown room", async () => {
      const response = await GET(
        createRequest(
          { roomId: "T999__P999" },
          tutorToken
        )
      )

      expect(response.status).toBe(403)
    })

    it("denies access to a room without memberIds", async () => {
      await getDatabase()
        .collection("rooms")
        .updateOne(
          { id: roomId },
          {
            $unset: {
              memberIds: "",
            },
          }
        )

      const response = await GET(
        createRequest({ roomId }, tutorToken)
      )

      expect(response.status).toBe(403)
    })

    it("rechecks authorisation on subsequent pages", async () => {
      await insertMessages(25)

      const pupilToken = await getToken(
        fixtureIds.pupil1
      )

      const firstResponse = await GET(
        createRequest({ roomId }, pupilToken)
      )

      expect(firstResponse.status).toBe(200)

      const firstBody = await firstResponse.json()

      expect(firstBody.data.hasMore).toBe(true)

      await getDatabase()
        .collection<{
          id: string
          memberIds: string[]
        }>("rooms")
        .updateOne(
          { id: roomId },
          {
            $pull: {
              memberIds: fixtureIds.pupil1,
            },
          }
        )

      const secondResponse = await GET(
        createRequest(
          {
            roomId,
            ...firstBody.data.nextCursor,
          },
          pupilToken
        )
      )

      expect(secondResponse.status).toBe(403)
    })
  })

  describe("message retrieval", () => {
    it("returns an empty history for an empty room", async () => {
      const response = await GET(
        createRequest({ roomId }, tutorToken)
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body).toEqual({
        success: true,
        data: {
          roomId,
          records: [],
          hasMore: false,
          nextCursor: null,
        },
      })
    })

    it("returns the latest 20 messages by default", async () => {
      await insertMessages(50)

      const response = await GET(
        createRequest({ roomId }, tutorToken)
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(20)

      expect(body.data.records[0].id).toBe(
        "message-50"
      )

      expect(body.data.records[19].id).toBe(
        "message-31"
      )

      expect(body.data.hasMore).toBe(true)
    })

    it("supports a custom page size", async () => {
      await insertMessages(30)

      const response = await GET(
        createRequest(
          { roomId, limit: "10" },
          tutorToken
        )
      )

      const body = await response.json()

      expect(response.status).toBe(200)

      expect(body.data.records).toHaveLength(10)

      expect(body.data.records[0].id).toBe(
        "message-30"
      )

      expect(body.data.records[9].id).toBe(
        "message-21"
      )
    })

    it("supports the maximum page size", async () => {
      await insertMessages(60)

      const response = await GET(
        createRequest(
          { roomId, limit: "50" },
          tutorToken
        )
      )

      const body = await response.json()

      expect(response.status).toBe(200)

      expect(body.data.records).toHaveLength(50)

      expect(body.data.hasMore).toBe(true)
    })

    it("returns all messages when fewer than 20 exist", async () => {
      await insertMessages(12)

      const response = await GET(
        createRequest({ roomId }, tutorToken)
      )

      const body = await response.json()

      expect(body.data.records).toHaveLength(12)

      expect(body.data.hasMore).toBe(false)

      expect(body.data.nextCursor).toBeNull()
    })

    it("returns hasMore false when exactly 20 messages exist", async () => {
      await insertMessages(20)

      const response = await GET(
        createRequest({ roomId }, tutorToken)
      )

      const body = await response.json()

      expect(body.data.records).toHaveLength(20)

      expect(body.data.hasMore).toBe(false)

      expect(body.data.nextCursor).toBeNull()
    })

    it("excludes blocked messages and messages in moderation", async () => {
      await getDatabase()
        .collection("messages")
        .insertMany([
          createMessage(1),
          createMessage(2, {
            status: "blocked",
          }),
          createMessage(3, {
            status: "in moderation",
          }),
          createMessage(4),
        ])

      const response = await GET(
        createRequest({ roomId }, tutorToken)
      )

      const body = await response.json()

      expect(
        body.data.records.map(
          (message: { id: string }) => message.id
        )
      ).toEqual([
        "message-4",
        "message-1",
      ])
    })

    it("does not return messages from other rooms", async () => {
      await getDatabase()
        .collection("messages")
        .insertMany([
          createMessage(1),
          createMessage(2, {
            roomId: groupRoomId,
          }),
          createMessage(3, {
            roomId: otherPrivateRoomId,
          }),
        ])

      const response = await GET(
        createRequest({ roomId }, tutorToken)
      )

      const body = await response.json()

      expect(body.data.records).toHaveLength(1)

      expect(body.data.records[0].id).toBe(
        "message-1"
      )
    })

    it("retrieves historical messages without a date restriction", async () => {
      const timestamp = new Date(
        "2023-09-01T10:00:00.000Z"
      )

      await getDatabase()
        .collection("messages")
        .insertOne(
          createMessage(1, {
            createdAt: timestamp,
            updatedAt: timestamp,
            dateTime: timestamp,
          })
        )

      const response = await GET(
        createRequest({ roomId }, tutorToken)
      )

      const body = await response.json()

      expect(body.data.records).toHaveLength(1)

      expect(body.data.records[0].createdAt).toBe(
        timestamp.toISOString()
      )
    })

    it("sorts by createdAt rather than dateTime or updatedAt", async () => {
      await getDatabase()
        .collection("messages")
        .insertMany([
          createMessage(1, {
            dateTime: new Date(
              "2026-02-03T10:00:00.000Z"
            ),
            updatedAt: new Date(
              "2026-03-03T10:00:00.000Z"
            ),
          }),
          createMessage(2, {
            dateTime: new Date(
              "2026-02-02T10:00:00.000Z"
            ),
            updatedAt: new Date(
              "2026-03-02T10:00:00.000Z"
            ),
          }),
          createMessage(3, {
            dateTime: new Date(
              "2026-02-01T10:00:00.000Z"
            ),
            updatedAt: new Date(
              "2026-03-01T10:00:00.000Z"
            ),
          }),
        ])

      const response = await GET(
        createRequest({ roomId }, tutorToken)
      )

      const body = await response.json()

      expect(
        body.data.records.map(
          (message: { id: string }) => message.id
        )
      ).toEqual([
        "message-3",
        "message-2",
        "message-1",
      ])
    })
  })

  describe("cursor-based pagination", () => {
    it("generates the cursor from the last returned message", async () => {
      await insertMessages(25)

      const response = await GET(
        createRequest({ roomId }, tutorToken)
      )

      const body = await response.json()

      const lastMessage = body.data.records[19]

      expect(body.data.nextCursor).toEqual({
        beforeCreatedAt: lastMessage.createdAt,
        beforeId: lastMessage._id,
      })

      expect(lastMessage.id).toBe("message-6")
    })

    it("retrieves every message exactly once across multiple pages", async () => {
      await insertMessages(55)

      const firstResponse = await GET(
        createRequest({ roomId }, tutorToken)
      )

      expect(firstResponse.status).toBe(200)

      const firstBody = await firstResponse.json()

      expect(firstBody.data.records).toHaveLength(20)

      expect(firstBody.data.hasMore).toBe(true)

      const secondResponse = await GET(
        createRequest(
          {
            roomId,
            ...firstBody.data.nextCursor,
          },
          tutorToken
        )
      )

      expect(secondResponse.status).toBe(200)

      const secondBody = await secondResponse.json()

      expect(secondBody.data.records).toHaveLength(20)

      expect(secondBody.data.hasMore).toBe(true)

      const thirdResponse = await GET(
        createRequest(
          {
            roomId,
            ...secondBody.data.nextCursor,
          },
          tutorToken
        )
      )

      expect(thirdResponse.status).toBe(200)

      const thirdBody = await thirdResponse.json()

      expect(thirdBody.data.records).toHaveLength(15)

      expect(thirdBody.data.hasMore).toBe(false)

      expect(thirdBody.data.nextCursor).toBeNull()

      const records = [
        ...firstBody.data.records,
        ...secondBody.data.records,
        ...thirdBody.data.records,
      ]

      const ids = records.map(
        (message: { id: string }) => message.id
      )

      expect(ids).toHaveLength(55)

      expect(new Set(ids).size).toBe(55)

      expect(ids).toEqual(
        Array.from(
          { length: 55 },
          (_, index) => `message-${55 - index}`
        )
      )
    })

    it("handles identical createdAt timestamps across page boundaries", async () => {
      const timestamp = new Date(
        "2026-01-01T10:00:00.000Z"
      )

      const messages = Array.from(
        { length: 45 },
        (_, index) => createMessage(index + 1, {
          createdAt: timestamp,
        })
      )

      await getDatabase()
        .collection("messages")
        .insertMany(messages)

      const expectedIds = messages
        .map(message => message._id.toString())
        .sort()
        .reverse()

      const receivedIds: string[] = []

      let params: Record<string, string> = {
        roomId,
      }

      const pageSizes: number[] = []

      for (let page = 0; page < 3; page++) {
        const response = await GET(
          createRequest(params, tutorToken)
        )

        expect(response.status).toBe(200)

        const body = await response.json()

        pageSizes.push(body.data.records.length)

        receivedIds.push(
          ...body.data.records.map(
            (message: { _id: string }) => message._id
          )
        )

        if (!body.data.hasMore) {
          expect(body.data.nextCursor).toBeNull()

          break
        }

        expect(body.data.nextCursor).not.toBeNull()

        params = {
          roomId,
          ...body.data.nextCursor,
        }
      }

      expect(pageSizes).toEqual([20, 20, 5])

      expect(receivedIds).toHaveLength(45)

      expect(new Set(receivedIds).size).toBe(45)

      expect(receivedIds).toEqual(expectedIds)
    })

    it("handles mixed timestamps and identical timestamp boundaries", async () => {
      const messages = Array.from(
        { length: 65 },
        (_, index) => createMessage(index + 1, {
          createdAt: new Date(
            baseTimestamp +
            Math.floor(index / 25) * 1000
          ),
        })
      )

      await getDatabase()
        .collection("messages")
        .insertMany(messages)

      const expectedRecords = await getDatabase()
        .collection("messages")
        .find({ roomId })
        .sort({
          createdAt: -1,
          _id: -1,
        })
        .toArray()

      const expectedIds = expectedRecords.map(
        message => message._id.toString()
      )

      const receivedIds: string[] = []

      const pageSizes: number[] = []

      let params: Record<string, string> = {
        roomId,
      }

      for (let page = 0; page < 4; page++) {
        const response = await GET(
          createRequest(params, tutorToken)
        )

        expect(response.status).toBe(200)

        const body = await response.json()

        pageSizes.push(body.data.records.length)

        receivedIds.push(
          ...body.data.records.map(
            (message: { _id: string }) => message._id
          )
        )

        if (!body.data.hasMore) {
          expect(body.data.nextCursor).toBeNull()

          break
        }

        params = {
          roomId,
          ...body.data.nextCursor,
        }
      }

      expect(pageSizes).toEqual([20, 20, 20, 5])

      expect(receivedIds).toHaveLength(65)

      expect(new Set(receivedIds).size).toBe(65)

      expect(receivedIds).toEqual(expectedIds)
    })

    it("does not shift older pages when a new message is inserted", async () => {
      await insertMessages(35)

      const firstResponse = await GET(
        createRequest({ roomId }, tutorToken)
      )

      expect(firstResponse.status).toBe(200)

      const firstBody = await firstResponse.json()

      await getDatabase()
        .collection("messages")
        .insertOne(createMessage(36))

      const secondResponse = await GET(
        createRequest(
          {
            roomId,
            ...firstBody.data.nextCursor,
          },
          tutorToken
        )
      )

      expect(secondResponse.status).toBe(200)

      const secondBody = await secondResponse.json()

      expect(secondBody.data.records).toHaveLength(15)

      expect(secondBody.data.hasMore).toBe(false)

      const records = [
        ...firstBody.data.records,
        ...secondBody.data.records,
      ]

      const ids = records.map(
        (message: { id: string }) => message.id
      )

      expect(ids).toEqual(
        Array.from(
          { length: 35 },
          (_, index) => `message-${35 - index}`
        )
      )

      expect(ids).not.toContain("message-36")
    })

    it("supports pagination with a page size of one", async () => {
      await insertMessages(3)

      const receivedIds: string[] = []

      let params: Record<string, string> = {
        roomId,
        limit: "1",
      }

      for (let page = 0; page < 3; page++) {
        const response = await GET(
          createRequest(params, tutorToken)
        )

        expect(response.status).toBe(200)

        const body = await response.json()

        expect(body.data.records).toHaveLength(1)

        receivedIds.push(body.data.records[0].id)

        if (!body.data.hasMore) {
          expect(body.data.nextCursor).toBeNull()

          break
        }

        params = {
          roomId,
          limit: "1",
          ...body.data.nextCursor,
        }
      }

      expect(receivedIds).toEqual([
        "message-3",
        "message-2",
        "message-1",
      ])
    })

    it("returns an empty page when the cursor precedes all messages", async () => {
      await insertMessages(10)

      const response = await GET(
        createRequest(
          {
            roomId,
            beforeCreatedAt:
              "2023-01-01T00:00:00.000Z",
            beforeId: new Types.ObjectId().toString(),
          },
          tutorToken
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toEqual([])

      expect(body.data.hasMore).toBe(false)

      expect(body.data.nextCursor).toBeNull()
    })
  })

  describe("historical data compatibility", () => {
    it("retrieves historical messages without a logical message ID", async () => {
      const { id: _id, ...message } = createMessage(1)

      await getDatabase()
        .collection("messages")
        .insertOne(message)

      const response = await GET(
        createRequest({ roomId }, tutorToken)
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(1)

      expect(body.data.records[0].id).toBeUndefined()

      expect(body.data.records[0]._id).toBe(
        message._id.toString()
      )
    })

    it("paginates historical messages with duplicate logical IDs", async () => {
      const messages = [
        createMessage(1, {
          id: "duplicate-id",
        }),
        createMessage(2, {
          id: "duplicate-id",
        }),
      ]

      await getDatabase()
        .collection("messages")
        .insertMany(messages)

      const firstResponse = await GET(
        createRequest(
          { roomId, limit: "1" },
          tutorToken
        )
      )

      expect(firstResponse.status).toBe(200)

      const firstBody = await firstResponse.json()

      expect(firstBody.data.hasMore).toBe(true)

      const secondResponse = await GET(
        createRequest(
          {
            roomId,
            limit: "1",
            ...firstBody.data.nextCursor,
          },
          tutorToken
        )
      )

      expect(secondResponse.status).toBe(200)

      const secondBody = await secondResponse.json()

      expect(firstBody.data.records[0].id).toBe(
        "duplicate-id"
      )

      expect(secondBody.data.records[0].id).toBe(
        "duplicate-id"
      )

      expect(firstBody.data.records[0]._id).not.toBe(
        secondBody.data.records[0]._id
      )

      expect(secondBody.data.hasMore).toBe(false)
    })

    it("generates a cursor from a message without a logical ID", async () => {
      const { id: _id, ...message } = createMessage(2)

      await getDatabase()
        .collection("messages")
        .insertMany([
          createMessage(1),
          message,
        ])

      const firstResponse = await GET(
        createRequest(
          { roomId, limit: "1" },
          tutorToken
        )
      )

      expect(firstResponse.status).toBe(200)

      const firstBody = await firstResponse.json()

      expect(firstBody.data.records[0].id).toBeUndefined()

      expect(firstBody.data.nextCursor).toEqual({
        beforeCreatedAt: message.createdAt.toISOString(),
        beforeId: message._id.toString(),
      })

      const secondResponse = await GET(
        createRequest(
          {
            roomId,
            limit: "1",
            ...firstBody.data.nextCursor,
          },
          tutorToken
        )
      )

      expect(secondResponse.status).toBe(200)

      const secondBody = await secondResponse.json()

      expect(secondBody.data.records[0].id).toBe(
        "message-1"
      )

      expect(secondBody.data.hasMore).toBe(false)
    })
  })

  describe("response behaviour", () => {
    it("prevents caching of message history", async () => {
      const response = await GET(
        createRequest({ roomId }, tutorToken)
      )

      expect(response.status).toBe(200)

      expect(
        response.headers.get("Cache-Control")
      ).toBe("no-store")
    })

    it("does not modify messages when retrieving history", async () => {
      await insertMessages(25)

      const collection = getDatabase()
        .collection("messages")

      const before = await collection
        .find({ roomId })
        .sort({ _id: 1 })
        .toArray()

      const response = await GET(
        createRequest({ roomId }, tutorToken)
      )

      expect(response.status).toBe(200)

      const after = await collection
        .find({ roomId })
        .sort({ _id: 1 })
        .toArray()

      expect(after).toEqual(before)
    })
  })
})
