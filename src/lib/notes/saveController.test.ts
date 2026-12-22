import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { NoteHoldError, createSaveController, type SaveStatus } from "./saveController";

function fakeClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { id: number; at: number; fn: () => void }>();
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

  return {
    now: () => now,
    setTimer(fn: () => void, ms: number) {
      const id = nextId++;
      timers.set(id, { id, at: now + ms, fn });
      return id;
    },
    clearTimer(handle: unknown) {
      timers.delete(handle as number);
    },
    async advance(ms: number) {
      now += ms;
      for (;;) {
        const due = [...timers.values()].filter((timer) => timer.at <= now).sort((a, b) => a.at - b.at);
        if (due.length === 0) break;
        for (const timer of due) {
          timers.delete(timer.id);
          timer.fn();
          await tick();
        }
      }
      await tick();
    },
    pending: () => timers.size,
  };
}

function harness(options: { online?: boolean } = {}) {
  const clock = fakeClock();
  const writes: Array<{ value: string; rev: number }> = [];
  const drafts: Array<{ value: string; baseRev: number }> = [];
  const statuses: SaveStatus[] = [];
  let online = options.online ?? true;
  let fail: Error | null = null;
  let clearCount = 0;
  let hangWrite: Promise<{ rev: number }> | null = null;

  const controller = createSaveController<string>(
    {
      write: async (value, expectedRev) => {
        if (hangWrite) {
          writes.push({ value, rev: expectedRev });
          return hangWrite;
        }
        if (fail) throw fail;
        writes.push({ value, rev: expectedRev });
        return { rev: expectedRev + 1 };
      },
      saveDraft: async (value, baseRev) => {
        drafts.push({ value, baseRev });
      },
      clearDraft: async () => {
        clearCount += 1;
      },
      isOnline: () => online,
      onStatus: (status) => statuses.push(status),
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    },
    { value: "start", rev: 0 }
  );

  return {
    clock,
    writes,
    drafts,
    statuses,
    controller,
    clears: () => clearCount,
    setOnline(value: boolean) {
      online = value;
    },
    setFailure(error: Error | null) {
      fail = error;
    },
    setHangingWrite() {
      hangWrite = new Promise<{ rev: number }>(() => {});
    },
  };
}

