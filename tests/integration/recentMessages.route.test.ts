import {
  describe,
  expect,
  it,
  beforeEach,
} from "vitest"

import mongoose, { Types } from "mongoose"

import { GET } from "@/app/api/v01/messages/recent/route"
import { MESSAGING_CONFIG } from "@/lib/config/messaging"

import {
  fixtureIds,
  assertTestEnvironment,
} from "../fixtures/messaging.fixture"

const { pageSize, overlapMs, maxWindowMs } =
  MESSAGING_CONFIG.polling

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
  token?: string,
): Request {
  const url = new URL(
    "http://localhost:3000/api/v01/messages/recent",
  )

  Object.entries(params).forEach(([key, value]) => {
    url.searchParams.set(key, value)
  })

  const headers = new Headers()

  if (token) {
    headers.set("Authorization", `Bearer ${token}`)
  }

  return new Request(url, {
    method: "GET",
    headers,
  })
}

function createMessage(
  index: number,
  overrides: Record<string, unknown> = {},
) {
  const now = new Date(Date.now() - 1000)

  return {
    _id: new Types.ObjectId(),
    id: `message-${index}`,
    roomId: fixtureIds.privateRoom,
    senderId: fixtureIds.tutor,
    senderName: "Test Tutor",
    roomName: "Test Room",
    type: "onetoone",
    text: `Test message ${index}`,
    dateTime: now,
    files: [],
    status: "moderated",
    sendStatus: "sent",
    receivedBy: [fixtureIds.tutor],
    readBy: [fixtureIds.tutor],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

describe("GET /api/v01/messages/recent", () => {
  let since: string
  let tutorToken: string

  beforeEach(async () => {
    const database = getDatabase()

    since = new Date(Date.now() - 10000).toISOString()

    tutorToken = await getToken(fixtureIds.tutor)

    await database.collection("rooms").updateOne(
      { id: fixtureIds.privateRoom },
      {
        $set: {
          memberIds: [
            fixtureIds.tutor,
            fixtureIds.pupil1,
          ],
        },
      },
    )

    await database.collection("rooms").insertOne({
      id: fixtureIds.groupRoom,
      type: "group",
      memberIds: [
        fixtureIds.tutor,
        fixtureIds.pupil1,
        fixtureIds.pupil2,
      ],
      createdAt: new Date(),
      updatedAt: new Date(),
    })
  })

  describe("authentication and validation", () => {
    it("rejects unauthenticated requests", async () => {
      const response = await GET(
        createRequest({
          roomIds: fixtureIds.privateRoom,
          since,
        }),
      )

      expect(response.status).toBe(401)
    })

    it("rejects invalid authentication tokens", async () => {
      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
          },
          "invalid-token",
        ),
      )

      expect(response.status).toBe(401)
    })

    it("rejects missing room IDs", async () => {
      const response = await GET(
        createRequest({ since }, tutorToken),
      )

      expect(response.status).toBe(400)
    })

    it("rejects missing polling timestamps", async () => {
      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(400)
    })

    it("rejects incomplete continuation parameters", async () => {
      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
            until: new Date().toISOString(),
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(400)
    })
  })

  describe("room authorisation", () => {
    it("rejects access to another pupil's private room", async () => {
      const token = await getToken(fixtureIds.pupil2)

      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
          },
          token,
        ),
      )

      expect(response.status).toBe(403)
    })

    it("allows a pupil to retrieve their own private messages", async () => {
      await getDatabase()
        .collection("messages")
        .insertOne(createMessage(1))

      const token = await getToken(fixtureIds.pupil1)

      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
          },
          token,
        ),
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(1)
    })

    it("rejects the entire request if one room is forbidden", async () => {
      const token = await getToken(fixtureIds.pupil2)

      const response = await GET(
        createRequest(
          {
            roomIds: [
              fixtureIds.privateRoom,
              fixtureIds.groupRoom,
            ].join(","),
            since,
          },
          token,
        ),
      )

      expect(response.status).toBe(403)
    })

    it("rejects access to a room without memberIds", async () => {
      await getDatabase()
        .collection("rooms")
        .updateOne(
          { id: fixtureIds.privateRoom },
          { $unset: { memberIds: "" } },
        )

      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(403)
    })

    it("rejects access after membership is removed", async () => {
      const token = await getToken(fixtureIds.pupil1)

      const params = {
        roomIds: fixtureIds.privateRoom,
        since,
      }

      const firstResponse = await GET(
        createRequest(params, token),
      )

      expect(firstResponse.status).toBe(200)

      //await getDatabase()
        //.collection("rooms")
        //.updateOne(
          //{ id: fixtureIds.privateRoom },
          //{
            //$pull: {
              //memberIds: fixtureIds.pupil1,
            //},
          //},
        //)
        await getDatabase()
          .collection<{
            id: string
            memberIds: string[]
          }>("rooms")
          .updateOne(
            { id: fixtureIds.privateRoom },
            {
              $pull: {
              memberIds: fixtureIds.pupil1,
            },
          },
        )

      const secondResponse = await GET(
        createRequest(params, token),
      )

      expect(secondResponse.status).toBe(403)
    })
  })

  describe("message filtering", () => {
    it("returns an empty successful response", async () => {
      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(200)
      expect(response.headers.get("Cache-Control")).toBe("no-store")

      const body = await response.json()

      expect(body.success).toBe(true)
      expect(body.data.records).toEqual([])
      expect(body.data.hasMore).toBe(false)
      expect(body.data.requiresInitialisation).toBe(false)
      expect(body.data.continuation).toBeNull()
      expect(typeof body.data.nextCursor).toBe("string")
    })

    it("returns only moderated messages", async () => {
      await getDatabase()
        .collection("messages")
        .insertMany([
          createMessage(1),
          createMessage(2, {
            status: "in moderation",
          }),
          createMessage(3, {
            status: "blocked",
          }),
        ])

      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(1)
      expect(body.data.records[0].id).toBe("message-1")
    })

    it("returns messages only from requested rooms", async () => {
      await getDatabase()
        .collection("messages")
        .insertMany([
          createMessage(1),
          createMessage(2, {
            roomId: fixtureIds.groupRoom,
          }),
          createMessage(3, {
            roomId: "T999__P999",
          }),
        ])

      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(1)
      expect(body.data.records[0].id).toBe("message-1")
    })

    it("retrieves messages from multiple authorised rooms", async () => {
      await getDatabase()
        .collection("messages")
        .insertMany([
          createMessage(1),
          createMessage(2, {
            roomId: fixtureIds.groupRoom,
          }),
        ])

      const response = await GET(
        createRequest(
          {
            roomIds: [
              fixtureIds.privateRoom,
              fixtureIds.groupRoom,
            ].join(","),
            since,
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(2)

      expect(body.data.records).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: "message-1",
          }),
          expect.objectContaining({
            id: "message-2",
          }),
        ]),
      )
    })

    it("returns old messages that have recently been updated", async () => {
      const historicalDate = new Date(
        Date.now() - 90 * 24 * 60 * 60 * 1000,
      )

      await getDatabase()
        .collection("messages")
        .insertOne(
          createMessage(1, {
            createdAt: historicalDate,
            dateTime: historicalDate,
          }),
        )

      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(1)
      expect(body.data.records[0].id).toBe("message-1")
    })
  })

  describe("polling windows", () => {
    it("includes the lower boundary and excludes older messages", async () => {
      const lowerBoundary =
        new Date(since).getTime() - overlapMs

      await getDatabase()
        .collection("messages")
        .insertMany([
          createMessage(1, {
            updatedAt: new Date(lowerBoundary - 1),
          }),
          createMessage(2, {
            updatedAt: new Date(lowerBoundary),
          }),
          createMessage(3, {
            updatedAt: new Date(lowerBoundary + 1),
          }),
        ])

      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(2)
      expect(body.data.records[0].id).toBe("message-2")
      expect(body.data.records[1].id).toBe("message-3")
    })

    it("excludes messages beyond the upper polling boundary", async () => {
      const until = new Date(Date.now() - 2000)

      await getDatabase()
        .collection("messages")
        .insertMany([
          createMessage(1, {
            updatedAt: new Date(until.getTime() - 1),
          }),
          createMessage(2, {
            updatedAt: until,
          }),
          createMessage(3, {
            updatedAt: new Date(until.getTime() + 1),
          }),
        ])

      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
            until: until.toISOString(),
            afterUpdatedAt: since,
            afterId: "000000000000000000000000",
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(1)
      expect(body.data.records[0].id).toBe("message-1")
      expect(body.data.nextCursor).toBe(until.toISOString())
    })

    it("requires initialisation for expired polling windows", async () => {
      const expiredSince = new Date(
        Date.now() - maxWindowMs - 1000,
      ).toISOString()

      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since: expiredSince,
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data).toEqual({
        records: [],
        nextCursor: null,
        hasMore: false,
        requiresInitialisation: true,
        continuation: null,
      })
    })
  })

  describe("pagination", () => {
    it("returns exactly one complete page without a continuation", async () => {
      const messages = Array.from(
        { length: pageSize },
        (_, index) => createMessage(index + 1),
      )

      await getDatabase()
        .collection("messages")
        .insertMany(messages)

      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(pageSize)
      expect(body.data.hasMore).toBe(false)
      expect(body.data.continuation).toBeNull()
      expect(body.data.nextCursor).not.toBeNull()
    })

    it("paginates messages with identical timestamps without duplicates or omissions", async () => {
      const timestamp = new Date(Date.now() - 1000)

      const messages = Array.from(
        { length: pageSize * 2 + 25 },
        (_, index) =>
          createMessage(index + 1, {
            updatedAt: timestamp,
            roomId:
              index % 2 === 0
                ? fixtureIds.privateRoom
                : fixtureIds.groupRoom,
          }),
      )

      await getDatabase()
        .collection("messages")
        .insertMany(messages)

      const params = {
        roomIds: [
          fixtureIds.privateRoom,
          fixtureIds.groupRoom,
        ].join(","),
        since,
      }

      const firstResponse = await GET(
        createRequest(params, tutorToken),
      )

      expect(firstResponse.status).toBe(200)

      const firstBody = await firstResponse.json()

      expect(firstBody.data.records).toHaveLength(pageSize)
      expect(firstBody.data.hasMore).toBe(true)
      expect(firstBody.data.nextCursor).toBeNull()

      const originalBoundary =
        firstBody.data.continuation.until

      const secondResponse = await GET(
        createRequest(
          {
            ...params,
            ...firstBody.data.continuation,
          },
          tutorToken,
        ),
      )

      expect(secondResponse.status).toBe(200)

      const secondBody = await secondResponse.json()

      expect(secondBody.data.records).toHaveLength(pageSize)
      expect(secondBody.data.hasMore).toBe(true)

      expect(secondBody.data.continuation.until).toBe(
        originalBoundary,
      )

      const thirdResponse = await GET(
        createRequest(
          {
            ...params,
            ...secondBody.data.continuation,
          },
          tutorToken,
        ),
      )

      expect(thirdResponse.status).toBe(200)

      const thirdBody = await thirdResponse.json()

      expect(thirdBody.data.records).toHaveLength(25)
      expect(thirdBody.data.hasMore).toBe(false)
      expect(thirdBody.data.continuation).toBeNull()

      expect(thirdBody.data.nextCursor).toBe(
        originalBoundary,
      )

      const allRecords = [
        ...firstBody.data.records,
        ...secondBody.data.records,
        ...thirdBody.data.records,
      ]

      const returnedIds = allRecords.map(
        (message: { _id: string }) => message._id,
      )

      const expectedIds = messages
        .map(message => message._id.toString())
        .sort()

      expect(returnedIds).toHaveLength(messages.length)

      expect(new Set(returnedIds).size).toBe(
        messages.length,
      )

      expect(returnedIds).toEqual(expectedIds)
    })
  })

  describe("historical data", () => {
    it("retrieves historical messages without application IDs", async () => {
      const { id: _id, ...historicalMessage } =
        createMessage(1)

      await getDatabase()
        .collection("messages")
        .insertOne(historicalMessage)

      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(1)

      expect(body.data.records[0]._id).toBe(
        historicalMessage._id.toString(),
      )

      expect(body.data.records[0]).not.toHaveProperty("id")
    })

    it("does not collapse messages with duplicate application IDs", async () => {
      await getDatabase()
        .collection("messages")
        .insertMany([
          createMessage(1, {
            id: "duplicate-id",
          }),
          createMessage(2, {
            id: "duplicate-id",
          }),
        ])

      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toHaveLength(2)

      expect(body.data.records[0]._id).not.toBe(
        body.data.records[1]._id,
      )
    })
  })

  describe("read-only behaviour", () => {
    it("does not modify messages, rooms or sessions during polling", async () => {
      const database = getDatabase()

      await database
        .collection("messages")
        .insertOne(createMessage(1))

      const messagesBefore = await database
        .collection("messages")
        .find({})
        .sort({ _id: 1 })
        .toArray()

      const roomsBefore = await database
        .collection("rooms")
        .find({})
        .sort({ _id: 1 })
        .toArray()

      const sessionsBefore = await database
        .collection("apisessions")
        .find({})
        .sort({ _id: 1 })
        .toArray()

      const response = await GET(
        createRequest(
          {
            roomIds: fixtureIds.privateRoom,
            since,
          },
          tutorToken,
        ),
      )

      expect(response.status).toBe(200)

      const messagesAfter = await database
        .collection("messages")
        .find({})
        .sort({ _id: 1 })
        .toArray()

      const roomsAfter = await database
        .collection("rooms")
        .find({})
        .sort({ _id: 1 })
        .toArray()

      const sessionsAfter = await database
        .collection("apisessions")
        .find({})
        .sort({ _id: 1 })
        .toArray()

      expect(messagesAfter).toEqual(messagesBefore)
      expect(roomsAfter).toEqual(roomsBefore)
      expect(sessionsAfter).toEqual(sessionsBefore)
    })
  })
})
