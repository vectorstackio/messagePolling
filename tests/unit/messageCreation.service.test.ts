import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import { Types } from "mongoose"

import { AppError } from "@/lib/errors/appError"

import {
  findMessageById,
  insertMessageIfAbsent,
  clearModerationRecovery,
  type RecentMessage,
} from "@/repositories/message.repository"

import {
  upsertBlockedMessage,
} from "@/repositories/blockedMessage.repository"

import {
  getAuthorisedRoom,
} from "@/services/roomAuthorisation.service"

import {
  moderateMessage,
} from "@/services/moderation.service"

import {
  createUserMessage,
} from "@/services/messageCreation.service"

import type {
  AuthenticatedUser,
} from "@/types/auth.types"

import type {
  ModerationResult,
} from "@/types/moderation.types"

vi.mock("@/repositories/message.repository", () => ({
  findMessageById: vi.fn(),
  insertMessageIfAbsent: vi.fn(),
  clearModerationRecovery: vi.fn(),
}))

vi.mock(
  "@/repositories/blockedMessage.repository",
  () => ({
    upsertBlockedMessage: vi.fn(),
  })
)

vi.mock(
  "@/services/roomAuthorisation.service",
  () => ({
    getAuthorisedRoom: vi.fn(),
  })
)

vi.mock("@/services/moderation.service", () => ({
  moderateMessage: vi.fn(),
}))

const findMessageMock = vi.mocked(findMessageById)

const insertMessageMock = vi.mocked(
  insertMessageIfAbsent
)

const clearRecoveryMock = vi.mocked(
  clearModerationRecovery
)

const upsertBlockedMock = vi.mocked(
  upsertBlockedMessage
)

const getRoomMock = vi.mocked(getAuthorisedRoom)

const moderateMock = vi.mocked(moderateMessage)

const MESSAGE_ID =
  "550e8400-e29b-41d4-a716-446655440000"

const ROOM_ID = "T001__P001"

const OBJECT_ID = new Types.ObjectId()

const TIMESTAMP = new Date(
  "2026-11-30T10:00:00.000Z"
)

const user: AuthenticatedUser = {
  id: "T001",
  firstName: "Test",
  lastName: "Tutor",
  type: "Tutor",
}

const validInput = {
  id: MESSAGE_ID,
  roomId: ROOM_ID,
  text: "Hello, how are you?",
  files: [],
}

const cleanModeration: ModerationResult = {
  status: "moderated",
  containsBadWords: false,
  badWords: [],
  containsNumber: false,
  containsEmail: false,
  containsLink: false,
  matches: [],
  highlightedText: validInput.text,
}

const flaggedModeration: ModerationResult = {
  status: "in moderation",
  containsBadWords: true,
  badWords: ["badword"],
  containsNumber: false,
  containsEmail: false,
  containsLink: false,
  matches: [
    {
      start: 0,
      end: 7,
      type: "badWord",
    },
  ],
  highlightedText:
    '<span class="bg-warning">badword</span>',
}

const recoveryData = {
  highlightedText:
    flaggedModeration.highlightedText,
  badWords: ["badword"],
  containsNumber: false,
  containsEmail: false,
  containsLink: false,
}

function createPersistedMessage(
  overrides: Partial<RecentMessage> = {}
): RecentMessage {
  return {
    _id: OBJECT_ID,
    id: MESSAGE_ID,
    roomId: ROOM_ID,
    senderId: user.id,
    senderName: "Test Tutor",
    type: "onetoone",
    text: validInput.text,
    files: [],
    status: "moderated",
    sendStatus: "sent",
    receivedBy: [user.id],
    readBy: [user.id],
    dateTime: TIMESTAMP,
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
    ...overrides,
  }
}

