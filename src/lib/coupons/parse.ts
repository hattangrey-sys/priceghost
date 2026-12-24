import { createHash } from "node:crypto";
import type { OfferKind, RestrictionKind } from "@/db/schema";

/**
 * Reads offers out of a store's own words. It only reports what is written: a code counts only when the text calls
 * it a code, and a figure only when it is stated. The full sentence is always kept beside whatever was understood.
 */
export type Restriction = { kind: RestrictionKind; text: string; amount?: number; values?: string[] };
export type ParsedOffer = {
  externalId: string; kind: OfferKind; code: string | null; title: string; sourceText: string;
  valueType: "percent" | "fixed" | "free_shipping" | "unknown"; value: number | null;
  startsAt: Date | null; endsAt: Date | null; restrictions: Restriction[]; url?: string | null;
};

const cents = (s: string) => Math.round(Number(s.replace(/,/g, "")) * 100);
const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
/** The last day an offer runs, if the text gives one. The end of that day in the westernmost Canadian time zone. */
export function endDate(text: string, now = new Date()): Date | null {
  const lead = String.raw`(?:until|through|thru|ends?(?:\s+on)?|expir(?:es|y|ing)(?:\s+(?:on|date:?))?|valid\s+(?:until|through|to)|before|jusqu['’]au)\s+(?:midnight\s+on\s+)?`;
  const close = (y: number, m: number, d: number) => { const x = new Date(Date.UTC(y, m, d + 1, 8)); return Number.isNaN(x.getTime()) ? null : x; };
  const iso = text.match(new RegExp(`${lead}(\\d{4})-(\\d{2})-(\\d{2})`, "i"));
  if (iso) return close(+iso[1], +iso[2] - 1, +iso[3]);
  const named = text.match(new RegExp(`${lead}(${MONTHS})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`, "i"));
  if (!named) return null;
  const m = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(named[1].slice(0, 3).toLowerCase());
  const y = named[3] ? +named[3] : now.getUTCFullYear(), d = close(y, m, +named[2]);
  // Without a year, "until January 5" read in December means next month, not last January.
  return d && !named[3] && d.getTime() < now.getTime() - 180 * 864e5 ? close(y + 1, m, +named[2]) : d;
}

