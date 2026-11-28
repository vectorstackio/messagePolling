import { z } from "zod";

export const sessionSchema = z.object({
  type: z.enum(["Tutor", "Pupil", "Admin"]),

  user: z.object({
    Id: z.string().min(1),
    firstName: z.string(),
    lastName: z.string(),
    active: z.literal(true),
  }),
});

export type ValidatedSession = z.infer<
  typeof sessionSchema
>
