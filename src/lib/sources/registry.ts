import "server-only";
import { env } from "../env";
import { ebaySource } from "./ebay";
import { parseFeedConfigs, type FeedConfig } from "./feed";
import { policyFor as basePolicy } from "./policy";
import { shopifySource } from "./shopify";
import type { PriceSource } from "./types";

let sources: PriceSource[] | undefined;

export function liveSources(): PriceSource[] {
  if (!sources) {
    const profileUrl = env.shopify.profileUrl || `${env.appUrl}/.well-known/ucp-agent.json`;
    sources = env.fixtureUrl
      ? [shopifySource({ id: "fixture", label: "Test catalogue", url: env.fixtureUrl, token: "", profileUrl, enabled: true })]
      : [
          shopifySource({ ...env.shopify, profileUrl }),
          ebaySource(env.ebay),
        ];
  }
  return sources.filter((s) => s.configured());
}

export const sourceById = (id: string) => liveSources().find((s) => s.id === id);
export const isFixtureMode = () => !!env.fixtureUrl;

let feeds: FeedConfig[] | undefined;
export const feedConfigs = () => (feeds ??= parseFeedConfigs(env.feedsJson));

/** Policy with this deployment's written consents applied. */
export function policy(source: string) {
  const feed = source.startsWith("feed:") ? feedConfigs().find((f) => `feed:${f.id}` === source) : undefined;
  return basePolicy(source, feed?.historyAllowed ? [...env.historyConsent, source] : env.historyConsent);
}
