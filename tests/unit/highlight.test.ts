import {
  describe,
  expect,
  it,
} from "vitest"

import {
  escapeHtml,
  mergeMatchRanges,
  highlightMatches,
} from "@/lib/moderation/highlight"

import type {
  ModerationMatch,
} from "@/types/moderation.types"

function createMatch(
  start: number,
  end: number,
  type: ModerationMatch["type"] = "badWord"
): ModerationMatch {
  return {
    start,
    end,
    type,
  }
}

describe("HTML highlighting", () => {
  describe("escapeHtml", () => {
    it("preserves ordinary text", () => {
      expect(
        escapeHtml("Hello world")
      ).toBe("Hello world")
    })

    it("escapes ampersands", () => {
      expect(
        escapeHtml("A & B")
      ).toBe("A &amp; B")
    })

    it("escapes angle brackets", () => {
      expect(
        escapeHtml("<script>")
      ).toBe("&lt;script&gt;")
    })

    it("escapes double quotes", () => {
      expect(
        escapeHtml('"hello"')
      ).toBe("&quot;hello&quot;")
    })

    it("escapes single quotes", () => {
      expect(
        escapeHtml("it's")
      ).toBe("it&#39;s")
    })
  })

  describe("mergeMatchRanges", () => {
    it("returns an empty array for no matches", () => {
      expect(
        mergeMatchRanges([])
      ).toEqual([])
    })

    it("preserves a single match", () => {
      expect(
        mergeMatchRanges([
          createMatch(2, 5),
        ])
      ).toEqual([
        { start: 2, end: 5 },
      ])
    })

    it("merges overlapping matches", () => {
      expect(
        mergeMatchRanges([
          createMatch(2, 6),
          createMatch(4, 9),
        ])
      ).toEqual([
        { start: 2, end: 9 },
      ])
    })

    it("merges identical matches", () => {
      expect(
        mergeMatchRanges([
          createMatch(2, 6, "email"),
          createMatch(2, 6, "link"),
        ])
      ).toEqual([
        { start: 2, end: 6 },
      ])
    })

    it("merges adjacent matches", () => {
      expect(
        mergeMatchRanges([
          createMatch(2, 5),
          createMatch(5, 8),
        ])
      ).toEqual([
        { start: 2, end: 8 },
      ])
    })

    it("preserves separate matches", () => {
      expect(
        mergeMatchRanges([
          createMatch(1, 3),
          createMatch(5, 7),
        ])
      ).toEqual([
        { start: 1, end: 3 },
        { start: 5, end: 7 },
      ])
    })

    it("sorts matches before merging", () => {
      expect(
        mergeMatchRanges([
          createMatch(8, 10),
          createMatch(1, 3),
          createMatch(2, 5),
        ])
      ).toEqual([
        { start: 1, end: 5 },
        { start: 8, end: 10 },
      ])
    })

    it("handles a contained match", () => {
      expect(
        mergeMatchRanges([
          createMatch(1, 10),
          createMatch(3, 5),
        ])
      ).toEqual([
        { start: 1, end: 10 },
      ])
    })

    it("does not mutate the original matches", () => {
      const matches = [
        createMatch(4, 8),
        createMatch(2, 6),
      ]

      const original = structuredClone(matches)

      mergeMatchRanges(matches)

      expect(matches).toEqual(original)
    })
  })

  describe("highlightMatches", () => {
    it("preserves text when there are no matches", () => {
      expect(
        highlightMatches("Hello world", [])
      ).toBe("Hello world")
    })

    it("highlights a single word", () => {
      expect(
        highlightMatches(
          "Hello badword",
          [createMatch(6, 13)]
        )
      ).toBe(
        'Hello <span class="bg-warning">badword</span>'
      )
    })

    it("highlights multiple separate words", () => {
      expect(
        highlightMatches(
          "badword and badword",
          [
            createMatch(0, 7),
            createMatch(12, 19),
          ]
        )
      ).toBe(
        '<span class="bg-warning">badword</span>' +
        ' and <span class="bg-warning">badword</span>'
      )
    })

    it("does not generate nested spans", () => {
      expect(
        highlightMatches(
          "abcdef",
          [
            createMatch(0, 4),
            createMatch(2, 6),
          ]
        )
      ).toBe(
        '<span class="bg-warning">abcdef</span>'
      )
    })

    it("escapes HTML outside highlighted ranges", () => {
      expect(
        highlightMatches(
          "<script>badword</script>",
          [createMatch(8, 15)]
        )
      ).toBe(
        '&lt;script&gt;' +
        '<span class="bg-warning">badword</span>' +
        '&lt;/script&gt;'
      )
    })

    it("escapes HTML inside highlighted ranges", () => {
      expect(
        highlightMatches(
          "<script>",
          [createMatch(0, 8)]
        )
      ).toBe(
        '<span class="bg-warning">&lt;script&gt;</span>'
      )
    })

    it("escapes HTML even when no matches exist", () => {
      expect(
        highlightMatches("<script>", [])
      ).toBe("&lt;script&gt;")
    })

    it.each([
      [-1, 3],
      [0, 100],
      [4, 2],
      [2, 2],
      [1.5, 3],
      [1, 3.5],
    ])("ignores invalid range %s to %s", (start, end) => {
      expect(
        highlightMatches(
          "Hello",
          [createMatch(start, end)]
        )
      ).toBe("Hello")
    })
  })
})