const NOT_CODE = new Set(["CODE", "CODES", "CANADA", "ONLY", "FREE", "SHIPPING", "SALE", "NONE", "GST", "HST", "PST", "QST", "CAD", "USD", "TBD", "FAQ", "VIP", "EMAIL", "SMS", "ONLINE", "STORE", "FOR", "AND", "WITH", "ALL", "YOUR", "THE", "NOT"]);
/** Codes written in the text, next to words that say they are codes. */
export function codesIn(text: string): string[] {
  const out: string[] = [];
  const add = (c: string) => { const k = c.replace(/[.,;:!?)"'”’*`]+$/, ""); if (/^[A-Z0-9][A-Z0-9_-]{2,23}$/.test(k) && /[A-Z]/.test(k) && !NOT_CODE.has(k) && !out.includes(k)) out.push(k); };
  const before = /\b(?:[Cc]odes?|[Cc]oupons?|[Vv]ouchers?|[Pp]romo)\b(?:\s+(?:is|are|called|named))?\s*[:=-]?\s*["'“‘*`]*([A-Za-z0-9_-]{3,24})/g;
  const after = /["'“‘*`]*\b([A-Z0-9][A-Z0-9_-]{2,23})\b["'”’*`]*\s+(?:promo(?:tional)?\s+|discount\s+|coupon\s+)?(?:code|coupon|at checkout|when you check ?out)\b/g;
  for (const re of [before, after]) for (const m of text.matchAll(re)) add(m[1]);
  return out;
}

/** Sentences that say what the store does not have. Assistants love to list every offer that doesn't exist. */
const NEGATIVE = /\b(?:does(?:n['’]t| not)|do(?:n['’]t| not)|did not|is(?:n['’]t| not)|are(?:n['’]t| not)|cannot|can['’]t)\b[^.;]{0,40}\b(?:provide|list|specif\w+|identif\w+|mention|include|state|show|offer|have|confirm\w*|available)\b|\b(?:lists?|has|have|offers?|provides?|there (?:is|are)|currently) no\b|^no\b|\bnot (?:currently )?(?:specified|listed|available|provided|confirmed)\b|\bno longer\b|\bhas (?:ended|expired)\b|\bmay not (?:qualify|apply|be)\b/i;
/** A following sentence that adds terms to the offer before it. */
const CONTINUES = /^(?:it|this|these|the (?:offer|code|discount|promotion|coupon)|exclud|available|valid|cannot|can['’]t|must|not (?:valid|combin)|one|limit|only|gift cards|some|orders?|minimum|expires?|ends?|applies|offer (?:ends|valid))\b/i;
const KIND: [RegExp, OfferKind][] = [
  [/\bcash ?back\b/i, "cashback"], [/\b(mail-?in|manufacturer['’]?s?) rebate|\brebate\b/i, "rebate"], [/\bstudents?\b|\bspc\b/i, "student"],
  [/\brefer(?:ral)?\b[^.]{0,30}\b(friend|code|program|get|earn)/i, "referral"], [/\b(newsletter|subscrib\w*|mailing list|sign(?:ing)? up (?:for|to) (?:our )?(?:e-?mails?|texts?|sms))\b/i, "newsletter"],
  [/\b(first|initial|1st)[\s-]+(?:\w+\s+)?(order|purchase|time)\b|\bnew customers?\b/i, "first_order"], [/\bin (?:our|the) app\b|\bapp[- ](?:only|exclusive)/i, "app"],
  [/\b(points?|rewards?|loyalty|members?(?:hip)?|birthday|perks)\b/i, "loyalty"], [/\bbundles?\b|\bbuy (?:\d|one|two|three)\b[^.]{0,30}\b(get|save)\b|\b(bogo)\b/i, "bundle"],
];
const FREE_SHIP = /\bfree\b[^.;]{0,50}\b(shipping|delivery)\b|\b(shipping|delivery)\b[^.;]{0,40}\bfree\b|\blivraison gratuite\b/i;
const MIN = /(?:(?:orders?|purchases?|spend(?:ing)?|subtotals?|totals?|carts?)\s*(?:is|of|over|above|totall?ing|exceed(?:s|ing)?|that are|with a minimum of|worth|at least|\s)*|\b(?:over|above|minimum(?: purchase)?(?: of)?|at least|more than|exceed(?:s|ing)?|when you spend)\s*)(?:CA|CAD|C)?\s?\$\s?(\d[\d,]*(?:\.\d{2})?)|\$\s?(\d[\d,]*(?:\.\d{2})?)\s*(?:CAD\s*)?(?:or more|or over|and (?:up|over|above)|\+|minimum)/i;
const PROVINCES: [RegExp, string][] = [[/\bnunavut\b/i, "NU"], [/\byukon\b/i, "YT"], [/\bnorthwest territories\b/i, "NT"], [/\bnewfoundland\b|\blabrador\b/i, "NL"], [/\bontario\b/i, "ON"], [/\bqu[eé]bec\b/i, "QC"], [/\bnova scotia\b/i, "NS"], [/\bnew brunswick\b/i, "NB"], [/\bmanitoba\b/i, "MB"], [/\bbritish columbia\b/i, "BC"], [/\bprince edward island\b/i, "PE"], [/\bsaskatchewan\b/i, "SK"], [/\balberta\b/i, "AB"]];

export function restrictionsIn(text: string): Restriction[] {
  const out: Restriction[] = [], tidy = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s,;:–-]+|[\s,;:.–-]+$/g, "").slice(0, 240), say = (kind: RestrictionKind, t: string, more: Partial<Restriction> = {}) => { if (!out.some((r) => r.kind === kind && r.text === t)) out.push({ kind, text: tidy(t), ...more }); };
  const min = text.match(MIN), yearly = /\b(?:in|per|each|every|a)\b[^.;,]{0,20}\byear\b/i.test(text);
  if (min && !yearly) say("min_spend", `Minimum order of $${min[1] ?? min[2]}${/before (?:any )?tax/i.test(text) ? " before tax" : ""}`, { amount: cents(min[1] ?? min[2]) });
  if (/\b(?:not|isn['’]t|cannot|can['’]t|excludes?|excluding|except|doesn['’]t)\b[^.;]{0,60}\b(?:sale|discounted|clearance|marked[- ]down|reduced|promotional)(?: price[ds]?)?(?: items?| products?| merchandise)?\b|\bregular[- ]priced? (?:items?|products?|merchandise)(?: only)?\b/i.test(text)) say("excludes_sale", "Doesn't work on sale items");
  const named = PROVINCES.filter(([re]) => re.test(text)).map(([, c]) => c), regions = [...new Set(named)];
  if (regions.length && /exclud|except|not (?:available|include|qualify)|outside/i.test(text)) say("region", `Not in ${regions.join(", ")}`, { values: regions.map((r) => `!${r}`) });
  else if (regions.length) say("region", `Only in ${regions.join(", ")}`, { values: regions });
  const postal = text.match(/[Pp]ostal codes? (?:beginning|starting) with ([A-Z](?:(?:,? (?:or|and) |, )[A-Z])*)\b/);
  if (postal) say("region", `Only postal codes starting with ${postal[1]}`);
  const not = text.match(/\b(?:exclud(?:es|ing)|except(?:ions?)?(?: for)?|not valid (?:on|for)|does(?:n['’]t| not) apply to|some exclusions?(?: apply)?)\b:?\s*([^.;]{0,160})/i);
  if (not && !(regions.length && PROVINCES.some(([re]) => re.test(not[1])))) { const list = tidy(not[1] ?? ""); say("excludes", list ? `Excludes ${list}` : "Some products are excluded", { values: list ? list.split(/,|\band\b|\bor\b/).map(tidy).filter((x) => x.length > 1 && x.length < 60).slice(0, 12) : [] }); }
  if (/\b(?:us|u\.s\.?|united states|american)\b(?:[^.;]{0,20})\b(?:only|orders?|customers?|residents?)\b/i.test(text) && !/canad/i.test(text)) say("region", "United States only", { values: ["US"] });
  if (/\bcanad\w*\b[^.;]{0,25}\bonly\b|\bonly\b[^.;]{0,25}\bcanad/i.test(text)) say("region", "Canada only", { values: ["CA"] });
  if (/\b(first|1st|initial)[\s-]+(?:\w+\s+)?(order|purchase|time)|\bnew (?:customers?|subscribers?|members?)\b/i.test(text)) say("new_customers", "New customers only");
  if (/\bmembers?\b|\bmembership\b|\brewards? (?:program|account)\b|\bloyalty\b/i.test(text)) say("members", "Members only");
  if (/\bstudents?\b/i.test(text)) say("student", "Students, with proof");
  if (/\bapp[- ](?:only|exclusive)|\bin (?:our|the) app\b/i.test(text)) say("app", "Only in the store's app");
  const pay = text.match(/\b(?:when (?:you )?pay(?:ing)?|using|with) (?:a |your |an )?(visa|mastercard|amex|american express|paypal|affirm|klarna|sezzle|shop pay)\b/i);
  if (pay) say("payment", `Pay with ${pay[1]}`);
  if (/\b(?:one|1|single)[- ](?:use|time use|per (?:customer|person|household|account))|\blimit (?:of )?(?:one|1)\b|\bonce per\b/i.test(text)) say("usage", "One use per customer");
  if (/\b(?:not|cannot|can['’]t|isn['’]t)\b[^.;]{0,30}\b(?:combin|stack)|\b(?:one|1|a single) (?:promo |discount |coupon )?code (?:per|at a time)|\bonly one\b[^.;]{0,20}\bcode/i.test(text)) say("no_combine", "Can't be combined with other offers");
  else if (/\b(?:can|may) be (?:combined|stacked)|\bstack(?:s|able)\b/i.test(text)) say("combines", "Can be combined with other offers");
  const only = text.match(/\b(?:on|for) ((?:select(?:ed)?|eligible|specific) (?:items?|products?|styles?|brands?|collections?|categories))\b/i);
  if (only) say("only", `Only on ${only[1]}`);
  const just = text.match(/\b(?:containing|with|of) only ([^.;]{3,80}?)(?: qualify| are| get|[.;]|$)/i);
  if (just) say("only", `Only on ${just[1]}`);
  return out;
}

export const fingerprint = (s: string) => createHash("sha256").update(s.toLowerCase().replace(/\s+/g, " ").trim()).digest("hex").slice(0, 32);
const plain = (md: string) => md.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").replace(/^#+\s*/gm, "");
const MONEY_OFF = /\d{1,2}\s?%|\$\s?\d[\d,.]*\s*(?:off|discount|coupon|credit)|\bsave \$/i;
const LABEL = /^([A-Z][A-Z0-9]{4,23}):\s/; // "- SAVE20NOW: 20% off", a code used as a heading
const offers = (s: string) => codesIn(s).length > 0 || LABEL.test(s) || MONEY_OFF.test(s) || FREE_SHIP.test(s);
/** Each offer with the sentences that describe it. Bullets and paragraphs never share an offer. */
function chunks(text: string): string[] {
  const out: string[] = [];
  for (const block of plain(text).split(/\n\s*\n|\n(?=\s*(?:[-*•]|\d+[.)])\s)/)) {
    const b = block.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/\s+/g, " ").trim();
    if (!b || b.endsWith(":")) continue; // a heading
    let cur = "";
    for (const s of b.split(/(?<=[.!?])\s+(?=[A-Z"“])/)) {
      // "No code or minimum is needed" describes the offer before it, but says nothing we'd store as a term.
      if (NEGATIVE.test(s) && !codesIn(s).length && !(cur && CONTINUES.test(s) && !/^no\b/i.test(s))) { if (cur) { out.push(cur); cur = ""; } continue; }
      if (offers(s) && !(cur && CONTINUES.test(s) && !codesIn(s).length && !MONEY_OFF.test(s))) { if (cur) out.push(cur); cur = s; }
      else if (cur && CONTINUES.test(s)) cur = `${cur} ${s}`;
      else { if (cur) { out.push(cur); cur = ""; } out.push(s); }
    }
    if (cur) out.push(cur);
  }
  return out;
}

export function readOffer(text: string, now = new Date()): Omit<ParsedOffer, "externalId"> | null {
  const label = text.match(LABEL)?.[1], codes = label && !NOT_CODE.has(label) ? [label, ...codesIn(text)] : codesIn(text), pct = text.match(/(\d{1,2})\s?%/), money = text.match(/\$\s?(\d[\d,]*(?:\.\d{2})?)\s*(?:off|discount|coupon|credit|de rabais)|\bsave \$\s?(\d[\d,]*(?:\.\d{2})?)/i), ship = FREE_SHIP.test(text);
  if (!codes.length && !pct && !money && !ship) return null;
  const code = codes[0] ?? null, special = KIND.find(([re]) => re.test(text))?.[1];
  const free = ship && !pct && !money, valueType = free ? "free_shipping" as const : pct ? "percent" as const : money ? "fixed" as const : "unknown" as const;
  // When a store gives several minimums, no single figure is claimed.
  const value = valueType === "percent" ? Number(pct![1]) : valueType === "fixed" ? cents(money![1] ?? money![2]) : null;
  const restrictions = restrictionsIn(text);
  const mins = [...new Set([...text.matchAll(new RegExp(MIN, "gi"))].map((m) => cents(m[1] ?? m[2])))];
  if (free && mins.length > 1) { const i = restrictions.findIndex((r) => r.kind === "min_spend"); if (i >= 0) restrictions[i] = { kind: "other", text: "The store gives more than one minimum order" }; }
  const kind: OfferKind = free ? "free_shipping" : special ?? (code ? (valueType === "fixed" ? "fixed" : "percentage") : "automatic");
  const amount = valueType === "percent" ? `${value}% off` : valueType === "fixed" ? `$${(value! / 100).toFixed(value! % 100 ? 2 : 0)} off` : free ? "Free shipping" : "Offer";
  const min = restrictions.find((r) => r.kind === "min_spend")?.amount;
  const WHO: Partial<Record<OfferKind, string>> = { first_order: "your first order", newsletter: "for joining the newsletter", student: "for students", loyalty: "for members", referral: "for referring a friend", app: "in the app", bundle: "when you buy a set", cashback: "as cashback", rebate: "by rebate" };
  return { kind, code, title: `${amount}${WHO[kind] ? ` ${WHO[kind]}` : ""}${min ? ` on $${(min / 100).toFixed(min % 100 ? 2 : 0)} or more` : ""}`, sourceText: text.slice(0, 1200), valueType, value, startsAt: null, endsAt: endDate(text, now), restrictions };
}

/** Everything a store's answer offers, one entry per offer. */
export function parseStoreAnswer(answer: string, now = new Date()): ParsedOffer[] {
  const out: ParsedOffer[] = [];
  let general: Restriction[] = [];
  for (const c of chunks(answer)) {
    const o = readOffer(c, now);
    if (!o) { general = [...general, ...restrictionsIn(c).filter((r) => r.kind === "no_combine")]; continue; }
    const id = o.code ? `code:${o.code}` : `text:${fingerprint(`${o.kind}|${o.valueType}|${o.value}|${o.restrictions.map((r) => `${r.kind}${r.amount ?? ""}`).sort().join()}`)}`;
    if (!out.some((x) => x.externalId === id)) out.push({ ...o, externalId: id });
  }
  for (const o of out) for (const r of general) if (!o.restrictions.some((x) => x.kind === r.kind)) o.restrictions.push(r);
  return out.slice(0, 12);
}
