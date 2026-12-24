"use client";
import Link from "next/link";
import { useEffect } from "react";
import { Button, buttonClass } from "../ui/button";
import { EmptyState } from "../ui/states";
export function ErrorView({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return <EmptyState tone="asleep" title="This page didn't load" action={<><Button variant="primary" onClick={retry}>Try again</Button><Link href="/home" className={buttonClass()}>Go home</Link></>}><p>Something failed on our side. Nothing you saved is affected.{error.digest && <> If it keeps happening, quote {error.digest}.</>}</p></EmptyState>;
}
