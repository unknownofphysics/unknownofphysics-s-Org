import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Gauge,
  Loader2,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Settings2,
  SkipForward,
  WifiOff,
} from 'lucide-react';
import { resolveMediaSource } from '../../lib/mediaSource';

export type VideoQualityOption = 'auto' | '1080p' | '720p' | '480p';

const QUALITY_OPTIONS: Array<{ value: VideoQualityOption; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: '1080p', label: '1080p HD' },
  { value: '720p', label: '720p' },
  { value: '480p', label: '480p' },
];

export interface PlayerLesson {
  id: string;
  title: string;
  videoUrl: string;
  video_source?: 'url' | 'upload';
  mimeType?: string;
  duration: string;
  notes?: string;
  order_index: number;
  fileExists?: boolean;
}

interface CourseVideoPlayerProps {
  lesson: PlayerLesson | null;
  userId?: string;
  nextLesson?: PlayerLesson | null;
  isCompleted?: boolean;
  onSelectNextLesson?: () => void;
  onAutoComplete?: (lessonId: string) => void;
}

function appendQualityToUrl(rawUrl: string, quality: VideoQualityOption): string {
  if (!rawUrl || quality === 'auto') return rawUrl;
  const isServerVideo =
    rawUrl.startsWith('/api/courses/videos/') ||
    (rawUrl.includes('/api/courses/') && rawUrl.includes('/stream'));
  if (!isServerVideo) return rawUrl;
  const sep = rawUrl.includes('?') ? '&' : '?';
  return `${rawUrl}${sep}quality=${encodeURIComponent(quality)}`;
}

function appendEnableJsApiToYouTube(embedUrl: string): string {
  if (!embedUrl) return embedUrl;
  if (embedUrl.includes('youtube.com/embed/') || embedUrl.includes('youtube-nocookie.com/embed/')) {
    if (embedUrl.includes('enablejsapi=1')) return embedUrl;
    const sep = embedUrl.includes('?') ? '&' : '?';
    return `${embedUrl}${sep}enablejsapi=1`;
  }
  return embedUrl;
}

function mapMediaErrorMessage(error: MediaError | null, isUploadedFile: boolean): string {
  if (!error) {
    return isUploadedFile
      ? 'সার্ভার থেকে ভিডিওটি লোড করা যায়নি। অনুগ্রহ করে রিট্রাই করুন।'
      : 'ভিডিও ফাইলটি প্লে করা যায়নি।';
  }

  switch (error.code) {
    case MediaError.MEDIA_ERR_ABORTED:
      return 'ভিডিও লোড মাঝপথে বাতিল হয়েছে। পুনরায় চেষ্টা করুন।';
    case MediaError.MEDIA_ERR_NETWORK:
      return 'নেটওয়ার্ক বা স্ট্রিমিং সংযোগ বিচ্ছিন্ন হয়েছে। রিট্রাই বাটনে ক্লিক করুন।';
    case MediaError.MEDIA_ERR_DECODE:
      return 'ভিডিওটির কোডেক ডিকোড করতে সমস্যা হয়েছে (সম্ভবত H.265/HEVC বা অসমর্থিত অডিও ট্র্যাক)। MP4 (H.264/AAC) ফরম্যাটে আপলোড করলে সব ব্রাউজারে চলবে।';
    case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
      return isUploadedFile
        ? 'ভিডিও ফাইলটি সার্ভারে পাওয়া যায়নি অথবা ব্রাউজার এই ফরম্যাটটি সাপোর্ট করছে না।'
        : 'এই ভিডিও লিংকটি ব্রাউজারের HTML5 প্লেয়ারে সাপোর্ট করছে না।';
    default:
      return 'ভিডিও প্লে করার সময় অপ্রত্যাশিত ত্রুটি ঘটেছে।';
  }
}

