import { NextResponse } from "next/server"
import { connectToDatabase } from "@/lib/db/mongodb"
import { getBlacklist } from "@/lib/moderation/blacklist"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(): Promise<NextResponse> {
  const startTime = performance.now()

  const [databaseResult, blacklistResult] =
    await Promise.allSettled([
      checkDatabase(),
      getBlacklist(),
    ])

  const databaseReady =
    databaseResult.status === "fulfilled"

  const blacklistReady =
    blacklistResult.status === "fulfilled"

  const ready = databaseReady && blacklistReady

  return NextResponse.json(
    {
      status: ready ? "ready" : "not ready",
      database: databaseReady
        ? "connected"
        : "unavailable",
      blacklist: blacklistReady
        ? "loaded"
        : "unavailable",
      durationMs: Math.round(
        performance.now() - startTime
      ),
      timestamp: new Date().toISOString(),
    },
    {
      status: ready ? 200 : 503,
      headers: {
        "Cache-Control": "no-store",
      },
    }
  )
}

async function checkDatabase(): Promise<void> {
  const mongoose = await connectToDatabase()

  const database = mongoose.connection.db

  if (!database) {
    throw new Error("Database connection unavailable")
  }

  await database.command(
    { ping: 1 },
    { timeoutMS: 3000 }
  )
}
