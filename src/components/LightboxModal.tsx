import { useEffect } from 'react';
import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import { ProtectedImage } from './ProtectedImage';

interface LightboxModalProps {
  images: { url: string; label?: string }[];
  index: number;
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
}

export function LightboxModal({
  images,
  index,
  onClose,
  onChangeIndex,
}: LightboxModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && images.length > 1) {
        onChangeIndex((index - 1 + images.length) % images.length);
      }
      if (e.key === 'ArrowRight' && images.length > 1) {
        onChangeIndex((index + 1) % images.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, images.length, onClose, onChangeIndex]);

  if (!images.length) return null;
  const current = images[index] ?? images[0];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1F241E]/85 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="이미지 확대 보기"
      onClick={onClose}
    >
      <div
        className="relative max-w-4xl w-full flex flex-col items-center gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-full flex items-center justify-between text-white/90 px-1">
          <p className="text-sm truncate pr-4">
            {current.label || '이미지'}
            {images.length > 1 && (
              <span className="ml-2 text-xs text-white/70 tabular-nums">
                {index + 1} / {images.length}
              </span>
            )}
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="relative w-full flex items-center justify-center">
          {images.length > 1 && (
            <button
              type="button"
              onClick={() => onChangeIndex((index - 1 + images.length) % images.length)}
              aria-label="이전 이미지"
              className="absolute left-2 z-10 min-w-[44px] min-h-[44px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          )}
          <ProtectedImage
            src={current.url}
            alt={current.label || '확대 이미지'}
            className="max-h-[78dvh] max-w-full rounded-xl object-contain bg-black/20"
          />
          {images.length > 1 && (
            <button
              type="button"
              onClick={() => onChangeIndex((index + 1) % images.length)}
              aria-label="다음 이미지"
              className="absolute right-2 z-10 min-w-[44px] min-h-[44px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
