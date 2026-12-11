import { NextResponse } from "next/server"
import { AppError } from "@/lib/errors/appError"
import { getLogger } from "@/lib/logging/logger"
import {
  isDatabaseUnavailableError,
} from "@/lib/errors/isDatabaseUnavailableError"

export function handleError(error: unknown): NextResponse {
  if (isDatabaseUnavailableError(error)) {
    getLogger().warn(
      {
        code: "SERVICE_UNAVAILABLE",
        statusCode: 503,
      },
      "Database temporarily unavailable",
    )

    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "The service is temporarily unavailable",
        },
      },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": "5",
        },
      },
    )
  }

  if (error instanceof AppError) {
    if (error.statusCode >= 500) {
      getLogger().error(
        {
          code: error.code,
          statusCode: error.statusCode,
        },
        "Application operation failed",
      )
    }

    const headers = new Headers({
      "Cache-Control": "no-store",
    })

    if (error.statusCode === 503) {
      headers.set("Retry-After", "5")
    }

    return NextResponse.json(
      {
        success: false,
        error: {
          code: error.code,
          message:
            error.statusCode >= 500
              ? "The service could not complete the request"
              : error.message,
        },
      },
      {
        status: error.statusCode,
        headers,
      },
    )
  }

  getLogger().error(
    {
      errorType:
        error instanceof Error
          ? error.name
          : "UnknownError",
    },
    "Unexpected application error",
  )

  return NextResponse.json(
    {
      success: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred",
      },
    },
    {
      status: 500,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  )
}
