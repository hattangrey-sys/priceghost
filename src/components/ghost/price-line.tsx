"use client";
import { useEffect, useRef } from "react";

/**
 * Landing artwork: a price line runs along the page, then lifts into the ghost.
 * It carries no numbers because it isn't data. The eyes follow the pointer.
 */
const LINE = "M-20 392 C60 392 70 340 130 340 S200 372 250 372 S320 300 372 300 S430 352 486 352 S560 318 604 318 C640 318 648 344 664 344 L664 214 C664 116 736 44 830 44 S996 116 996 214 L996 344 C1010 344 1016 372 1042 372 S1100 330 1140 330 S1200 356 1240 356";

export function PriceLine({ className }: { className?: string }) {
  const eyes = useRef<SVGGElement>(null), svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!matchMedia("(pointer: fine)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const b = svg.current?.getBoundingClientRect();
        if (!b || !eyes.current) return;
        const dx = e.clientX - (b.left + b.width * 0.68), dy = e.clientY - (b.top + b.height * 0.45);
        const d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 260);
        eyes.current.style.transform = `translate(${((dx / d) * 22 * k).toFixed(1)}px, ${((dy / d) * 14 * k).toFixed(1)}px)`;
      });
    };
    addEventListener("pointermove", move, { passive: true });
    return () => { removeEventListener("pointermove", move); cancelAnimationFrame(raf); };
  }, []);
  return (
    <svg ref={svg} viewBox="0 0 1220 420" aria-hidden="true" className={className} preserveAspectRatio="xMidYMax meet" fill="none">
      {[4, 3, 2, 1].map((n) => <path key={n} d={LINE} stroke="var(--color-accent)" strokeWidth="1.5" opacity={0.34 / n ** 1.15} transform={`translate(${n * 13} ${-n * 9})`} pathLength={1} strokeDasharray="1" style={{ animation: `draw ${1500 + n * 140}ms var(--ease-out-soft) ${n * 70}ms both` }} />)}
      <path d={LINE} stroke="var(--color-accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" style={{ animation: "draw 1500ms var(--ease-out-soft) both" }} />
      <g ref={eyes} fill="var(--color-text)" style={{ transition: "transform 260ms var(--ease-out-soft)" }}>
        <g style={{ transformBox: "fill-box", transformOrigin: "center", animation: "fade 400ms 900ms both, blink 6s 3s infinite" }}>
          <rect x="786" y="176" width="22" height="50" rx="11" /><rect x="852" y="176" width="22" height="50" rx="11" />
        </g>
      </g>
    </svg>
  );
}
