import { NextResponse } from "next/server"

import {
  authenticateRequest,
} from "@/lib/auth/authenticateRequest"

import { AppError } from "@/lib/errors/appError"

import { handleError } from "@/lib/errors/handleError"

import {
  acknowledgeUserMessages,
} from "@/services/acknowledgement.service"

export const runtime = "nodejs"

export const dynamic = "force-dynamic"

export async function PATCH(
  request: Request
): Promise<NextResponse> {
  try {
    const user = await authenticateRequest(request)

    let data: unknown

    try {
      data = await request.json()
    } catch {
      throw new AppError(
        "BAD_REQUEST",
        "Invalid JSON request body"
      )
    }

    const result = await acknowledgeUserMessages(
      data,
      user,
      "received"
    )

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
