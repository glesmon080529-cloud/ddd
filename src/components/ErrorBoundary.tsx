import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = { hasError: false };

  public static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  public componentDidCatch(error: Error): void {
    console.error('화면 오류:', error.message);
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[#F5F6F2] flex items-center justify-center px-5">
          <div className="w-full max-w-md bg-white border border-[#E8EBE4] rounded-2xl p-8 text-center">
            <h1 className="text-xl font-semibold text-[#333A32] mb-2">
              잠시 문제가 생겼어요
            </h1>
            <p className="text-sm text-[#858A80] mb-6 leading-relaxed">
              화면을 새로고침하면 정상적으로 다시 이용할 수 있어요.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-6 py-3 rounded-xl bg-[#718263] text-white text-sm font-medium hover:bg-[#5E6E52] transition-colors cursor-pointer"
            >
              새로고침
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
