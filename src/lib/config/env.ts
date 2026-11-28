import { z } from "zod";

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "production", "test"])
      .default("development"),

    MONGODB_URI: z.string().min(1),

    MONGODB_DB_NAME: z.string().min(1),

    MONGODB_MAX_POOL_SIZE: z.coerce
      .number()
      .int()
      .positive()
      .default(20),

    MONGODB_MIN_POOL_SIZE: z.coerce
      .number()
      .int()
      .nonnegative()
      .default(0),

    MONGODB_SERVER_SELECTION_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(5000),

    MONGODB_CONNECT_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(10000),

    JWT_SECRET: z.string().min(1),

    LOG_LEVEL: z
      .enum([
        "trace",
        "debug",
        "info",
        "warn",
        "error",
        "fatal",
        "silent",
      ])
      .default("info"),
  })
  .refine(
    (config) =>
      config.MONGODB_MIN_POOL_SIZE <=
      config.MONGODB_MAX_POOL_SIZE,
    {
      message: "Minimum pool size cannot exceed maximum pool size",
      path: ["MONGODB_MIN_POOL_SIZE"],
    },
  );

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | undefined;

export function getEnv(): Env {
  if (cachedEnv) {
    return cachedEnv;
  }

  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    const errors = result.error.issues.map(
      (issue) => `${issue.path.join(".")}: ${issue.message}`,
    );

    throw new Error(
      `Invalid environment configuration:\n${errors.join("\n")}`,
    );
  }

  cachedEnv = result.data;

  return cachedEnv;
}
