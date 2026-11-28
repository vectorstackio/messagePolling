import { z } from "zod"

export const roomIdSchema = z
  .string()
  .max(128)
  .regex(
    /^[a-zA-Z0-9]+__[a-zA-Z0-9]+$/,
    "Invalid room ID format",
  )

export const roomMetadataSchema = z.object({
  id: roomIdSchema,
  membersCount: z.number().int().nonnegative().optional(),
  type: z.string().min(1).max(50).optional(),
  isParentNode: z.boolean().optional(),
  isVisible: z.boolean().optional(),
  placementId: z.string().max(128).optional(),
  parentId: z.string().max(128).optional(),
  isSelected: z.boolean().optional(),
  isStandalone: z.boolean().optional(),
})

export const roomUpsertSchema = z
  .array(roomMetadataSchema)
  .min(1)
  .max(250)
  .refine(
    (rooms) =>
      new Set(rooms.map((room) => room.id)).size === rooms.length,
    {
      message: "Duplicate room IDs are not permitted",
    },
  )

export type ValidatedRoomMetadata = z.infer<
  typeof roomMetadataSchema
>
