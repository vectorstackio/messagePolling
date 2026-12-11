import { NextResponse } from "next/server"

import {
  authenticateRequest,
} from "@/lib/auth/authenticateRequest"

import { handleError } from "@/lib/errors/handleError"

import {
  upsertUserRooms,
} from "@/services/roomUpsert.service"

import { parseJsonBody } from "@/lib/http/parseJsonBody"
import { MESSAGING_CONFIG } from "@/lib/config/messaging"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(
  request: Request,
): Promise<NextResponse> {
  try {
    const user = await authenticateRequest(request)

    const data = await parseJsonBody(
      request,
      MESSAGING_CONFIG.requestLimits.roomUpsert
    ) 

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
