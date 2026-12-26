import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Download,
  Heart,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { ChildProfile, VideoItem } from '../types';
import { AGE_GROUP_LABELS, SOURCE_LABELS, formatDuration } from '../utils/contentFilter';
import { playSoftNote, playStarChime, playTapChime } from '../utils/audioPlayer';
import { ChildAvatar } from './ChildAvatar';

interface ReelPlayerProps {
  videos: VideoItem[];
  activeVideoId: string;
  activeChild: ChildProfile;
  remainingMinutes: number;
  offlineOnlyMode: boolean;
  isLocked: boolean;
  onSelectVideo: (videoId: string) => void;
  onToggleLike: (videoId: string) => void;
  onToggleDownload: (videoId: string) => void;
  onWatchSecondTick: (video: VideoItem) => void;
  onVideoStarted: (video: VideoItem) => void;
  onOpenExplore: () => void;
  onOpenChildSwitcher: () => void;
  onOpenParentControls: () => void;
  hasMoreVideos?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
}

const SLIDE_EASE = 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)';
const SLIDE_DURATION_MS = 260;

/** Lightweight full-bleed adjacent reel slide preview so swiping never reveals black gaps */
const PreviewSlide: React.FC<{ video: VideoItem; stageSize: { width: number; height: number } }> = ({
  video,
  stageSize,
}) => {
  const isVerticalShort =
    video.isShort === true || video.sourceUrl.includes('/shorts/');

  const frameStyle: React.CSSProperties | undefined = (() => {
    if (!isVerticalShort || !stageSize.width || !stageSize.height) return undefined;
    const { width: W, height: H } = stageSize;
    const nativeRatio = 9 / 16;
    const stageRatio = W / H;
    if (stageRatio <= nativeRatio) {
      return { width: `${Math.ceil(H * nativeRatio)}px`, height: `${H}px` };
    }
    const maxAllowedH = Math.ceil(H * 1.06);
    const iframeH = Math.min(Math.ceil(W / nativeRatio), maxAllowedH);
    return { width: `${Math.ceil(iframeH * nativeRatio)}px`, height: `${iframeH}px` };
  })();

  return (
    <div className="relative w-full h-full overflow-hidden bg-slate-950 flex items-center justify-center">
      <img
        src={video.artworkUrl}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        decoding="async"
        loading="eager"
        draggable={false}
        onError={(e) => {
          const img = e.currentTarget;
          if (!img.dataset.fallbackApplied) {
            img.dataset.fallbackApplied = '1';
            img.src = '/src/assets/images/reel_alphabet_garden_1795774223198.jpg';
          }
        }}
        className="pointer-events-none absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-65"
      />
      <img
        src={video.artworkUrl}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        decoding="async"
        loading="eager"
        draggable={false}
        onError={(e) => {
          const img = e.currentTarget;
          if (!img.dataset.fallbackApplied) {
            img.dataset.fallbackApplied = '1';
            img.src = '/src/assets/images/reel_alphabet_garden_1795774223198.jpg';
          }
        }}
        style={isVerticalShort ? frameStyle : undefined}
        className={
          isVerticalShort
            ? 'pointer-events-none relative w-full h-full object-cover max-w-none'
            : 'pointer-events-none relative w-full aspect-video max-h-full object-cover shadow-2xl'
        }
      />
    </div>
  );
};

