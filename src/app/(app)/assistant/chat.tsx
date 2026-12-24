"use client";
import { ArrowUp, Square, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { deleteConversation } from "@/app/actions/account";
import { Afterimage } from "@/components/ghost/afterimage";
import { Ghost } from "@/components/ghost/ghost";
import { ProductImage } from "@/components/product/bits";
import { ScoreChip } from "@/components/product/score";
import { Button, buttonClass } from "@/components/ui/button";
import { Notice } from "@/components/ui/states";
import type { ProductCard } from "@/lib/catalog/service";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";

export type Msg = { role: "user" | "assistant"; text: string; products?: ProductCard[]; warning?: string; mode?: "ai" | "basic"; error?: string; stopped?: boolean };
const IDEAS = ["Best noise cancelling headphones under $300 for flights", "Compare the Corvid Slate 14 and Fennick Note 15", "A quiet robot vacuum for a small apartment", "Is now a good time to buy an OLED TV?"];
const REAL = ["Best noise cancelling headphones under $300 for flights", "Compare two running shoes for flat feet under $200", "A quiet robot vacuum for a small apartment", "Is this espresso machine worth it, or should I wait?"];

function PickCard({ c }: { c: ProductCard }) {
  const typical = c.price && c.marketMedian && c.marketMedian > c.price * 1.02 ? formatMoney(c.marketMedian, c.currency) : null;
  return <article className="panel relative my-3 flex gap-4 p-3.5 transition-colors hover:bg-hover"><ProductImage src={c.imageUrl} alt="" className="size-22 shrink-0 rounded-control" /><div className="min-w-0"><h3 className="line-clamp-2 font-sans text-[0.9375rem] font-normal tracking-normal"><Link href={`/p/${c.id}?v=${c.variantId}`} className="after:absolute after:inset-0 after:rounded-card">{c.title}</Link></h3>{c.price ? <p className="mt-3 text-xl"><Afterimage size="sm" now={formatMoney(c.price, c.currency)} before={typical} /> <span className="ml-3 font-sans text-sm text-muted">{c.retailer}</span></p> : <p className="mt-2 text-sm text-muted">No current price</p>}<div className="mt-2"><ScoreChip score={c.score} /></div></div></article>;
}
/** Text plus product cards where the assistant cited one. Rendered as plain text, so nothing in it can become markup. */
function Body({ m, live }: { m: Msg; live?: boolean }) {
  const seen = new Set<string>(), parts = m.text.split(/\[\[([0-9a-f-]{36})\]\]/g), bold = (s: string) => s.split(/\*\*(.+?)\*\*/g).map((x, i) => (i % 2 ? <strong key={i} className="font-medium text-text">{x}</strong> : <Fragment key={i}>{x}</Fragment>));
  return (
    <div className="space-y-3 text-soft">
      {parts.map((p, i) => {
        if (i % 2) { const c = m.products?.find((x) => x.id === p); if (!c || seen.has(p)) return null; seen.add(p); return <PickCard key={i} c={c} />; }
        return p.split(/\n{2,}/).map((x) => x.trim()).filter((x) => x && !(live && x.startsWith("[["))).map((x, j) => <p key={`${i}-${j}`} className="whitespace-pre-line">{bold(live ? x.replace(/\[\[?[0-9a-f-]*\]?$/, "") : x)}</p>);
      })}
      {m.products?.filter((c) => !m.text.includes(`[[${c.id}]]`)).map((c) => <PickCard key={c.id} c={c} />)}
    </div>
  );
}

export function Chat({ initial, conversation, convos, ai, fixture }: { fixture: boolean; initial: Msg[]; conversation: string | null; convos: { id: string; title: string }[]; ai: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>(initial), [q, setQ] = useState(""), [status, setStatus] = useState<string | null>(null), [conv, setConv] = useState(conversation), [err, setErr] = useState<{ text: string; upgrade?: boolean } | null>(null), [left, setLeft] = useState<number | null>(null), [, go] = useTransition();
  const ctl = useRef<AbortController | null>(null), end = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null), router = useRouter();
  useEffect(() => () => ctl.current?.abort(), []);
  useEffect(() => { if (msgs.length > initial.length) end.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }, [msgs.length, initial.length]);
  const patch = (fn: (m: Msg) => Msg) => setMsgs((l) => [...l.slice(0, -1), fn(l.at(-1)!)]);
  const ask = async (text: string) => {
    const s = text.trim();
    if (s.length < 2 || status) return;
    setQ(""); setErr(null); setStatus("Starting"); setMsgs((l) => [...l, { role: "user", text: s }, { role: "assistant", text: "" }]);
    const c = (ctl.current = new AbortController());
    let done = false;
    try {
      const r = await fetch("/api/assistant", { method: "POST", signal: c.signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ message: s, conversationId: conv }) });
      if (!r.ok || !r.body) { const j = await r.json().catch(() => ({ error: "The assistant couldn't be reached. Try again." })); setErr({ text: j.error, upgrade: j.upgrade }); setMsgs((l) => l.slice(0, -2)); setQ(s); setStatus(null); return; }
      const rd = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { done: fin, value } = await rd.read();
        if (fin) break;
        buf += value;
        const lines = buf.split("\n"); buf = lines.pop()!;
        for (const line of lines) {
          const k = JSON.parse(line);
          if (k.type === "start") { setConv(k.conversationId); setLeft(k.remaining); window.history.replaceState(null, "", `/assistant?c=${k.conversationId}`); }
          else if (k.type === "status") setStatus(k.text);
          else if (k.type === "text") { setStatus("Writing"); patch((m) => ({ ...m, text: m.text + k.text })); }
          else if (k.type === "done") { done = true; patch((m) => ({ ...m, text: k.text, products: k.products, warning: k.warning, mode: k.mode })); }
          else if (k.type === "error") { done = true; patch((m) => ({ ...m, error: k.text })); }
        }
      }
      if (!done) patch((m) => ({ ...m, error: "The answer was cut off. Try again." }));
    } catch { patch((m) => (c.signal.aborted ? { ...m, stopped: true } : { ...m, error: "The connection dropped. Try again." })); }
    setStatus(null); box.current?.focus();
  };
  return (
    <div className="mx-auto flex min-h-[calc(100dvh-13rem)] max-w-3xl flex-col">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className={msgs.length ? "text-xl" : "text-[2rem] sm:text-4xl"}>{msgs.length ? "AI assistant" : "Ask before you buy"}</h1>
        <div className="flex items-center gap-1">{convos.length > 0 && <select aria-label="Past conversations" value={conv ?? ""} onChange={(e) => router.push(e.target.value ? `/assistant?c=${e.target.value}` : "/assistant")} className="min-h-10 max-w-44 truncate rounded-control bg-transparent px-2 text-sm text-muted hover:text-text"><option value="" className="bg-card">New conversation</option>{convos.map((c) => <option key={c.id} value={c.id} className="bg-card">{c.title}</option>)}{conv && !convos.some((c) => c.id === conv) && <option value={conv} className="bg-card">This conversation</option>}</select>}
          {conv && !status && <button type="button" aria-label="Delete this conversation" onClick={() => go(async () => { const r = await deleteConversation({ id: conv }); if (r.ok) { router.push("/assistant"); setMsgs([]); setConv(null); } else setErr({ text: r.error }); })} className="grid size-10 place-items-center rounded-control text-muted hover:bg-hover hover:text-text"><Trash2 size={17} /></button>}</div></div>
      {!msgs.length && <><p className="measure mt-3 text-soft">Say what you need and what you can spend. {ai ? "The assistant checks live store prices before it answers, and tells you when it doesn't know." : "AI answers aren't set up on this server, so you'll get a quick rule-based answer from the same live prices."}</p>
        <ul className="stagger mt-8 divide-y divide-line border-y border-line">{(fixture ? IDEAS : REAL).map((s, i) => <li key={s} style={{ "--i": i } as React.CSSProperties}><button type="button" onClick={() => ask(s)} className="flex min-h-14 w-full items-center py-3 text-left text-soft transition-colors hover:text-accent">{s}</button></li>)}</ul></>}
      <ol className="mt-8 flex-1 space-y-8" aria-label="Conversation">{msgs.map((m, i) => m.role === "user" ? <li key={i} className="flex justify-end"><p className="max-w-[85%] rounded-card rounded-br-sm bg-card px-4 py-3 break-words whitespace-pre-line"><span className="sr-only">You: </span>{m.text}</p></li> : (
        <li key={i}><span className="sr-only">Assistant: </span><Body m={m} live={!!status && i === msgs.length - 1} />
          {status && i === msgs.length - 1 && <div role="status" className="mt-4 flex items-center gap-3 text-muted"><Ghost size={30} state="looking" />{status}</div>}
          {m.warning && <Notice tone="warn" className="mt-4">{m.warning}</Notice>}{m.error && <Notice tone="bad" className="mt-4">{m.error}</Notice>}{m.stopped && <p className="mt-3 text-sm text-muted">Stopped. This answer wasn&apos;t saved.</p>}{m.mode === "basic" && <p className="mt-3 text-sm text-muted">Quick answer from live prices, written by rules and not by AI.</p>}</li>))}</ol>
      <div ref={end} className="h-6" />
      <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] bg-ink pt-2 md:bottom-0 md:pb-6">
        {err && <Notice tone="warn" className="mb-3">{err.text} {err.upgrade && <Link href="/plus" className="link">See Plus</Link>}</Notice>}
        <div className="flex items-end gap-2 rounded-card border border-edge bg-raised p-1.5 focus-within:border-accent"><label htmlFor="ask" className="sr-only">Your question</label><textarea ref={box} id="ask" rows={1} value={q} maxLength={1000} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(q); } }} placeholder="A laptop for school under $900" className="field-sizing-content max-h-40 min-h-11 flex-1 resize-none bg-transparent px-3 py-2.5 placeholder:text-muted focus-visible:outline-none" />
          {status ? <Button size="icon" aria-label="Stop" onClick={() => ctl.current?.abort()}><Square size={15} className="fill-current" /></Button> : <button type="submit" aria-label="Send" disabled={q.trim().length < 2} className={buttonClass({ variant: "primary", size: "icon" })}><ArrowUp size={20} /></button>}</div>
        <p className={cn("mt-2 text-xs text-muted")}>{ai && "AI can be wrong. Prices on the cards are live. "}{left != null && `${left} messages left today.`}</p>
      </form>
    </div>
  );
}
