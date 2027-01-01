import { useCallback, useEffect, useState } from 'react';
import { Search, ChevronRight } from 'lucide-react';
import type { DocumentSnapshot } from 'firebase/firestore';
import type { AppRoute, RequestItem, UserProfile } from '../types';
import {
  formatDateTime,
  formatRequestNumber,
  getStatusTextStyle,
  mapFirestoreErrorToKorean,
} from '../utils/validation';
import {
  ADMIN_USER_PAGE_SIZE,
  fetchAdminUsersPage,
  fetchLatestRequestForUsers,
} from '../services/requestService';
import { useDebounce } from '../hooks/useDebounce';

interface AdminApplicantsPageProps {
  onNavigate: (route: AppRoute) => void;
  onToast: (message: string, type: 'success' | 'error') => void;
}

export function AdminApplicantsPage({ onNavigate, onToast }: AdminApplicantsPageProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [latestMap, setLatestMap] = useState<Record<string, RequestItem>>({});
  const [cursor, setCursor] = useState<DocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);

  const loadFirstPage = useCallback(
    async (term: string) => {
      setLoading(true);
      try {
        const res = await fetchAdminUsersPage({
          pageSize: ADMIN_USER_PAGE_SIZE,
          cursor: null,
          searchTerm: term,
        });
        setUsers(res.items);
        setCursor(res.lastDoc);
        setHasMore(res.hasMore);

        const latest = await fetchLatestRequestForUsers(res.items);
        setLatestMap(latest);
      } catch (err) {
        onToast(mapFirestoreErrorToKorean(err), 'error');
      } finally {
        setLoading(false);
      }
    },
    [onToast]
  );

  useEffect(() => {
    void loadFirstPage(debouncedSearch);
  }, [debouncedSearch, loadFirstPage]);

  const handleLoadMore = async () => {
    if (!hasMore || loadingMore || !cursor) return;
    setLoadingMore(true);
    try {
      const res = await fetchAdminUsersPage({
        pageSize: ADMIN_USER_PAGE_SIZE,
        cursor,
        searchTerm: debouncedSearch,
      });
      setUsers((prev) => {
        const seen = new Set(prev.map((x) => x.uid));
        return [...prev, ...res.items.filter((x) => !seen.has(x.uid))];
      });
      setCursor(res.lastDoc);
      setHasMore(res.hasMore);

      const latest = await fetchLatestRequestForUsers(res.items);
      setLatestMap((prev) => ({ ...prev, ...latest }));
    } catch (err) {
      onToast(mapFirestoreErrorToKorean(err), 'error');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 pb-24 md:pb-14 space-y-6">
      <div>
        <p className="text-xs text-[#718263] font-medium">관리자 전용</p>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#333A32] tracking-tight mt-0.5">
          신청자 목록
        </h1>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-[#858A80] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="사용자 아이디(정확히 입력) 또는 리퀘스트 번호 검색"
          className="w-full min-h-[48px] pl-11 pr-4 rounded-2xl border border-[#E8EBE4] bg-white text-sm text-[#333A32] placeholder:text-[#A3A89E] focus:border-[#718263] focus:outline-none"
        />
      </div>

      <section className="bg-white border border-[#E8EBE4] rounded-3xl overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-14 rounded-xl bg-[#F5F6F2] animate-pulse" />
            ))}
          </div>
        ) : users.length === 0 ? (
          <div className="p-12 text-center text-sm text-[#858A80]">
            조건에 맞는 신청자가 없어요.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[640px]">
                <thead>
                  <tr className="border-b border-[#E8EBE4] bg-[#F5F6F2] text-xs font-medium text-[#858A80]">
                    <th className="py-3.5 px-5">사용자 아이디</th>
                    <th className="py-3.5 px-4">누적 신청 횟수</th>
                    <th className="py-3.5 px-4">최근 신청 날짜</th>
                    <th className="py-3.5 px-4">현재 진행 상태</th>
                    <th className="py-3.5 px-5 text-right">신청 상세 보기</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8EBE4] text-sm">
                  {users.map((user) => {
                    const latest = latestMap[user.uid];
                    return (
                      <tr key={user.uid} className="hover:bg-[#F5F6F2]/50 transition-colors">
                        <td className="py-4 px-5 font-mono font-medium text-[#333A32]">
                          {user.username}
                        </td>
                        <td className="py-4 px-4 tabular-nums text-[#718263] font-semibold">
                          {user.requestCount}회
                        </td>
                        <td className="py-4 px-4 tabular-nums text-[#858A80]">
                          {latest ? (
                            <span>
                              {formatDateTime(latest.createdAt)}{' '}
                              <span className="font-mono text-xs text-[#333A32] ml-1">
                                {formatRequestNumber(latest.requestNumber)}
                              </span>
                            </span>
                          ) : user.lastRequestAt ? (
                            formatDateTime(user.lastRequestAt)
                          ) : (
                            '신청 내역 없음'
                          )}
                        </td>
                        <td className="py-4 px-4">
                          {latest ? (
                            <span className={getStatusTextStyle(latest.status)}>
                              {latest.status}
                            </span>
                          ) : (
                            <span className="text-[#858A80]">-</span>
                          )}
                        </td>
                        <td className="py-4 px-5 text-right">
                          {latest || user.lastRequestId ? (
                            <button
                              type="button"
                              onClick={() =>
                                onNavigate({
                                  page: 'admin-request-detail',
                                  requestId: latest?.id ?? user.lastRequestId!,
                                })
                              }
                              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#EEF2E9] hover:bg-[#DFE7D6] text-xs font-medium text-[#333A32] transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <span>상세 보기</span>
                              <ChevronRight className="w-3.5 h-3.5 text-[#718263]" />
                            </button>
                          ) : (
                            <span className="text-xs text-[#858A80]">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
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
