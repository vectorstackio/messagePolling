import { z } from "zod"

import {
  MESSAGING_CONFIG,
} from "@/lib/config/messaging"

import {
  roomIdSchema,
} from "@/validation/room.schema"

import {
  messageFileSchema,
} from "@/validation/messageFile.schema"

const creationConfig = MESSAGING_CONFIG.creation

export const messageCreationSchema = z.object({
  id: z.uuidv4()
    .transform(value => value.toLowerCase()),

  roomId: roomIdSchema,

  text: z.string()
    .max(creationConfig.maxTextLength)
    .refine(
      value => value.trim().length > 0,
      "Message text cannot be empty"
    ),

  files: z.array(messageFileSchema)
  .max(creationConfig.maxFiles)
  .default([]),

}).strict()

export type ValidatedMessageCreation =
  z.infer<typeof messageCreationSchema>
