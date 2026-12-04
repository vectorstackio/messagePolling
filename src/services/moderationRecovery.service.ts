import { AppError } from "@/lib/errors/appError"

import {
  clearModerationRecovery,
  type RecentMessage,
} from "@/repositories/message.repository"

import {
  upsertBlockedMessage,
} from "@/repositories/blockedMessage.repository"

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
