import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Pencil,
  Lock,
  Download,
  ZoomIn,
} from 'lucide-react';
import type { AppRoute, RequestItem } from '../types';
import {
  canUserEditRequest,
  formatDateTime,
  formatFileSize,
  formatRequestNumber,
  getStatusDescription,
  getStatusTextStyle,
  mapFirestoreErrorToKorean,
} from '../utils/validation';
import { subscribeRequestDetail } from '../services/requestService';
import { downloadArtworkFile } from '../services/storageService';
import { StatusProgress } from '../components/StatusProgress';
import { LightboxModal } from '../components/LightboxModal';
import { DownloadNoticeModal } from '../components/DownloadNoticeModal';
import { ProtectedImage } from '../components/ProtectedImage';

interface RequestDetailPageProps {
  requestId: string;
  onNavigate: (route: AppRoute) => void;
  onToast: (message: string, type: 'success' | 'error') => void;
}

export function RequestDetailPage({
  requestId,
  onNavigate,
  onToast,
}: RequestDetailPageProps) {
  const [item, setItem] = useState<RequestItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [lightbox, setLightbox] = useState<{
    images: { url: string; label?: string }[];
    index: number;
  } | null>(null);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);

  // Single-document real-time listener: reflects status lock & artwork instantly while costing only 1 doc read
  useEffect(() => {
    setLoading(true);
    const unsub = subscribeRequestDetail(
      requestId,
      (docItem) => {
        setItem(docItem);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        onToast(mapFirestoreErrorToKorean(err), 'error');
      }
    );
    return () => unsub();
  }, [requestId, onToast]);

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-4">
        <div className="h-8 w-40 rounded-xl bg-[#F5F6F2] animate-pulse" />
        <div className="h-44 rounded-3xl bg-[#F5F6F2] animate-pulse" />
        <div className="h-60 rounded-3xl bg-[#F5F6F2] animate-pulse" />
      </div>
    );
  }

  if (!item) {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 py-16 text-center">
        <div className="bg-white border border-[#E8EBE4] rounded-3xl p-8">
          <h1 className="text-lg font-bold text-[#333A32]">신청서를 찾을 수 없어요</h1>
          <p className="text-sm text-[#858A80] mt-2">
            본인의 신청서만 열람할 수 있어요.
          </p>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'my-requests' })}
            className="mt-6 min-h-[46px] px-6 rounded-2xl bg-[#718263] text-white text-sm font-semibold cursor-pointer"
          >
            내 신청 내역으로 돌아가기
          </button>
        </div>
      </div>
    );
  }

  const editable = canUserEditRequest(item);

  const handleConfirmDownload = async () => {
    if (!item.artwork || downloading) return;
    setDownloading(true);
    try {
      await downloadArtworkFile(item.artwork, item.requestNumber);
      setDownloadModalOpen(false);
      onToast('완성 그림 다운로드를 시작했어요.', 'success');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : '다운로드에 실패했어요. 잠시 후 다시 시도해 주세요.';
      onToast(msg, 'error');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 pb-28 md:pb-16 space-y-5">
      <div>
        <button
          type="button"
          onClick={() => onNavigate({ page: 'my-requests' })}
          className="inline-flex items-center gap-1.5 text-sm text-[#858A80] hover:text-[#333A32] transition-colors mb-3 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>내 신청 내역</span>
        </button>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs text-[#858A80] tabular-nums">
              <span className="font-mono text-[#333A32] font-medium">
                {formatRequestNumber(item.requestNumber)}
              </span>{' '}
              <span aria-hidden="true">·</span> {item.userSequence}회차 신청{' '}
              {item.gender && (
                <>
                  <span aria-hidden="true">·</span> 성별 {item.gender}{' '}
                </>
              )}
              <span aria-hidden="true">·</span> {formatDateTime(item.createdAt)}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#333A32] tracking-tight mt-1">
              {item.characterName}
            </h1>
          </div>

          {editable && (
            <button
              type="button"
              onClick={() => onNavigate({ page: 'request-edit', requestId: item.id })}
              className="min-h-[46px] px-5 rounded-2xl border border-[#AAB99B] bg-[#EEF2E9] hover:bg-[#E1E8D8] text-[#333A32] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Pencil className="w-4 h-4 text-[#718263]" />
              <span>신청서 수정하기</span>
            </button>
          )}
        </div>
      </div>

      {editable ? (
        <div className="rounded-2xl bg-[#EEF2E9] border border-[#D6DEC9] px-4 py-3 text-sm text-[#333A32]">
          보낸 신청서는 작업이 시작되기 전까지 수정이 가능해요.
        </div>
      ) : (
        <div className="rounded-2xl bg-[#F5F6F2] border border-[#E8EBE4] px-4 py-3 text-sm text-[#333A32] flex items-center gap-2">
          <Lock className="w-4 h-4 text-[#718263] shrink-0" />
          <span>작업이 시작되어 신청서를 수정할 수 없어요.</span>
        </div>
      )}

      <section className="bg-white border border-[#E8EBE4] rounded-3xl p-6 sm:p-7 space-y-5">
        <div className="flex items-baseline justify-between gap-3">
          <div>
            <p className="text-xs text-[#858A80]">현재 진행 상태</p>
            <p className={`text-lg font-bold mt-0.5 ${getStatusTextStyle(item.status)}`}>
              {item.status}
            </p>
          </div>
          <p className="text-xs text-[#858A80] text-right">
            {getStatusDescription(item.status)}
          </p>
        </div>
        <StatusProgress status={item.status} />
      </section>

      {item.artwork && (
        <section className="bg-white border border-[#D6DEC9] rounded-3xl p-6 sm:p-7 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-[#333A32]">완성된 그림</h2>
              <p className="text-xs text-[#858A80] mt-0.5 tabular-nums">
                {item.artwork.name} <span aria-hidden="true">·</span>{' '}
                {formatFileSize(item.artwork.size)}
              </p>
            </div>
            <span className="text-xs text-[#718263] font-medium">본인·관리자 전용</span>
          </div>

          <div
            className="relative rounded-2xl overflow-hidden border border-[#E8EBE4] bg-[#F5F6F2] cursor-pointer group"
            onClick={() =>
              setLightbox({
                images: [{ url: item.artwork!.url, label: `${item.characterName} 완성 그림` }],
                index: 0,
              })
            }
          >
            <ProtectedImage
              src={item.artwork.url}
              alt={`${item.characterName} 완성 그림`}
              lazy={false}
              className="w-full max-h-[520px] object-contain bg-[#F5F6F2]"
            />
            <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/90 text-xs font-medium text-[#333A32]">
              <ZoomIn className="w-3.5 h-3.5" />
              크게 보기
            </span>
          </div>

          <button
            type="button"
            onClick={() => setDownloadModalOpen(true)}
            className="w-full min-h-[52px] rounded-2xl bg-[#718263] hover:bg-[#5E6E52] text-white text-[15px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>다운로드</span>
          </button>
        </section>
      )}

      <section className="bg-white border border-[#E8EBE4] rounded-3xl p-6 sm:p-7 space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base sm:text-lg font-bold text-[#333A32]">캐릭터 자료</h2>
          <span className="text-xs text-[#858A80] tabular-nums">
            {item.referenceImages.length}장
          </span>
        </div>

        {item.referenceImages.length === 0 ? (
          <p className="text-sm text-[#858A80]">첨부된 캐릭터 자료 사진이 없어요.</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {item.referenceImages.map((img, idx) => (
              <button
                key={img.id}
                type="button"
                onClick={() =>
                  setLightbox({
                    images: item.referenceImages.map((r) => ({ url: r.url, label: r.name })),
                    index: idx,
                  })
                }
                className="relative aspect-square rounded-2xl overflow-hidden border border-[#E8EBE4] bg-[#F5F6F2] cursor-pointer group"
              >
                <ProtectedImage
                  src={img.url}
                  alt={img.name}
                  className="w-full h-full object-cover"
                />
                <span className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-white/90 text-[#333A32] flex items-center justify-center opacity-90 group-hover:opacity-100">
                  <ZoomIn className="w-4 h-4" />
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="bg-[#EEF2E9] border border-[#D6DEC9] rounded-3xl p-6 sm:p-7 space-y-2.5">
        <h2 className="text-base sm:text-lg font-bold text-[#333A32]">
          놓치면 안 되는 중요한 부분
        </h2>
        <p className="text-[15px] text-[#333A32] whitespace-pre-wrap leading-relaxed">
          {item.importantDetails}
        </p>
      </section>

      <section className="bg-white border border-[#E8EBE4] rounded-3xl p-6 sm:p-7 space-y-2.5">
        <h2 className="text-base sm:text-lg font-bold text-[#333A32]">추가 요청사항</h2>
        {item.additionalNotes.trim() ? (
          <p className="text-[15px] text-[#333A32] whitespace-pre-wrap leading-relaxed">
            {item.additionalNotes}
          </p>
        ) : (
          <p className="text-sm text-[#858A80]">작성된 추가 요청사항이 없어요.</p>
        )}
      </section>

      <p className="text-xs text-[#858A80] text-center tabular-nums">
        신청 시각 {formatDateTime(item.createdAt)} <span aria-hidden="true">·</span> 마지막 수정{' '}
        {formatDateTime(item.updatedAt)}
      </p>

      {lightbox && (
        <LightboxModal
          images={lightbox.images}
          index={lightbox.index}
          onClose={() => setLightbox(null)}
          onChangeIndex={(nextIdx) => setLightbox({ ...lightbox, index: nextIdx })}
        />
      )}

      <DownloadNoticeModal
        open={downloadModalOpen}
        isDownloading={downloading}
        onClose={() => setDownloadModalOpen(false)}
        onConfirmDownload={handleConfirmDownload}
      />
    </div>
  );
}
