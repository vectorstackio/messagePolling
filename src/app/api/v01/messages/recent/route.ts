import { NextResponse } from "next/server"

import { authenticateRequest } from "@/lib/auth/authenticateRequest"
import { handleError } from "@/lib/errors/handleError"
import { getRecentMessages } from "@/services/recentMessages.service"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(
  request: Request,
): Promise<NextResponse> {
  try {
    const user = await authenticateRequest(request)

    const { searchParams } = new URL(request.url)

    const until = searchParams.get("until")
    const afterUpdatedAt = searchParams.get("afterUpdatedAt")
    const afterId = searchParams.get("afterId")

    const hasContinuation = [
      until,
      afterUpdatedAt,
      afterId,
    ].some(value => value !== null)

    const data = {
      roomIds: searchParams.get("roomIds"),
      since: searchParams.get("since"),

      ...(hasContinuation
        ? {
            continuation: {
              until,
              afterUpdatedAt,
              afterId,
            },
          }
        : {}),
    }

    const result = await getRecentMessages(data, user)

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
      },
    )
  } catch (error) {
    return handleError(error)
  }
}
