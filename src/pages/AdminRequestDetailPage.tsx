import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  ZoomIn,
  Upload,
  Lock,
  Check,
  X,
} from 'lucide-react';
import type { AppRoute, RequestItem, RequestStatus, UserProfile } from '../types';
import {
  MAX_ARTWORK_FILE_SIZE,
  formatDateTime,
  formatFileSize,
  formatRequestNumber,
  getStatusTextStyle,
  isValidImageFile,
  mapFirestoreErrorToKorean,
  mapStorageErrorToKorean,
} from '../utils/validation';
import {
  getUserProfileOnce,
  saveArtworkByAdmin,
  subscribeRequestDetail,
  updateRequestStatusByAdmin,
} from '../services/requestService';
import { isUploadAbortedError, uploadArtworkImage } from '../services/storageService';
import { LightboxModal } from '../components/LightboxModal';
import { ProtectedImage } from '../components/ProtectedImage';

interface AdminRequestDetailPageProps {
  requestId: string;
  onNavigate: (route: AppRoute) => void;
  onToast: (message: string, type: 'success' | 'error') => void;
}

const ADMIN_ACTION_BUTTONS: { label: string; status: RequestStatus }[] = [
  { label: '접수 완료', status: '접수 완료' },
  { label: '작업 대기', status: '작업 대기' },
  { label: '작업 시작', status: '작업 중' },
  { label: '완성', status: '완성' },
  { label: '전달 완료', status: '전달 완료' },
];

