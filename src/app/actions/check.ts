"use server";
import { z } from "zod";
import { db, schema as t } from "@/db";
import { fail, Id, Money, type Result } from "@/lib/action";
import { checkPrice, type PriceCheck } from "@/lib/catalog/check";
import { getProduct } from "@/lib/catalog/service";
import { track } from "@/lib/events";
import { callerKey, rateLimit } from "@/lib/ratelimit";
import { getMarket, getViewer } from "@/lib/session";

export async function runPriceCheck(input: unknown): Promise<Result<{ check: PriceCheck }>> {
  const p = z.object({ productId: Id, variantId: Id, price: Money, store: z.string().trim().max(60).optional() }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Enter a price like 249.99");
  const v = await getViewer();
  if (!(await rateLimit(`check:${await callerKey(v?.id)}`, 40, 3600)).ok) return fail("That's a lot of checks. Try again in a little while.");
  const market = await getMarket();
  const product = await getProduct(p.data.productId, market, { variantId: p.data.variantId });
  if (!product || product.variant.id !== p.data.variantId) return fail("We couldn't find that product.");
  const check = checkPrice(product, p.data.price);
  await db.insert(t.shopperReports).values({ variantId: p.data.variantId, userId: v?.id ?? null, market, price: p.data.price, currency: product.currency, storeName: p.data.store || null });
  track("price_check", { better: !!check.better });
  return { ok: true, check };
}
