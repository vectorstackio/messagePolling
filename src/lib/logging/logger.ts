import pino from "pino";
import { getEnv } from "@/lib/config/env";

function createLogger() {
  const env = getEnv();

  return pino({
    level: env.LOG_LEVEL,

    base: {
      service: "messaging-api",
      environment: env.NODE_ENV,
      pid: process.pid,
      hostname: process.env.HOSTNAME,
    },

    timestamp: pino.stdTimeFunctions.isoTime,

    redact: {
      paths: [
        "authorization",
        "cookie",
        "token",
        "password",
        "jwt",
        "headers.authorization",
        "headers.cookie",
        "req.headers.authorization",
        "req.headers.cookie",
        "req.body",
        "message.text",
        "message.senderName",
        "JWT_SECRET",
        "MONGODB_URI",
      ],
      censor: "[REDACTED]",
    },

    serializers: {
      err: pino.stdSerializers.err,
    },
  });
}

let logger: ReturnType<typeof createLogger> | undefined;

export function getLogger() {
  if (!logger) {
    logger = createLogger();
  }

  return logger;
}
