import type { Timestamp } from 'firebase/firestore';

export type RequestStatus = '접수 완료' | '작업 대기' | '작업 중' | '완성' | '전달 완료';

export const REQUEST_STATUSES: RequestStatus[] = [
  '접수 완료',
  '작업 대기',
  '작업 중',
  '완성',
  '전달 완료',
];

export type CharacterGender = '남성' | '여성' | '중성' | '무성';

export const CHARACTER_GENDERS: CharacterGender[] = ['남성', '여성', '중성', '무성'];

export const EDITABLE_STATUSES: RequestStatus[] = ['접수 완료', '작업 대기'];

export interface ReferenceImage {
  id: string;
  url: string;
  path: string;
  name: string;
  contentType: 'image/jpeg' | 'image/jpg' | 'image/png' | 'image/webp';
  size: number;
}

export interface ArtworkFile {
  url: string;
  path: string;
  name: string;
  contentType: 'image/jpeg' | 'image/jpg' | 'image/png' | 'image/webp';
  size: number;
  uploadedAt: Timestamp | null;
}

export interface UserProfile {
  uid: string;
  username: string;
  requestCount: number;
  lastRequestId: string | null;
  lastRequestAt: Timestamp | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface RequestItem {
  id: string;
  requestNumber: number;
  userId: string;
  username: string;
  userSequence: number;
  characterName: string;
  gender?: CharacterGender;
  referenceImages: ReferenceImage[];
  importantDetails: string;
  additionalNotes: string;
  status: RequestStatus;
  isLocked: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  startedAt: Timestamp | null;
  artwork: ArtworkFile | null;
}

export interface LocalUploadItem {
  id: string;
  file?: File;
  previewUrl: string;
  name: string;
  contentType: 'image/jpeg' | 'image/jpg' | 'image/png' | 'image/webp';
  size: number;
  status: 'existing' | 'pending' | 'uploading' | 'done' | 'error';
  progress: number;
  errorMessage?: string;
  uploaded?: ReferenceImage;
}

export type AppRoute =
  | { page: 'login' }
  | { page: 'home' }
  | { page: 'request-new' }
  | { page: 'request-edit'; requestId: string }
  | { page: 'request-success'; requestId: string; requestNumber: number; userSequence: number }
  | { page: 'my-requests' }
  | { page: 'request-detail'; requestId: string }
  | { page: 'admin-login' }
  | { page: 'admin-dashboard' }
  | { page: 'admin-applicants' }
  | { page: 'admin-request-detail'; requestId: string };
