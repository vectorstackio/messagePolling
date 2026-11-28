import { AppError } from "@/lib/errors/appError"

import type {
  RecentMessage,
} from "@/repositories/message.repository"

import type {
  HistoryCursor,
} from "@/types/message.types"

export function createHistoryCursor(
  records: RecentMessage[],
  hasMore: boolean
): HistoryCursor | null {
  if (!hasMore) {
    return null
  }

  const lastMessage = records.at(-1)

  if (
    !lastMessage ||
    !(lastMessage.createdAt instanceof Date) ||
    !Number.isFinite(lastMessage.createdAt.getTime())
  ) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Unable to generate message history cursor"
    )
  }

  return {
    beforeCreatedAt: lastMessage.createdAt.toISOString(),
    beforeId: lastMessage._id.toString(),
  }
}
