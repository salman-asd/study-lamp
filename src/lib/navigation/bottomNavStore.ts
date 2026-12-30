"use client";

import * as React from "react";

export const UNPUBLISH_GRACE_MS = 300;

export interface BottomNavState {
  visible: boolean;
  hidden: boolean;
  menuAttention: boolean;
  openMenu: () => void;
  navElement: HTMLElement | null;
}

export interface BottomNavPublishInput {
  visible: boolean;
  hidden: boolean;
  menuAttention: boolean;
  openMenu: () => void;
}

const NOOP = () => undefined;

const INITIAL_STATE: BottomNavState = {
  visible: false,
  hidden: false,
  menuAttention: false,
  openMenu: NOOP,
  navElement: null,
};

let state: BottomNavState = INITIAL_STATE;
let activeOwner: symbol | null = null;
let unpublishTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function clearUnpublishTimer() {
  if (unpublishTimer !== null) {
    clearTimeout(unpublishTimer);
    unpublishTimer = null;
  }
}

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function setState(next: BottomNavState) {
  if (
    state.visible === next.visible &&
    state.hidden === next.hidden &&
    state.menuAttention === next.menuAttention &&
    state.openMenu === next.openMenu &&
    state.navElement === next.navElement
  ) {
    return;
  }
  state = next;
  emit();
}

export function subscribeBottomNav(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getBottomNavSnapshot(): BottomNavState {
  return state;
}

export function getBottomNavServerSnapshot(): BottomNavState {
  return INITIAL_STATE;
}

/**
 * Publishes AppShell's bottom bar visibility and chrome callbacks for the
 * persistent root-layout bar, claiming ownership with `ownerToken`.
 */
export function publishBottomNavState(
  ownerToken: symbol,
  next: BottomNavPublishInput,
): void {
  clearUnpublishTimer();
  activeOwner = ownerToken;
  setState({
    visible: next.visible,
    hidden: next.hidden,
    menuAttention: next.menuAttention,
    openMenu: next.openMenu,
    navElement: state.navElement,
  });
}

/**
 * Releases ownership when an AppShell unmounts. If no new AppShell claims
 * ownership within `UNPUBLISH_GRACE_MS`, the bar hides.
 */
export function unpublishBottomNavState(ownerToken: symbol): void {
  if (activeOwner !== ownerToken) return;
  activeOwner = null;
  clearUnpublishTimer();
  unpublishTimer = setTimeout(() => {
    unpublishTimer = null;
    if (activeOwner !== null) return;
    setState({
      ...state,
      visible: false,
      hidden: false,
      menuAttention: false,
      openMenu: NOOP,
    });
  }, UNPUBLISH_GRACE_MS);
}

/** Immediately hides the bar on signed-out or public routes. */
export function hideBottomNavImmediately(): void {
  clearUnpublishTimer();
  activeOwner = null;
  setState({
    ...state,
    visible: false,
    hidden: false,
    menuAttention: false,
    openMenu: NOOP,
  });
}

/** Publishes the persistent `<nav>` DOM element back to AppShell for auto-hide. */
export function setBottomNavElement(element: HTMLElement | null): void {
  if (state.navElement === element) return;
  setState({
    ...state,
    navElement: element,
  });
}

export function useBottomNavState(): BottomNavState {
  return React.useSyncExternalStore(
    subscribeBottomNav,
    getBottomNavSnapshot,
    getBottomNavServerSnapshot,
  );
}

/** Test-only helper to reset module-level store state. */
export function resetBottomNavStore(): void {
  clearUnpublishTimer();
  activeOwner = null;
  state = INITIAL_STATE;
  listeners.clear();
}
