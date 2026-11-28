import {
  beforeEach,
  describe,
  expect,
  it,
} from "vitest"

import mongoose, { Types } from "mongoose"

import {
  PATCH as receivedPATCH,
} from "@/app/api/v01/messages/received/route"

import {
  PATCH as readPATCH,
} from "@/app/api/v01/messages/read/route"

import {
  fixtureIds,
  assertTestEnvironment,
} from "../fixtures/messaging.fixture"

const roomId = fixtureIds.privateRoom
const groupRoomId = fixtureIds.groupRoom

type AcknowledgementType = "read" | "received"

function getDatabase() {
  assertTestEnvironment()

  const database = mongoose.connection.db

  if (
    !database ||
    database.databaseName !== "messaging_test"
  ) {
    throw new Error("Invalid integration test database")
  }

  return database
}

async function getToken(
  userId: string
): Promise<string> {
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
  type: AcknowledgementType,
  data: unknown,
  token?: string
): Request {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  }

  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  return new Request(
    `http://localhost:3000/api/v01/messages/${type}`,
    {
      method: "PATCH",
      headers,
      body: JSON.stringify(data),
    }
  )
}

function createMessage(
  index: number,
  overrides: Record<string, unknown> = {}
) {
  const timestamp = new Date(
    Date.now() - 60000 + index * 1000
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
    receivedBy: [fixtureIds.tutor],
    readBy: [fixtureIds.tutor],
    dateTime: timestamp,
    createdAt: timestamp,
    updatedAt: timestamp,
    ...overrides,
  }
}

async function insertMessage(
  index: number,
  overrides: Record<string, unknown> = {}
) {
  const message = createMessage(index, overrides)

  await getDatabase()
    .collection("messages")
    .insertOne(message)

  return message
}

async function findMessage(id: Types.ObjectId) {
  const message = await getDatabase()
    .collection("messages")
    .findOne({
      _id: id,
    })

  if (!message) {
    throw new Error("Test message not found")
  }

  return message
}

