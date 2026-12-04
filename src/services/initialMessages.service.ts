import { AppError } from "@/lib/errors/appError"

import {
  MESSAGING_CONFIG,
} from "@/lib/config/messaging"

import {
  createHistoryCursor,
} from "@/lib/messaging/createHistoryCursor"

import {
  findLatestRoomMessages,
  countRoomMessages,
} from "@/repositories/message.repository"

import {
  authoriseRooms,
} from "@/services/roomAuthorisation.service"

import {
  initialMessagesSchema,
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
  InitialRoomMessages,
  InitialMessagesResponse,
} from "@/types/message.types"

export async function getInitialMessages(
  data: unknown,
  user: AuthenticatedUser
): Promise<InitialMessagesResponse<MessageDto>> {
  const result = initialMessagesSchema.safeParse(data)

  if (!result.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Invalid initial message parameters"
    )
  }

  const { roomIds, limit } = result.data

  const { concurrency } =
    MESSAGING_CONFIG.initialisation

  const nextCursor = new Date().toISOString()

  const authorisedRoomIds = await authoriseRooms(
    roomIds,
    user
  )

  const rooms: Record<
    string,
    InitialRoomMessages<MessageDto>
  > = {}

  for (
    let index = 0;
    index < authorisedRoomIds.length;
    index += concurrency
  ) {
    const batch = authorisedRoomIds.slice(
      index,
      index + concurrency
    )

    await Promise.all(
      batch.map(async roomId => {
        const messages = await findLatestRoomMessages(
          roomId,
          limit + 1
        )

        const total = await countRoomMessages(roomId)

        const hasMore = messages.length > limit

        const records = messages.slice(0, limit)

        rooms[roomId] = {
          records: records.map(toMessageDto),
          total,
          hasMore,
          nextCursor: createHistoryCursor(
            records,
            hasMore
          ),
        }
      })
    )
  }

  return {
    rooms,
    nextCursor,
  }
}
