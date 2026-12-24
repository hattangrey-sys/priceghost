import { SourceError } from "./types";

/**
 * UPCitemdb is used only to turn a barcode into a product name. Its "offers" can be
 * months old, so they are never shown as prices.
 */
export type BarcodeIdentity = { title: string; brand: string | null; model: string | null };

export async function lookupBarcode(gtin: string, key: string): Promise<BarcodeIdentity | null> {
  const url = `https://api.upcitemdb.com/prod/${key ? "v1" : "trial"}/lookup?upc=${encodeURIComponent(gtin)}`;
  const res = await fetch(url, {
    headers: { accept: "application/json", ...(key ? { user_key: key, key_type: "3scale" } : {}) },
    signal: AbortSignal.timeout(7000), cache: "no-store",
  }).catch(() => { throw new SourceError("upcitemdb", "unavailable", "Barcode service did not respond"); });
  if (res.status === 429) throw new SourceError("upcitemdb", "rate_limited", "Barcode lookups are used up for now");
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new SourceError("upcitemdb", "unavailable", `Barcode service returned ${res.status}`);
  const j = (await res.json()) as { items?: { title?: string; brand?: string; model?: string }[] };
  const i = j.items?.[0];
  return i?.title ? { title: i.title, brand: i.brand || null, model: i.model || null } : null;
}
