import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"
import { randomUUID } from "node:crypto"
import mongoose, { Types } from "mongoose"
import { POST as createMessage, GET as getHistory } from "@/app/api/v01/messages/route"
import { GET as getRecent } from "@/app/api/v01/messages/recent/route"
import { POST as getInitial } from "@/app/api/v01/messages/initial/route"
import { POST as upsertRooms } from "@/app/api/v01/rooms/route"
import { assertTestEnvironment, fixtureIds } from "../fixtures/messaging.fixture"
import { createMessageUniqueIndex, dropMessageUniqueIndex } from "../fixtures/messageCreation.fixture"

const baseUrl = "http://localhost:3000/api/v01"
const roomId = fixtureIds.privateRoom
const files = [{ key: "test-key", fileName: "test.png", originalName: "original.png", fileType: "image/png" }]

function getDatabase() {
  assertTestEnvironment()
  const database = mongoose.connection.db
  if (!database || database.databaseName !== "messaging_test") {
    throw new Error("Invalid test database")
  }
  return database
}

let token: string

function request(path: string, body?: unknown): Request {
  return new Request(`${baseUrl}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

function publicFields(id: string, text = "Hello there", status = "moderated") {
  return {
    id, roomId, text, status,
    senderId: fixtureIds.tutor,
    senderName: "Test Tutor",
    type: "onetoone",
    sendStatus: "sent",
    files,
    receivedBy: [fixtureIds.tutor],
    readBy: [fixtureIds.tutor],
  }
}

function expectPublicMessage(message: unknown, expected: ReturnType<typeof publicFields>) {
  expect(message).toEqual({
    ...expected,
    _id: expect.stringMatching(/^[a-f0-9]{24}$/),
    dateTime: expect.any(String),
    createdAt: expect.any(String),
    updatedAt: expect.any(String),
  })
  const record = message as Record<string, string>
  for (const field of ["dateTime", "createdAt", "updatedAt"] as const) {
    expect(new Date(record[field]!).toISOString()).toBe(record[field])
  }
}

const internalFields = {
  roomName: "Internal room name",
  __v: 7,
  lastFetch: new Date(),
  unexpectedInternalField: "private metadata",
  moderationRecovery: {
    highlightedText: "Internal moderation text",
    badWords: [],
    containsNumber: false,
    containsEmail: false,
    containsLink: false,
  },
}

async function seedMessage() {
  const expected = publicFields(randomUUID())
  const timestamp = new Date(Date.now() - 1000)
  const _id = new Types.ObjectId()
  await getDatabase().collection("messages").insertOne({
    ...expected, ...internalFields, _id,
    dateTime: timestamp, createdAt: timestamp, updatedAt: timestamp,
  })
  return { expected, _id, timestamp }
}

const readers = [
  { name: "recent polling", read: () => getRecent(request(`/messages/recent?roomIds=${roomId}&since=${encodeURIComponent(new Date(Date.now() - 60000).toISOString())}`)), records: (body: { data: { records: unknown[] } }) => body.data.records },
  { name: "initial retrieval", read: () => getInitial(request("/messages/initial", { roomIds: [roomId] })), records: (body: { data: { rooms: Record<string, { records: unknown[] }> } }) => body.data.rooms[roomId]!.records },
  { name: "history retrieval", read: () => getHistory(request(`/messages?roomId=${roomId}`)), records: (body: { data: { records: unknown[] } }) => body.data.records },
]

describe("Public message DTO responses", () => {
  beforeAll(createMessageUniqueIndex)
  afterAll(dropMessageUniqueIndex)

  beforeEach(async () => {
    const session = await getDatabase().collection("apisessions").findOne({ "user.Id": fixtureIds.tutor })
    if (typeof session?.token !== "string") throw new Error("Test session not found")
    token = session.token
    const response = await upsertRooms(request("/rooms", [{ id: roomId, type: "onetoone" }]))
    expect(response.status).toBe(200)
  })

  it("returns only public fields on creation", async () => {
    const id = randomUUID()
    const response = await createMessage(request("/messages", { id, roomId, text: "Hello there", files }))
    expect(response.status).toBe(201)
    const body = await response.json()
    expectPublicMessage(body.data.message, publicFields(id))
  })

  it("excludes internal fields on an idempotent retry", async () => {
    const { expected } = await seedMessage()
    const response = await createMessage(request("/messages", { id: expected.id, roomId, text: expected.text, files }))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.data.created).toBe(false)
    expectPublicMessage(body.data.message, expected)
  })

  it("returns only public fields for a message awaiting moderation", async () => {
    const id = randomUUID()
    const text = "My phone number is 07700900123"
    const response = await createMessage(request("/messages", { id, roomId, text, files }))
    expect(response.status).toBe(201)
    const body = await response.json()
    expectPublicMessage(body.data.message, publicFields(id, text, "in moderation"))
  })

  for (const reader of readers) {
    it(`excludes internal fields from ${reader.name}`, async () => {
      const { expected, _id, timestamp } = await seedMessage()
      const response = await reader.read()
      expect(response.status).toBe(200)
      const records = reader.records(await response.json())
      expect(records).toEqual([{ ...expected, _id: _id.toString(), dateTime: timestamp.toISOString(), createdAt: timestamp.toISOString(), updatedAt: timestamp.toISOString() }])
    })
  }

  it("preserves historical messages without application IDs", async () => {
    const { expected, _id, timestamp } = await seedMessage()
    await getDatabase().collection("messages").updateOne({ _id }, { $unset: { id: "" } })
    const response = await getHistory(request(`/messages?roomId=${roomId}`))
    expect(response.status).toBe(200)
    const body = await response.json()
    const publicRecord: Partial<typeof expected> = { ...expected }
    delete publicRecord.id
    expect(body.data.records).toEqual([{ ...publicRecord, _id: _id.toString(), dateTime: timestamp.toISOString(), createdAt: timestamp.toISOString(), updatedAt: timestamp.toISOString() }])
  })

  it("excludes attachments containing unexpected internal fields", async () => {
    const { _id, expected, timestamp } = await seedMessage()
    await getDatabase().collection("messages").updateOne({ _id }, { $set: { files: [...files, { ...files[0], internalSecret: "private metadata" }] } })
    const response = await getHistory(request(`/messages?roomId=${roomId}`))
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.data.records).toEqual([{ ...expected, _id: _id.toString(), dateTime: timestamp.toISOString(), createdAt: timestamp.toISOString(), updatedAt: timestamp.toISOString() }])
  })
})
