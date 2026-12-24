import { within } from "./departments";

/**
 * Stores also hide a price by typing $1.90 for a gaming laptop, and file stickers and spare keys as laptops. Below these
 * amounts, in dollars, the number can't be the price of the thing itself, even used. They are set far under the cheapest
 * real one, so the only job here is to catch prices that mean nothing.
 */
const FLOOR: Record<string, number> = {
  "el-6-6": 60, "el-6-11-2": 120, "el-6-3": 50, "el-6-8": 25, "el-4-8-5": 20, "el-7-9-10-5": 25, "el-17-1": 25, "el-17-4": 45, "el-19": 20, "co-2-7-7": 15,
  "fr-22": 60, "fr-2-2": 40, "fr-2-6": 40, "hg-11-7-41": 60, "hg-11-7-20": 60, "hg-9-8-6": 50, "hg-9-8-1": 40, "hg-11-7-9": 60, "hg-11-7-4-3": 20, "hg-9-10-5": 25,
  "sg-2-4-2-5": 60, "sg-2-4-2-2": 40, "sg-4-4-3-5": 120, "sg-4-17-2-13": 25, "sg-4-17-2-17": 25, "sg-4-1-1-5": 50, "sg-4-1-5-2": 50, "bt-6-3": 20, "bt-6-1": 20,
};
const KEYS = Object.keys(FLOOR).sort((a, b) => b.length - a.length);
/** The least a product filed here could cost, in cents. */
export function floorPrice(categoryId: string | null | undefined): number {
  const k = categoryId && KEYS.find((x) => within(categoryId, x));
  return k ? FLOOR[k] * 100 : 100;
}
