# v16 verification fixes (on top of dev 1b53a39)
Offline: open note no longer overwritten/duplicated by background sender (open-note lock); older draft set aside before typing; own unconfirmed saves recognised; slow saves no longer cause false conflicts; draft deleted only after server shows same text; refresh of offline copies uses updatedAt + 15 min throttle.
Sharing: owner can reopen/update/stop a share; email recipients get key via private/key and a Notes tab on Shared; strict firestore.rules (validated fields, get/list split, key only for owner/verified recipient); public page rewritten (SharedNoteView), media share page restored; share pages excluded from SW cache, noindex + no-referrer headers.
Other: insert-plus button follows visualViewport. Tests added/updated. Deploy firestore.rules.
Not done: Firestore emulator rules tests (emulator download blocked), real-device checks, npm run build.
