import { CheckCircle2, ArrowRight, FilePlus2 } from 'lucide-react';
import type { AppRoute } from '../types';
import { formatRequestNumber } from '../utils/validation';

interface RequestSuccessPageProps {
  requestId: string;
  requestNumber: number;
  userSequence: number;
  onNavigate: (route: AppRoute) => void;
}

export function RequestSuccessPage({
  requestId,
  requestNumber,
  userSequence,
  onNavigate,
}: RequestSuccessPageProps) {
  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 py-12 sm:py-16 pb-28">
      <div className="bg-white border border-[#E8EBE4] rounded-3xl p-7 sm:p-10 text-center">
        <div className="w-14 h-14 rounded-2xl bg-[#EEF2E9] text-[#718263] mx-auto flex items-center justify-center mb-5">
          <CheckCircle2 className="w-7 h-7" />
        </div>
        <h1 className="text-2xl font-bold text-[#333A32] tracking-tight">
          신청이 완료되었어요
        </h1>
        <p className="text-sm text-[#858A80] mt-2 leading-relaxed">
          소중한 캐릭터 자료가 안전하게 접수되었어요.
        </p>

        <div className="my-7 grid grid-cols-2 gap-3 text-left">
          <div className="rounded-2xl bg-[#F5F6F2] border border-[#E8EBE4] px-4 py-4">
            <p className="text-xs text-[#858A80]">리퀘스트 번호</p>
            <p className="text-xl font-bold text-[#333A32] font-mono tabular-nums mt-1">
              {formatRequestNumber(requestNumber)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#F5F6F2] border border-[#E8EBE4] px-4 py-4">
            <p className="text-xs text-[#858A80]">나의 신청 회차</p>
            <p className="text-xl font-bold text-[#718263] tabular-nums mt-1">
              {userSequence}회차
            </p>
          </div>
        </div>

        <p className="rounded-2xl bg-[#EEF2E9] border border-[#D6DEC9] px-4 py-3 text-sm text-[#333A32] mb-7">
          보낸 신청서는 작업이 시작되기 전까지 수정이 가능해요.
        </p>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'request-detail', requestId })}
            className="w-full min-h-[50px] rounded-2xl bg-[#718263] hover:bg-[#5E6E52] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>신청 내용 확인하기</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'my-requests' })}
            className="w-full min-h-[48px] rounded-2xl border border-[#E8EBE4] bg-white hover:bg-[#F5F6F2] text-sm font-medium text-[#333A32] transition-colors cursor-pointer"
          >
            내 신청 내역 보기
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'request-new' })}
            className="w-full min-h-[44px] rounded-2xl text-sm text-[#858A80] hover:text-[#333A32] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>새 리퀘스트 신청하기</span>
          </button>
        </div>
      </div>
    </div>
  );
}