describe("note save controller", () => {
  it("debounces a change and writes once", async () => {
    const h = harness();
    h.controller.change("next");
    await h.clock.advance(1_999);
    assert.equal(h.writes.length, 0);
    await h.clock.advance(1);
    assert.deepEqual(h.writes, [{ value: "next", rev: 0 }]);
    assert.equal(h.controller.rev(), 1);
    assert.equal(h.controller.hasUnsaved(), false);
    assert.ok(h.statuses.includes("dirty"));
    assert.equal(h.statuses.at(-1), "saved");
  });

  it("does not write when the value is unchanged", async () => {
    const h = harness();
    h.controller.change("start");
    await h.clock.advance(10_000);
    assert.equal(h.writes.length, 0);
    assert.equal(h.statuses.at(-1), "saved");
  });

  it("keeps at least ten seconds between writes", async () => {
    const h = harness();
    h.controller.change("one");
    await h.clock.advance(2_000);
    assert.equal(h.writes.length, 1);
    h.controller.change("two");
    await h.clock.advance(9_999);
    assert.equal(h.writes.length, 1);
    await h.clock.advance(1);
    assert.equal(h.writes.length, 2);
    assert.deepEqual(h.writes[1], { value: "two", rev: 1 });
  });

  it("stops after a conflict and resumes only after reset", async () => {
    const h = harness();
    h.setFailure(Object.assign(new Error("stale"), { name: "NoteConflictError" }));
    h.controller.change("mine");
    await h.clock.advance(2_000);
    assert.equal(h.statuses.at(-1), "conflict");
    h.setFailure(null);
    h.controller.change("mine again");
    await h.clock.advance(120_000);
    assert.equal(h.writes.length, 0);
    h.controller.reset({ value: "theirs", rev: 7 });
    h.controller.change("mine after reset");
    await h.clock.advance(2_000);
    assert.deepEqual(h.writes[0], { value: "mine after reset", rev: 7 });
  });

  it("holds for a storage decision without retrying", async () => {
    const h = harness();
    h.setFailure(new NoteHoldError());
    h.controller.change("large");
    await h.clock.advance(2_000);
    assert.equal(h.statuses.at(-1), "local-only");
    await h.clock.advance(120_000);
    assert.equal(h.writes.length, 0);
    h.setFailure(null);
    h.controller.setLocalOnly(false);
    await h.clock.advance(0);
    assert.deepEqual(h.writes[0], { value: "large", rev: 0 });
  });

  it("waits for the network", async () => {
    const h = harness({ online: false });
    h.controller.change("offline text");
    await h.clock.advance(2_000);
    assert.equal(h.statuses.at(-1), "offline");
    assert.equal(h.writes.length, 0);
    h.setOnline(true);
    await h.clock.advance(5_000);
    assert.deepEqual(h.writes[0], { value: "offline text", rev: 0 });
  });

  it("backs off after a failed write", async () => {
    const h = harness();
    h.setFailure(new Error("network"));
    h.controller.change("value");
    await h.clock.advance(2_000);
    assert.equal(h.statuses.at(-1), "error");
    await h.clock.advance(3_999);
    assert.equal(h.writes.length, 0);
    h.setFailure(null);
    await h.clock.advance(1);
    assert.deepEqual(h.writes[0], { value: "value", rev: 0 });
  });

  it("dispose keeps the draft even before the draft timer fires, then flushes", async () => {
    const h = harness();
    h.controller.change("unsaved");
    await h.controller.dispose();
    assert.deepEqual(h.drafts, [{ value: "unsaved", baseRev: 0 }]);
    assert.deepEqual(h.writes, [{ value: "unsaved", rev: 0 }]);
  });

  it("keeps the draft with its server base revision and reports on-device when a save never resolves", async () => {
    const h = harness();
    h.setHangingWrite();
    h.controller.change("offline text");
    await h.clock.advance(2_000);
    assert.equal(h.statuses.at(-1), "saving");
    await h.clock.advance(5_000);
    assert.equal(h.statuses.at(-1), "device");
    assert.ok(h.drafts.some((draft) => draft.value === "offline text" && draft.baseRev === 0));
    assert.equal(h.clears(), 0);
    // A second write must not start while the first is still running: a slow save
    // would otherwise be mistaken for a change from another device.
    await h.clock.advance(30_000);
    assert.equal(h.writes.length, 1);
    assert.equal(h.statuses.at(-1), "device");
  });

  it("starts a new write after a hanging one is abandoned, from the confirmed revision", async () => {
    const h = harness();
    h.setHangingWrite();
    h.controller.change("offline text");
    await h.clock.advance(7_000);
    for (let i = 0; i < 16; i++) await h.clock.advance(5_000);
    assert.equal(h.writes.length, 2);
    assert.equal(h.writes[1].rev, 0);
  });

  it("keeps the draft when a queued local write is not confirmed by the server yet", async () => {
    const clock = fakeClock();
    const drafts: Array<{ value: string; baseRev: number }> = [];
    const statuses: SaveStatus[] = [];
    let clears = 0;
    const controller = createSaveController<string>(
      {
        write: async (_value, expectedRev) => ({ rev: expectedRev + 1, confirmed: false }),
        saveDraft: async (value, baseRev) => {
          drafts.push({ value, baseRev });
        },
        clearDraft: async () => {
          clears += 1;
        },
        isOnline: () => true,
        onStatus: (status) => statuses.push(status),
        now: clock.now,
        setTimer: clock.setTimer,
        clearTimer: clock.clearTimer,
      },
      { value: "start", rev: 3 },
    );
    controller.change("queued");
    await clock.advance(2_000);
    assert.equal(statuses.at(-1), "device");
    assert.equal(clears, 0);
    assert.ok(drafts.some((draft) => draft.value === "queued" && draft.baseRev === 3));
  });
});
