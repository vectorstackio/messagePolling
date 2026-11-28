export interface MessagePageCursor {
  updatedAt: Date
  id: string
}

export interface RecentMessagesOptions {
  roomIds: string[]
  from: Date
  to: Date
  limit: number
  after?: MessagePageCursor
}

export interface PollingContinuation {
  until: string
  afterUpdatedAt: string
  afterId: string
}

export interface RecentMessagesResponse<T> {
  records: T[]
  nextCursor: string | null
  hasMore: boolean
  requiresInitialisation: boolean
  continuation: PollingContinuation | null
}

export interface InitialRoomMessages<T> {
  records: T[]
  total: number
  hasMore: boolean
  nextCursor: HistoryCursor | null
}

export interface InitialMessagesResponse<T> {
  rooms: Record<string, InitialRoomMessages<T>>
  nextCursor: string
}

export interface HistoryCursor {
  beforeCreatedAt: string
  beforeId: string
}

export interface HistoryPageCursor {
  createdAt: Date
  id: string
}

export interface MessageHistoryOptions {
  roomId: string
  limit: number
  before?: HistoryPageCursor
}

export interface MessageHistoryResponse<T> {
  roomId: string
  records: T[]
  hasMore: boolean
  nextCursor: HistoryCursor | null
}
