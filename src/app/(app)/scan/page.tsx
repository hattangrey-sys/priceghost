import type { Metadata } from "next";
import { PageHead } from "@/components/shell/page";
import { aiConfigured } from "@/lib/ai/client";
import { Scanner } from "./scanner";
export const metadata: Metadata = { title: "Scan" };
export default function Scan() { return <><PageHead title="Scan">Point at a barcode, or use a photo or screenshot. We show what we recognised and let you confirm it.</PageHead><Scanner ai={aiConfigured()} /></>; }
