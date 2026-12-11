import { AppError } from "@/lib/errors/appError"

import { findMessageHistory } from "@/repositories/message.repository"

import {
  createHistoryCursor,
} from "@/lib/messaging/createHistoryCursor"

import {
  toMessageDto,
} from "@/lib/messaging/toMessageDto"

import type {
  MessageDto,
} from "@/types/messageDto.types"

import { authoriseRoom } from "@/services/roomAuthorisation.service"

import { messageHistoryQuerySchema } from "@/validation/message.schema"

import type { AuthenticatedUser } from "@/types/auth.types"

import type {
  MessageHistoryOptions,
  MessageHistoryResponse,
} from "@/types/message.types"

export async function getMessageHistory(
  data: unknown,
  user: AuthenticatedUser
): Promise<MessageHistoryResponse<MessageDto>> {
  const result = messageHistoryQuerySchema.safeParse(data)

  if (!result.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Invalid message history parameters"
    )
  }

  const {
    roomId,
    limit,
    beforeCreatedAt,
    beforeId,
  } = result.data

  await authoriseRoom(roomId, user)

  const options: MessageHistoryOptions = {
    roomId,
    limit: limit + 1,
  }

  if (beforeCreatedAt !== undefined && beforeId !== undefined) {
    options.before = {
      createdAt: beforeCreatedAt,
      id: beforeId,
    }
  }

  const messages = await findMessageHistory(options)

  const hasMore = messages.length > limit

  const records = messages.slice(0, limit)

  const nextCursor = createHistoryCursor(
    records,
    hasMore
  )

  return {
    roomId,
    records: records.map(toMessageDto),
    hasMore,
    nextCursor,
  }
}
