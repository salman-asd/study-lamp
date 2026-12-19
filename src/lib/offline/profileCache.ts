import type { UserProfile } from "@/types";

export interface CachedProfile {
  uid: string;
  role: UserProfile["role"];
  status: UserProfile["status"];
  displayName: string;
  interests: UserProfile["interests"];
  onboardingCompleted: boolean;
  cachedAt: number;
}

const KEY_PREFIX = "sl.profile.";
const LAST_UID_KEY = "sl.lastUid";

export function cacheUserProfile(profile: UserProfile): void {
  if (typeof window === "undefined") return;
  try {
    // Deliberately excludes email (B13 / privacy).
    const payload: CachedProfile = {
      uid: profile.uid,
      role: profile.role,
      status: profile.status,
      displayName: profile.displayName || "Student",
      interests: Array.isArray(profile.interests) ? profile.interests : [],
      onboardingCompleted: Boolean(profile.onboardingCompletedAt),
      cachedAt: Date.now(),
    };
    window.localStorage.setItem(`${KEY_PREFIX}${profile.uid}`, JSON.stringify(payload));
    window.localStorage.setItem(LAST_UID_KEY, profile.uid);
  } catch {
    // Storage unavailable or full.
  }
}

export function readCachedUserProfile(uid: string): CachedProfile | null {
  if (typeof window === "undefined" || !uid) return null;
  try {
    const raw = window.localStorage.getItem(`${KEY_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedProfile>;
    if (parsed.uid !== uid) return null;
    return {
      uid,
      role: parsed.role === "admin" ? "admin" : "student",
      status: parsed.status === "disabled" ? "disabled" : "active",
      displayName: typeof parsed.displayName === "string" ? parsed.displayName : "Student",
      interests: Array.isArray(parsed.interests) ? parsed.interests : [],
      onboardingCompleted: Boolean(parsed.onboardingCompleted),
      cachedAt: typeof parsed.cachedAt === "number" ? parsed.cachedAt : 0,
    };
  } catch {
    return null;
  }
}

export function clearCachedUserProfile(uid?: string): void {
  if (typeof window === "undefined") return;
  try {
    if (uid) {
      window.localStorage.removeItem(`${KEY_PREFIX}${uid}`);
      return;
    }
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(KEY_PREFIX)) keys.push(k);
    }
    for (const k of keys) window.localStorage.removeItem(k);
  } catch {
    // Ignore storage errors.
  }
}

export function getLastSignedInUid(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(LAST_UID_KEY);
  } catch {
    return null;
  }
}

export function setLastSignedInUid(uid: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (uid) window.localStorage.setItem(LAST_UID_KEY, uid);
    else window.localStorage.removeItem(LAST_UID_KEY);
  } catch {
    // Ignore.
  }
}

/**
 * Security invariant (O3): a cached profile may NEVER grant admin access.
 * Role-gated pages remain blocked until the live server profile loads.
 */
export function isAdminFromProfile(params: {
  profile: { role?: string } | null;
  profileFromCache: boolean;
}): boolean {
  if (!params.profile || params.profileFromCache) return false;
  return params.profile.role === "admin";
}
