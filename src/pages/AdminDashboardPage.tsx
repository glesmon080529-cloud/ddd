import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, ChevronRight, Users, RefreshCw } from 'lucide-react';
import type { DocumentSnapshot } from 'firebase/firestore';
import {
  REQUEST_STATUSES,
  type AppRoute,
  type RequestItem,
  type RequestStatus,
} from '../types';
import {
  formatDateTime,
  formatRequestNumber,
  getStatusTextStyle,
  mapFirestoreErrorToKorean,
} from '../utils/validation';
import {
  ADMIN_REQUEST_PAGE_SIZE,
  bumpAdminStatusCounts,
  fetchAdminRequestsPage,
  fetchAdminStatusCounts,
  getCachedAdminStatusCounts,
  subscribeAdminLatestRequests,
  updateRequestStatusByAdmin,
  type AdminStatusCounts,
} from '../services/requestService';
import { useDebounce } from '../hooks/useDebounce';
import { ProtectedImage } from '../components/ProtectedImage';

interface AdminDashboardPageProps {
  onNavigate: (route: AppRoute) => void;
  onToast: (message: string, type: 'success' | 'error') => void;
}

const EMPTY_COUNTS: AdminStatusCounts = {
  전체: 0,
  '접수 완료': 0,
  '작업 대기': 0,
  '작업 중': 0,
  완성: 0,
  '전달 완료': 0,
};

