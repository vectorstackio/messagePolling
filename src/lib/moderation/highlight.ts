import type {
  ModerationMatch,
} from "@/types/moderation.types"

interface MatchRange {
  start: number
  end: number
}

export function escapeHtml(
  value: string
): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

export function mergeMatchRanges(
  matches: readonly ModerationMatch[]
): MatchRange[] {
  const sorted = matches
    .map(({ start, end }) => ({
      start,
      end,
    }))
    .sort((a, b) => {
      return a.start - b.start ||
        a.end - b.end
    })

  const merged: MatchRange[] = []

  for (const match of sorted) {
    const previous = merged.at(-1)

    if (
      previous &&
      match.start <= previous.end
    ) {
      previous.end = Math.max(
        previous.end,
        match.end
      )
    } else {
      merged.push({
        ...match,
      })
    }
  }

  return merged
}

export function highlightMatches(
  text: string,
  matches: readonly ModerationMatch[]
): string {
  const ranges = mergeMatchRanges(
    matches.filter(match =>
      Number.isInteger(match.start) &&
      Number.isInteger(match.end) &&
      match.start >= 0 &&
      match.end <= text.length &&
      match.start < match.end
    )
  )

  const parts: string[] = []

  let position = 0

  for (const range of ranges) {
    parts.push(
      escapeHtml(
        text.slice(position, range.start)
      )
    )

    const highlighted = escapeHtml(
      text.slice(range.start, range.end)
    )

    parts.push(
      `<span class="bg-warning">${highlighted}</span>`
    )

    position = range.end
  }

  parts.push(
    escapeHtml(text.slice(position))
  )

  return parts.join("")
}
