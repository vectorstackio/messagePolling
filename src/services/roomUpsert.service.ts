import { AppError } from "@/lib/errors/appError"

import {
  calculateRoomMemberships,
} from "@/services/roomMembership.service"

import {
  upsertRooms,
} from "@/repositories/room.repository"

import {
  roomUpsertSchema,
} from "@/validation/room.schema"

import type {
  AuthenticatedUser,
} from "@/types/auth.types"

import type {
  RoomUpsert,
} from "@/types/room.types"

export async function upsertUserRooms(
  data: unknown,
  user: AuthenticatedUser,
): Promise<string[]> {
  const result = roomUpsertSchema.safeParse(data)

  if (!result.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Invalid room data",
    )
  }

  const rooms = result.data

  const tutorIds = new Set<string>()

  for (const room of rooms) {
    const tutorId = room.id.split("__")[0]

    if (!tutorId) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Invalid room ID",
      )
    }

    tutorIds.add(tutorId)
  }

  const memberships = await calculateRoomMemberships(
    [...tutorIds],
  )

  const roomsToUpsert: RoomUpsert[] = []

  for (const room of rooms) {
    const membership = memberships.get(room.id)

    if (
      !membership ||
      !membership.memberIds.includes(user.id)
    ) {
      throw new AppError(
        "FORBIDDEN",
        "Access to one or more rooms is denied",
      )
    }

    roomsToUpsert.push({
      ...room,
      memberIds: membership.memberIds,
      type: membership.type,
    })
  }

  await upsertRooms(roomsToUpsert)

  return roomsToUpsert.map((room) => room.id)
}
