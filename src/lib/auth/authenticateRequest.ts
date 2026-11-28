import { verifyToken } from "@/lib/auth/verifyToken";
import { AppError } from "@/lib/errors/appError";
import { findSessionByToken } from "@/repositories/apiSession.repository";
import { sessionSchema } from "@/validation/session.schema";
import type { AuthenticatedUser } from "@/types/auth.types";

function extractBearerToken(request: Request): string {
  const authorization = request.headers.get(
    "authorization",
  );

  if (!authorization) {
    throw new AppError(
      "UNAUTHENTICATED",
      "Authentication required",
    );
  }

  const match = /^Bearer\s+(\S+)$/i.exec(
    authorization,
  );

  const token = match?.[1];

  if (!token) {
    throw new AppError(
      "UNAUTHENTICATED",
      "Invalid authorization header",
    );
  }

  return token;
}

export async function authenticateRequest(
  request: Request,
): Promise<AuthenticatedUser> {
  const token = extractBearerToken(request);

  const payload = verifyToken(token);

  const session = await findSessionByToken(token);

  if (!session) {
    throw new AppError(
      "UNAUTHENTICATED",
      "Invalid or expired session",
    );
  }

  const result = sessionSchema.safeParse(session);

  if (!result.success) {
    throw new AppError(
      "UNAUTHENTICATED",
      "Invalid session",
    );
  }

  const { user, type } = result.data;

  if (payload.id !== user.Id) {
    throw new AppError(
      "UNAUTHENTICATED",
      "Invalid session identity",
    );
  }

  return {
    id: user.Id,
    firstName: user.firstName,
    lastName: user.lastName,
    type,
  };
}
