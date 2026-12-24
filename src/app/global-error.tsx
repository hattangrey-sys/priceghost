"use client";
export default function GlobalError({ reset }: { reset: () => void }) {
  return <html lang="en"><body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#080a09", color: "#f5f7f4", font: "16px/1.6 system-ui, sans-serif" }}><main style={{ padding: 24, maxWidth: 400 }}><h1 style={{ fontWeight: 500 }}>PriceGhost didn&apos;t load</h1><p>Something failed on our side.</p><button onClick={reset} style={{ padding: "12px 20px", border: 0, borderRadius: 10, background: "#b7ff4a", color: "#0b0f08", font: "600 16px system-ui" }}>Try again</button></main></body></html>;
}
