import { z } from "zod"

import { MESSAGING_CONFIG } from "@/lib/config/messaging"

const acknowledgementConfig =
  MESSAGING_CONFIG.acknowledgements

export const messageObjectIdSchema = z
  .string()
  .regex(
    /^[a-fA-F0-9]{24}$/,
    "Invalid message ObjectId"
  )
  .transform(value => value.toLowerCase())

export const messageAcknowledgementSchema = z
  .object({
    messageIds: z
      .array(messageObjectIdSchema)
      .min(1)
      .max(acknowledgementConfig.maxBatchSize)
      .transform(messageIds => [
        ...new Set(messageIds),
      ]),
  })
  .strict()

export type MessageAcknowledgementRequest = z.infer<
  typeof messageAcknowledgementSchema
>