export function AdminDashboardPage({ onNavigate, onToast }: AdminDashboardPageProps) {
  const cachedCountsInit = getCachedAdminStatusCounts();
  const [counts, setCounts] = useState<AdminStatusCounts>(cachedCountsInit ?? EMPTY_COUNTS);
  const [countsLoading, setCountsLoading] = useState(!cachedCountsInit);
  const [items, setItems] = useState<RequestItem[]>([]);
  const [cursor, setCursor] = useState<DocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [listLoading, setListLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [statusFilter, setStatusFilter] = useState<'전체' | RequestStatus>('전체');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const knownIdsRef = useRef<Set<string> | null>(null);
  const olderItemsRef = useRef<RequestItem[]>([]);

  const loadCounts = useCallback(async (forceRefresh = false) => {
    if (forceRefresh || !getCachedAdminStatusCounts()) {
      setCountsLoading(true);
    }
    try {
      const next = await fetchAdminStatusCounts({ forceRefresh });
      setCounts(next);
    } catch {
      // Keep previous counts if transient error occurs
    } finally {
      setCountsLoading(false);
    }
  }, []);

  const loadFirstPage = useCallback(
    async (filter: '전체' | RequestStatus, searchTerm: string, forceRefresh = false) => {
      setListLoading(true);
      try {
        const res = await fetchAdminRequestsPage({
          pageSize: ADMIN_REQUEST_PAGE_SIZE,
          cursor: null,
          statusFilter: filter,
          searchTerm,
          forceRefresh,
        });
        olderItemsRef.current = [];
        setItems(res.items);
        setCursor(res.lastDoc);
        setHasMore(res.hasMore);
      } catch (err) {
        onToast(mapFirestoreErrorToKorean(err), 'error');
      } finally {
        setListLoading(false);
      }
    },
    [onToast]
  );

  // Server-side counts reuse 90s cache (0 reads when returning from detail/applicants)
  useEffect(() => {
    void loadCounts(false);
  }, [loadCounts]);

  // Real-time top page listener when browsing (no search term); one-time cached query when searching
  useEffect(() => {
    const trimmedSearch = debouncedSearch.trim();
    if (trimmedSearch) {
      knownIdsRef.current = null;
      void loadFirstPage(statusFilter, trimmedSearch, false);
      return;
    }

    setListLoading(true);
    knownIdsRef.current = null;
    olderItemsRef.current = [];

    const unsub = subscribeAdminLatestRequests({
      pageSize: ADMIN_REQUEST_PAGE_SIZE,
      statusFilter,
      onData: (res, meta) => {
        const liveIds = new Set(res.items.map((x) => x.id));
        if (!meta.fromCache && knownIdsRef.current !== null && statusFilter === '전체') {
          const arrivals = res.items.filter((x) => !knownIdsRef.current!.has(x.id));
          if (arrivals.length > 0) {
            const newest = arrivals[0];
            onToast(`새 리퀘스트 ${formatRequestNumber(newest.requestNumber)}가 도착했어요.`, 'success');
            // Update counts locally instead of re-running 5–6 count queries
            const bumped = bumpAdminStatusCounts(arrivals.map((a) => a.status));
            if (bumped) {
              setCounts(bumped);
            }
          }
        }
        knownIdsRef.current = liveIds;

        const preservedOlder = olderItemsRef.current.filter((x) => !liveIds.has(x.id));
        setItems([...res.items, ...preservedOlder]);
        if (olderItemsRef.current.length === 0) {
          setCursor(res.lastDoc);
          setHasMore(res.hasMore);
        }
        setListLoading(false);
      },
      onError: (err) => {
        setListLoading(false);
        onToast(mapFirestoreErrorToKorean(err), 'error');
      },
    });

    return () => {
      unsub();
    };
  }, [statusFilter, debouncedSearch, loadFirstPage, onToast]);

  const handleLoadMore = async () => {
    if (!hasMore || loadingMore || !cursor) return;
    setLoadingMore(true);
    try {
      const res = await fetchAdminRequestsPage({
        pageSize: ADMIN_REQUEST_PAGE_SIZE,
        cursor,
        statusFilter,
        searchTerm: debouncedSearch,
      });
      const seenOlder = new Set(olderItemsRef.current.map((x) => x.id));
      const newOlder = res.items.filter((x) => !seenOlder.has(x.id));
      olderItemsRef.current = [...olderItemsRef.current, ...newOlder];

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

  const handleRefresh = async () => {
    await Promise.all([loadCounts(true), loadFirstPage(statusFilter, debouncedSearch, true)]);
  };

  const handleQuickStatus = async (item: RequestItem, next: RequestStatus) => {
    if (item.status === next || updatingId) return;
    const prevStatus = item.status;
    setUpdatingId(item.id);
    try {
      const { isLocked } = await updateRequestStatusByAdmin(item, next);
      // Targeted local update: zero full-list refetch
      setCounts((prev) => ({
        ...prev,
        [prevStatus]: Math.max(0, prev[prevStatus] - 1),
        [next]: prev[next] + 1,
      }));
      setItems((prev) => {
        if (statusFilter !== '전체' && next !== statusFilter) {
          return prev.filter((x) => x.id !== item.id);
        }
        return prev.map((x) =>
          x.id === item.id ? { ...x, status: next, isLocked } : x
        );
      });
      onToast(
        next === '작업 중'
          ? `${formatRequestNumber(item.requestNumber)} 작업을 시작했어요. 사용자 수정이 잠겼어요.`
          : `${formatRequestNumber(item.requestNumber)} 상태를 '${next}'으로 변경했어요.`,
        'success'
      );
    } catch (err) {
      onToast(mapFirestoreErrorToKorean(err), 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 pb-24 md:pb-14 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#718263] font-medium">관리자 전용</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#333A32] tracking-tight mt-0.5">
            리퀘스트 대시보드
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={listLoading || countsLoading}
            className="min-h-[44px] px-3.5 rounded-2xl border border-[#E8EBE4] bg-white hover:bg-[#F5F6F2] text-sm text-[#333A32] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            aria-label="새로고침"
          >
            <RefreshCw className={`w-4 h-4 text-[#718263] ${listLoading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">새로고침</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'admin-applicants' })}
            className="min-h-[44px] px-4 rounded-2xl border border-[#E8EBE4] bg-white hover:bg-[#F5F6F2] text-sm font-medium text-[#333A32] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Users className="w-4 h-4 text-[#718263]" />
            <span>신청자 목록 보기</span>
          </button>
        </div>
      </div>

      {/* 서버 집계 기반 6개 현황 카드 */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {(['전체', ...REQUEST_STATUSES] as const).map((key) => {
          const active = statusFilter === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`rounded-2xl px-4 py-4 border text-left transition-colors cursor-pointer ${
                active
                  ? 'bg-[#EEF2E9] border-[#AAB99B]'
                  : 'bg-white border-[#E8EBE4] hover:bg-[#F5F6F2]'
              }`}
            >
              <p className="text-xs text-[#858A80] whitespace-nowrap">
                {key === '전체' ? '전체 신청 수' : key}
              </p>
              <p className="text-2xl font-bold text-[#333A32] mt-1 tabular-nums">
                {countsLoading ? '–' : counts[key]}
              </p>
            </button>
          );
        })}
      </section>

      {/* 디바운스 검색 */}
      <div className="relative">
        <Search className="w-4 h-4 text-[#858A80] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="아이디(정확히 입력) 또는 리퀘스트 번호(예: 1, 0001) 검색"
          className="w-full min-h-[48px] pl-11 pr-4 rounded-2xl border border-[#E8EBE4] bg-white text-sm text-[#333A32] placeholder:text-[#A3A89E] focus:border-[#718263] focus:outline-none"
        />
      </div>

      {/* 페이지네이션 신청 내역 */}
      <section className="bg-white border border-[#E8EBE4] rounded-3xl overflow-hidden">
        {listLoading ? (
          <div className="p-8 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-16 rounded-2xl bg-[#F5F6F2] animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center text-sm text-[#858A80]">
            조건에 맞는 리퀘스트가 없어요.
          </div>
        ) : (
          <>
            <div className="divide-y divide-[#E8EBE4]">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#F5F6F2]/50 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate({ page: 'admin-request-detail', requestId: item.id })
                    }
                    className="flex items-start sm:items-center gap-3.5 text-left min-w-0 flex-1 cursor-pointer"
                  >
                    {item.referenceImages[0] ? (
                      <ProtectedImage
                        src={item.referenceImages[0].url}
                        alt={item.characterName}
                        className="w-14 h-14 rounded-2xl object-cover border border-[#E8EBE4] shrink-0 bg-[#F5F6F2]"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-2xl border border-[#E8EBE4] bg-[#F5F6F2] shrink-0 flex items-center justify-center text-[11px] text-[#858A80]">
                        자료 없음
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#858A80] tabular-nums">
                        <span className="font-mono font-medium text-[#333A32]">
                          {formatRequestNumber(item.requestNumber)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[#718263] font-medium">
                          {item.username}
                        </span>
                        {item.gender && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{item.gender}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{item.userSequence}회차</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateTime(item.createdAt)}</span>
                      </div>
                      <p className="text-base font-bold text-[#333A32] truncate mt-1">
                        {item.characterName}
                      </p>
                      <p className="text-xs text-[#858A80] line-clamp-1 mt-0.5">
                        {item.importantDetails}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center justify-between lg:justify-end gap-2.5 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-[#E8EBE4]">
                    <select
                      aria-label={`${formatRequestNumber(item.requestNumber)} 상태 변경`}
                      value={item.status}
                      disabled={updatingId === item.id}
                      onChange={(e) =>
                        handleQuickStatus(item, e.target.value as RequestStatus)
                      }
                      className={`min-h-[40px] px-3 rounded-xl border border-[#E8EBE4] bg-white text-xs sm:text-sm cursor-pointer focus:border-[#718263] focus:outline-none ${getStatusTextStyle(
                        item.status
                      )}`}
                    >
                      {REQUEST_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() =>
                        onNavigate({ page: 'admin-request-detail', requestId: item.id })
                      }
                      className="min-h-[40px] px-3.5 rounded-xl bg-[#EEF2E9] hover:bg-[#DFE7D6] text-xs sm:text-sm font-medium text-[#333A32] inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>상세</span>
                      <ChevronRight className="w-3.5 h-3.5 text-[#718263]" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {hasMore && (
              <div className="p-4 border-t border-[#E8EBE4] text-center">
                <button
                  type="button"
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  className="min-h-[44px] px-6 rounded-2xl border border-[#E8EBE4] bg-[#F5F6F2] hover:bg-[#EEF2E9] text-sm font-medium text-[#333A32] transition-colors cursor-pointer disabled:opacity-60"
                >
                  {loadingMore ? '불러오는 중...' : '더 보기'}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
