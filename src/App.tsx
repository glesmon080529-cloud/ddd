import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth } from './firebase';
import {
  checkIsAdmin,
  ensureUserProfile,
  signOutUser,
} from './services/authService';
import { getCachedUserProfile, subscribeUserProfile } from './services/requestService';
import { clearAllFirestoreCaches } from './services/firestoreCache';
import { type AppRoute, type UserProfile } from './types';
import { mapFirestoreErrorToKorean, SYNTHETIC_EMAIL_DOMAIN } from './utils/validation';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header } from './components/Header';
import { MobileBottomNav } from './components/MobileBottomNav';
import { Toast } from './components/Toast';
import { LoginPage } from './pages/LoginPage';

// Lazy-load secondary & admin pages so the initial login bundle stays minimal and fast
const UserHomePage = lazy(() =>
  import('./pages/UserHomePage').then((m) => ({ default: m.UserHomePage }))
);
const RequestFormPage = lazy(() =>
  import('./pages/RequestFormPage').then((m) => ({ default: m.RequestFormPage }))
);
const RequestSuccessPage = lazy(() =>
  import('./pages/RequestSuccessPage').then((m) => ({ default: m.RequestSuccessPage }))
);
const MyRequestsPage = lazy(() =>
  import('./pages/MyRequestsPage').then((m) => ({ default: m.MyRequestsPage }))
);
const RequestDetailPage = lazy(() =>
  import('./pages/RequestDetailPage').then((m) => ({ default: m.RequestDetailPage }))
);
const AdminLoginPage = lazy(() =>
  import('./pages/AdminLoginPage').then((m) => ({ default: m.AdminLoginPage }))
);
const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage }))
);
const AdminApplicantsPage = lazy(() =>
  import('./pages/AdminApplicantsPage').then((m) => ({ default: m.AdminApplicantsPage }))
);
const AdminRequestDetailPage = lazy(() =>
  import('./pages/AdminRequestDetailPage').then((m) => ({ default: m.AdminRequestDetailPage }))
);

function isAdminPath(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.pathname.startsWith('/admin') ||
    window.location.hash.startsWith('#/admin')
  );
}

function PageFallback() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-4">
      <div className="h-8 w-40 rounded-xl bg-[#F5F6F2] animate-pulse" />
      <div className="h-44 rounded-3xl bg-[#F5F6F2] animate-pulse" />
    </div>
  );
}

