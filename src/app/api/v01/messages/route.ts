import { NextResponse } from "next/server"

import { authenticateRequest } from "@/lib/auth/authenticateRequest"

import { handleError } from "@/lib/errors/handleError"

import { getMessageHistory } from "@/services/messageHistory.service"

export const runtime = "nodejs"

export const dynamic = "force-dynamic"

export async function GET(
  request: Request
): Promise<NextResponse> {
  try {
    const user = await authenticateRequest(request)

    const { searchParams } = new URL(request.url)

    const data = {
      roomId: searchParams.get("roomId") ?? undefined,
      limit: searchParams.get("limit") ?? undefined,
      beforeCreatedAt:
        searchParams.get("beforeCreatedAt") ?? undefined,
      beforeId:
        searchParams.get("beforeId") ?? undefined,
    }

    const result = await getMessageHistory(data, user)

    return NextResponse.json(
      {
        success: true,
        data: result,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    )
  } catch (error) {
    return handleError(error)
  }
}
