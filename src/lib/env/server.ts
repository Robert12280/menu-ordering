import { z } from "zod";

const serverEnvSchema = z
  .object({
    NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
    SUPABASE_SECRET_KEY: z.string().min(1),
    RATE_LIMIT_HMAC_SECRET: z.string().min(1),
    OPENAI_API_KEY: z.string().min(1).optional(),
    APP_INTERNAL_URL: z.string().url(),
    RECOGNITION_WORKER_SECRET: z.string().min(1),
    MENU_EXTRACTOR: z.enum(["openai", "fake"]).default("openai"),
    NODE_ENV: z.enum(["development", "test", "production"]).optional(),
  })
  .superRefine((env, context) => {
    if (env.MENU_EXTRACTOR === "openai" && !env.OPENAI_API_KEY) {
      context.addIssue({
        code: "custom",
        path: ["OPENAI_API_KEY"],
        message: "OPENAI_API_KEY is required for real extraction",
      });
    }
    if (env.MENU_EXTRACTOR === "fake" && env.NODE_ENV === "production") {
      context.addIssue({
        code: "custom",
        path: ["MENU_EXTRACTOR"],
        message: "fake extraction is disabled in production",
      });
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function readServerEnv(
  source: Record<string, string | undefined> = process.env,
): ServerEnv {
  const result = serverEnvSchema.safeParse(source);

  if (!result.success) {
    const names = result.error.issues
      .map((issue) => issue.path.join("."))
      .join(", ");
    throw new Error(`Invalid server environment: ${names}`);
  }

  return result.data;
}
