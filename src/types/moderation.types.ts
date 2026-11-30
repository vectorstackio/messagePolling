export type MessageModerationStatus =
  | "moderated"
  | "in moderation"

export interface ModerationMatch {
  start: number
  end: number
  type: "badWord" | "number" | "email" | "link"
}

export interface ModerationResult {
  status: MessageModerationStatus
  containsBadWords: boolean
  badWords: string[]
  containsNumber: boolean
  containsEmail: boolean
  containsLink: boolean
  matches: ModerationMatch[]
  highlightedText: string
}

export interface CompiledBlacklistEntry {
  word: string
  regex: RegExp
}
