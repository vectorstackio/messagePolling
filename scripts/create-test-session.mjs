import mongoose from "mongoose"
import jwt from "jsonwebtoken"

const userId = "messaging-test-tutor"
const expired = process.argv.includes("--expired")

async function main() {
  const uri = process.env.MONGODB_URI
  const dbName = process.env.MONGODB_DB_NAME
  const secret = process.env.JWT_SECRET

  if (!uri || !dbName || !secret) {
    throw new Error("Missing environment configuration")
  }

  if (uri !== "mongodb://127.0.0.1:27017") {
    throw new Error("This script must use local MongoDB")
  }

  await mongoose.connect(uri, {
    dbName,
    autoIndex: false,
    autoCreate: false,
  })

  //const token = jwt.sign(
    //{ id: userId },
    //secret,
    //{
      //algorithm: "HS256",
      //expiresIn: "24h",
    //},
  //)

  const token = jwt.sign(
    { id: userId },
    secret,
    {
      algorithm: "HS256",
      expiresIn: expired ? -60 : 86400,
    },
  )

  const sessions = mongoose.connection.collection(
    "apisessions",
  )

  await sessions.deleteMany({
    "user.Id": userId,
  })

  await sessions.insertOne({
    token,
    type: "Tutor",
    user: {
      Id: userId,
      firstName: "Test",
      lastName: "Tutor",
      active: true,
    },
    authData: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  })

  console.log(token)
}

try {
  await main()
} catch {
  console.error("Failed to create test session")
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
