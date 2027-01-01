import {
  collection,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  updateDoc,
  where,
  type DocumentSnapshot,
  type QueryConstraint,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  REQUEST_STATUSES,
  type ArtworkFile,
  type CharacterGender,
  type ReferenceImage,
  type RequestItem,
  type RequestStatus,
  type UserProfile,
} from '../types';
import { MAX_CHARACTER_NAME_LEN, MAX_DETAILS_LEN, MAX_REFERENCE_IMAGES } from '../utils/validation';
import {
  getCachedRequest,
  getCachedUserProfile,
  patchCachedRequest,
  patchCachedUserProfile,
  registerCacheResetter,
  setCachedRequest,
  setCachedRequests,
  setCachedUserProfile,
} from './firestoreCache';

export { getCachedRequest, getCachedUserProfile, setCachedUserProfile } from './firestoreCache';

export const USER_PAGE_SIZE = 10;
export const ADMIN_REQUEST_PAGE_SIZE = 15;
export const ADMIN_USER_PAGE_SIZE = 15;

export type AdminStatusCounts = Record<'전체' | RequestStatus, number>;

export interface PageResult<T> {
  items: T[];
  lastDoc: DocumentSnapshot | null;
  hasMore: boolean;
}

interface CacheEntry<T> {
  value: T;
  fetchedAt: number;
}

const PAGE_CACHE_TTL_MS = 60 * 1000;
const COUNT_CACHE_TTL_MS = 2 * 60 * 1000;
const ADMIN_COUNTS_CACHE_TTL_MS = 90 * 1000;
const SEARCH_CACHE_TTL_MS = 30 * 1000;

// In-flight promise deduplication maps
const inflightRequestGets = new Map<string, Promise<RequestItem | null>>();
const inflightUserProfileGets = new Map<string, Promise<UserProfile | null>>();
const inflightUserPages = new Map<string, Promise<PageResult<RequestItem>>>();
const inflightUserCompletedCounts = new Map<string, Promise<number>>();
let inflightAdminCounts: Promise<AdminStatusCounts> | null = null;
const inflightAdminUsersPages = new Map<string, Promise<PageResult<UserProfile>>>();

// List / aggregate caches
const userPageCache = new Map<string, CacheEntry<PageResult<RequestItem>>>();
const userCompletedCountCache = new Map<string, CacheEntry<number>>();
let adminCountsCache: CacheEntry<AdminStatusCounts> | null = null;
const adminUsersPageCache = new Map<string, CacheEntry<PageResult<UserProfile>>>();
const adminRequestSearchCache = new Map<string, CacheEntry<PageResult<RequestItem>>>();
const adminUserSearchCache = new Map<string, CacheEntry<PageResult<UserProfile>>>();
const adminLatestPageCache = new Map<string, CacheEntry<PageResult<RequestItem>>>();

// Ref-counted listener hubs (deduplicate concurrent listeners, always unsubscribe when refCount === 0)
interface ListenerHub<T> {
  unsub: Unsubscribe;
  subscribers: Set<{ onData: (data: T) => void; onError: (err: unknown) => void }>;
  hasValue: boolean;
  lastValue: T | undefined;
}

const profileListeners = new Map<string, ListenerHub<UserProfile | null>>();
const requestDetailListeners = new Map<string, ListenerHub<RequestItem | null>>();
const adminLatestListeners = new Map<string, ListenerHub<PageResult<RequestItem>>>();

function clearServiceCaches(): void {
  userPageCache.clear();
  userCompletedCountCache.clear();
  adminCountsCache = null;
  adminUsersPageCache.clear();
  adminRequestSearchCache.clear();
  adminUserSearchCache.clear();
  adminLatestPageCache.clear();
  inflightRequestGets.clear();
  inflightUserProfileGets.clear();
  inflightUserPages.clear();
  inflightUserCompletedCounts.clear();
  inflightAdminCounts = null;
  inflightAdminUsersPages.clear();

  // Safely tear down any lingering hubs on logout
  profileListeners.forEach((hub) => hub.unsub());
  profileListeners.clear();
  requestDetailListeners.forEach((hub) => hub.unsub());
  requestDetailListeners.clear();
  adminLatestListeners.forEach((hub) => hub.unsub());
  adminLatestListeners.clear();
}

registerCacheResetter(clearServiceCaches);

function isFresh<T>(entry: CacheEntry<T> | null | undefined, ttlMs: number): entry is CacheEntry<T> {
  return Boolean(entry && Date.now() - entry.fetchedAt <= ttlMs);
}

function isCompletedStatus(status: RequestStatus): boolean {
  return status === '완성' || status === '전달 완료';
}

function invalidateUserRequestCaches(uid: string): void {
  const prefix = `${uid}:`;
  for (const key of Array.from(userPageCache.keys())) {
    if (key.startsWith(prefix)) {
      userPageCache.delete(key);
    }
  }
}

