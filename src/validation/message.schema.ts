import { z } from "zod"
import { roomIdSchema } from "@/validation/room.schema"
import { MESSAGING_CONFIG } from "@/lib/config/messaging"

const timestampSchema = z
  .iso.datetime()
  .transform(value => new Date(value))

const continuationSchema = z.object({
  until: timestampSchema,
  afterUpdatedAt: timestampSchema,
  afterId: z.string().regex(/^[a-fA-F0-9]{24}$/),
})

export const recentMessagesQuerySchema = z.object({
  roomIds: z
    .string()
    .min(1)
    .transform(value => [
      ...new Set(value.split(",")),
    ])
    .pipe(
      z.array(roomIdSchema).min(1).max(250),
    ),

  since: timestampSchema,

  continuation: continuationSchema.optional(),
})

export type RecentMessagesQuery = z.infer<
  typeof recentMessagesQuerySchema
>

const initialisationConfig = MESSAGING_CONFIG.initialisation

export const initialMessagesSchema = z
  .object({
    roomIds: z
      .array(roomIdSchema)
      .min(1)
      .max(initialisationConfig.maxRooms)
      .transform(roomIds => [...new Set(roomIds)]),

    limit: z
      .number()
      .int()
      .min(1)
      .max(initialisationConfig.maxLimit)
      .default(initialisationConfig.defaultLimit),
  })
  .refine(
    data =>
      data.roomIds.length * data.limit <=
      initialisationConfig.maxTotalMessages,
    {
      message: "The maximum total message allowance has been exceeded",
    }
  )

export type InitialMessagesRequest = z.infer<
  typeof initialMessagesSchema
>

const historyConfig = MESSAGING_CONFIG.history

export const messageHistoryQuerySchema = z.object({
  roomId: roomIdSchema,

  limit: z.string()
    .regex(/^[1-9][0-9]*$/)
    .transform(value => Number(value))
    .pipe(
      z.number()
        .int()
        .min(1)
        .max(historyConfig.maxLimit)
    )
    .optional()
    .transform(
      value => value ?? historyConfig.defaultLimit
    ),

  beforeCreatedAt: timestampSchema.optional(),

  beforeId: z.string()
    .regex(/^[a-fA-F0-9]{24}$/)
    .optional(),
}).refine(
  data =>
    (data.beforeCreatedAt === undefined) ===
    (data.beforeId === undefined),
  {
    message: "Both history cursor parameters must be supplied together",
  }
)

export type MessageHistoryQuery = z.infer<
  typeof messageHistoryQuerySchema
>
