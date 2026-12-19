import admin from "firebase-admin";
import { NextResponse } from "next/server";
import { adminDb } from "@/lib/server/firebase-admin";
import { logServerError } from "@/lib/server/logError";
import { withAuthedRoute } from "@/lib/server/routeHelpers";
import { validateQuizAttemptInput } from "@/lib/quizAttempt";
import { extractIdempotencyKey, getIdempotentResponse, storeIdempotentResponse } from "@/lib/server/idempotency";

export const POST = withAuthedRoute(async ({ uid, req }) => {
  const idemKey = extractIdempotencyKey(req);
  const cached = getIdempotentResponse(`quiz:${uid}`, idemKey);
  if (cached !== undefined) {
    return NextResponse.json(cached, { status: 200 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const result = validateQuizAttemptInput(body);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });

  try {
    const ref = await adminDb.collection("users").doc(uid).collection("quizAttempts").add({
      userId: uid,
      ...result.value,
      completedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    const payload = { id: ref.id };
    storeIdempotentResponse(`quiz:${uid}`, idemKey, payload);
    return NextResponse.json(payload, { status: 201 });
  } catch (error) {
    logServerError("Failed to save quiz attempt", error);
    return NextResponse.json({ error: "Failed to save quiz attempt." }, { status: 500 });
  }
}, { scope: "quiz-attempts", preset: "default" });
