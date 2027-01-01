import type { Timestamp } from 'firebase/firestore';
import type { RequestItem, RequestStatus } from '../types';

export const USERNAME_REGEX = /^[a-z0-9_-]{3,20}$/;
export const MAX_REFERENCE_IMAGES = 3;
export const MAX_REFERENCE_FILE_SIZE = 10 * 1024 * 1024; // 10MB
export const MAX_ARTWORK_FILE_SIZE = 10 * 1024 * 1024; // 10MB (무손실 원본 분할 저장)
export const MAX_CHARACTER_NAME_LEN = 80;
export const MAX_DETAILS_LEN = 3000;
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'] as const;

export const SYNTHETIC_EMAIL_DOMAIN = 'geulsu-reqbox.local';

export const HERO_STUDIO_IMAGE = '/src/assets/images/hero_studio_desk_1798784734394.jpg';
export const EMPTY_CANVAS_IMAGE = '/src/assets/images/empty_state_canvas_1798784735377.jpg';

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function usernameToAuthEmail(username: string): string {
  return `${normalizeUsername(username)}@${SYNTHETIC_EMAIL_DOMAIN}`;
}

export function validateUsername(raw: string): string | null {
  const normalized = normalizeUsername(raw);
  if (!normalized) return '아이디를 입력해 주세요.';
  if (normalized.length < 3 || normalized.length > 20) {
    return '아이디는 3자 이상 20자 이하로 입력해 주세요.';
  }
  if (!USERNAME_REGEX.test(normalized)) {
    return '아이디는 영문 소문자, 숫자, 밑줄(_), 하이픈(-)만 사용할 수 있어요.';
  }
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) return '비밀번호를 입력해 주세요.';
  if (password.length < 6) {
    return '비밀번호는 6자 이상으로 입력해 주세요.';
  }
  if (password.length > 72) {
    return '비밀번호는 72자 이하로 입력해 주세요.';
  }
  return null;
}

export function isValidImageFile(
  file: File,
  maxBytes: number
): { ok: true; contentType: 'image/jpeg' | 'image/jpg' | 'image/png' | 'image/webp' } | { ok: false; error: string } {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  let contentType = file.type.toLowerCase();

  if (!contentType && ext) {
    if (ext === 'jpg' || ext === 'jpeg') contentType = 'image/jpeg';
    else if (ext === 'png') contentType = 'image/png';
    else if (ext === 'webp') contentType = 'image/webp';
  }

  if (!ALLOWED_IMAGE_TYPES.includes(contentType as (typeof ALLOWED_IMAGE_TYPES)[number])) {
    return { ok: false, error: 'JPG, JPEG, PNG, WEBP 형식의 이미지 파일만 올릴 수 있어요.' };
  }
  if (file.size <= 0) {
    return { ok: false, error: '빈 파일은 업로드할 수 없어요.' };
  }
  if (file.size > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    return { ok: false, error: `파일 크기는 ${mb}MB 이하만 가능해요.` };
  }
  return { ok: true, contentType: contentType as 'image/jpeg' | 'image/jpg' | 'image/png' | 'image/webp' };
}

export function sanitizeFileName(name: string): string {
  const base = name.trim().slice(0, 180) || 'image.png';
  return base.replace(/[^\w.\-가-힣]/g, '_');
}

export function formatRequestNumber(num: number): string {
  return `#${String(num).padStart(4, '0')}`;
}

