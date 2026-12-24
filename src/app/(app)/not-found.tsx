import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
export default function NotFound() { return <EmptyState page tone="asleep" title="Nothing here" action={<ButtonLink href="/explore" variant="primary">Explore products</ButtonLink>}><p>This page doesn&apos;t exist, or the product was removed because we no longer have a source for it.</p></EmptyState>; }