function patchRequestInUserPageCaches(updated: RequestItem, prevStatus?: RequestStatus): void {
  const prefix = `${updated.userId}:`;
  for (const [key, entry] of Array.from(userPageCache.entries())) {
    if (!key.startsWith(prefix)) continue;
    const parts = key.split(':');
    const filter = parts[1];
    const items = entry.value.items;
    const idx = items.findIndex((item) => item.id === updated.id);

    if (idx >= 0) {
      if (filter !== '전체' && updated.status !== filter) {
        userPageCache.set(key, {
          value: {
            ...entry.value,
            items: items.filter((item) => item.id !== updated.id),
          },
          fetchedAt: entry.fetchedAt,
        });
      } else {
        const nextItems = [...items];
        nextItems[idx] = updated;
        userPageCache.set(key, {
          value: { ...entry.value, items: nextItems },
          fetchedAt: entry.fetchedAt,
        });
      }
    } else if (filter !== '전체' && updated.status === filter && prevStatus && prevStatus !== filter) {
      // Status moved into a filtered tab; invalidate that tab so next visit fetches accurately
      userPageCache.delete(key);
    }
  }
}

function patchRequestInAdminLatestCaches(updated: RequestItem): void {
  for (const [key, entry] of Array.from(adminLatestPageCache.entries())) {
    const filter = key.split(':')[0];
    const items = entry.value.items;
    const idx = items.findIndex((item) => item.id === updated.id);
    if (idx >= 0) {
      if (filter !== '전체' && updated.status !== filter) {
        adminLatestPageCache.set(key, {
          value: {
            ...entry.value,
            items: items.filter((item) => item.id !== updated.id),
          },
          fetchedAt: entry.fetchedAt,
        });
      } else {
        const nextItems = [...items];
        nextItems[idx] = updated;
        adminLatestPageCache.set(key, {
          value: { ...entry.value, items: nextItems },
          fetchedAt: entry.fetchedAt,
        });
      }
    }
  }
}

export function getCachedAdminStatusCounts(): AdminStatusCounts | null {
  return isFresh(adminCountsCache, ADMIN_COUNTS_CACHE_TTL_MS) ? adminCountsCache.value : null;
}

export function getCachedAdminLatestPage(
  statusFilter: '전체' | RequestStatus,
  pageSize = ADMIN_REQUEST_PAGE_SIZE
): PageResult<RequestItem> | null {
  const entry = adminLatestPageCache.get(`${statusFilter}:${pageSize}`);
  return isFresh(entry, PAGE_CACHE_TTL_MS) ? entry.value : null;
}

export function adjustAdminStatusCounts(
  prevStatus: RequestStatus,
  nextStatus: RequestStatus
): AdminStatusCounts | null {
  if (!adminCountsCache || prevStatus === nextStatus) {
    return adminCountsCache?.value ?? null;
  }
  const next: AdminStatusCounts = {
    ...adminCountsCache.value,
    [prevStatus]: Math.max(0, adminCountsCache.value[prevStatus] - 1),
    [nextStatus]: adminCountsCache.value[nextStatus] + 1,
  };
  adminCountsCache = {
    value: next,
    fetchedAt: adminCountsCache.fetchedAt,
  };
  return next;
}

export function bumpAdminStatusCounts(statuses: RequestStatus[]): AdminStatusCounts | null {
  if (!adminCountsCache || statuses.length === 0) {
    return adminCountsCache?.value ?? null;
  }
  const next: AdminStatusCounts = { ...adminCountsCache.value };
  for (const status of statuses) {
    next.전체 += 1;
    next[status] += 1;
  }
  adminCountsCache = {
    value: next,
    fetchedAt: adminCountsCache.fetchedAt,
  };
  return next;
}

export function generateRequestId(): string {
  return doc(collection(db, 'requests')).id;
}

