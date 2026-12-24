"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { markRead } from "@/app/actions/watch";
import { Button } from "@/components/ui/button";
export function MarkRead({ unread }: { unread: number }) { const [busy, go] = useTransition(), router = useRouter(); return unread ? <Button size="sm" busy={busy} onClick={() => go(async () => { await markRead({}); router.refresh(); })}>Mark {unread} as read</Button> : null; }
