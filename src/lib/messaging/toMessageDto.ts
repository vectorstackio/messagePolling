import type {
  RecentMessage,
} from "@/repositories/message.repository"

import type {
  MessageDto,
} from "@/types/messageDto.types"

import {
  messageFileSchema,
  type MessageFile,
} from "@/validation/messageFile.schema"

function toIsoString(
  value: Date | null | undefined
): string | undefined {
  if (
    !(value instanceof Date) ||
    !Number.isFinite(value.getTime())
  ) {
    return undefined
  }

  return value.toISOString()
}

function toMessageFiles(
  files: unknown
): MessageFile[] {
  if (!Array.isArray(files)) {
    return []
  }

  const result: MessageFile[] = []

  for (const file of files) {
    const parsed = messageFileSchema.safeParse(file)

    if (parsed.success) {
      result.push(parsed.data)
    }
  }

  return result
}

export function toMessageDto(
  message: RecentMessage
): MessageDto {
  const dto: MessageDto = {
    _id: message._id.toString(),
    files: toMessageFiles(message.files),
    receivedBy: message.receivedBy ?? [],
    readBy: message.readBy ?? [],
  }

  if (typeof message.id === "string") {
    dto.id = message.id
  }

  if (typeof message.roomId === "string") {
    dto.roomId = message.roomId
  }

  if (typeof message.senderId === "string") {
    dto.senderId = message.senderId
  }

  if (typeof message.senderName === "string") {
    dto.senderName = message.senderName
  }

  if (typeof message.type === "string") {
    dto.type = message.type
  }

  if (typeof message.text === "string") {
    dto.text = message.text
  }

  if (typeof message.status === "string") {
    dto.status = message.status
  }

  if (typeof message.sendStatus === "string") {
    dto.sendStatus = message.sendStatus
  }

  const dateTime = toIsoString(message.dateTime)

  if (dateTime !== undefined) {
    dto.dateTime = dateTime
  }

  const createdAt = toIsoString(message.createdAt)

  if (createdAt !== undefined) {
    dto.createdAt = createdAt
  }

  const updatedAt = toIsoString(message.updatedAt)

  if (updatedAt !== undefined) {
    dto.updatedAt = updatedAt
  }

  return dto
}