function AppContent() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [retryingProfile, setRetryingProfile] = useState(false);

  const [route, setRoute] = useState<AppRoute>(() =>
    isAdminPath() ? { page: 'admin-login' } : { page: 'login' }
  );
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showToast = useCallback((message: string, type: 'success' | 'error') => {
    setToast({ message, type });
    window.setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 3600);
  }, []);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    let active = true;
    const safetyTimer = window.setTimeout(() => {
      if (active) setAuthReady(true);
    }, 5000);

    const withTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
      Promise.race([
        promise,
        new Promise<T>((resolve) => window.setTimeout(() => resolve(fallback), ms)),
      ]);

    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      if (!active) return;
      window.clearTimeout(safetyTimer);
      setUser(currentUser);
      setProfileError(null);

      // No Firestore calls on unauthenticated login screen
      if (!currentUser) {
        clearAllFirestoreCaches();
        setIsAdmin(false);
        setProfile(null);
        setRoute((prev) =>
          prev.page.startsWith('admin-') ? { page: 'admin-login' } : { page: 'login' }
        );
        setAuthReady(true);
        return;
      }

      const adminFlag = await withTimeout(checkIsAdmin(currentUser), 4500, false);
      if (!active) return;
      setIsAdmin(adminFlag);

      if (adminFlag && (isAdminPath() || !currentUser.email?.endsWith(`@${SYNTHETIC_EMAIL_DOMAIN}`))) {
        setRoute((prev) =>
          prev.page.startsWith('admin-') && prev.page !== 'admin-login'
            ? prev
            : { page: 'admin-dashboard' }
        );
        setAuthReady(true);
        return;
      }

      // Reuse profile cached by LoginPage (0 extra reads). On cold page reload, let
      // subscribeUserProfile perform the single users/{uid} read instead of getDoc + onSnapshot.
      const cachedProfile = getCachedUserProfile(currentUser.uid);
      if (cachedProfile) {
        setProfile(cachedProfile);
        setProfileError(null);
      }

      setRoute((prev) => {
        if (prev.page === 'login' || prev.page === 'admin-login') {
          return { page: 'home' };
        }
        if (prev.page.startsWith('admin-') && !adminFlag) {
          return { page: 'home' };
        }
        return prev;
      });
      setAuthReady(true);
    });

    return () => {
      active = false;
      window.clearTimeout(safetyTimer);
      unsub();
    };
  }, [showToast]);

  // Keep only the single signed-in user's profile doc synced (1 ref-counted doc read)
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid || isAdmin || !user) return;
    let creatingFallback = false;
    const unsubProf = subscribeUserProfile(
      uid,
      (prof) => {
        if (prof) {
          setProfileError(null);
          setProfile((prev) => {
            if (
              prev &&
              prev.uid === prof.uid &&
              prev.username === prof.username &&
              prev.requestCount === prof.requestCount &&
              prev.lastRequestId === prof.lastRequestId
            ) {
              return prev;
            }
            return prof;
          });
        } else if (!creatingFallback) {
          // Rare case: authenticated user missing a users/{uid} doc — create once
          creatingFallback = true;
          ensureUserProfile(user, undefined, { forceRefresh: true })
            .then((created) => {
              setProfile(created);
              setProfileError(null);
            })
            .catch((err) => {
              const msg = mapFirestoreErrorToKorean(err);
              setProfileError(msg);
              showToast(msg, 'error');
            })
            .finally(() => {
              creatingFallback = false;
            });
        }
      },
      (err) => {
        const msg = mapFirestoreErrorToKorean(err);
        setProfileError(msg);
      }
    );
    return () => unsubProf();
  }, [authReady, uid, isAdmin, user, showToast]);

  const handleRetryProfile = useCallback(async () => {
    if (!user || retryingProfile) return;
    setRetryingProfile(true);
    setProfileError(null);
    try {
      const prof = await ensureUserProfile(user, undefined, { forceRefresh: true });
      setProfile(prof);
    } catch (err) {
      const msg = mapFirestoreErrorToKorean(err);
      setProfileError(msg);
      showToast(msg, 'error');
    } finally {
      setRetryingProfile(false);
    }
  }, [user, retryingProfile, showToast]);

  const handleLogout = useCallback(async () => {
    const wasAdmin = isAdmin;
    await signOutUser();
    setRoute(wasAdmin ? { page: 'admin-login' } : { page: 'login' });
    showToast('로그아웃되었어요.', 'success');
  }, [isAdmin, showToast]);

  if (!authReady) {
    return (
      <div className="min-h-dvh bg-[#FFFFFF] flex items-center justify-center">
        <div className="text-center space-y-2">
          <p className="text-lg font-bold text-[#333A32] tracking-tight">
            글수글수 리퀘박스
          </p>
          <p className="text-sm text-[#858A80]">불러오는 중...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    if (route.page === 'admin-login') {
      return (
        <>
          {toast && (
            <Toast
              message={toast.message}
              type={toast.type}
              onClose={() => setToast(null)}
            />
          )}
          <Suspense fallback={<PageFallback />}>
            <AdminLoginPage
              onSuccess={() => {
                showToast('관리자로 로그인되었어요.', 'success');
                navigate({ page: 'admin-dashboard' });
              }}
              onBackToUserLogin={() => navigate({ page: 'login' })}
            />
          </Suspense>
        </>
      );
    }

    return (
      <>
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        )}
        <LoginPage
          onSuccess={(prof, isNew) => {
            setProfile(prof);
            showToast(
              isNew
                ? `${prof.username} 아이디로 새 계정이 생성되었어요.`
                : `${prof.username}님, 다시 오신 걸 환영해요.`,
              'success'
            );
            navigate({ page: 'home' });
          }}
          onGoAdminLogin={() => navigate({ page: 'admin-login' })}
        />
      </>
    );
  }

  if (isAdmin && route.page.startsWith('admin-')) {
    return (
      <div className="min-h-dvh bg-[#F5F6F2]/50">
        {toast && (
          <Toast
            message={toast.message}
            type={toast.type}
            onClose={() => setToast(null)}
          />
        )}
        <Header
          route={route}
          onNavigate={navigate}
          isAdminMode
          onLogout={handleLogout}
        />
        <main>
          <Suspense fallback={<PageFallback />}>
            {route.page === 'admin-applicants' ? (
              <AdminApplicantsPage onNavigate={navigate} onToast={showToast} />
            ) : route.page === 'admin-request-detail' ? (
              <AdminRequestDetailPage
                requestId={route.requestId}
                onNavigate={navigate}
                onToast={showToast}
              />
            ) : (
              <AdminDashboardPage onNavigate={navigate} onToast={showToast} />
            )}
          </Suspense>
        </main>
        <MobileBottomNav route={route} onNavigate={navigate} isAdminMode />
      </div>
    );
  }

  if (!isAdmin && route.page.startsWith('admin-')) {
    return (
      <div className="min-h-dvh bg-[#F5F6F2] flex items-center justify-center p-5">
        <div className="max-w-md w-full bg-white border border-[#E8EBE4] rounded-3xl p-8 text-center">
          <h1 className="text-xl font-bold text-[#333A32]">접근 권한이 없어요</h1>
          <p className="text-sm text-[#858A80] mt-2">
            관리자 전용 페이지는 지정된 관리자 계정만 이용할 수 있어요.
          </p>
          <button
            type="button"
            onClick={() => navigate({ page: 'home' })}
            className="mt-6 min-h-[46px] px-6 rounded-2xl bg-[#718263] text-white text-sm font-semibold cursor-pointer"
          >
            홈으로 돌아가기
          </button>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-dvh bg-[#F5F6F2] flex items-center justify-center px-5">
        <div className="w-full max-w-sm bg-white border border-[#E8EBE4] rounded-3xl p-7 text-center space-y-4">
          <p className="text-lg font-bold text-[#333A32] tracking-tight">
            글수글수 리퀘박스
          </p>
          {profileError ? (
            <>
              <p className="text-sm text-[#7A382C] leading-relaxed">{profileError}</p>
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleRetryProfile}
                  disabled={retryingProfile}
                  className="w-full min-h-[46px] rounded-2xl bg-[#718263] hover:bg-[#5E6E52] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  {retryingProfile ? '다시 연결 중...' : '다시 시도'}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full min-h-[44px] rounded-2xl border border-[#E8EBE4] text-sm text-[#858A80] hover:text-[#333A32] hover:bg-[#F5F6F2] transition-colors cursor-pointer"
                >
                  로그인 화면으로 돌아가기
                </button>
              </div>
            </>
          ) : (
            <p className="text-sm text-[#858A80]">계정 정보를 준비하는 중...</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#FFFFFF]">
      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
      <Header
        route={route}
        onNavigate={navigate}
        username={profile.username}
        onLogout={handleLogout}
      />
      <main>
        <Suspense fallback={<PageFallback />}>
          {route.page === 'request-new' ? (
            <RequestFormPage
              profile={profile}
              onNavigate={navigate}
              onToast={showToast}
            />
          ) : route.page === 'request-edit' ? (
            <RequestFormPage
              key={route.requestId}
              profile={profile}
              editRequestId={route.requestId}
              onNavigate={navigate}
              onToast={showToast}
            />
          ) : route.page === 'request-success' ? (
            <RequestSuccessPage
              requestId={route.requestId}
              requestNumber={route.requestNumber}
              userSequence={route.userSequence}
              onNavigate={navigate}
            />
          ) : route.page === 'my-requests' ? (
            <MyRequestsPage
              profile={profile}
              onNavigate={navigate}
              onToast={showToast}
            />
          ) : route.page === 'request-detail' ? (
            <RequestDetailPage
              requestId={route.requestId}
              onNavigate={navigate}
              onToast={showToast}
            />
          ) : (
            <UserHomePage profile={profile} onNavigate={navigate} />
          )}
        </Suspense>
      </main>
      <MobileBottomNav route={route} onNavigate={navigate} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
