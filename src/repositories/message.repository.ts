import { Types, type FilterQuery } from "mongoose"

import { connectToDatabase } from "@/lib/db/mongodb"

import {
  MessageModel,
  type MessageDocument,
} from "@/models/message.model"

import type {
  NewMessageData,
} from "@/types/messageCreation.types"

import { AppError } from "@/lib/errors/appError"

import type {
  RecentMessagesOptions,
  MessageHistoryOptions,
} from "@/types/message.types"

export type RecentMessage = MessageDocument & {
  _id: Types.ObjectId
}

export interface MessageInsertionResult {
  message: RecentMessage
  created: boolean
}

export async function findRecentMessages(
  options: RecentMessagesOptions,
): Promise<RecentMessage[]> {
  const {
    roomIds,
    from,
    to,
    limit,
    after,
  } = options

  if (roomIds.length === 0) {
    return []
  }

  await connectToDatabase()

  const filter: FilterQuery<MessageDocument> = {
    roomId: { $in: roomIds },
    status: "moderated",
    updatedAt: {
      $gte: from,
      $lt: to,
    },
  }

  if (after) {
    filter.$or = [
      {
        updatedAt: {
          $gt: after.updatedAt,
        },
      },
      {
        updatedAt: after.updatedAt,
        _id: {
          $gt: new Types.ObjectId(after.id),
        },
      },
    ]
  }

  return MessageModel.find(filter)
    .sort({
      updatedAt: 1,
      _id: 1,
    })
    .limit(limit)
    .lean<RecentMessage[]>()
    .exec()
}

export async function findLatestRoomMessages(
  roomId: string,
  limit: number
): Promise<RecentMessage[]> {
  await connectToDatabase()

  return MessageModel.find({
    roomId,
    status: "moderated",
  })
    .sort({
      createdAt: -1,
      _id: -1,
    })
    .limit(limit)
    .lean<RecentMessage[]>()
    .exec()
}

export async function countRoomMessages(
  roomId: string
): Promise<number> {
  await connectToDatabase()

  return MessageModel.countDocuments({
    roomId,
    status: "moderated",
  }).exec()
}

export async function findMessageHistory(
  options: MessageHistoryOptions
): Promise<RecentMessage[]> {
  const { roomId, limit, before } = options

  await connectToDatabase()

  const filter: FilterQuery<MessageDocument> = {
    roomId,
    status: "moderated",
  }

  if (before) {
    filter.createdAt = {
      $lte: before.createdAt,
    }

    filter.$or = [
      {
        createdAt: {
          $lt: before.createdAt,
        },
      },
      {
        createdAt: before.createdAt,
        _id: {
          $lt: new Types.ObjectId(before.id),
        },
      },
    ]
  }

  return MessageModel.find(filter)
    .sort({
      createdAt: -1,
      _id: -1,
    })
    .limit(limit)
    .lean<RecentMessage[]>()
    .exec()
}

export async function findMessageById(
  id: string
): Promise<RecentMessage | null> {
  await connectToDatabase()

  const messages = await MessageModel
    .find({ id })
    .select("+moderationRecovery")
    .limit(2)
    .lean<RecentMessage[]>()
    .exec()

  if (messages.length > 1) {
    throw new AppError(
      "CONFLICT",
      "Message identifier is not unique"
    )
  }

  return messages[0] ?? null
}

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

export async function insertMessageIfAbsent(
  data: NewMessageData
): Promise<MessageInsertionResult> {
  await connectToDatabase()

  const now = new Date()

  let created = false

  try {
    const result = await MessageModel.updateOne(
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

    created = result.upsertedCount === 1
  } catch (error) {
    if (!isDuplicateMessageIdError(error)) {
      throw error
    }
  }

  const message = await findMessageById(
    data.id
  )

  if (!message) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Unable to retrieve persisted message"
    )
  }

  return {
    message,
    created,
  }
}

export async function clearModerationRecovery(
  messageId: string
): Promise<void> {
  await connectToDatabase()

  await MessageModel.updateOne(
    {
      _id: new Types.ObjectId(messageId),
      moderationRecovery: {
        $exists: true,
      },
    },
    {
      $unset: {
        moderationRecovery: "",
      },
    },
    {
      timestamps: false,
    }
  ).exec()
}

export async function findMessagesAwaitingRecovery(
  limit: number
): Promise<RecentMessage[]> {
  await connectToDatabase()

  return MessageModel.find({
    moderationRecovery: {
      $exists: true,
    },
  })
    .select("+moderationRecovery")
    .sort({
      _id: 1,
    })
    .limit(limit)
    .lean<RecentMessage[]>()
    .exec()
}
