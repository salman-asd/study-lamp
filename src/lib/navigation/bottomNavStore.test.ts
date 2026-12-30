import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  UNPUBLISH_GRACE_MS,
  getBottomNavSnapshot,
  hideBottomNavImmediately,
  publishBottomNavState,
  resetBottomNavStore,
  setBottomNavElement,
  subscribeBottomNav,
  unpublishBottomNavState,
} from "./bottomNavStore";

describe("bottomNavStore", () => {
  afterEach(() => {
    resetBottomNavStore();
  });

  it("prevents an unmounting page cleanup from hiding a bar claimed by the new page", async () => {
    const oldOwner = Symbol("old-page");
    const newOwner = Symbol("new-page");
    const openOld = () => undefined;
    const openNew = () => undefined;

    publishBottomNavState(oldOwner, {
      visible: true,
      hidden: false,
      menuAttention: false,
      openMenu: openOld,
    });
    assert.equal(getBottomNavSnapshot().visible, true);

    // New page mounts and claims ownership before old page's cleanup runs.
    publishBottomNavState(newOwner, {
      visible: true,
      hidden: false,
      menuAttention: true,
      openMenu: openNew,
    });
    unpublishBottomNavState(oldOwner);

    await new Promise((resolve) => setTimeout(resolve, UNPUBLISH_GRACE_MS + 40));
    const snap = getBottomNavSnapshot();
    assert.equal(snap.visible, true);
    assert.equal(snap.menuAttention, true);
    assert.equal(snap.openMenu, openNew);
  });

  it("keeps the bar visible during the 300ms grace window and hides if no new page publishes", async () => {
    const owner = Symbol("page");
    publishBottomNavState(owner, {
      visible: true,
      hidden: false,
      menuAttention: false,
      openMenu: () => undefined,
    });

    unpublishBottomNavState(owner);
    assert.equal(getBottomNavSnapshot().visible, true);

    await new Promise((resolve) => setTimeout(resolve, UNPUBLISH_GRACE_MS + 40));
    assert.equal(getBottomNavSnapshot().visible, false);
  });

  it("hides immediately on signed-out/public routes and notifies subscribers on navElement changes", () => {
    const owner = Symbol("page");
    let notifications = 0;
    const unsubscribe = subscribeBottomNav(() => {
      notifications += 1;
    });

    publishBottomNavState(owner, {
      visible: true,
      hidden: false,
      menuAttention: false,
      openMenu: () => undefined,
    });
    assert.equal(notifications, 1);

    const fakeEl = { id: "nav" } as unknown as HTMLElement;
    setBottomNavElement(fakeEl);
    assert.equal(getBottomNavSnapshot().navElement, fakeEl);
    assert.equal(notifications, 2);

    hideBottomNavImmediately();
    assert.equal(getBottomNavSnapshot().visible, false);
    assert.equal(notifications, 3);
    unsubscribe();
  });
});
