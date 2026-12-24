"use client";
import { Camera, ImageUp, Link2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Ghost } from "@/components/ghost/ghost";
import { CardGrid } from "@/components/product/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/controls";
import { Notice } from "@/components/ui/states";
import type { ProductCard } from "@/lib/catalog/service";
import type { Identification } from "@/lib/ai/identify";
import { cn } from "@/lib/cn";

type Found = { kind: "barcode"; gtin: string; status: "matched" | "named" | "unknown"; cards?: ProductCard[]; name?: string; query?: string } | { kind: "image"; preview: string; identification: Identification | null; method?: "looks" | "name"; query?: string | null; cards: ProductCard[]; message?: string | null };
type Tab = "camera" | "photo" | "type";
const Corner = ({ c }: { c: string }) => <span aria-hidden="true" className={cn("absolute size-9 border-accent", c)} />;
const Corners = () => <><Corner c="top-0 left-0 rounded-tl-xl border-t-3 border-l-3" /><Corner c="top-0 right-0 rounded-tr-xl border-t-3 border-r-3" /><Corner c="bottom-0 left-0 rounded-bl-xl border-b-3 border-l-3" /><Corner c="right-0 bottom-0 rounded-br-xl border-r-3 border-b-3" /></>;

/** Shrinks big photos before upload. Smaller file, faster answer, and location data in the original is dropped. */
async function shrink(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const x = c.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("encode"))), "image/jpeg", 0.86));
}

