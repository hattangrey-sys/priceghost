import { auth } from "@/lib/auth";
export const GET = (r: Request) => auth().handler(r);
export const POST = (r: Request) => auth().handler(r);
