import { REQUEST_STATUSES, type RequestStatus } from '../types';
import { getStatusStepIndex } from '../utils/validation';

interface StatusProgressProps {
  status: RequestStatus;
}

export function StatusProgress({ status }: StatusProgressProps) {
  const activeIdx = getStatusStepIndex(status);

  return (
    <div className="w-full">
      <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
        {REQUEST_STATUSES.map((step, idx) => {
          const isReached = idx <= activeIdx;
          const isCurrent = idx === activeIdx;
          return (
            <div key={step} className="flex flex-col gap-2">
              <div
                className={`h-1.5 rounded-full transition-colors ${
                  isReached ? (isCurrent ? 'bg-[#718263]' : 'bg-[#AAB99B]') : 'bg-[#E8EBE4]'
                }`}
              />
              <span
                className={`text-[11px] sm:text-xs text-center leading-tight whitespace-nowrap ${
                  isCurrent
                    ? 'text-[#333A32] font-semibold'
                    : isReached
                      ? 'text-[#718263]'
                      : 'text-[#858A80]'
                }`}
              >
                {step}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
