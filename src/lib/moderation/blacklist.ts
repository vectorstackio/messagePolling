import { readFile } from "node:fs/promises"
import path from "node:path"

import {
  MESSAGING_CONFIG,
} from "@/lib/config/messaging"

import { AppError } from "@/lib/errors/appError"
import { getLogger } from "@/lib/logging/logger"

import type {
  CompiledBlacklistEntry,
} from "@/types/moderation.types"

let cachedBlacklist:
  readonly CompiledBlacklistEntry[] | null = null

let loadingPromise:
  Promise<readonly CompiledBlacklistEntry[]> | null = null

export function escapeRegExp(value: string): string {
  return value.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&"
  )
}

export function parseBlacklist(
  content: string
): string[] {
  return [
    ...new Set(
      content
        .split(/\r\n|\n|\r/)
        .map(word => word.trim().toLowerCase())
        .filter(word => word.length > 0)
    ),
  ]
}

export function compileBlacklist(
  words: string[]
): CompiledBlacklistEntry[] {
  return words.map(word => ({
    word,
    regex: new RegExp(
      `\\b${escapeRegExp(word)}\\b`,
      "gi"
    ),
  }))
}

async function loadBlacklist():
  Promise<readonly CompiledBlacklistEntry[]> {
  const logger = getLogger()

  const filename = path.join(
    process.cwd(),
    "storage",
    MESSAGING_CONFIG.moderation.blacklistFilename
  )

  try {
    const content = await readFile(
      filename,
      "utf8"
    )

    const words = parseBlacklist(content)

    if (words.length === 0) {
      throw new Error("Blacklist is empty")
    }

    const compiled = compileBlacklist(words)

    logger.info(
      {
        entryCount: compiled.length,
      },
      "Moderation blacklist loaded"
    )

    return compiled
  } catch {
    logger.error(
      "Unable to load moderation blacklist"
    )

    throw new AppError(
      "SERVICE_UNAVAILABLE",
      "Message moderation is unavailable"
    )
  }
}

export async function getBlacklist():
  Promise<readonly CompiledBlacklistEntry[]> {
  if (cachedBlacklist) {
    return cachedBlacklist
  }

  if (!loadingPromise) {
    loadingPromise = loadBlacklist()
      .then(blacklist => {
        cachedBlacklist = blacklist

        return blacklist
      })
      .finally(() => {
        loadingPromise = null
      })
  }

  return loadingPromise
}
