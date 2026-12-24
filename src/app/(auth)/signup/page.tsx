import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { one } from "@/lib/params";
import { getViewer, safeNext } from "@/lib/session";
import { Signup } from "../forms";
export const metadata: Metadata = { title: "Create account" };
export default async function Page({ searchParams }: PageProps<"/signup">) { const next = safeNext(one((await searchParams).next)); if (await getViewer()) redirect(next); return <Signup next={next} invited={!!(await cookies()).get("pg_ref")} />; }
