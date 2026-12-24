import type { Metadata } from "next";
import { devMailbox, emailConfigured } from "@/lib/email";
import { one } from "@/lib/params";
import { getMarket, requireViewer, safeNext } from "@/lib/session";
import { Onboarding } from "./onboarding";
export const metadata: Metadata = { title: "Set up" };
export default async function Page({ searchParams }: PageProps<"/onboarding">) { const v = await requireViewer("/onboarding"), p = v.profile; return <Onboarding name={v.name} email={v.email} mail={emailConfigured() || devMailbox()} next={safeNext(one((await searchParams).next))} initial={{ market: p.onboardedAt ? p.market : await getMarket(), interests: p.interests, emailAlerts: p.emailAlerts }} />; }
