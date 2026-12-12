import { withAuthedRoute } from "@/lib/server/routeHelpers";
import { getOrCreateUserDataKey } from "@/lib/server/noteKeys";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withAuthedRoute(async ({ uid }) => {
  const { keyId, key } = await getOrCreateUserDataKey(uid);
  // Return raw key as base64url (client will import it via WebCrypto)
  const base64url = btoa(String.fromCharCode(...key))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
  return NextResponse.json(
    { keyId, key: base64url },
    { headers: { "Cache-Control": "no-store" } }
  );
}, { scope: "notes", preset: "default" });