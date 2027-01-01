import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
} from 'firebase/firestore';
import {
  deleteObject,
  getBlob,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { db, storage } from '../firebase';
import type { ReferenceImage, ArtworkFile } from '../types';
import {
  isValidImageFile,
  MAX_ARTWORK_FILE_SIZE,
  MAX_REFERENCE_FILE_SIZE,
  mapStorageErrorToKorean,
} from '../utils/validation';

const MEDIA_SCHEME = 'media://';

// In-memory Blob & ObjectURL caches to avoid redundant reads of legacy media:// images
const blobCache = new Map<string, Blob>();
const objectUrlCache = new Map<string, string>();
const inflightBlobLoads = new Map<string, Promise<Blob>>();
const MAX_CACHE_ENTRIES = 100;

function rememberBlobCache(key: string, blob: Blob, objectUrl: string): void {
  if (objectUrlCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = objectUrlCache.keys().next().value;
    if (oldestKey) {
      const oldUrl = objectUrlCache.get(oldestKey);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      objectUrlCache.delete(oldestKey);
      blobCache.delete(oldestKey);
    }
  }
  blobCache.set(key, blob);
  objectUrlCache.set(key, objectUrl);
}

export function isMediaRefUrl(url: string): boolean {
  return url.startsWith(MEDIA_SCHEME);
}

export function extractMediaId(urlOrPath: string): string {
  if (urlOrPath.startsWith(MEDIA_SCHEME)) {
    return urlOrPath.slice(MEDIA_SCHEME.length);
  }
  if (urlOrPath.startsWith('media/')) {
    return urlOrPath.slice('media/'.length);
  }
  return urlOrPath;
}

export class UploadAbortedError extends Error {
  constructor() {
    super('업로드가 취소되었어요.');
    this.name = 'UploadAbortedError';
  }
}

export function isUploadAbortedError(err: unknown): boolean {
  const code = (err as { code?: string })?.code ?? '';
  return (
    code === 'storage/canceled' ||
    err instanceof UploadAbortedError ||
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'UploadAbortedError')
  );
}

function getExtensionFromMime(
  contentType: 'image/jpeg' | 'image/jpg' | 'image/png' | 'image/webp'
): string {
  switch (contentType) {
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    default:
      return 'png';
  }
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function uploadFileToFirebaseStorage(params: {
  storagePath: string;
  file: File;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  onProgress: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<{ url: string; path: string; size: number; contentType: 'image/jpeg' | 'image/png' | 'image/webp' }> {
  return new Promise((resolve, reject) => {
    if (params.signal?.aborted) {
      reject(new UploadAbortedError());
      return;
    }

    const storageRef = ref(storage, params.storagePath);
    const task = uploadBytesResumable(storageRef, params.file, {
      contentType: params.contentType,
      cacheControl: 'private, max-age=3600',
    });

    const onAbort = () => {
      task.cancel();
    };
    params.signal?.addEventListener('abort', onAbort, { once: true });

    task.on(
      'state_changed',
      (snapshot) => {
        const total = Math.max(1, snapshot.totalBytes);
        const pct = Math.min(99, Math.round((snapshot.bytesTransferred / total) * 99));
        params.onProgress(Math.max(5, pct));
      },
      (error) => {
        params.signal?.removeEventListener('abort', onAbort);
        if (error.code === 'storage/canceled') {
          reject(new UploadAbortedError());
          return;
        }
        const msg = mapStorageErrorToKorean(error);
        const wrapped = new Error(msg) as Error & { code?: string };
        wrapped.code = error.code;
        reject(wrapped);
      },
      async () => {
        params.signal?.removeEventListener('abort', onAbort);
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          params.onProgress(100);
          resolve({
            url,
            path: params.storagePath,
            size: params.file.size,
            contentType: params.contentType,
          });
        } catch (err) {
          const msg = mapStorageErrorToKorean(err);
          reject(new Error(msg));
        }
      }
    );
  });
}

export async function uploadReferenceImage(
  userId: string,
  requestId: string,
  itemId: string,
  file: File,
  onProgress: (percent: number) => void,
  signal?: AbortSignal
): Promise<ReferenceImage> {
  const check = isValidImageFile(file, MAX_REFERENCE_FILE_SIZE);
  if (!check.ok) {
    throw new Error(check.error);
  }

  const normalizedMime: 'image/jpeg' | 'image/png' | 'image/webp' =
    check.contentType === 'image/jpg' ? 'image/jpeg' : check.contentType;
  const ext = getExtensionFromMime(normalizedMime);
  const storagePath = `requests/${userId}/${requestId}/references/${itemId}.${ext}`;

  const uploaded = await uploadFileToFirebaseStorage({
    storagePath,
    file,
    contentType: normalizedMime,
    onProgress,
    signal,
  });

  return {
    id: itemId,
    url: uploaded.url,
    path: uploaded.path,
    name: file.name.slice(0, 180),
    contentType: uploaded.contentType,
    size: uploaded.size,
  };
}

export async function uploadArtworkImage(
  userId: string,
  requestId: string,
  file: File,
  onProgress: (percent: number) => void,
  signal?: AbortSignal
): Promise<Omit<ArtworkFile, 'uploadedAt'>> {
  const check = isValidImageFile(file, MAX_ARTWORK_FILE_SIZE);
  if (!check.ok) {
    throw new Error(check.error);
  }

  const normalizedMime: 'image/jpeg' | 'image/png' | 'image/webp' =
    check.contentType === 'image/jpg' ? 'image/jpeg' : check.contentType;
  const ext = getExtensionFromMime(normalizedMime);
  const storagePath = `requests/${userId}/${requestId}/artwork/${requestId}_${Date.now()}.${ext}`;

  const uploaded = await uploadFileToFirebaseStorage({
    storagePath,
    file,
    contentType: normalizedMime,
    onProgress,
    signal,
  });

  return {
    url: uploaded.url,
    path: uploaded.path,
    name: file.name.slice(0, 180),
    contentType: uploaded.contentType,
    size: uploaded.size,
  };
}

/**
 * Legacy Firestore chunked media reader (preserved for existing images).
 */
async function fetchLegacyMediaBlobCached(urlOrId: string): Promise<Blob> {
  const mediaId = extractMediaId(urlOrId);
  const cacheKey = `${MEDIA_SCHEME}${mediaId}`;

  const cachedBlob = blobCache.get(cacheKey);
  if (cachedBlob) return cachedBlob;

  const existing = inflightBlobLoads.get(cacheKey);
  if (existing) return existing;

  const promise = (async () => {
    const [metaSnap, chunksSnap] = await Promise.all([
      getDoc(doc(db, 'media', mediaId)),
      getDocs(collection(db, 'media', mediaId, 'chunks')),
    ]);

    if (!metaSnap.exists()) {
      throw new Error('이미지를 찾을 수 없어요.');
    }
    const meta = metaSnap.data() as {
      contentType: string;
      chunkCount: number;
    };

    const sorted = chunksSnap.docs
      .map((d) => d.data() as { index: number; data: string })
      .sort((a, b) => a.index - b.index);

    if (sorted.length < meta.chunkCount) {
      throw new Error('이미지 일부 데이터를 불러오지 못했어요.');
    }

    const fullBase64 = sorted.map((c) => c.data).join('');
    const bytes = base64ToUint8Array(fullBase64);
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: meta.contentType });
    rememberBlobCache(cacheKey, blob, URL.createObjectURL(blob));
    return blob;
  })().finally(() => {
    inflightBlobLoads.delete(cacheKey);
  });

  inflightBlobLoads.set(cacheKey, promise);
  return promise;
}

