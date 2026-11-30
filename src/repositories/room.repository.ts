import { connectToDatabase } from "@/lib/db/mongodb"
import { RoomModel } from "@/models/room.model"
import type { RoomUpsert, AuthorisedRoom } from "@/types/room.types"
import type { RoomDocument } from "@/models/room.model"

interface RoomIdResult {
  id: string
}

export async function findAuthorisedRoomIds(
  roomIds: string[],
  userId: string,
): Promise<string[]> {
  if (roomIds.length === 0 || !userId) {
    return []
  }

  await connectToDatabase()

  const rooms = await RoomModel.find({
    id: { $in: roomIds },
    memberIds: userId,
  })
    .select({
      _id: 0,
      id: 1,
    })
    .lean<RoomIdResult[]>()
    .exec()

  return [...new Set(rooms.map((room) => room.id))]
}

export async function upsertRooms(
  rooms: RoomUpsert[],
): Promise<void> {
  if (rooms.length === 0) {
    return
  }

  await connectToDatabase()

  await RoomModel.bulkWrite(
    rooms.map(({ id, ...data }) => {
      const fields: Partial<RoomDocument> = {
        memberIds: data.memberIds,
      }

      if (data.membersCount !== undefined) {
        fields.membersCount = data.membersCount
      }

      if (data.type !== undefined) {
        fields.type = data.type
      }

      if (data.isParentNode !== undefined) {
        fields.isParentNode = data.isParentNode
      }

      if (data.isVisible !== undefined) {
        fields.isVisible = data.isVisible
      }

      if (data.placementId !== undefined) {
        fields.placementId = data.placementId
      }

      if (data.parentId !== undefined) {
        fields.parentId = data.parentId
      }

      if (data.isSelected !== undefined) {
        fields.isSelected = data.isSelected
      }

      if (data.isStandalone !== undefined) {
        fields.isStandalone = data.isStandalone
      }

      return {
        updateOne: {
          filter: { id },
          update: {
            $set: fields,
            $setOnInsert: { id },
          },
          upsert: true,
        },
      }
    }),
    {
      ordered: false,
    },
  )
}

export async function findAuthorisedRoom(
  roomId: string,
  userId: string
): Promise<AuthorisedRoom | null> {
  if (!roomId || !userId) {
    return null
  }

  await connectToDatabase()

  return RoomModel.findOne({
    id: roomId,
    memberIds: userId,
  })
    .select({
      _id: 0,
      id: 1,
      type: 1,
      placementId: 1,
      parentId: 1,
    })
    .lean<AuthorisedRoom>()
    .exec()
}
