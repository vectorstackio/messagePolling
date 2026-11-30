import mongoose from "mongoose"

import {
  connectToDatabase,
} from "@/lib/db/mongodb"

import {
  assertTestEnvironment,
} from "./messaging.fixture"

const INDEX_NAME = "id_unique_string"

async function getMessagesCollection() {
  assertTestEnvironment()

  await connectToDatabase()

  const database = mongoose.connection.db

  if (
    process.env.NODE_ENV !== "test" ||
    database?.databaseName !== "messaging_test"
  ) {
    throw new Error(
      "Message creation fixtures require the test database"
    )
  }

  return database.collection("messages")
}

export async function createMessageUniqueIndex(): Promise<void> {
  const collection = await getMessagesCollection()

  await collection.createIndex(
    { id: 1 },
    {
      name: INDEX_NAME,
      unique: true,
      partialFilterExpression: {
        id: { $type: "string" },
      },
    }
  )
}

export async function dropMessageUniqueIndex(): Promise<void> {
  const collection = await getMessagesCollection()

  const indexes = await collection.indexes()

  if (
    indexes.some(index => index.name === INDEX_NAME)
  ) {
    await collection.dropIndex(INDEX_NAME)
  }
}
