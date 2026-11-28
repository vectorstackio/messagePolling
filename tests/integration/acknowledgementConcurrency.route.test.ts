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

const roomId = fixtureIds.groupRoom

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
  messageIds: string[],
  token: string
): Request {
  return new Request(
    `http://localhost:3000/api/v01/messages/${type}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messageIds,
      }),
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
    roomName: "Test Group",
    type: "group",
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

describe("Acknowledgement concurrency and idempotency", () => {
  let pupil1Token: string
  let pupil2Token: string

  beforeEach(async () => {
    pupil1Token = await getToken(
      fixtureIds.pupil1
    )

    pupil2Token = await getToken(
      fixtureIds.pupil2
    )

    await getDatabase()
      .collection("rooms")
      .insertOne({
        id: roomId,
        type: "group",
        memberIds: [
          fixtureIds.tutor,
          fixtureIds.pupil1,
          fixtureIds.pupil2,
        ],
      })
  })

  describe("concurrent acknowledgements", () => {
    it("preserves concurrent received acknowledgements from different pupils", async () => {
      const message = await insertMessage(1)

      const messageIds = [
        message._id.toString(),
      ]

      const responses = await Promise.all([
        receivedPATCH(
          createRequest(
            "received",
            messageIds,
            pupil1Token
          )
        ),
        receivedPATCH(
          createRequest(
            "received",
            messageIds,
            pupil2Token
          )
        ),
      ])

      for (const response of responses) {
        expect(response.status).toBe(200)

        const body = await response.json()

        expect(body.data.modifiedCount).toBe(1)
      }

      const stored = await findMessage(message._id)

      expect(stored.receivedBy).toHaveLength(3)

      expect(stored.receivedBy).toEqual(
        expect.arrayContaining([
          fixtureIds.tutor,
          fixtureIds.pupil1,
          fixtureIds.pupil2,
        ])
      )

      expect(stored.readBy).toEqual([
        fixtureIds.tutor,
      ])
    })

    it("preserves concurrent read acknowledgements from different pupils", async () => {
      const message = await insertMessage(1)

      const messageIds = [
        message._id.toString(),
      ]

      const responses = await Promise.all([
        readPATCH(
          createRequest(
            "read",
            messageIds,
            pupil1Token
          )
        ),
        readPATCH(
          createRequest(
            "read",
            messageIds,
            pupil2Token
          )
        ),
      ])

      for (const response of responses) {
        expect(response.status).toBe(200)

        const body = await response.json()

        expect(body.data.modifiedCount).toBe(1)
      }

      const stored = await findMessage(message._id)

      const expectedUsers = [
        fixtureIds.tutor,
        fixtureIds.pupil1,
        fixtureIds.pupil2,
      ]

      expect(stored.readBy).toHaveLength(3)

      expect(stored.receivedBy).toHaveLength(3)

      expect(stored.readBy).toEqual(
        expect.arrayContaining(expectedUsers)
      )

      expect(stored.receivedBy).toEqual(
        expect.arrayContaining(expectedUsers)
      )
    })

    it("handles concurrent read and received acknowledgements from different pupils", async () => {
      const message = await insertMessage(1)

      const messageIds = [
        message._id.toString(),
      ]

      const responses = await Promise.all([
        readPATCH(
          createRequest(
            "read",
            messageIds,
            pupil1Token
          )
        ),
        receivedPATCH(
          createRequest(
            "received",
            messageIds,
            pupil2Token
          )
        ),
      ])

      for (const response of responses) {
        expect(response.status).toBe(200)
      }

      const stored = await findMessage(message._id)

      expect(stored.readBy).toHaveLength(2)

      expect(stored.readBy).toEqual(
        expect.arrayContaining([
          fixtureIds.tutor,
          fixtureIds.pupil1,
        ])
      )

      expect(stored.receivedBy).toHaveLength(3)

      expect(stored.receivedBy).toEqual(
        expect.arrayContaining([
          fixtureIds.tutor,
          fixtureIds.pupil1,
          fixtureIds.pupil2,
        ])
      )
    })

    it("handles concurrent read and received acknowledgements from the same pupil", async () => {
      const message = await insertMessage(1)

      const messageIds = [
        message._id.toString(),
      ]

      const responses = await Promise.all([
        readPATCH(
          createRequest(
            "read",
            messageIds,
            pupil1Token
          )
        ),
        receivedPATCH(
          createRequest(
            "received",
            messageIds,
            pupil1Token
          )
        ),
      ])

      for (const response of responses) {
        expect(response.status).toBe(200)
      }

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

    it.each([
      "received",
      "read",
    ] as const)("handles 20 simultaneous duplicate %s requests", async type => {
      const message = await insertMessage(1)

      const messageIds = [
        message._id.toString(),
      ]

      const handler =
        type === "read"
          ? readPATCH
          : receivedPATCH

      const responses = await Promise.all(
        Array.from(
          { length: 20 },
          () => handler(
            createRequest(
              type,
              messageIds,
              pupil1Token
            )
          )
        )
      )

      let modifiedCount = 0
      let unchangedCount = 0

      for (const response of responses) {
        expect(response.status).toBe(200)

        const body = await response.json()

        modifiedCount += body.data.modifiedCount
        unchangedCount += body.data.unchangedCount
      }

      expect(modifiedCount).toBe(1)

      expect(unchangedCount).toBe(19)

      const stored = await findMessage(message._id)

      expect(stored.receivedBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ])

      if (type === "read") {
        expect(stored.readBy).toEqual([
          fixtureIds.tutor,
          fixtureIds.pupil1,
        ])
      } else {
        expect(stored.readBy).toEqual([
          fixtureIds.tutor,
        ])
      }
    })

    it("preserves acknowledgements across concurrent batches", async () => {
      const messages = Array.from(
        { length: 50 },
        (_, index) => createMessage(index + 1)
      )

      await getDatabase()
        .collection("messages")
        .insertMany(messages)

      const messageIds = messages.map(
        message => message._id.toString()
      )

      const responses = await Promise.all([
        readPATCH(
          createRequest(
            "read",
            messageIds,
            pupil1Token
          )
        ),
        readPATCH(
          createRequest(
            "read",
            messageIds,
            pupil2Token
          )
        ),
      ])

      for (const response of responses) {
        expect(response.status).toBe(200)

        const body = await response.json()

        expect(body.data).toEqual({
          requestedCount: 50,
          modifiedCount: 50,
          unchangedCount: 0,
        })
      }

      const records = await getDatabase()
        .collection("messages")
        .find({ roomId })
        .toArray()

      expect(records).toHaveLength(50)

      const expectedUsers = [
        fixtureIds.tutor,
        fixtureIds.pupil1,
        fixtureIds.pupil2,
      ]

      for (const record of records) {
        expect(record.readBy).toHaveLength(3)

        expect(record.receivedBy).toHaveLength(3)

        expect(record.readBy).toEqual(
          expect.arrayContaining(expectedUsers)
        )

        expect(record.receivedBy).toEqual(
          expect.arrayContaining(expectedUsers)
        )
      }
    })
  })

  describe("timestamp behaviour", () => {
    it("updates updatedAt for a new received acknowledgement", async () => {
      const message = await insertMessage(1)

      const response = await receivedPATCH(
        createRequest(
          "received",
          [message._id.toString()],
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const stored = await findMessage(message._id)

      expect(stored.updatedAt.getTime())
        .toBeGreaterThan(
          message.updatedAt.getTime()
        )

      expect(stored.createdAt)
        .toEqual(message.createdAt)

      expect(stored.dateTime)
        .toEqual(message.dateTime)
    })

    it("updates updatedAt for a new read acknowledgement", async () => {
      const message = await insertMessage(1)

      const response = await readPATCH(
        createRequest(
          "read",
          [message._id.toString()],
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const stored = await findMessage(message._id)

      expect(stored.updatedAt.getTime())
        .toBeGreaterThan(
          message.updatedAt.getTime()
        )

      expect(stored.createdAt)
        .toEqual(message.createdAt)
    })

    it("preserves updatedAt when receipt was already acknowledged", async () => {
      const message = await insertMessage(1, {
        receivedBy: [
          fixtureIds.tutor,
          fixtureIds.pupil1,
        ],
      })

      const response = await receivedPATCH(
        createRequest(
          "received",
          [message._id.toString()],
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data).toEqual({
        requestedCount: 1,
        modifiedCount: 0,
        unchangedCount: 1,
      })

      const stored = await findMessage(message._id)

      expect(stored.updatedAt)
        .toEqual(message.updatedAt)
    })

    it("preserves updatedAt when both read and received were already acknowledged", async () => {
      const message = await insertMessage(1, {
        receivedBy: [
          fixtureIds.tutor,
          fixtureIds.pupil1,
        ],
        readBy: [
          fixtureIds.tutor,
          fixtureIds.pupil1,
        ],
      })

      const response = await readPATCH(
        createRequest(
          "read",
          [message._id.toString()],
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data).toEqual({
        requestedCount: 1,
        modifiedCount: 0,
        unchangedCount: 1,
      })

      const stored = await findMessage(message._id)

      expect(stored.updatedAt)
        .toEqual(message.updatedAt)
    })

    it("updates updatedAt when repairing a missing received acknowledgement", async () => {
      const message = await insertMessage(1, {
        readBy: [
          fixtureIds.tutor,
          fixtureIds.pupil1,
        ],
      })

      const response = await readPATCH(
        createRequest(
          "read",
          [message._id.toString()],
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.modifiedCount).toBe(1)

      const stored = await findMessage(message._id)

      expect(stored.updatedAt.getTime())
        .toBeGreaterThan(
          message.updatedAt.getTime()
        )

      expect(stored.receivedBy).toContain(
        fixtureIds.pupil1
      )
    })

    it("only changes timestamps for modified documents in a batch", async () => {
      const first = await insertMessage(1, {
        receivedBy: [
          fixtureIds.tutor,
          fixtureIds.pupil1,
        ],
      })

      const second = await insertMessage(2)

      const response = await receivedPATCH(
        createRequest(
          "received",
          [
            first._id.toString(),
            second._id.toString(),
          ],
          pupil1Token
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data).toEqual({
        requestedCount: 2,
        modifiedCount: 1,
        unchangedCount: 1,
      })

      const storedFirst = await findMessage(
        first._id
      )

      const storedSecond = await findMessage(
        second._id
      )

      expect(storedFirst.updatedAt)
        .toEqual(first.updatedAt)

      expect(storedSecond.updatedAt.getTime())
        .toBeGreaterThan(
          second.updatedAt.getTime()
        )
    })
  })

  describe("sequential idempotency", () => {
    it.each([
      "received",
      "read",
    ] as const)("preserves the timestamp on repeated %s acknowledgements", async type => {
      const message = await insertMessage(1)

      const messageIds = [
        message._id.toString(),
      ]

      const handler =
        type === "read"
          ? readPATCH
          : receivedPATCH

      const firstResponse = await handler(
        createRequest(
          type,
          messageIds,
          pupil1Token
        )
      )

      expect(firstResponse.status).toBe(200)

      const firstBody = await firstResponse.json()

      expect(firstBody.data.modifiedCount).toBe(1)

      const firstStored = await findMessage(
        message._id
      )

      await new Promise<void>(resolve => {
        setTimeout(resolve, 25)
      })

      const secondResponse = await handler(
        createRequest(
          type,
          messageIds,
          pupil1Token
        )
      )

      expect(secondResponse.status).toBe(200)

      const secondBody = await secondResponse.json()

      expect(secondBody.data).toEqual({
        requestedCount: 1,
        modifiedCount: 0,
        unchangedCount: 1,
      })

      const secondStored = await findMessage(
        message._id
      )

      expect(secondStored.updatedAt)
        .toEqual(firstStored.updatedAt)

      expect(secondStored.receivedBy)
        .toEqual(firstStored.receivedBy)

      expect(secondStored.readBy)
        .toEqual(firstStored.readBy)
    })

    it("does not modify a message when receipt is acknowledged after reading", async () => {
      const message = await insertMessage(1)

      const messageIds = [
        message._id.toString(),
      ]

      const readResponse = await readPATCH(
        createRequest(
          "read",
          messageIds,
          pupil1Token
        )
      )

      expect(readResponse.status).toBe(200)

      const readStored = await findMessage(
        message._id
      )

      await new Promise<void>(resolve => {
        setTimeout(resolve, 25)
      })

      const receivedResponse = await receivedPATCH(
        createRequest(
          "received",
          messageIds,
          pupil1Token
        )
      )

      expect(receivedResponse.status).toBe(200)

      const body = await receivedResponse.json()

      expect(body.data.modifiedCount).toBe(0)

      expect(body.data.unchangedCount).toBe(1)

      const receivedStored = await findMessage(
        message._id
      )

      expect(receivedStored.updatedAt)
        .toEqual(readStored.updatedAt)

      expect(receivedStored.readBy)
        .toEqual(readStored.readBy)

      expect(receivedStored.receivedBy)
        .toEqual(readStored.receivedBy)
    })
  })
})
