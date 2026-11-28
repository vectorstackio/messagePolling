import { Types, type FilterQuery } from "mongoose"

import { connectToDatabase } from "@/lib/db/mongodb"

import {
  MessageModel,
  type MessageDocument,
} from "@/models/message.model"

import type {
  MessageAcknowledgementTarget,
  MessageAcknowledgementOptions,
} from "@/types/acknowledgement.types"

interface AcknowledgementTargetDocument {
  _id: Types.ObjectId
  roomId: string
}

export async function findAcknowledgementTargets(
  messageIds: string[]
): Promise<MessageAcknowledgementTarget[]> {
  if (messageIds.length === 0) {
    return []
  }

  await connectToDatabase()

  const objectIds = messageIds.map(
    id => new Types.ObjectId(id)
  )

  const records = await MessageModel.find({
    _id: { $in: objectIds },
    status: "moderated",
  })
    .select({
      _id: 1,
      roomId: 1,
    })
    .lean<AcknowledgementTargetDocument[]>()
    .exec()

  return records.map(record => ({
    _id: record._id.toString(),
    roomId: record.roomId,
  }))
}

export async function acknowledgeMessages(
  options: MessageAcknowledgementOptions
): Promise<number> {
  const {
    messageIds,
    roomIds,
    userId,
    type,
  } = options

  if (
    messageIds.length === 0 ||
    roomIds.length === 0 ||
    !userId
  ) {
    return 0
  }

  await connectToDatabase()

  const objectIds = messageIds.map(
    id => new Types.ObjectId(id)
  )

  const filter: FilterQuery<MessageDocument> = {
    _id: { $in: objectIds },
    roomId: { $in: roomIds },
    status: "moderated",
  }

  if (type === "received") {
    filter.receivedBy = { $ne: userId }

    const result = await MessageModel.updateMany(
      filter,
      {
        $addToSet: {
          receivedBy: userId,
        },
      }
    ).exec()

    return result.modifiedCount
  }

  filter.$or = [
    { readBy: { $ne: userId } },
    { receivedBy: { $ne: userId } },
  ]

  const result = await MessageModel.updateMany(
    filter,
    {
      $addToSet: {
        readBy: userId,
        receivedBy: userId,
      },
    }
  ).exec()

  return result.modifiedCount
}
