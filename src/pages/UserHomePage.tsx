import { useEffect, useState } from 'react';
import { ArrowRight, FilePlus2, ListChecks, ChevronRight } from 'lucide-react';
import type { AppRoute, RequestItem, UserProfile } from '../types';
import {
  HERO_STUDIO_IMAGE,
  formatDateShort,
  formatRequestNumber,
  getStatusTextStyle,
} from '../utils/validation';
import {
  fetchUserCompletedCount,
  fetchUserRequestsPage,
} from '../services/requestService';
import { ProtectedImage } from '../components/ProtectedImage';

interface UserHomePageProps {
  profile: UserProfile;
  onNavigate: (route: AppRoute) => void;
}

export function UserHomePage({ profile, onNavigate }: UserHomePageProps) {
  const [recent, setRecent] = useState<RequestItem[]>([]);
  const [completedCount, setCompletedCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (profile.requestCount === 0) {
      setRecent([]);
      setCompletedCount(0);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);

    // Load only the 3 most recent requests + cached aggregate count (0 reads if cached)
    Promise.all([
      fetchUserRequestsPage(profile.uid, 3, null, '전체'),
      fetchUserCompletedCount(profile.uid),
    ])
      .then(([page, doneCount]) => {
        if (!active) return;
        setRecent(page.items);
        setCompletedCount(doneCount);
      })
      .catch(() => {
        if (!active) return;
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [profile.uid, profile.requestCount, profile.lastRequestId]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 pb-24 md:pb-14 space-y-8">
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-[#E8EBE4] rounded-3xl p-6 sm:p-9 flex flex-col justify-between">
          <div>
            <p className="text-xs text-[#858A80] tracking-wide mb-3">
              현재 로그인 <span aria-hidden="true">·</span>{' '}
              <span className="font-mono text-[#333A32] font-medium">{profile.username}</span>
            </p>
            <h1
              className="text-2xl sm:text-3xl font-bold text-[#333A32] leading-snug tracking-tight"
              style={{ textWrap: 'balance' }}
            >
              반가워요, {profile.username}님.
              <br />
              오늘 맡길 캐릭터가 있나요?
            </h1>
            <p className="text-sm sm:text-[15px] text-[#858A80] mt-3 leading-relaxed max-w-lg">
              캐릭터 자료 사진과 꼭 지켜야 할 특징을 적어 주시면 확인 후 정성껏 그려 전해 드려요.
            </p>
          </div>

          <div className="mt-8 flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={() => onNavigate({ page: 'request-new' })}
              className="flex-1 sm:flex-none min-h-[52px] px-7 rounded-2xl bg-[#718263] hover:bg-[#5E6E52] text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <FilePlus2 className="w-4 h-4 shrink-0" />
              <span>리퀘스트 신청하기</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'my-requests' })}
              className="flex-1 sm:flex-none min-h-[52px] px-6 rounded-2xl border border-[#E8EBE4] bg-[#FFFFFF] hover:bg-[#F5F6F2] text-[#333A32] text-[15px] font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ListChecks className="w-4 h-4 text-[#718263] shrink-0" />
              <span>내 신청 내역</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-3xl overflow-hidden border border-[#E8EBE4] bg-[#EEF2E9] min-h-[220px]">
          <img
            src={HERO_STUDIO_IMAGE}
            alt="깔끔한 흰색과 세이지 그린 톤의 그림 작업 책상"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </section>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#F5F6F2] rounded-2xl px-6 py-5 border border-[#E8EBE4]">
          <p className="text-xs text-[#858A80]">지금까지 신청한 횟수</p>
          <p className="text-2xl font-bold text-[#333A32] mt-1 tabular-nums">
            {profile.requestCount}회
          </p>
        </div>
        <div className="bg-[#F5F6F2] rounded-2xl px-6 py-5 border border-[#E8EBE4]">
          <p className="text-xs text-[#858A80]">완성·전달 완료</p>
          <p className="text-2xl font-bold text-[#718263] mt-1 tabular-nums">
            {completedCount}건
          </p>
        </div>
        <div className="bg-[#EEF2E9] rounded-2xl px-6 py-5 border border-[#D6DEC9]">
          <p className="text-xs text-[#5B6851]">수정 안내</p>
          <p className="text-sm font-medium text-[#333A32] mt-1 leading-snug">
            보낸 신청서는 작업이 시작되기 전까지 수정이 가능해요.
          </p>
        </div>
      </section>

      <section className="bg-white border border-[#E8EBE4] rounded-3xl p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4 mb-5">
          <h2 className="text-lg font-bold text-[#333A32] tracking-tight">최근 신청 내역</h2>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'my-requests' })}
            className="inline-flex items-center gap-1 text-sm text-[#718263] hover:text-[#333A32] transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>전체 보기</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[1, 2].map((n) => (
              <div key={n} className="h-16 rounded-xl bg-[#F5F6F2] animate-pulse" />
            ))}
          </div>
        ) : recent.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-sm text-[#858A80]">아직 제출한 리퀘스트가 없어요.</p>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'request-new' })}
              className="mt-4 inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#EEF2E9] hover:bg-[#E0E7D7] text-sm font-medium text-[#333A32] transition-colors cursor-pointer"
            >
              <span>첫 리퀘스트 작성하기</span>
              <ChevronRight className="w-4 h-4 text-[#718263]" />
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#E8EBE4]">
            {recent.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate({ page: 'request-detail', requestId: item.id })}
                className="w-full py-4 flex items-center justify-between gap-4 text-left hover:bg-[#F5F6F2]/60 -mx-3 px-3 rounded-xl transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  {item.referenceImages[0] ? (
                    <ProtectedImage
                      src={item.referenceImages[0].url}
                      alt={item.characterName}
                      className="w-12 h-12 rounded-xl object-cover border border-[#E8EBE4] shrink-0 bg-[#F5F6F2]"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-xl border border-[#E8EBE4] bg-[#F5F6F2] shrink-0 flex items-center justify-center text-[11px] text-[#858A80]">
                      자료 없음
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-[#333A32] truncate">
                      {item.characterName}
                    </p>
                    <p className="text-xs text-[#858A80] mt-0.5 tabular-nums">
                      {formatRequestNumber(item.requestNumber)} <span aria-hidden="true">·</span>{' '}
                      {item.userSequence}회차 <span aria-hidden="true">·</span>{' '}
                      {formatDateShort(item.createdAt)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`text-xs sm:text-sm ${getStatusTextStyle(item.status)}`}>
                    {item.status}
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#858A80]" />
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
