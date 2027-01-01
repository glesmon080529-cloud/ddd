import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  ImagePlus,
  X,
  RotateCw,
  ZoomIn,
  Lock,
} from 'lucide-react';
import {
  CHARACTER_GENDERS,
  type AppRoute,
  type CharacterGender,
  type LocalUploadItem,
  type ReferenceImage,
  type RequestItem,
  type UserProfile,
} from '../types';
import {
  MAX_CHARACTER_NAME_LEN,
  MAX_DETAILS_LEN,
  MAX_REFERENCE_FILE_SIZE,
  MAX_REFERENCE_IMAGES,
  canUserEditRequest,
  formatFileSize,
  isValidImageFile,
  mapFirestoreErrorToKorean,
  mapStorageErrorToKorean,
} from '../utils/validation';
import {
  createRequestWithTransaction,
  generateRequestId,
  getRequestOnce,
  updateRequestByOwner,
} from '../services/requestService';
import {
  deleteStorageFile,
  isUploadAbortedError,
  uploadReferenceImage,
} from '../services/storageService';
import { LightboxModal } from '../components/LightboxModal';
import { ProtectedImage } from '../components/ProtectedImage';
import { RequestNoticeModal } from '../components/RequestNoticeModal';

interface RequestFormPageProps {
  profile: UserProfile;
  editRequestId?: string;
  onNavigate: (route: AppRoute) => void;
  onToast: (message: string, type: 'success' | 'error') => void;
}

const DRAFT_KEY_PREFIX = 'geulsu_draft_';

interface DraftPayload {
  characterName: string;
  gender: CharacterGender | '';
  importantDetails: string;
  additionalNotes: string;
}

const EMPTY_DRAFT: DraftPayload = {
  characterName: '',
  gender: '',
  importantDetails: '',
  additionalNotes: '',
};

