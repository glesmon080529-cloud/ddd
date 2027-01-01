import { useState } from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { signInAdminWithGoogle } from '../services/authService';
import { mapAuthErrorToKorean } from '../utils/validation';

interface AdminLoginPageProps {
  onSuccess: () => void;
  onBackToUserLogin: () => void;
}

export function AdminLoginPage({ onSuccess, onBackToUserLogin }: AdminLoginPageProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const { isAdmin } = await signInAdminWithGoogle();
      if (!isAdmin) {
        setError('관리자 권한이 없는 계정이에요. 지정된 관리자 계정으로 로그인해 주세요.');
        return;
      }
      onSuccess();
    } catch (err) {
      setError(mapAuthErrorToKorean(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#F5F6F2] flex flex-col">
      <header className="h-14 bg-white/95 border-b border-[#E8EBE4] px-4 sm:px-6 flex items-center justify-center">
        <span className="text-base sm:text-lg font-bold tracking-tight text-[#333A32] whitespace-nowrap">
          글수글수 리퀘박스
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md bg-white border border-[#E8EBE4] rounded-3xl p-7 sm:p-9">
          <button
            type="button"
            onClick={onBackToUserLogin}
            className="inline-flex items-center gap-1.5 text-sm text-[#858A80] hover:text-[#333A32] transition-colors mb-5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>사용자 로그인으로</span>
          </button>

          <div className="w-12 h-12 rounded-2xl bg-[#EEF2E9] text-[#718263] flex items-center justify-center mb-4">
            <ShieldCheck className="w-6 h-6" />
          </div>

          <h1 className="text-2xl font-bold text-[#333A32] tracking-tight">
            관리자 인증
          </h1>
          <p className="text-sm text-[#858A80] mt-2 leading-relaxed">
            일반 사용자 계정과 완전히 분리된 관리자 전용 공간이에요. 지정된 관리자 계정으로 인증해 주세요.
          </p>

          {error && (
            <div
              role="alert"
              className="mt-5 rounded-2xl bg-[#FBF3F1] border border-[#E5C5BE] px-4 py-3 text-sm text-[#7A382C]"
            >
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="w-full min-h-[50px] mt-6 rounded-2xl bg-[#718263] hover:bg-[#5E6E52] text-white text-[15px] font-semibold transition-colors cursor-pointer disabled:opacity-60"
          >
            {loading ? '인증 확인 중...' : '관리자 계정으로 로그인'}
          </button>

          <p className="mt-5 text-xs text-[#858A80] leading-relaxed">
            관리자 권한은 보안 규칙과 서버 측 인증으로 보호되며, 일반 사용자가 임의로 부여하거나 변경할 수 없어요.
          </p>
        </div>
      </main>
    </div>
  );
}
