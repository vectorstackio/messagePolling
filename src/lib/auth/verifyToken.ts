import jwt from "jsonwebtoken";
import { z } from "zod";
import { getEnv } from "@/lib/config/env";
import { AppError } from "@/lib/errors/appError";

const jwtPayloadSchema = z.object({
  id: z.string().min(1),
  iat: z.number().int(),
  exp: z.number().int(),
});

export type VerifiedToken = z.infer<
  typeof jwtPayloadSchema
>;

export function verifyToken(
  token: string,
): VerifiedToken {
  const { JWT_SECRET } = getEnv();

  let payload: unknown;

  try {
    payload = jwt.verify(token, JWT_SECRET, {
      algorithms: ["HS256"],
    });
  } catch {
    throw new AppError(
      "UNAUTHENTICATED",
      "Invalid or expired authentication token",
    );
  }

  const result = jwtPayloadSchema.safeParse(payload);

  if (!result.success) {
    throw new AppError(
      "UNAUTHENTICATED",
      "Invalid authentication token",
    );
  }

  return result.data;
}