describe("Message creation service", () => {
  beforeEach(() => {
    vi.resetAllMocks()

    getRoomMock.mockResolvedValue({
      id: ROOM_ID,
      type: "onetoone",
    })

    findMessageMock.mockResolvedValue(null)

    moderateMock.mockResolvedValue(
      cleanModeration
    )

    insertMessageMock.mockResolvedValue({
      message: createPersistedMessage(),
      created: true,
    })

    upsertBlockedMock.mockResolvedValue(undefined)

    clearRecoveryMock.mockResolvedValue(undefined)
  })

  describe("request validation", () => {
    it.each([
      null,
      undefined,
      {},
      [],
      "invalid",
    ])("rejects invalid input: %j", async input => {
      await expect(
        createUserMessage(input, user)
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      })

      expect(getRoomMock).not.toHaveBeenCalled()
    })

    it("rejects an invalid UUID", async () => {
      await expect(
        createUserMessage(
          {
            ...validInput,
            id: "invalid-id",
          },
          user
        )
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      })
    })

    it("rejects an invalid room ID", async () => {
      await expect(
        createUserMessage(
          {
            ...validInput,
            roomId: "invalid-room",
          },
          user
        )
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      })
    })

    it.each(["", " ", "\n\t"])(
      "rejects empty or whitespace-only text",
      async text => {
        await expect(
          createUserMessage(
            {
              ...validInput,
              text,
            },
            user
          )
        ).rejects.toMatchObject({
          code: "VALIDATION_ERROR",
        })
      }
    )

    it("rejects excessively long messages", async () => {
      await expect(
        createUserMessage(
          {
            ...validInput,
            text: "a".repeat(10001),
          },
          user
        )
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      })
    })

    it.each([
      ["senderId", "P002"],
      ["senderName", "Another User"],
      ["status", "moderated"],
      ["sendStatus", "sent"],
      ["receivedBy", ["P002"]],
      ["readBy", ["P002"]],
      ["dateTime", TIMESTAMP.toISOString()],
      ["type", "group"],
      ["moderationRecovery", {}],
    ])(
      "rejects client-supplied %s",
      async (field, value) => {
        await expect(
          createUserMessage(
            {
              ...validInput,
              [field]: value,
            },
            user
          )
        ).rejects.toMatchObject({
          code: "VALIDATION_ERROR",
        })

        expect(
          insertMessageMock
        ).not.toHaveBeenCalled()
      }
    )

    it("rejects invalid attachment metadata", async () => {
      await expect(
        createUserMessage(
          {
            ...validInput,
            files: [{ key: "incomplete" }],
          },
          user
        )
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      })
    })

    it("rejects more than 10 attachments", async () => {
      const files = Array.from(
        { length: 11 },
        (_, index) => ({
          key: `file-${index}`,
          fileName: `file-${index}.png`,
          fileType: "image/png",
        })
      )

      await expect(
        createUserMessage(
          {
            ...validInput,
            files,
          },
          user
        )
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      })
    })

    it("defaults missing files to an empty array", async () => {
      const { files: _files, ...input } = validInput

      await createUserMessage(input, user)

      expect(insertMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          files: [],
        })
      )
    })

    it("normalises uppercase UUIDs", async () => {
      await createUserMessage(
        {
          ...validInput,
          id: MESSAGE_ID.toUpperCase(),
        },
        user
      )

      expect(findMessageMock).toHaveBeenCalledWith(
        MESSAGE_ID
      )
    })
  })

  describe("room authorisation", () => {
    it("checks the authenticated user's room access", async () => {
      await createUserMessage(validInput, user)

      expect(getRoomMock).toHaveBeenCalledWith(
        ROOM_ID,
        user
      )
    })

    it("rejects unauthorised room access", async () => {
      getRoomMock.mockRejectedValue(
        new AppError(
          "FORBIDDEN",
          "Access to the room is denied"
        )
      )

      await expect(
        createUserMessage(validInput, user)
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      })

      expect(
        findMessageMock
      ).not.toHaveBeenCalled()

      expect(
        moderateMock
      ).not.toHaveBeenCalled()

      expect(
        insertMessageMock
      ).not.toHaveBeenCalled()
    })

    it("rejects an invalid stored room type", async () => {
      getRoomMock.mockResolvedValue({
        id: ROOM_ID,
        type: "invalid",
      })

      await expect(
        createUserMessage(validInput, user)
      ).rejects.toMatchObject({
        code: "INTERNAL_ERROR",
      })

      expect(
        insertMessageMock
      ).not.toHaveBeenCalled()
    })

    it("rejects a room without a type", async () => {
      getRoomMock.mockResolvedValue({
        id: ROOM_ID,
      })

      await expect(
        createUserMessage(validInput, user)
      ).rejects.toMatchObject({
        code: "INTERNAL_ERROR",
      })
    })
  })

  describe("clean message creation", () => {
    it("returns a newly created message", async () => {
      const result = await createUserMessage(
        validInput,
        user
      )

      expect(result.created).toBe(true)

      expect(result.message.id).toBe(MESSAGE_ID)

      expect(result.message._id).toBe(
        OBJECT_ID.toString()
      )
    })

    it("passes the message text to moderation", async () => {
      await createUserMessage(validInput, user)

      expect(moderateMock).toHaveBeenCalledWith(
        validInput.text
      )
    })

    it("derives sender information from authentication", async () => {
      await createUserMessage(validInput, user)

      expect(insertMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          senderId: "T001",
          senderName: "Test Tutor",
        })
      )
    })

    it("generates the message timestamp on the server", async () => {
      const before = Date.now()

      await createUserMessage(validInput, user)

      const after = Date.now()

      const inserted =
        insertMessageMock.mock.calls[0]?.[0]

      expect(inserted?.dateTime).toBeInstanceOf(Date)

      expect(
        inserted?.dateTime.getTime()
      ).toBeGreaterThanOrEqual(before)

      expect(
        inserted?.dateTime.getTime()
      ).toBeLessThanOrEqual(after)
    })

    it("sets the expected message status", async () => {
      await createUserMessage(validInput, user)

      expect(insertMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "moderated",
          sendStatus: "sent",
        })
      )
    })

    it("initialises both acknowledgement arrays", async () => {
      await createUserMessage(validInput, user)

      expect(insertMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          receivedBy: [user.id],
          readBy: [user.id],
        })
      )
    })

    it("uses the stored group room type", async () => {
      getRoomMock.mockResolvedValue({
        id: ROOM_ID,
        type: "group",
      })

      await createUserMessage(validInput, user)

      expect(insertMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "group",
        })
      )
    })

    it("does not include roomName", async () => {
      await createUserMessage(validInput, user)

      const inserted =
        insertMessageMock.mock.calls[0]?.[0]

      expect(inserted).not.toHaveProperty("roomName")
    })

    it("does not create moderation recovery data", async () => {
      await createUserMessage(validInput, user)

      const inserted =
        insertMessageMock.mock.calls[0]?.[0]

      expect(inserted).not.toHaveProperty(
        "moderationRecovery"
      )
    })

    it("does not create a blocked message", async () => {
      await createUserMessage(validInput, user)

      expect(
        upsertBlockedMock
      ).not.toHaveBeenCalled()

      expect(
        clearRecoveryMock
      ).not.toHaveBeenCalled()
    })

    it("preserves valid attachment metadata", async () => {
      const files = [
        {
          key: "file-key",
          fileName: "file-key.png",
          originalName: "upload.png",
          fileType: "image/png",
        },
      ]

      insertMessageMock.mockResolvedValue({
        message: createPersistedMessage({ files }),
        created: true,
      })

      const result = await createUserMessage(
        {
          ...validInput,
          files,
        },
        user
      )

      expect(insertMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({ files })
      )

      expect(result.message.files).toEqual(files)
    })
  })

  describe("idempotent retries", () => {
    it("returns an existing matching message", async () => {
      const existing = createPersistedMessage()

      findMessageMock.mockResolvedValue(existing)

      const result = await createUserMessage(
        validInput,
        user
      )

      expect(result.created).toBe(false)

      expect(result.message).toEqual({
        ...existing,
        _id: OBJECT_ID.toString(),
        dateTime: TIMESTAMP.toISOString(),
        createdAt: TIMESTAMP.toISOString(),
        updatedAt: TIMESTAMP.toISOString(),
      })
    })

    it("does not moderate or insert an existing message again", async () => {
      findMessageMock.mockResolvedValue(
        createPersistedMessage()
      )

      await createUserMessage(validInput, user)

      expect(
        moderateMock
      ).not.toHaveBeenCalled()

      expect(
        insertMessageMock
      ).not.toHaveBeenCalled()
    })

    it("preserves existing message timestamps", async () => {
      findMessageMock.mockResolvedValue(
        createPersistedMessage()
      )

      const result = await createUserMessage(
        validInput,
        user
      )

      expect(result.message.createdAt).toBe(
        TIMESTAMP.toISOString()
      )

      expect(result.message.updatedAt).toBe(
        TIMESTAMP.toISOString()
      )
    })

    it("preserves existing acknowledgements", async () => {
      findMessageMock.mockResolvedValue(
        createPersistedMessage({
          readBy: ["T001", "P001"],
          receivedBy: ["T001", "P001"],
        })
      )

      const result = await createUserMessage(
        validInput,
        user
      )

      expect(result.message.readBy).toEqual([
        "T001",
        "P001",
      ])
    })

    it.each([
      { senderId: "P002" },
      { roomId: "T001__P002" },
      { text: "Different message" },
      {
        files: [
          {
            key: "different-file",
            fileName: "different.png",
            fileType: "image/png",
          },
        ],
      },
    ])(
      "rejects conflicting existing messages: %j",
      async overrides => {
        findMessageMock.mockResolvedValue(
          createPersistedMessage(overrides)
        )

        await expect(
          createUserMessage(validInput, user)
        ).rejects.toMatchObject({
          code: "CONFLICT",
        })

        expect(
          insertMessageMock
        ).not.toHaveBeenCalled()

        expect(
          upsertBlockedMock
        ).not.toHaveBeenCalled()
      }
    )

    it("rechecks authorisation before returning an existing message", async () => {
      findMessageMock.mockResolvedValue(
        createPersistedMessage()
      )

      getRoomMock.mockRejectedValue(
        new AppError(
          "FORBIDDEN",
          "Access denied"
        )
      )

      await expect(
        createUserMessage(validInput, user)
      ).rejects.toMatchObject({
        code: "FORBIDDEN",
      })

      expect(
        findMessageMock
      ).not.toHaveBeenCalled()
    })
  })

  describe("concurrent insertion", () => {
    it("returns the matching message inserted by another request", async () => {
      insertMessageMock.mockResolvedValue({
        message: createPersistedMessage(),
        created: false,
      })

      const result = await createUserMessage(
        validInput,
        user
      )

      expect(result.created).toBe(false)

      expect(result.message._id).toBe(
        OBJECT_ID.toString()
      )
    })

    it("rejects conflicting content inserted concurrently", async () => {
      insertMessageMock.mockResolvedValue({
        message: createPersistedMessage({
          text: "Different message",
        }),
        created: false,
      })

      await expect(
        createUserMessage(validInput, user)
      ).rejects.toMatchObject({
        code: "CONFLICT",
      })

      expect(
        upsertBlockedMock
      ).not.toHaveBeenCalled()
    })

    it("rejects a message inserted concurrently by another sender", async () => {
      insertMessageMock.mockResolvedValue({
        message: createPersistedMessage({
          senderId: "P002",
        }),
        created: false,
      })

      await expect(
        createUserMessage(validInput, user)
      ).rejects.toMatchObject({
        code: "CONFLICT",
      })
    })
  })

  describe("flagged message creation", () => {
    const flaggedInput = {
      ...validInput,
      text: "badword",
    }

    beforeEach(() => {
      moderateMock.mockResolvedValue(
        flaggedModeration
      )

      insertMessageMock.mockResolvedValue({
        message: createPersistedMessage({
          text: flaggedInput.text,
          status: "in moderation",
          moderationRecovery: recoveryData,
        }),
        created: true,
      })
    })

    it("persists the original message text", async () => {
      await createUserMessage(flaggedInput, user)

      expect(insertMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          text: "badword",
          status: "in moderation",
        })
      )
    })

    it("persists moderation recovery data", async () => {
      await createUserMessage(flaggedInput, user)

      expect(insertMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          moderationRecovery: recoveryData,
        })
      )
    })

    it("creates the blocked message with highlighted text", async () => {
      await createUserMessage(flaggedInput, user)

      expect(upsertBlockedMock).toHaveBeenCalledWith({
        id: MESSAGE_ID,
        roomId: ROOM_ID,
        type: "onetoone",
        senderId: user.id,
        senderName: "Test Tutor",
        text: flaggedModeration.highlightedText,
        status: "in moderation",
        badWords: ["badword"],
        containsNumber: false,
        containsEmail: false,
        containsLink: false,
      })
    })

    it("clears recovery data after blocked message persistence", async () => {
      await createUserMessage(flaggedInput, user)

      expect(clearRecoveryMock).toHaveBeenCalledWith(
        OBJECT_ID.toString()
      )

      expect(
        upsertBlockedMock
      ).toHaveBeenCalledBefore(clearRecoveryMock)
    })

    it("does not expose recovery data to the client", async () => {
      const result = await createUserMessage(
        flaggedInput,
        user
      )

      expect(result.message).not.toHaveProperty(
        "moderationRecovery"
      )

      expect(result.message.status).toBe(
        "in moderation"
      )

      expect(result.message.text).toBe("badword")
    })

    it("returns a retryable error if blocked message persistence fails", async () => {
      upsertBlockedMock.mockRejectedValue(
        new Error("Database unavailable")
      )

      await expect(
        createUserMessage(flaggedInput, user)
      ).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
      })

      expect(
        clearRecoveryMock
      ).not.toHaveBeenCalled()
    })

    it("returns a retryable error if recovery cleanup fails", async () => {
      clearRecoveryMock.mockRejectedValue(
        new Error("Database unavailable")
      )

      await expect(
        createUserMessage(flaggedInput, user)
      ).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
      })

      expect(
        upsertBlockedMock
      ).toHaveBeenCalledOnce()
    })
  })

  describe("moderation recovery", () => {
    const flaggedInput = {
      ...validInput,
      text: "badword",
    }

    beforeEach(() => {
      findMessageMock.mockResolvedValue(
        createPersistedMessage({
          text: flaggedInput.text,
          status: "in moderation",
          moderationRecovery: recoveryData,
        })
      )
    })

    it("completes interrupted moderation on retry", async () => {
      const result = await createUserMessage(
        flaggedInput,
        user
      )

      expect(result.created).toBe(false)

      expect(
        upsertBlockedMock
      ).toHaveBeenCalledOnce()

      expect(
        clearRecoveryMock
      ).toHaveBeenCalledOnce()
    })

    it("does not repeat moderation checks during recovery", async () => {
      await createUserMessage(flaggedInput, user)

      expect(
        moderateMock
      ).not.toHaveBeenCalled()

      expect(
        insertMessageMock
      ).not.toHaveBeenCalled()
    })

    it("does not expose recovery data after a retry", async () => {
      const result = await createUserMessage(
        flaggedInput,
        user
      )

      expect(result.message).not.toHaveProperty(
        "moderationRecovery"
      )
    })

    it("preserves recovery data if the retry fails", async () => {
      upsertBlockedMock.mockRejectedValue(
        new Error("Database unavailable")
      )

      await expect(
        createUserMessage(flaggedInput, user)
      ).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
      })

      expect(
        clearRecoveryMock
      ).not.toHaveBeenCalled()
    })

    it("does not recreate a completed moderation request", async () => {
      findMessageMock.mockResolvedValue(
        createPersistedMessage({
          text: flaggedInput.text,
          status: "in moderation",
        })
      )

      await createUserMessage(flaggedInput, user)

      expect(
        upsertBlockedMock
      ).not.toHaveBeenCalled()
    })

    it.each(["moderated", "blocked"])(
      "preserves an existing staff decision: %s",
      async status => {
        findMessageMock.mockResolvedValue(
          createPersistedMessage({
            text: flaggedInput.text,
            status,
            moderationRecovery: recoveryData,
          })
        )

        const result = await createUserMessage(
          flaggedInput,
          user
        )

        expect(result.message.status).toBe(status)

        expect(
          upsertBlockedMock
        ).not.toHaveBeenCalled()

        expect(
          clearRecoveryMock
        ).toHaveBeenCalledWith(
          OBJECT_ID.toString()
        )
      }
    )

    it("rejects invalid persisted moderation data", async () => {
      findMessageMock.mockResolvedValue(
        createPersistedMessage({
          text: flaggedInput.text,
          status: "in moderation",
          senderName: "",
          moderationRecovery: recoveryData,
        })
      )

      await expect(
        createUserMessage(flaggedInput, user)
      ).rejects.toMatchObject({
        code: "INTERNAL_ERROR",
      })

      expect(
        upsertBlockedMock
      ).not.toHaveBeenCalled()
    })
  })

  describe("dependency failures", () => {
    it("does not persist a message if moderation is unavailable", async () => {
      moderateMock.mockRejectedValue(
        new AppError(
          "SERVICE_UNAVAILABLE",
          "Message moderation is unavailable"
        )
      )

      await expect(
        createUserMessage(validInput, user)
      ).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
      })

      expect(
        insertMessageMock
      ).not.toHaveBeenCalled()

      expect(
        upsertBlockedMock
      ).not.toHaveBeenCalled()
    })

    it("propagates message lookup failures", async () => {
      findMessageMock.mockRejectedValue(
        new Error("Database unavailable")
      )

      await expect(
        createUserMessage(validInput, user)
      ).rejects.toThrow("Database unavailable")

      expect(
        moderateMock
      ).not.toHaveBeenCalled()
    })

    it("propagates message insertion failures", async () => {
      insertMessageMock.mockRejectedValue(
        new Error("Database unavailable")
      )

      await expect(
        createUserMessage(validInput, user)
      ).rejects.toThrow("Database unavailable")

      expect(
        upsertBlockedMock
      ).not.toHaveBeenCalled()
    })
  })
})
