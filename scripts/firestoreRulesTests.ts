import * as adminAppModule from "firebase-admin/app";
import * as adminFirestoreModule from "firebase-admin/firestore";
import * as authModule from "firebase/auth";
import { deleteApp } from "firebase/app";
import * as firestore from "firebase/firestore";
import type { ShareTarget } from "../src/lib/firestore/shares";

const PROJECT_ID = "demo-study-lamp";
const AUTH_HOST = "127.0.0.1:9099";
const FIRESTORE_HOST = "127.0.0.1:8080";
const PASSWORD = "Password123!";

interface TestUser {
  uid: string;
  email: string;
}

function codeOf(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

let passed = 0;

async function expectAllowed(name: string, action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
  } catch (error) {
    throw new Error(`${name}: expected allowed, got ${errorText(error)}`);
  }
  passed += 1;
  console.log(`PASS allowed - ${name}`);
}

async function expectDenied(name: string, action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
  } catch (error) {
    if (codeOf(error) === "permission-denied") {
      passed += 1;
      console.log(`PASS denied  - ${name}`);
      return;
    }
    throw new Error(`${name}: expected permission-denied, got ${errorText(error)}`);
  }
  throw new Error(`${name}: expected permission-denied but the call succeeded`);
}

async function main(): Promise<void> {
  process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE_HOST;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_HOST;
  process.env.GCLOUD_PROJECT = PROJECT_ID;
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = PROJECT_ID;
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = "demo-api-key";
  process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN = "localhost";
  process.env.NEXT_PUBLIC_FIREBASE_APP_ID = "1:0:web:demo";

  const adminApp = adminAppModule.initializeApp({ projectId: PROJECT_ID }, "firestore-rules-tests");
  const adminDb = adminFirestoreModule.getFirestore(adminApp);
  const AdminTimestamp = adminFirestoreModule.Timestamp;

  const firebaseModule = await import("../src/lib/firebase");
  const shares = await import("../src/lib/firestore/shares");

  const { app, db, auth } = firebaseModule;
  firestore.connectFirestoreEmulator(db, "127.0.0.1", 8080);
  authModule.connectAuthEmulator(auth, `http://${AUTH_HOST}`, { disableWarnings: true });

  async function createAccount(email: string, verified: boolean): Promise<TestUser> {
    let credential;
    try {
      credential = await authModule.createUserWithEmailAndPassword(auth, email, PASSWORD);
    } catch (error) {
      if (codeOf(error) !== "auth/email-already-in-use") throw error;
      credential = await authModule.signInWithEmailAndPassword(auth, email, PASSWORD);
    }
    const uid = credential.user.uid;
    const response = await fetch(
      `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts:update`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer owner",
        },
        body: JSON.stringify({ localId: uid, emailVerified: verified }),
      },
    );
    if (!response.ok) {
      throw new Error(`Auth emulator update failed (${response.status}): ${await response.text()}`);
    }
    await authModule.signOut(auth);
    return { uid, email };
  }

  async function signIn(user: TestUser): Promise<void> {
    if (auth.currentUser) await authModule.signOut(auth);
    await authModule.signInWithEmailAndPassword(auth, user.email, PASSWORD);
  }

  async function signOut(): Promise<void> {
    if (auth.currentUser) await authModule.signOut(auth);
  }

  const owner = await createAccount("owner@example.com", true);
  const person = await createAccount("person@example.com", true);
  const admin = await createAccount("admin@example.com", true);
  const stranger = await createAccount("stranger@example.com", true);
  const unverified = await createAccount("unverified@example.com", false);

  await Promise.all([
    adminDb.doc(`users/${owner.uid}`).set({ email: owner.email, role: "student", status: "active" }),
    adminDb.doc(`users/${admin.uid}`).set({ email: admin.email, role: "admin", status: "active" }),
  ]);

  async function seedPlaylist(playlistId: string, videoId: string, title: string): Promise<void> {
    const batch = adminDb.batch();
    batch.set(adminDb.doc(`users/${owner.uid}/personalPlaylists/${playlistId}`), {
      ownerId: owner.uid,
      title,
      createdAt: AdminTimestamp.now(),
      updatedAt: AdminTimestamp.now(),
    });
    batch.set(adminDb.doc(`users/${owner.uid}/personalPlaylists/${playlistId}/videos/${videoId}`), {
      ownerId: owner.uid,
      playlistId,
      title: `${title} video`,
      videoUrl: `https://example.com/${videoId}`,
      platform: "youtube",
      order: 0,
      createdAt: AdminTimestamp.now(),
      updatedAt: AdminTimestamp.now(),
    });
    await batch.commit();
  }

  function targetFor(playlistId: string, videoId: string, title: string): ShareTarget {
    return {
      ownerUid: owner.uid,
      ownerName: "Owner A",
      ownerEmail: owner.email,
      entityType: "playlist",
      entityId: playlistId,
      playlistId,
      title,
      description: `${title} description`,
      thumbnailUrl: null,
      categoryName: "Science",
      videoUrl: null,
      platform: null,
      videos: [
        {
          id: videoId,
          title: `${title} video`,
          videoUrl: `https://example.com/${videoId}`,
          thumbnailUrl: null,
          durationSeconds: 60,
          platform: "youtube",
          categoryName: "Science",
        },
      ],
    };
  }

  const readShare = (token: string) => firestore.getDocFromServer(firestore.doc(db, "shares", token));
  const readRecipient = (token: string, email: string) => firestore.getDocFromServer(
    firestore.doc(db, "shares", token, "recipients", email),
  );

  // ── Link share created through the real data function ────────────────
  await seedPlaylist("playlist-link", "video-link", "Link Playlist");
  const linkTarget = targetFor("playlist-link", "video-link", "Link Playlist");
  await signIn(owner);
  const linkShare = await shares.enableLink(linkTarget);
  if (!linkShare.linkEnabled) throw new Error("enableLink did not turn the link on");
  if (linkShare.id.length !== 32) throw new Error(`unexpected token length ${linkShare.id.length}`);
  if (linkShare.ownerName !== "Owner A") throw new Error(`unexpected ownerName ${linkShare.ownerName}`);

  await expectAllowed("link live: owner reads share", async () => {
    const snap = await readShare(linkShare.id);
    if (!snap.exists()) throw new Error("share document missing");
  });
  await expectAllowed("link live: owner lists own shares", async () => {
    const owned = await shares.listMyShares(owner.uid);
    if (!owned.some((entry) => entry.id === linkShare.id)) throw new Error("share not in listMyShares");
  });

  await signOut();
  await expectAllowed("link live: signed-out reads share", async () => {
    const snap = await readShare(linkShare.id);
    if (!snap.exists()) throw new Error("share document missing");
  });
  await expectDenied("link live: signed-out lists shares", () => firestore.getDocsFromServer(
    firestore.query(firestore.collection(db, "shares"), firestore.limit(10)),
  ));

  await signIn(stranger);
  await expectAllowed("link live: signed-in stranger reads share", () => readShare(linkShare.id));
  await expectDenied("link live: stranger lists owner's shares", () => firestore.getDocsFromServer(
    firestore.query(
      firestore.collection(db, "shares"),
      firestore.where("ownerUid", "==", owner.uid),
      firestore.limit(10),
    ),
  ));

  await signIn(admin);
  await expectAllowed("link live: admin reads share (as anyone with link)", () => readShare(linkShare.id));

  await signIn(owner);
  await shares.setLinkExpiry(linkShare, "1h");
  await expectAllowed("link live with future expiry: signed-out reads", async () => {
    await signOut();
    const snap = await readShare(linkShare.id);
    if (!snap.exists()) throw new Error("share document missing");
  });

  await adminDb.doc(`shares/${linkShare.id}`).update({
    linkExpiresAt: AdminTimestamp.fromDate(new Date(Date.now() - 60_000)),
  });
  await signOut();
  await expectDenied("link expired: signed-out denied", () => readShare(linkShare.id));
  await signIn(stranger);
  await expectDenied("link expired: stranger denied", () => readShare(linkShare.id));
  await signIn(admin);
  await expectDenied("link expired: admin denied", () => readShare(linkShare.id));
  await signIn(owner);
  await expectAllowed("link expired: owner still reads", async () => {
    const snap = await readShare(linkShare.id);
    if (!snap.exists()) throw new Error("share document missing");
  });
  const disabled = await shares.disableLink({ ...linkShare, linkEnabled: true });
  if (disabled !== null) throw new Error("disableLink without recipients should delete the share");
  await signOut();
  await expectDenied("link turned off (share deleted): signed-out denied", () => readShare(linkShare.id));

  // ── Person share created through the real data functions ─────────────
  await seedPlaylist("playlist-person", "video-person", "Person Playlist");
  const personTarget = targetFor("playlist-person", "video-person", "Person Playlist");
  await signIn(owner);
  const personShare = await shares.addPerson(personTarget, "Person@Example.com");
  if (personShare.peopleCount !== 1) throw new Error(`unexpected peopleCount ${personShare.peopleCount}`);
  const personShareAgain = await shares.addPerson(personTarget, "unverified@example.com");
  if (personShareAgain.id !== personShare.id) throw new Error("addPerson did not reuse the existing share");
  if (personShareAgain.peopleCount !== 2) throw new Error("addPerson did not increment peopleCount");

  await expectAllowed("person share: owner reads share", () => readShare(personShare.id));
  await expectAllowed("person share: owner lists recipients", async () => {
    const recipients = await shares.listShareRecipients(personShare.id);
    if (recipients.length !== 2) throw new Error(`expected 2 recipients, got ${recipients.length}`);
  });

  await signOut();
  await expectDenied("person share: signed-out denied", () => readShare(personShare.id));
  await signIn(stranger);
  await expectDenied("person share: non-recipient stranger denied", () => readShare(personShare.id));
  await signIn(admin);
  await expectDenied("person share: admin denied", () => readShare(personShare.id));
  await expectDenied("person share: admin cannot read recipient list", () => shares.listShareRecipients(personShare.id));
  await expectDenied("personal playlist: admin denied owner playlist", () => firestore.getDocFromServer(
    firestore.doc(db, `users/${owner.uid}/personalPlaylists/playlist-person`),
  ));

  await signIn(person);
  await expectAllowed("person share: verified recipient reads share", () => readShare(personShare.id));
  await expectAllowed("person share: recipient reads own recipient doc", async () => {
    const snap = await readRecipient(personShare.id, person.email);
    if (!snap.exists()) throw new Error("recipient document missing");
  });
  await expectAllowed("person share: recipient lists shared-with-me", async () => {
    const items = await shares.listSharedWithMe(person.email);
    if (!items.some((item) => item.share.id === personShare.id)) throw new Error("share not in listSharedWithMe");
  });
  await expectAllowed("person share: recipient runs own collection-group query", () => firestore.getDocsFromServer(
    firestore.query(
      firestore.collectionGroup(db, "recipients"),
      firestore.where("email", "==", person.email),
      firestore.limit(50),
    ),
  ));
  await expectDenied("person share: recipient collection-group query for another email denied", () => firestore.getDocsFromServer(
    firestore.query(
      firestore.collectionGroup(db, "recipients"),
      firestore.where("email", "==", unverified.email),
      firestore.limit(50),
    ),
  ));
  await expectDenied("person share: recipient cannot read other recipient doc", () => readRecipient(personShare.id, unverified.email));
  await expectDenied("person share: recipient cannot list recipients", () => shares.listShareRecipients(personShare.id));

  await expectAllowed("person share: recipient accepts through respond()", async () => {
    await shares.respond(personShare, "accepted");
  });
  await expectDenied("person share: recipient cannot edit share content", () => firestore.updateDoc(
    firestore.doc(db, "shares", personShare.id),
    { title: "Hacked" },
  ));
  await expectDenied("person share: recipient cannot edit own email", () => firestore.updateDoc(
    firestore.doc(db, "shares", personShare.id, "recipients", person.email),
    { email: "hacker@example.com" },
  ));
  await expectDenied("person share: recipient cannot change another person's status", () => firestore.updateDoc(
    firestore.doc(db, "shares", personShare.id, "recipients", unverified.email),
    { status: "accepted" },
  ));
  await expectDenied("person share: recipient cannot delete the share", () => firestore.deleteDoc(
    firestore.doc(db, "shares", personShare.id),
  ));
  await expectDenied("person share: recipient cannot create another recipient", () => firestore.setDoc(
    firestore.doc(db, "shares", personShare.id, "recipients", "other@example.com"),
    {
      email: "other@example.com",
      ownerUid: owner.uid,
      token: personShare.id,
      entityType: "playlist",
      status: "pending",
      addedAt: firestore.serverTimestamp(),
    },
  ));

  await signIn(unverified);
  await expectDenied("person share: unverified recipient denied share", () => readShare(personShare.id));
  await expectDenied("person share: unverified recipient denied own recipient doc", () => readRecipient(personShare.id, unverified.email));
  await expectDenied("person share: unverified recipient denied shared-with-me query", () => shares.listSharedWithMe(unverified.email));

  await signIn(owner);
  await expectAllowed("person share: owner sees accepted status", async () => {
    const recipients = await shares.listShareRecipients(personShare.id);
    const accepted = recipients.find((entry) => entry.email === person.email);
    if (!accepted || accepted.status !== "accepted") throw new Error("accepted status not visible to owner");
  });
  const afterRemove = await shares.removePerson(personShareAgain, person.email);
  if (!afterRemove || afterRemove.peopleCount !== 1) throw new Error("removePerson did not update peopleCount");

  await signIn(person);
  await expectDenied("person share: removed person denied share", () => readShare(personShare.id));
  await expectDenied("person share: removed person denied own recipient doc", () => readRecipient(personShare.id, person.email));
  await expectAllowed("person share: removed person list is empty", async () => {
    const items = await shares.listSharedWithMe(person.email);
    if (items.length !== 0) throw new Error("removed share still listed");
  });

  await signIn(owner);
  await shares.cancelShare(afterRemove);
  await signIn(unverified);
  await expectDenied("person share cancelled: remaining recipient denied", () => readShare(personShare.id));
  await expectDenied("person share cancelled: recipient doc deleted", () => readRecipient(personShare.id, unverified.email));

  // ── Turning the link off while a person remains moves to a new token ──
  await seedPlaylist("playlist-move", "video-move", "Move Token Playlist");
  const moveTarget = targetFor("playlist-move", "video-move", "Move Token Playlist");
  await signIn(owner);
  const beforeLink = await shares.addPerson(moveTarget, person.email);
  const withLink = await shares.enableLink(moveTarget);
  if (withLink.id !== beforeLink.id) throw new Error("enableLink should reuse the existing person share");
  await signOut();
  await expectAllowed("link+person: signed-out reads live link", () => readShare(withLink.id));

  await signIn(owner);
  const moved = await shares.disableLink(withLink);
  if (!moved) throw new Error("disableLink should keep a share while people remain");
  if (moved.id === withLink.id) throw new Error("disableLink must mint a new token when people remain");
  await signOut();
  await expectDenied("disableLink moved token: old link denied signed-out", () => readShare(withLink.id));
  await signIn(person);
  await expectAllowed("disableLink moved token: person still reads new token", () => readShare(moved.id));
  await expectDenied("disableLink moved token: old token denied person", () => readShare(withLink.id));

  console.log(`\n${passed} Firestore emulator rule checks passed.`);

  await signOut();
  await firestore.terminate(db);
  await deleteApp(app);
  await adminAppModule.deleteApp(adminApp);
}

main().catch((error: unknown) => {
  console.error("Firestore emulator rules tests failed:");
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