describe("Message acknowledgement endpoints", () => {
  let tutorToken: string
  let pupil1Token: string
  let pupil2Token: string

  beforeEach(async () => {
    tutorToken = await getToken(fixtureIds.tutor)

    pupil1Token = await getToken(fixtureIds.pupil1)

    pupil2Token = await getToken(fixtureIds.pupil2)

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

    await database.collection("rooms").insertOne({
      id: groupRoomId,
      type: "group",
      memberIds: [
        fixtureIds.tutor,
        fixtureIds.pupil1,
        fixtureIds.pupil2,
      ],
    })
  })

  describe("authentication", () => {
    it("rejects unauthenticated received requests", async () => {
      const response = await receivedPATCH(
        createRequest("received", {
          messageIds: [
            new Types.ObjectId().toString(),
          ],
        })
      )

      expect(response.status).toBe(401)
    })

    it("rejects unauthenticated read requests", async () => {
      const response = await readPATCH(
        createRequest("read", {
          messageIds: [
            new Types.ObjectId().toString(),
          ],
        })
      )

      expect(response.status).toBe(401)
    })

    it("rejects invalid authentication tokens", async () => {
      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: [
              new Types.ObjectId().toString(),
            ],
          },
          "invalid-token"
        )
      )

      expect(response.status).toBe(401)
    })

    it("rejects a valid token after its session is deleted", async () => {
      await getDatabase()
        .collection("apisessions")
        .deleteOne({
          "user.Id": fixtureIds.pupil1,
        })

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              new Types.ObjectId().toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(401)
    })
  })

  describe("request validation", () => {
    it("rejects malformed JSON", async () => {
      const request = new Request(
        "http://localhost:3000/api/v01/messages/read",
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${pupil1Token}`,
            "Content-Type": "application/json",
          },
          body: "{invalid-json",
        }
      )

      const response = await readPATCH(request)

      expect(response.status).toBe(400)

      const body = await response.json()

      expect(body.error.code).toBe("BAD_REQUEST")
    })

    it.each([
      ["missing messageIds", {}],
      ["empty messageIds", { messageIds: [] }],
      ["invalid ObjectId", {
        messageIds: ["invalid"],
      }],
      ["non-array messageIds", {
        messageIds: "invalid",
      }],
      ["numeric message identifier", {
        messageIds: [123],
      }],
      ["more than 500 identifiers", {
        messageIds: Array.from(
          { length: 501 },
          () => new Types.ObjectId().toString()
        ),
      }],
      ["more than 500 duplicate identifiers", {
        messageIds: Array(501).fill(
          "674823abc123456789012345"
        ),
      }],
    ])("rejects %s", async (_name, data) => {
      const response = await receivedPATCH(
        createRequest(
          "received",
          data,
          pupil1Token
        )
      )

      expect(response.status).toBe(400)

      const body = await response.json()

      expect(body.error.code)
        .toBe("VALIDATION_ERROR")
    })

    it("rejects a client-supplied userId", async () => {
      const message = await insertMessage(1)

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              message._id.toString(),
            ],
            userId: fixtureIds.pupil2,
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(400)

      const stored = await findMessage(message._id)

      expect(stored.readBy).toEqual([
        fixtureIds.tutor,
      ])

      expect(stored.receivedBy).toEqual([
        fixtureIds.tutor,
      ])
    })

    it("rejects a client-supplied updateType", async () => {
      const message = await insertMessage(1)

      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: [
              message._id.toString(),
            ],
            updateType: "readBy",
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(400)

      const stored = await findMessage(message._id)

      expect(stored.readBy).toEqual([
        fixtureIds.tutor,
      ])

      expect(stored.receivedBy).toEqual([
        fixtureIds.tutor,
      ])
    })
  })

  describe("room authorisation", () => {
    it("allows a pupil to acknowledge a private room message", async () => {
      const message = await insertMessage(1)

      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const stored = await findMessage(message._id)

      expect(stored.receivedBy).toContain(
        fixtureIds.pupil1
      )
    })

    it("allows a pupil to acknowledge a group room message", async () => {
      const message = await insertMessage(1, {
        roomId: groupRoomId,
        type: "group",
      })

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil2Token
        )
      )

      expect(response.status).toBe(200)

      const stored = await findMessage(message._id)

      expect(stored.readBy).toContain(
        fixtureIds.pupil2
      )

      expect(stored.receivedBy).toContain(
        fixtureIds.pupil2
      )
    })

    it("allows a tutor to acknowledge a pupil message", async () => {
      const message = await insertMessage(1, {
        senderId: fixtureIds.pupil1,
        senderName: "Test Pupil",
        receivedBy: [fixtureIds.pupil1],
        readBy: [fixtureIds.pupil1],
      })

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          tutorToken
        )
      )

      expect(response.status).toBe(200)

      const stored = await findMessage(message._id)

      expect(stored.readBy).toContain(
        fixtureIds.tutor
      )

      expect(stored.receivedBy).toContain(
        fixtureIds.tutor
      )
    })

    it("rejects a pupil outside the private room", async () => {
      const message = await insertMessage(1)

      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil2Token
        )
      )

      expect(response.status).toBe(403)

      const stored = await findMessage(message._id)

      expect(stored.receivedBy).toEqual([
        fixtureIds.tutor,
      ])
    })

    it("rejects access after room membership is removed", async () => {
      const message = await insertMessage(1)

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

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(403)

      const stored = await findMessage(message._id)

      expect(stored.readBy).toEqual([
        fixtureIds.tutor,
      ])
    })

    it("rejects rooms without memberIds", async () => {
      const message = await insertMessage(1)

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

      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(403)

      const stored = await findMessage(message._id)

      expect(stored.receivedBy).toEqual([
        fixtureIds.tutor,
      ])
    })

    it("rejects the entire batch if one room is unauthorised", async () => {
      const privateMessage = await insertMessage(1)

      const groupMessage = await insertMessage(2, {
        roomId: groupRoomId,
        type: "group",
      })

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              groupMessage._id.toString(),
              privateMessage._id.toString(),
            ],
          },
          pupil2Token
        )
      )

      expect(response.status).toBe(403)

      const storedPrivate = await findMessage(
        privateMessage._id
      )

      const storedGroup = await findMessage(
        groupMessage._id
      )

      expect(storedPrivate.readBy).toEqual([
        fixtureIds.tutor,
      ])

      expect(storedGroup.readBy).toEqual([
        fixtureIds.tutor,
      ])

      expect(storedGroup.receivedBy).toEqual([
        fixtureIds.tutor,
      ])
    })
  })

  describe("message availability", () => {
    it("rejects a nonexistent message", async () => {
      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: [
              new Types.ObjectId().toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(403)
    })

    it.each([
      "blocked",
      "in moderation",
    ])("rejects a message with status %s", async status => {
      const message = await insertMessage(1, {
        status,
      })

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(403)

      const stored = await findMessage(message._id)

      expect(stored.readBy).toEqual([
        fixtureIds.tutor,
      ])

      expect(stored.receivedBy).toEqual([
        fixtureIds.tutor,
      ])
    })

    it("rejects the entire batch when one message is missing", async () => {
      const message = await insertMessage(1)

      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: [
              message._id.toString(),
              new Types.ObjectId().toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(403)

      const stored = await findMessage(message._id)

      expect(stored.receivedBy).toEqual([
        fixtureIds.tutor,
      ])
    })

    it("rejects the entire batch when one message is blocked", async () => {
      const moderated = await insertMessage(1)

      const blocked = await insertMessage(2, {
        status: "blocked",
      })

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              moderated._id.toString(),
              blocked._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(403)

      const stored = await findMessage(
        moderated._id
      )

      expect(stored.readBy).toEqual([
        fixtureIds.tutor,
      ])

      expect(stored.receivedBy).toEqual([
        fixtureIds.tutor,
      ])
    })
  })

  describe("received acknowledgements", () => {
    it("updates receivedBy without updating readBy", async () => {
      const message = await insertMessage(1)

      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body).toEqual({
        success: true,
        data: {
          requestedCount: 1,
          modifiedCount: 1,
          unchangedCount: 0,
        },
      })

      const stored = await findMessage(message._id)

      expect(stored.receivedBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ])

      expect(stored.readBy).toEqual([
        fixtureIds.tutor,
      ])
    })

    it("acknowledges multiple messages in one request", async () => {
      const messages = Array.from(
        { length: 20 },
        (_, index) => createMessage(index + 1)
      )

      await getDatabase()
        .collection("messages")
        .insertMany(messages)

      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: messages.map(
              message => message._id.toString()
            ),
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data).toEqual({
        requestedCount: 20,
        modifiedCount: 20,
        unchangedCount: 0,
      })

      const count = await getDatabase()
        .collection("messages")
        .countDocuments({
          roomId,
          receivedBy: fixtureIds.pupil1,
        })

      expect(count).toBe(20)
    })

    it("acknowledges messages across multiple rooms", async () => {
      const privateMessage = await insertMessage(1)

      const groupMessage = await insertMessage(2, {
        roomId: groupRoomId,
        type: "group",
      })

      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: [
              privateMessage._id.toString(),
              groupMessage._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data).toEqual({
        requestedCount: 2,
        modifiedCount: 2,
        unchangedCount: 0,
      })

      const storedPrivate = await findMessage(
        privateMessage._id
      )

      const storedGroup = await findMessage(
        groupMessage._id
      )

      expect(storedPrivate.receivedBy)
        .toContain(fixtureIds.pupil1)

      expect(storedGroup.receivedBy)
        .toContain(fixtureIds.pupil1)
    })

    it("preserves existing acknowledgements from other users", async () => {
      const message = await insertMessage(1, {
        roomId: groupRoomId,
        receivedBy: [
          fixtureIds.tutor,
          fixtureIds.pupil2,
        ],
      })

      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const stored = await findMessage(message._id)

      expect(stored.receivedBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil2,
        fixtureIds.pupil1,
      ])
    })
  })

  describe("read acknowledgements", () => {
    it("updates both readBy and receivedBy", async () => {
      const message = await insertMessage(1)

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data).toEqual({
        requestedCount: 1,
        modifiedCount: 1,
        unchangedCount: 0,
      })

      const stored = await findMessage(message._id)

      expect(stored.readBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ])

      expect(stored.receivedBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ])
    })

    it("does not duplicate an existing received acknowledgement", async () => {
      const message = await insertMessage(1, {
        receivedBy: [
          fixtureIds.tutor,
          fixtureIds.pupil1,
        ],
      })

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const stored = await findMessage(message._id)

      expect(stored.receivedBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ])

      expect(stored.readBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ])
    })

    it("repairs a missing received acknowledgement", async () => {
      const message = await insertMessage(1, {
        readBy: [
          fixtureIds.tutor,
          fixtureIds.pupil1,
        ],
        receivedBy: [
          fixtureIds.tutor,
        ],
      })

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.modifiedCount).toBe(1)

      const stored = await findMessage(message._id)

      expect(stored.readBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ])

      expect(stored.receivedBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ])
    })

    it("marks multiple messages as read", async () => {
      const messages = Array.from(
        { length: 20 },
        (_, index) => createMessage(index + 1)
      )

      await getDatabase()
        .collection("messages")
        .insertMany(messages)

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: messages.map(
              message => message._id.toString()
            ),
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data).toEqual({
        requestedCount: 20,
        modifiedCount: 20,
        unchangedCount: 0,
      })

      const count = await getDatabase()
        .collection("messages")
        .countDocuments({
          roomId,
          readBy: fixtureIds.pupil1,
          receivedBy: fixtureIds.pupil1,
        })

      expect(count).toBe(20)
    })
  })

  describe("batch handling", () => {
    it("deduplicates repeated message identifiers", async () => {
      const message = await insertMessage(1)

      const id = message._id.toString()

      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: [id, id, id],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data).toEqual({
        requestedCount: 1,
        modifiedCount: 1,
        unchangedCount: 0,
      })

      const stored = await findMessage(message._id)

      expect(stored.receivedBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ])
    })

    it("normalises uppercase ObjectIds", async () => {
      const message = await insertMessage(1)

      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: [
              message._id.toString().toUpperCase(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const stored = await findMessage(message._id)

      expect(stored.receivedBy).toContain(
        fixtureIds.pupil1
      )
    })

    it("returns correct counts for partially acknowledged batches", async () => {
      const first = await insertMessage(1, {
        receivedBy: [
          fixtureIds.tutor,
          fixtureIds.pupil1,
        ],
      })

      const second = await insertMessage(2)

      const third = await insertMessage(3)

      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: [
              first._id.toString(),
              second._id.toString(),
              third._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data).toEqual({
        requestedCount: 3,
        modifiedCount: 2,
        unchangedCount: 1,
      })
    })

    it("accepts a batch of exactly 500 messages", async () => {
      const messages = Array.from(
        { length: 500 },
        (_, index) => createMessage(index + 1)
      )

      await getDatabase()
        .collection("messages")
        .insertMany(messages)

      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: messages.map(
              message => message._id.toString()
            ),
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data).toEqual({
        requestedCount: 500,
        modifiedCount: 500,
        unchangedCount: 0,
      })

      const count = await getDatabase()
        .collection("messages")
        .countDocuments({
          roomId,
          receivedBy: fixtureIds.pupil1,
        })

      expect(count).toBe(500)
    })
  })

  describe("historical messages", () => {
    it("acknowledges messages without a logical id", async () => {
      const message = createMessage(1)

      Reflect.deleteProperty(message, "id")

      await getDatabase()
        .collection("messages")
        .insertOne(message)

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const stored = await findMessage(message._id)

      expect(stored.id).toBeUndefined()

      expect(stored.readBy).toContain(
        fixtureIds.pupil1
      )

      expect(stored.receivedBy).toContain(
        fixtureIds.pupil1
      )
    })

    it("acknowledges only the requested message when logical IDs are duplicated", async () => {
      const first = await insertMessage(1, {
        id: "duplicate-message-id",
      })

      const second = await insertMessage(2, {
        id: "duplicate-message-id",
      })

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              first._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const storedFirst = await findMessage(
        first._id
      )

      const storedSecond = await findMessage(
        second._id
      )

      expect(storedFirst.readBy).toContain(
        fixtureIds.pupil1
      )

      expect(storedSecond.readBy).not.toContain(
        fixtureIds.pupil1
      )

      expect(storedSecond.receivedBy).not.toContain(
        fixtureIds.pupil1
      )
    })

    it("creates acknowledgement arrays when they are missing", async () => {
      const message = createMessage(1)

      Reflect.deleteProperty(message, "readBy")

      Reflect.deleteProperty(message, "receivedBy")

      await getDatabase()
        .collection("messages")
        .insertOne(message)

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const stored = await findMessage(message._id)

      expect(stored.readBy).toEqual([
        fixtureIds.pupil1,
      ])

      expect(stored.receivedBy).toEqual([
        fixtureIds.pupil1,
      ])
    })
  })

  describe("data integrity", () => {
    it("preserves unrelated message attributes", async () => {
      const message = await insertMessage(1)

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const stored = await findMessage(message._id)

      expect(stored.id).toBe(message.id)
      expect(stored.text).toBe(message.text)
      expect(stored.roomId).toBe(message.roomId)
      expect(stored.senderId).toBe(message.senderId)
      expect(stored.senderName).toBe(message.senderName)
      expect(stored.status).toBe(message.status)
      expect(stored.sendStatus).toBe(message.sendStatus)
      expect(stored.files).toEqual(message.files)
      expect(stored.dateTime).toEqual(message.dateTime)
      expect(stored.createdAt).toEqual(message.createdAt)
    })

    it("does not modify embedded room messages", async () => {
      const database = getDatabase()

      const message = await insertMessage(1)

      const roomBefore = await database
        .collection("rooms")
        .findOne({ id: roomId })

      expect(roomBefore).not.toBeNull()

      expect(roomBefore?.messages).toBeDefined()

      const response = await readPATCH(
        createRequest(
          "read",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const roomAfter = await database
        .collection("rooms")
        .findOne({ id: roomId })

      expect(roomAfter).toEqual(roomBefore)
    })

    it("returns a non-cacheable response", async () => {
      const message = await insertMessage(1)

      const response = await receivedPATCH(
        createRequest(
          "received",
          {
            messageIds: [
              message._id.toString(),
            ],
          },
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      expect(
        response.headers.get("Cache-Control")
      ).toBe("no-store")
    })
  })
})
