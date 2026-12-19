/**
 * Copies legacy video bookmarks (users/{uid}/bookmarks/{videoId}/items/{id})
 * to the flat collection (users/{uid}/videoBookmarks/{id}) — v13.2 BK3.
 *
 *   npx tsx scripts/migrate-bookmarks.ts            # dry run (default): counts only, writes nothing
 *   npx tsx scripts/migrate-bookmarks.ts --apply    # writes videoBookmarks/{same id}, skips ids that already exist
 *   npx tsx scripts/migrate-bookmarks.ts --delete-old   # deletes the legacy items (only after the owner checked)
 *
 * Needs the FIREBASE_* admin variables (same as scripts/reencrypt.ts). The script
 * never deletes anything unless --delete-old is passed, and it is safe to run
 * --apply twice (same ids are skipped). Output is counts only: never labels.
 */
import { adminDb } from "../src/lib/server/firebase-admin";

const MAX_SECONDS = 86400 * 2;
const LABEL_MAX = 200;

interface LegacyItem {
  uid: string;
  videoId: string;
  id: string;
  seconds: number;
  label: string;
  createdAt: unknown;
}

interface Counts {
  scanned: number;
  toCopy: number;
  skippedExisting: number;
  skippedInvalid: number;
  written: number;
  oldDeleted: number;
}

function toSeconds(item: FirebaseFirestore.DocumentData): number {
  const raw = item.seconds ?? item.timestampSeconds;
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_SECONDS, Math.max(0, Math.round(value)));
}

function toLabel(item: FirebaseFirestore.DocumentData): string {
  const raw = item.label;
  return typeof raw === "string" ? raw.trim().slice(0, LABEL_MAX) : "";
}

async function main() {
  const flags = process.argv.slice(2);
  const known = new Set(["--apply", "--dry-run", "--delete-old"]);
  const unknown = flags.filter((flag) => !known.has(flag));
  if (unknown.length > 0) throw new Error(`Unknown option(s): ${unknown.join(", ")}. Use --apply to write; the default is a dry run.`);
  if (flags.includes("--apply") && flags.includes("--dry-run")) throw new Error("Use either --apply or --dry-run, not both.");
  const apply = flags.includes("--apply") || flags.includes("--delete-old");
  const deleteOld = flags.includes("--delete-old");
  if (deleteOld && !flags.includes("--apply")) {
    console.log("Note: --delete-old implies --apply (the copy must exist before the old items go).");
  }

  console.log(apply ? "Mode: APPLY (will write)." : "Mode: DRY RUN (no writes). Pass --apply to write.");

  const counts: Counts = { scanned: 0, toCopy: 0, skippedExisting: 0, skippedInvalid: 0, written: 0, oldDeleted: 0 };
  const userRefs = await adminDb.collection("users").listDocuments();

  for (const userRef of userRefs) {
    const uid = userRef.id;
    const bookmarkRoot = userRef.collection("bookmarks");
    const videoSnap = await bookmarkRoot.get();
    if (videoSnap.empty) continue;

    for (const videoDoc of videoSnap.docs) {
      const videoId = videoDoc.id;
      const itemsSnap = await videoDoc.ref.collection("items").get();
      for (const itemDoc of itemsSnap.docs) {
        counts.scanned += 1;
        const item = itemDoc.data();
        const legacyVideoId = typeof item.videoId === "string" && item.videoId ? item.videoId : videoId;
        const seconds = toSeconds(item);
        if (!legacyVideoId) {
          counts.skippedInvalid += 1;
          continue;
        }

        const targetRef = userRef.collection("videoBookmarks").doc(itemDoc.id);
        const existing = await targetRef.get();
        if (existing.exists) {
          counts.skippedExisting += 1;
          if (deleteOld && apply) {
            await itemDoc.ref.delete();
            counts.oldDeleted += 1;
          }
          continue;
        }

        const legacy: LegacyItem = { uid, videoId: legacyVideoId, id: itemDoc.id, seconds, label: toLabel(item), createdAt: item.createdAt };
        counts.toCopy += 1;
        if (!apply) continue;

        await targetRef.set({
          videoId: legacy.videoId,
          playlistId: null,
          seconds: legacy.seconds,
          label: legacy.label,
          createdAt: item.createdAt ?? null,
          updatedAt: new Date(),
          migratedFrom: "bookmarks",
        });
        counts.written += 1;

        if (deleteOld) {
          await itemDoc.ref.delete();
          counts.oldDeleted += 1;
        }
      }
    }
  }

  console.log(`Scanned: ${counts.scanned} legacy item(s).`);
  console.log(`To copy: ${counts.toCopy}; already in videoBookmarks (skipped): ${counts.skippedExisting}; invalid (skipped): ${counts.skippedInvalid}.`);
  if (apply) console.log(`Written: ${counts.written}. Old items deleted: ${counts.oldDeleted}.`);
  if (!apply) console.log(`Dry run: nothing was written. Re-run with --apply to copy.`);
  if (apply && !deleteOld) console.log("Old bookmarks were kept. Re-run with --delete-old after you have checked the new list.");
}

main().catch((error: unknown) => {
  console.error("Bookmark migration failed.", error instanceof Error ? error.message : "Unknown error.");
  process.exitCode = 1;
});
