import type {
  ModerationMatch,
} from "@/types/moderation.types"

export const NUMBER_REGEX =
  /(?:\d[- ()X]*){5,}/gi

export const EMAIL_REGEX =
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi

export const LINK_REGEX =
  /(?:https?:\/\/)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_+.~#?&//=]*)?/gi

export function findPatternMatches(
  text: string,
  regex: RegExp,
  type: ModerationMatch["type"]
): ModerationMatch[] {
  const matches: ModerationMatch[] = []

  const pattern = new RegExp(
    regex.source,
    regex.flags.includes("g")
      ? regex.flags
      : `${regex.flags}g`
  )

  for (const match of text.matchAll(pattern)) {
    if (
      match.index === undefined ||
      match[0].length === 0
    ) {
      continue
    }

    matches.push({
      start: match.index,
      end: match.index + match[0].length,
      type,
    })
  }

  return matches
}
