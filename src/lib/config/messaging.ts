export const MESSAGING_CONFIG = {
  polling: {
    pageSize: 500,
    overlapMs: 2000,
    maxWindowMs: 24 * 60 * 60 * 1000,
  },
  initialisation: {
    defaultLimit: 20,
    maxLimit: 50,
    maxRooms: 250,
    maxTotalMessages: 2000,
    concurrency: 5,
  },
  history: {
    defaultLimit: 20,
    maxLimit: 50,
  },
  acknowledgements: {
    maxBatchSize: 500,
  },
  creation: {
    maxTextLength: 10000,
    maxFiles: 10,
  },
  moderation: {
    blacklistFilename: "blacklist.txt",
  },
  requestLimits: {
    roomUpsert: 256 * 1024,
    initialMessages: 64 * 1024,
    messageCreation: 128 * 1024,
    acknowledgement: 32 * 1024,
  },
} as const
