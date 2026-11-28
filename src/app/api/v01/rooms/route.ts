import { NextResponse } from "next/server"

import {
  authenticateRequest,
} from "@/lib/auth/authenticateRequest"

import { AppError } from "@/lib/errors/appError"
import { handleError } from "@/lib/errors/handleError"

import {
  upsertUserRooms,
} from "@/services/roomUpsert.service"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(
  request: Request,
): Promise<NextResponse> {
  try {
    const user = await authenticateRequest(request)

    let data: unknown

    try {
      data = await request.json()
    } catch {
      throw new AppError(
        "BAD_REQUEST",
        "Invalid JSON request body",
      )
    }

    const roomIds = await upsertUserRooms(data, user)

    return NextResponse.json(
      {
        success: true,
        data: {
          roomIds,
          count: roomIds.length,
        },
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    )
  } catch (error) {
    return handleError(error)
  }
}