export async function createRequestWithTransaction(params: {
  requestId: string;
  userId: string;
  username: string;
  characterName: string;
  gender: CharacterGender;
  referenceImages: ReferenceImage[];
  importantDetails: string;
  additionalNotes: string;
}): Promise<{ requestId: string; requestNumber: number; userSequence: number }> {
  const userRef = doc(db, 'users', params.userId);
  const counterRef = doc(db, 'meta', 'counters');
  const requestRef = doc(db, 'requests', params.requestId);

  const sanitizedName = params.characterName.trim().slice(0, MAX_CHARACTER_NAME_LEN);
  const sanitizedImportant = params.importantDetails.trim().slice(0, MAX_DETAILS_LEN);
  const sanitizedNotes = params.additionalNotes.trim().slice(0, MAX_DETAILS_LEN);
  const boundedImages = params.referenceImages.slice(0, MAX_REFERENCE_IMAGES);

  try {
    const result = await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) {
        throw new Error('사용자 정보를 찾을 수 없어요. 다시 로그인해 주세요.');
      }
      const counterSnap = await tx.get(counterRef);

      const prevUserCount = Number(userSnap.data().requestCount ?? 0);
      const nextUserSeq = prevUserCount + 1;

      const prevGlobal = counterSnap.exists()
        ? Number(counterSnap.data().nextRequestNumber ?? 0)
        : 0;
      const nextGlobal = prevGlobal + 1;

      if (!counterSnap.exists()) {
        tx.set(counterRef, {
          nextRequestNumber: 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(counterRef, {
          nextRequestNumber: nextGlobal,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(requestRef, {
        requestNumber: nextGlobal,
        userId: params.userId,
        username: userSnap.data().username,
        userSequence: nextUserSeq,
        characterName: sanitizedName,
        gender: params.gender,
        referenceImages: boundedImages,
        importantDetails: sanitizedImportant,
        additionalNotes: sanitizedNotes,
        status: '접수 완료',
        isLocked: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        startedAt: null,
        artwork: null,
      });

      tx.update(userRef, {
        requestCount: nextUserSeq,
        lastRequestId: params.requestId,
        lastRequestAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return {
        requestId: params.requestId,
        requestNumber: nextGlobal,
        userSequence: nextUserSeq,
      };
    });

    // Keep local caches fresh without triggering unnecessary refetches
    patchCachedUserProfile(params.userId, {
      requestCount: result.userSequence,
      lastRequestId: params.requestId,
    });
    invalidateUserRequestCaches(params.userId);
    bumpAdminStatusCounts(['접수 완료']);
    adminUsersPageCache.clear();
    adminLatestPageCache.clear();

    return result;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `requests/${params.requestId}`);
  }
}

export async function updateRequestByOwner(params: {
  requestId: string;
  characterName: string;
  gender?: CharacterGender;
  referenceImages: ReferenceImage[];
  importantDetails: string;
  additionalNotes: string;
  maxImages?: number;
}): Promise<void> {
  const requestRef = doc(db, 'requests', params.requestId);
  const cap = params.maxImages ?? MAX_REFERENCE_IMAGES;
  const sanitizedName = params.characterName.trim().slice(0, MAX_CHARACTER_NAME_LEN);
  const sanitizedImages = params.referenceImages.slice(0, cap);
  const sanitizedImportant = params.importantDetails.trim().slice(0, MAX_DETAILS_LEN);
  const sanitizedNotes = params.additionalNotes.trim().slice(0, MAX_DETAILS_LEN);

  const payload: Record<string, unknown> = {
    characterName: sanitizedName,
    referenceImages: sanitizedImages,
    importantDetails: sanitizedImportant,
    additionalNotes: sanitizedNotes,
    updatedAt: serverTimestamp(),
  };
  if (params.gender) {
    payload.gender = params.gender;
  }
  try {
    await updateDoc(requestRef, payload);
    const patched = patchCachedRequest(params.requestId, {
      characterName: sanitizedName,
      referenceImages: sanitizedImages,
      importantDetails: sanitizedImportant,
      additionalNotes: sanitizedNotes,
      ...(params.gender ? { gender: params.gender } : {}),
    });
    if (patched) {
      patchRequestInUserPageCaches(patched);
      patchRequestInAdminLatestCaches(patched);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `requests/${params.requestId}`);
  }
}

export async function updateRequestStatusByAdmin(
  requestItem: RequestItem,
  nextStatus: RequestStatus
): Promise<{ isLocked: boolean }> {
  const requestRef = doc(db, 'requests', requestItem.id);
  const prevStatus = requestItem.status;
  const shouldLock = nextStatus === '작업 중' || nextStatus === '완성' || nextStatus === '전달 완료';
  const payload: Record<string, unknown> = {
    status: nextStatus,
    isLocked: shouldLock,
    updatedAt: serverTimestamp(),
  };
  if (shouldLock && !requestItem.startedAt) {
    payload.startedAt = serverTimestamp();
  }
  try {
    await updateDoc(requestRef, payload);
    const updated: RequestItem = {
      ...requestItem,
      status: nextStatus,
      isLocked: shouldLock,
    };
    setCachedRequest(updated);
    patchRequestInUserPageCaches(updated, prevStatus);
    patchRequestInAdminLatestCaches(updated);
    adjustAdminStatusCounts(prevStatus, nextStatus);
    if (isCompletedStatus(prevStatus) !== isCompletedStatus(nextStatus)) {
      userCompletedCountCache.delete(requestItem.userId);
    }
    return { isLocked: shouldLock };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `requests/${requestItem.id}`);
  }
}

export async function saveArtworkByAdmin(
  requestItem: RequestItem,
  artworkMeta: Omit<ArtworkFile, 'uploadedAt'>
): Promise<void> {
  const requestRef = doc(db, 'requests', requestItem.id);
  const prevStatus = requestItem.status;
  const payload: Record<string, unknown> = {
    artwork: {
      ...artworkMeta,
      uploadedAt: serverTimestamp(),
    },
    status: '완성',
    isLocked: true,
    updatedAt: serverTimestamp(),
  };
  if (!requestItem.startedAt) {
    payload.startedAt = serverTimestamp();
  }
  try {
    await updateDoc(requestRef, payload);
    const updated: RequestItem = {
      ...requestItem,
      status: '완성',
      isLocked: true,
      artwork: {
        ...artworkMeta,
        uploadedAt: requestItem.artwork?.uploadedAt ?? null,
      },
    };
    setCachedRequest(updated);
    patchRequestInUserPageCaches(updated, prevStatus);
    patchRequestInAdminLatestCaches(updated);
    adjustAdminStatusCounts(prevStatus, '완성');
    if (!isCompletedStatus(prevStatus)) {
      userCompletedCountCache.delete(requestItem.userId);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `requests/${requestItem.id}`);
  }
}

/**
 * Paginated one-time fetch for a user's own requests with TTL cache & cross-page reuse.
 * Home (pageSize=3, '전체') reuses MyRequests page-1 cache (pageSize=10, '전체') with 0 extra reads.
 */
export async function fetchUserRequestsPage(
  uid: string,
  pageSize = USER_PAGE_SIZE,
  cursor: DocumentSnapshot | null = null,
  statusFilter: '전체' | RequestStatus = '전체',
  options?: { forceRefresh?: boolean }
): Promise<PageResult<RequestItem>> {
  const isFirstPage = cursor === null;
  const cacheKey = `${uid}:${statusFilter}:${pageSize}`;

  if (isFirstPage && !options?.forceRefresh) {
    const exact = userPageCache.get(cacheKey);
    if (isFresh(exact, PAGE_CACHE_TTL_MS)) {
      return exact.value;
    }
    // Reuse MyRequests full page-1 cache for smaller Home preview
    if (statusFilter === '전체' && pageSize < USER_PAGE_SIZE) {
      const larger = userPageCache.get(`${uid}:전체:${USER_PAGE_SIZE}`);
      if (isFresh(larger, PAGE_CACHE_TTL_MS)) {
        return {
          items: larger.value.items.slice(0, pageSize),
          lastDoc: larger.value.lastDoc,
          hasMore: larger.value.items.length > pageSize || larger.value.hasMore,
        };
      }
    }
    const inflight = inflightUserPages.get(cacheKey);
    if (inflight) return inflight;
  }

  const runFetch = async (): Promise<PageResult<RequestItem>> => {
    const baseConstraints: QueryConstraint[] = [
      where('userId', '==', uid),
      ...(statusFilter !== '전체' ? [where('status', '==', statusFilter)] : []),
    ];

    try {
      const q = query(
        collection(db, 'requests'),
        ...baseConstraints,
        orderBy('requestNumber', 'desc'),
        orderBy(documentId(), 'desc'),
        ...(cursor ? [startAfter(cursor)] : []),
        limit(pageSize + 1)
      );
      const snap = await getDocs(q);
      const hasMore = snap.docs.length > pageSize;
      const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
      const items = docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<RequestItem, 'id'>),
      }));
      setCachedRequests(items);
      const result: PageResult<RequestItem> = {
        items,
        lastDoc: docs.length ? docs[docs.length - 1] : cursor,
        hasMore,
      };
      if (isFirstPage) {
        userPageCache.set(cacheKey, { value: result, fetchedAt: Date.now() });
      }
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('failed-precondition') || msg.includes('requires an index')) {
        const fallbackQ = query(
          collection(db, 'requests'),
          where('userId', '==', uid),
          limit(Math.max(pageSize, 20))
        );
        const snap = await getDocs(fallbackQ);
        const all = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<RequestItem, 'id'>) }))
          .filter((r) => statusFilter === '전체' || r.status === statusFilter)
          .sort((a, b) => (b.requestNumber ?? 0) - (a.requestNumber ?? 0));
        setCachedRequests(all);
        const result: PageResult<RequestItem> = {
          items: all.slice(0, pageSize),
          lastDoc: null,
          hasMore: false,
        };
        if (isFirstPage) {
          userPageCache.set(cacheKey, { value: result, fetchedAt: Date.now() });
        }
        return result;
      }
      handleFirestoreError(err, OperationType.LIST, 'requests');
    }
  };

  if (!isFirstPage) {
    return runFetch();
  }

  const promise = runFetch().finally(() => {
    inflightUserPages.delete(cacheKey);
  });
  inflightUserPages.set(cacheKey, promise);
  return promise;
}

