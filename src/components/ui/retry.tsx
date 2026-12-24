"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "./button";
/** A link to the page you're already on may be answered from the router's cache. This asks the server again. */
export function Retry() {
  const router = useRouter(), [busy, go] = useTransition();
  return <Button variant="primary" busy={busy} onClick={() => go(() => router.refresh())}>Try again</Button>;
}
