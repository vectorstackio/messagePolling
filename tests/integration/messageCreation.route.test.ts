import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import { randomUUID } from "node:crypto"

import mongoose from "mongoose"

import {
  POST,
} from "@/app/api/v01/messages/route"

import {
  POST as upsertRooms,
} from "@/app/api/v01/rooms/route"

import {
  GET as getRecentMessages,
} from "@/app/api/v01/messages/recent/route"

import {
  assertTestEnvironment,
  fixtureIds,
} from "../fixtures/messaging.fixture"

import {
  createMessageUniqueIndex,
  dropMessageUniqueIndex,
} from "../fixtures/messageCreation.fixture"

import {
  upsertBlockedMessage,
} from "@/repositories/blockedMessage.repository"

import {
  clearModerationRecovery,
} from "@/repositories/message.repository"

vi.mock(
  "@/repositories/blockedMessage.repository",
  async importOriginal => {
    const actual = await importOriginal<
      typeof import(
        "@/repositories/blockedMessage.repository"
      )
    >()

    return {
      ...actual,
      upsertBlockedMessage: vi.fn(
        actual.upsertBlockedMessage
      ),
    }
  }
)

vi.mock(
  "@/repositories/message.repository",
  async importOriginal => {
    const actual = await importOriginal<
      typeof import(
        "@/repositories/message.repository"
      )
    >()

    return {
      ...actual,
      clearModerationRecovery: vi.fn(
        actual.clearModerationRecovery
      ),
    }
  }
)

const upsertBlockedMock = vi.mocked(
  upsertBlockedMessage
)

const clearRecoveryMock = vi.mocked(
  clearModerationRecovery
)

const BASE_URL = "http://localhost:3000"

const MESSAGE_URL =
  `${BASE_URL}/api/v01/messages`

const FLAGGED_TEXT =
  "My phone number is 07700900123"

function getDatabase() {
  assertTestEnvironment()

  const database = mongoose.connection.db

  if (
    !database ||
    database.databaseName !== "messaging_test"
  ) {
    throw new Error("Invalid test database")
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

  if (typeof session?.token !== "string") {
    throw new Error("Test session not found")
  }

  return session.token
}

function createInput(
  overrides: Record<string, unknown> = {}
) {
  return {
    id: randomUUID(),
    roomId: fixtureIds.privateRoom,
    text: "Hello there",
    files: [],
    ...overrides,
  }
}

async function sendMessage(
  input: unknown,
  userId: string = fixtureIds.tutor
) {
  const token = await getToken(userId)

  return POST(
    new Request(MESSAGE_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    })
  )
}

async function initialiseRooms() {
  const token = await getToken(
    fixtureIds.tutor
  )

  const response = await upsertRooms(
    new Request(
      `${BASE_URL}/api/v01/rooms`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          {
            id: fixtureIds.privateRoom,
            type: "onetoone",
          },
          {
            id: fixtureIds.groupRoom,
            type: "group",
          },
        ]),
      }
    )
  )

  expect(response.status).toBe(200)
}

