import type { RequestItem, UserProfile } from '../types';

export const USER_PROFILE_CACHE_TTL_MS = 2 * 60 * 1000;
export const REQUEST_DOC_CACHE_TTL_MS = 90 * 1000;

interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
}

const userProfileCache = new Map<string, CacheEntry<UserProfile>>();
const adminStatusCache = new Map<string, boolean>();
const requestDocCache = new Map<string, CacheEntry<RequestItem>>();
const resetCallbacks = new Set<() => void>();

export function registerCacheResetter(cb: () => void): void {
  resetCallbacks.add(cb);
}

export function getCachedUserProfile(uid: string, allowStale = false): UserProfile | null {
  const entry = userProfileCache.get(uid);
  if (!entry) return null;
  if (!allowStale && Date.now() - entry.fetchedAt > USER_PROFILE_CACHE_TTL_MS) {
    return null;
  }
  return entry.data;
}

export function setCachedUserProfile(profile: UserProfile): void {
  userProfileCache.set(profile.uid, {
    data: profile,
    fetchedAt: Date.now(),
  });
}

export function patchCachedUserProfile(uid: string, partial: Partial<UserProfile>): void {
  const existing = userProfileCache.get(uid);
  if (!existing) return;
  userProfileCache.set(uid, {
    data: { ...existing.data, ...partial },
    fetchedAt: Date.now(),
  });
}

export function getCachedAdminStatus(uid: string): boolean | undefined {
  return adminStatusCache.get(uid);
}

export function setCachedAdminStatus(uid: string, isAdmin: boolean): void {
  adminStatusCache.set(uid, isAdmin);
}

export function getCachedRequest(requestId: string, allowStale = false): RequestItem | null {
  const entry = requestDocCache.get(requestId);
  if (!entry) return null;
  if (!allowStale && Date.now() - entry.fetchedAt > REQUEST_DOC_CACHE_TTL_MS) {
    return null;
  }
  return entry.data;
}

export function setCachedRequest(item: RequestItem): void {
  requestDocCache.set(item.id, {
    data: item,
    fetchedAt: Date.now(),
  });
}

export function setCachedRequests(items: RequestItem[]): void {
  const now = Date.now();
  for (const item of items) {
    requestDocCache.set(item.id, {
      data: item,
      fetchedAt: now,
    });
  }
}

export function patchCachedRequest(
  requestId: string,
  partial: Partial<RequestItem>
): RequestItem | null {
  const existing = requestDocCache.get(requestId);
  if (!existing) return null;
  const updated: RequestItem = { ...existing.data, ...partial };
  requestDocCache.set(requestId, {
    data: updated,
    fetchedAt: Date.now(),
  });
  return updated;
}

export function clearAllFirestoreCaches(): void {
  userProfileCache.clear();
  adminStatusCache.clear();
  requestDocCache.clear();
  resetCallbacks.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore individual reset errors
    }
  });
}
