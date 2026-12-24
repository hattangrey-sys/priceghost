import { ImageResponse } from "next/og";
import { z } from "zod";
import { GHOST_BODY } from "@/components/ghost/ghost";
import { getProduct } from "@/lib/catalog/service";

export const size = { width: 1200, height: 630 }, contentType = "image/png", alt = "PriceGhost deal report";
/** Deal report for shared links. Social sites keep this picture for weeks, so it carries the verdict and date but no price. */
export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = z.uuid().safeParse(id).success ? await getProduct(id, "CA", { refresh: false }) : null;
  const s = p?.variant.score.status === "scored" ? p.variant.score : null, good = s?.classification.endsWith(" Deal");
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#080a09", color: "#f5f7f4", padding: 72 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 34 }}><svg width="54" height="54" viewBox="0 0 24 24"><path d={GHOST_BODY} fill="#b7ff4a" /><rect x="9" y="9.6" width="1.7" height="3.6" rx=".85" fill="#080a09" /><rect x="13.3" y="9.6" width="1.7" height="3.6" rx=".85" fill="#080a09" /></svg>PriceGhost</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 28 }}><div style={{ fontSize: 60, lineHeight: 1.15, letterSpacing: -1.5, display: "flex" }}>{p ? (p.title.length > 90 ? `${p.title.slice(0, 88)}…` : p.title) : "The best price doesn't hide."}</div>
        {s && <div style={{ display: "flex", fontSize: 40, color: good ? "#b7ff4a" : "#c9d0c8" }}>{`Ghost Score ${s.score}, ${s.classification}`}</div>}</div>
      <div style={{ display: "flex", fontSize: 28, color: "#969e96" }}>{s ? `Judged ${new Date().toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric" })}. Open for today's price.` : "Open for today's price."}</div>
    </div>, size);
}