export default function CourseVideoPlayer({
  lesson,
  userId,
  nextLesson,
  isCompleted,
  onSelectNextLesson,
  onAutoComplete,
}: CourseVideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const autoCompletedRef = useRef<string | null>(null);
  const restoredPositionRef = useRef<string | null>(null);
  const pendingSeekRestoreRef = useRef<{ time: number; shouldPlay: boolean } | null>(null);

  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [quality, setQuality] = useState<VideoQualityOption>('auto');
  const [retryNonce, setRetryNonce] = useState<number>(0);
  const [forceHtml5, setForceHtml5] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [isStalledNotice, setIsStalledNotice] = useState<boolean>(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [showNextOverlay, setShowNextOverlay] = useState<boolean>(false);
  const [resumeBanner, setResumeBanner] = useState<number | null>(null);

  const resolved = useMemo(
    () =>
      resolveMediaSource(lesson?.videoUrl, {
        videoSource: lesson?.video_source,
        mimeType: lesson?.mimeType,
      }),
    [lesson?.videoUrl, lesson?.video_source, lesson?.mimeType]
  );

  const effectiveKind =
    forceHtml5 && resolved.kind === 'external' ? 'html5' : resolved.kind;

  const activePlaybackUrl = useMemo(
    () => appendQualityToUrl(resolved.playbackUrl, quality),
    [resolved.playbackUrl, quality]
  );

  const activeEmbedUrl = useMemo(
    () => appendEnableJsApiToYouTube(resolved.embedUrl || resolved.playbackUrl),
    [resolved.embedUrl, resolved.playbackUrl]
  );

  // Reset player states cleanly whenever active lesson or retry nonce changes
  useEffect(() => {
    setForceHtml5(false);
    setIsBuffering(false);
    setIsStalledNotice(false);
    setShowNextOverlay(false);
    setResumeBanner(null);
    restoredPositionRef.current = null;
    pendingSeekRestoreRef.current = null;
    autoCompletedRef.current = null;

    if (!lesson) {
      setVideoError(null);
      return;
    }

    if (lesson.fileExists === false) {
      setVideoError(
        'এই ক্লাসের ভিডিও ফাইলটি সার্ভারে খুঁজে পাওয়া যায়নি (404)। অনুগ্রহ করে অ্যাডমিনকে ভিডিওটি পুনরায় আপলোড করতে বলুন অথবা পরবর্তী ক্লাস দেখুন।'
      );
      return;
    }

    if (resolved.kind === 'none') {
      setVideoError('এই ক্লাসে এখনো কোনো ভিডিও যুক্ত করা হয়নি।');
      return;
    }

    setVideoError(null);

    if (
      resolved.isUploadedFile &&
      (resolved.playbackUrl.startsWith('/api/courses/videos/') ||
        resolved.playbackUrl.includes('/lessons/'))
    ) {
      const controller = new AbortController();
      fetch(resolved.playbackUrl, { method: 'HEAD', signal: controller.signal })
        .then((res) => {
          if (res.status === 401 || res.status === 403) {
            setVideoError(
              'এই ক্লাসটি দেখার অ্যাক্সেস মেয়াদোত্তীর্ণ বা বাতিল করা হয়েছে (403 Forbidden)।'
            );
          } else if (res.status === 404 || res.status === 410) {
            setVideoError(
              'এই ক্লাসের ভিডিও ফাইলটি সার্ভারে খুঁজে পাওয়া যায়নি (404)। অনুগ্রহ করে অ্যাডমিনকে পুনরায় আপলোড করতে বলুন।'
            );
          }
        })
        .catch(() => {
          // Ignore abort/transient pre-flight errors
        });
      return () => controller.abort();
    }
  }, [lesson?.id, lesson?.fileExists, resolved.kind, resolved.playbackUrl, resolved.isUploadedFile, retryNonce]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, lesson?.id, quality, retryNonce]);

  useEffect(() => {
    if (!isBuffering) {
      setIsStalledNotice(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setIsStalledNotice(true);
    }, 10000);
    return () => window.clearTimeout(timer);
  }, [isBuffering]);

  const handleSelectQuality = (nextQuality: VideoQualityOption) => {
    if (nextQuality === quality) return;

    if (effectiveKind === 'youtube' && iframeRef.current?.contentWindow) {
      const ytCode =
        nextQuality === '1080p'
          ? 'hd1080'
          : nextQuality === '720p'
          ? 'hd720'
          : nextQuality === '480p'
          ? 'large'
          : 'default';
      try {
        iframeRef.current.contentWindow.postMessage(
          JSON.stringify({
            event: 'command',
            func: 'setPlaybackQuality',
            args: [ytCode],
          }),
          '*'
        );
      } catch {
        // ignore cross-origin postMessage fallback
      }
      setQuality(nextQuality);
      return;
    }

    const vid = videoRef.current;
    if (vid && isFinite(vid.currentTime)) {
      pendingSeekRestoreRef.current = {
        time: vid.currentTime,
        shouldPlay: !vid.paused,
      };
    }
    setQuality(nextQuality);
  };

  const resumeStorageKey =
    userId && lesson ? `uop_resume_${userId}_${lesson.id}` : null;

  const handleLoadedMetadata = () => {
    const vid = videoRef.current;
    if (!vid) return;

    vid.playbackRate = playbackRate;
    setIsBuffering(false);

    if (pendingSeekRestoreRef.current) {
      const { time, shouldPlay } = pendingSeekRestoreRef.current;
      pendingSeekRestoreRef.current = null;
      if (isFinite(time) && time > 0) {
        vid.currentTime = time;
      }
      if (shouldPlay) {
        vid.play().catch(() => undefined);
      }
      return;
    }

    if (
      resumeStorageKey &&
      restoredPositionRef.current !== lesson?.id &&
      isFinite(vid.duration) &&
      vid.duration > 20
    ) {
      restoredPositionRef.current = lesson?.id || null;
      try {
        const savedRaw = localStorage.getItem(resumeStorageKey);
        const savedTime = savedRaw ? parseFloat(savedRaw) : 0;
        if (isFinite(savedTime) && savedTime > 5 && savedTime < vid.duration - 10) {
          vid.currentTime = savedTime;
          setResumeBanner(Math.floor(savedTime));
          window.setTimeout(() => setResumeBanner(null), 4000);
        }
      } catch {
        // Ignore storage read issues
      }
    }
  };

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid || !lesson) return;

    if (isBuffering && !vid.paused) {
      setIsBuffering(false);
    }

    if (resumeStorageKey && isFinite(vid.currentTime)) {
      const rounded = Math.floor(vid.currentTime);
      if (rounded % 3 === 0) {
        try {
          localStorage.setItem(resumeStorageKey, String(rounded));
        } catch {
          // Ignore quota errors
        }
      }
    }

    if (
      onAutoComplete &&
      !isCompleted &&
      autoCompletedRef.current !== lesson.id &&
      isFinite(vid.duration) &&
      vid.duration > 0 &&
      vid.currentTime / vid.duration >= 0.9
    ) {
      autoCompletedRef.current = lesson.id;
      onAutoComplete(lesson.id);
    }
  };

  const handleEnded = () => {
    setIsBuffering(false);
    if (resumeStorageKey) {
      try {
        localStorage.removeItem(resumeStorageKey);
      } catch {
        // ignore
      }
    }
    if (lesson && onAutoComplete && !isCompleted && autoCompletedRef.current !== lesson.id) {
      autoCompletedRef.current = lesson.id;
      onAutoComplete(lesson.id);
    }
    if (nextLesson) {
      setShowNextOverlay(true);
    }
  };

  const seekBySeconds = (delta: number) => {
    const vid = videoRef.current;
    if (!vid || !isFinite(vid.duration)) return;
    vid.currentTime = Math.max(0, Math.min(vid.duration, vid.currentTime + delta));
  };

  const handleRetry = () => {
    setVideoError(null);
    setIsStalledNotice(false);
    setRetryNonce((n) => n + 1);
  };

  return (
    <div className="space-y-3">
      {/* Main 16:9 Stage */}
      <div className="relative aspect-video bg-slate-950 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-sm">
        {!lesson ? (
          <div className="w-full h-full flex items-center justify-center text-slate-400 text-sm px-6 text-center">
            শুরু করতে ডানপাশের তালিকা থেকে একটি ক্লাস নির্বাচন করুন
          </div>
        ) : videoError ? (
          <div className="w-full h-full flex flex-col items-center justify-center text-white p-6 sm:p-10 text-center bg-slate-900">
            <AlertTriangle className="w-11 h-11 text-amber-400 mb-3 shrink-0" />
            <h3 className="text-base sm:text-lg font-bold mb-2">
              ভিডিওটি লোড করা যাচ্ছে না
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 max-w-md mb-6 leading-relaxed">
              {videoError}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleRetry}
                className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                পুনরায় চেষ্টা করুন
              </button>
              {resolved.externalFallbackUrl && (
                <a
                  href={resolved.externalFallbackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors"
                >
                  <ExternalLink className="w-4 h-4" />
                  সরাসরি লিংক খুলুন
                </a>
              )}
              {nextLesson && onSelectNextLesson && (
                <button
                  type="button"
                  onClick={onSelectNextLesson}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors"
                >
                  পরবর্তী ক্লাস: {nextLesson.title}
                  <SkipForward className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        ) : effectiveKind === 'youtube' || effectiveKind === 'vimeo' || effectiveKind === 'gdrive' ? (
          <iframe
            ref={iframeRef}
            key={`${lesson.id}-${retryNonce}`}
            className="w-full h-full border-0"
            src={activeEmbedUrl}
            title={lesson.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        ) : effectiveKind === 'html5' ? (
          <>
            <video
              ref={videoRef}
              key={`${lesson.id}-${retryNonce}-${quality}`}
              src={activePlaybackUrl}
              controls
              playsInline
              preload="metadata"
              controlsList="nodownload"
              onLoadStart={() => setIsBuffering(true)}
              onLoadedMetadata={handleLoadedMetadata}
              onLoadedData={() => setIsBuffering(false)}
              onCanPlay={() => setIsBuffering(false)}
              onCanPlayThrough={() => setIsBuffering(false)}
              onPlaying={() => {
                setIsBuffering(false);
                setShowNextOverlay(false);
              }}
              onSeeking={() => setIsBuffering(true)}
              onSeeked={() => setIsBuffering(false)}
              onWaiting={() => setIsBuffering(true)}
              onStalled={() => setIsStalledNotice(true)}
              onPause={() => setIsBuffering(false)}
              onTimeUpdate={handleTimeUpdate}
              onEnded={handleEnded}
              onError={(e) => {
                setIsBuffering(false);
                const mediaErr = e.currentTarget.error;
                setVideoError(
                  mapMediaErrorMessage(mediaErr, resolved.isUploadedFile)
                );
              }}
              className="w-full h-full object-contain bg-black"
            />

            {/* Resume position toast */}
            {resumeBanner !== null && (
              <div className="pointer-events-none absolute top-3 left-3 bg-slate-900/85 text-white px-3 py-1.5 rounded-lg text-xs font-medium backdrop-blur-sm">
                আগের অবস্থান ({Math.floor(resumeBanner / 60)}:
                {String(resumeBanner % 60).padStart(2, '0')}) থেকে চালু হয়েছে
              </div>
            )}

            {/* Non-blocking buffering indicator */}
            {isBuffering && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
                <div className="flex items-center gap-2 bg-slate-900/90 text-white px-4 py-2 rounded-xl text-xs font-semibold shadow-lg">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
                  <span>ভিডিও লোড হচ্ছে...</span>
                </div>
              </div>
            )}

            {/* Slow-network stall banner */}
            {isStalledNotice && !videoError && (
              <div className="absolute top-3 right-3 flex items-center gap-2 bg-slate-900/90 border border-white/10 text-white px-3 py-1.5 rounded-xl text-xs font-medium">
                <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                <span>নেটওয়ার্ক ধীরগতির</span>
                <button
                  type="button"
                  onClick={handleRetry}
                  className="text-blue-400 hover:text-blue-300 font-semibold ml-1 underline"
                >
                  রিলোড
                </button>
              </div>
            )}

            {/* Next lesson completion overlay */}
            {showNextOverlay && nextLesson && onSelectNextLesson && (
              <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center text-white">
                <CheckCircle2 className="w-10 h-10 text-emerald-400 mb-2" />
                <p className="text-xs font-semibold uppercase tracking-widest text-emerald-300 mb-1">
                  Class Completed
                </p>
                <h4 className="text-lg font-bold mb-4 max-w-md">
                  পরবর্তী ক্লাস: {nextLesson.title}
                </h4>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setShowNextOverlay(false);
                      if (videoRef.current) {
                        videoRef.current.currentTime = 0;
                        videoRef.current.play().catch(() => undefined);
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold"
                  >
                    আবার দেখুন
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNextOverlay(false);
                      onSelectNextLesson();
                    }}
                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-semibold flex items-center gap-2"
                  >
                    <span>পরবর্তী ক্লাসে যান</span>
                    <SkipForward className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-white p-8 text-center">
            <PlayCircle className="w-12 h-12 text-blue-400 mb-3" />
            <p className="text-base font-bold text-slate-100 mb-1">
              External Video Resource
            </p>
            <p className="text-xs text-slate-400 max-w-sm mb-5">
              এই লিংকটি সরাসরি এমবেড করা যায়নি। নিচের বাটনে ক্লিক করে ওপেন করুন অথবা সরাসরি HTML5 প্লেয়ারে চালিয়ে দেখুন।
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              {resolved.externalFallbackUrl && (
                <a
                  href={resolved.externalFallbackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors"
                >
                  <ExternalLink className="w-4 h-4" />
                  Open Video Link
                </a>
              )}
              <button
                type="button"
                onClick={() => setForceHtml5(true)}
                className="px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold transition-colors"
              >
                HTML5 প্লেয়ারে চেষ্টা করুন
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Standardized Playback + Quality Utility Strip */}
      {lesson && !videoError && (effectiveKind === 'html5' || effectiveKind === 'youtube') && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5">
          {effectiveKind === 'html5' ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => seekBySeconds(-10)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors tabular-nums"
                title="Rewind 10 seconds"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                10s
              </button>
              <button
                type="button"
                onClick={() => seekBySeconds(10)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors tabular-nums"
                title="Forward 10 seconds"
              >
                10s
                <RotateCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors"
                title="Reload stream"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Reload
              </button>
            </div>
          ) : (
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Video Quality Control
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {/* Video Resolution / Quality Selector */}
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
              <Settings2 className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 ml-1.5 mr-0.5" />
              {QUALITY_OPTIONS.map((q) => (
                <button
                  key={q.value}
                  type="button"
                  onClick={() => handleSelectQuality(q.value)}
                  className={`px-2 py-1 rounded-md text-xs font-semibold tabular-nums transition-colors ${
                    quality === q.value
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>

            {effectiveKind === 'html5' && (
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                <Gauge className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 ml-1.5 mr-0.5" />
                {[0.75, 1, 1.25, 1.5, 2].map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setPlaybackRate(rate)}
                    className={`px-2 py-1 rounded-md text-xs font-semibold tabular-nums transition-colors ${
                      playbackRate === rate
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {rate}x
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Helpful fallback link if Google Drive / YouTube embed is blocked by user network */}
      {lesson &&
        !videoError &&
        (effectiveKind === 'gdrive' || effectiveKind === 'youtube' || effectiveKind === 'vimeo') &&
        resolved.externalFallbackUrl && (
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
            <span>ভিডিও এমবেড লোড না হলে সরাসরি লিংক ব্যবহার করুন:</span>
            <a
              href={resolved.externalFallbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-semibold"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open Source
            </a>
          </div>
        )}
    </div>
  );
}
