import { LogOut } from 'lucide-react';
import type { AppRoute } from '../types';

interface HeaderProps {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  username?: string | null;
  isAdminMode?: boolean;
  onLogout?: () => void;
}

export function Header({
  route,
  onNavigate,
  username,
  isAdminMode = false,
  onLogout,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-[#E8EBE4]">
      <div className="max-w-5xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8">
        <button
          type="button"
          onClick={() =>
            onNavigate(isAdminMode ? { page: 'admin-dashboard' } : { page: 'home' })
          }
          className="text-base sm:text-lg font-bold tracking-tight text-[#333A32] whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2 hover:text-[#718263] transition-colors"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="text-[#718263] shrink-0"
          >
            <path
              d="M12 21C12 21 5 15.5 5 9.5C5 6.46 7.46 4 10.5 4C11.34 4 12 4.35 12 4.35C12 4.35 12.66 4 13.5 4C16.54 4 19 6.46 19 9.5C19 15.5 12 21 12 21Z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path
              d="M12 8.5V16.5M12 12L9.5 10.2M12 13.5L14.5 11.7"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <span>글수글수 리퀘박스</span>
        </button>

        {isAdminMode ? (
          <nav className="hidden md:flex items-center gap-6 text-sm text-[#858A80]">
            <button
              type="button"
              onClick={() => onNavigate({ page: 'admin-dashboard' })}
              className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-[#333A32] ${
                route.page === 'admin-dashboard' ? 'text-[#333A32] font-semibold' : ''
              }`}
            >
              대시보드
            </button>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'admin-applicants' })}
              className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-[#333A32] ${
                route.page === 'admin-applicants' ? 'text-[#333A32] font-semibold' : ''
              }`}
            >
              신청자 목록
            </button>
          </nav>
        ) : (
          username && (
            <nav className="hidden md:flex items-center gap-6 text-sm text-[#858A80]">
              <button
                type="button"
                onClick={() => onNavigate({ page: 'home' })}
                className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-[#333A32] ${
                  route.page === 'home' ? 'text-[#333A32] font-semibold' : ''
                }`}
              >
                홈
              </button>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'request-new' })}
                className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-[#333A32] ${
                  route.page === 'request-new' || route.page === 'request-edit'
                    ? 'text-[#333A32] font-semibold'
                    : ''
                }`}
              >
                리퀘스트 신청
              </button>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'my-requests' })}
                className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:text-[#333A32] ${
                  route.page === 'my-requests' || route.page === 'request-detail'
                    ? 'text-[#333A32] font-semibold'
                    : ''
                }`}
              >
                내 신청 내역
              </button>
            </nav>
          )
        )}

        <div className="flex items-center gap-3 shrink-0">
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border border-[#E8EBE4] text-xs font-medium text-[#333A32] hover:bg-[#F5F6F2] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 text-[#718263]" />
              <span>로그아웃</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