describe("POST /api/v01/messages", () => {
  beforeAll(async () => {
    await createMessageUniqueIndex()
  })

  afterAll(async () => {
    await dropMessageUniqueIndex()
  })

  beforeEach(async () => {
    await initialiseRooms()
  })

  describe("authentication and validation", () => {
    it("rejects missing authentication", async () => {
      const response = await POST(
        new Request(MESSAGE_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(createInput()),
        })
      )

      expect(response.status).toBe(401)
    })

    it("rejects an invalid token", async () => {
      const response = await POST(
        new Request(MESSAGE_URL, {
          method: "POST",
          headers: {
            Authorization: "Bearer invalid-token",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(createInput()),
        })
      )

      expect(response.status).toBe(401)
    })

    it("rejects malformed JSON", async () => {
      const token = await getToken(
        fixtureIds.tutor
      )

      const response = await POST(
        new Request(MESSAGE_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: "{invalid",
        })
      )

      expect(response.status).toBe(400)
    })

    it("rejects an invalid message UUID", async () => {
      const response = await sendMessage(
        createInput({
          id: "invalid",
        })
      )

      expect(response.status).toBe(400)
    })

    it("rejects empty messages", async () => {
      const response = await sendMessage(
        createInput({
          text: "",
        })
      )

      expect(response.status).toBe(400)
    })

    it("rejects client-supplied sender information", async () => {
      const response = await sendMessage(
        createInput({
          senderId: fixtureIds.pupil1,
        })
      )

      expect(response.status).toBe(400)

      expect(
        await getDatabase()
          .collection("messages")
          .countDocuments({})
      ).toBe(0)
    })

    it("rejects client-supplied moderation status", async () => {
      const response = await sendMessage(
        createInput({
          status: "moderated",
        })
      )

      expect(response.status).toBe(400)
    })
  })

  describe("room authorisation", () => {
    it("allows a tutor to send a private message", async () => {
      const response = await sendMessage(
        createInput()
      )

      expect(response.status).toBe(201)
    })

    it("allows an authorised pupil to send a private message", async () => {
      const response = await sendMessage(
        createInput(),
        fixtureIds.pupil1
      )

      expect(response.status).toBe(201)

      const body = await response.json()

      expect(body.data.message.senderId).toBe(
        fixtureIds.pupil1
      )
    })

    it("rejects another pupil accessing a private room", async () => {
      const response = await sendMessage(
        createInput(),
        fixtureIds.pupil2
      )

      expect(response.status).toBe(403)

      expect(
        await getDatabase()
          .collection("messages")
          .countDocuments({})
      ).toBe(0)
    })

    it("allows an authorised pupil to send a group message", async () => {
      const response = await sendMessage(
        createInput({
          roomId: fixtureIds.groupRoom,
        }),
        fixtureIds.pupil2
      )

      expect(response.status).toBe(201)

      const body = await response.json()

      expect(body.data.message.type).toBe(
        "group"
      )
    })

    it("rejects a pupil outside the group", async () => {
      const response = await sendMessage(
        createInput({
          roomId: fixtureIds.groupRoom,
        }),
        fixtureIds.pupil3
      )

      expect(response.status).toBe(403)
    })

    it("rejects access to an inactive room", async () => {
      const response = await sendMessage(
        createInput({
          roomId: fixtureIds.inactiveRoom,
        })
      )

      expect(response.status).toBe(403)
    })

    it("rejects access to an unknown room", async () => {
      const response = await sendMessage(
        createInput({
          roomId: "T001__UNKNOWN",
        })
      )

      expect(response.status).toBe(403)
    })
  })

  describe("message persistence", () => {
    it("persists a clean message", async () => {
      const input = createInput()

      const response = await sendMessage(input)

      expect(response.status).toBe(201)

      const body = await response.json()

      expect(body.success).toBe(true)

      expect(body.data.created).toBe(true)

      const message = await getDatabase()
        .collection("messages")
        .findOne({
          id: input.id,
        })

      expect(message).toMatchObject({
        id: input.id,
        roomId: fixtureIds.privateRoom,
        text: input.text,
        senderId: fixtureIds.tutor,
        senderName: "Test Tutor",
        type: "onetoone",
        status: "moderated",
        sendStatus: "sent",
        files: [],
        receivedBy: [fixtureIds.tutor],
        readBy: [fixtureIds.tutor],
      })

      expect(message?.dateTime).toBeInstanceOf(
        Date
      )

      expect(message?.createdAt).toBeInstanceOf(
        Date
      )

      expect(message?.updatedAt).toBeInstanceOf(
        Date
      )

      expect(body.data.message._id).toBe(
        message?._id.toString()
      )

      expect(message).not.toHaveProperty(
        "roomName"
      )

      expect(message).not.toHaveProperty(
        "moderationRecovery"
      )
    })

    it("does not modify historical embedded messages", async () => {
      const collection = getDatabase()
        .collection("rooms")

      const before = await collection.findOne({
        id: fixtureIds.privateRoom,
      })

      await sendMessage(createInput())

      const after = await collection.findOne({
        id: fixtureIds.privateRoom,
      })

      expect(after?.messages).toEqual(
        before?.messages
      )

      expect(after?.messages).toHaveLength(1)
    })

    it("does not create a blocked record for clean text", async () => {
      await sendMessage(createInput())

      expect(
        await getDatabase()
          .collection("blockedmessages")
          .countDocuments({})
      ).toBe(0)
    })

    it("persists attachment metadata", async () => {
      const files = [
        {
          key: "test-file-key",
          fileName: "test.png",
          originalName: "original.png",
          fileType: "image/png",
        },
      ]

      const input = createInput({ files })

      const response = await sendMessage(input)

      expect(response.status).toBe(201)

      const message = await getDatabase()
        .collection("messages")
        .findOne({
          id: input.id,
        })

      expect(message?.files).toEqual(files)
    })

    it("returns a no-store cache header", async () => {
      const response = await sendMessage(
        createInput()
      )

      expect(
        response.headers.get("Cache-Control")
      ).toBe("no-store")
    })
  })

  describe("moderation", () => {
    it("persists a flagged message and its blocked record", async () => {
      const input = createInput({
        text: FLAGGED_TEXT,
      })

      const response = await sendMessage(input)

      expect(response.status).toBe(201)

      const body = await response.json()

      expect(body.data.message.status).toBe(
        "in moderation"
      )

      const database = getDatabase()

      const message = await database
        .collection("messages")
        .findOne({
          id: input.id,
        })

      const blocked = await database
        .collection("blockedmessages")
        .findOne({
          id: input.id,
        })

      expect(message?.text).toBe(FLAGGED_TEXT)

      expect(message?.status).toBe(
        "in moderation"
      )

      expect(blocked).toMatchObject({
        id: input.id,
        roomId: fixtureIds.privateRoom,
        senderId: fixtureIds.tutor,
        status: "in moderation",
        containsNumber: true,
      })

      expect(blocked?.text).toContain(
        '<span class="bg-warning">'
      )

      expect(message).not.toHaveProperty(
        "moderationRecovery"
      )

      expect(
        body.data.message
      ).not.toHaveProperty(
        "moderationRecovery"
      )
    })

    it("excludes flagged messages from recent polling", async () => {
      const since = new Date(
        Date.now() - 60000
      ).toISOString()

      const clean = createInput()

      const flagged = createInput({
        text: FLAGGED_TEXT,
      })

      expect(
        (await sendMessage(clean)).status
      ).toBe(201)

      expect(
        (await sendMessage(flagged)).status
      ).toBe(201)

      const token = await getToken(
        fixtureIds.pupil1
      )

      const url = new URL(
        `${MESSAGE_URL}/recent`
      )

      url.searchParams.set(
        "roomIds",
        fixtureIds.privateRoom
      )

      url.searchParams.set("since", since)

      const response = await getRecentMessages(
        new Request(url, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        })
      )

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.records).toEqual([
        expect.objectContaining({
          id: clean.id,
        }),
      ])
    })
  })

  describe("idempotency", () => {
    it("returns the same message on retry", async () => {
      const input = createInput()

      const first = await sendMessage(input)

      const second = await sendMessage(input)

      expect(first.status).toBe(201)

      expect(second.status).toBe(200)

      const firstBody = await first.json()

      const secondBody = await second.json()

      expect(secondBody.data.created).toBe(false)

      expect(secondBody.data.message).toEqual(
        firstBody.data.message
      )

      expect(
        await getDatabase()
          .collection("messages")
          .countDocuments({
            id: input.id,
          })
      ).toBe(1)
    })

    it("rejects the same UUID with different text", async () => {
      const input = createInput()

      await sendMessage(input)

      const response = await sendMessage({
        ...input,
        text: "Different text",
      })

      expect(response.status).toBe(409)
    })

    it("rejects the same UUID from another sender", async () => {
      const input = createInput()

      await sendMessage(input)

      const response = await sendMessage(
        input,
        fixtureIds.pupil1
      )

      expect(response.status).toBe(409)
    })

    it("rejects the same UUID in another room", async () => {
      const input = createInput()

      await sendMessage(input)

      const response = await sendMessage({
        ...input,
        roomId: fixtureIds.groupRoom,
      })

      expect(response.status).toBe(409)
    })

    it("does not reset acknowledgements on retry", async () => {
      const input = createInput()

      await sendMessage(input)

      await getDatabase()
        .collection("messages")
        .updateOne(
          { id: input.id },
          {
            $addToSet: {
              receivedBy: fixtureIds.pupil1,
              readBy: fixtureIds.pupil1,
            },
          }
        )

      const response = await sendMessage(input)

      expect(response.status).toBe(200)

      const body = await response.json()

      expect(body.data.message.readBy).toEqual([
        fixtureIds.tutor,
        fixtureIds.pupil1,
      ])
    })

    it("does not create duplicate blocked records on retry", async () => {
      const input = createInput({
        text: FLAGGED_TEXT,
      })

      expect(
        (await sendMessage(input)).status
      ).toBe(201)

      expect(
        (await sendMessage(input)).status
      ).toBe(200)

      expect(
        await getDatabase()
          .collection("blockedmessages")
          .countDocuments({
            id: input.id,
          })
      ).toBe(1)
    })
  })

  describe("concurrent requests", () => {
    it("creates one message from 20 identical requests", async () => {
      const input = createInput()

      const responses = await Promise.all(
        Array.from(
          { length: 20 },
          () => sendMessage(input)
        )
      )

      const statuses = responses.map(
        response => response.status
      )

      expect(
        statuses.filter(status => status === 201)
      ).toHaveLength(1)

      expect(
        statuses.filter(status => status === 200)
      ).toHaveLength(19)

      const bodies = await Promise.all(
        responses.map(response => response.json())
      )

      const ids = new Set(
        bodies.map(body => body.data.message._id)
      )

      expect(ids.size).toBe(1)

      expect(
        await getDatabase()
          .collection("messages")
          .countDocuments({
            id: input.id,
          })
      ).toBe(1)
    })

    it("rejects concurrent conflicting messages", async () => {
      const input = createInput()

      const responses = await Promise.all([
        sendMessage(input),
        sendMessage({
          ...input,
          text: "Conflicting text",
        }),
      ])

      const statuses = responses
        .map(response => response.status)
        .sort()

      expect(statuses).toEqual([201, 409])

      expect(
        await getDatabase()
          .collection("messages")
          .countDocuments({
            id: input.id,
          })
      ).toBe(1)
    })

    it("creates one blocked record from 20 identical requests", async () => {
      const input = createInput({
        text: FLAGGED_TEXT,
      })

      const responses = await Promise.all(
        Array.from(
          { length: 20 },
          () => sendMessage(input)
        )
      )

      const statuses = responses.map(
        response => response.status
      )

      expect(
        statuses.filter(status => status === 201)
      ).toHaveLength(1)

      expect(
        statuses.filter(status => status === 200)
      ).toHaveLength(19)

      const database = getDatabase()

      expect(
        await database
          .collection("messages")
          .countDocuments({
            id: input.id,
          })
      ).toBe(1)

      expect(
        await database
          .collection("blockedmessages")
          .countDocuments({
            id: input.id,
          })
      ).toBe(1)
    })
  })

  describe("moderation recovery", () => {
    it("recovers when blocked message persistence fails", async () => {
      const input = createInput({
        text: FLAGGED_TEXT,
      })

      upsertBlockedMock.mockRejectedValueOnce(
        new Error("Simulated database failure")
      )

      const first = await sendMessage(input)

      expect(first.status).toBe(503)

      const database = getDatabase()

      const message = await database
        .collection("messages")
        .findOne({
          id: input.id,
        })

      expect(message?.status).toBe(
        "in moderation"
      )

      expect(message?.moderationRecovery).toBeDefined()

      expect(
        await database
          .collection("blockedmessages")
          .countDocuments({
            id: input.id,
          })
      ).toBe(0)

      const retry = await sendMessage(input)

      expect(retry.status).toBe(200)

      expect(
        await database
          .collection("blockedmessages")
          .countDocuments({
            id: input.id,
          })
      ).toBe(1)

      const recovered = await database
        .collection("messages")
        .findOne({
          id: input.id,
        })

      expect(recovered).not.toHaveProperty(
        "moderationRecovery"
      )
    })

    it("recovers when recovery cleanup fails", async () => {
      const input = createInput({
        text: FLAGGED_TEXT,
      })

      clearRecoveryMock.mockRejectedValueOnce(
        new Error("Simulated cleanup failure")
      )

      const first = await sendMessage(input)

      expect(first.status).toBe(503)

      const database = getDatabase()

      expect(
        await database
          .collection("blockedmessages")
          .countDocuments({
            id: input.id,
          })
      ).toBe(1)

      const retry = await sendMessage(input)

      expect(retry.status).toBe(200)

      expect(
        await database
          .collection("blockedmessages")
          .countDocuments({
            id: input.id,
          })
      ).toBe(1)

      const message = await database
        .collection("messages")
        .findOne({
          id: input.id,
        })

      expect(message).not.toHaveProperty(
        "moderationRecovery"
      )
    })

    it("preserves an existing staff moderation decision", async () => {
      const input = createInput({
        text: FLAGGED_TEXT,
      })

      clearRecoveryMock.mockRejectedValueOnce(
        new Error("Simulated cleanup failure")
      )

      expect(
        (await sendMessage(input)).status
      ).toBe(503)

      const database = getDatabase()

      await database
        .collection("blockedmessages")
        .updateOne(
          { id: input.id },
          {
            $set: {
              status: "moderated",
              moderatedBy: "TEST-ADMIN",
            },
          }
        )

      await database
        .collection("messages")
        .updateOne(
          { id: input.id },
          {
            $set: {
              status: "moderated",
            },
          }
        )

      const retry = await sendMessage(input)

      expect(retry.status).toBe(200)

      const body = await retry.json()

      expect(body.data.message.status).toBe(
        "moderated"
      )

      const blocked = await database
        .collection("blockedmessages")
        .findOne({
          id: input.id,
        })

      expect(blocked?.status).toBe("moderated")

      expect(blocked?.moderatedBy).toBe(
        "TEST-ADMIN"
      )

      const message = await database
        .collection("messages")
        .findOne({
          id: input.id,
        })

      expect(message).not.toHaveProperty(
        "moderationRecovery"
      )
    })
  })
})
