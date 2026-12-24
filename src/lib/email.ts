import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Resend } from "resend";
import { env } from "./env";

export type Mail = { to: string; subject: string; heading: string; body: string[]; button?: { label: string; href: string }; footer?: string; unsubscribe?: string };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function renderMail(m: Mail): { html: string; text: string } {
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#080a09;padding:32px 16px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#f5f7f4">
<table role="presentation" width="100%" style="max-width:520px;margin:0 auto;background:#101310;border:1px solid #252c26;border-radius:14px"><tr><td style="padding:32px">
<p style="margin:0 0 24px;font-weight:600;color:#b7ff4a">PriceGhost</p>
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;color:#f5f7f4">${esc(m.heading)}</h1>
${m.body.map((p) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.55;color:#c6cdc5">${esc(p)}</p>`).join("")}
${m.button ? `<p style="margin:24px 0 0"><a href="${esc(m.button.href)}" style="display:inline-block;background:#b7ff4a;color:#0b0f08;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:10px">${esc(m.button.label)}</a></p>` : ""}
<p style="margin:28px 0 0;font-size:13px;line-height:1.5;color:#969e96">${esc(m.footer ?? "You're getting this because of your PriceGhost account.")}${m.unsubscribe ? ` <a href="${esc(m.unsubscribe)}" style="color:#969e96">Turn off alert emails</a>` : ""}</p>
</td></tr></table></body></html>`;
  const text = [m.heading, "", ...m.body, ...(m.button ? ["", `${m.button.label}: ${m.button.href}`] : []), "", m.footer ?? ""].join("\n");
  return { html, text };
}

export const emailConfigured = () => !!env.resendKey && !!env.emailFrom;
/** Outside production, mail is written to .mail/ so flows like password reset can be tested end to end. */
export const devMailbox = () => !emailConfigured() && process.env.DEV_MAILBOX === "1";

export async function sendMail(m: Mail): Promise<boolean> {
  const { html, text } = renderMail(m);
  if (emailConfigured()) {
    const { error } = await new Resend(env.resendKey).emails.send({
      from: env.emailFrom, to: m.to, subject: m.subject, html, text, ...(m.unsubscribe ? { headers: { "List-Unsubscribe": `<${m.unsubscribe}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
    });
    if (error) console.error("[email]", error.name, error.message);
    return !error;
  }
  if (devMailbox()) {
    const dir = path.join(/* turbopackIgnore: true */ process.cwd(), ".mail");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `${Date.now()}-${Math.random().toString(36).slice(2, 7)}.json`), JSON.stringify({ ...m, text }, null, 2));
    return true;
  }
  console.warn(`[email] Not sent, no provider configured: "${m.subject}"`);
  return false;
}
