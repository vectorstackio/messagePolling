import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const startTime = performance.now();

  try {
    const mongoose = await connectToDatabase();

    const database = mongoose.connection.db;

    if (!database) {
      throw new Error("Database connection unavailable");
    }

    await database.command(
      { ping: 1 },
      { timeoutMS: 3000 },
    );

    return NextResponse.json(
      {
        status: "ready",
        database: "connected",
        durationMs: Math.round(
          performance.now() - startTime,
        ),
        timestamp: new Date().toISOString(),
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch {
    return NextResponse.json(
      {
        status: "not ready",
        database: "unavailable",
        timestamp: new Date().toISOString(),
      },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }
}
