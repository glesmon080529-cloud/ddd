import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, ArrowRight } from 'lucide-react';
import { signInOrCreateWithId } from '../services/authService';
import {
  mapAuthErrorToKorean,
  normalizeUsername,
  validatePassword,
  validateUsername,
} from '../utils/validation';
import type { UserProfile } from '../types';

interface LoginPageProps {
  onSuccess: (profile: UserProfile, isNewAccount: boolean) => void;
  onGoAdminLogin: () => void;
}

export function LoginPage({ onSuccess, onGoAdminLogin }: LoginPageProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const idError = validateUsername(username);
    if (idError) {
      setError(idError);
      return;
    }

    const pwError = validatePassword(password);
    if (pwError) {
      setError(pwError);
      return;
    }

    setSubmitting(true);
    try {
      const normalized = normalizeUsername(username);
      const { profile, isNewAccount } = await signInOrCreateWithId(normalized, password);
      onSuccess(profile, isNewAccount);
    } catch (err) {
      if (err instanceof Error && err.message === 'USERNAME_TAKEN') {
        setError('이미 사용 중인 아이디예요. 다른 아이디를 입력해 주세요.');
      } else {
        setError(mapAuthErrorToKorean(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#F5F6F2] flex flex-col">
      <header className="h-14 bg-white/95 border-b border-[#E8EBE4] px-4 sm:px-6 flex items-center justify-center">
        <span className="text-base sm:text-lg font-bold tracking-tight text-[#333A32] inline-flex items-center gap-2 whitespace-nowrap">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="text-[#718263]"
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
          글수글수 리퀘박스
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-md bg-white border border-[#E8EBE4] rounded-3xl p-6 sm:p-10">
          <div className="mb-7">
            <h1 className="text-2xl sm:text-[26px] font-bold text-[#333A32] tracking-tight">
              글수글수 리퀘박스
            </h1>
            <p className="text-sm text-[#858A80] mt-2 leading-relaxed">
              원하는 아이디와 비밀번호만 입력하면 바로 시작할 수 있어요.
            </p>
          </div>

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="login-username"
                  className="block text-sm font-medium text-[#333A32] mb-1.5"
                >
                  아이디
                </label>
                <input
                  id="login-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="예: rabbit, bluecat (영문 소문자·숫자)"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={submitting}
                  className="w-full min-h-[48px] px-4 rounded-2xl border border-[#E8EBE4] bg-[#FFFFFF] text-[15px] text-[#333A32] placeholder:text-[#A3A89E] focus:border-[#718263] focus:outline-none transition-colors"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-sm font-medium text-[#333A32] mb-1.5"
                >
                  비밀번호
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="6자 이상 입력해 주세요"
                    autoComplete="current-password"
                    disabled={submitting}
                    className="w-full min-h-[48px] pl-4 pr-12 rounded-2xl border border-[#E8EBE4] bg-[#FFFFFF] text-[15px] text-[#333A32] placeholder:text-[#A3A89E] focus:border-[#718263] focus:outline-none transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-xl flex items-center justify-center text-[#858A80] hover:text-[#333A32] hover:bg-[#F5F6F2] transition-colors cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="rounded-2xl bg-[#EEF2E9] border border-[#D6DEC9] px-4 py-3 text-[13px] text-[#333A32] leading-relaxed">
                처음 설정한 아이디와 비밀번호로 다음에 다시 로그인할 수 있어요.
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-2xl bg-[#FBF3F1] border border-[#E5C5BE] px-4 py-3 text-[13px] text-[#7A382C] leading-relaxed"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[50px] mt-1 rounded-2xl bg-[#718263] hover:bg-[#5E6E52] text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                <span>{submitting ? '로그인 확인 중...' : '로그인'}</span>
                {!submitting && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>

            <div className="mt-7 pt-5 border-t border-[#E8EBE4] flex items-center justify-between gap-4 text-xs text-[#858A80]">
              <span>별도의 이메일이나 전화번호가 필요 없어요.</span>
              <button
                type="button"
                onClick={onGoAdminLogin}
                className="whitespace-nowrap shrink-0 underline underline-offset-4 hover:text-[#333A32] transition-colors cursor-pointer"
              >
                관리자 로그인
              </button>
            </div>
        </div>
      </main>
    </div>
  );
}
