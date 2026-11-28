import { AppError } from "@/lib/errors/appError"

import {
  messageAcknowledgementSchema,
} from "@/validation/acknowledgement.schema"

import {
  findAcknowledgementTargets,
  acknowledgeMessages,
} from "@/repositories/acknowledgement.repository"

import {
  authoriseRooms,
} from "@/services/roomAuthorisation.service"

import type {
  AuthenticatedUser,
} from "@/types/auth.types"

import type {
  AcknowledgementType,
  MessageAcknowledgementResponse,
} from "@/types/acknowledgement.types"

export async function acknowledgeUserMessages(
  data: unknown,
  user: AuthenticatedUser,
  type: AcknowledgementType
): Promise<MessageAcknowledgementResponse> {
  const result =
    messageAcknowledgementSchema.safeParse(data)

  if (!result.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Invalid message acknowledgement parameters"
    )
  }

  const { messageIds } = result.data

  const targets = await findAcknowledgementTargets(
    messageIds
  )

  const targetIds = new Set(
    targets.map(target => target._id)
  )

  if (
    messageIds.some(id => !targetIds.has(id))
  ) {
    throw new AppError(
      "FORBIDDEN",
      "Access to one or more messages is denied"
    )
  }

  const roomIds = [
    ...new Set(
      targets.map(target => target.roomId)
    ),
  ]

  const authorisedRoomIds = await authoriseRooms(
    roomIds,
    user
  )

  const modifiedCount = await acknowledgeMessages({
    messageIds,
    roomIds: authorisedRoomIds,
    userId: user.id,
    type,
  })

  return {
    requestedCount: messageIds.length,
    modifiedCount,
    unchangedCount:
      messageIds.length - modifiedCount,
  }
}
