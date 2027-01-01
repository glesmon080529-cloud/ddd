import { memo, useEffect, useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { getCachedMediaUrl, isMediaRefUrl, resolveMediaUrl } from '../services/storageService';

interface ProtectedImageProps {
  src: string;
  alt: string;
  className?: string;
  lazy?: boolean;
  onClick?: () => void;
}

export const ProtectedImage = memo(function ProtectedImage({
  src,
  alt,
  className = '',
  lazy = true,
  onClick,
}: ProtectedImageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(!lazy || !isMediaRefUrl(src) || Boolean(getCachedMediaUrl(src)));
  const [resolved, setResolved] = useState<string | null>(() => getCachedMediaUrl(src));
  const [failed, setFailed] = useState(false);

  // Lazy-observe offscreen thumbnails so Firestore reads only fire when scrolled into view
  useEffect(() => {
    if (inView || !lazy || !isMediaRefUrl(src)) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '160px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [inView, lazy, src]);

  useEffect(() => {
    if (!src) {
      setResolved(null);
      setFailed(true);
      return;
    }

    if (!isMediaRefUrl(src)) {
      setResolved(src);
      setFailed(false);
      return;
    }

    const cached = getCachedMediaUrl(src);
    if (cached) {
      setResolved(cached);
      setFailed(false);
      return;
    }

    if (!inView) return;

    let cancelled = false;
    setFailed(false);
    setResolved(null);

    resolveMediaUrl(src)
      .then((url) => {
        if (!cancelled) setResolved(url);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
    };
  }, [src, inView]);

  if (failed) {
    return (
      <div
        ref={containerRef}
        className={`flex items-center justify-center bg-[#F5F6F2] text-[#858A80] ${className}`}
        aria-label={alt}
      >
        <ImageOff className="w-5 h-5" />
      </div>
    );
  }

  if (!resolved) {
    return (
      <div
        ref={containerRef}
        className={`bg-[#EEF2E9] animate-pulse ${className}`}
        aria-label={`${alt} 불러오는 중`}
      />
    );
  }

  return (
    <img
      src={resolved}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onClick={onClick}
      onError={() => setFailed(true)}
      className={className}
    />
  );
});
