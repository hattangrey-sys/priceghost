"use client";
import { createAuthClient } from "better-auth/react";
export const authClient = createAuthClient();
/** Server codes in our own words. Unknown ones fall back to a plain message. */
export function authMessage(e: { code?: string; status?: number; message?: string } | null | undefined): string {
  const m: Record<string, string> = {
    INVALID_EMAIL_OR_PASSWORD: "That email and password don't match.", INVALID_PASSWORD: "That password isn't right.", USER_ALREADY_EXISTS: "An account with that email already exists. Sign in instead.", USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "An account with that email already exists. Sign in instead.",
    PASSWORD_TOO_SHORT: "Use at least 10 characters.", PASSWORD_TOO_LONG: "Use 128 characters or fewer.", INVALID_TOKEN: "This link has expired or was already used. Ask for a new one.", INVALID_EMAIL: "Enter an email address like you@example.com.", SESSION_EXPIRED: "Sign in again first, then retry.", SESSION_NOT_FRESH: "Sign in again first, then retry.",
  };
  if (e?.status === 429) return "Too many tries. Wait a few minutes and try again.";
  if (e?.message?.startsWith("Cancel Plus")) return e.message;
  return (e?.code && m[e.code]) || "That didn't work. Check your connection and try again.";
}
