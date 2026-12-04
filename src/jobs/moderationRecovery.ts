import {
  connectToDatabase,
  disconnectFromDatabase,
} from "@/lib/db/mongodb"

import {
  recoverPendingModeration,
} from "@/services/moderationRecovery.service"

import { getLogger } from "@/lib/logging/logger"

async function main(): Promise<void> {
  const logger = getLogger()

  try {
    logger.info("Starting moderation recovery job")

    await connectToDatabase()

    const result = await recoverPendingModeration()

    if (result.failed > 0) {
      process.exitCode = 1
    }

    logger.info(
      { ...result },
      "Moderation recovery job finished"
    )
  } catch {
    logger.error("Moderation recovery job failed")

    process.exitCode = 1
  } finally {
    await disconnectFromDatabase()
  }
}

main().catch(() => {
  console.error("Moderation recovery job terminated unexpectedly")

  process.exitCode = 1
})
