/** Tells catalogue providers who is asking. We only read catalogues, so no cart, checkout or order capability is claimed. */
const V = "2026-08-25", ucp = `https://ucp.dev/${V}`, shop = `https://shopify.dev/ucp/schemas/${V}`;
const base = ["dev.ucp.shopping.catalog.lookup", "dev.ucp.shopping.catalog.search"];
export function GET() {
  return Response.json({ ucp: {
    version: V,
    services: { "dev.ucp.shopping": [{ version: V, spec: `${ucp}/specification/overview`, transport: "mcp", schema: `${ucp}/services/shopping/mcp.openrpc.json` }] },
    capabilities: {
      "dev.ucp.shopping.catalog.search": [{ version: V, spec: `${ucp}/specification/catalog/search`, schema: `${ucp}/schemas/shopping/catalog_search.json` }],
      "dev.ucp.shopping.catalog.lookup": [{ version: V, spec: `${ucp}/specification/catalog/lookup`, schema: `${ucp}/schemas/shopping/catalog_lookup.json` }],
      "dev.shopify.catalog.global": [{ version: V, spec: "https://shopify.dev/docs/agents/catalog/global-catalog", schema: `${shop}/shopify_catalog_global.json`, extends: base }],
    },
    payment_handlers: {},
  } }, { headers: { "cache-control": "public, max-age=3600", "access-control-allow-origin": "*" } });
}
