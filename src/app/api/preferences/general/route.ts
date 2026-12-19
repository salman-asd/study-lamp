import { NextResponse } from "next/server";
import { sanitizePartialPrefs } from "@/lib/generalPrefs";
import { getGeneralPrefs, updateGeneralPrefs } from "@/lib/server/generalPrefs";
import { withAuthedRoute } from "@/lib/server/routeHelpers";
import { extractIdempotencyKey, getIdempotentResponse, storeIdempotentResponse } from "@/lib/server/idempotency";

const NO_STORE = { "Cache-Control": "private, no-store" };

export const GET = withAuthedRoute(async ({ uid }) => {
  return NextResponse.json({ preferences: await getGeneralPrefs(uid) }, { headers: NO_STORE });
}, { scope: "prefs:general" });

export const PUT = withAuthedRoute(async ({ uid, req }) => {
  const idemKey = extractIdempotencyKey(req);
  const cached = getIdempotentResponse(`prefs:${uid}`, idemKey);
  if (cached !== undefined) {
    return NextResponse.json(cached, { headers: NO_STORE });
  }
  const body: unknown = await req.json().catch(() => null);
  const partial = sanitizePartialPrefs(body);
  if (Object.keys(partial).length === 0) {
    return NextResponse.json({ error: "No valid preference was sent." }, { status: 400 });
  }
  const payload = { preferences: await updateGeneralPrefs(uid, partial) };
  storeIdempotentResponse(`prefs:${uid}`, idemKey, payload);
  return NextResponse.json(payload, { headers: NO_STORE });
}, { scope: "prefs:general" });
