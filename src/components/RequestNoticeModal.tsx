import { useEffect } from 'react';
import { X, Send } from 'lucide-react';

interface RequestNoticeModalProps {
  open: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirmSubmit: () => void;
}

export function RequestNoticeModal({
  open,
  isSubmitting,
  onClose,
  onConfirmSubmit,
}: RequestNoticeModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isSubmitting, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#252B24]/45 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="request-notice-modal-title"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="w-full max-w-md bg-white border border-[#E8EBE4] rounded-3xl p-6 sm:p-7 shadow-[0_20px_60px_-24px_rgba(51,58,50,0.22)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-2">
          <h2
            id="request-notice-modal-title"
            className="text-xl font-bold text-[#333A32] tracking-tight"
          >
            신청 전 꼭 읽어주세요!
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="팝업 닫기"
            className="min-w-[40px] min-h-[40px] -mt-1 -mr-2 rounded-xl flex items-center justify-center text-[#858A80] hover:bg-[#F5F6F2] hover:text-[#333A32] transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="my-5 bg-[#EEF2E9] border border-[#D6DEC9] rounded-2xl p-4 sm:p-5 space-y-2 text-[15px] text-[#333A32] leading-relaxed font-medium">
          <p>무조건 모든 리퀘를 그리지 않아요.</p>
          <p>얼마나 기다렸든간에 저는 그걸 몰라요</p>
          <p>꼭 받고 싶으면 돈을 내세요 ㅎㅎ</p>
          <p>조르지 마세요</p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="sm:w-28 min-h-[48px] px-4 rounded-2xl border border-[#E8EBE4] bg-white text-sm font-medium text-[#858A80] hover:text-[#333A32] hover:bg-[#F5F6F2] transition-colors cursor-pointer disabled:opacity-50"
          >
            취소
          </button>
          <button
            type="button"
            onClick={onConfirmSubmit}
            disabled={isSubmitting}
            className="flex-1 min-h-[48px] px-5 rounded-2xl bg-[#718263] hover:bg-[#5E6E52] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
          >
            <Send className="w-4 h-4 shrink-0" />
            <span>{isSubmitting ? '전송 중...' : '확인했어요, 신청서를 보내요.'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
