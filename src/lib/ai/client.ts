import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { env } from "../env";

let client: Anthropic | undefined;
export const aiConfigured = () => env.anthropic;
export const ai = () => (client ??= new Anthropic({ timeout: 90_000 }));
export const AI_MODEL = env.aiModel;
/** Re-runs a policy decline on Anthropic's recommended fallback model, inside the same call. */
export const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } as const;

export function aiProblem(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return "The assistant's AI key was refused. We need to fix this on our side.";
  if (e instanceof Anthropic.RateLimitError) return "The assistant is busy. Try again in a minute.";
  if (e instanceof Anthropic.APIConnectionError) return "The assistant couldn't be reached. Try again.";
  console.error("[ai]", e);
  return "The assistant couldn't finish that. Try again.";
}