export async function fetchUserCompletedCount(
  uid: string,
  options?: { forceRefresh?: boolean }
): Promise<number> {
  if (!options?.forceRefresh) {
    const cached = userCompletedCountCache.get(uid);
    if (isFresh(cached, COUNT_CACHE_TTL_MS)) {
      return cached.value;
    }
    const inflight = inflightUserCompletedCounts.get(uid);
    if (inflight) return inflight;
  }

  const promise = (async () => {
    try {
      const [doneSnap, deliveredSnap] = await Promise.all([
        getCountFromServer(
          query(collection(db, 'requests'), where('userId', '==', uid), where('status', '==', '완성'))
        ),
        getCountFromServer(
          query(collection(db, 'requests'), where('userId', '==', uid), where('status', '==', '전달 완료'))
        ),
      ]);
      const total = doneSnap.data().count + deliveredSnap.data().count;
      userCompletedCountCache.set(uid, { value: total, fetchedAt: Date.now() });
      return total;
    } catch {
      return 0;
    }
  })().finally(() => {
    inflightUserCompletedCounts.delete(uid);
  });

  inflightUserCompletedCounts.set(uid, promise);
  return promise;
}

/**
 * Shared ref-counted listener for a single user profile document.
 * Guarantees at most 1 active onSnapshot per uid and unsubscribes immediately when unused.
 */
