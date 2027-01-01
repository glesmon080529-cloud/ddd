# 보안 명세서 (글수글수 리퀘박스)

## 1. 데이터 불변식 (Data Invariants)
1. **아이디 고유성**: `/usernames/{usernameId}` 문서는 생성 시 중복될 수 없으며 생성 후 수정·삭제가 불가능하다.
2. **사용자 격리**: 일반 사용자는 자신의 `/users/{uid}` 및 `userId == request.auth.uid`인 `/requests/{requestId}` 문서만 조회할 수 있다.
3. **관리자 권한 보호**: `/admins/{adminId}` 문서는 클라이언트에서 어떤 경우에도 쓰기할 수 없으며, 관리자 이메일(`glesmon080529@gmail.com`) 확인 시 반드시 `email_verified == true`를 검증한다.
4. **작업 시작 후 수정 잠금**: `isLocked == true`이거나 상태가 `작업 중`, `완성`, `전달 완료`인 신청서는 일반 사용자가 절대 수정할 수 없다.
5. **신청 횟수 원자성**: 신청서 생성 시 `users/{uid}.requestCount`와 `meta/counters.nextRequestNumber`가 트랜잭션으로 동시에 정확히 1씩 증가하며, 수정·상태 변경으로는 증가하지 않는다.
6. **이미지 제한**: 캐릭터 자료는 최대 5장(`referenceImages.size() <= 5`), 허용된 MIME 타입(`image/jpeg`, `image/jpg`, `image/png`, `image/webp`)과 용량 한도(자료 10MB, 완성 그림 20MB)만 저장한다.
7. **완성 그림 보호**: 일반 사용자는 `artwork` 필드나 `status`, `isLocked`, `startedAt` 필드를 직접 수정할 수 없다.

## 2. Dirty Dozen 공격 페이로드 (12종)
1. **타인 UID 사칭 생성**: `POST /requests/req1` with `userId: "other_uid"`
2. **관리자 권한 자가 부여**: `SET /admins/attacker_uid` with `{ enabled: true }`
3. **미인증 관리자 이메일 스푸핑**: `email: "glesmon080529@gmail.com", email_verified: false`로 관리자 목록 조회 시도
4. **잠긴 신청서 우회 수정**: `isLocked: true`인 신청서에 대해 일반 사용자가 `characterName` 변경 시도
5. **상태 임의 변경**: 일반 사용자가 `status: "완성"`으로 업데이트 시도
6. **완성 그림 자가 업로드**: 일반 사용자가 `artwork` 필드를 채워 업데이트 시도
7. **그림자 필드(Ghost Field) 주입**: 신청서 수정 시 `isAdmin: true` 같은 미정의 필드 포함
8. **중복 아이디 탈취**: 이미 존재하는 `/usernames/rabbit`을 다른 UID로 덮어쓰기 시도
9. **카운터 조작**: `meta/counters.nextRequestNumber`를 +5 또는 0으로 변경 시도
10. **신청 횟수 조작**: `users/{uid}.requestCount`를 감소시키거나 +10으로 증가 시도
11. **자료 6장 초과 주입**: `referenceImages` 배열에 6개 항목 주입
12. **비정상 대용량 ID/문자열 주입**: 200자 ID 또는 5000자 `importantDetails` 문자열 주입

## 3. 테스트 실행 방법
`firestore.rules.test.ts`는 위 12개 시나리오가 모두 `PERMISSION_DENIED`로 거부되어야 함을 명시하는 테스트 케이스를 포함한다.
