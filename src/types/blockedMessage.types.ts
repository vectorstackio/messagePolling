export interface ModerationRecoveryData {
  highlightedText: string
  badWords: string[]
  containsNumber: boolean
  containsEmail: boolean
  containsLink: boolean
}

export interface NewBlockedMessageData {
  id: string
  roomId: string
  roomName: string
  type: string
  text: string
  senderId: string
  senderName: string
  status: "in moderation"
  badWords: string[]
  containsNumber: boolean
  containsEmail: boolean
  containsLink: boolean
}
