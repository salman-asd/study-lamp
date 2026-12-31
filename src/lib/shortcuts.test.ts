import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_SHORTCUTS, DISPLAY_ONLY_SHORTCUTS, IDLE_SEQUENCE, SEQUENCE_TIMEOUT_MS, SHORTCUTS, clampSeek, clampVolume,
  filterShortcutRows, findDuplicateBindings, formatSeekFlash, formatSpeedFlash, groupShortcuts, helpRows,
  isActivatableTarget, isTypingTarget, keyCaps, normalizeKey, resolveKey, seekToFraction, stepSpeed,
  type ShortcutDef,
} from "./shortcuts";
import { getActivePlayer, registerPlayer, type PlayerController } from "./playerControl";

const all = () => true;

describe("normalizeKey", () => {
  it("lowercases letters and names special keys", () => {
    assert.equal(normalizeKey({ key: "K" }), "k");
    assert.equal(normalizeKey({ key: " " }), "space");
    assert.equal(normalizeKey({ key: "ArrowLeft" }), "left");
    assert.equal(normalizeKey({ key: "Escape" }), "escape");
  });
  it("adds shift for letters and named keys, not for symbols", () => {
    assert.equal(normalizeKey({ key: "N", shiftKey: true }), "shift+n");
    assert.equal(normalizeKey({ key: "ArrowUp", shiftKey: true }), "shift+up");
    assert.equal(normalizeKey({ key: "?", shiftKey: true }), "?");
    assert.equal(normalizeKey({ key: "<", shiftKey: true }), "<");
  });
  it("never claims Ctrl, Cmd or Alt combos and ignores bare modifiers", () => {
    assert.equal(normalizeKey({ key: "s", ctrlKey: true }), null);
    assert.equal(normalizeKey({ key: "k", metaKey: true }), null);
    assert.equal(normalizeKey({ key: "ArrowLeft", altKey: true }), null);
    assert.equal(normalizeKey({ key: "Shift", shiftKey: true }), null);
    assert.equal(normalizeKey({ key: "F5" }), null);
  });
  it("uses the physical key for letters on a non-Latin layout", () => {
    assert.equal(normalizeKey({ key: "ক", code: "KeyK" }), "k");
    assert.equal(normalizeKey({ key: "ক", code: "Comma" }), null);
  });
  it("keeps digits", () => {
    assert.equal(normalizeKey({ key: "5" }), "5");
  });
});

describe("target checks", () => {
  it("detects typing targets", () => {
    assert.equal(isTypingTarget({ tagName: "INPUT", isContentEditable: false }), true);
    assert.equal(isTypingTarget({ tagName: "TEXTAREA", isContentEditable: false }), true);
    assert.equal(isTypingTarget({ tagName: "DIV", isContentEditable: true }), true);
    assert.equal(isTypingTarget({ tagName: "DIV", isContentEditable: false, role: "textbox" }), true);
    assert.equal(isTypingTarget({ tagName: "BUTTON", isContentEditable: false }), false);
    assert.equal(isTypingTarget({ tagName: "VIDEO", isContentEditable: false }), false);
    assert.equal(isTypingTarget(null), false);
  });
  it("detects controls where Space means press", () => {
    assert.equal(isActivatableTarget({ tagName: "BUTTON", isContentEditable: false }), true);
    assert.equal(isActivatableTarget({ tagName: "DIV", isContentEditable: false, role: "tab" }), true);
    assert.equal(isActivatableTarget({ tagName: "VIDEO", isContentEditable: false }), false);
    assert.equal(isActivatableTarget({ tagName: "BODY", isContentEditable: false }), false);
  });
});

