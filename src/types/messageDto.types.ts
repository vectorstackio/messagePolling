import type {
  MessageFile,
} from "@/validation/messageFile.schema"

export interface MessageDto {
  _id: string
  id?: string
  roomId?: string
  senderId?: string
  senderName?: string
  type?: string
  text?: string
  dateTime?: string
  files: MessageFile[]
  status?: string
  sendStatus?: string
  receivedBy: string[]
  readBy: string[]
  createdAt?: string
  updatedAt?: string
}
