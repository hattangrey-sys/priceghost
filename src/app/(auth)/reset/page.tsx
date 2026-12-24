import type { Metadata } from "next";
import { one } from "@/lib/params";
import { Reset } from "../forms";
export const metadata: Metadata = { title: "New password", referrer: "no-referrer" };
export default async function Page({ searchParams }: PageProps<"/reset">) { const sp = await searchParams; return <Reset token={one(sp.error) ? null : one(sp.token) ?? null} />; }
