import {
  getBlacklist,
} from "@/lib/moderation/blacklist"

import {
  NUMBER_REGEX,
  EMAIL_REGEX,
  LINK_REGEX,
  findPatternMatches,
} from "@/lib/moderation/patterns"

import {
  highlightMatches,
} from "@/lib/moderation/highlight"

import type {
  CompiledBlacklistEntry,
  ModerationMatch,
  ModerationResult,
} from "@/types/moderation.types"

export function moderateText(
  text: string,
  blacklist: readonly CompiledBlacklistEntry[]
): ModerationResult {
  const badWords: string[] = []

  const badWordMatches: ModerationMatch[] = []

  for (const entry of blacklist) {
    const matches = findPatternMatches(
      text,
      entry.regex,
      "badWord"
    )

    if (matches.length > 0) {
      badWords.push(entry.word)

      badWordMatches.push(...matches)
    }
  }

  const numberMatches = findPatternMatches(
    text,
    NUMBER_REGEX,
    "number"
  )

  const emailMatches = findPatternMatches(
    text,
    EMAIL_REGEX,
    "email"
  )

  const linkMatches = findPatternMatches(
    text,
    LINK_REGEX,
    "link"
  )

  const containsBadWords =
    badWords.length > 0

  const containsNumber =
    numberMatches.length > 0

  const containsEmail =
    emailMatches.length > 0

  const containsLink =
    linkMatches.length > 0

  const requiresModeration =
    containsBadWords ||
    containsNumber ||
    containsEmail ||
    containsLink

  const matches = [
    ...badWordMatches,
    ...numberMatches,
    ...emailMatches,
    ...linkMatches,
  ]

  return {
    status: requiresModeration
      ? "in moderation"
      : "moderated",

    containsBadWords,
    badWords,
    containsNumber,
    containsEmail,
    containsLink,
    matches,

    highlightedText: highlightMatches(
      text,
      matches
    ),
  }
}

export async function moderateMessage(
  text: string
): Promise<ModerationResult> {
  const blacklist = await getBlacklist()

  return moderateText(
    text,
    blacklist
  )
}
