/** What the Deals page can filter and sort by. It only ever narrows what passed the checks. */
export const DEAL_SORTS = { best: "Our order, in groups", saving: "Biggest saving", price: "Lowest final price", score: "Best Ghost Score", low: "Closest to its lowest seen price", recent: "Checked most recently", value: "Best value for its ratings" } as const;
export type DealSort = keyof typeof DEAL_SORTS;
export type DealFilters = { sort: DealSort; max?: number; quality?: "excellent" | "exceptional"; store?: string; coupon: boolean; checked?: "yes" | "no"; condition?: "new" | "used"; from: "home" | "all"; active: boolean };
