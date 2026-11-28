import { describe, expect, it, vi } from "vitest"
import jwt from "jsonwebtoken"
import { verifyToken } from "@/lib/auth/verifyToken"
import { AppError } from "@/lib/errors/appError"

vi.mock("@/lib/config/env", () => ({
  getEnv: () => ({
    JWT_SECRET: "unit-test-secret",
  }),
}))

const secret = "unit-test-secret"
const userId = "test-user-123"

describe("verifyToken", () => {
  it("accepts a valid JWT", () => {
    const token = jwt.sign(
      { id: userId },
      secret,
      { expiresIn: "1h" },
    )

    const result = verifyToken(token)

    expect(result.id).toBe(userId)
    expect(result.iat).toBeTypeOf("number")
    expect(result.exp).toBeTypeOf("number")
  })

  it("rejects a malformed JWT", () => {
    expect(() => verifyToken("invalid-token"))
      .toThrow(AppError)
  })

  it("rejects an expired JWT", () => {
    const token = jwt.sign(
      { id: userId },
      secret,
      { expiresIn: -60 },
    )

    expect(() => verifyToken(token))
      .toThrow(AppError)
  })

  it("rejects a JWT signed with an incorrect secret", () => {
    const token = jwt.sign(
      { id: userId },
      "incorrect-secret",
      { expiresIn: "1h" },
    )

    expect(() => verifyToken(token))
      .toThrow(AppError)
  })

  it("rejects an unsupported signing algorithm", () => {
    const token = jwt.sign(
      { id: userId },
      secret,
      {
        algorithm: "HS384",
        expiresIn: "1h",
      },
    )

    expect(() => verifyToken(token))
      .toThrow(AppError)
  })

  it("rejects a JWT without a user ID", () => {
    const token = jwt.sign(
      {},
      secret,
      { expiresIn: "1h" },
    )

    expect(() => verifyToken(token))
      .toThrow(AppError)
  })

  it("rejects a JWT with an empty user ID", () => {
    const token = jwt.sign(
      { id: "" },
      secret,
      { expiresIn: "1h" },
    )

    expect(() => verifyToken(token))
      .toThrow(AppError)
  })

  it("rejects a JWT with a numeric user ID", () => {
    const token = jwt.sign(
      { id: 123 },
      secret,
      { expiresIn: "1h" },
    )

    expect(() => verifyToken(token))
      .toThrow(AppError)
  })

  it("rejects a JWT without an expiration", () => {
    const token = jwt.sign(
      { id: userId },
      secret,
    )

    expect(() => verifyToken(token))
      .toThrow(AppError)
  })

  it("rejects a JWT without an issued-at timestamp", () => {
    const token = jwt.sign(
      { id: userId },
      secret,
      {
        expiresIn: "1h",
        noTimestamp: true,
      },
    )

    expect(() => verifyToken(token))
      .toThrow(AppError)
  })

  it("returns the correct authentication error code", () => {
    expect(() => verifyToken("invalid-token"))
      .toThrow(
        expect.objectContaining({
          code: "UNAUTHENTICATED",
          statusCode: 401,
        }),
      )
  })
})