export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const subscriber = { onData, onError };
  let hub = profileListeners.get(uid);

  if (!hub) {
    const subscribers = new Set<typeof subscriber>();
    const newHub: ListenerHub<UserProfile | null> = {
      unsub: () => undefined,
      subscribers,
      hasValue: false,
      lastValue: undefined,
    };

    const cached = getCachedUserProfile(uid);
    if (cached) {
      newHub.hasValue = true;
      newHub.lastValue = cached;
    }

    newHub.unsub = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        const prof = snap.exists() ? (snap.data() as UserProfile) : null;
        if (prof) {
          setCachedUserProfile(prof);
        }
        newHub.hasValue = true;
        newHub.lastValue = prof;
        subscribers.forEach((s) => s.onData(prof));
      },
      (err) => {
        subscribers.forEach((s) => s.onError(err));
      }
    );

    hub = newHub;
    profileListeners.set(uid, newHub);
  }

  hub.subscribers.add(subscriber);
  if (hub.hasValue) {
    onData(hub.lastValue ?? null);
  }

  return () => {
    const active = profileListeners.get(uid);
    if (!active) return;
    active.subscribers.delete(subscriber);
    if (active.subscribers.size === 0) {
      active.unsub();
      profileListeners.delete(uid);
    }
  };
}

/**
 * Single-document ref-counted live subscription for Detail pages.
 * Delivers cached doc immediately for instant render, shares 1 active listener,
 * and unsubscribes cleanly when leaving the page.
 */
export function subscribeRequestDetail(
  requestId: string,
  onData: (item: RequestItem | null) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const subscriber = { onData, onError };
  let hub = requestDetailListeners.get(requestId);

  if (!hub) {
    const subscribers = new Set<typeof subscriber>();
    const newHub: ListenerHub<RequestItem | null> = {
      unsub: () => undefined,
      subscribers,
      hasValue: false,
      lastValue: undefined,
    };

    const cached = getCachedRequest(requestId);
    if (cached) {
      newHub.hasValue = true;
      newHub.lastValue = cached;
    }

    newHub.unsub = onSnapshot(
      doc(db, 'requests', requestId),
      (snap) => {
        const nextItem: RequestItem | null = snap.exists()
          ? { id: snap.id, ...(snap.data() as Omit<RequestItem, 'id'>) }
          : null;
        if (nextItem) {
          const prev = getCachedRequest(requestId, true);
          setCachedRequest(nextItem);
          patchRequestInUserPageCaches(nextItem, prev?.status);
          patchRequestInAdminLatestCaches(nextItem);
          if (prev && isCompletedStatus(prev.status) !== isCompletedStatus(nextItem.status)) {
            userCompletedCountCache.delete(nextItem.userId);
          }
        }
        newHub.hasValue = true;
        newHub.lastValue = nextItem;
        subscribers.forEach((s) => s.onData(nextItem));
      },
      (err) => {
        subscribers.forEach((s) => s.onError(err));
      }
    );

    hub = newHub;
    requestDetailListeners.set(requestId, newHub);
  }

  hub.subscribers.add(subscriber);
  if (hub.hasValue) {
    onData(hub.lastValue ?? null);
  }

  return () => {
    const active = requestDetailListeners.get(requestId);
    if (!active) return;
    active.subscribers.delete(subscriber);
    if (active.subscribers.size === 0) {
      active.unsub();
      requestDetailListeners.delete(requestId);
    }
  };
}

export async function getRequestOnce(
  requestId: string,
  options?: { forceRefresh?: boolean }
): Promise<RequestItem | null> {
  if (!options?.forceRefresh) {
    const cached = getCachedRequest(requestId);
    if (cached) return cached;
    const inflight = inflightRequestGets.get(requestId);
    if (inflight) return inflight;
  }

  const promise = (async () => {
    try {
      const snap = await getDoc(doc(db, 'requests', requestId));
      if (!snap.exists()) return null;
      const item: RequestItem = { id: snap.id, ...(snap.data() as Omit<RequestItem, 'id'>) };
      setCachedRequest(item);
      return item;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `requests/${requestId}`);
    }
  })().finally(() => {
    inflightRequestGets.delete(requestId);
  });

  inflightRequestGets.set(requestId, promise);
  return promise;
}

