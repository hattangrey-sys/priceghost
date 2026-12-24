import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { one } from "@/lib/params";
import { getViewer, safeNext } from "@/lib/session";
import { Login } from "../forms";
export const metadata: Metadata = { title: "Sign in" };
export default async function Page({ searchParams }: PageProps<"/login">) { const sp = await searchParams, next = safeNext(one(sp.next)); if (await getViewer()) redirect(next); return <Login next={next} reset={!!one(sp.reset)} />; }
