"use client";
import { ErrorView } from "@/components/shell/error-view";
export default function E({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) { return <main id="main" className="mx-auto max-w-3xl px-6 py-24"><ErrorView error={error} retry={reset} /></main>; }