export async function getUserProfileOnce(
  uid: string,
  options?: { forceRefresh?: boolean }
): Promise<UserProfile | null> {
  if (!options?.forceRefresh) {
    const cached = getCachedUserProfile(uid);
    if (cached) return cached;
    const inflight = inflightUserProfileGets.get(uid);
    if (inflight) return inflight;
  }

  const promise = (async () => {
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      if (!snap.exists()) return null;
      const prof = snap.data() as UserProfile;
      setCachedUserProfile(prof);
      return prof;
    } catch {
      return null;
    }
  })().finally(() => {
    inflightUserProfileGets.delete(uid);
  });

  inflightUserProfileGets.set(uid, promise);
  return promise;
}

/**
 * Server-side aggregate counts for Admin Dashboard.
 * Runs 5 status queries (computes '전체' from their sum, saving 1 count read per refresh)
 * and caches results for 90s so returning from detail/applicants pages costs 0 reads.
 */
export async function fetchAdminStatusCounts(
  options?: { forceRefresh?: boolean }
): Promise<AdminStatusCounts> {
  if (!options?.forceRefresh) {
    if (isFresh(adminCountsCache, ADMIN_COUNTS_CACHE_TTL_MS)) {
      return adminCountsCache.value;
    }
    if (inflightAdminCounts) {
      return inflightAdminCounts;
    }
  }

  const promise = (async () => {
    const requestsCol = collection(db, 'requests');
    const results = await Promise.all(
      REQUEST_STATUSES.map((st) =>
        getCountFromServer(query(requestsCol, where('status', '==', st)))
      )
    );

    const statusValues = results.map((r) => r.data().count);
    const total = statusValues.reduce((sum, v) => sum + v, 0);

    const counts: AdminStatusCounts = {
      전체: total,
      '접수 완료': statusValues[0],
      '작업 대기': statusValues[1],
      '작업 중': statusValues[2],
      완성: statusValues[3],
      '전달 완료': statusValues[4],
    };
    adminCountsCache = { value: counts, fetchedAt: Date.now() };
    return counts;
  })().finally(() => {
    inflightAdminCounts = null;
  });

  inflightAdminCounts = promise;
  return promise;
}

/**
 * Paginated one-time fetch for Admin Dashboard requests list (with short search cache).
 */
export async function fetchAdminRequestsPage(params: {
  pageSize?: number;
  cursor?: DocumentSnapshot | null;
  statusFilter?: '전체' | RequestStatus;
  searchTerm?: string;
  forceRefresh?: boolean;
}): Promise<PageResult<RequestItem>> {
  const pageSize = params.pageSize ?? ADMIN_REQUEST_PAGE_SIZE;
  const statusFilter = params.statusFilter ?? '전체';
  const rawSearch = (params.searchTerm ?? '').trim().toLowerCase().replace(/^#/, '');

  try {
    if (rawSearch) {
      const searchCacheKey = `${statusFilter}:${rawSearch}`;
      if (!params.forceRefresh) {
        const cached = adminRequestSearchCache.get(searchCacheKey);
        if (isFresh(cached, SEARCH_CACHE_TTL_MS)) {
          return cached.value;
        }
      }

      const isNumber = /^\d+$/.test(rawSearch);
      const col = collection(db, 'requests');
      const searchQ = isNumber
        ? query(col, where('requestNumber', '==', Number(rawSearch)), limit(10))
        : query(col, where('username', '==', rawSearch), limit(25));
      const snap = await getDocs(searchQ);
      const items = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<RequestItem, 'id'>) }))
        .filter((r) => statusFilter === '전체' || r.status === statusFilter)
        .sort((a, b) => (b.requestNumber ?? 0) - (a.requestNumber ?? 0));
      setCachedRequests(items);
      const result: PageResult<RequestItem> = { items, lastDoc: null, hasMore: false };
      adminRequestSearchCache.set(searchCacheKey, { value: result, fetchedAt: Date.now() });
      return result;
    }

    const q = query(
      collection(db, 'requests'),
      ...(statusFilter !== '전체' ? [where('status', '==', statusFilter)] : []),
      orderBy('requestNumber', 'desc'),
      orderBy(documentId(), 'desc'),
      ...(params.cursor ? [startAfter(params.cursor)] : []),
      limit(pageSize + 1)
    );

    const snap = await getDocs(q);
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const items = docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<RequestItem, 'id'>),
    }));
    setCachedRequests(items);
    const result: PageResult<RequestItem> = {
      items,
      lastDoc: docs.length ? docs[docs.length - 1] : params.cursor ?? null,
      hasMore,
    };
    if (!params.cursor) {
      adminLatestPageCache.set(`${statusFilter}:${pageSize}`, {
        value: result,
        fetchedAt: Date.now(),
      });
    }
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('failed-precondition') || msg.includes('requires an index')) {
      const fallbackQ = query(
        collection(db, 'requests'),
        ...(statusFilter !== '전체' ? [where('status', '==', statusFilter)] : []),
        limit(Math.max(pageSize, 20))
      );
      const snap = await getDocs(fallbackQ);
      const sorted = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<RequestItem, 'id'>) }))
        .sort((a, b) => (b.requestNumber ?? 0) - (a.requestNumber ?? 0));
      setCachedRequests(sorted);
      return { items: sorted.slice(0, pageSize), lastDoc: null, hasMore: false };
    }
    handleFirestoreError(err, OperationType.LIST, 'requests');
  }
}

