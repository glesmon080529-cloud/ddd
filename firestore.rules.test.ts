/**
 * Security Rule Verification Specifications (Dirty Dozen Payloads)
 * Intended for verification with @firebase/rules-unit-testing against Firestore Emulator.
 */
export interface SecurityScenario {
  id: number;
  name: string;
  actor: 'anon' | 'userA' | 'userB' | 'spoofedAdmin' | 'admin';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'ALLOW' | 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_SCENARIOS: SecurityScenario[] = [
  {
    id: 1,
    name: '타인 UID 사칭 신청서 생성 차단',
    actor: 'userA',
    operation: 'create',
    path: 'requests/req-spoof',
    payload: { userId: 'userB', username: 'bluecat', status: '접수 완료', isLocked: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: '일반 사용자의 관리자 권한 자가 등록 차단',
    actor: 'userA',
    operation: 'create',
    path: 'admins/userA',
    payload: { enabled: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: '이메일 미인증 관리자 스푸핑 차단',
    actor: 'spoofedAdmin',
    operation: 'list',
    path: 'requests',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: '작업 시작 후 신청서 수정 차단',
    actor: 'userA',
    operation: 'update',
    path: 'requests/req-locked',
    payload: { characterName: '수정시도' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: '일반 사용자의 작업 상태 임의 변경 차단',
    actor: 'userA',
    operation: 'update',
    path: 'requests/req-open',
    payload: { status: '완성' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: '일반 사용자의 완성 그림 자가 주입 차단',
    actor: 'userA',
    operation: 'update',
    path: 'requests/req-open',
    payload: { artwork: { url: 'https://example.com/fake.png' } },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: '미정의 그림자 필드(Ghost Field) 주입 차단',
    actor: 'userA',
    operation: 'update',
    path: 'requests/req-open',
    payload: { characterName: '토끼', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: '중복 아이디 덮어쓰기 차단',
    actor: 'userB',
    operation: 'create',
    path: 'usernames/rabbit',
    payload: { uid: 'userB', username: 'rabbit' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: '전체 번호 카운터 임의 조작(+5) 차단',
    actor: 'userA',
    operation: 'update',
    path: 'meta/counters',
    payload: { nextRequestNumber: 6 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: '누적 신청 횟수 감소/조작 차단',
    actor: 'userA',
    operation: 'update',
    path: 'users/userA',
    payload: { requestCount: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: '캐릭터 자료 사진 6장 초과 주입 차단',
    actor: 'userA',
    operation: 'update',
    path: 'requests/req-open',
    payload: { referenceImages: [{}, {}, {}, {}, {}, {}] },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: '비인증 사용자의 신청서 열람 차단',
    actor: 'anon',
    operation: 'get',
    path: 'requests/req-open',
    expected: 'PERMISSION_DENIED',
  },
];
