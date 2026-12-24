import type { Market } from "./sources/types";

/**
 * Sales tax by province, December 2026. An estimate: some goods, such as children's clothing and books, are taxed
 * less in some provinces, and a store may not have to collect PST.
 * The address is a public building's postal code. Stores need one to quote delivery, and it saves asking people for theirs.
 */
export type Region = { code: string; name: string; tax: number; taxName: string; city: string; postal: string };
const R = (code: string, name: string, tax: number, taxName: string, city: string, postal: string): Region => ({ code, name, tax, taxName, city, postal });
export const REGIONS: Record<Market, Region[]> = {
  CA: [
    R("AB", "Alberta", 5, "GST", "Edmonton", "T5K 2B6"), R("BC", "British Columbia", 12, "GST and PST", "Victoria", "V8V 1X4"), R("MB", "Manitoba", 12, "GST and RST", "Winnipeg", "R3C 0V8"),
    R("NB", "New Brunswick", 15, "HST", "Fredericton", "E3B 5H1"), R("NL", "Newfoundland and Labrador", 15, "HST", "St. John's", "A1B 4J6"), R("NT", "Northwest Territories", 5, "GST", "Yellowknife", "X1A 2L9"),
    R("NS", "Nova Scotia", 14, "HST", "Halifax", "B3J 2T3"), R("NU", "Nunavut", 5, "GST", "Iqaluit", "X0A 0H0"), R("ON", "Ontario", 13, "HST", "Toronto", "M7A 1A2"),
    R("PE", "Prince Edward Island", 15, "HST", "Charlottetown", "C1A 7N8"), R("QC", "Quebec", 14.975, "GST and QST", "Québec", "G1A 1A4"), R("SK", "Saskatchewan", 11, "GST and PST", "Regina", "S4S 0B3"), R("YT", "Yukon", 5, "GST", "Whitehorse", "Y1A 2C6"),
  ],
  // US sales tax changes by city, so no estimate is given.
  US: [R("NY", "New York", 0, "", "New York", "10007")],
};
export const DEFAULT_REGION: Record<Market, string> = { CA: "ON", US: "NY" };
export const regionOf = (market: Market, code?: string | null): Region => REGIONS[market].find((r) => r.code === code) ?? REGIONS[market].find((r) => r.code === DEFAULT_REGION[market])!;
/** Null where we can't estimate it. Shipping is taxed too. */
export const estimateTax = (market: Market, region: Region, taxable: number): number | null => (market === "CA" ? Math.round((taxable * region.tax) / 100) : null);
