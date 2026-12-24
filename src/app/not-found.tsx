import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
export const metadata = { title: "Page not found" };
export default function NotFound() { return <main id="main" className="mx-auto max-w-3xl px-6 py-24"><EmptyState page tone="asleep" title="Nothing here" action={<><ButtonLink href="/home" variant="primary">Go home</ButtonLink><ButtonLink href="/explore">Explore products</ButtonLink></>}><p>This page doesn&apos;t exist, or the product was removed because we no longer have a source for it.</p></EmptyState></main>; }
