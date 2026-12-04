import { describe, expect, it } from "vitest"

import { Types } from "mongoose"

import {
  toMessageDto,
} from "@/lib/messaging/toMessageDto"

import type {
  RecentMessage,
} from "@/repositories/message.repository"

const OBJECT_ID = new Types.ObjectId(
  "507f1f77bcf86cd799439011"
)

const TIMESTAMP = new Date(
  "2026-12-04T10:00:00.000Z"
)

const validFile = {
  _id: "507f1f77bcf86cd799439012",
  key: "test/document.pdf",
  fileName: "document.pdf",
  originalName: "original.pdf",
  fileType: "application/pdf",
}

function createMessage(
  overrides: Record<string, unknown> = {}
): RecentMessage {
  return {
    _id: OBJECT_ID,
    id: "550e8400-e29b-41d4-a716-446655440000",
    roomId: "T001__P001",
    senderId: "T001",
    senderName: "Test Tutor",
    type: "onetoone",
    text: "Test message",
    dateTime: TIMESTAMP,
    files: [],
    status: "moderated",
    sendStatus: "sent",
    receivedBy: ["T001"],
    readBy: ["T001"],
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    ...overrides,
  } as RecentMessage
}

describe("toMessageDto", () => {
  describe("field mapping", () => {
    it("maps all supported message fields", () => {
      const message = createMessage()

      expect(toMessageDto(message)).toEqual({
        _id: OBJECT_ID.toString(),
        id: message.id,
        roomId: message.roomId,
        senderId: message.senderId,
        senderName: message.senderName,
        type: message.type,
        text: message.text,
        dateTime: TIMESTAMP.toISOString(),
        files: [],
        status: message.status,
        sendStatus: message.sendStatus,
        receivedBy: ["T001"],
        readBy: ["T001"],
        createdAt: TIMESTAMP.toISOString(),
        updatedAt: TIMESTAMP.toISOString(),
      })
    })

    it("converts the MongoDB ObjectId to a string", () => {
      const dto = toMessageDto(createMessage())

      expect(dto._id).toBe(
        "507f1f77bcf86cd799439011"
      )

      expect(typeof dto._id).toBe("string")
    })

    it("preserves empty message text", () => {
      const dto = toMessageDto(
        createMessage({ text: "" })
      )

      expect(dto.text).toBe("")
    })

    it.each([
      "moderated",
      "in moderation",
      "blocked",
    ])("preserves moderation status: %s", status => {
      const dto = toMessageDto(
        createMessage({ status })
      )

      expect(dto.status).toBe(status)
    })

    it("preserves acknowledgement arrays", () => {
      const dto = toMessageDto(
        createMessage({
          receivedBy: ["T001", "P001", "P002"],
          readBy: ["T001", "P001"],
        })
      )

      expect(dto.receivedBy).toEqual([
        "T001",
        "P001",
        "P002",
      ])

      expect(dto.readBy).toEqual([
        "T001",
        "P001",
      ])
    })
  })

  describe("internal field protection", () => {
    it("does not expose moderation recovery data", () => {
      const dto = toMessageDto(
        createMessage({
          moderationRecovery: {
            highlightedText: "Internal content",
            badWords: ["test"],
            containsNumber: false,
            containsEmail: false,
            containsLink: false,
          },
        })
      )

      expect(dto).not.toHaveProperty(
        "moderationRecovery"
      )
    })

    it.each([
      "roomName",
      "lastFetch",
      "__v",
      "requestFingerprint",
      "internalMetadata",
      "privateField",
    ])("does not expose internal field: %s", field => {
      const dto = toMessageDto(
        createMessage({
          [field]: "Internal value",
        })
      )

      expect(dto).not.toHaveProperty(field)
    })

    it("does not mutate the original message", () => {
      const message = createMessage({
        files: [validFile],
        internalMetadata: "Private data",
      })

      const original = {
        ...message,
        files: [validFile],
      }

      toMessageDto(message)

      expect(message).toEqual(original)
    })
  })

  describe("historical message compatibility", () => {
    it("supports historical messages without an id", () => {
      const dto = toMessageDto(
        createMessage({
          id: undefined,
        })
      )

      expect(dto).not.toHaveProperty("id")

      expect(dto._id).toBe(OBJECT_ID.toString())
    })

    it.each([
      "id",
      "roomId",
      "senderId",
      "senderName",
      "type",
      "text",
      "status",
      "sendStatus",
    ])("omits missing optional field: %s", field => {
      const dto = toMessageDto(
        createMessage({
          [field]: undefined,
        })
      )

      expect(dto).not.toHaveProperty(field)
    })

    it.each([
      null,
      123,
      true,
      {},
      [],
    ])("omits invalid string values: %j", value => {
      const dto = toMessageDto(
        createMessage({
          text: value,
        })
      )

      expect(dto).not.toHaveProperty("text")
    })

    it("defaults missing acknowledgement arrays to empty arrays", () => {
      const dto = toMessageDto(
        createMessage({
          receivedBy: undefined,
          readBy: undefined,
        })
      )

      expect(dto.receivedBy).toEqual([])
      expect(dto.readBy).toEqual([])
    })

    it("handles null acknowledgement arrays", () => {
      const dto = toMessageDto(
        createMessage({
          receivedBy: null,
          readBy: null,
        })
      )

      expect(dto.receivedBy).toEqual([])
      expect(dto.readBy).toEqual([])
    })
  })

  describe("timestamp conversion", () => {
    it.each([
      "dateTime",
      "createdAt",
      "updatedAt",
    ])("converts %s to an ISO string", field => {
      const dto = toMessageDto(createMessage())

      expect(dto).toHaveProperty(
        field,
        TIMESTAMP.toISOString()
      )
    })

    it.each([
      undefined,
      null,
      new Date("invalid"),
      "invalid",
      123,
    ])("omits invalid timestamps: %j", value => {
      const dto = toMessageDto(
        createMessage({
          dateTime: value,
          createdAt: value,
          updatedAt: value,
        })
      )

      expect(dto).not.toHaveProperty("dateTime")
      expect(dto).not.toHaveProperty("createdAt")
      expect(dto).not.toHaveProperty("updatedAt")
    })
  })

  describe("attachments", () => {
    it("preserves valid attachment metadata", () => {
      const dto = toMessageDto(
        createMessage({
          files: [validFile],
        })
      )

      expect(dto.files).toEqual([validFile])
    })

    it("preserves multiple valid attachments", () => {
      const secondFile = {
        ...validFile,
        key: "test/second.pdf",
        fileName: "second.pdf",
      }

      const dto = toMessageDto(
        createMessage({
          files: [validFile, secondFile],
        })
      )

      expect(dto.files).toEqual([
        validFile,
        secondFile,
      ])
    })

    it("supports attachments without optional fields", () => {
      const file = {
        key: "test/document.pdf",
        fileName: "document.pdf",
        fileType: "application/pdf",
      }

      const dto = toMessageDto(
        createMessage({
          files: [file],
        })
      )

      expect(dto.files).toEqual([file])
    })

    it.each([
      undefined,
      null,
      {},
      "invalid",
      123,
    ])("handles invalid attachment arrays: %j", files => {
      const dto = toMessageDto(
        createMessage({ files })
      )

      expect(dto.files).toEqual([])
    })

    it.each([
      null,
      {},
      "invalid",
      {
        ...validFile,
        key: "",
      },
      {
        ...validFile,
        _id: "invalid",
      },
      {
        ...validFile,
        privateMetadata: "Internal data",
      },
    ])("excludes invalid attachments: %j", file => {
      const dto = toMessageDto(
        createMessage({
          files: [file],
        })
      )

      expect(dto.files).toEqual([])
    })

    it("preserves valid attachments alongside invalid ones", () => {
      const dto = toMessageDto(
        createMessage({
          files: [
            null,
            validFile,
            {},
            {
              ...validFile,
              key: "",
            },
          ],
        })
      )

      expect(dto.files).toEqual([validFile])
    })
  })
})
