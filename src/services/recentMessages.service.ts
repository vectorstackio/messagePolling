import { MESSAGING_CONFIG } from "@/lib/config/messaging"
import { AppError } from "@/lib/errors/appError"

import {
  findRecentMessages,
} from "@/repositories/message.repository"

import {
  authoriseRooms,
} from "@/services/roomAuthorisation.service"

import {
  recentMessagesQuerySchema,
} from "@/validation/message.schema"

import {
  toMessageDto,
} from "@/lib/messaging/toMessageDto"

import type {
  MessageDto,
} from "@/types/messageDto.types"

import type {
  AuthenticatedUser,
} from "@/types/auth.types"

import type {
  RecentMessagesOptions,
  RecentMessagesResponse,
} from "@/types/message.types"

export async function getRecentMessages(
  data: unknown,
  user: AuthenticatedUser,
): Promise<RecentMessagesResponse<MessageDto>> {
  const result = recentMessagesQuerySchema.safeParse(data)

  if (!result.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Invalid polling parameters",
    )
  }

  const {
    roomIds,
    since,
    continuation,
  } = result.data

  const {
    pageSize,
    overlapMs,
    maxWindowMs,
  } = MESSAGING_CONFIG.polling

  const now = new Date()

  if (since.getTime() > now.getTime()) {
    throw new AppError(
      "BAD_REQUEST",
      "Polling timestamp cannot be in the future",
    )
  }

  const authorisedRoomIds = await authoriseRooms(
    roomIds,
    user,
  )

  if (now.getTime() - since.getTime() > maxWindowMs) {
    return {
      records: [],
      nextCursor: null,
      hasMore: false,
      requiresInitialisation: true,
      continuation: null,
    }
  }

  const from = new Date(
    Math.max(0, since.getTime() - overlapMs),
  )

  const to = continuation?.until ?? now

  if (
    to.getTime() > now.getTime() ||
    to.getTime() < since.getTime()
  ) {
    throw new AppError(
      "BAD_REQUEST",
      "Invalid polling window",
    )
  }

  const options: RecentMessagesOptions = {
    roomIds: authorisedRoomIds,
    from,
    to,
    limit: pageSize + 1,
  }

  if (continuation) {
    const after = continuation.afterUpdatedAt.getTime()

    if (
      after < from.getTime() ||
      after >= to.getTime()
    ) {
      throw new AppError(
        "BAD_REQUEST",
        "Invalid continuation timestamp",
      )
    }

    options.after = {
      updatedAt: continuation.afterUpdatedAt,
      id: continuation.afterId,
    }
  }

  const messages = await findRecentMessages(options)

  const hasMore = messages.length > pageSize
  const records = messages.slice(0, pageSize)

  if (hasMore) {
    const lastMessage = records.at(-1)

    if (!lastMessage?.updatedAt) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Unable to generate polling continuation",
      )
    }

    return {
      records: records.map(toMessageDto),
      nextCursor: null,
      hasMore: true,
      requiresInitialisation: false,
      continuation: {
        until: to.toISOString(),
        afterUpdatedAt: lastMessage.updatedAt.toISOString(),
        afterId: lastMessage._id.toString(),
      },
    }
  }

  return {
    records: records.map(toMessageDto),
    nextCursor: to.toISOString(),
    hasMore: false,
    requiresInitialisation: false,
    continuation: null,
  }
}
