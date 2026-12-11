import { beforeEach, describe, expect, it, vi } from "vitest"
import mongoose from "mongoose"

import { AppError } from "@/lib/errors/appError"
import { handleError } from "@/lib/errors/handleError"
import { getLogger } from "@/lib/logging/logger"

vi.mock("@/lib/logging/logger", () => ({
  getLogger: vi.fn(() => ({
    warn: vi.fn(),
    error: vi.fn(),
  })),
}))

describe("handleError", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("database availability errors", () => {
    it.each([
      new mongoose.Error.MongooseServerSelectionError(
        "Database unavailable"
      ),
      new mongoose.mongo.MongoNetworkError(
        "Network failure"
      ),
      new mongoose.mongo.MongoNetworkTimeoutError(
        "Network timeout"
      ),
    ])("returns 503 for $name", async error => {
      const response = handleError(error)

      expect(response.status).toBe(503)

      expect(await response.json()).toEqual({
        success: false,
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "The service is temporarily unavailable",
        },
      })
    })

    it("includes the Retry-After header", () => {
      const response = handleError(
        new mongoose.mongo.MongoNetworkError("Unavailable")
      )

      expect(response.headers.get("Retry-After")).toBe("5")
    })

    it("prevents caching of database error responses", () => {
      const response = handleError(
        new mongoose.mongo.MongoNetworkError("Unavailable")
      )

      expect(response.headers.get("Cache-Control")).toBe(
        "no-store"
      )
    })

    it("does not expose sensitive database information", async () => {
      const sensitiveMessage =
        "Connection failed: mongodb://user:password@database:27017"

      const response = handleError(
        new mongoose.mongo.MongoNetworkError(sensitiveMessage)
      )

      const body = await response.text()

      expect(body).not.toContain(sensitiveMessage)
      expect(body).not.toContain("password")
      expect(body).not.toContain("mongodb://")
    })

    it("logs database failures safely at warning level", () => {
      const warn = vi.fn()
      const error = vi.fn()

      vi.mocked(getLogger).mockReturnValueOnce({
        warn,
        error,
      } as unknown as ReturnType<typeof getLogger>)

      handleError(
        new mongoose.mongo.MongoNetworkError(
          "Sensitive connection details"
        )
      )

      expect(warn).toHaveBeenCalledExactlyOnceWith(
        {
          code: "SERVICE_UNAVAILABLE",
          statusCode: 503,
        },
        "Database temporarily unavailable"
      )

      expect(error).not.toHaveBeenCalled()
    })
  })

  describe("known application errors", () => {
    it.each([
      ["BAD_REQUEST", 400],
      ["VALIDATION_ERROR", 400],
      ["UNAUTHENTICATED", 401],
      ["FORBIDDEN", 403],
      ["NOT_FOUND", 404],
      ["CONFLICT", 409],
      ["RATE_LIMITED", 429],
    ] as const)("preserves %s responses", async (code, status) => {
      const response = handleError(
        new AppError(code, "Application error")
      )

      expect(response.status).toBe(status)

      expect(await response.json()).toEqual({
        success: false,
        error: {
          code,
          message: "Application error",
        },
      })

      expect(response.headers.get("Cache-Control")).toBe(
        "no-store"
      )

      expect(response.headers.has("Retry-After")).toBe(false)
    })

    it("returns a safe message for SERVICE_UNAVAILABLE", async () => {
      const response = handleError(
        new AppError(
          "SERVICE_UNAVAILABLE",
          "Sensitive internal details"
        )
      )

      expect(response.status).toBe(503)

      expect(await response.json()).toEqual({
        success: false,
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "The service could not complete the request",
        },
      })

      expect(response.headers.get("Retry-After")).toBe("5")
    })

    it("returns a safe message for INTERNAL_ERROR", async () => {
      const response = handleError(
        new AppError(
          "INTERNAL_ERROR",
          "Sensitive internal details"
        )
      )

      expect(response.status).toBe(500)

      expect(await response.json()).toEqual({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "The service could not complete the request",
        },
      })

      expect(response.headers.has("Retry-After")).toBe(false)
    })
  })

  describe("unexpected errors", () => {
    it.each([
      new Error("Unexpected failure"),
      new TypeError("Programming error"),
      new mongoose.Error.ValidationError(),
      new mongoose.mongo.MongoServerError({
        message: "Duplicate key",
        code: 11000,
      }),
      undefined,
      null,
      "Unexpected value",
    ])("returns a generic 500 response for %s", async error => {
      const response = handleError(error)

      expect(response.status).toBe(500)

      expect(await response.json()).toEqual({
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "An unexpected error occurred",
        },
      })

      expect(response.headers.get("Cache-Control")).toBe(
        "no-store"
      )

      expect(response.headers.has("Retry-After")).toBe(false)
    })
  })
})
