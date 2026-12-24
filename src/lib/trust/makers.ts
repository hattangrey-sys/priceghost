import { within } from "../catalog/departments";

/**
 * Some makers never sell a watch, a bag or a full bottle for less than a certain amount, and used ones hold their value.
 * A "Rolex Submariner" at $335 isn't something we can stand behind as a Rolex, so it isn't listed at all. Each amount is
 * in dollars and far below the cheapest real one, used included. This says nothing about the shop: the listing may simply
 * be mislabelled. Copies often drop the maker's name and keep the model's ("Ballon Bleu 33mm"), so those count as well.
 */
type Rule = { maker: RegExp; kind: RegExp; floor: number; cat?: string };
const WATCH = /\b(watch(es)?|montre|submariner|datejust|daytona|gmt|day[- ]date|oyster|yacht[- ]master|sky[- ]dweller|seamaster|speedmaster|constellation|nautilus|aquanaut|royal oak|santos|panth[eè]re|ballon bleu|tank|navitimer|superocean|big bang|luminor|\d{2}(\.\d)?\s?mm|automatic|chronograph)\b/i;
const BAG = /\b(bag|handbag|tote|purse|sac|birkin|kelly|neverfull|speedy|flap|marmont|backpack|satchel|crossbody|shoulder|clutch|duffle|keepall)\b/i;
const COAT = /\b(jacket|coat|parka|puffer|down|manteau|doudoune|maya|bomber|expedition|chilliwack|langford)\b/i;
const JEWEL = /\b(bracelet|necklace|pendant|ring|earrings?|collier|bague)\b/i;
const watch = (maker: RegExp, floor: number): Rule => ({ maker, kind: WATCH, floor, cat: "aa-6-11" });
const bag = (maker: RegExp, floor: number): Rule => ({ maker, kind: BAG, floor, cat: "aa-5-4" });
/** Dearer lines first, because the first rule that fits decides. */
const RULES: Rule[] = [
  { maker: /\bomega\b/i, kind: /\b(seamaster (diver|300m?)|diver 300|planet ocean|speedmaster|aqua terra)\b/i, floor: 1000, cat: "aa-6-11" },
  { maker: /\b(louis vuitton|lv)\b/i, kind: /\b(neverfull|keepall|speedy|on ?the ?go|alma|capucines|petite malle)\b/i, floor: 500, cat: "aa-5-4" },
  { maker: /\btravis scott\b/i, kind: /\b(jordan|dunk|air max|air force|cactus jack .*(low|high))\b/i, floor: 350 },
  watch(/\brolex\b|\brlx\b|\b(submariner|datejust|yacht[- ]master|sky[- ]dweller|oyster perpetual)\b/i, 1500),
  watch(/\bcartier\b|\bcrt\b|\bballon bleu\b|\bpanth[eè]re\b(?=.*\d{2}(\.\d)?\s?mm)|\bsantos (lady|de|\d{2}(\.\d)?\s?mm)\b/i, 600),
  watch(/\bpatek\b|\bnautilus\b.*\bmm\b|\baquanaut\b/i, 4000), watch(/\baudemars\b|\broyal oak\b/i, 3000), watch(/\brichard mille\b/i, 15000), watch(/\bhublot\b/i, 1200),
  watch(/\bvacheron\b/i, 1500), watch(/\bpanerai\b/i, 1200), watch(/\bbreitling\b/i, 400), watch(/\biwc\b/i, 600), watch(/\bomega\b/i, 200),
  bag(/\bherm[eè]s\b|\bbirkin\b/i, 400), bag(/\bchanel\b/i, 500), bag(/\blouis vuitton\b/i, 200), bag(/\bgoyard\b/i, 300), bag(/\bbottega\b/i, 150), bag(/\bgucci\b/i, 100), bag(/\bprada\b/i, 100), bag(/\bdior\b/i, 150),
  { maker: /\bmoncler\b|\bmnclr\b/i, kind: COAT, floor: 390 }, { maker: /\bcanada goose\b/i, kind: COAT, floor: 200 },
  { maker: /\bvan cleef\b|\bvca\b/i, kind: JEWEL, floor: 700 }, { maker: /\bcartier\b/i, kind: JEWEL, floor: 500 },
  { maker: /\bairpods max\b/i, kind: /./, floor: 180 }, { maker: /\bairpods pro\b/i, kind: /./, floor: 70 }, { maker: /\bairwrap\b/i, kind: /\bdyson\b/i, floor: 150 },
];
const NAMES = /\b(rolex|cartier|omega|patek|audemars|richard mille|hublot|vacheron|panerai|breitling|iwc|herm[eè]s|chanel|louis vuitton|goyard|bottega|gucci|prada|dior|moncler|canada goose|van cleef)\b/i;
/** Straps, posters and children's sizes are honestly cheaper. */
const PART = /\b(for(?! (men|women|him|her|man|woman)\b)|pour(?! (hommes?|femmes?)\b)|compatible|replacement|(watch|rubber|leather|nato) (strap|band|bracelet)s?|bracelet only|(watch|empty|gift|display|storage) box|box only|links?|dial only|bezel insert|winder|stand|poster|print|charm|key ?chain|book|sticker|insert|organi[sz]er|dust ?bag|shaper|liner|(silicone|leather|charging|carrying|travel|protective|hard) case|cover|ear ?tips?|(left|right) (ear|air|side|only)|attachment|barrel|filter|brush|sample|decant|travel size|mini(ature)?|lot of|t-?shirt|tee|hoodie|laces|toddlers?|kids?|girls?|boys?|baby|toddler|youth|enfants?|parts only)\b/i;

/** Full bottles from houses that don't discount. Only judged when the listing states about 50 ml or more. */
const SCENTS: [RegExp, number][] = [[/\bchanel\b/i, 85], [/\bcreed\b/i, 100], [/\bbaccarat rouge\b|\bfrancis kurkdjian\b/i, 100], [/\btom ford\b/i, 60], [/\bxerjoff\b/i, 80], [/\bparfums de marly\b/i, 90]];
const SCENT = /\b(eau de|parfum|perfume|cologne|toilette|edp|edt|fragrance)\b/i, NOT_SCENT = /\b(body|deodorant|shower|lotion|soap|gel|hair|sample|decant|refill|candle)\b/i;

/** The least a listing under this maker's name could cost, in cents, or 0 when we have no view. */
export function makerFloor(title: string, categoryId?: string | null): number {
  const ml = Number(title.match(/(\d{2,3})\s?ml\b/i)?.[1] ?? 0) || Number(title.match(/(\d(?:\.\d+)?)\s?(?:fl\.?\s?)?oz\b/i)?.[1] ?? 0) * 29.57;
  if (ml >= 48 && SCENT.test(title) && !NOT_SCENT.test(title)) return (SCENTS.find(([m]) => m.test(title))?.[1] ?? 0) * 100;
  if (PART.test(title)) return 0;
  return (RULES.find((r) => r.maker.test(title) && r.kind.test(title) && (!categoryId || !r.cat || within(categoryId, r.cat)))?.floor ?? 0) * 100;
}

/** When someone asks for one of these makers, a listing that never names it isn't an answer. */
export const guardedMaker = (query: string) => query.match(NAMES)?.[0].toLowerCase() ?? null;
