import { AppError } from "@/lib/errors/appError"

import {
  findAuthorisedRoomIds,
} from "@/repositories/room.repository"

import type {
  AuthenticatedUser,
} from "@/types/auth.types"

export async function authoriseRooms(
  roomIds: string[],
  user: AuthenticatedUser,
): Promise<string[]> {
  const uniqueRoomIds = [...new Set(roomIds)]

  if (
    uniqueRoomIds.length === 0 ||
    uniqueRoomIds.some((id) => !id.trim())
  ) {
    throw new AppError(
      "BAD_REQUEST",
      "Valid room IDs are required",
    )
  }

  const authorisedRoomIds = new Set(
    await findAuthorisedRoomIds(
      uniqueRoomIds,
      user.id,
    ),
  )

  const allRoomsAuthorised = uniqueRoomIds.every(
    (roomId) => authorisedRoomIds.has(roomId),
  )

  if (!allRoomsAuthorised) {
    throw new AppError(
      "FORBIDDEN",
      "Access to one or more rooms is denied",
    )
  }

  return uniqueRoomIds
}

export async function authoriseRoom(
  roomId: string,
  user: AuthenticatedUser,
): Promise<void> {
  await authoriseRooms([roomId], user)
}