function loadDraft(uid: string): DraftPayload {
  try {
    const raw = sessionStorage.getItem(`${DRAFT_KEY_PREFIX}${uid}`);
    if (!raw) return EMPTY_DRAFT;
    const parsed = JSON.parse(raw) as Partial<DraftPayload>;
    const parsedGender =
      parsed.gender && CHARACTER_GENDERS.includes(parsed.gender as CharacterGender)
        ? (parsed.gender as CharacterGender)
        : '';
    return {
      characterName: typeof parsed.characterName === 'string' ? parsed.characterName : '',
      gender: parsedGender,
      importantDetails: typeof parsed.importantDetails === 'string' ? parsed.importantDetails : '',
      additionalNotes: typeof parsed.additionalNotes === 'string' ? parsed.additionalNotes : '',
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

export function RequestFormPage({
  profile,
  editRequestId,
  onNavigate,
  onToast,
}: RequestFormPageProps) {
  const isEditMode = Boolean(editRequestId);
  const [existingRequest, setExistingRequest] = useState<RequestItem | null>(null);
  const [loadingExisting, setLoadingExisting] = useState(Boolean(editRequestId));
  const locked = existingRequest ? !canUserEditRequest(existingRequest) : false;

  const initialDraft = isEditMode ? EMPTY_DRAFT : loadDraft(profile.uid);

  const [requestIdRef] = useState<string>(() => editRequestId ?? generateRequestId());
  const [characterName, setCharacterName] = useState(initialDraft.characterName);
  const [gender, setGender] = useState<CharacterGender | ''>(initialDraft.gender);
  const [importantDetails, setImportantDetails] = useState(initialDraft.importantDetails);
  const [additionalNotes, setAdditionalNotes] = useState(initialDraft.additionalNotes);
  const [images, setImages] = useState<LocalUploadItem[]>([]);
  const [removedPaths, setRemovedPaths] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [noticeModalOpen, setNoticeModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const submittingLockRef = useRef(false);
  const uploadAbortMapRef = useRef<Map<string, AbortController>>(new Map());

  // Lazy-fetch only the single request being edited
  useEffect(() => {
    if (!editRequestId) return;
    let active = true;
    setLoadingExisting(true);
    getRequestOnce(editRequestId)
      .then((docItem) => {
        if (!active) return;
        setExistingRequest(docItem);
        if (docItem) {
          setCharacterName(docItem.characterName);
          setGender(
            docItem.gender && CHARACTER_GENDERS.includes(docItem.gender)
              ? docItem.gender
              : ''
          );
          setImportantDetails(docItem.importantDetails);
          setAdditionalNotes(docItem.additionalNotes);
          setImages(
            docItem.referenceImages.map((img) => ({
              id: img.id,
              previewUrl: img.url,
              name: img.name,
              contentType: img.contentType,
              size: img.size,
              status: 'existing',
              progress: 100,
              uploaded: img,
            }))
          );
        }
      })
      .catch((err) => {
        if (active) setError(mapFirestoreErrorToKorean(err));
      })
      .finally(() => {
        if (active) setLoadingExisting(false);
      });
    return () => {
      active = false;
    };
  }, [editRequestId]);

  // Preserve new-request text drafts across accidental tab switches
  useEffect(() => {
    if (isEditMode) return;
    const timer = window.setTimeout(() => {
      try {
        sessionStorage.setItem(
          `${DRAFT_KEY_PREFIX}${profile.uid}`,
          JSON.stringify({ characterName, gender, importantDetails, additionalNotes })
        );
      } catch {
        // Ignore storage quota errors
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [isEditMode, profile.uid, characterName, gender, importantDetails, additionalNotes]);

  useEffect(() => {
    const abortMap = uploadAbortMapRef.current;
    return () => {
      abortMap.forEach((ctrl) => ctrl.abort());
      abortMap.clear();
      images.forEach((item) => {
        if (item.file && item.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(item.previewUrl);
        }
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCancelUpload = (id: string) => {
    const ctrl = uploadAbortMapRef.current.get(id);
    if (ctrl) {
      ctrl.abort();
      uploadAbortMapRef.current.delete(id);
    }
  };

  const uploadSingle = async (item: LocalUploadItem): Promise<ReferenceImage> => {
    if (!item.file) {
      if (item.uploaded) return item.uploaded;
      throw new Error('파일을 찾을 수 없어요.');
    }

    // Prevent duplicate concurrent uploads of the exact same item ID
    if (uploadAbortMapRef.current.has(item.id)) {
      throw new Error('이미 업로드가 진행 중인 파일이에요.');
    }

    const controller = new AbortController();
    uploadAbortMapRef.current.set(item.id, controller);

    setImages((prev) =>
      prev.map((x) =>
        x.id === item.id
          ? { ...x, status: 'uploading', progress: 5, errorMessage: undefined }
          : x
      )
    );

    try {
      const uploaded = await uploadReferenceImage(
        profile.uid,
        requestIdRef,
        item.id,
        item.file,
        (pct) => {
          setImages((prev) =>
            prev.map((x) => (x.id === item.id ? { ...x, progress: pct } : x))
          );
        },
        controller.signal
      );
      setImages((prev) =>
        prev.map((x) =>
          x.id === item.id
            ? {
                ...x,
                status: 'done',
                progress: 100,
                size: uploaded.size,
                uploaded,
                errorMessage: undefined,
              }
            : x
        )
      );
      return uploaded;
    } catch (err) {
      if (isUploadAbortedError(err)) {
        setImages((prev) =>
          prev.map((x) =>
            x.id === item.id
              ? { ...x, status: 'error', progress: 0, errorMessage: '업로드가 취소되었어요.' }
              : x
          )
        );
        throw err;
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
        raw.includes('확인하지 못') ||
        raw.includes('업로드')
          ? raw
          : raw.startsWith('{') || raw.includes('permission-denied') || raw.includes('Quota')
            ? mapFirestoreErrorToKorean(err)
            : mapStorageErrorToKorean(err);
      setImages((prev) =>
        prev.map((x) =>
          x.id === item.id
            ? { ...x, status: 'error', progress: 0, errorMessage: msg }
            : x
        )
      );
      throw new Error(msg);
    } finally {
      uploadAbortMapRef.current.delete(item.id);
    }
  };

  const handleSelectFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!selected.length) return;
    setError(null);

    const remaining = MAX_REFERENCE_IMAGES - images.length;
    if (remaining <= 0) {
      setError(`캐릭터 자료는 최대 ${MAX_REFERENCE_IMAGES}장까지 첨부할 수 있어요.`);
      return;
    }

    const existingFingerprints = new Set(
      images
        .filter((item) => item.file)
        .map((item) => `${item.file!.name}:${item.file!.size}:${item.file!.lastModified}`)
    );

    const uniqueSelected: File[] = [];
    let skippedDupes = 0;
    for (const file of selected) {
      const fp = `${file.name}:${file.size}:${file.lastModified}`;
      if (existingFingerprints.has(fp)) {
        skippedDupes += 1;
        continue;
      }
      existingFingerprints.add(fp);
      uniqueSelected.push(file);
    }

    if (skippedDupes > 0) {
      setError(`이미 추가된 중복 파일 ${skippedDupes}장은 제외했어요.`);
    }

    let accepted = uniqueSelected;
    if (uniqueSelected.length > remaining) {
      setError(
        `최대 ${MAX_REFERENCE_IMAGES}장까지만 첨부할 수 있어 앞의 ${remaining}장만 추가했어요.`
      );
      accepted = uniqueSelected.slice(0, remaining);
    }

    const added: LocalUploadItem[] = [];
    for (const file of accepted) {
      const check = isValidImageFile(file, MAX_REFERENCE_FILE_SIZE);
      if (!check.ok) {
        setError(check.error);
        continue;
      }
      const id = `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const previewUrl = URL.createObjectURL(file);
      added.push({
        id,
        file,
        previewUrl,
        name: file.name,
        contentType: check.contentType,
        size: file.size,
        status: 'pending',
        progress: 0,
      });
    }

    if (!added.length) return;
    setImages((prev) => [...prev, ...added]);

    // Upload up to 2 images concurrently (within 2-3 limit)
    for (let i = 0; i < added.length; i += 2) {
      await Promise.allSettled(added.slice(i, i + 2).map((item) => uploadSingle(item)));
    }
  };

  const handleRemoveImage = (id: string) => {
    handleCancelUpload(id);
    setImages((prev) => {
      const target = prev.find((x) => x.id === id);
      if (target) {
        if (target.uploaded?.path) {
          setRemovedPaths((paths) => [...paths, target.uploaded!.path]);
        }
        if (target.file && target.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(target.previewUrl);
        }
      }
      return prev.filter((x) => x.id !== id);
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (submittingLockRef.current || locked) return;
    setError(null);

    if (!characterName.trim()) {
      setError('01. 캐릭터 이름을 입력해 주세요.');
      return;
    }
    if (!gender) {
      setError('02. 캐릭터 성별을 선택해 주세요.');
      return;
    }
    if (!importantDetails.trim()) {
      setError('04. 놓치면 안 되는 중요한 부분을 입력해 주세요.');
      return;
    }

    const hasUploading = images.some((i) => i.status === 'uploading');
    if (hasUploading) {
      setError('이미지 업로드가 끝날 때까지 잠시만 기다려 주세요.');
      return;
    }

    // Always display pre-submit notice popup before sending the request
    setNoticeModalOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (submittingLockRef.current || locked) return;
    if (!gender) {
      setNoticeModalOpen(false);
      setError('02. 캐릭터 성별을 선택해 주세요.');
      return;
    }

    submittingLockRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const finalImages: ReferenceImage[] = [];
      for (const item of images) {
        if (item.uploaded) {
          finalImages.push(item.uploaded);
        } else if (item.file) {
          const uploaded = await uploadSingle(item);
          finalImages.push(uploaded);
        }
      }

      const maxAllowedForSave =
        isEditMode &&
        existingRequest &&
        existingRequest.referenceImages.length > MAX_REFERENCE_IMAGES
          ? existingRequest.referenceImages.length
          : MAX_REFERENCE_IMAGES;

      if (finalImages.length > maxAllowedForSave) {
        throw new Error(`캐릭터 자료는 최대 ${MAX_REFERENCE_IMAGES}장까지 가능해요.`);
      }

      if (isEditMode && existingRequest) {
        await updateRequestByOwner({
          requestId: existingRequest.id,
          characterName,
          gender,
          referenceImages: finalImages,
          importantDetails,
          additionalNotes,
          maxImages: maxAllowedForSave,
        });
        await Promise.allSettled(removedPaths.map((p) => deleteStorageFile(p)));
        setNoticeModalOpen(false);
        onToast('신청서를 수정했어요.', 'success');
        onNavigate({ page: 'request-detail', requestId: existingRequest.id });
      } else {
        const res = await createRequestWithTransaction({
          requestId: requestIdRef,
          userId: profile.uid,
          username: profile.username,
          characterName,
          gender,
          referenceImages: finalImages,
          importantDetails,
          additionalNotes,
        });
        try {
          sessionStorage.removeItem(`${DRAFT_KEY_PREFIX}${profile.uid}`);
        } catch {
          // Ignore storage errors
        }
        setNoticeModalOpen(false);
        onToast('리퀘스트 신청이 완료되었어요.', 'success');
        onNavigate({
          page: 'request-success',
          requestId: res.requestId,
          requestNumber: res.requestNumber,
          userSequence: res.userSequence,
        });
      }
    } catch (err) {
      setNoticeModalOpen(false);
      const msg =
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : mapFirestoreErrorToKorean(err);
      setError(msg);
      onToast(msg, 'error');
    } finally {
      submittingLockRef.current = false;
      setSubmitting(false);
    }
  };

  if (loadingExisting) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-10 pb-28 md:pb-16 space-y-5">
        <div className="space-y-2">
          <div className="h-4 w-20 rounded-lg bg-[#E8EBE4] animate-pulse" />
          <div className="h-8 w-52 rounded-xl bg-[#E8EBE4] animate-pulse" />
        </div>
        <div className="h-32 rounded-3xl bg-white border border-[#E8EBE4] animate-pulse" />
        <div className="h-52 rounded-3xl bg-white border border-[#E8EBE4] animate-pulse" />
        <div className="h-48 rounded-3xl bg-[#EEF2E9] border border-[#D6DEC9] animate-pulse" />
      </div>
    );
  }

  if (isEditMode && !existingRequest) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12 pb-24">
        <div className="bg-white border border-[#E8EBE4] rounded-3xl p-8 text-center">
          <h1 className="text-xl font-bold text-[#333A32]">
            신청서를 찾을 수 없어요.
          </h1>
          <p className="text-sm text-[#858A80] mt-2 leading-relaxed">
            {error || '잠시 후 다시 시도하거나 신청 내역에서 확인해 주세요.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'my-requests' })}
            className="mt-6 min-h-[46px] px-6 rounded-2xl bg-[#718263] text-white text-sm font-semibold hover:bg-[#5E6E52] transition-colors cursor-pointer"
          >
            신청 내역으로 이동
          </button>
        </div>
      </div>
    );
  }

  if (locked) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12 pb-24">
        <div className="bg-white border border-[#E8EBE4] rounded-3xl p-8 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#EEF2E9] text-[#718263] mx-auto flex items-center justify-center mb-4">
            <Lock className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-bold text-[#333A32]">
            작업이 시작되어 신청서를 수정할 수 없어요.
          </h1>
          <p className="text-sm text-[#858A80] mt-2 leading-relaxed">
            현재 신청서는 작업 중 이후 단계로 전환되어 안전하게 보호되고 있어요.
          </p>
          <button
            type="button"
            onClick={() =>
              existingRequest
                ? onNavigate({ page: 'request-detail', requestId: existingRequest.id })
                : onNavigate({ page: 'my-requests' })
            }
            className="mt-6 min-h-[46px] px-6 rounded-2xl bg-[#718263] text-white text-sm font-semibold hover:bg-[#5E6E52] transition-colors cursor-pointer"
          >
            신청 상세로 돌아가기
          </button>
        </div>
      </div>
    );
  }

  const isUploadingAny = images.some((i) => i.status === 'uploading');

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 pb-28 md:pb-16">
      <div className="mb-6">
        <button
          type="button"
          onClick={() =>
            isEditMode && existingRequest
              ? onNavigate({ page: 'request-detail', requestId: existingRequest.id })
              : onNavigate({ page: 'home' })
          }
          className="inline-flex items-center gap-1.5 text-sm text-[#858A80] hover:text-[#333A32] transition-colors mb-3 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>돌아가기</span>
        </button>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#333A32] tracking-tight">
          {isEditMode ? '리퀘스트 신청서 수정' : '리퀘스트 신청서'}
        </h1>
        <p className="mt-2 text-sm text-[#5B6851] bg-[#EEF2E9] border border-[#D6DEC9] rounded-2xl px-4 py-3 inline-block">
          보낸 신청서는 작업이 시작되기 전까지 수정이 가능해요.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        {/* 01. 캐릭터 이름 */}
        <section className="bg-white border border-[#E8EBE4] rounded-3xl p-6 sm:p-7">
          <div className="flex items-baseline justify-between gap-2 mb-3">
            <label
              htmlFor="character-name"
              className="text-base sm:text-lg font-bold text-[#333A32]"
            >
              01. 캐릭터 이름
            </label>
            <span className="text-xs text-[#718263] font-medium">필수</span>
          </div>
          <input
            id="character-name"
            type="text"
            value={characterName}
            maxLength={MAX_CHARACTER_NAME_LEN}
            onChange={(e) => setCharacterName(e.target.value)}
            placeholder="캐릭터의 이름을 입력해 주세요"
            disabled={submitting}
            className="w-full min-h-[50px] px-4 rounded-2xl border border-[#E8EBE4] bg-white text-[15px] text-[#333A32] placeholder:text-[#A3A89E] focus:border-[#718263] focus:outline-none transition-colors"
          />
          <p className="text-xs text-[#858A80] mt-2 text-right tabular-nums">
            {characterName.length} / {MAX_CHARACTER_NAME_LEN}
          </p>
        </section>

        {/* 02. 성별 */}
        <section className="bg-white border border-[#E8EBE4] rounded-3xl p-6 sm:p-7">
          <div className="flex items-baseline justify-between gap-2 mb-3">
            <h2
              id="character-gender-label"
              className="text-base sm:text-lg font-bold text-[#333A32]"
            >
              02. 성별
            </h2>
            <span className="text-xs text-[#718263] font-medium">필수</span>
          </div>
          <div
            role="radiogroup"
            aria-labelledby="character-gender-label"
            className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
          >
            {CHARACTER_GENDERS.map((option) => {
              const selected = gender === option;
              return (
                <label
                  key={option}
                  className={`min-h-[48px] px-4 rounded-2xl border flex items-center justify-center gap-2 text-[15px] font-medium transition-colors cursor-pointer select-none ${
                    selected
                      ? 'bg-[#EEF2E9] border-[#718263] text-[#333A32]'
                      : 'bg-white border-[#E8EBE4] text-[#5D665B] hover:bg-[#F5F6F2]'
                  } ${submitting ? 'opacity-60 pointer-events-none' : ''}`}
                >
                  <input
                    type="radio"
                    name="character-gender"
                    value={option}
                    checked={selected}
                    disabled={submitting}
                    onChange={() => setGender(option)}
                    className="w-4 h-4 accent-[#718263] cursor-pointer"
                  />
                  <span>{option}</span>
                </label>
              );
            })}
          </div>
        </section>

        {/* 03. 캐릭터 자료 */}
        <section className="bg-white border border-[#E8EBE4] rounded-3xl p-6 sm:p-7">
          <div className="flex items-baseline justify-between gap-2 mb-1.5">
            <h2 className="text-base sm:text-lg font-bold text-[#333A32]">
              03. 캐릭터 자료
            </h2>
            <span className="text-xs text-[#858A80] tabular-nums">
              {images.length} / {MAX_REFERENCE_IMAGES}장
            </span>
          </div>
          <p className="text-sm text-[#858A80] leading-relaxed mb-4">
            캐릭터 전신, 얼굴, 의상, 액세서리, 소품 등 다양한 참고 자료를 올려 주세요. (JPG, JPEG, PNG, WEBP · 최대 {MAX_REFERENCE_IMAGES}장 · 파일당 10MB 이하)
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            multiple
            onChange={handleSelectFiles}
            className="hidden"
          />

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {images.map((item, idx) => (
              <div
                key={item.id}
                className="relative group rounded-2xl overflow-hidden border border-[#E8EBE4] bg-[#F5F6F2] aspect-square"
              >
                <ProtectedImage
                  src={item.previewUrl}
                  alt={item.name}
                  className="w-full h-full object-cover cursor-pointer"
                  onClick={() => setLightboxIndex(idx)}
                />

                <button
                  type="button"
                  onClick={() => handleRemoveImage(item.id)}
                  aria-label={`${item.name} 삭제`}
                  className="absolute top-2 right-2 w-8 h-8 rounded-full bg-[#333A32]/75 text-white flex items-center justify-center hover:bg-[#333A32] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setLightboxIndex(idx)}
                  aria-label={`${item.name} 확대 보기`}
                  className="absolute bottom-2 left-2 w-8 h-8 rounded-full bg-white/90 text-[#333A32] flex items-center justify-center hover:bg-white transition-colors cursor-pointer"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>

                {item.status === 'uploading' && (
                  <div className="absolute inset-0 bg-[#333A32]/60 flex flex-col items-center justify-center px-3 gap-2">
                    <div className="w-full h-1.5 bg-white/30 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#AAB99B] transition-all"
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                    <span className="text-xs text-white font-medium tabular-nums">
                      {item.progress >= 96 ? '검증 중' : '전송 중'} {item.progress}%
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCancelUpload(item.id)}
                      className="px-2.5 py-1 rounded-lg bg-white/90 text-[#333A32] text-[11px] font-medium hover:bg-white cursor-pointer"
                    >
                      취소
                    </button>
                  </div>
                )}

                {item.status === 'error' && (
                  <div className="absolute inset-0 bg-[#333A32]/75 flex flex-col items-center justify-center p-2 text-center gap-2">
                    <p className="text-[11px] text-white leading-snug line-clamp-2">
                      {item.errorMessage || '업로드 실패'}
                    </p>
                    <button
                      type="button"
                      onClick={() => uploadSingle(item)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white text-[#333A32] text-xs font-medium cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" />
                      <span>재시도</span>
                    </button>
                  </div>
                )}

                {(item.status === 'done' || item.status === 'existing') && (
                  <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded-lg bg-white/90 text-[10px] text-[#333A32] tabular-nums">
                    {formatFileSize(item.size)}
                  </div>
                )}
              </div>
            ))}

            {images.length < MAX_REFERENCE_IMAGES && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={submitting}
                className="aspect-square rounded-2xl border border-dashed border-[#AAB99B] bg-[#F5F6F2] hover:bg-[#EEF2E9] flex flex-col items-center justify-center gap-2 text-[#718263] transition-colors cursor-pointer disabled:opacity-50"
              >
                <ImagePlus className="w-6 h-6" />
                <span className="text-xs font-medium">사진 추가</span>
                <span className="text-[11px] text-[#858A80] tabular-nums">
                  남은 {MAX_REFERENCE_IMAGES - images.length}장
                </span>
              </button>
            )}
          </div>
        </section>

        {/* 04. 놓치면 안 되는 중요한 부분 (강조 세이지 그린 카드) */}
        <section className="bg-[#EEF2E9] border border-[#D6DEC9] rounded-3xl p-6 sm:p-7">
          <div className="flex items-baseline justify-between gap-2 mb-2">
            <label
              htmlFor="important-details"
              className="text-base sm:text-lg font-bold text-[#333A32]"
            >
              04. 놓치면 안 되는 중요한 부분
            </label>
            <span className="text-xs text-[#5B6851] font-semibold">필수</span>
          </div>
          <p className="text-sm text-[#4F5A49] leading-relaxed mb-3.5">
            관리자가 가장 먼저 확인하는 항목이에요. 절대 바뀌면 안 되는 캐릭터 특징을 자세히 적어 주세요.
          </p>
          <textarea
            id="important-details"
            value={importantDetails}
            maxLength={MAX_DETAILS_LEN}
            onChange={(e) => setImportantDetails(e.target.value)}
            rows={7}
            disabled={submitting}
            placeholder={`캐릭터를 그릴 때 꼭 지켜야 하는 부분을 적어 주세요.\n\n예시: 눈동자 색깔, 머리 모양, 점이나 흉터 위치, 의상 장식, 액세서리, 신체적 특징 등\n\n절대 바뀌면 안 되는 부분이나 놓치면 안 되는 특징을 자세하게 작성해 주세요.`}
            className="w-full p-4 rounded-2xl border border-[#CBD5BC] bg-white text-[15px] text-[#333A32] placeholder:text-[#98A092] focus:border-[#718263] focus:outline-none leading-relaxed resize-y transition-colors"
          />
          <p className="text-xs text-[#5B6851] mt-2 text-right tabular-nums">
            {importantDetails.length} / {MAX_DETAILS_LEN}
          </p>
        </section>

        {/* 05. 추가 요청사항 */}
        <section className="bg-white border border-[#E8EBE4] rounded-3xl p-6 sm:p-7">
          <div className="flex items-baseline justify-between gap-2 mb-1.5">
            <label
              htmlFor="additional-notes"
              className="text-base sm:text-lg font-bold text-[#333A32]"
            >
              05. 추가 요청사항
            </label>
            <span className="text-xs text-[#858A80]">선택</span>
          </div>
          <p className="text-sm text-[#858A80] mb-3.5">
            원하는 표정, 포즈, 분위기, 기타 전달하고 싶은 내용을 자유롭게 작성해 주세요.
          </p>
          <textarea
            id="additional-notes"
            value={additionalNotes}
            maxLength={MAX_DETAILS_LEN}
            onChange={(e) => setAdditionalNotes(e.target.value)}
            rows={5}
            disabled={submitting}
            placeholder={`원하는 표정:\n원하는 포즈:\n원하는 분위기:\n기타 전달하고 싶은 내용:`}
            className="w-full p-4 rounded-2xl border border-[#E8EBE4] bg-white text-[15px] text-[#333A32] placeholder:text-[#A3A89E] focus:border-[#718263] focus:outline-none leading-relaxed resize-y transition-colors"
          />
          <p className="text-xs text-[#858A80] mt-2 text-right tabular-nums">
            {additionalNotes.length} / {MAX_DETAILS_LEN}
          </p>
        </section>

        {error && (
          <div
            role="alert"
            className="rounded-2xl bg-[#FBF3F1] border border-[#E5C5BE] px-4 py-3.5 text-sm text-[#7A382C]"
          >
            {error}
          </div>
        )}

        <div className="pt-2 flex flex-col sm:flex-row gap-3">
          <button
            type="submit"
            disabled={submitting || isUploadingAny}
            className="w-full min-h-[54px] rounded-2xl bg-[#718263] hover:bg-[#5E6E52] text-white text-base font-semibold transition-colors cursor-pointer disabled:opacity-60"
          >
            {submitting
              ? '전송 중이에요...'
              : isUploadingAny
                ? '사진 업로드가 끝나는 중이에요...'
                : isEditMode
                  ? '수정 내용 저장하기'
                  : '신청서 보내기'}
          </button>
        </div>
      </form>

      {lightboxIndex !== null && (
        <LightboxModal
          images={images.map((i) => ({ url: i.previewUrl, label: i.name }))}
          index={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onChangeIndex={setLightboxIndex}
        />
      )}

      <RequestNoticeModal
        open={noticeModalOpen}
        isSubmitting={submitting}
        onClose={() => setNoticeModalOpen(false)}
        onConfirmSubmit={handleConfirmSubmit}
      />
    </div>
  );
}
