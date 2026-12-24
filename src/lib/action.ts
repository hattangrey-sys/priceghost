import "server-only";
import { z } from "zod";
import { getViewer, type Viewer } from "./session";

export type Result<T = unknown> = ({ ok: true } & T) | { ok: false; error: string; login?: true; upgrade?: true };
export const fail = (error: string, extra: { login?: true; upgrade?: true } = {}): { ok: false; error: string; login?: true; upgrade?: true } => ({ ok: false, error, ...extra });

/** Every signed-in mutation goes through here: check the session, validate, run, never leak internals. */
export async function act<S extends z.ZodType, T>(schema: S, input: unknown, fn: (v: Viewer, data: z.infer<S>) => Promise<Result<T>>): Promise<Result<T>> {
  const v = await getViewer();
  if (!v) return fail("Sign in to do that.", { login: true });
  const p = schema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Check what you entered.");
  try { return await fn(v, p.data); }
  catch (e) { console.error("[action]", e); return fail("That didn't save. Try again."); }
}
export const Id = z.uuid();
/** Accepts "1,299.99" or "$40" and returns cents. */
export const Money = z.string().trim().max(14).regex(/^\$?\s*\d{1,3}(,?\d{3})*(\.\d{1,2})?$|^\$?\s*\d+(\.\d{1,2})?$/, "Enter a price like 249.99").transform((s) => Math.round(Number(s.replace(/[$,\s]/g, "")) * 100)).refine((n) => n > 0 && n < 100_000_000, "Enter a price above zero");