export async function resolveMediaUrl(url: string): Promise<string> {
  if (!url) return '';
  if (isMediaRefUrl(url)) {
    const cached = objectUrlCache.get(url);
    if (cached) return cached;
    await fetchLegacyMediaBlobCached(url);
    return objectUrlCache.get(url) ?? '';
  }
  return url;
}

export function getCachedMediaUrl(url: string): string | null {
  if (!url) return null;
  if (isMediaRefUrl(url)) {
    return objectUrlCache.get(url) ?? null;
  }
  return url;
}

export async function deleteStorageFile(path: string): Promise<void> {
  if (!path) return;

  if (path.startsWith('media/')) {
    const mediaId = extractMediaId(path);
    try {
      const chunksSnap = await getDocs(collection(db, 'media', mediaId, 'chunks'));
      await Promise.allSettled(
        chunksSnap.docs.map((d) => deleteDoc(doc(db, 'media', mediaId, 'chunks', d.id)))
      );
      await deleteDoc(doc(db, 'media', mediaId));
      const urlKey = `${MEDIA_SCHEME}${mediaId}`;
      const cached = objectUrlCache.get(urlKey);
      if (cached) {
        URL.revokeObjectURL(cached);
        objectUrlCache.delete(urlKey);
        blobCache.delete(urlKey);
      }
    } catch {
      // Ignore cleanup errors
    }
    return;
  }

  if (path.startsWith('requests/')) {
    try {
      await deleteObject(ref(storage, path));
    } catch {
      // Ignore cleanup errors (e.g., already removed)
    }
  }
}

function getExtensionFromArtwork(artwork: ArtworkFile): string {
  const nameParts = artwork.name.split('.');
  if (nameParts.length > 1) {
    const ext = nameParts[nameParts.length - 1].toLowerCase();
    if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return ext;
  }
  switch (artwork.contentType) {
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    default:
      return 'png';
  }
}

/**
 * Downloads finished artwork from Firebase Storage (via getBlob / download URL)
 * or from legacy media:// Firestore cache without extra reads.
 */
export async function downloadArtworkFile(
  artwork: ArtworkFile,
  requestNumber: number
): Promise<void> {
  const ext = getExtensionFromArtwork(artwork);
  const baseName = artwork.name
    ? artwork.name.replace(/\.[^/.]+$/, '').replace(/[^\w\-가-힣]/g, '_')
    : `geulsu_request_${String(requestNumber).padStart(4, '0')}`;
  const downloadFileName = `${baseName}.${ext}`;

  let blob: Blob;
  if (isMediaRefUrl(artwork.url) || artwork.path.startsWith('media/')) {
    blob = await fetchLegacyMediaBlobCached(artwork.url || artwork.path);
  } else if (artwork.path.startsWith('requests/')) {
    try {
      blob = await getBlob(ref(storage, artwork.path));
    } catch {
      const res = await fetch(artwork.url, { mode: 'cors' });
      if (!res.ok) {
        throw new Error('원본 이미지를 내려받지 못했어요. 잠시 후 다시 시도해 주세요.');
      }
      blob = await res.blob();
    }
  } else {
    const res = await fetch(artwork.url, { mode: 'cors' });
    if (!res.ok) {
      throw new Error('원본 이미지를 내려받지 못했어요. 잠시 후 다시 시도해 주세요.');
    }
    blob = await res.blob();
  }

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = downloadFileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}
