import { Check, AlertCircle } from 'lucide-react';

interface ToastProps {
  message: string;
  type: 'success' | 'error';
  onClose: () => void;
}

export function Toast({ message, type, onClose }: ToastProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-18 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md"
    >
      <button
        type="button"
        onClick={onClose}
        className={`w-full flex items-center gap-3 px-4 py-3.5 rounded-2xl border text-left text-sm font-medium shadow-[0_12px_32px_-16px_rgba(51,58,50,0.2)] cursor-pointer transition-colors ${
          type === 'success'
            ? 'bg-white border-[#D6DEC9] text-[#333A32]'
            : 'bg-white border-[#D8B4AD] text-[#7A382C]'
        }`}
      >
        {type === 'success' ? (
          <Check className="w-4 h-4 text-[#718263] shrink-0" />
        ) : (
          <AlertCircle className="w-4 h-4 text-[#9E493A] shrink-0" />
        )}
        <span className="leading-snug">{message}</span>
      </button>
    </div>
  );
}
