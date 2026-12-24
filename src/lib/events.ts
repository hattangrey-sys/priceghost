import "server-only";
import { after } from "next/server";
import { db, schema } from "@/db";

export type EventName = "search" | "product_view" | "compare" | "watch_add" | "watch_remove" | "alert_sent" | "alert_click" | "store_click" | "scan" | "price_check" | "list_optimize" | "assistant_message" | "signup" | "checkout_start" | "plus_start" | "plus_end" | "share" | "waitlist_join";

/** Anonymous counts only. Callers must not pass ids, emails or query text. */
export function track(name: EventName, props: Record<string, string | number | boolean> = {}) {
  const write = () => db.insert(schema.events).values({ name, props }).then(() => {}, (e) => console.error("[events]", e.message));
  try { after(write); } catch { void write(); }
}