export const ReelPlayer: React.FC<ReelPlayerProps> = ({
  videos,
  activeVideoId,
  activeChild,
  remainingMinutes,
  offlineOnlyMode,
  isLocked,
  onSelectVideo,
  onToggleLike,
  onToggleDownload,
  onWatchSecondTick,
  onVideoStarted,
  onOpenExplore,
  onOpenChildSwitcher,
  onOpenParentControls,
  hasMoreVideos = false,
  isLoadingMore = false,
  onLoadMore,
}) => {
  const currentIndex = Math.max(
    0,
    videos.findIndex((v) => v.id === activeVideoId)
  );
  const currentVideo = videos[currentIndex] ?? videos[0];
  const prevVideo =
    videos.length > 1
      ? videos[(currentIndex - 1 + videos.length) % videos.length]
      : null;
  const nextVideo =
    videos.length > 1 ? videos[(currentIndex + 1) % videos.length] : null;

  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [iframeInitialMuted, setIframeInitialMuted] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [heartPulse, setHeartPulse] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const isMutedRef = useRef<boolean>(isMuted);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const isLockedRef = useRef<boolean>(isLocked);
  const videosLenRef = useRef<number>(videos.length);
  const isDraggingRef = useRef<boolean>(false);
  const isAnimatingRef = useRef<boolean>(false);
  const slideTimerRef = useRef<number | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const gestureStartYRef = useRef<number | null>(null);
  const gestureStartXRef = useRef<number | null>(null);
  const gestureStartTimeRef = useRef<number>(0);
  const currentDeltaYRef = useRef<number>(0);
  const maxDragDistanceRef = useRef<number>(0);
  const lastTouchEndTimeRef = useRef<number>(0);
  const noteIndexRef = useRef<number>(0);
  const wheelLockRef = useRef<number>(0);
  const lastLoggedVideoRef = useRef<string | null>(null);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    isLockedRef.current = isLocked;
  }, [isLocked]);

  useEffect(() => {
    videosLenRef.current = videos.length;
  }, [videos.length]);

  // Immediately snap the 3-slide track back to center (0px) BEFORE paint whenever the active video commits
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (track) {
      track.style.transition = 'none';
      track.style.transform = 'translate3d(0, 0, 0)';
    }
    isAnimatingRef.current = false;
  }, [currentVideo?.id]);

  useEffect(() => {
    return () => {
      if (slideTimerRef.current !== null) {
        window.clearTimeout(slideTimerRef.current);
      }
    };
  }, []);

  // Send safe postMessage commands to YouTube player without exposing YouTube's clickable UI
  const sendYouTubeCommand = useCallback((func: string, args: unknown[] = []) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(
        JSON.stringify({ event: 'command', func, args }),
        'https://www.youtube-nocookie.com'
      );
    } catch {
      // Ignore if iframe is still initializing
    }
  }, []);

  // Measure exact video theater container so YouTube Shorts scale cleanly like native YouTube Shorts
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset playback timer when switching video
  useEffect(() => {
    setElapsedSec(0);
    setIsPlaying(true);
    setIframeInitialMuted(isMutedRef.current);
    noteIndexRef.current = 0;

    if (currentVideo && lastLoggedVideoRef.current !== `${activeChild.id}:${currentVideo.id}`) {
      lastLoggedVideoRef.current = `${activeChild.id}:${currentVideo.id}`;
      onVideoStarted(currentVideo);
    }
  }, [currentVideo?.id, activeChild.id, offlineOnlyMode]);

  // Pause YouTube video immediately when daily timer / bedtime lock activates
  useEffect(() => {
    if (isLocked) {
      sendYouTubeCommand('pauseVideo');
    } else if (isPlayingRef.current) {
      sendYouTubeCommand('playVideo');
    }
  }, [isLocked, sendYouTubeCommand]);

  // Auto-load next batch of YouTube Shorts/videos when swiping near end of current queue
  useEffect(() => {
    if (
      !offlineOnlyMode &&
      hasMoreVideos &&
      !isLoadingMore &&
      onLoadMore &&
      videos.length > 0 &&
      videos.length - 1 - currentIndex <= 5
    ) {
      onLoadMore();
    }
  }, [currentIndex, videos.length, hasMoreVideos, isLoadingMore, offlineOnlyMode, onLoadMore]);

  const useYouTubeEmbed = Boolean(
    currentVideo?.youtubeId &&
      /^[A-Za-z0-9_-]{11}$/.test(currentVideo.youtubeId) &&
      !offlineOnlyMode
  );

  // Playback progress & screen time tick (every 1s)
  useEffect(() => {
    if (!currentVideo || !isPlaying || isLocked) return;

    const timer = window.setInterval(() => {
      onWatchSecondTick(currentVideo);
      setElapsedSec((prev) => {
        const next = prev + 1;
        if (next >= currentVideo.durationSeconds) {
          return 0; // Seamless loop like Shorts/Reels
        }
        return next;
      });

      // Play gentle offline xylophone melody when unmuted & not inside YouTube iframe
      if (!isMuted && !useYouTubeEmbed && currentVideo.melodyNotes.length > 0) {
        const note =
          currentVideo.melodyNotes[noteIndexRef.current % currentVideo.melodyNotes.length];
        noteIndexRef.current += 1;
        playSoftNote(note, 0.55, 0.065);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [currentVideo, isPlaying, isLocked, isMuted, useYouTubeEmbed, onWatchSecondTick]);

  const togglePlayPause = useCallback(() => {
    setIsPlaying((prev) => {
      const next = !prev;
      if (useYouTubeEmbed) {
        sendYouTubeCommand(next ? 'playVideo' : 'pauseVideo');
        if (next && !isMutedRef.current) {
          sendYouTubeCommand('unMute');
        }
      }
      return next;
    });
  }, [useYouTubeEmbed, sendYouTubeCommand]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const nextMuted = !prev;
      if (useYouTubeEmbed) {
        sendYouTubeCommand(nextMuted ? 'mute' : 'unMute');
        if (!nextMuted && isPlayingRef.current) {
          sendYouTubeCommand('playVideo');
        }
      }
      if (!nextMuted) playTapChime();
      return nextMuted;
    });
  }, [useYouTubeEmbed, sendYouTubeCommand]);

  const snapBackToCenter = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    track.style.transition = SLIDE_EASE;
    track.style.transform = 'translate3d(0, 0, 0)';
  }, []);

  // Full-height YouTube Shorts / Facebook Reels vertical slide transition
  const triggerSlide = useCallback(
    (direction: 'next' | 'prev') => {
      if (isAnimatingRef.current || videos.length <= 1 || isLockedRef.current) {
        snapBackToCenter();
        return;
      }

      const targetIdx =
        direction === 'next'
          ? (currentIndex + 1) % videos.length
          : (currentIndex - 1 + videos.length) % videos.length;
      const targetVideo = videos[targetIdx];
      if (!targetVideo) return;

      isAnimatingRef.current = true;
      if (!isMutedRef.current) playTapChime();

      const track = trackRef.current;
      if (track) {
        track.style.transition = SLIDE_EASE;
        track.style.transform =
          direction === 'next' ? 'translate3d(0, -100%, 0)' : 'translate3d(0, 100%, 0)';
      }

      if (slideTimerRef.current !== null) {
        window.clearTimeout(slideTimerRef.current);
      }

      slideTimerRef.current = window.setTimeout(() => {
        slideTimerRef.current = null;
        onSelectVideo(targetVideo.id);
      }, SLIDE_DURATION_MS);
    },
    [videos, currentIndex, onSelectVideo, snapBackToCenter]
  );

  const goNext = useCallback(() => triggerSlide('next'), [triggerSlide]);
  const goPrev = useCallback(() => triggerSlide('prev'), [triggerSlide]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isLocked) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        goPrev();
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePlayPause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLocked, goNext, goPrev, togglePlayPause]);

  const triggerSlideRef = useRef(triggerSlide);
  const togglePlayPauseRef = useRef(togglePlayPause);
  const snapBackRef = useRef(snapBackToCenter);
  triggerSlideRef.current = triggerSlide;
  togglePlayPauseRef.current = togglePlayPause;
  snapBackRef.current = snapBackToCenter;

  const setTrackOffsetImmediate = (px: number) => {
    const track = trackRef.current;
    if (!track) return;
    track.style.transition = 'none';
    track.style.transform = `translate3d(0, ${px}px, 0)`;
  };

  const finishSwipeGesture = useCallback(() => {
    if (!isDraggingRef.current || gestureStartYRef.current === null) {
      isDraggingRef.current = false;
      activePointerIdRef.current = null;
      gestureStartYRef.current = null;
      gestureStartXRef.current = null;
      currentDeltaYRef.current = 0;
      maxDragDistanceRef.current = 0;
      return;
    }

    const deltaY = currentDeltaYRef.current;
    const moved = maxDragDistanceRef.current;
    const elapsedMs = Math.max(1, Date.now() - gestureStartTimeRef.current);
    const velocityY = Math.abs(deltaY) / elapsedMs; // px/ms
    const stageH = stageRef.current?.clientHeight || window.innerHeight || 700;
    const distanceThreshold = Math.min(stageH * 0.16, 110);

    const canSwipe = videosLenRef.current > 1;
    const shouldAdvance =
      canSwipe && (deltaY <= -distanceThreshold || (deltaY <= -30 && velocityY >= 0.3));
    const shouldGoBack =
      canSwipe && (deltaY >= distanceThreshold || (deltaY >= 30 && velocityY >= 0.3));

    isDraggingRef.current = false;
    activePointerIdRef.current = null;
    gestureStartYRef.current = null;
    gestureStartXRef.current = null;
    currentDeltaYRef.current = 0;
    maxDragDistanceRef.current = 0;

    if (shouldAdvance) {
      triggerSlideRef.current('next');
    } else if (shouldGoBack) {
      triggerSlideRef.current('prev');
    } else {
      snapBackRef.current();
      if (moved < 10) {
        togglePlayPauseRef.current();
      }
    }
  }, []);

  // Native non-passive touch listeners for true 1:1 60fps YouTube Shorts / Facebook Reels finger tracking
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || isAnimatingRef.current || isLockedRef.current) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, select, textarea')) return;

      const touch = e.touches[0];
      isDraggingRef.current = true;
      gestureStartYRef.current = touch.clientY;
      gestureStartXRef.current = touch.clientX;
      gestureStartTimeRef.current = Date.now();
      currentDeltaYRef.current = 0;
      maxDragDistanceRef.current = 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!isDraggingRef.current || gestureStartYRef.current === null || e.touches.length !== 1) {
        return;
      }
      const touch = e.touches[0];
      const deltaY = touch.clientY - gestureStartYRef.current;
      const deltaX =
        gestureStartXRef.current !== null ? touch.clientX - gestureStartXRef.current : 0;

      // Prevent browser scroll / pull-to-refresh while dragging vertically
      if (Math.abs(deltaY) >= Math.abs(deltaX) * 0.5 && e.cancelable) {
        e.preventDefault();
      }

      currentDeltaYRef.current = deltaY;
      maxDragDistanceRef.current = Math.max(
        maxDragDistanceRef.current,
        Math.hypot(deltaX, deltaY)
      );

      // True 1:1 full-height tracking when multiple videos exist; elastic resistance when only 1 video
      const stageH = el.clientHeight || window.innerHeight || 700;
      const visualOffset =
        videosLenRef.current > 1
          ? Math.max(-stageH, Math.min(stageH, deltaY))
          : Math.max(-90, Math.min(90, deltaY * 0.22));
      setTrackOffsetImmediate(visualOffset);
    };

    const onTouchEnd = () => {
      if (!isDraggingRef.current) return;
      lastTouchEndTimeRef.current = Date.now();
      finishSwipeGesture();
    };

    const onTouchCancel = () => {
      if (!isDraggingRef.current) return;
      lastTouchEndTimeRef.current = Date.now();
      finishSwipeGesture();
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [finishSwipeGesture, currentVideo?.id]);

  // Pointer drag support for desktop mouse / trackpad / stylus
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || isAnimatingRef.current || isLockedRef.current) return;
    if ((e.target as HTMLElement).closest('button, a')) return;
    if (Date.now() - lastTouchEndTimeRef.current < 350) return;

    activePointerIdRef.current = e.pointerId;
    isDraggingRef.current = true;
    gestureStartYRef.current = e.clientY;
    gestureStartXRef.current = e.clientX;
    gestureStartTimeRef.current = Date.now();
    currentDeltaYRef.current = 0;
    maxDragDistanceRef.current = 0;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore unsupported capture
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    if (
      !isDraggingRef.current ||
      activePointerIdRef.current !== e.pointerId ||
      gestureStartYRef.current === null
    ) {
      return;
    }
    const deltaY = e.clientY - gestureStartYRef.current;
    const deltaX =
      gestureStartXRef.current !== null ? e.clientX - gestureStartXRef.current : 0;
    currentDeltaYRef.current = deltaY;
    maxDragDistanceRef.current = Math.max(
      maxDragDistanceRef.current,
      Math.hypot(deltaX, deltaY)
    );
    const stageH = stageRef.current?.clientHeight || window.innerHeight || 700;
    const visualOffset =
      videosLenRef.current > 1
        ? Math.max(-stageH, Math.min(stageH, deltaY))
        : Math.max(-90, Math.min(90, deltaY * 0.22));
    setTrackOffsetImmediate(visualOffset);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    if (activePointerIdRef.current !== e.pointerId && !isDraggingRef.current) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore already released capture
    }
    finishSwipeGesture();
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const now = Date.now();
    if (now - wheelLockRef.current < 480 || isAnimatingRef.current) return;
    if (e.deltaY > 45) {
      wheelLockRef.current = now;
      goNext();
    } else if (e.deltaY < -45) {
      wheelLockRef.current = now;
      goPrev();
    }
  };

  const handleDownloadTap = () => {
    if (!currentVideo) return;
    if (currentVideo.downloaded) {
      onToggleDownload(currentVideo.id);
      return;
    }
    setDownloadingId(currentVideo.id);
    setTimeout(() => {
      onToggleDownload(currentVideo.id);
      setDownloadingId(null);
      if (!isMuted) playStarChime();
    }, 450);
  };

  const handleLikeTap = () => {
    if (!currentVideo) return;
    onToggleLike(currentVideo.id);
    setHeartPulse(true);
    if (!isMuted) playStarChime();
    setTimeout(() => setHeartPulse(false), 320);
  };

  if (!currentVideo) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
        <div className="max-w-md space-y-4">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-sky-100 text-sky-700 flex items-center justify-center">
            <WifiOff className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-bold text-slate-900">No videos ready right now</h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            {offlineOnlyMode
              ? 'Offline-Only Travel Mode is active, and no videos for this child’s age group are downloaded yet. Switch off Offline Mode or download videos first.'
              : 'No whitelisted channels match this child’s age filter. Ask a parent to approve a channel in Parent Controls.'}
          </p>
          <button
            type="button"
            onClick={onOpenExplore}
            className="min-h-[48px] px-6 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-semibold text-sm transition-colors"
          >
            Browse Library
          </button>
        </div>
      </div>
    );
  }

  const isLiked = currentVideo.likedByChildIds.includes(activeChild.id);
  const progressPct = Math.min(
    100,
    (elapsedSec / Math.max(1, currentVideo.durationSeconds)) * 100
  );
  const isVerticalShort =
    currentVideo.isShort === true || currentVideo.sourceUrl.includes('/shorts/');

  const youtubeShortStyle: React.CSSProperties | undefined = (() => {
    if (!isVerticalShort || !stageSize.width || !stageSize.height) return undefined;
    const { width: W, height: H } = stageSize;
    const nativeRatio = 9 / 16;
    const stageRatio = W / H;

    if (stageRatio <= nativeRatio) {
      const iframeH = H;
      const iframeW = Math.ceil(iframeH * nativeRatio);
      return { width: `${iframeW}px`, height: `${iframeH}px` };
    }

    const maxAllowedH = Math.ceil(H * 1.06);
    const idealHForFullW = Math.ceil(W / nativeRatio);
    const iframeH = Math.min(idealHForFullW, maxAllowedH);
    const iframeW = Math.ceil(iframeH * nativeRatio);
    return { width: `${iframeW}px`, height: `${iframeH}px` };
  })();

  const embedOrigin =
    typeof window !== 'undefined' ? encodeURIComponent(window.location.origin) : '';

  return (
    <div className="flex-1 flex flex-col lg:flex-row items-stretch justify-center gap-6 lg:px-8 lg:py-5 h-full min-h-0">
      {/* Main Full-Viewport Vertical Shorts / Reels Swipe Theater */}
      <div className="relative flex-1 min-h-0 lg:flex-none lg:w-[420px] xl:w-[445px] lg:h-[calc(100dvh-2.5rem)] lg:max-h-[860px] mx-auto w-full flex items-center justify-center">
        <div
          ref={stageRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          style={{
            touchAction: 'none',
            overscrollBehaviorY: 'none',
          }}
          className="relative w-full h-full lg:rounded-[32px] overflow-hidden bg-slate-950 shadow-2xl border-0 lg:border lg:border-slate-200 select-none touch-none"
        >
          {/* 3-Slide Continuous Vertical Feed Track (Prev above, Active center, Next below) */}
          <div
            ref={trackRef}
            style={{
              transform: 'translate3d(0, 0, 0)',
              willChange: 'transform',
            }}
            className="absolute inset-0 w-full h-full"
          >
            {/* Previous Reel Preview (directly above viewport at -100%) */}
            {prevVideo && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 -top-full w-full h-full"
              >
                <PreviewSlide video={prevVideo} stageSize={stageSize} />
              </div>
            )}

            {/* Active Live Reel (centered at 0%) */}
            <div className="relative w-full h-full overflow-hidden bg-slate-950">
              {useYouTubeEmbed && currentVideo.youtubeId ? (
                <div className="relative w-full h-full overflow-hidden bg-slate-950 flex items-center justify-center">
                  {/* Soft ambient blurred backdrop — zero harsh black bars on any device aspect ratio */}
                  <img
                    src={currentVideo.artworkUrl}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="pointer-events-none absolute inset-0 w-full h-full object-cover blur-2xl scale-110 opacity-60"
                  />

                  {isVerticalShort ? (
                    <iframe
                      ref={iframeRef}
                      key={currentVideo.youtubeId}
                      title={currentVideo.title}
                      tabIndex={-1}
                      sandbox="allow-scripts allow-same-origin allow-presentation"
                      src={`https://www.youtube-nocookie.com/embed/${currentVideo.youtubeId}?autoplay=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&rel=0&modestbranding=1&playsinline=1&loop=1&playlist=${currentVideo.youtubeId}&mute=${iframeInitialMuted ? 1 : 0}&enablejsapi=1&origin=${embedOrigin}`}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      onLoad={() => {
                        if (isLocked || !isPlayingRef.current) {
                          sendYouTubeCommand('pauseVideo');
                        }
                        sendYouTubeCommand(isMutedRef.current ? 'mute' : 'unMute');
                      }}
                      style={youtubeShortStyle}
                      className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-full border-0 max-w-none"
                    />
                  ) : (
                    <div className="relative z-0 w-full aspect-video max-h-full bg-black shadow-2xl overflow-hidden">
                      <iframe
                        ref={iframeRef}
                        key={currentVideo.youtubeId}
                        title={currentVideo.title}
                        tabIndex={-1}
                        sandbox="allow-scripts allow-same-origin allow-presentation"
                        src={`https://www.youtube-nocookie.com/embed/${currentVideo.youtubeId}?autoplay=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&rel=0&modestbranding=1&playsinline=1&loop=1&playlist=${currentVideo.youtubeId}&mute=${iframeInitialMuted ? 1 : 0}&enablejsapi=1&origin=${embedOrigin}`}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        onLoad={() => {
                          if (isLocked || !isPlayingRef.current) {
                            sendYouTubeCommand('pauseVideo');
                          }
                          sendYouTubeCommand(isMutedRef.current ? 'mute' : 'unMute');
                        }}
                        className="pointer-events-none w-full h-full border-0"
                      />
                    </div>
                  )}

                  {/* Full-Screen Kid-Safe Gesture Shield: blocks ALL clicks to YouTube & enables smooth swipe + tap anywhere */}
                  <div
                    aria-hidden="true"
                    style={{ touchAction: 'none' }}
                    className="absolute inset-0 z-10 cursor-pointer touch-none"
                  />

                  {/* Frosted Pause Curtain: completely hides YouTube's paused recommendation cards */}
                  {!isPlaying && (
                    <div className="pointer-events-none absolute inset-0 z-[15] flex items-center justify-center bg-slate-950/45 backdrop-blur-md transition-opacity">
                      <div className="w-20 h-20 rounded-full bg-white/95 text-sky-600 shadow-2xl flex items-center justify-center">
                        <Play className="w-10 h-10 fill-current ml-1" />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="relative w-full h-full cursor-pointer overflow-hidden bg-slate-900">
                  <img
                    src={currentVideo.artworkUrl}
                    alt={currentVideo.title}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    onError={(e) => {
                      const img = e.currentTarget;
                      if (!img.dataset.fallbackApplied) {
                        img.dataset.fallbackApplied = '1';
                        img.src = '/src/assets/images/reel_alphabet_garden_1795774223198.jpg';
                      }
                    }}
                    className={`w-full h-full object-cover object-center ${
                      isPlaying ? 'animate-storybook-pan' : 'animate-storybook-paused'
                    }`}
                  />

                  {/* Center Play Indicator when Paused */}
                  {!isPlaying && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 backdrop-blur-[2px]">
                      <div className="w-20 h-20 rounded-full bg-white/95 text-sky-600 shadow-2xl flex items-center justify-center">
                        <Play className="w-10 h-10 fill-current ml-1" />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Next Reel Preview (directly below viewport at +100%) */}
            {nextVideo && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-full w-full h-full"
              >
                <PreviewSlide video={nextVideo} stageSize={stageSize} />
              </div>
            )}
          </div>

          {/* Ultra-Minimal Floating Corner Controls (NO top header bar, NO bottom footer bar) */}
          <div
            style={{ top: 'max(env(safe-area-inset-top), 0.75rem)' }}
            className="lg:hidden absolute left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none"
          >
            <div className="flex items-center gap-2 pointer-events-auto">
              <button
                type="button"
                onClick={onOpenExplore}
                aria-label="Back to library"
                className="w-10 h-10 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-md text-white flex items-center justify-center transition-colors"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={onOpenChildSwitcher}
                aria-label="Switch child profile"
                className="h-10 pl-1 pr-2.5 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-md text-white flex items-center gap-1.5 transition-colors"
              >
                <ChildAvatar avatarId={activeChild.avatarId} size="sm" />
                <span className="text-xs font-bold max-w-[68px] truncate">
                  {activeChild.name}
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={onOpenParentControls}
              aria-label="Remaining screen time and parent controls"
              className="pointer-events-auto h-10 px-3 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-md text-white text-xs font-mono tabular-nums font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Clock className="w-3.5 h-3.5 text-sky-300" />
              <span>{remainingMinutes}m</span>
            </button>
          </div>

          {/* Subtle Bottom Playback Progress Line (pinned flush to edge just like YouTube Shorts / FB Reels) */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[2.5px] bg-white/20">
            <div
              className="h-full bg-white/95 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          {/* Clean Right-Side Translucent Vertical Controls (YouTube Shorts / Facebook Reels ergonomics) */}
          <div
            style={{ bottom: 'max(env(safe-area-inset-bottom), 1.25rem)' }}
            className="absolute right-2.5 sm:right-3 z-20 flex flex-col items-center gap-2.5 sm:gap-3"
          >
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous video"
              disabled={videos.length <= 1}
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-md active:scale-95 text-white shadow-lg flex items-center justify-center transition-all disabled:opacity-35"
            >
              <ChevronUp className="w-6 h-6" />
            </button>

            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pause video' : 'Play video'}
              className="w-12 h-12 sm:w-13 sm:h-13 rounded-full bg-black/40 hover:bg-black/60 backdrop-blur-md active:scale-95 text-white shadow-lg flex items-center justify-center transition-all"
            >
              {isPlaying ? (
                <Pause className="w-6 h-6" />
              ) : (
                <Play className="w-6 h-6 ml-0.5 fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? 'Turn sound on' : 'Mute sound'}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full backdrop-blur-md active:scale-95 shadow-lg flex items-center justify-center transition-all ${
                isMuted
                  ? 'bg-black/35 text-white hover:bg-black/55'
                  : 'bg-emerald-500/90 text-white hover:bg-emerald-500'
              }`}
            >
              {isMuted ? (
                <VolumeX className="w-5 h-5" />
              ) : (
                <Volume2 className="w-5 h-5" />
              )}
            </button>

            <button
              type="button"
              onClick={handleLikeTap}
              aria-label={isLiked ? 'Remove favorite' : 'Favorite video'}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full backdrop-blur-md active:scale-95 shadow-lg flex items-center justify-center transition-all ${
                heartPulse ? 'scale-115' : ''
              } ${
                isLiked
                  ? 'bg-amber-400/95 text-slate-950'
                  : 'bg-black/35 text-white hover:bg-black/55'
              }`}
            >
              <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={handleDownloadTap}
              aria-label={currentVideo.downloaded ? 'Saved offline' : 'Download for offline travel'}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full backdrop-blur-md active:scale-95 shadow-lg flex items-center justify-center transition-all ${
                currentVideo.downloaded
                  ? 'bg-emerald-600/95 text-white'
                  : 'bg-black/35 text-white hover:bg-black/55'
              }`}
            >
              {downloadingId === currentVideo.id ? (
                <RotateCcw className="w-5 h-5 animate-spin" />
              ) : currentVideo.downloaded ? (
                <CheckCircle2 className="w-5 h-5" />
              ) : (
                <Download className="w-5 h-5" />
              )}
            </button>

            <button
              type="button"
              onClick={goNext}
              aria-label="Next video"
              disabled={videos.length <= 1}
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-md active:scale-95 text-white shadow-lg flex items-center justify-center transition-all disabled:opacity-35"
            >
              <ChevronDown className="w-6 h-6" />
            </button>
          </div>
        </div>
      </div>

      {/* Desktop Companion Rail: Up Next Safe Queue */}
      <aside className="hidden lg:flex flex-col w-80 xl:w-96 bg-white rounded-3xl border border-slate-200 overflow-hidden max-h-[860px]">
        <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Up Next for {activeChild.name}</h3>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              {videos.length.toLocaleString()} videos · {AGE_GROUP_LABELS[activeChild.ageGroup]}
              {isLoadingMore ? ' · Syncing more...' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={goNext}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            Next Reel
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-3 space-y-1">
          {(() => {
            const winStart = Math.max(0, currentIndex - 5);
            const winEnd = Math.min(videos.length, winStart + 50);
            return videos.slice(winStart, winEnd).map((video, offset) => {
              const idx = winStart + offset;
              const selected = video.id === currentVideo.id;
              return (
                <button
                  key={video.id}
                  type="button"
                  onClick={() => onSelectVideo(video.id)}
                  className={`w-full flex items-center gap-3.5 p-2.5 rounded-2xl text-left transition-colors ${
                    selected
                      ? 'bg-sky-50 ring-1 ring-sky-200'
                      : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="relative w-16 h-20 rounded-xl overflow-hidden shrink-0 bg-slate-100">
                    <img
                      src={video.artworkUrl}
                      alt={video.title}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      onError={(e) => {
                        const img = e.currentTarget;
                        if (!img.dataset.fallbackApplied) {
                          img.dataset.fallbackApplied = '1';
                          img.src = '/src/assets/images/reel_alphabet_garden_1795774223198.jpg';
                        }
                      }}
                      className="w-full h-full object-cover"
                    />
                    {selected && (
                      <div className="absolute inset-0 bg-sky-900/35 flex items-center justify-center text-white">
                        <Play className="w-5 h-5 fill-current" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {idx + 1}. {video.title}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 truncate">
                      {video.channelName} · {SOURCE_LABELS[video.source]}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                      {formatDuration(video.durationSeconds)}
                      {video.downloaded ? ' · Offline Ready' : ''}
                    </p>
                  </div>
                </button>
              );
            });
          })()}

          {hasMoreVideos && !offlineOnlyMode && onLoadMore && (
            <div className="pt-3 px-1 pb-2">
              <button
                type="button"
                disabled={isLoadingMore}
                onClick={onLoadMore}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-sky-50 hover:bg-sky-100 disabled:opacity-60 text-sky-700 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
              >
                {isLoadingMore ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading More Channel Videos...</span>
                  </>
                ) : (
                  <span>Load More Channel Videos</span>
                )}
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
