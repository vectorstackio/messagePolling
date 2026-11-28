export type AcknowledgementType = "read" | "received"

export interface MessageAcknowledgementTarget {
  _id: string
  roomId: string
}

export interface MessageAcknowledgementOptions {
  messageIds: string[]
  roomIds: string[]
  userId: string
  type: AcknowledgementType
}

export interface MessageAcknowledgementResponse {
  requestedCount: number
  modifiedCount: number
  unchangedCount: number
}
