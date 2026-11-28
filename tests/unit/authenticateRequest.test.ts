import { beforeEach, describe, expect, it, vi } from "vitest"
import { authenticateRequest } from "@/lib/auth/authenticateRequest"
import { verifyToken } from "@/lib/auth/verifyToken"
import { findSessionByToken } from "@/repositories/apiSession.repository"
import { AppError } from "@/lib/errors/appError"

vi.mock("@/lib/auth/verifyToken")
vi.mock("@/repositories/apiSession.repository")

const mockVerifyToken = vi.mocked(verifyToken)
const mockFindSession = vi.mocked(findSessionByToken)

const userId = "test-user-123"
const token = "test-token"

const validSession = {
  type: "Tutor",
  user: {
    Id: userId,
    firstName: "Test",
    lastName: "Tutor",
    active: true,
  },
}

function createRequest(authorization?: string): Request {
  const headers = new Headers()

  if (authorization !== undefined) {
    headers.set("Authorization", authorization)
  }

  return new Request("http://localhost/api/v01/messages", {
    headers,
  })
}

describe("authenticateRequest", () => {
  beforeEach(() => {
    mockVerifyToken.mockReset()
    mockFindSession.mockReset()

    mockVerifyToken.mockReturnValue({
      id: userId,
      iat: 1000,
      exp: 2000,
    })

    mockFindSession.mockResolvedValue(validSession)
  })

  it("rejects a missing authorization header", async () => {
    await expect(
      authenticateRequest(createRequest()),
    ).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      statusCode: 401,
    })

    expect(mockVerifyToken).not.toHaveBeenCalled()
    expect(mockFindSession).not.toHaveBeenCalled()
  })

  it.each([
    "Basic test-token",
    "Bearer",
    "Bearer ",
    "Bearer token extra",
  ])("rejects a malformed header: %s", async (header) => {
    await expect(
      authenticateRequest(createRequest(header)),
    ).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      statusCode: 401,
    })

    expect(mockVerifyToken).not.toHaveBeenCalled()
    expect(mockFindSession).not.toHaveBeenCalled()
  })

  it("authenticates a valid request", async () => {
    const result = await authenticateRequest(
      createRequest(`Bearer ${token}`),
    )

    expect(result).toEqual({
      id: userId,
      firstName: "Test",
      lastName: "Tutor",
      type: "Tutor",
    })

    expect(mockVerifyToken).toHaveBeenCalledWith(token)
    expect(mockFindSession).toHaveBeenCalledWith(token)
  })

  it("accepts a case-insensitive Bearer scheme", async () => {
    const result = await authenticateRequest(
      createRequest(`bearer ${token}`),
    )

    expect(result.id).toBe(userId)
  })

  it("rejects an invalid JWT without querying MongoDB", async () => {
    mockVerifyToken.mockImplementation(() => {
      throw new AppError(
        "UNAUTHENTICATED",
        "Invalid authentication token",
      )
    })

    await expect(
      authenticateRequest(createRequest(`Bearer ${token}`)),
    ).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      statusCode: 401,
    })

    expect(mockFindSession).not.toHaveBeenCalled()
  })

  it("rejects a missing or revoked session", async () => {
    mockFindSession.mockResolvedValue(null)

    await expect(
      authenticateRequest(createRequest(`Bearer ${token}`)),
    ).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      statusCode: 401,
      message: "Invalid or expired session",
    })
  })

  it("rejects a mismatched user identity", async () => {
    mockVerifyToken.mockReturnValue({
      id: "different-user",
      iat: 1000,
      exp: 2000,
    })

    await expect(
      authenticateRequest(createRequest(`Bearer ${token}`)),
    ).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      statusCode: 401,
      message: "Invalid session identity",
    })
  })

  it("rejects an inactive user", async () => {
    mockFindSession.mockResolvedValue({
      ...validSession,
      user: {
        ...validSession.user,
        active: false,
      },
    })

    await expect(
      authenticateRequest(createRequest(`Bearer ${token}`)),
    ).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      statusCode: 401,
    })
  })

  it("rejects an unrecognised user type", async () => {
    mockFindSession.mockResolvedValue({
      ...validSession,
      type: "Unknown",
    })

    await expect(
      authenticateRequest(createRequest(`Bearer ${token}`)),
    ).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      statusCode: 401,
    })
  })

  it("rejects a malformed session", async () => {
    mockFindSession.mockResolvedValue({
      type: "Tutor",
    })

    await expect(
      authenticateRequest(createRequest(`Bearer ${token}`)),
    ).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      statusCode: 401,
    })
  })

  it.each(["Tutor", "Pupil", "Admin"] as const)(
    "authenticates a user of type %s",
    async (type) => {
      mockFindSession.mockResolvedValue({
        ...validSession,
        type,
      })

      const result = await authenticateRequest(
        createRequest(`Bearer ${token}`),
      )

      expect(result.type).toBe(type)
    },
  )

  it("propagates database errors", async () => {
    mockFindSession.mockRejectedValue(
      new Error("Database unavailable"),
    )

    await expect(
      authenticateRequest(createRequest(`Bearer ${token}`)),
    ).rejects.toThrow("Database unavailable")
  })
})
