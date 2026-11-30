import {
  connectToDatabase,
} from "@/lib/db/mongodb"

import {
  BlockedMessageModel,
} from "@/models/blockedMessage.model"

import type {
  NewBlockedMessageData,
} from "@/types/blockedMessage.types"

export async function upsertBlockedMessage(
  data: NewBlockedMessageData
): Promise<void> {
  await connectToDatabase()

  const now = new Date()

  await BlockedMessageModel.updateOne(
    {
      id: data.id,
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
}
