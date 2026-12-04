import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest"

import { randomUUID } from "node:crypto"

import mongoose from "mongoose"

import {
  recoverPendingModeration,
} from "@/services/moderationRecovery.service"

import {
  findMessagesAwaitingRecovery,
} from "@/repositories/message.repository"

import {
  assertTestEnvironment,
  fixtureIds,
} from "../fixtures/messaging.fixture"

import {
  createMessageUniqueIndex,
  dropMessageUniqueIndex,
} from "../fixtures/messageCreation.fixture"

const FLAGGED_TEXT =
  "My phone number is 07700900123"

const HIGHLIGHTED_TEXT =
  'My phone number is <span class="bg-warning">07700900123</span>'

const recoveryData = {
  highlightedText: HIGHLIGHTED_TEXT,
  badWords: [],
  containsNumber: true,
  containsEmail: false,
  containsLink: false,
}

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

async function createPendingMessage(
  overrides: Record<string, unknown> = {}
) {
  const now = new Date()

  const message = {
    id: randomUUID(),
    roomId: fixtureIds.privateRoom,
    senderId: fixtureIds.tutor,
    senderName: "Test Tutor",
    type: "onetoone",
    text: FLAGGED_TEXT,
    files: [],
    status: "in moderation",
    sendStatus: "sent",
    receivedBy: [fixtureIds.tutor],
    readBy: [fixtureIds.tutor],
    dateTime: now,
    createdAt: now,
    updatedAt: now,
    moderationRecovery: recoveryData,
    ...overrides,
  }

  const result = await getDatabase()
    .collection("messages")
    .insertOne(message)

  return {
    ...message,
    _id: result.insertedId,
  }
}

async function createExistingBlockedMessage(
  messageId: string,
  overrides: Record<string, unknown> = {}
) {
  const now = new Date()

  await getDatabase()
    .collection("blockedmessages")
    .insertOne({
      id: messageId,
      roomId: fixtureIds.privateRoom,
      senderId: fixtureIds.tutor,
      senderName: "Test Tutor",
      type: "onetoone",
      text: HIGHLIGHTED_TEXT,
      status: "in moderation",
      badWords: [],
      containsNumber: true,
      containsEmail: false,
      containsLink: false,
      createdAt: now,
      updatedAt: now,
      ...overrides,
    })
}