export function formatDateTime(ts: Timestamp | null | undefined): string {
  if (!ts) return '방금 전';
  const d = ts.toDate();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${y}.${m}.${day} ${h}:${min}`;
}

export function formatDateShort(ts: Timestamp | null | undefined): string {
  if (!ts) return '-';
  const d = ts.toDate();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}.${m}.${day}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function canUserEditRequest(req: RequestItem): boolean {
  return !req.isLocked && (req.status === '접수 완료' || req.status === '작업 대기');
}

export function getStatusTextStyle(status: RequestStatus): string {
  switch (status) {
    case '접수 완료':
      return 'text-[#5D665B]';
    case '작업 대기':
      return 'text-[#718263]';
    case '작업 중':
      return 'text-[#4C5C40] font-semibold';
    case '완성':
      return 'text-[#3F5333] font-semibold';
    case '전달 완료':
      return 'text-[#333A32] font-semibold';
  }
}

export function getStatusDescription(status: RequestStatus): string {
  switch (status) {
    case '접수 완료':
      return '신청서가 정상적으로 접수되었어요.';
    case '작업 대기':
      return '곧 그림 작업이 시작될 예정이에요.';
    case '작업 중':
      return '관리자가 캐릭터를 작업하고 있어요.';
    case '완성':
      return '완성된 그림이 업로드되었어요.';
    case '전달 완료':
      return '완성된 그림 전달이 완료되었어요.';
  }
}

export function getStatusStepIndex(status: RequestStatus): number {
  const order: RequestStatus[] = ['접수 완료', '작업 대기', '작업 중', '완성', '전달 완료'];
  return order.indexOf(status);
}

export function mapAuthErrorToKorean(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
      return '비밀번호가 올바르지 않아요. 다시 확인해 주세요.';
    case 'auth/email-already-in-use':
      return '이미 사용 중인 아이디예요. 비밀번호를 다시 확인해 주세요.';
    case 'auth/weak-password':
      return '비밀번호는 6자 이상으로 설정해 주세요.';
    case 'auth/too-many-requests':
      return '잠시 후 다시 시도해 주세요. 로그인 시도가 너무 많았어요.';
    case 'auth/network-request-failed':
      return '네트워크 연결을 확인한 뒤 다시 시도해 주세요.';
    case 'auth/popup-closed-by-user':
      return '로그인 창이 닫혔어요. 다시 시도해 주세요.';
    case 'auth/user-disabled':
      return '사용이 중지된 계정이에요. 관리자에게 문의해 주세요.';
    case 'auth/operation-not-allowed':
    case 'auth/admin-restricted-operation':
      return '관리자 설정이 필요해요. Firebase 콘솔(프로젝트: acoustic-fulcrum-t4flp → Authentication → Sign-in method)에서 이메일/비밀번호 로그인을 켜 주세요.';
    default:
      return '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.';
  }
}

export function mapFirestoreErrorToKorean(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
    return '권한이 없거나 작업이 시작되어 변경할 수 없어요.';
  }
  if (msg.includes('Quota exceeded')) {
    return '일일 데이터베이스 사용량을 초과했어요. 내일 다시 시도해 주세요.';
  }
  if (msg.includes('network') || msg.includes('unavailable') || msg.includes('offline')) {
    return '서버와 연결할 수 없어요. 인터넷 연결을 확인해 주세요.';
  }
  return '데이터 처리 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요.';
}

export function mapStorageErrorToKorean(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  const message = (error as { message?: string })?.message ?? '';
  switch (code) {
    case 'storage/unauthorized':
      return '파일 업로드 권한이 없어요. Firebase Storage 보안 규칙 설정을 확인해 주세요.';
    case 'storage/canceled':
      return '업로드가 취소되었어요.';
    case 'storage/retry-limit-exceeded':
      return '네트워크 문제로 업로드에 실패했어요. 재시도 버튼을 눌러 주세요.';
    case 'storage/bucket-not-found':
      return 'Firebase Storage가 아직 활성화되지 않았어요. Firebase 콘솔(프로젝트: acoustic-fulcrum-t4flp → Storage)에서 Storage를 시작해 주세요.';
    case 'storage/quota-exceeded':
      return 'Firebase Storage 저장 용량을 초과했어요.';
    case 'storage/unauthenticated':
      return '로그인이 필요해요. 다시 로그인한 뒤 시도해 주세요.';
    default:
      if (message.includes('404') || message.includes('Not Found') || message.includes('bucket')) {
        return 'Firebase Storage 버킷을 찾을 수 없어요. Firebase 콘솔(프로젝트: acoustic-fulcrum-t4flp → Storage)에서 Storage를 활성화해 주세요.';
      }
      return '이미지 업로드에 실패했어요. 잠시 후 다시 시도해 주세요.';
  }
}
