import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, FilePlus2, Image as ImageIcon, CheckCircle2 } from 'lucide-react';
import type { DocumentSnapshot } from 'firebase/firestore';
import {
  REQUEST_STATUSES,
  type AppRoute,
  type RequestItem,
  type RequestStatus,
  type UserProfile,
} from '../types';
import {
  EMPTY_CANVAS_IMAGE,
  canUserEditRequest,
  formatDateTime,
  formatRequestNumber,
  getStatusTextStyle,
  mapFirestoreErrorToKorean,
} from '../utils/validation';
import { USER_PAGE_SIZE, fetchUserRequestsPage } from '../services/requestService';
import { ProtectedImage } from '../components/ProtectedImage';

interface MyRequestsPageProps {
  profile: UserProfile;
  onNavigate: (route: AppRoute) => void;
  onToast: (message: string, type: 'success' | 'error') => void;
}

export function MyRequestsPage({
  profile,
  onNavigate,
  onToast,
}: MyRequestsPageProps) {
  const [filter, setFilter] = useState<'전체' | RequestStatus>('전체');
  const [items, setItems] = useState<RequestItem[]>([]);
  const [cursor, setCursor] = useState<DocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const loadFirstPage = useCallback(
    async (nextFilter: '전체' | RequestStatus, forceRefresh = false) => {
      if (profile.requestCount === 0) {
        setItems([]);
        setCursor(null);
        setHasMore(false);
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const res = await fetchUserRequestsPage(
          profile.uid,
          USER_PAGE_SIZE,
          null,
          nextFilter,
          { forceRefresh }
        );
        setItems(res.items);
        setCursor(res.lastDoc);
        setHasMore(res.hasMore);
      } catch (err) {
        onToast(mapFirestoreErrorToKorean(err), 'error');
      } finally {
        setLoading(false);
      }
    },
    [profile.uid, profile.requestCount, onToast]
  );

  useEffect(() => {
    void loadFirstPage(filter, false);
  }, [filter, profile.lastRequestId, loadFirstPage]);

  const handleLoadMore = async () => {
    if (!hasMore || loadingMore || !cursor) return;
    setLoadingMore(true);
    try {
      const res = await fetchUserRequestsPage(profile.uid, USER_PAGE_SIZE, cursor, filter);
      setItems((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...res.items.filter((x) => !seen.has(x.id))];
      });
      setCursor(res.lastDoc);
      setHasMore(res.hasMore);
    } catch (err) {
      onToast(mapFirestoreErrorToKorean(err), 'error');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 pb-24 md:pb-14 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#858A80]">
            아이디 <span className="font-mono text-[#333A32] font-medium">{profile.username}</span>{' '}
            <span aria-hidden="true">·</span> 지금까지 총{' '}
            <span className="text-[#718263] font-semibold tabular-nums">
              {profile.requestCount}회
            </span>{' '}
            신청했어요
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#333A32] tracking-tight mt-1">
            내 신청 내역
          </h1>
        </div>
        <button
          type="button"
          onClick={() => onNavigate({ page: 'request-new' })}
          className="min-h-[46px] px-5 rounded-2xl bg-[#718263] hover:bg-[#5E6E52] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <FilePlus2 className="w-4 h-4" />
          <span>새 신청하기</span>
        </button>
      </div>

      <p className="rounded-2xl bg-[#EEF2E9] border border-[#D6DEC9] px-4 py-3 text-sm text-[#333A32]">
        보낸 신청서는 작업이 시작되기 전까지 수정이 가능해요.
      </p>

      <div className="flex items-center gap-1 p-1 bg-[#F5F6F2] rounded-2xl border border-[#E8EBE4] overflow-x-auto">
        {(['전체', ...REQUEST_STATUSES] as const).map((tab) => {
          const active = filter === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setFilter(tab)}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active
                  ? 'bg-white text-[#333A32] shadow-xs'
                  : 'text-[#858A80] hover:text-[#333A32]'
              }`}
            >
              {tab}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-24 rounded-3xl bg-[#F5F6F2] border border-[#E8EBE4] animate-pulse"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-[#E8EBE4] rounded-3xl p-8 sm:p-12 text-center">
          <img
            src={EMPTY_CANVAS_IMAGE}
            alt="비어 있는 스케치북 일러스트"
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-40 h-30 object-cover rounded-2xl mx-auto mb-5 opacity-95"
          />
          <p className="text-base font-semibold text-[#333A32]">
            {filter === '전체'
              ? '아직 신청한 리퀘스트가 없어요'
              : `'${filter}' 상태의 신청서가 없어요`}
          </p>
          <p className="text-sm text-[#858A80] mt-1.5">
            {filter === '전체'
              ? '캐릭터 자료를 준비해서 첫 리퀘스트를 보내 보세요.'
              : '다른 진행 상태 탭을 확인해 주세요.'}
          </p>
          {filter === '전체' && (
            <button
              type="button"
              onClick={() => onNavigate({ page: 'request-new' })}
              className="mt-5 min-h-[46px] px-6 rounded-2xl bg-[#718263] hover:bg-[#5E6E52] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              리퀘스트 신청하기
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const editable = canUserEditRequest(item);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate({ page: 'request-detail', requestId: item.id })}
                className="w-full bg-white border border-[#E8EBE4] hover:border-[#AAB99B] rounded-3xl p-5 sm:p-6 text-left transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-4 min-w-0">
                  {item.referenceImages[0] ? (
                    <ProtectedImage
                      src={item.referenceImages[0].url}
                      alt={item.characterName}
                      className="w-16 h-16 rounded-2xl object-cover border border-[#E8EBE4] shrink-0 bg-[#F5F6F2]"
                    />
                  ) : item.artwork ? (
                    <div className="w-16 h-16 rounded-2xl border border-[#D6DEC9] bg-[#EEF2E9] shrink-0 flex items-center justify-center text-[#718263]">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                  ) : (
                    <div className="w-16 h-16 rounded-2xl border border-[#E8EBE4] bg-[#F5F6F2] shrink-0 flex items-center justify-center text-[#858A80]">
                      <ImageIcon className="w-5 h-5" />
                    </div>
                  )}

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#858A80] tabular-nums">
                      <span className="font-mono text-[#333A32] font-medium">
                        {formatRequestNumber(item.requestNumber)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{item.userSequence}회차</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateTime(item.createdAt)}</span>
                    </div>
                    <h2 className="text-base sm:text-lg font-bold text-[#333A32] truncate mt-1">
                      {item.characterName}
                    </h2>
                    <p className="text-sm text-[#858A80] line-clamp-1 mt-1">
                      {item.importantDetails}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-3 sm:pt-0 border-t sm:border-t-0 border-[#E8EBE4]">
                  <div className="text-left sm:text-right">
                    <p className={`text-sm ${getStatusTextStyle(item.status)}`}>
                      {item.status}
                    </p>
                    <p className="text-xs text-[#858A80] mt-0.5">
                      {item.artwork
                        ? '완성 그림 도착'
                        : editable
                          ? '수정 가능'
                          : '수정 잠김'}
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#858A80]" />
                </div>
              </button>
            );
          })}

          {hasMore && (
            <button
              type="button"
              onClick={handleLoadMore}
              disabled={loadingMore}
              className="w-full min-h-[48px] rounded-2xl border border-[#E8EBE4] bg-white hover:bg-[#F5F6F2] text-sm font-medium text-[#333A32] transition-colors cursor-pointer disabled:opacity-60"
            >
              {loadingMore ? '불러오는 중...' : '이전 신청 내역 더 보기'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
