import { NextResponse } from "next/server";
import { AppError } from "@/lib/errors/appError";
import { getLogger } from "@/lib/logging/logger";

export function handleError(error: unknown): NextResponse {
  if (error instanceof AppError) {
    if (error.statusCode >= 500) {
      getLogger().error(
        {
          code: error.code,
          statusCode: error.statusCode,
        },
        "Application operation failed",
      );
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
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }

  getLogger().error(
    {
      errorType:
        error instanceof Error
          ? error.name
          : "UnknownError",
    },
    "Unexpected application error",
  );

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
  );
}
