import type {
  MessageModerationStatus,
} from "@/types/moderation.types"

import type {
  MessageFile,
} from "@/validation/messageFile.schema"

import type {
  ModerationRecoveryData,
} from "@/types/blockedMessage.types"

export interface MessageCreationData {
  id: string
  roomId: string
  text: string
  files: MessageFile[]
}

export interface NewMessageData
  extends MessageCreationData {
  senderId: string
  senderName: string
  roomName: string
  type: string
  dateTime: Date
  status: MessageModerationStatus
  sendStatus: string
  receivedBy: string[]
  readBy: string[]
  moderationRecovery?: ModerationRecoveryData
}

export interface MessageCreationResponse<T> {
  message: T
  created: boolean
}
