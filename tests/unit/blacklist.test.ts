import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

const { readFileMock } = vi.hoisted(() => ({
  readFileMock: vi.fn(),
}))

vi.mock("node:fs/promises", () => ({
  readFile: readFileMock,
}))

vi.mock("@/lib/logging/logger", () => ({
  getLogger: () => ({
    info: vi.fn(),
    error: vi.fn(),
  }),
}))

describe("Blacklist", () => {
  beforeEach(() => {
    vi.resetModules()
    readFileMock.mockReset()
  })

  describe("parseBlacklist", () => {
    it("parses one word per line", async () => {
      const { parseBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      expect(
        parseBlacklist("badword\nanotherword")
      ).toEqual([
        "badword",
        "anotherword",
      ])
    })

    it("supports different line endings", async () => {
      const { parseBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      expect(
        parseBlacklist("first\r\nsecond\rthird\nfourth")
      ).toEqual([
        "first",
        "second",
        "third",
        "fourth",
      ])
    })

    it("removes surrounding whitespace", async () => {
      const { parseBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      expect(
        parseBlacklist("  badword  \n anotherword ")
      ).toEqual([
        "badword",
        "anotherword",
      ])
    })

    it("removes empty lines", async () => {
      const { parseBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      expect(
        parseBlacklist("\n\nbadword\n  \n")
      ).toEqual(["badword"])
    })

    it("normalises entries to lowercase", async () => {
      const { parseBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      expect(
        parseBlacklist("BADWORD\nAnotherWord")
      ).toEqual([
        "badword",
        "anotherword",
      ])
    })

    it("removes duplicate entries", async () => {
      const { parseBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      expect(
        parseBlacklist("badword\nBADWORD\n badword ")
      ).toEqual(["badword"])
    })

    it("preserves multiword phrases", async () => {
      const { parseBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      expect(
        parseBlacklist("bad phrase\nanother phrase")
      ).toEqual([
        "bad phrase",
        "another phrase",
      ])
    })

    it("returns an empty array for empty content", async () => {
      const { parseBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      expect(parseBlacklist("")).toEqual([])
    })
  })

  describe("compileBlacklist", () => {
    it("compiles each blacklist entry", async () => {
      const { compileBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      const result = compileBlacklist([
        "badword",
        "anotherword",
      ])

      expect(result).toHaveLength(2)
      expect(result[0]?.word).toBe("badword")
      expect(result[0]?.regex).toBeInstanceOf(RegExp)
    })

    it("matches words case insensitively", async () => {
      const { compileBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      const [entry] = compileBlacklist(["badword"])

      expect(
        entry?.regex.test("BADWORD")
      ).toBe(true)
    })

    it("does not match partial words", async () => {
      const { compileBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      const [entry] = compileBlacklist(["badword"])

      expect(
        entry?.regex.test("notbadword")
      ).toBe(false)
    })

    it("escapes regular expression characters", async () => {
      const { compileBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      const [entry] = compileBlacklist(["bad.word"])

      expect(
        entry?.regex.test("badXword")
      ).toBe(false)

      expect(
        entry?.regex.test("bad.word")
      ).toBe(true)
    })
  })

  describe("getBlacklist", () => {
    it("loads and compiles the blacklist", async () => {
      readFileMock.mockResolvedValue(
        "badword\nanotherword"
      )

      const { getBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      const result = await getBlacklist()

      expect(result).toHaveLength(2)

      expect(readFileMock)
        .toHaveBeenCalledTimes(1)
    })

    it("caches the blacklist after loading", async () => {
      readFileMock.mockResolvedValue("badword")

      const { getBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      const first = await getBlacklist()
      const second = await getBlacklist()

      expect(first).toBe(second)

      expect(readFileMock)
        .toHaveBeenCalledTimes(1)
    })

    it("shares the initial load across concurrent requests", async () => {
      readFileMock.mockResolvedValue("badword")

      const { getBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      const results = await Promise.all(
        Array.from(
          { length: 20 },
          () => getBlacklist()
        )
      )

      expect(readFileMock)
        .toHaveBeenCalledTimes(1)

      for (const result of results) {
        expect(result).toBe(results[0])
      }
    })

    it("rejects when the blacklist cannot be read", async () => {
      readFileMock.mockRejectedValue(
        new Error("File not found")
      )

      const { getBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      await expect(
        getBlacklist()
      ).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
        statusCode: 503,
      })
    })

    it("rejects an empty blacklist", async () => {
      readFileMock.mockResolvedValue(" \n\n ")

      const { getBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      await expect(
        getBlacklist()
      ).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
        statusCode: 503,
      })
    })

    it("allows another attempt after a loading failure", async () => {
      readFileMock
        .mockRejectedValueOnce(
          new Error("File not found")
        )
        .mockResolvedValueOnce("badword")

      const { getBlacklist } = await import(
        "@/lib/moderation/blacklist"
      )

      await expect(
        getBlacklist()
      ).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
      })

      const result = await getBlacklist()

      expect(result).toHaveLength(1)

      expect(readFileMock)
        .toHaveBeenCalledTimes(2)
    })
  })
})
