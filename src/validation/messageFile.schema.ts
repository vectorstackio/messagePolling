import { z } from "zod"

export const messageFileSchema = z.object({
  key: z.string()
    .min(1)
    .max(256),

  fileName: z.string()
    .min(1)
    .max(255),

  originalName: z.string()
    .min(1)
    .max(255)
    .optional(),

  fileType: z.string()
    .min(1)
    .max(128),

  _id: z.string()
    .regex(/^[a-fA-F0-9]{24}$/)
    .optional(),
}).strict()

export type MessageFile = z.infer<
  typeof messageFileSchema
>
