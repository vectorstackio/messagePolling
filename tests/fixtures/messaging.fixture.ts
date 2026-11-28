import mongoose from "mongoose"
import jwt from "jsonwebtoken"

export const fixtureIds = {
  tutor: "T001",
  pupil1: "P001",
  pupil2: "P002",
  pupil3: "P003",
  activePlacement: "PL001",
  inactivePlacement: "PL002",
  privateRoom: "T001__P001",
  groupRoom: "T001__PL001",
  inactiveRoom: "T001__PL002",
} as const

export function assertTestEnvironment(): void {
  if (
    process.env.MONGODB_DB_NAME !== "messaging_test" ||
    process.env.MONGODB_URI !== "mongodb://127.0.0.1:27017" ||
    process.env.NODE_ENV !== "test"
  ) {
    throw new Error(
      "Integration tests require an isolated local test database",
    )
  }
}

function getTestDatabase() {
  assertTestEnvironment()

  const database = mongoose.connection.db

  if (!database || database.databaseName !== "messaging_test") {
    throw new Error("Invalid integration test database")
  }

  return database
}

export async function clearFixtures(): Promise<void> {
  const database = getTestDatabase()

  const collections = [
    "apisessions",
    "placements",
    "pupilplacements",
    "rooms",
    "messages",
    "blockedmessages",
  ]

  await Promise.all(
    collections.map((name) =>
      database.collection(name).deleteMany({}),
    ),
  )
}

export async function seedFixtures() {
  const database = getTestDatabase()

  const secret = process.env.JWT_SECRET

  if (!secret) {
    throw new Error("Missing integration test JWT secret")
  }

  const now = new Date()

  await database.collection("placements").insertMany([
    {
      Id: fixtureIds.activePlacement,
      Tutor__c: fixtureIds.tutor,
      Teacher_Tutor_And_Pupil_Access_Active__c: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      Id: fixtureIds.inactivePlacement,
      Tutor__c: fixtureIds.tutor,
      Teacher_Tutor_And_Pupil_Access_Active__c: false,
      createdAt: now,
      updatedAt: now,
    },
  ])

  await database.collection("pupilplacements").insertMany([
    {
      Id: "PP001",
      Placement__c: fixtureIds.activePlacement,
      Pupil__c: fixtureIds.pupil1,
    },
    {
      Id: "PP002",
      Placement__c: fixtureIds.activePlacement,
      Pupil__c: fixtureIds.pupil2,
    },
    {
      Id: "PP003",
      Placement__c: fixtureIds.inactivePlacement,
      Pupil__c: fixtureIds.pupil3,
    },
  ])

  const users = [
    {
      id: fixtureIds.tutor,
      type: "Tutor",
      firstName: "Test",
      lastName: "Tutor",
    },
    {
      id: fixtureIds.pupil1,
      type: "Pupil",
      firstName: "Test",
      lastName: "Pupil One",
    },
    {
      id: fixtureIds.pupil2,
      type: "Pupil",
      firstName: "Test",
      lastName: "Pupil Two",
    },
    {
      id: fixtureIds.pupil3,
      type: "Pupil",
      firstName: "Test",
      lastName: "Pupil Three",
    },
  ]

  const sessions = users.map((user) => ({
    token: jwt.sign(
      { id: user.id },
      secret,
      {
        algorithm: "HS256",
        expiresIn: "1h",
      },
    ),
    type: user.type,
    user: {
      Id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      active: true,
    },
    authData: [],
    createdAt: now,
    updatedAt: now,
  }))

  await database.collection("apisessions").insertMany(sessions)

  await database.collection("rooms").insertOne({
    id: fixtureIds.privateRoom,
    type: "private",
    messages: [
      {
        id: "historical-message-001",
        roomId: fixtureIds.privateRoom,
        senderId: fixtureIds.tutor,
        text: "Historical embedded message",
        dateTime: now,
        status: "moderated",
      },
    ],
    createdAt: now,
    updatedAt: now,
  })

  const tokens = new Map(
    sessions.map((session) => [
      session.user.Id,
      session.token,
    ]),
  )

  return { tokens }
}
