import mongoose from "mongoose";
import { getEnv } from "@/lib/config/env";
import { getLogger } from "@/lib/logging/logger";

interface MongooseCache {
  connection: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

const globalForMongoose = globalThis as typeof globalThis & {
  mongooseCache?: MongooseCache;
};

const cache: MongooseCache =
  globalForMongoose.mongooseCache ?? {
    connection: null,
    promise: null,
  };

globalForMongoose.mongooseCache = cache;

export async function connectToDatabase(): Promise<typeof mongoose> {
  if (cache.connection) {
    return cache.connection;
  }

  if (!cache.promise) {
    const env = getEnv();
    const logger = getLogger();

    logger.info("Connecting to MongoDB");

    cache.promise = mongoose
      .connect(env.MONGODB_URI, {
        dbName: env.MONGODB_DB_NAME,

        maxPoolSize: env.MONGODB_MAX_POOL_SIZE,
        minPoolSize: env.MONGODB_MIN_POOL_SIZE,

        serverSelectionTimeoutMS:
          env.MONGODB_SERVER_SELECTION_TIMEOUT_MS,

        connectTimeoutMS:
          env.MONGODB_CONNECT_TIMEOUT_MS,

        bufferCommands: false,
        autoIndex: false,
        autoCreate: false,
      })
      .then((connection) => {
        logger.info("MongoDB connection established");

        return connection;
      })
      .catch((error: unknown) => {
        cache.promise = null;

        logger.error("MongoDB connection failed");

        throw error;
      });
  }

  cache.connection = await cache.promise;

  return cache.connection;
}

export async function disconnectFromDatabase(): Promise<void> {
  await mongoose.disconnect();

  cache.connection = null;
  cache.promise = null;

  getLogger().info("MongoDB connection closed");
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}
