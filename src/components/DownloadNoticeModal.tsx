import { useEffect } from 'react';
import { X, Download } from 'lucide-react';

interface DownloadNoticeModalProps {
  open: boolean;
  isDownloading: boolean;
  onClose: () => void;
  onConfirmDownload: () => void;
}

const NOTICES = [
  '모든 작업물은 김글수에게 저작권이 있어요.',
  '그림에 작성된 아이디를 지우지 마세요.',
  '모든 작업물의 AI 학습은 금지되어 있어요.',
  '다음에도 놀러오세요!',
] as const;

export function DownloadNoticeModal({
  open,
  isDownloading,
  onClose,
  onConfirmDownload,
}: DownloadNoticeModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDownloading) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isDownloading, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#252B24]/45 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="download-modal-title"
      onClick={() => {
        if (!isDownloading) onClose();
      }}
    >
      <div
        className="w-full max-w-md bg-white border border-[#E8EBE4] rounded-3xl p-6 sm:p-7 shadow-[0_20px_60px_-24px_rgba(51,58,50,0.22)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-2">
          <div>
            <h2
              id="download-modal-title"
              className="text-xl font-bold text-[#333A32] tracking-tight"
            >
              작업물 다운로드
            </h2>
            <p className="text-sm text-[#858A80] mt-1">
              다운로드하기 전에 꼭 확인해 주세요.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isDownloading}
            aria-label="팝업 닫기"
            className="min-w-[40px] min-h-[40px] -mt-1 -mr-2 rounded-xl flex items-center justify-center text-[#858A80] hover:bg-[#F5F6F2] hover:text-[#333A32] transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <ol className="my-5 bg-[#EEF2E9] border border-[#D6DEC9] rounded-2xl p-4 sm:p-5 space-y-3">
          {NOTICES.map((line, idx) => (
            <li key={line} className="flex items-start gap-3 text-sm text-[#333A32] leading-relaxed">
              <span className="shrink-0 w-6 h-6 rounded-full bg-[#AAB99B] text-white text-xs font-semibold flex items-center justify-center tabular-nums mt-0.5">
                {idx + 1}
              </span>
              <span className="font-medium">{line}</span>
            </li>
          ))}
        </ol>

        <div className="flex flex-col-reverse sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isDownloading}
            className="sm:w-28 min-h-[48px] px-4 rounded-2xl border border-[#E8EBE4] bg-white text-sm font-medium text-[#858A80] hover:text-[#333A32] hover:bg-[#F5F6F2] transition-colors cursor-pointer disabled:opacity-50"
          >
            취소
          </button>
          <button
            type="button"
            onClick={onConfirmDownload}
            disabled={isDownloading}
            className="flex-1 min-h-[48px] px-5 rounded-2xl bg-[#718263] hover:bg-[#5E6E52] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{isDownloading ? '다운로드 중...' : '확인했고, 다운로드해요'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
