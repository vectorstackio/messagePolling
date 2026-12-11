import { beforeEach, describe, expect, it, vi } from "vitest"

import { GET } from "@/app/api/health/ready/route"
import { connectToDatabase } from "@/lib/db/mongodb"
import { getBlacklist } from "@/lib/moderation/blacklist"

vi.mock("@/lib/db/mongodb", () => ({
  connectToDatabase: vi.fn(),
}))

vi.mock("@/lib/moderation/blacklist", () => ({
  getBlacklist: vi.fn(),
}))

const connectMock = vi.mocked(connectToDatabase)
const blacklistMock = vi.mocked(getBlacklist)
const pingMock = vi.fn()

function mockDatabaseConnection(
  database: unknown
): Awaited<ReturnType<typeof connectToDatabase>> {
  return {
    connection: {
      db: database,
    },
  } as Awaited<ReturnType<typeof connectToDatabase>>
}

describe("GET /api/health/ready", () => {
  beforeEach(() => {
    vi.resetAllMocks()

    pingMock.mockResolvedValue({ ok: 1 })

    connectMock.mockResolvedValue(
      mockDatabaseConnection({
        command: pingMock,
      })
    )

    blacklistMock.mockResolvedValue([
      {
        word: "testword",
        regex: /\btestword\b/gi,
      },
    ])
  })

  describe("dependency availability", () => {
    it("returns 200 when both dependencies are available", async () => {
      const response = await GET()

      expect(response.status).toBe(200)

      expect(await response.json()).toMatchObject({
        status: "ready",
        database: "connected",
        blacklist: "loaded",
      })
    })

    it("returns 503 when MongoDB is unavailable", async () => {
      connectMock.mockRejectedValue(
        new Error("Database unavailable")
      )

      const response = await GET()

      expect(response.status).toBe(503)

      expect(await response.json()).toMatchObject({
        status: "not ready",
        database: "unavailable",
        blacklist: "loaded",
      })
    })

    it("returns 503 when the blacklist is unavailable", async () => {
      blacklistMock.mockRejectedValue(
        new Error("Blacklist unavailable")
      )

      const response = await GET()

      expect(response.status).toBe(503)

      expect(await response.json()).toMatchObject({
        status: "not ready",
        database: "connected",
        blacklist: "unavailable",
      })
    })

    it("returns 503 when both dependencies are unavailable", async () => {
      connectMock.mockRejectedValue(
        new Error("Database unavailable")
      )

      blacklistMock.mockRejectedValue(
        new Error("Blacklist unavailable")
      )

      const response = await GET()

      expect(response.status).toBe(503)

      expect(await response.json()).toMatchObject({
        status: "not ready",
        database: "unavailable",
        blacklist: "unavailable",
      })
    })
  })

  describe("database checks", () => {
    it("pings MongoDB with the configured timeout", async () => {
      await GET()

      expect(pingMock).toHaveBeenCalledExactlyOnceWith(
        { ping: 1 },
        { timeoutMS: 3000 }
      )
    })

    it("returns 503 when the database connection is missing", async () => {
      connectMock.mockResolvedValue(
        mockDatabaseConnection(undefined)
      )

      const response = await GET()

      expect(response.status).toBe(503)

      expect(await response.json()).toMatchObject({
        database: "unavailable",
        blacklist: "loaded",
      })

      expect(pingMock).not.toHaveBeenCalled()
    })

    it("returns 503 when the database ping fails", async () => {
      pingMock.mockRejectedValue(
        new Error("Ping failed")
      )

      const response = await GET()

      expect(response.status).toBe(503)

      expect(await response.json()).toMatchObject({
        database: "unavailable",
        blacklist: "loaded",
      })
    })
  })

  describe("blacklist checks", () => {
    it("calls the existing blacklist loader", async () => {
      await GET()

      expect(blacklistMock).toHaveBeenCalledTimes(1)
    })

    it("checks the blacklist even when MongoDB fails", async () => {
      connectMock.mockRejectedValue(
        new Error("Database unavailable")
      )

      await GET()

      expect(blacklistMock).toHaveBeenCalledTimes(1)
    })

    it("checks MongoDB even when the blacklist fails", async () => {
      blacklistMock.mockRejectedValue(
        new Error("Blacklist unavailable")
      )

      await GET()

      expect(pingMock).toHaveBeenCalledTimes(1)
    })
  })

  describe("response metadata", () => {
    it("prevents caching of successful responses", async () => {
      const response = await GET()

      expect(response.headers.get("Cache-Control")).toBe(
        "no-store"
      )
    })

    it("prevents caching of unsuccessful responses", async () => {
      blacklistMock.mockRejectedValue(
        new Error("Blacklist unavailable")
      )

      const response = await GET()

      expect(response.headers.get("Cache-Control")).toBe(
        "no-store"
      )
    })

    it("includes a valid ISO timestamp", async () => {
      const response = await GET()
      const body = await response.json()

      expect(typeof body.timestamp).toBe("string")

      expect(
        new Date(body.timestamp).toISOString()
      ).toBe(body.timestamp)
    })

    it("includes a non-negative integer duration", async () => {
      const response = await GET()
      const body = await response.json()

      expect(Number.isInteger(body.durationMs)).toBe(true)
      expect(body.durationMs).toBeGreaterThanOrEqual(0)
    })
  })

  describe("sensitive information protection", () => {
    it("does not expose database connection details", async () => {
      connectMock.mockRejectedValue(
        new Error(
          "mongodb://user:password@database:27017"
        )
      )

      const response = await GET()
      const body = await response.text()

      expect(body).not.toContain("password")
      expect(body).not.toContain("mongodb://")
    })

    it("does not expose blacklist file paths", async () => {
      blacklistMock.mockRejectedValue(
        new Error(
          "Cannot read /private/storage/blacklist.txt"
        )
      )

      const response = await GET()
      const body = await response.text()

      expect(body).not.toContain("/private/storage")
      expect(body).not.toContain("blacklist.txt")
    })

    it("does not expose blacklist contents", async () => {
      const response = await GET()
      const body = await response.text()

      expect(body).not.toContain("testword")
    })
  })

  describe("dependency recovery", () => {
    it("returns 200 after the blacklist becomes available", async () => {
      blacklistMock.mockRejectedValueOnce(
        new Error("Blacklist unavailable")
      )

      const failedResponse = await GET()

      expect(failedResponse.status).toBe(503)

      const recoveredResponse = await GET()

      expect(recoveredResponse.status).toBe(200)
    })

    it("returns 200 after MongoDB becomes available", async () => {
      connectMock.mockRejectedValueOnce(
        new Error("Database unavailable")
      )

      const failedResponse = await GET()

      expect(failedResponse.status).toBe(503)

      const recoveredResponse = await GET()

      expect(recoveredResponse.status).toBe(200)
    })
  })
})