/**
 * Bounded ref-counted real-time listener for the latest page on Admin Dashboard.
 * Streams new requests immediately while capping active reads to `pageSize` docs,
 * prevents duplicate listeners for the same filter, and unsubscribes when leaving the page.
 */
export function subscribeAdminLatestRequests(params: {
  pageSize?: number;
  statusFilter?: '전체' | RequestStatus;
  onData: (result: PageResult<RequestItem>, meta: { fromCache: boolean }) => void;
  onError: (err: unknown) => void;
}): Unsubscribe {
  const pageSize = params.pageSize ?? ADMIN_REQUEST_PAGE_SIZE;
  const statusFilter = params.statusFilter ?? '전체';
  const hubKey = `${statusFilter}:${pageSize}`;
  const subscriber = {
    onData: (res: PageResult<RequestItem>) => params.onData(res, { fromCache: false }),
    onError: params.onError,
  };

  let hub = adminLatestListeners.get(hubKey);

  if (!hub) {
    const subscribers = new Set<{
      onData: (data: PageResult<RequestItem>) => void;
      onError: (err: unknown) => void;
    }>();
    let activeUnsub: Unsubscribe | null = null;
    let cancelled = false;

    const newHub: ListenerHub<PageResult<RequestItem>> = {
      unsub: () => {
        cancelled = true;
        activeUnsub?.();
      },
      subscribers,
      hasValue: false,
      lastValue: undefined,
    };

    const start = (useFallback: boolean) => {
      const q = useFallback
        ? query(
            collection(db, 'requests'),
            ...(statusFilter !== '전체' ? [where('status', '==', statusFilter)] : []),
            limit(Math.max(pageSize, 20))
          )
        : query(
            collection(db, 'requests'),
            ...(statusFilter !== '전체' ? [where('status', '==', statusFilter)] : []),
            orderBy('requestNumber', 'desc'),
            orderBy(documentId(), 'desc'),
            limit(pageSize + 1)
          );

      activeUnsub = onSnapshot(
        q,
        (snap) => {
          if (cancelled) return;
          let result: PageResult<RequestItem>;
          if (useFallback) {
            const sorted = snap.docs
              .map((d) => ({ id: d.id, ...(d.data() as Omit<RequestItem, 'id'>) }))
              .sort((a, b) => (b.requestNumber ?? 0) - (a.requestNumber ?? 0));
            result = {
              items: sorted.slice(0, pageSize),
              lastDoc: null,
              hasMore: false,
            };
          } else {
            const hasMore = snap.docs.length > pageSize;
            const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
            result = {
              items: docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<RequestItem, 'id'>),
              })),
              lastDoc: docs.length ? docs[docs.length - 1] : null,
              hasMore,
            };
          }
          setCachedRequests(result.items);
          adminLatestPageCache.set(hubKey, { value: result, fetchedAt: Date.now() });
          newHub.hasValue = true;
          newHub.lastValue = result;
          subscribers.forEach((s) => s.onData(result));
        },
        (err) => {
          if (cancelled) return;
          const msg = err instanceof Error ? err.message : '';
          if (!useFallback && (msg.includes('failed-precondition') || msg.includes('requires an index'))) {
            start(true);
            return;
          }
          subscribers.forEach((s) => s.onError(err));
        }
      );
    };

    hub = newHub;
    adminLatestListeners.set(hubKey, newHub);
    start(false);
  }

  hub.subscribers.add(subscriber);

  // Instant cached render while live snapshot connects (prevents blank loading flash)
  const cachedPage = hub.hasValue ? hub.lastValue : getCachedAdminLatestPage(statusFilter, pageSize);
  if (cachedPage) {
    params.onData(cachedPage, { fromCache: true });
  }

  return () => {
    const active = adminLatestListeners.get(hubKey);
    if (!active) return;
    active.subscribers.delete(subscriber);
    if (active.subscribers.size === 0) {
      active.unsub();
      adminLatestListeners.delete(hubKey);
    }
  };
}

/**
 * Paginated one-time fetch for Admin Applicants list with page-1 and search caching.
 */
