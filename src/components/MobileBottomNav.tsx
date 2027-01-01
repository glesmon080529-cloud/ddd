import { Home, FilePlus2, ListChecks, Users, LayoutDashboard } from 'lucide-react';
import type { AppRoute } from '../types';

interface MobileBottomNavProps {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  isAdminMode?: boolean;
}

export function MobileBottomNav({
  route,
  onNavigate,
  isAdminMode = false,
}: MobileBottomNavProps) {
  if (isAdminMode) {
    const isDash = route.page === 'admin-dashboard' || route.page === 'admin-request-detail';
    const isApplicants = route.page === 'admin-applicants';

    return (
      <nav
        aria-label="관리자 하단 메뉴"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E8EBE4] pb-safe"
      >
        <div className="grid grid-cols-2 h-14">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'admin-dashboard' })}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap cursor-pointer ${
              isDash ? 'text-[#718263] font-semibold' : 'text-[#858A80]'
            }`}
          >
            <LayoutDashboard className="w-4 h-4" />
            <span>대시보드</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'admin-applicants' })}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap cursor-pointer ${
              isApplicants ? 'text-[#718263] font-semibold' : 'text-[#858A80]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>신청자 목록</span>
          </button>
        </div>
      </nav>
    );
  }

  const isHome = route.page === 'home';
  const isNew = route.page === 'request-new' || route.page === 'request-edit';
  const isList =
    route.page === 'my-requests' ||
    route.page === 'request-detail' ||
    route.page === 'request-success';

  return (
    <nav
      aria-label="하단 메뉴"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E8EBE4] pb-safe"
    >
      <div className="grid grid-cols-3 h-14">
        <button
          type="button"
          onClick={() => onNavigate({ page: 'home' })}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap cursor-pointer ${
            isHome ? 'text-[#718263] font-semibold' : 'text-[#858A80]'
          }`}
        >
          <Home className="w-4 h-4" />
          <span>홈</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate({ page: 'request-new' })}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap cursor-pointer ${
            isNew ? 'text-[#718263] font-semibold' : 'text-[#858A80]'
          }`}
        >
          <FilePlus2 className="w-4 h-4" />
          <span>신청하기</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate({ page: 'my-requests' })}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] whitespace-nowrap cursor-pointer ${
            isList ? 'text-[#718263] font-semibold' : 'text-[#858A80]'
          }`}
        >
          <ListChecks className="w-4 h-4" />
          <span>내 신청 내역</span>
        </button>
      </div>
    </nav>
  );
}
