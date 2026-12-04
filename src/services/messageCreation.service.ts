import { isDeepStrictEqual } from "node:util"

import { AppError } from "@/lib/errors/appError"

import {
  findMessageById,
  insertMessageIfAbsent,
  type RecentMessage,
} from "@/repositories/message.repository"

import {
  completeModeration,
} from "@/services/moderationRecovery.service"

import {
  getAuthorisedRoom,
} from "@/services/roomAuthorisation.service"

import {
  moderateMessage,
} from "@/services/moderation.service"

import {
  messageCreationSchema,
} from "@/validation/messageCreation.schema"

import type {
  AuthenticatedUser,
} from "@/types/auth.types"

import type {
  MessageCreationData,
  NewMessageData,
  MessageCreationResponse,
} from "@/types/messageCreation.types"

export type PublicMessage = Omit<
  RecentMessage,
  "moderationRecovery"
>

function toPublicMessage(
  message: RecentMessage
): PublicMessage {
  const {
    moderationRecovery: _moderationRecovery,
    ...publicMessage
  } = message

  return publicMessage
}

function verifyExistingMessage(
  message: RecentMessage,
  data: MessageCreationData,
  user: AuthenticatedUser
): void {
  const matches =
    message.senderId === user.id &&
    message.roomId === data.roomId &&
    message.text === data.text &&
    isDeepStrictEqual(
      message.files ?? [],
      data.files
    )

  if (!matches) {
    throw new AppError(
      "CONFLICT",
      "Message identifier is already in use"
    )
  }
}

export async function createUserMessage(
  input: unknown,
  user: AuthenticatedUser
): Promise<MessageCreationResponse<PublicMessage>> {
  const parsed =
    messageCreationSchema.safeParse(input)

  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Invalid message data"
    )
  }

  const data = parsed.data

  const room = await getAuthorisedRoom(
    data.roomId,
    user
  )

  const existingMessage = await findMessageById(
    data.id
  )

  if (existingMessage) {
    verifyExistingMessage(
      existingMessage,
      data,
      user
    )

    await completeModeration(existingMessage)

    return {
      message: toPublicMessage(existingMessage),
      created: false,
    }
  }

  if (
    room.type !== "group" &&
    room.type !== "onetoone"
  ) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Invalid room type"
    )
  }

  const moderation = await moderateMessage(
    data.text
  )

  const newMessage: NewMessageData = {
    ...data,
    senderId: user.id,
    senderName:
      `${user.firstName} ${user.lastName}`.trim(),
    type: room.type,
    dateTime: new Date(),
    status: moderation.status,
    sendStatus: "sent",
    receivedBy: [user.id],
    readBy: [user.id],
  }

  if (moderation.status === "in moderation") {
    newMessage.moderationRecovery = {
      highlightedText: moderation.highlightedText,
      badWords: moderation.badWords,
      containsNumber: moderation.containsNumber,
      containsEmail: moderation.containsEmail,
      containsLink: moderation.containsLink,
    }
  }

  const result = await insertMessageIfAbsent(
    newMessage
  )

  verifyExistingMessage(
    result.message,
    data,
    user
  )

  await completeModeration(result.message)

  return {
    message: toPublicMessage(result.message),
    created: result.created,
  }
}