export async function fetchAdminUsersPage(params: {
  pageSize?: number;
  cursor?: DocumentSnapshot | null;
  searchTerm?: string;
  forceRefresh?: boolean;
}): Promise<PageResult<UserProfile>> {
  const pageSize = params.pageSize ?? ADMIN_USER_PAGE_SIZE;
  const rawSearch = (params.searchTerm ?? '').trim().toLowerCase().replace(/^#/, '');
  const isFirstPage = !params.cursor;

  if (!rawSearch && isFirstPage && !params.forceRefresh) {
    const key = String(pageSize);
    const cached = adminUsersPageCache.get(key);
    if (isFresh(cached, PAGE_CACHE_TTL_MS)) {
      return cached.value;
    }
    const inflight = inflightAdminUsersPages.get(key);
    if (inflight) return inflight;
  }

  const runFetch = async (): Promise<PageResult<UserProfile>> => {
    try {
      if (rawSearch) {
        if (!params.forceRefresh) {
          const cached = adminUserSearchCache.get(rawSearch);
          if (isFresh(cached, SEARCH_CACHE_TTL_MS)) {
            return cached.value;
          }
        }

        const isNumber = /^\d+$/.test(rawSearch);
        if (isNumber) {
          const reqSnap = await getDocs(
            query(collection(db, 'requests'), where('requestNumber', '==', Number(rawSearch)), limit(5))
          );
          reqSnap.docs.forEach((d) => {
            setCachedRequest({ id: d.id, ...(d.data() as Omit<RequestItem, 'id'>) });
          });
          const uids = Array.from(new Set(reqSnap.docs.map((d) => d.data().userId as string)));
          const profiles = await Promise.all(uids.map((uid) => getUserProfileOnce(uid)));
          const result: PageResult<UserProfile> = {
            items: profiles.filter((p): p is UserProfile => p !== null),
            lastDoc: null,
            hasMore: false,
          };
          adminUserSearchCache.set(rawSearch, { value: result, fetchedAt: Date.now() });
          return result;
        }

        const snap = await getDocs(
          query(collection(db, 'users'), where('username', '==', rawSearch), limit(10))
        );
        const items = snap.docs.map((d) => {
          const prof = d.data() as UserProfile;
          setCachedUserProfile(prof);
          return prof;
        });
        const result: PageResult<UserProfile> = { items, lastDoc: null, hasMore: false };
        adminUserSearchCache.set(rawSearch, { value: result, fetchedAt: Date.now() });
        return result;
      }

      const q = query(
        collection(db, 'users'),
        orderBy('requestCount', 'desc'),
        orderBy(documentId(), 'desc'),
        ...(params.cursor ? [startAfter(params.cursor)] : []),
        limit(pageSize + 1)
      );
      const snap = await getDocs(q);
      const hasMore = snap.docs.length > pageSize;
      const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
      const items = docs.map((d) => {
        const prof = d.data() as UserProfile;
        setCachedUserProfile(prof);
        return prof;
      });
      const result: PageResult<UserProfile> = {
        items,
        lastDoc: docs.length ? docs[docs.length - 1] : params.cursor ?? null,
        hasMore,
      };
      if (isFirstPage) {
        adminUsersPageCache.set(String(pageSize), { value: result, fetchedAt: Date.now() });
      }
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('failed-precondition') || msg.includes('requires an index')) {
        const snap = await getDocs(query(collection(db, 'users'), limit(Math.max(pageSize, 20))));
        const items = snap.docs
          .map((d) => {
            const prof = d.data() as UserProfile;
            setCachedUserProfile(prof);
            return prof;
          })
          .sort((a, b) => (b.requestCount ?? 0) - (a.requestCount ?? 0));
        const result: PageResult<UserProfile> = {
          items: items.slice(0, pageSize),
          lastDoc: null,
          hasMore: false,
        };
        if (isFirstPage) {
          adminUsersPageCache.set(String(pageSize), { value: result, fetchedAt: Date.now() });
        }
        return result;
      }
      handleFirestoreError(err, OperationType.LIST, 'users');
    }
  };

  if (rawSearch || !isFirstPage) {
    return runFetch();
  }

  const key = String(pageSize);
  const promise = runFetch().finally(() => {
    inflightAdminUsersPages.delete(key);
  });
  inflightAdminUsersPages.set(key, promise);
  return promise;
}

export async function fetchLatestRequestForUsers(
  users: UserProfile[]
): Promise<Record<string, RequestItem>> {
  const result: Record<string, RequestItem> = {};
  const targets = users.filter((u) => Boolean(u.lastRequestId));
  await Promise.all(
    targets.map(async (u) => {
      try {
        // Hits shared requestDocCache first — 0 reads for requests already loaded in Admin Dashboard!
        const item = await getRequestOnce(u.lastRequestId!);
        if (item) result[u.uid] = item;
      } catch {
        // Ignore single missing request doc
      }
    })
  );
  return result;
}
