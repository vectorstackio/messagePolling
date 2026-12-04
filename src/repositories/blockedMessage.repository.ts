import {
  connectToDatabase,
} from "@/lib/db/mongodb"

import {
  BlockedMessageModel,
} from "@/models/blockedMessage.model"

import type {
  NewBlockedMessageData,
} from "@/types/blockedMessage.types"

function isDuplicateMessageIdError(
  error: unknown
): boolean {
  if (
    typeof error !== "object" ||
    error === null
  ) {
    return false
  }

  if (
    !("code" in error) ||
    error.code !== 11000
  ) {
    return false
  }

  if (!("keyPattern" in error)) {
    return false
  }

  const keyPattern = error.keyPattern

  return (
    typeof keyPattern === "object" &&
    keyPattern !== null &&
    "id" in keyPattern &&
    keyPattern.id === 1
  )
}

export async function upsertBlockedMessage(
  data: NewBlockedMessageData
): Promise<void> {
  await connectToDatabase()

  const now = new Date()

  try {
    await BlockedMessageModel.updateOne(
      {
        id: data.id,
        roomId: data.roomId,
        senderId: data.senderId,
      },
      {
        $setOnInsert: {
          ...data,
          createdAt: now,
          updatedAt: now,
        },
      },
      {
        upsert: true,
        timestamps: false,
        runValidators: true,
      }
    ).exec()
  } catch (error) {
    if (!isDuplicateMessageIdError(error)) {
      throw error
    }

    const existing = await BlockedMessageModel.exists({
      id: data.id,
      roomId: data.roomId,
      senderId: data.senderId,
    }).exec()

    if (!existing) {
      throw error
    }
  }
}
