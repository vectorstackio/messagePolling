import { Types, type FilterQuery } from "mongoose"

import { connectToDatabase } from "@/lib/db/mongodb"

import {
  MessageModel,
  type MessageDocument,
} from "@/models/message.model"

import type {
  RecentMessagesOptions,
  MessageHistoryOptions,
} from "@/types/message.types"

export type RecentMessage = MessageDocument & {
  _id: Types.ObjectId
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
