import "server-only";
import { env } from "./env";
/** Whether a purchase through this link may pay us. Shown to shoppers, and never passed to scoring or sorting. */
export const mayPayUs = (source: string) => source.startsWith("feed:") || (source === "ebay" && !!env.ebay.campaignId);
