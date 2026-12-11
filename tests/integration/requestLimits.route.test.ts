import { describe, expect, it } from "vitest"
import mongoose from "mongoose"

import { POST as upsertRooms } from "@/app/api/v01/rooms/route"
import { POST as initialMessages } from "@/app/api/v01/messages/initial/route"
import { POST as createMessage } from "@/app/api/v01/messages/route"
import { PATCH as readMessages } from "@/app/api/v01/messages/read/route"
import { PATCH as receiveMessages } from "@/app/api/v01/messages/received/route"

import { MESSAGING_CONFIG } from "@/lib/config/messaging"

import {
  fixtureIds,
  assertTestEnvironment,
} from "../fixtures/messaging.fixture"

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

async function getDatabaseSnapshot() {
  const database = getDatabase()

  const [rooms, messages, blockedMessages] =
    await Promise.all([
      database.collection("rooms")
        .find({})
        .sort({ _id: 1 })
        .toArray(),

      database.collection("messages")
        .find({})
        .sort({ _id: 1 })
        .toArray(),

      database.collection("blockedmessages")
        .find({})
        .sort({ _id: 1 })
        .toArray(),
    ])

  return {
    rooms,
    messages,
    blockedMessages,
  }
}

const endpoints = [
  {
    name: "POST /api/v01/rooms",
    path: "/api/v01/rooms",
    method: "POST",
    handler: upsertRooms,
    maxBytes: MESSAGING_CONFIG.requestLimits.roomUpsert,
  },
  {
    name: "POST /api/v01/messages/initial",
    path: "/api/v01/messages/initial",
    method: "POST",
    handler: initialMessages,
    maxBytes: MESSAGING_CONFIG.requestLimits.initialMessages,
  },
  {
    name: "POST /api/v01/messages",
    path: "/api/v01/messages",
    method: "POST",
    handler: createMessage,
    maxBytes: MESSAGING_CONFIG.requestLimits.messageCreation,
  },
  {
    name: "PATCH /api/v01/messages/read",
    path: "/api/v01/messages/read",
    method: "PATCH",
    handler: readMessages,
    maxBytes: MESSAGING_CONFIG.requestLimits.acknowledgement,
  },
  {
    name: "PATCH /api/v01/messages/received",
    path: "/api/v01/messages/received",
    method: "PATCH",
    handler: receiveMessages,
    maxBytes: MESSAGING_CONFIG.requestLimits.acknowledgement,
  },
]

type Endpoint = (typeof endpoints)[number]

function createRequest(
  endpoint: Endpoint,
  body: string,
  token?: string,
  contentLength?: number,
): Request {
  const headers = new Headers({
    "Content-Type": "application/json",
  })

  if (token) {
    headers.set("Authorization", `Bearer ${token}`)
  }

  if (contentLength !== undefined) {
    headers.set(
      "Content-Length",
      String(contentLength),
    )
  }

  return new Request(
    `http://localhost:3000${endpoint.path}`,
    {
      method: endpoint.method,
      headers,
      body,
    },
  )
}

describe.each(endpoints)("$name request limits", (endpoint) => {
  it("rejects an oversized Content-Length header", async () => {
    const token = await getToken(fixtureIds.tutor)

    const request = createRequest(
      endpoint,
      "{}",
      token,
      endpoint.maxBytes + 1,
    )

    const response = await endpoint.handler(request)

    expect(response.status).toBe(413)

    expect(await response.json()).toMatchObject({
      success: false,
      error: {
        code: "PAYLOAD_TOO_LARGE",
      },
    })

    expect(request.bodyUsed).toBe(false)
  })

  it("rejects an oversized body without Content-Length", async () => {
    const token = await getToken(fixtureIds.tutor)

    const body = JSON.stringify({
      text: "a".repeat(endpoint.maxBytes),
    })

    const request = createRequest(
      endpoint,
      body,
      token,
    )

    expect(
      request.headers.has("Content-Length")
    ).toBe(false)

    const response = await endpoint.handler(request)

    expect(response.status).toBe(413)

    expect(await response.json()).toMatchObject({
      success: false,
      error: {
        code: "PAYLOAD_TOO_LARGE",
      },
    })
  })

  it("rejects a body exceeding the limit by one byte", async () => {
    const token = await getToken(fixtureIds.tutor)

    const body =
      "{}" + " ".repeat(endpoint.maxBytes - 1)

    expect(Buffer.byteLength(body)).toBe(
      endpoint.maxBytes + 1
    )

    const response = await endpoint.handler(
      createRequest(endpoint, body, token)
    )

    expect(response.status).toBe(413)
  })

  it("allows a body exactly equal to the size limit to reach validation", async () => {
    const token = await getToken(fixtureIds.tutor)

    const body =
      "null" + " ".repeat(endpoint.maxBytes - 4)

    expect(Buffer.byteLength(body)).toBe(
      endpoint.maxBytes
    )

    const response = await endpoint.handler(
      createRequest(
        endpoint,
        body,
        token,
        endpoint.maxBytes,
      )
    )

    expect(response.status).toBe(400)

    expect(await response.json()).toMatchObject({
      success: false,
      error: {
        code: "VALIDATION_ERROR",
      },
    })
  })

  it("rejects malformed JSON with HTTP 400", async () => {
    const token = await getToken(fixtureIds.tutor)

    const response = await endpoint.handler(
      createRequest(
        endpoint,
        "{invalid-json",
        token,
      )
    )

    expect(response.status).toBe(400)

    expect(await response.json()).toMatchObject({
      success: false,
      error: {
        code: "BAD_REQUEST",
      },
    })
  })

  it("requires authentication before parsing the body", async () => {
    const request = createRequest(
      endpoint,
      "{}",
      undefined,
      endpoint.maxBytes + 1,
    )

    const response = await endpoint.handler(request)

    expect(response.status).toBe(401)
    expect(request.bodyUsed).toBe(false)
  })

  it("prevents caching of oversized request responses", async () => {
    const token = await getToken(fixtureIds.tutor)

    const response = await endpoint.handler(
      createRequest(
        endpoint,
        "{}",
        token,
        endpoint.maxBytes + 1,
      )
    )

    expect(response.status).toBe(413)

    expect(
      response.headers.get("Cache-Control")
    ).toBe("no-store")
  })

  it("does not modify messaging data when the body is oversized", async () => {
    const token = await getToken(fixtureIds.tutor)

    const before = await getDatabaseSnapshot()

    const body = JSON.stringify({
      text: "a".repeat(endpoint.maxBytes),
    })

    const response = await endpoint.handler(
      createRequest(endpoint, body, token)
    )

    expect(response.status).toBe(413)

    const after = await getDatabaseSnapshot()

    expect(after).toEqual(before)
  })
})