describe("Automatic moderation recovery", () => {
  beforeAll(async () => {
    await createMessageUniqueIndex()

    await getDatabase()
      .collection("blockedmessages")
      .createIndex(
        { id: 1 },
        {
          name: "id_unique_string",
          unique: true,
          partialFilterExpression: {
            id: { $type: "string" },
          },
        }
      )
  })

  afterAll(async () => {
    await dropMessageUniqueIndex()
  })

  describe("pending recovery query", () => {
    it("returns no records when recovery is not required", async () => {
      const messages =
        await findMessagesAwaitingRecovery(100)

      expect(messages).toEqual([])
    })

    it("returns messages containing recovery data", async () => {
      const pending = await createPendingMessage()

      const messages =
        await findMessagesAwaitingRecovery(100)

      expect(messages).toHaveLength(1)

      expect(messages[0]?.id).toBe(pending.id)

      expect(
        messages[0]?.moderationRecovery
      ).toEqual(recoveryData)
    })

    it("excludes messages without recovery data", async () => {
      const pending = await createPendingMessage()

      await createPendingMessage({
        moderationRecovery: null,
      })

      await getDatabase()
        .collection("messages")
        .updateMany(
          { moderationRecovery: null },
          {
            $unset: {
              moderationRecovery: "",
            },
          }
        )

      const messages =
        await findMessagesAwaitingRecovery(100)

      expect(messages).toHaveLength(1)

      expect(messages[0]?.id).toBe(pending.id)
    })

    it("respects the requested batch size", async () => {
      for (let index = 0; index < 5; index++) {
        await createPendingMessage()
      }

      const messages =
        await findMessagesAwaitingRecovery(2)

      expect(messages).toHaveLength(2)
    })

    it("returns messages in ascending ObjectId order", async () => {
      const first = await createPendingMessage()

      const second = await createPendingMessage()

      const third = await createPendingMessage()

      const messages =
        await findMessagesAwaitingRecovery(100)

      expect(
        messages.map(message => message.id)
      ).toEqual([
        first.id,
        second.id,
        third.id,
      ])
    })
  })

  describe("successful recovery", () => {
    it("returns zero counts for an empty recovery queue", async () => {
      const result = await recoverPendingModeration()

      expect(result).toEqual({
        processed: 0,
        recovered: 0,
        failed: 0,
      })
    })

    it("creates a missing blocked message", async () => {
      const pending = await createPendingMessage()

      const result = await recoverPendingModeration()

      expect(result).toEqual({
        processed: 1,
        recovered: 1,
        failed: 0,
      })

      const blocked = await getDatabase()
        .collection("blockedmessages")
        .findOne({
          id: pending.id,
        })

      expect(blocked).toMatchObject({
        id: pending.id,
        roomId: fixtureIds.privateRoom,
        senderId: fixtureIds.tutor,
        senderName: "Test Tutor",
        type: "onetoone",
        text: HIGHLIGHTED_TEXT,
        status: "in moderation",
        containsNumber: true,
        containsEmail: false,
        containsLink: false,
        badWords: [],
      })
    })

    it("removes recovery data after successful recovery", async () => {
      const pending = await createPendingMessage()

      await recoverPendingModeration()

      const message = await getDatabase()
        .collection("messages")
        .findOne({
          id: pending.id,
        })

      expect(message).not.toBeNull()

      expect(message).not.toHaveProperty(
        "moderationRecovery"
      )
    })

    it("preserves the original message and its timestamps", async () => {
      const pending = await createPendingMessage()

      await recoverPendingModeration()

      const message = await getDatabase()
        .collection("messages")
        .findOne({
          id: pending.id,
        })

      expect(message).toMatchObject({
        text: FLAGGED_TEXT,
        status: "in moderation",
        createdAt: pending.createdAt,
        updatedAt: pending.updatedAt,
        dateTime: pending.dateTime,
        receivedBy: [fixtureIds.tutor],
        readBy: [fixtureIds.tutor],
      })
    })

    it("recovers multiple pending messages", async () => {
      for (let index = 0; index < 5; index++) {
        await createPendingMessage()
      }

      const result = await recoverPendingModeration()

      expect(result).toEqual({
        processed: 5,
        recovered: 5,
        failed: 0,
      })

      expect(
        await getDatabase()
          .collection("blockedmessages")
          .countDocuments({})
      ).toBe(5)

      expect(
        await findMessagesAwaitingRecovery(100)
      ).toEqual([])
    })

    it("processes remaining messages in subsequent batches", async () => {
      for (let index = 0; index < 5; index++) {
        await createPendingMessage()
      }

      const first = await recoverPendingModeration(2)

      const second = await recoverPendingModeration(2)

      const third = await recoverPendingModeration(2)

      expect(first.recovered).toBe(2)

      expect(second.recovered).toBe(2)

      expect(third.recovered).toBe(1)

      expect(
        await findMessagesAwaitingRecovery(100)
      ).toEqual([])
    })
  })

  describe("idempotency and moderation decisions", () => {
    it("does not duplicate an existing blocked message", async () => {
      const pending = await createPendingMessage()

      await createExistingBlockedMessage(pending.id)

      const result = await recoverPendingModeration()

      expect(result.recovered).toBe(1)

      expect(
        await getDatabase()
          .collection("blockedmessages")
          .countDocuments({
            id: pending.id,
          })
      ).toBe(1)
    })

    it("does not repeat completed recovery operations", async () => {
      await createPendingMessage()

      const first = await recoverPendingModeration()

      const second = await recoverPendingModeration()

      expect(first.recovered).toBe(1)

      expect(second).toEqual({
        processed: 0,
        recovered: 0,
        failed: 0,
      })
    })

    it.each(["moderated", "blocked"])(
      "preserves an existing staff decision: %s",
      async status => {
        const pending = await createPendingMessage({
          status,
        })

        await createExistingBlockedMessage(
          pending.id,
          {
            status,
            moderatedBy: "TEST-ADMIN",
            text: "Staff-reviewed content",
          }
        )

        const result =
          await recoverPendingModeration()

        expect(result.recovered).toBe(1)

        const blocked = await getDatabase()
          .collection("blockedmessages")
          .findOne({
            id: pending.id,
          })

        expect(blocked).toMatchObject({
          status,
          moderatedBy: "TEST-ADMIN",
          text: "Staff-reviewed content",
        })

        const message = await getDatabase()
          .collection("messages")
          .findOne({
            id: pending.id,
          })

        expect(message?.status).toBe(status)

        expect(message).not.toHaveProperty(
          "moderationRecovery"
        )
      }
    )

    it("preserves a blocked record already updated by staff", async () => {
      const pending = await createPendingMessage()

      await createExistingBlockedMessage(
        pending.id,
        {
          status: "moderated",
          moderatedBy: "TEST-ADMIN",
          text: "Staff-reviewed content",
        }
      )

      const result = await recoverPendingModeration()

      expect(result.recovered).toBe(1)

      const blocked = await getDatabase()
        .collection("blockedmessages")
        .findOne({
          id: pending.id,
        })

      expect(blocked).toMatchObject({
        status: "moderated",
        moderatedBy: "TEST-ADMIN",
        text: "Staff-reviewed content",
      })
    })
  })

  describe("failure handling", () => {
    it("retains recovery data when a conflicting blocked record exists", async () => {
      const pending = await createPendingMessage()

      await createExistingBlockedMessage(
        pending.id,
        {
          senderId: "DIFFERENT-SENDER",
        }
      )

      const result = await recoverPendingModeration()

      expect(result).toEqual({
        processed: 1,
        recovered: 0,
        failed: 1,
      })

      const message = await getDatabase()
        .collection("messages")
        .findOne({
          id: pending.id,
        })

      expect(
        message?.moderationRecovery
      ).toEqual(recoveryData)

      const blocked = await getDatabase()
        .collection("blockedmessages")
        .findOne({
          id: pending.id,
        })

      expect(blocked?.senderId).toBe(
        "DIFFERENT-SENDER"
      )
    })

    it("continues processing after a failed recovery", async () => {
      const invalid = await createPendingMessage({
        senderName: "",
      })

      const valid = await createPendingMessage()

      const result = await recoverPendingModeration()

      expect(result).toEqual({
        processed: 2,
        recovered: 1,
        failed: 1,
      })

      const remaining =
        await findMessagesAwaitingRecovery(100)

      expect(remaining).toHaveLength(1)

      expect(remaining[0]?.id).toBe(invalid.id)

      expect(
        await getDatabase()
          .collection("blockedmessages")
          .countDocuments({
            id: valid.id,
          })
      ).toBe(1)
    })

    it("recovers a failed message after its data is corrected", async () => {
      const pending = await createPendingMessage({
        senderName: "",
      })

      const first = await recoverPendingModeration()

      expect(first.failed).toBe(1)

      await getDatabase()
        .collection("messages")
        .updateOne(
          { id: pending.id },
          {
            $set: {
              senderName: "Test Tutor",
            },
          }
        )

      const second = await recoverPendingModeration()

      expect(second).toEqual({
        processed: 1,
        recovered: 1,
        failed: 0,
      })

      expect(
        await findMessagesAwaitingRecovery(100)
      ).toEqual([])
    })
  })

  describe("concurrent recovery", () => {
    it("handles 20 concurrent recovery attempts without creating duplicates", async () => {
      const pending = await createPendingMessage()

      const results = await Promise.all(
        Array.from(
          { length: 20 },
          () => recoverPendingModeration()
        )
      )

      expect(
        results.every(result => result.failed === 0)
      ).toBe(true)

      expect(
        results.some(result => result.recovered === 1)
      ).toBe(true)

      expect(
        await getDatabase()
          .collection("blockedmessages")
          .countDocuments({
            id: pending.id,
          })
      ).toBe(1)

      expect(
        await findMessagesAwaitingRecovery(100)
      ).toEqual([])
    })
  })
})
