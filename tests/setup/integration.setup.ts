import {
  beforeAll,
  beforeEach,
  afterAll,
} from "vitest"

import { loadEnvFile } from "node:process"

import {
  connectToDatabase,
  disconnectFromDatabase,
} from "@/lib/db/mongodb"

import {
  assertTestEnvironment,
  clearFixtures,
  seedFixtures,
} from "../fixtures/messaging.fixture"

loadEnvFile(".env.test.local")

beforeAll(async () => {
  assertTestEnvironment()

  await connectToDatabase()
})

beforeEach(async () => {
  await clearFixtures()
  await seedFixtures()
})

afterAll(async () => {
  try {
    await clearFixtures()
  } finally {
    await disconnectFromDatabase()
  }
})
