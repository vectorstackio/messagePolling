import { MESSAGING_CONFIG } from "@/lib/config/messaging"
import { AppError } from "@/lib/errors/appError"

import {
  findLatestRoomMessages,
  countRoomMessages,
  type RecentMessage,
} from "@/repositories/message.repository"

import { authoriseRooms } from "@/services/roomAuthorisation.service"
import { initialMessagesSchema } from "@/validation/message.schema"

import type { AuthenticatedUser } from "@/types/auth.types"

import type {
  InitialRoomMessages,
  InitialMessagesResponse,
} from "@/types/message.types"

export async function getInitialMessages(
  data: unknown,
  user: AuthenticatedUser
): Promise<InitialMessagesResponse<RecentMessage>> {
  const parsed = initialMessagesSchema.safeParse(data)

  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Invalid initial message parameters"
    )
  }

  const { roomIds, limit } = parsed.data
  const { concurrency } = MESSAGING_CONFIG.initialisation

  const nextCursor = new Date().toISOString()

  const authorisedRoomIds = await authoriseRooms(
    roomIds,
    user
  )

  const rooms: Record<
    string,
    InitialRoomMessages<RecentMessage>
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
        const records = await findLatestRoomMessages(
          roomId,
          limit
        )

        const total = await countRoomMessages(roomId)

        rooms[roomId] = {
          records,
          total,
          hasMore: total > records.length,
        }
      })
    )
  }

  return {
    rooms,
    nextCursor,
  }
}