describe("SHORTCUTS registry", () => {
  it("has no binding used by two different shortcuts", () => {
    assert.deepEqual(findDuplicateBindings(), []);
  });
  it("has unique ids", () => {
    const ids = SHORTCUTS.map((def) => def.id);
    assert.equal(new Set(ids).size, ids.length);
  });
  it("has ten digit jumps from 0 to 9", () => {
    const jumps = SHORTCUTS.filter((def) => def.id.startsWith("player.percent"));
    assert.deepEqual(jumps.map((def) => def.arg), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
  it("keeps every sequence to two keys and never takes Ctrl/Alt", () => {
    for (const def of SHORTCUTS) {
      for (const binding of def.bindings) {
        assert.ok(binding.length === 1 || binding.length === 2, def.id);
        for (const token of binding) assert.ok(!/ctrl|alt|meta/.test(token), def.id);
      }
    }
  });
  it("never takes plain Arrow Up / Down (they scroll the page)", () => {
    for (const def of SHORTCUTS) for (const b of def.bindings) assert.ok(!b.includes("up") && !b.includes("down"), def.id);
  });
  it("gives every nav shortcut a route", () => {
    for (const def of SHORTCUTS.filter((d) => d.id.startsWith("nav."))) assert.ok(def.href?.startsWith("/"), def.id);
  });
  it("groups and collapses the digits for the help dialog", () => {
    assert.ok(groupShortcuts().length >= 4);
    const rows = helpRows();
    assert.equal(rows.filter((row) => row.id.startsWith("player.percent")).length, 1);
  });
  it("renders key caps", () => {
    assert.deepEqual(keyCaps("shift+n"), ["Shift", "N"]);
    assert.deepEqual(keyCaps("left"), ["←"]);
    assert.deepEqual(keyCaps("space"), ["Space"]);
    assert.deepEqual(keyCaps("?"), ["?"]);
  });
  it("bookmarks a moment with b and opens Saved with g then b (v13.2)", () => {
    const bookmark = SHORTCUTS.find((def) => def.id === "player.bookmark");
    assert.deepEqual(bookmark?.bindings, [["b"]]);
    assert.equal(bookmark?.scope, "player");
    assert.equal(resolveKey("b", IDLE_SEQUENCE, 0, all).def?.id, "player.bookmark");
    const navSaved = SHORTCUTS.find((def) => def.id === "nav.b");
    assert.equal(navSaved?.href, "/bookmarks");
    const first = resolveKey("g", IDLE_SEQUENCE, 1000, all);
    assert.equal(first.waiting, true);
    assert.equal(resolveKey("b", first.state, 1100, all).def?.id, "nav.b");
  });
});

describe("display-only shortcut rows", () => {
  it("are shown in help but never resolve as global keys", () => {
    const helpIds = new Set(helpRows().map((def) => def.id));
    for (const def of DISPLAY_ONLY_SHORTCUTS) {
      assert.ok(helpIds.has(def.id), def.id);
      assert.equal(SHORTCUTS.some((item) => item.id === def.id), false, def.id);
      for (const binding of def.bindings) {
        assert.equal(resolveKey(binding[0], IDLE_SEQUENCE, 0, all, [def]).def, null, def.id);
        const resolved = resolveKey(binding[0], IDLE_SEQUENCE, 0, all, ALL_SHORTCUTS);
        assert.notEqual(resolved.def?.id, def.id);
      }
    }
  });
  it("adds Layout and Note groups to the help dialog", () => {
    const groups = groupShortcuts(helpRows()).map((entry) => entry.group);
    assert.ok(groups.includes("Layout"));
    assert.ok(groups.includes("Note"));
    assert.ok(helpRows().some((def) => def.id === "layout.notesList"));
  });
});

describe("filterShortcutRows", () => {
  const rows = helpRows();
  it("matches by action name, case-insensitive", () => {
    const matches = filterShortcutRows(rows, "HOME");
    assert.ok(matches.some((def) => def.id === "nav.d"));
  });
  it("matches by key name, including sequences and modifiers", () => {
    assert.ok(filterShortcutRows(rows, "g d").some((def) => def.id === "nav.d"));
    const ctrl = filterShortcutRows(rows, "ctrl");
    assert.ok(ctrl.some((def) => def.id === "layout.appSidebar"));
    assert.ok(ctrl.some((def) => def.id === "note.bold"));
    assert.ok(filterShortcutRows(rows, "shift").some((def) => def.id === "layout.notesList"));
  });
  it("matches by group", () => {
    const layout = filterShortcutRows(rows, "layout");
    assert.ok(layout.length > 0);
    assert.ok(layout.every((def) => def.group === "Layout"));
  });
  it("returns no rows when nothing matches", () => {
    assert.deepEqual(filterShortcutRows(rows, "zzzz-no-such-shortcut"), []);
  });
  it("returns every row for an empty or blank query", () => {
    assert.equal(filterShortcutRows(rows, "").length, rows.length);
    assert.equal(filterShortcutRows(rows, "   ").length, rows.length);
  });
});

describe("resolveKey", () => {
  it("matches single keys and alternatives", () => {
    assert.equal(resolveKey("k", IDLE_SEQUENCE, 0, all).def?.id, "player.togglePlay");
    assert.equal(resolveKey("space", IDLE_SEQUENCE, 0, all).def?.id, "player.togglePlay");
    assert.equal(resolveKey("[", IDLE_SEQUENCE, 0, all).def?.id, "player.speedDown");
    assert.equal(resolveKey("shift+n", IDLE_SEQUENCE, 0, all).def?.id, "video.next");
  });
  it("fires a two-key sequence inside the time limit", () => {
    const first = resolveKey("g", IDLE_SEQUENCE, 1000, all);
    assert.equal(first.def, null);
    assert.equal(first.waiting, true);
    const second = resolveKey("d", first.state, 1000 + SEQUENCE_TIMEOUT_MS - 1, all);
    assert.equal(second.def?.id, "nav.d");
    assert.deepEqual(second.state, IDLE_SEQUENCE);
  });
  it("does not fire a sequence after the time limit", () => {
    const first = resolveKey("g", IDLE_SEQUENCE, 1000, all);
    const late = resolveKey("d", first.state, 1000 + SEQUENCE_TIMEOUT_MS + 1, all);
    assert.equal(late.def, null);
  });
  it("lets the second key of a sequence win over a single-key shortcut", () => {
    const first = resolveKey("g", IDLE_SEQUENCE, 0, all);
    assert.equal(resolveKey("l", first.state, 10, all).def?.id, "nav.l");
    assert.equal(resolveKey("l", IDLE_SEQUENCE, 10, all).def?.id, "player.forward10");
  });
  it("resets on an unknown second key", () => {
    const first = resolveKey("g", IDLE_SEQUENCE, 0, all);
    const result = resolveKey("z", first.state, 10, all);
    assert.equal(result.def, null);
    assert.deepEqual(result.state, IDLE_SEQUENCE);
  });
  it("ignores shortcuts that are not available (keeps normal browser behaviour)", () => {
    const noPlayer = (def: ShortcutDef) => def.scope !== "player";
    assert.equal(resolveKey("space", IDLE_SEQUENCE, 0, noPlayer).def, null);
    assert.equal(resolveKey("a", IDLE_SEQUENCE, 0, noPlayer).def?.id, "app.addVideo");
  });
  it("ignores unknown keys", () => {
    assert.equal(resolveKey("q", IDLE_SEQUENCE, 0, all).def, null);
    assert.equal(resolveKey("q", IDLE_SEQUENCE, 0, all).waiting, false);
  });
});

describe("player math", () => {
  it("clamps seeking to the video", () => {
    assert.equal(clampSeek(5, -10, 100), 0);
    assert.equal(clampSeek(50, 10, 100), 60);
    assert.equal(clampSeek(99, 10, 100), 99.5);
    assert.equal(clampSeek(10, 10, 0), 20);
    assert.equal(clampSeek(NaN, 5, 100), 5);
  });
  it("jumps to a fraction without reaching the very end", () => {
    assert.equal(seekToFraction(0, 200), 0);
    assert.equal(seekToFraction(0.5, 200), 100);
    assert.ok(seekToFraction(1, 200) < 200);
    assert.equal(seekToFraction(0.5, 0), 0);
  });
  it("clamps volume", () => {
    assert.equal(clampVolume(98, 5), 100);
    assert.equal(clampVolume(3, -5), 0);
    assert.equal(clampVolume(50, 5), 55);
  });
  it("steps speed through the list and stops at the ends", () => {
    assert.equal(stepSpeed(1, 1), 1.25);
    assert.equal(stepSpeed(1, -1), 0.75);
    assert.equal(stepSpeed(2, 1), 2);
    assert.equal(stepSpeed(0.25, -1), 0.25);
    assert.equal(stepSpeed(1.1, 1, [0.5, 1, 1.5, 2]), 1.5);
    assert.equal(stepSpeed(1, 1, []), 1);
  });
  it("formats the on-screen hints", () => {
    assert.equal(formatSeekFlash(10), "+10s");
    assert.equal(formatSeekFlash(-5), "−5s");
    assert.equal(formatSpeedFlash(1.5), "1.5x");
    assert.equal(formatSpeedFlash(1), "1x");
  });
});

describe("playerControl registry", () => {
  const fake = (): PlayerController => ({
    togglePlay() {}, seekBy() {}, seekToFraction() {}, changeVolume() {}, toggleMute() {}, toggleFullscreen() {}, changeSpeed() {},
  });
  it("targets the most recent player and falls back when it unmounts", () => {
    assert.equal(getActivePlayer(), null);
    const a = fake();
    const b = fake();
    const offA = registerPlayer(a);
    const offB = registerPlayer(b);
    assert.equal(getActivePlayer(), b);
    offB();
    assert.equal(getActivePlayer(), a);
    offA();
    assert.equal(getActivePlayer(), null);
  });
  it("unregistering twice is harmless", () => {
    const off = registerPlayer(fake());
    off();
    off();
    assert.equal(getActivePlayer(), null);
  });
});