export function AdminRequestDetailPage({
  requestId,
  onNavigate,
  onToast,
}: AdminRequestDetailPageProps) {
  const [item, setItem] = useState<RequestItem | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatingStatus, setUpdatingStatus] = useState<RequestStatus | null>(null);
  const [selectedArtwork, setSelectedArtwork] = useState<{
    file: File;
    previewUrl: string;
  } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadingArtwork, setUploadingArtwork] = useState(false);
  const [artworkError, setArtworkError] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{
    images: { url: string; label?: string }[];
    index: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
    };
  }, []);

  // Fetch ONLY this single request (1 doc listener) and its applicant profile (cached)
  useEffect(() => {
    setLoading(true);
    const unsub = subscribeRequestDetail(
      requestId,
      (docItem) => {
        setItem(docItem);
        setLoading(false);
        if (docItem?.userId) {
          void getUserProfileOnce(docItem.userId).then((prof) => {
            if (prof) setUserProfile(prof);
          });
        }
      },
      (err) => {
        setLoading(false);
        onToast(mapFirestoreErrorToKorean(err), 'error');
      }
    );
    return () => unsub();
  }, [requestId, onToast]);

  useEffect(() => {
    return () => {
      if (selectedArtwork?.previewUrl) {
        URL.revokeObjectURL(selectedArtwork.previewUrl);
      }
    };
  }, [selectedArtwork]);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-4">
        <div className="h-8 w-44 rounded-xl bg-[#F5F6F2] animate-pulse" />
        <div className="h-44 rounded-3xl bg-[#F5F6F2] animate-pulse" />
        <div className="h-64 rounded-3xl bg-[#F5F6F2] animate-pulse" />
      </div>
    );
  }

  if (!item) {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 py-16 text-center">
        <div className="bg-white border border-[#E8EBE4] rounded-3xl p-8">
          <h1 className="text-lg font-bold text-[#333A32]">신청서를 찾을 수 없어요</h1>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'admin-dashboard' })}
            className="mt-5 min-h-[46px] px-6 rounded-2xl bg-[#718263] text-white text-sm font-semibold cursor-pointer"
          >
            대시보드로 돌아가기
          </button>
        </div>
      </div>
    );
  }

  const totalUserCount = Math.max(userProfile?.requestCount ?? 0, item.userSequence);

  const handleStatusChange = async (next: RequestStatus) => {
    if (updatingStatus || item.status === next) return;
    setUpdatingStatus(next);
    try {
      await updateRequestStatusByAdmin(item, next);
      onToast(
        next === '작업 중'
          ? '작업을 시작했어요. 해당 신청서의 사용자 수정이 잠겼어요.'
          : `작업 상태를 '${next}'으로 변경했어요.`,
        'success'
      );
    } catch (err) {
      onToast(mapFirestoreErrorToKorean(err), 'error');
    } finally {
      setUpdatingStatus(null);
    }
  };

  const handleArtworkFilePick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setArtworkError(null);
    if (!file) return;

    const check = isValidImageFile(file, MAX_ARTWORK_FILE_SIZE);
    if (!check.ok) {
      setArtworkError(check.error);
      return;
    }

    if (selectedArtwork?.previewUrl) {
      URL.revokeObjectURL(selectedArtwork.previewUrl);
    }
    setSelectedArtwork({ file, previewUrl: URL.createObjectURL(file) });
  };

  const handleCancelArtworkUpload = () => {
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
  };

  const handleUploadArtwork = async () => {
    if (!selectedArtwork || uploadingArtwork) return;
    setArtworkError(null);
    setUploadingArtwork(true);
    setUploadProgress(5);

    const controller = new AbortController();
    uploadAbortRef.current = controller;

    try {
      const meta = await uploadArtworkImage(
        item.userId,
        item.id,
        selectedArtwork.file,
        (pct) => setUploadProgress(pct),
        controller.signal
      );
      await saveArtworkByAdmin(item, meta);
      URL.revokeObjectURL(selectedArtwork.previewUrl);
      setSelectedArtwork(null);
      setUploadProgress(null);
      onToast('완성 그림을 업로드했고 상태를 완성으로 변경했어요.', 'success');
    } catch (err) {
      if (isUploadAbortedError(err)) {
        setUploadProgress(null);
        setArtworkError('업로드를 취소했어요.');
        return;
      }
      const raw = err instanceof Error ? err.message : '';
      const msg =
        raw.includes('Storage') ||
        raw.includes('형식') ||
        raw.includes('크기') ||
        raw.includes('용량') ||
        raw.includes('지연') ||
        raw.includes('네트워크') ||
        raw.includes('권한') ||
        raw.includes('로그인') ||
        raw.includes('업로드')
          ? raw
          : raw.startsWith('{') || raw.includes('permission-denied') || raw.includes('Quota')
            ? mapFirestoreErrorToKorean(err)
            : mapStorageErrorToKorean(err);
      setArtworkError(msg);
      onToast(msg, 'error');
    } finally {
      uploadAbortRef.current = null;
      setUploadingArtwork(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 pb-28 md:pb-16 space-y-5">
      <div>
        <button
          type="button"
          onClick={() => onNavigate({ page: 'admin-dashboard' })}
          className="inline-flex items-center gap-1.5 text-sm text-[#858A80] hover:text-[#333A32] transition-colors mb-3 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>대시보드</span>
        </button>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <p className="text-xs text-[#858A80] tabular-nums">
              전체 번호{' '}
              <span className="font-mono text-[#333A32] font-semibold">
                {formatRequestNumber(item.requestNumber)}
              </span>{' '}
              <span aria-hidden="true">·</span> {formatDateTime(item.createdAt)}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#333A32] tracking-tight mt-1">
              {item.characterName}
            </h1>
          </div>
          <div className="text-left sm:text-right">
            <p className={`text-base ${getStatusTextStyle(item.status)}`}>{item.status}</p>
            <p className="text-xs text-[#858A80] mt-0.5 flex items-center sm:justify-end gap-1">
              {item.isLocked && <Lock className="w-3 h-3 text-[#718263]" />}
              <span>{item.isLocked ? '사용자 수정 잠김' : '사용자 수정 가능'}</span>
            </p>
          </div>
        </div>
      </div>

      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="bg-[#F5F6F2] border border-[#E8EBE4] rounded-2xl px-4 py-4">
          <p className="text-xs text-[#858A80]">신청자 아이디</p>
          <p className="text-base font-bold font-mono text-[#333A32] mt-1 truncate">
            {item.username}
          </p>
        </div>
        <div className="bg-[#F5F6F2] border border-[#E8EBE4] rounded-2xl px-4 py-4">
          <p className="text-xs text-[#858A80]">캐릭터 성별</p>
          <p className="text-base font-bold text-[#333A32] mt-1">
            {item.gender || '미지정'}
          </p>
        </div>
        <div className="bg-[#F5F6F2] border border-[#E8EBE4] rounded-2xl px-4 py-4">
          <p className="text-xs text-[#858A80]">누적 신청 횟수</p>
          <p className="text-base font-bold text-[#718263] mt-1 tabular-nums">
            총 {totalUserCount}회
          </p>
        </div>
        <div className="bg-[#F5F6F2] border border-[#E8EBE4] rounded-2xl px-4 py-4">
          <p className="text-xs text-[#858A80]">이번 신청 회차</p>
          <p className="text-base font-bold text-[#333A32] mt-1 tabular-nums">
            {item.userSequence}회차
          </p>
        </div>
        <div className="bg-[#F5F6F2] border border-[#E8EBE4] rounded-2xl px-4 py-4">
          <p className="text-xs text-[#858A80]">리퀘스트 번호</p>
          <p className="text-base font-bold font-mono text-[#333A32] mt-1 tabular-nums">
            {formatRequestNumber(item.requestNumber)}
          </p>
        </div>
      </section>

      <section className="bg-white border border-[#E8EBE4] rounded-3xl p-6 sm:p-7 space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-base sm:text-lg font-bold text-[#333A32]">작업 상태 변경</h2>
          <span className="text-xs text-[#858A80]">
            &lsquo;작업 시작&rsquo;을 누르면 사용자 수정이 잠겨요.
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {ADMIN_ACTION_BUTTONS.map((btn) => {
            const active = item.status === btn.status;
            const busy = updatingStatus === btn.status;
            return (
              <button
                key={btn.status}
                type="button"
                disabled={updatingStatus !== null}
                onClick={() => handleStatusChange(btn.status)}
                className={`min-h-[46px] px-3 rounded-2xl border text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                  active
                    ? 'bg-[#718263] border-[#718263] text-white'
                    : 'bg-white border-[#E8EBE4] text-[#333A32] hover:bg-[#EEF2E9] hover:border-[#AAB99B]'
                }`}
              >
                {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                <span>{busy ? '변경 중' : btn.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="bg-[#EEF2E9] border border-[#D6DEC9] rounded-3xl p-6 sm:p-7 space-y-2.5">
        <h2 className="text-base sm:text-lg font-bold text-[#333A32]">
          놓치면 안 되는 중요한 부분
        </h2>
        <p className="text-[15px] text-[#333A32] whitespace-pre-wrap leading-relaxed">
          {item.importantDetails}
        </p>
      </section>

      <section className="bg-white border border-[#E8EBE4] rounded-3xl p-6 sm:p-7 space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base sm:text-lg font-bold text-[#333A32]">캐릭터 자료 이미지</h2>
          <span className="text-xs text-[#858A80] tabular-nums">
            {item.referenceImages.length > 3
              ? `${item.referenceImages.length}장 (기존 첨부)`
              : `${item.referenceImages.length} / 3장`}
          </span>
        </div>

        {item.referenceImages.length === 0 ? (
          <p className="text-sm text-[#858A80]">첨부된 참고 이미지가 없어요.</p>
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
                <span className="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-white/95 text-[#333A32] flex items-center justify-center">
                  <ZoomIn className="w-4 h-4" />
                </span>
              </button>
            ))}
          </div>
        )}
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

      <section className="bg-white border border-[#D6DEC9] rounded-3xl p-6 sm:p-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
          <h2 className="text-base sm:text-lg font-bold text-[#333A32]">완성 그림 업로드</h2>
          <span className="text-xs text-[#858A80]">
            JPG, JPEG, PNG, WEBP · 최대 10MB · 업로드 시 자동으로 &lsquo;완성&rsquo; 전환
          </span>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
          onChange={handleArtworkFilePick}
          className="hidden"
        />

        {item.artwork && !selectedArtwork && (
          <div className="space-y-3">
            <div
              className="rounded-2xl overflow-hidden border border-[#E8EBE4] bg-[#F5F6F2] cursor-pointer"
              onClick={() =>
                setLightbox({
                  images: [{ url: item.artwork!.url, label: item.artwork!.name }],
                  index: 0,
                })
              }
            >
              <ProtectedImage
                src={item.artwork.url}
                alt="업로드된 완성 그림"
                lazy={false}
                className="w-full max-h-[420px] object-contain"
              />
            </div>
            <p className="text-xs text-[#858A80] tabular-nums">
              현재 전달된 파일: {item.artwork.name} ({formatFileSize(item.artwork.size)})
            </p>
          </div>
        )}

        {selectedArtwork && (
          <div className="space-y-3">
            <div className="relative rounded-2xl overflow-hidden border border-[#AAB99B] bg-[#F5F6F2]">
              <img
                src={selectedArtwork.previewUrl}
                alt="업로드할 완성 그림 미리보기"
                className="w-full max-h-[420px] object-contain"
              />
              {!uploadingArtwork && (
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(selectedArtwork.previewUrl);
                    setSelectedArtwork(null);
                  }}
                  aria-label="선택 취소"
                  className="absolute top-3 right-3 w-9 h-9 rounded-full bg-[#333A32]/75 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <p className="text-xs text-[#858A80] tabular-nums">
              {selectedArtwork.file.name} ({formatFileSize(selectedArtwork.file.size)})
            </p>
            {uploadProgress !== null && (
              <div className="space-y-1.5">
                <div className="w-full h-2 bg-[#E8EBE4] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#718263] transition-all"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
                <p className="text-xs text-[#718263] font-medium tabular-nums">
                  업로드 진행률 {uploadProgress}%
                </p>
              </div>
            )}
          </div>
        )}

        {artworkError && (
          <div
            role="alert"
            className="rounded-2xl bg-[#FBF3F1] border border-[#E5C5BE] px-4 py-3 text-sm text-[#7A382C]"
          >
            {artworkError}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            disabled={uploadingArtwork}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[48px] px-5 rounded-2xl border border-[#E8EBE4] bg-[#F5F6F2] hover:bg-[#EEF2E9] text-sm font-medium text-[#333A32] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-4 h-4 text-[#718263]" />
            <span>{item.artwork ? '완성 그림 교체 선택' : '완성 그림 파일 선택'}</span>
          </button>

          {selectedArtwork && uploadingArtwork ? (
            <button
              type="button"
              onClick={handleCancelArtworkUpload}
              className="flex-1 min-h-[48px] px-6 rounded-2xl border border-[#E5C5BE] bg-[#FBF3F1] hover:bg-[#F5E7E3] text-[#7A382C] text-sm font-semibold transition-colors cursor-pointer"
            >
              업로드 취소
            </button>
          ) : selectedArtwork ? (
            <button
              type="button"
              onClick={handleUploadArtwork}
              className="flex-1 min-h-[48px] px-6 rounded-2xl bg-[#718263] hover:bg-[#5E6E52] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              업로드하고 완성 처리하기
            </button>
          ) : null}
        </div>
      </section>

      {lightbox && (
        <LightboxModal
          images={lightbox.images}
          index={lightbox.index}
          onClose={() => setLightbox(null)}
          onChangeIndex={(nextIdx) => setLightbox({ ...lightbox, index: nextIdx })}
        />
      )}
    </div>
  );
}
