import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PriceGhost", short_name: "PriceGhost", description: "Find the real best price before you buy.", start_url: "/home", scope: "/", display: "standalone", background_color: "#080a09", theme_color: "#080a09", categories: ["shopping"], lang: "en-CA",
    icons: [{ src: "/icon", sizes: "512x512", type: "image/png", purpose: "any" }, { src: "/apple-icon", sizes: "180x180", type: "image/png" }, { src: "/icon", sizes: "512x512", type: "image/png", purpose: "maskable" }],
    shortcuts: [{ name: "Scan a product", url: "/scan" }, { name: "Watchlist", url: "/watchlist" }],
  };
}
