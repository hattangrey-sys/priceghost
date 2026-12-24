"use client";
import { AnimatePresence, LazyMotion, domAnimation } from "motion/react";
import * as m from "motion/react-m";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { GhostMark } from "../ghost/ghost";

type Toast = { id: number; text: string; tone: "ok" | "bad"; action?: { label: string; run: () => void } };
const Ctx = createContext<(text: string, o?: { tone?: "ok" | "bad"; action?: Toast["action"] }) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const n = useRef(0);
  const drop = useCallback((id: number) => setList((l) => l.filter((t) => t.id !== id)), []);
  const push = useCallback((text: string, o: { tone?: "ok" | "bad"; action?: Toast["action"] } = {}) => {
    const id = ++n.current;
    setList((l) => [...l.slice(-2), { id, text, tone: o.tone ?? "ok", action: o.action }]);
    setTimeout(() => drop(id), o.action || o.tone === "bad" ? 7000 : 4200);
  }, [drop]);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-60 flex flex-col items-center gap-2 md:bottom-6">
        <LazyMotion features={domAnimation} strict>
          <AnimatePresence>
            {list.map((t) => (
              <m.div key={t.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
                className="pointer-events-auto flex max-w-md items-center gap-3 rounded-control border border-line bg-hover px-4 py-3 text-[0.9375rem] shadow-[0_12px_32px_rgb(0_0_0/0.5)]">
                <GhostMark size={18} className={t.tone === "bad" ? "text-bad" : "text-accent"} />
                <span>{t.text}</span>
                {t.action && <button type="button" onClick={() => { t.action!.run(); drop(t.id); }} className="-my-1 rounded px-2 py-1 font-medium text-accent hover:bg-card">{t.action.label}</button>}
              </m.div>
            ))}
          </AnimatePresence>
        </LazyMotion>
      </div>
    </Ctx.Provider>
  );
}
