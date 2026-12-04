import { AppError } from "@/lib/errors/appError"

import {
  clearModerationRecovery,
  findMessagesAwaitingRecovery,
  type RecentMessage,
} from "@/repositories/message.repository"

import {
  upsertBlockedMessage,
} from "@/repositories/blockedMessage.repository"

import { getLogger } from "@/lib/logging/logger"

export async function completeModeration(
  message: RecentMessage
): Promise<void> {
  const recovery = message.moderationRecovery

  if (!recovery) {
    return
  }

  if (message.status !== "in moderation") {
    await clearModerationRecovery(
      message._id.toString()
    )

    return
  }

  const {
    id,
    roomId,
    type,
    senderId,
    senderName,
  } = message

  if (
    !id ||
    !roomId ||
    !type ||
    !senderId ||
    !senderName
  ) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Invalid persisted message"
    )
  }

  try {
    await upsertBlockedMessage({
      id,
      roomId,
      type,
      senderId,
      senderName,
      text: recovery.highlightedText,
      status: "in moderation",
      badWords: recovery.badWords,
      containsNumber: recovery.containsNumber,
      containsEmail: recovery.containsEmail,
      containsLink: recovery.containsLink,
    })

    await clearModerationRecovery(
      message._id.toString()
    )
  } catch {
    throw new AppError(
      "SERVICE_UNAVAILABLE",
      "Unable to complete message moderation"
    )
  }
}

export interface ModerationRecoveryResult {
  processed: number
  recovered: number
  failed: number
}

const DEFAULT_BATCH_SIZE = 100
const MAX_BATCH_SIZE = 500

export async function recoverPendingModeration(
  batchSize = DEFAULT_BATCH_SIZE
): Promise<ModerationRecoveryResult> {
  if (
    !Number.isInteger(batchSize) ||
    batchSize < 1 ||
    batchSize > MAX_BATCH_SIZE
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Invalid recovery batch size"
    )
  }

  const logger = getLogger()

  const messages = await findMessagesAwaitingRecovery(
    batchSize
  )

  const result: ModerationRecoveryResult = {
    processed: messages.length,
    recovered: 0,
    failed: 0,
  }

  for (const message of messages) {
    try {
      await completeModeration(message)

      result.recovered++
    } catch {
      result.failed++

      logger.error(
        {
          messageId: message._id.toString(),
        },
        "Moderation recovery failed"
      )
    }
  }

  logger.info(
    { ...result },
    "Moderation recovery batch completed"
  )

  return result
}
