import type { MetadataRoute } from "next";
import { env } from "@/lib/env";
export default function sitemap(): MetadataRoute.Sitemap { return ["", "/how-it-works", "/plus", "/help", "/privacy", "/terms"].map((p) => ({ url: `${env.appUrl}${p}` })); }
