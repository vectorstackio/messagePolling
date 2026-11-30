import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import {
  compileBlacklist,
  getBlacklist,
} from "@/lib/moderation/blacklist"

import {
  moderateText,
  moderateMessage,
} from "@/services/moderation.service"

import {
  findPatternMatches,
} from "@/lib/moderation/patterns"

vi.mock(
  "@/lib/moderation/blacklist",
  async importOriginal => {
    const actual = await importOriginal<
      typeof import("@/lib/moderation/blacklist")
    >()

    return {
      ...actual,
      getBlacklist: vi.fn(),
    }
  }
)

const blacklist = compileBlacklist([
  "badword",
  "anotherword",
  "bad phrase",
  "bad.word",
])

describe("Moderation service", () => {
  beforeEach(() => {
    vi.mocked(getBlacklist).mockReset()
  })

  describe("clean messages", () => {
    it.each([
      "Hello, how are you?",
      "I have completed my homework",
      "The tutorial starts at 10",
      "I scored 95 marks",
      "See you tomorrow",
    ])("allows clean message: %s", text => {
      const result = moderateText(
        text,
        blacklist
      )

      expect(result.status).toBe("moderated")
      expect(result.containsBadWords).toBe(false)
      expect(result.containsNumber).toBe(false)
      expect(result.containsEmail).toBe(false)
      expect(result.containsLink).toBe(false)
      expect(result.badWords).toEqual([])
      expect(result.matches).toEqual([])
      expect(result.highlightedText).toBe(text)
    })
  })

  describe("blacklisted words", () => {
    it("detects a blacklisted word", () => {
      const result = moderateText(
        "This contains a badword",
        blacklist
      )

      expect(result.status).toBe("in moderation")
      expect(result.containsBadWords).toBe(true)
      expect(result.badWords).toEqual(["badword"])
    })

    it("matches uppercase words", () => {
      const result = moderateText(
        "This contains BADWORD",
        blacklist
      )

      expect(result.containsBadWords).toBe(true)
    })

    it("matches mixed case words", () => {
      const result = moderateText(
        "This contains BadWord",
        blacklist
      )

      expect(result.containsBadWords).toBe(true)
    })

    it("matches words next to punctuation", () => {
      const result = moderateText(
        "Hello, badword!",
        blacklist
      )

      expect(result.containsBadWords).toBe(true)
    })

    it("does not match partial words", () => {
      const result = moderateText(
        "notbadword badwording",
        blacklist
      )

      expect(result.containsBadWords).toBe(false)
    })

    it("matches blacklisted phrases", () => {
      const result = moderateText(
        "This contains a bad phrase",
        blacklist
      )

      expect(result.badWords)
        .toContain("bad phrase")
    })

    it("detects multiple blacklisted words", () => {
      const result = moderateText(
        "badword and anotherword",
        blacklist
      )

      expect(result.badWords).toEqual([
        "badword",
        "anotherword",
      ])
    })

    it("lists repeated words only once", () => {
      const result = moderateText(
        "badword badword badword",
        blacklist
      )

      expect(result.badWords).toEqual([
        "badword",
      ])

      expect(
        result.matches.filter(
          match => match.type === "badWord"
        )
      ).toHaveLength(3)
    })

    it("matches literal regex characters", () => {
      const result = moderateText(
        "This contains bad.word",
        blacklist
      )

      expect(result.badWords)
        .toContain("bad.word")
    })

    it("does not interpret blacklist entries as regex patterns", () => {
      const result = moderateText(
        "This contains badXword",
        blacklist
      )

      expect(result.containsBadWords).toBe(false)
    })
  })

  describe("number detection", () => {
    it.each([
      "12345",
      "07700 900123",
      "07700-900123",
      "+44 7700 900123",
      "(0113) 496 0000",
      "123XX456",
      "123xx456",
      "Call me on 07700 900123",
    ])("detects potential contact number: %s", text => {
      const result = moderateText(
        text,
        blacklist
      )

      expect(result.containsNumber).toBe(true)
      expect(result.status).toBe("in moderation")
    })

    it.each([
      "1234",
      "I scored 100",
      "The tutorial starts at 10",
    ])("does not flag short numbers: %s", text => {
      const result = moderateText(
        text,
        blacklist
      )

      expect(result.containsNumber).toBe(false)
    })

    it("highlights detected numbers", () => {
      const result = moderateText(
        "Call 07700 900123",
        blacklist
      )

      expect(result.highlightedText).toBe(
        'Call <span class="bg-warning">07700 900123</span>'
      )
    })
  })

  describe("email detection", () => {
    it.each([
      "test@example.com",
      "Email me at test@example.com",
      "test@example.co.uk",
      "first.last@example.com",
      "first+tag@example.com",
      "TEST@EXAMPLE.COM",
      "test@example.education",
      "Contact test@example.com please",
    ])("detects email address: %s", text => {
      const result = moderateText(
        text,
        blacklist
      )

      expect(result.containsEmail).toBe(true)
      expect(result.status).toBe("in moderation")
    })

    it.each([
      "hello@example",
      "hello@",
      "@example.com",
    ])("does not classify incomplete addresses as emails: %s", text => {
      const result = moderateText(
        text,
        blacklist
      )

      expect(result.containsEmail).toBe(false)
    })

    it("highlights an email address only once", () => {
      const result = moderateText(
        "Email me at test@example.com",
        blacklist
      )

      expect(result.highlightedText).toBe(
        'Email me at ' +
        '<span class="bg-warning">test@example.com</span>'
      )
    })
  })

  describe("link detection", () => {
    it.each([
      "example.com",
      "www.example.com",
      "https://example.com",
      "http://example.com/page",
      "Visit example.co.uk",
      "https://example.com/path?query=value",
    ])("detects link: %s", text => {
      const result = moderateText(
        text,
        blacklist
      )

      expect(result.containsLink).toBe(true)
      expect(result.status).toBe("in moderation")
    })

    it("does not flag ordinary sentences", () => {
      const result = moderateText(
        "Hello. How are you?",
        blacklist
      )

      expect(result.containsLink).toBe(false)
    })

    it("highlights links", () => {
      const result = moderateText(
        "Visit https://example.com",
        blacklist
      )

      expect(result.highlightedText).toBe(
        'Visit <span class="bg-warning">https://example.com</span>'
      )
    })
  })

  describe("combined moderation checks", () => {
    it("detects multiple moderation categories", () => {
      const result = moderateText(
        "badword 07700 900123 test@example.com",
        blacklist
      )

      expect(result.status).toBe("in moderation")
      expect(result.containsBadWords).toBe(true)
      expect(result.containsNumber).toBe(true)
      expect(result.containsEmail).toBe(true)
      expect(result.containsLink).toBe(true)
    })

    it("returns the correct match positions", () => {
      const result = moderateText(
        "Hello badword",
        blacklist
      )

      expect(result.matches).toContainEqual({
        start: 6,
        end: 13,
        type: "badWord",
      })
    })

    it("preserves the original message text", () => {
      const text = "Hello BADWORD"

      const result = moderateText(
        text,
        blacklist
      )

      expect(text).toBe("Hello BADWORD")

      expect(result.highlightedText).toBe(
        'Hello <span class="bg-warning">BADWORD</span>'
      )
    })

    it("escapes user-supplied HTML", () => {
      const result = moderateText(
        "<script>badword</script>",
        blacklist
      )

      expect(result.highlightedText)
        .not.toContain("<script>")

      expect(result.highlightedText)
        .toContain("&lt;script&gt;")

      expect(result.highlightedText)
        .toContain(
          '<span class="bg-warning">badword</span>'
        )
    })

    it("does not allow user-supplied highlighting markup", () => {
      const result = moderateText(
        '<span class="bg-warning">Hello</span>',
        blacklist
      )

      expect(result.highlightedText)
        .not.toContain('<span class="bg-warning">')

      expect(result.highlightedText)
        .toContain("&lt;span")
    })
  })

  describe("regular expression state", () => {
    it("produces identical results across repeated calls", () => {
      const text = "badword test@example.com"

      const expected = moderateText(
        text,
        blacklist
      )

      for (let index = 0; index < 100; index++) {
        expect(
          moderateText(text, blacklist)
        ).toEqual(expected)
      }
    })

    it("does not leak matches between messages", () => {
      const first = moderateText(
        "badword",
        blacklist
      )

      const second = moderateText(
        "Hello world",
        blacklist
      )

      const third = moderateText(
        "badword",
        blacklist
      )

      expect(first.containsBadWords).toBe(true)
      expect(second.containsBadWords).toBe(false)
      expect(third.containsBadWords).toBe(true)
    })

    it("supports patterns without a global flag", () => {
      const result = findPatternMatches(
        "badword badword",
        /badword/i,
        "badWord"
      )

      expect(result).toHaveLength(2)
    })

    it("ignores zero-length matches", () => {
      const result = findPatternMatches(
        "hello",
        /(?=h)/g,
        "badWord"
      )

      expect(result).toEqual([])
    })

    it("does not modify the supplied regex state", () => {
      const regex = /badword/gi

      regex.lastIndex = 5

      const result = findPatternMatches(
        "badword",
        regex,
        "badWord"
      )

      expect(result).toHaveLength(1)
      expect(regex.lastIndex).toBe(5)
    })
  })

  describe("moderateMessage", () => {
    it("loads the blacklist before moderation", async () => {
      vi.mocked(getBlacklist)
        .mockResolvedValue(blacklist)

      const result = await moderateMessage(
        "Hello badword"
      )

      expect(getBlacklist)
        .toHaveBeenCalledTimes(1)

      expect(result.status)
        .toBe("in moderation")
    })

    it("allows clean messages after loading the blacklist", async () => {
      vi.mocked(getBlacklist)
        .mockResolvedValue(blacklist)

      const result = await moderateMessage(
        "Hello world"
      )

      expect(result.status)
        .toBe("moderated")
    })

    it("propagates blacklist loading failures", async () => {
      const error = new Error(
        "Blacklist unavailable"
      )

      vi.mocked(getBlacklist)
        .mockRejectedValue(error)

      await expect(
        moderateMessage("Hello world")
      ).rejects.toBe(error)
    })
  })
})
