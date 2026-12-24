import { cookies } from "next/headers";
import { env } from "@/lib/env";
export async function GET(_: Request, ctx: RouteContext<"/r/[code]">) {
  const { code } = await ctx.params;
  if (/^[a-z0-9]{6,12}$/.test(code)) (await cookies()).set("pg_ref", code, { maxAge: 30 * 86400, httpOnly: true, sameSite: "lax", path: "/", secure: env.appUrl.startsWith("https://") });
  return new Response(null, { status: 302, headers: { location: `${env.appUrl}/` } });
}
