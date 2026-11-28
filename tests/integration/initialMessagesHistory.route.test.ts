import {
  beforeEach,
  describe,
  expect,
  it,
} from "vitest"

import mongoose, { Types } from "mongoose"

import {
  POST,
} from "@/app/api/v01/messages/initial/route"

import {
  GET,
} from "@/app/api/v01/messages/route"

import {
  fixtureIds,
  assertTestEnvironment,
} from "../fixtures/messaging.fixture"

const roomId = fixtureIds.privateRoom

const groupRoomId = fixtureIds.groupRoom

const baseTimestamp = Date.UTC(
  2026,
  0,
  1,
  10,
  0,
  0
)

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

function createInitialRequest(
  roomIds: string[],
  token: string,
  limit = 20
): Request {
  return new Request(
    "http://localhost:3000/api/v01/messages/initial",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        roomIds,
        limit,
      }),
    }
  )
}

function createHistoryRequest(
  params: Record<string, string>,
  token: string
): Request {
  const searchParams = new URLSearchParams(params)

  return new Request(
    `http://localhost:3000/api/v01/messages?${searchParams}`,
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

describe("Initial messages and history pagination", () => {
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

    await database.collection("rooms").insertOne({
      id: groupRoomId,
      memberIds: [
        fixtureIds.tutor,
        fixtureIds.pupil1,
        fixtureIds.pupil2,
      ],
      type: "group",
    })
  })

  it("returns a null history cursor for an empty room", async () => {
    const response = await POST(
      createInitialRequest(
        [roomId],
        tutorToken
      )
    )

    expect(response.status).toBe(200)

    const body = await response.json()

    expect(body.data.rooms[roomId]).toEqual({
      records: [],
      total: 0,
      hasMore: false,
      nextCursor: null,
    })
  })

  it("returns a null cursor when all messages fit in the initial response", async () => {
    await insertMessages(15)

    const response = await POST(
      createInitialRequest(
        [roomId],
        tutorToken
      )
    )

    expect(response.status).toBe(200)

    const body = await response.json()

    const room = body.data.rooms[roomId]

    expect(room.records).toHaveLength(15)
    expect(room.total).toBe(15)
    expect(room.hasMore).toBe(false)
    expect(room.nextCursor).toBeNull()
  })

  it("returns a null cursor when exactly 20 messages exist", async () => {
    await insertMessages(20)

    const response = await POST(
      createInitialRequest(
        [roomId],
        tutorToken
      )
    )

    expect(response.status).toBe(200)

    const body = await response.json()

    const room = body.data.rooms[roomId]

    expect(room.records).toHaveLength(20)
    expect(room.total).toBe(20)
    expect(room.hasMore).toBe(false)
    expect(room.nextCursor).toBeNull()
  })

  it("generates a history cursor from the last returned message", async () => {
    await insertMessages(50)

    const response = await POST(
      createInitialRequest(
        [roomId],
        tutorToken
      )
    )

    expect(response.status).toBe(200)

    const body = await response.json()

    const room = body.data.rooms[roomId]

    expect(room.records).toHaveLength(20)
    expect(room.total).toBe(50)
    expect(room.hasMore).toBe(true)

    const lastMessage = room.records[19]

    expect(lastMessage.id).toBe("message-31")

    expect(room.nextCursor).toEqual({
      beforeCreatedAt: lastMessage.createdAt,
      beforeId: lastMessage._id,
    })
  })

  it("retrieves the remaining history using the initialisation cursor", async () => {
    await insertMessages(55)

    const initialResponse = await POST(
      createInitialRequest(
        [roomId],
        tutorToken
      )
    )

    expect(initialResponse.status).toBe(200)

    const initialBody = await initialResponse.json()

    const initialRoom = initialBody.data.rooms[roomId]

    expect(initialRoom.records).toHaveLength(20)
    expect(initialRoom.hasMore).toBe(true)
    expect(initialRoom.nextCursor).not.toBeNull()

    const secondResponse = await GET(
      createHistoryRequest(
        {
          roomId,
          ...initialRoom.nextCursor,
        },
        tutorToken
      )
    )

    expect(secondResponse.status).toBe(200)

    const secondBody = await secondResponse.json()

    expect(secondBody.data.records).toHaveLength(20)
    expect(secondBody.data.hasMore).toBe(true)
    expect(secondBody.data.nextCursor).not.toBeNull()

    const thirdResponse = await GET(
      createHistoryRequest(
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
      ...initialRoom.records,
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

  it("handles identical timestamps between initialisation and history", async () => {
    const timestamp = new Date(baseTimestamp)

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

    const initialResponse = await POST(
      createInitialRequest(
        [roomId],
        tutorToken
      )
    )

    expect(initialResponse.status).toBe(200)

    const initialBody = await initialResponse.json()

    const initialRoom = initialBody.data.rooms[roomId]

    expect(initialRoom.records).toHaveLength(20)
    expect(initialRoom.hasMore).toBe(true)
    expect(initialRoom.nextCursor).not.toBeNull()

    const secondResponse = await GET(
      createHistoryRequest(
        {
          roomId,
          ...initialRoom.nextCursor,
        },
        tutorToken
      )
    )

    expect(secondResponse.status).toBe(200)

    const secondBody = await secondResponse.json()

    expect(secondBody.data.records).toHaveLength(20)
    expect(secondBody.data.hasMore).toBe(true)
    expect(secondBody.data.nextCursor).not.toBeNull()

    const thirdResponse = await GET(
      createHistoryRequest(
        {
          roomId,
          ...secondBody.data.nextCursor,
        },
        tutorToken
      )
    )

    expect(thirdResponse.status).toBe(200)

    const thirdBody = await thirdResponse.json()

    expect(thirdBody.data.records).toHaveLength(5)
    expect(thirdBody.data.hasMore).toBe(false)
    expect(thirdBody.data.nextCursor).toBeNull()

    const records = [
      ...initialRoom.records,
      ...secondBody.data.records,
      ...thirdBody.data.records,
    ]

    const receivedIds = records.map(
      (message: { _id: string }) => message._id
    )

    expect(receivedIds).toHaveLength(45)
    expect(new Set(receivedIds).size).toBe(45)
    expect(receivedIds).toEqual(expectedIds)
  })

  it("generates independent history cursors for multiple rooms", async () => {
    await insertMessages(25)

    const groupMessages = Array.from(
      { length: 30 },
      (_, index) => createMessage(index + 101, {
        roomId: groupRoomId,
        type: "group",
      })
    )

    await getDatabase()
      .collection("messages")
      .insertMany(groupMessages)

    const initialResponse = await POST(
      createInitialRequest(
        [roomId, groupRoomId],
        tutorToken
      )
    )

    expect(initialResponse.status).toBe(200)

    const initialBody = await initialResponse.json()

    const privateRoom = initialBody.data.rooms[roomId]

    const groupRoom = initialBody.data.rooms[groupRoomId]

    expect(privateRoom.records).toHaveLength(20)
    expect(groupRoom.records).toHaveLength(20)

    expect(privateRoom.total).toBe(25)
    expect(groupRoom.total).toBe(30)

    expect(privateRoom.hasMore).toBe(true)
    expect(groupRoom.hasMore).toBe(true)

    expect(privateRoom.nextCursor).not.toBeNull()
    expect(groupRoom.nextCursor).not.toBeNull()

    expect(privateRoom.nextCursor.beforeId).not.toBe(
      groupRoom.nextCursor.beforeId
    )

    const privateResponse = await GET(
      createHistoryRequest(
        {
          roomId,
          ...privateRoom.nextCursor,
        },
        tutorToken
      )
    )

    const groupResponse = await GET(
      createHistoryRequest(
        {
          roomId: groupRoomId,
          ...groupRoom.nextCursor,
        },
        tutorToken
      )
    )

    expect(privateResponse.status).toBe(200)
    expect(groupResponse.status).toBe(200)

    const privateBody = await privateResponse.json()

    const groupBody = await groupResponse.json()

    expect(privateBody.data.records).toHaveLength(5)
    expect(groupBody.data.records).toHaveLength(10)

    expect(privateBody.data.hasMore).toBe(false)
    expect(groupBody.data.hasMore).toBe(false)

    expect(privateBody.data.nextCursor).toBeNull()
    expect(groupBody.data.nextCursor).toBeNull()

    expect(
      privateBody.data.records.every(
        (message: { roomId: string }) =>
          message.roomId === roomId
      )
    ).toBe(true)

    expect(
      groupBody.data.records.every(
        (message: { roomId: string }) =>
          message.roomId === groupRoomId
      )
    ).toBe(true)
  })

  it("supports different initialisation and history page sizes", async () => {
    await insertMessages(25)

    const initialResponse = await POST(
      createInitialRequest(
        [roomId],
        tutorToken,
        5
      )
    )

    expect(initialResponse.status).toBe(200)

    const initialBody = await initialResponse.json()

    const initialRoom = initialBody.data.rooms[roomId]

    expect(initialRoom.records).toHaveLength(5)
    expect(initialRoom.hasMore).toBe(true)
    expect(initialRoom.nextCursor).not.toBeNull()

    const historyResponse = await GET(
      createHistoryRequest(
        {
          roomId,
          limit: "20",
          ...initialRoom.nextCursor,
        },
        tutorToken
      )
    )

    expect(historyResponse.status).toBe(200)

    const historyBody = await historyResponse.json()

    expect(historyBody.data.records).toHaveLength(20)
    expect(historyBody.data.hasMore).toBe(false)
    expect(historyBody.data.nextCursor).toBeNull()

    const records = [
      ...initialRoom.records,
      ...historyBody.data.records,
    ]

    const ids = records.map(
      (message: { id: string }) => message.id
    )

    expect(ids).toEqual(
      Array.from(
        { length: 25 },
        (_, index) => `message-${25 - index}`
      )
    )
  })

  it("does not shift history when a new message arrives after initialisation", async () => {
    await insertMessages(35)

    const initialResponse = await POST(
      createInitialRequest(
        [roomId],
        tutorToken
      )
    )

    expect(initialResponse.status).toBe(200)

    const initialBody = await initialResponse.json()

    const initialRoom = initialBody.data.rooms[roomId]

    expect(initialRoom.records).toHaveLength(20)
    expect(initialRoom.hasMore).toBe(true)
    expect(initialRoom.nextCursor).not.toBeNull()

    await getDatabase()
      .collection("messages")
      .insertOne(createMessage(36))

    const historyResponse = await GET(
      createHistoryRequest(
        {
          roomId,
          ...initialRoom.nextCursor,
        },
        tutorToken
      )
    )

    expect(historyResponse.status).toBe(200)

    const historyBody = await historyResponse.json()

    expect(historyBody.data.records).toHaveLength(15)
    expect(historyBody.data.hasMore).toBe(false)
    expect(historyBody.data.nextCursor).toBeNull()

    const records = [
      ...initialRoom.records,
      ...historyBody.data.records,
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

  it("rechecks room authorisation when using an initialisation cursor", async () => {
    await insertMessages(25)

    const pupilToken = await getToken(
      fixtureIds.pupil1
    )

    const initialResponse = await POST(
      createInitialRequest(
        [roomId],
        pupilToken
      )
    )

    expect(initialResponse.status).toBe(200)

    const initialBody = await initialResponse.json()

    const initialRoom = initialBody.data.rooms[roomId]

    expect(initialRoom.hasMore).toBe(true)
    expect(initialRoom.nextCursor).not.toBeNull()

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

    const historyResponse = await GET(
      createHistoryRequest(
        {
          roomId,
          ...initialRoom.nextCursor,
        },
        pupilToken
      )
    )

    expect(historyResponse.status).toBe(403)
  })

  it("returns separate polling and history cursors", async () => {
    await insertMessages(25)

    const beforeRequest = Date.now()

    const response = await POST(
      createInitialRequest(
        [roomId],
        tutorToken
      )
    )

    const afterRequest = Date.now()

    expect(response.status).toBe(200)

    const body = await response.json()

    const pollingCursor = body.data.nextCursor

    const historyCursor =
      body.data.rooms[roomId].nextCursor

    expect(typeof pollingCursor).toBe("string")

    expect(Date.parse(pollingCursor))
      .toBeGreaterThanOrEqual(beforeRequest)

    expect(Date.parse(pollingCursor))
      .toBeLessThanOrEqual(afterRequest)

    expect(historyCursor).not.toBeNull()

    expect(typeof historyCursor.beforeCreatedAt)
      .toBe("string")

    expect(typeof historyCursor.beforeId)
      .toBe("string")

    expect(historyCursor.beforeId)
      .toMatch(/^[a-fA-F0-9]{24}$/)
  })
})
