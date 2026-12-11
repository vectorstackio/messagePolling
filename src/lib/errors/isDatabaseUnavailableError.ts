import mongoose from "mongoose"

export function isDatabaseUnavailableError(
  error: unknown
): boolean {
  return (
    error instanceof mongoose.Error.MongooseServerSelectionError ||
    error instanceof mongoose.mongo.MongoServerSelectionError ||
    error instanceof mongoose.mongo.MongoNetworkError ||
    error instanceof mongoose.mongo.MongoTopologyClosedError ||
    error instanceof mongoose.mongo.MongoNotConnectedError ||
    error instanceof mongoose.mongo.MongoServerClosedError ||
    (
      error instanceof Error &&
      error.name === "MongoWaitQueueTimeoutError"
    )
  )
}
