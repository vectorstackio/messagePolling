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
  GET as recentGET,
} from "@/app/api/v01/messages/recent/route"

import {
  GET as historyGET,
} from "@/app/api/v01/messages/route"

import {
  MESSAGING_CONFIG,
} from "@/lib/config/messaging"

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

function createAcknowledgementRequest(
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

function createPollingRequest(
  roomIds: string[],
  since: string,
  token: string
): Request {
  const params = new URLSearchParams({
    roomIds: roomIds.join(","),
    since,
  })

  return new Request(
    `http://localhost:3000/api/v01/messages/recent?${params}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  )
}

function createHistoryRequest(
  targetRoomId: string,
  token: string
): Request {
  const params = new URLSearchParams({
    roomId: targetRoomId,
    limit: "20",
  })

  return new Request(
    `http://localhost:3000/api/v01/messages?${params}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  )
}

function createMessage(
  index: number,
  overrides: Record<string, unknown> = {}
) {
  const timestamp = new Date(
    Date.now() - 600000 + index * 1000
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

async function waitForNextMillisecond() {
  await new Promise<void>(resolve => {
    setTimeout(resolve, 10)
  })
}

describe("Acknowledgement and polling integration", () => {
  let tutorToken: string
  let pupil1Token: string
  let pupil2Token: string
  let pupil3Token: string

  let since: string

  beforeEach(async () => {
    tutorToken = await getToken(
      fixtureIds.tutor
    )

    pupil1Token = await getToken(
      fixtureIds.pupil1
    )

    pupil2Token = await getToken(
      fixtureIds.pupil2
    )

    pupil3Token = await getToken(
      fixtureIds.pupil3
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

    since = new Date(
      Date.now() - 10000
    ).toISOString()
  })

  describe("received acknowledgement polling", () => {
    it("does not return an old message before acknowledgement", async () => {
      await insertMessage(1)

      const response = await recentGET(
        createPollingRequest(
          [roomId],
          since,
          tutorToken
        )
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toEqual([])
      expect(body.data.hasMore).toBe(false)
    })

    it("returns a message after a new received acknowledgement", async () => {
      const message = await insertMessage(1)

      const acknowledgementResponse =
        await receivedPATCH(
          createAcknowledgementRequest(
            "received",
            [message._id.toString()],
            pupil1Token
          )
        )

      expect(acknowledgementResponse.status)
        .toBe(200)

      await waitForNextMillisecond()

      const pollingResponse = await recentGET(
        createPollingRequest(
          [roomId],
          since,
          tutorToken
        )
      )

      expect(pollingResponse.status).toBe(200)

      const body = await pollingResponse.json()

      expect(body.data.records).toHaveLength(1)

      const record = body.data.records[0]

      expect(record._id)
        .toBe(message._id.toString())

      expect(record.receivedBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ])

      expect(record.readBy).toEqual([
        fixtureIds.tutor,
      ])

      expect(Date.parse(record.updatedAt))
        .toBeGreaterThan(
          message.updatedAt.getTime()
        )
    })

    it("makes received acknowledgements visible to other room members", async () => {
      const message = await insertMessage(1)

      const acknowledgementResponse =
        await receivedPATCH(
          createAcknowledgementRequest(
            "received",
            [message._id.toString()],
            pupil1Token
          )
        )

      expect(acknowledgementResponse.status)
        .toBe(200)

      await waitForNextMillisecond()

      const pollingResponse = await recentGET(
        createPollingRequest(
          [roomId],
          since,
          pupil2Token
        )
      )

      expect(pollingResponse.status).toBe(200)

      const body = await pollingResponse.json()

      expect(body.data.records).toHaveLength(1)

      expect(
        body.data.records[0].receivedBy
      ).toContain(fixtureIds.pupil1)
    })
  })

  describe("read acknowledgement polling", () => {
    it("returns both read and received acknowledgements", async () => {
      const message = await insertMessage(1)

      const acknowledgementResponse =
        await readPATCH(
          createAcknowledgementRequest(
            "read",
            [message._id.toString()],
            pupil1Token
          )
        )

      expect(acknowledgementResponse.status)
        .toBe(200)

      await waitForNextMillisecond()

      const pollingResponse = await recentGET(
        createPollingRequest(
          [roomId],
          since,
          tutorToken
        )
      )

      expect(pollingResponse.status).toBe(200)

      const body = await pollingResponse.json()

      expect(body.data.records).toHaveLength(1)

      const record = body.data.records[0]

      expect(record.readBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ])

      expect(record.receivedBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ])
    })

    it("returns a new read acknowledgement after receipt was acknowledged", async () => {
      const message = await insertMessage(1, {
        receivedBy: [
          fixtureIds.tutor,
          fixtureIds.pupil1,
        ],
      })

      const acknowledgementResponse =
        await readPATCH(
          createAcknowledgementRequest(
            "read",
            [message._id.toString()],
            pupil1Token
          )
        )

      expect(acknowledgementResponse.status)
        .toBe(200)

      await waitForNextMillisecond()

      const pollingResponse = await recentGET(
        createPollingRequest(
          [roomId],
          since,
          tutorToken
        )
      )

      expect(pollingResponse.status).toBe(200)

      const body = await pollingResponse.json()

      expect(body.data.records).toHaveLength(1)

      const record = body.data.records[0]

      expect(record.readBy).toContain(
        fixtureIds.pupil1
      )

      expect(record.receivedBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ])
    })

    it("returns acknowledgements from multiple pupils", async () => {
      const message = await insertMessage(1)

      const messageIds = [
        message._id.toString(),
      ]

      const responses = await Promise.all([
        readPATCH(
          createAcknowledgementRequest(
            "read",
            messageIds,
            pupil1Token
          )
        ),
        readPATCH(
          createAcknowledgementRequest(
            "read",
            messageIds,
            pupil2Token
          )
        ),
      ])

      for (const response of responses) {
        expect(response.status).toBe(200)
      }

      await waitForNextMillisecond()

      const pollingResponse = await recentGET(
        createPollingRequest(
          [roomId],
          since,
          tutorToken
        )
      )

      expect(pollingResponse.status).toBe(200)

      const body = await pollingResponse.json()

      expect(body.data.records).toHaveLength(1)

      const record = body.data.records[0]

      const expectedUsers = [
        fixtureIds.tutor,
        fixtureIds.pupil1,
        fixtureIds.pupil2,
      ]

      expect(record.readBy).toHaveLength(3)

      expect(record.receivedBy).toHaveLength(3)

      expect(record.readBy).toEqual(
        expect.arrayContaining(expectedUsers)
      )

      expect(record.receivedBy).toEqual(
        expect.arrayContaining(expectedUsers)
      )
    })
  })

  describe("idempotency and polling", () => {
    it.each([
      "received",
      "read",
    ] as const)("does not return an old message after a redundant %s acknowledgement", async type => {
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

      const handler =
        type === "read"
          ? readPATCH
          : receivedPATCH

      const acknowledgementResponse =
        await handler(
          createAcknowledgementRequest(
            type,
            [message._id.toString()],
            pupil1Token
          )
        )

      expect(acknowledgementResponse.status)
        .toBe(200)

      const acknowledgementBody =
        await acknowledgementResponse.json()

      expect(
        acknowledgementBody.data.modifiedCount
      ).toBe(0)

      expect(
        acknowledgementBody.data.unchangedCount
      ).toBe(1)

      const stored = await findMessage(
        message._id
      )

      expect(stored.updatedAt)
        .toEqual(message.updatedAt)

      await waitForNextMillisecond()

      const pollingResponse = await recentGET(
        createPollingRequest(
          [roomId],
          since,
          tutorToken
        )
      )

      expect(pollingResponse.status).toBe(200)

      const body = await pollingResponse.json()

      expect(body.data.records).toEqual([])
    })

    it("only returns modified messages from a partially acknowledged batch", async () => {
      const first = await insertMessage(1, {
        receivedBy: [
          fixtureIds.tutor,
          fixtureIds.pupil1,
        ],
      })

      const second = await insertMessage(2)

      const third = await insertMessage(3)

      const acknowledgementResponse =
        await receivedPATCH(
          createAcknowledgementRequest(
            "received",
            [
              first._id.toString(),
              second._id.toString(),
              third._id.toString(),
            ],
            pupil1Token
          )
        )

      expect(acknowledgementResponse.status)
        .toBe(200)

      const acknowledgementBody =
        await acknowledgementResponse.json()

      expect(acknowledgementBody.data).toEqual({
        requestedCount: 3,
        modifiedCount: 2,
        unchangedCount: 1,
      })

      await waitForNextMillisecond()

      const pollingResponse = await recentGET(
        createPollingRequest(
          [roomId],
          since,
          tutorToken
        )
      )

      expect(pollingResponse.status).toBe(200)

      const body = await pollingResponse.json()

      expect(body.data.records).toHaveLength(2)

      const ids = body.data.records.map(
        (record: { _id: string }) => record._id
      )

      expect(ids).toEqual(
        expect.arrayContaining([
          second._id.toString(),
          third._id.toString(),
        ])
      )

      expect(ids).not.toContain(
        first._id.toString()
      )
    })

    it("allows overlap replay without generating a new update", async () => {
      const message = await insertMessage(1)

      const messageIds = [
        message._id.toString(),
      ]

      const firstAcknowledgement =
        await receivedPATCH(
          createAcknowledgementRequest(
            "received",
            messageIds,
            pupil1Token
          )
        )

      expect(firstAcknowledgement.status)
        .toBe(200)

      await waitForNextMillisecond()

      const firstPollingResponse =
        await recentGET(
          createPollingRequest(
            [roomId],
            since,
            tutorToken
          )
        )

      expect(firstPollingResponse.status)
        .toBe(200)

      const firstPollingBody =
        await firstPollingResponse.json()

      expect(firstPollingBody.data.records)
        .toHaveLength(1)

      const firstStored = await findMessage(
        message._id
      )

      const secondAcknowledgement =
        await receivedPATCH(
          createAcknowledgementRequest(
            "received",
            messageIds,
            pupil1Token
          )
        )

      expect(secondAcknowledgement.status)
        .toBe(200)

      const secondAcknowledgementBody =
        await secondAcknowledgement.json()

      expect(
        secondAcknowledgementBody.data.modifiedCount
      ).toBe(0)

      const secondStored = await findMessage(
        message._id
      )

      expect(secondStored.updatedAt)
        .toEqual(firstStored.updatedAt)

      const secondPollingResponse =
        await recentGET(
          createPollingRequest(
            [roomId],
            firstPollingBody.data.nextCursor,
            tutorToken
          )
        )

      expect(secondPollingResponse.status)
        .toBe(200)

      const secondPollingBody =
        await secondPollingResponse.json()

      const replayedRecords =
        secondPollingBody.data.records

      expect(replayedRecords.length)
        .toBeLessThanOrEqual(1)

      for (const record of replayedRecords) {
        expect(record._id)
          .toBe(message._id.toString())

        expect(record.updatedAt)
          .toBe(firstStored.updatedAt.toISOString())
      }
    })

    it("stops returning acknowledged messages after the polling overlap window", async () => {
      const oldTimestamp = new Date(
        Date.now() -
        MESSAGING_CONFIG.polling.overlapMs -
        10000
      )

      const message = await insertMessage(1, {
        updatedAt: oldTimestamp,
        receivedBy: [
          fixtureIds.tutor,
          fixtureIds.pupil1,
        ],
      })

      const acknowledgementResponse =
        await receivedPATCH(
          createAcknowledgementRequest(
            "received",
            [message._id.toString()],
            pupil1Token
          )
        )

      expect(acknowledgementResponse.status)
        .toBe(200)

      const cursor = new Date().toISOString()

      const pollingResponse = await recentGET(
        createPollingRequest(
          [roomId],
          cursor,
          tutorToken
        )
      )

      expect(pollingResponse.status).toBe(200)

      const body = await pollingResponse.json()

      expect(body.data.records).toEqual([])
    })
  })

  describe("polling authorisation", () => {
    it("does not expose acknowledgement changes to unauthorised users", async () => {
      const message = await insertMessage(1)

      const acknowledgementResponse =
        await readPATCH(
          createAcknowledgementRequest(
            "read",
            [message._id.toString()],
            pupil1Token
          )
        )

      expect(acknowledgementResponse.status)
        .toBe(200)

      const pollingResponse = await recentGET(
        createPollingRequest(
          [roomId],
          since,
          pupil3Token
        )
      )

      expect(pollingResponse.status).toBe(403)
    })

    it("does not return acknowledgement changes for unrequested rooms", async () => {
      const groupMessage = await insertMessage(1)

      await getDatabase()
        .collection("rooms")
        .updateOne(
          {
            id: fixtureIds.privateRoom,
          },
          {
            $set: {
              memberIds: [
                fixtureIds.tutor,
                fixtureIds.pupil1,
              ],
            },
          }
        )

      const acknowledgementResponse =
        await readPATCH(
          createAcknowledgementRequest(
            "read",
            [groupMessage._id.toString()],
            pupil1Token
          )
        )

      expect(acknowledgementResponse.status)
        .toBe(200)

      await waitForNextMillisecond()

      const pollingResponse = await recentGET(
        createPollingRequest(
          [fixtureIds.privateRoom],
          since,
          tutorToken
        )
      )

      expect(pollingResponse.status).toBe(200)

      const body = await pollingResponse.json()

      expect(body.data.records).toEqual([])
    })

    it("does not generate polling changes after a rejected acknowledgement", async () => {
      const message = await insertMessage(1)

      const acknowledgementResponse =
        await readPATCH(
          createAcknowledgementRequest(
            "read",
            [message._id.toString()],
            pupil3Token
          )
        )

      expect(acknowledgementResponse.status)
        .toBe(403)

      const pollingResponse = await recentGET(
        createPollingRequest(
          [roomId],
          since,
          tutorToken
        )
      )

      expect(pollingResponse.status).toBe(200)

      const body = await pollingResponse.json()

      expect(body.data.records).toEqual([])

      const stored = await findMessage(
        message._id
      )

      expect(stored.updatedAt)
        .toEqual(message.updatedAt)
    })
  })

  describe("message history ordering", () => {
    it("does not change history ordering when an older message is acknowledged", async () => {
      const messages = Array.from(
        { length: 5 },
        (_, index) => createMessage(index + 1)
      )

      await getDatabase()
        .collection("messages")
        .insertMany(messages)

      const oldestMessage = messages[0]!

      const beforeResponse = await historyGET(
        createHistoryRequest(
          roomId,
          tutorToken
        )
      )

      expect(beforeResponse.status).toBe(200)

      const beforeBody =
        await beforeResponse.json()

      const beforeIds = beforeBody.data.records.map(
        (record: { id: string }) => record.id
      )

      expect(beforeIds).toEqual([
        "message-5",
        "message-4",
        "message-3",
        "message-2",
        "message-1",
      ])

      const acknowledgementResponse =
        await readPATCH(
          createAcknowledgementRequest(
            "read",
            [oldestMessage._id.toString()],
            pupil1Token
          )
        )

      expect(acknowledgementResponse.status)
        .toBe(200)

      const afterResponse = await historyGET(
        createHistoryRequest(
          roomId,
          tutorToken
        )
      )

      expect(afterResponse.status).toBe(200)

      const afterBody = await afterResponse.json()

      const afterIds = afterBody.data.records.map(
        (record: { id: string }) => record.id
      )

      expect(afterIds).toEqual(beforeIds)

      const updatedMessage =
        afterBody.data.records[4]

      expect(updatedMessage.id)
        .toBe("message-1")

      expect(updatedMessage.readBy)
        .toContain(fixtureIds.pupil1)

      expect(updatedMessage.createdAt)
        .toBe(oldestMessage.createdAt.toISOString())

      expect(Date.parse(updatedMessage.updatedAt))
        .toBeGreaterThan(
          oldestMessage.updatedAt.getTime()
        )
    })
  })
})
