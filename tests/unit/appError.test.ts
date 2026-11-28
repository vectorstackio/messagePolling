import { describe, expect, it } from "vitest"
import { AppError } from "@/lib/errors/appError"

describe("AppError", () => {
  it("creates an authentication error", () => {
    const error = new AppError(
      "UNAUTHENTICATED",
      "Authentication required",
    )

    expect(error).toBeInstanceOf(Error)
    expect(error.name).toBe("AppError")
    expect(error.code).toBe("UNAUTHENTICATED")
    expect(error.statusCode).toBe(401)
    expect(error.message).toBe("Authentication required")
  })

  it("creates a forbidden error", () => {
    const error = new AppError(
      "FORBIDDEN",
      "Access denied",
    )

    expect(error.statusCode).toBe(403)
  })

  it("creates a service unavailable error", () => {
    const error = new AppError(
      "SERVICE_UNAVAILABLE",
      "Database unavailable",
    )

    expect(error.statusCode).toBe(503)
  })
})
