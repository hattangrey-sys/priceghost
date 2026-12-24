import type { Metadata } from "next";
import { devMailbox, emailConfigured } from "@/lib/email";
import { Forgot } from "../forms";
export const metadata: Metadata = { title: "Reset password" };
export default function Page() { return <Forgot mail={emailConfigured() || devMailbox()} />; }