export function Scanner({ ai }: { ai: boolean }) {
  const [tab, setTab] = useState<Tab>("camera"), [cam, setCam] = useState<"off" | "starting" | "on">("off"), [busy, setBusy] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [found, setFound] = useState<Found | null>(null), [preview, setPreview] = useState<string | null>(null), [text, setText] = useState(""), [drag, setDrag] = useState(false);
  const video = useRef<HTMLVideoElement>(null), stopRef = useRef<(() => void) | null>(null), file = useRef<HTMLInputElement>(null), alive = useRef(true), result = useRef<HTMLDivElement>(null), seq = useRef(0);
  const router = useRouter();
  const stop = useCallback(() => { stopRef.current?.(); stopRef.current = null; setCam("off"); }, []);
  useEffect(() => { alive.current = true; return () => { alive.current = false; stopRef.current?.(); }; }, []);
  useEffect(() => { if (found) result.current?.focus({ preventScroll: false }); }, [found]);

  const barcode = useCallback(async (code: string) => {
    setErr(null); setFound(null); setBusy(`Looking up ${code}`);
    try {
      const r = await fetch("/api/barcode", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) }), j = await r.json();
      if (!r.ok) setErr(j.error);
      else if (j.status === "matched" && j.cards.length === 1) router.push(`/p/${j.cards[0].id}?v=${j.cards[0].variantId}`);
      else setFound({ kind: "barcode", ...j });
    } catch { setErr("We couldn't reach PriceGhost. Check your connection and try again."); }
    setBusy(null);
  }, [router]);

  const start = async () => {
    setErr(null); setFound(null); setCam("starting");
    const mine = ++seq.current;
    try {
      const [{ BrowserMultiFormatOneDReader }, { DecodeHintType, BarcodeFormat }] = await Promise.all([import("@zxing/browser"), import("@zxing/library")]);
      const reader = new BrowserMultiFormatOneDReader(new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]]]));
      let last = "", hits = 0;
      const ctl = await reader.decodeFromConstraints({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } } }, video.current!, (r, _e, c) => {
        if (!r) return;
        // Two matching reads in a row, because one blurry frame can produce a wrong but valid number.
        const s = r.getText(); hits = s === last ? hits + 1 : 1; last = s;
        if (hits < 2) return;
        c.stop(); stopRef.current = null; setCam("off"); navigator.vibrate?.(40); barcode(s);
      });
      if (!alive.current || mine !== seq.current) return ctl.stop();
      stopRef.current = () => ctl.stop(); setCam("on");
    } catch (e) {
      const n = (e as Error).name;
      setCam("off");
      setErr(n === "NotAllowedError" ? "Camera access is off for this site. Allow it in your browser's site settings, or use a photo instead." : n === "NotFoundError" || n === "OverconstrainedError" || n === "TypeError" ? "We couldn't find a camera here. Use a photo or type the number instead." : n === "NotReadableError" ? "Another app is using the camera. Close it and try again." : "The camera didn't start. Try again, or use a photo.");
    }
  };

  const image = async (f: File | undefined) => {
    if (!f) return;
    setErr(null); setFound(null);
    if (!f.type.startsWith("image/")) return setErr("That isn't an image. Use a JPEG, PNG or WebP.");
    if (f.size > 25e6) return setErr("That image is over 25 MB. Try a smaller one.");
    const url = URL.createObjectURL(f);
    setPreview((p) => { if (p) URL.revokeObjectURL(p); return url; }); setBusy("Looking for a barcode");
    try {
      const [{ BrowserMultiFormatOneDReader }] = await Promise.all([import("@zxing/browser")]);
      const hit = await new BrowserMultiFormatOneDReader().decodeFromImageUrl(url).then((r) => r.getText(), () => null);
      if (hit && /^\d{8,14}$/.test(hit)) return await barcode(hit);
      setBusy(ai ? "Identifying the product" : "Searching for lookalikes");
      const r = await fetch("/api/identify", { method: "POST", headers: { "content-type": "image/jpeg" }, body: await shrink(f) }), j = await r.json();
      if (!r.ok) setErr(j.error); else { setFound({ kind: "image", preview: url, ...j }); setText(j.query ?? ""); }
    } catch (e) { setErr((e as Error).name === "InvalidStateError" || (e as Error).name === "EncodingError" ? "We couldn't open that image. Try a JPEG or PNG." : "The image didn't upload. Check your connection and try again."); }
    setBusy(null);
  };
  useEffect(() => { const p = (e: ClipboardEvent) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/")); if (f) { setTab("photo"); stop(); image(f); } }; addEventListener("paste", p); return () => removeEventListener("paste", p); });

  const id = found?.kind === "image" ? found.identification : null;
  return (
    <div>
      <div role="tablist" aria-label="How to scan" className="mb-5 grid max-w-xl grid-cols-3 gap-1 rounded-card border border-line bg-raised p-1">{([["camera", "Barcode", Camera], ["photo", "Photo", ImageUp], ["type", "Type it", Link2]] as const).map(([k, l, I]) => <button key={k} id={`t-${k}`} role="tab" type="button" aria-selected={tab === k} aria-controls="scan-panel" tabIndex={tab === k ? 0 : -1} onClick={() => { setTab(k); stop(); setErr(null); }}
        onKeyDown={(e) => { const o: Tab[] = ["camera", "photo", "type"], d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = o[(o.indexOf(tab) + d + 3) % 3]; setTab(n); stop(); document.getElementById(`t-${n}`)?.focus(); } }} className={cn("flex min-h-11 items-center justify-center gap-2 rounded-control text-[0.9375rem] transition-colors", tab === k ? "bg-hover text-text" : "text-muted hover:text-text")}><I size={17} aria-hidden="true" />{l}</button>)}</div>
      <div id="scan-panel" role="tabpanel" aria-labelledby={`t-${tab}`} className="max-w-xl">
        {tab === "camera" && (
          <div className="relative aspect-[4/3] overflow-hidden rounded-card border border-line bg-raised">
            <video ref={video} muted playsInline aria-label="Camera view" className={cn("absolute inset-0 size-full object-cover", cam !== "on" && "opacity-0")} />
            {cam === "on" ? <div className="absolute inset-x-[12%] inset-y-[24%]"><Corners /><span aria-hidden="true" className="scanline absolute inset-x-3 h-0.5 rounded bg-accent shadow-[0_0_14px_var(--color-accent)]" /></div>
              : <div className="absolute inset-0 grid place-items-center p-8 text-center">{busy ? <Busy text={busy} /> : <div className="flex flex-col items-center gap-5"><Ghost size={76} state={cam === "starting" ? "looking" : "idle"} /><p className="max-w-xs text-soft">Your camera is only on while you scan. The video never leaves your device.</p><Button variant="primary" busy={cam === "starting"} onClick={start}>Turn on camera</Button></div>}</div>}
            {cam === "on" && <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-ink/80 px-4 py-2.5"><p role="status">Reading. Hold the barcode inside the frame</p><Button size="sm" onClick={stop}>Stop</Button></div>}
          </div>
        )}
        {tab === "photo" && (
          <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); image(e.dataTransfer.files[0]); }} className={cn("relative grid aspect-[4/3] place-items-center overflow-hidden rounded-card border bg-raised p-8 text-center transition-colors", drag ? "border-accent bg-accent/6" : "border-line")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {preview && busy && <><img src={preview} alt="Your photo" className="absolute inset-0 size-full object-contain opacity-60" /><div className="absolute inset-[10%]"><Corners /><span aria-hidden="true" className="scanline absolute inset-x-3 h-0.5 rounded bg-accent shadow-[0_0_14px_var(--color-accent)]" /></div></>}
            {busy ? <div className="relative rounded-control bg-ink/85 px-5 py-4"><Busy text={busy} /></div> : <div className="flex flex-col items-center gap-5"><Ghost size={76} /><p className="max-w-xs text-soft">Drop a photo or screenshot, or paste one. A label or model number in view helps most.</p><Button variant="primary" onClick={() => file.current?.click()}>Choose a photo</Button></div>}
            <input ref={file} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Choose a photo" onChange={(e) => { image(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        )}
        {tab === "type" && <form onSubmit={(e) => { e.preventDefault(); const s = text.trim(); if (!s) return; if (/^[\d\s-]{8,18}$/.test(s)) barcode(s); else router.push(`/search?q=${encodeURIComponent(s)}`); }} className="panel space-y-4 p-6"><Field label="Barcode number, product link or name" hint="The digits under a barcode work, spaces and all.">{(p) => <Input {...p} value={text} onChange={(e) => setText(e.target.value)} placeholder="0 36000 29145 2" />}</Field><Button type="submit" variant="primary" busy={!!busy}>Look it up</Button></form>}
        {tab === "photo" && <p className="mt-3 text-sm text-muted">{ai ? "Photos are sent to our AI provider to identify the product, then to the store catalogue. We don't store them." : "AI recognition isn't set up on this server, so we match by looks only. Photos go to the store catalogue and we don't store them."}</p>}
      </div>
      {err && <Notice tone="bad" className="mt-5 max-w-xl">{err}</Notice>}
      <div ref={result} tabIndex={-1} aria-live="polite" className="outline-none">
        {found && (
          <section className="mt-12 animate-rise">
            {found.kind === "barcode" ? <>
              <h2 className="text-2xl">{found.status === "matched" ? "This barcode matches" : found.status === "named" ? "Is this it?" : "We don't know that barcode"}</h2>
              <p className="tnum mt-1 text-muted">{found.gtin.replace(/^0+/, "")}</p>
              {found.status === "named" && <><p className="mt-3 text-soft">A barcode registry says it&apos;s <strong className="font-medium text-text">{found.name}</strong>.</p><Button variant="primary" className="mt-4" onClick={() => router.push(`/search?q=${encodeURIComponent(found.query!)}`)}>Yes, find prices</Button></>}
              {found.status === "unknown" && <p className="mt-3 text-soft">No connected store has listed it. Search the name on the box instead, or try a photo.</p>}
            </> : <>
              <h2 className="text-2xl">{!found.cards.length ? "No match yet" : id?.confidence === "certain" ? `This looks like the ${[id.brand, id.model].filter(Boolean).join(" ")}` : id?.confidence === "likely" ? `Probably the ${[id.brand, id.model].filter(Boolean).join(" ") || id.category}` : "We're not sure which one it is"}</h2>
              <p className="measure mt-2 text-soft">{!found.cards.length ? found.message : id?.confidence === "certain" ? "The label is readable. Still, check the photo below before you buy." : found.method === "looks" ? "These look alike. We can't confirm the exact model from your picture, so pick the right one or type its name." : "Several versions look the same. Pick yours, or correct the name."}</p>
              {id && id.distinguishing.length > 0 && <p className="mt-2 text-sm text-muted">What we saw: {id.distinguishing.join(", ")}</p>}
              <form className="mt-5 flex max-w-xl items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) router.push(`/search?${new URLSearchParams({ q: text.trim(), ...(id?.visible_price ? { paying: id.visible_price.toFixed(2) } : {}) })}`); }}><Field label="Product name" className="flex-1">{(p) => <Input {...p} value={text} onChange={(e) => setText(e.target.value)} placeholder="Brand and model" />}</Field><Button type="submit">Search this</Button></form>
            </>}
            {found.cards && found.cards.length > 0 && <CardGrid cards={found.cards} className="mt-8" />}
          </section>
        )}
      </div>
    </div>
  );
}
const Busy = ({ text }: { text: string }) => <div role="status" className="flex flex-col items-center gap-4"><Ghost size={64} state="looking" /><p>{text}</p></div>;
