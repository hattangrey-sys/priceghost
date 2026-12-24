import { ImageResponse } from "next/og";
import { GHOST_BODY } from "@/components/ghost/ghost";
export const size = { width: 180, height: 180 }, contentType = "image/png";
export default function AppleIcon() {
  return new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#080a09" }}><svg width="118" height="118" viewBox="0 0 24 24"><path d={GHOST_BODY} fill="#b7ff4a" /><rect x="9" y="9.6" width="1.7" height="3.6" rx=".85" fill="#080a09" /><rect x="13.3" y="9.6" width="1.7" height="3.6" rx=".85" fill="#080a09" /></svg></div>, size);
}
