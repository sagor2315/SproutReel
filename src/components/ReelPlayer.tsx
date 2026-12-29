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
import { ARTWORK } from '../data/seedData';
import { AGE_GROUP_LABELS, SOURCE_LABELS, formatDuration } from '../utils/contentFilter';
import { playSoftNote, playStarChime, playTapChime } from '../utils/audioPlayer';
import { getOfflineArtworkBlob, getOfflineVideoBlob } from '../utils/offlineMediaStore';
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
  onWatchSecondTick?: (video: VideoItem) => void;
  onVideoStarted: (video: VideoItem) => void;
  onOpenExplore: () => void;
  onOpenChildSwitcher: () => void;
  onOpenParentControls: () => void;
  hasMoreVideos?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
}

const SLIDE_EASE = 'transform 165ms cubic-bezier(0.2, 0.9, 0.25, 1)';
const SLIDE_DURATION_MS = 165;
const prewarmedImageUrls = new Set<string>();

/** Synchronously falls back to artworkUrl on frame 0 (no stale previous thumbnail flash!) */
function useResolvedPoster(video: VideoItem | null): string {
  const fallback = video?.artworkUrl || ARTWORK.garden;
  const [blobEntry, setBlobEntry] = useState<{ id: string; url: string } | null>(null);

  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    if (!video || (!video.hasLocalVideoBlob && !video.downloaded)) {
      return;
    }

    getOfflineArtworkBlob(video.id).then((blob) => {
      if (!active || !blob) return;
      objUrl = URL.createObjectURL(blob);
      setBlobEntry({ id: video.id, url: objUrl });
    });

    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [video?.id, video?.hasLocalVideoBlob, video?.downloaded]);

  if (video && blobEntry && blobEntry.id === video.id) {
    return blobEntry.url;
  }
  return fallback;
}

/**
 * Ultra-lightweight adjacent reel preview slide.
 * Zero CSS Gaussian blur() filters so even old Android 10 GPUs swipe at 60fps.
 */
const PreviewSlide: React.FC<{ video: VideoItem; stageSize: { width: number; height: number } }> =
  React.memo(({ video, stageSize }) => {
    const posterSrc = useResolvedPoster(video);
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
      <div
        className="relative w-full h-full overflow-hidden flex items-center justify-center gpu-slide"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, #1e293b 0%, #090d16 70%, #020617 100%)',
        }}
      >
        <img
          src={posterSrc}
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
              img.src = ARTWORK.garden;
            }
          }}
          style={isVerticalShort ? frameStyle : undefined}
          className={
            isVerticalShort
              ? 'pointer-events-none relative w-full h-full object-cover max-w-none'
              : 'pointer-events-none relative w-full aspect-video max-h-full object-cover'
          }
        />
      </div>
    );
  });

PreviewSlide.displayName = 'PreviewSlide';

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
  const currentVideo = videos[currentIndex] ?? videos[0] ?? null;
  const prevVideo =
    videos.length > 1
      ? videos[(currentIndex - 1 + videos.length) % videos.length]
      : null;
  const nextVideo =
    videos.length > 1 ? videos[(currentIndex + 1) % videos.length] : null;

  const currentPosterSrc = useResolvedPoster(currentVideo);

  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [iframeInitialMuted, setIframeInitialMuted] = useState(true);
  const [iframeSeedYtId, setIframeSeedYtId] = useState<string | null>(null);
  const [localVideoObjectUrl, setLocalVideoObjectUrl] = useState<string | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [heartPulse, setHeartPulse] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const posterOverlayRef = useRef<HTMLImageElement | null>(null);
  const nativeVideoRef = useRef<HTMLVideoElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const elapsedSecRef = useRef<number>(0);

  const ytPlayerReadyRef = useRef<boolean>(false);
  const loadedYtIdRef = useRef<string | null>(null);
  const queuedYtIdRef = useRef<string | null>(null);
  const posterRevealTimerRef = useRef<number | null>(null);
  const pendingSlideVideoIdRef = useRef<string | null>(null);
  const onSelectVideoRef = useRef(onSelectVideo);
  const onWatchSecondTickRef = useRef(onWatchSecondTick);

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

  onSelectVideoRef.current = onSelectVideo;
  onWatchSecondTickRef.current = onWatchSecondTick;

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

  // Load real local binary video Blob from IndexedDB when playing an offline-saved MP4/WebM file
  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    if (!currentVideo?.hasLocalVideoBlob) {
      setLocalVideoObjectUrl(null);
      return;
    }

    getOfflineVideoBlob(currentVideo.id).then((blob) => {
      if (!active) return;
      if (blob) {
        objUrl = URL.createObjectURL(blob);
        setLocalVideoObjectUrl(objUrl);
      } else {
        setLocalVideoObjectUrl(null);
      }
    });

    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [currentVideo?.id, currentVideo?.hasLocalVideoBlob]);

  // Immediately snap the 3-slide track back to center BEFORE paint whenever active video commits
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (track && !isDraggingRef.current) {
      track.style.transition = 'none';
      track.style.transform = 'translate3d(0, 0, 0)';
    }
    if (progressBarRef.current) {
      progressBarRef.current.style.width = '0%';
    }
    elapsedSecRef.current = 0;
    isAnimatingRef.current = false;
  }, [currentVideo?.id]);

  useEffect(() => {
    return () => {
      if (slideTimerRef.current !== null) {
        window.clearTimeout(slideTimerRef.current);
      }
      if (posterRevealTimerRef.current !== null) {
        window.clearTimeout(posterRevealTimerRef.current);
      }
    };
  }, []);

  const isPosterShowingRef = useRef<boolean>(true);
  const ytApiReadyRef = useRef<boolean>(false);

  const showPosterOverlay = useCallback((visible: boolean, autoRevealFallback = false) => {
    isPosterShowingRef.current = visible;
    if (posterRevealTimerRef.current !== null) {
      window.clearTimeout(posterRevealTimerRef.current);
      posterRevealTimerRef.current = null;
    }
    const img = posterOverlayRef.current;
    if (img) {
      img.style.opacity = visible ? '1' : '0';
    }
    if (visible && autoRevealFallback) {
      posterRevealTimerRef.current = window.setTimeout(() => {
        posterRevealTimerRef.current = null;
        isPosterShowingRef.current = false;
        if (posterOverlayRef.current) {
          posterOverlayRef.current.style.opacity = '0';
        }
      }, 2200);
    }
  }, []);

  const sendYouTubeRaw = useCallback((payload: Record<string, unknown>) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(JSON.stringify(payload), 'https://www.youtube-nocookie.com');
    } catch {
      // Ignore if iframe is still initializing
    }
  }, []);

  const sendYouTubeCommand = useCallback(
    (func: string, args: unknown[] = []) => {
      sendYouTubeRaw({ event: 'command', func, args });
    },
    [sendYouTubeRaw]
  );

  // Switch active video inside the EXISTING persistent YouTube iframe (avoids 1-2s WebView iframe rebuild!)
  const requestYouTubeVideo = useCallback(
    (youtubeId: string) => {
      if (!youtubeId || !/^[A-Za-z0-9_-]{11}$/.test(youtubeId)) return;
      if (loadedYtIdRef.current === youtubeId) return;

      showPosterOverlay(true, true);

      if (!ytPlayerReadyRef.current || !iframeRef.current?.contentWindow) {
        queuedYtIdRef.current = youtubeId;
        return;
      }

      loadedYtIdRef.current = youtubeId;
      queuedYtIdRef.current = null;
      sendYouTubeCommand('loadVideoById', [{ videoId: youtubeId, startSeconds: 0 }]);
      sendYouTubeCommand(isMutedRef.current ? 'mute' : 'unMute');
      if (isLockedRef.current) {
        sendYouTubeCommand('pauseVideo');
      } else {
        sendYouTubeCommand('playVideo');
      }
    },
    [sendYouTubeCommand, showPosterOverlay]
  );

  // Listen for YouTube player state events to fade out poster overlay on exact first PLAYING frame & loop Shorts
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (
        typeof e.origin !== 'string' ||
        (!e.origin.includes('youtube-nocookie.com') && !e.origin.includes('youtube.com'))
      ) {
        return;
      }
      let data: unknown = e.data;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (!data || typeof data !== 'object') return;
      const msg = data as {
        event?: string;
        info?: number | { playerState?: number };
      };

      if (msg.event === 'onReady') {
        ytPlayerReadyRef.current = true;
        ytApiReadyRef.current = true;
        const queued = queuedYtIdRef.current;
        if (queued) {
          loadedYtIdRef.current = null;
          requestYouTubeVideo(queued);
        } else if (loadedYtIdRef.current && loadedYtIdRef.current !== iframeSeedYtId) {
          const retryId = loadedYtIdRef.current;
          loadedYtIdRef.current = null;
          requestYouTubeVideo(retryId);
        }
        return;
      }

      if (msg.event === 'onError') {
        showPosterOverlay(false);
        return;
      }

      const playerState =
        msg.event === 'onStateChange' && typeof msg.info === 'number'
          ? msg.info
          : msg.event === 'infoDelivery' &&
              msg.info &&
              typeof msg.info === 'object' &&
              typeof msg.info.playerState === 'number'
            ? msg.info.playerState
            : null;

      if (playerState === 1) {
        // PLAYING — reveal live video seamlessly on exact first frame
        showPosterOverlay(false);
      } else if (playerState === 0 && isPlayingRef.current && !isLockedRef.current) {
        // ENDED — loop smoothly when loaded via loadVideoById
        sendYouTubeCommand('seekTo', [0, true]);
        sendYouTubeCommand('playVideo');
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [iframeSeedYtId, requestYouTubeVideo, sendYouTubeCommand, showPosterOverlay]);

  // Background-warm next few thumbnails so rapid swiping never waits for image decode
  useEffect(() => {
    if (videos.length <= 1) return;
    const offsets = [1, 2, 3, -1];
    for (const off of offsets) {
      const v = videos[(currentIndex + off + videos.length) % videos.length];
      if (!v || !v.artworkUrl || prewarmedImageUrls.has(v.artworkUrl)) continue;
      if (prewarmedImageUrls.size > 160) {
        prewarmedImageUrls.clear();
      }
      prewarmedImageUrls.add(v.artworkUrl);
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      img.src = v.artworkUrl;
    }
  }, [currentIndex, videos]);

  // Measure video stage container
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
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  // Reset playback state when switching video
  useEffect(() => {
    elapsedSecRef.current = 0;
    if (progressBarRef.current) {
      progressBarRef.current.style.width = '0%';
    }
    setIsPlaying(true);
    noteIndexRef.current = 0;
    pendingSlideVideoIdRef.current = null;

    if (currentVideo && lastLoggedVideoRef.current !== `${activeChild.id}:${currentVideo.id}`) {
      lastLoggedVideoRef.current = `${activeChild.id}:${currentVideo.id}`;
      onVideoStarted(currentVideo);
    }
  }, [currentVideo?.id, activeChild.id, offlineOnlyMode, onVideoStarted]);

  const useLocalVideo = Boolean(currentVideo?.hasLocalVideoBlob && localVideoObjectUrl);
  const useYouTubeEmbed = Boolean(
    !useLocalVideo &&
      currentVideo?.youtubeId &&
      /^[A-Za-z0-9_-]{11}$/.test(currentVideo.youtubeId) &&
      !offlineOnlyMode
  );

  // Keep a single persistent YouTube iframe mounted while swiping between YouTube videos
  useEffect(() => {
    if (!useYouTubeEmbed || !currentVideo?.youtubeId) {
      setIframeSeedYtId(null);
      ytPlayerReadyRef.current = false;
      ytApiReadyRef.current = false;
      loadedYtIdRef.current = null;
      queuedYtIdRef.current = null;
      return;
    }

    if (!iframeSeedYtId) {
      setIframeInitialMuted(isMutedRef.current);
      setIframeSeedYtId(currentVideo.youtubeId);
      loadedYtIdRef.current = currentVideo.youtubeId;
      ytPlayerReadyRef.current = false;
      ytApiReadyRef.current = false;
      queuedYtIdRef.current = null;
      showPosterOverlay(true, true);
      return;
    }

    if (loadedYtIdRef.current !== currentVideo.youtubeId) {
      requestYouTubeVideo(currentVideo.youtubeId);
    }
  }, [useYouTubeEmbed, currentVideo?.youtubeId, iframeSeedYtId, requestYouTubeVideo, showPosterOverlay]);

  // Sync play/pause & mute state cleanly with native <video> & YouTube iframe
  useEffect(() => {
    if (isLocked) {
      sendYouTubeCommand('pauseVideo');
      nativeVideoRef.current?.pause();
    } else if (isPlayingRef.current) {
      sendYouTubeCommand('playVideo');
      const vid = nativeVideoRef.current;
      if (vid && useLocalVideo) {
        vid.play().catch(() => {});
      }
    }
  }, [isLocked, useLocalVideo, sendYouTubeCommand]);

  // Auto-load next batch of YouTube Shorts/videos when swiping near end of queue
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

  // Zero-rerender progress bar updater (updates DOM width directly instead of calling setState every second!)
  useEffect(() => {
    if (!currentVideo || !isPlaying || isLocked || useLocalVideo) return;

    const timer = window.setInterval(() => {
      onWatchSecondTickRef.current?.(currentVideo);
      const next = elapsedSecRef.current + 1;
      elapsedSecRef.current = next >= currentVideo.durationSeconds ? 0 : next;
      if (progressBarRef.current) {
        const pct = Math.min(
          100,
          (elapsedSecRef.current / Math.max(1, currentVideo.durationSeconds)) * 100
        );
        progressBarRef.current.style.width = `${pct}%`;
      }

      if (!isMutedRef.current && !useYouTubeEmbed && currentVideo.melodyNotes.length > 0) {
        const note =
          currentVideo.melodyNotes[noteIndexRef.current % currentVideo.melodyNotes.length];
        noteIndexRef.current += 1;
        playSoftNote(note, 0.55, 0.065);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [currentVideo, isPlaying, isLocked, useLocalVideo, useYouTubeEmbed]);

  const togglePlayPause = useCallback(() => {
    setIsPlaying((prev) => {
      const next = !prev;
      if (useLocalVideo && nativeVideoRef.current) {
        if (next) {
          nativeVideoRef.current.play().catch(() => {});
        } else {
          nativeVideoRef.current.pause();
        }
      } else if (useYouTubeEmbed) {
        sendYouTubeCommand(next ? 'playVideo' : 'pauseVideo');
        if (next && !isMutedRef.current) {
          sendYouTubeCommand('unMute');
        }
      }
      return next;
    });
  }, [useLocalVideo, useYouTubeEmbed, sendYouTubeCommand]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const nextMuted = !prev;
      if (useLocalVideo && nativeVideoRef.current) {
        nativeVideoRef.current.muted = nextMuted;
        if (!nextMuted && isPlayingRef.current) {
          nativeVideoRef.current.play().catch(() => {});
        }
      } else if (useYouTubeEmbed) {
        sendYouTubeCommand(nextMuted ? 'mute' : 'unMute');
        if (!nextMuted && isPlayingRef.current) {
          sendYouTubeCommand('playVideo');
        }
      }
      if (!nextMuted) playTapChime();
      return nextMuted;
    });
  }, [useLocalVideo, useYouTubeEmbed, sendYouTubeCommand]);

  const snapBackToCenter = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    track.style.transition = SLIDE_EASE;
    track.style.transform = 'translate3d(0, 0, 0)';
  }, []);

  const commitPendingSlideNow = useCallback(() => {
    if (slideTimerRef.current !== null) {
      window.clearTimeout(slideTimerRef.current);
      slideTimerRef.current = null;
    }
    const pendingId = pendingSlideVideoIdRef.current;
    pendingSlideVideoIdRef.current = null;
    isAnimatingRef.current = false;
    if (pendingId) {
      onSelectVideoRef.current(pendingId);
    }
  }, []);

  const triggerSlide = useCallback(
    (direction: 'next' | 'prev') => {
      if (videos.length <= 1 || isLockedRef.current) {
        snapBackToCenter();
        return;
      }

      if (isAnimatingRef.current) {
        commitPendingSlideNow();
      }

      const targetIdx =
        direction === 'next'
          ? (currentIndex + 1) % videos.length
          : (currentIndex - 1 + videos.length) % videos.length;
      const targetVideo = videos[targetIdx];
      if (!targetVideo) return;

      isAnimatingRef.current = true;
      pendingSlideVideoIdRef.current = targetVideo.id;
      nativeVideoRef.current?.pause();
      if (!isMutedRef.current) playTapChime();

      // Start loading next YouTube video IMMEDIATELY at t=0ms in parallel with the 165ms slide animation!
      if (
        !offlineOnlyMode &&
        !targetVideo.hasLocalVideoBlob &&
        targetVideo.youtubeId &&
        iframeSeedYtId
      ) {
        requestYouTubeVideo(targetVideo.youtubeId);
      }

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
        pendingSlideVideoIdRef.current = null;
        onSelectVideoRef.current(targetVideo.id);
      }, SLIDE_DURATION_MS);
    },
    [
      videos,
      currentIndex,
      offlineOnlyMode,
      iframeSeedYtId,
      requestYouTubeVideo,
      snapBackToCenter,
      commitPendingSlideNow,
    ]
  );

  const goNext = useCallback(() => triggerSlide('next'), [triggerSlide]);
  const goPrev = useCallback(() => triggerSlide('prev'), [triggerSlide]);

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
    const velocityY = Math.abs(deltaY) / elapsedMs;
    const stageH = stageRef.current?.clientHeight || window.innerHeight || 700;
    const distanceThreshold = Math.min(stageH * 0.12, 82);

    const canSwipe = videosLenRef.current > 1;
    const shouldAdvance =
      canSwipe && (deltaY <= -distanceThreshold || (deltaY <= -24 && velocityY >= 0.22));
    const shouldGoBack =
      canSwipe && (deltaY >= distanceThreshold || (deltaY >= 24 && velocityY >= 0.22));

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

  const commitPendingSlideRef = useRef(commitPendingSlideNow);
  commitPendingSlideRef.current = commitPendingSlideNow;

  // Native non-passive touch listeners kept permanently attached (zero teardown gap across swipes!)
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || isLockedRef.current) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, select, textarea')) return;

      // Allow instant rapid consecutive swiping — never drop a finger touch mid-animation!
      if (isAnimatingRef.current) {
        commitPendingSlideRef.current();
        const track = trackRef.current;
        if (track) {
          track.style.transition = 'none';
          track.style.transform = 'translate3d(0, 0, 0)';
        }
      }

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

      if (Math.abs(deltaY) >= Math.abs(deltaX) * 0.45 && e.cancelable) {
        e.preventDefault();
      }

      currentDeltaYRef.current = deltaY;
      maxDragDistanceRef.current = Math.max(
        maxDragDistanceRef.current,
        Math.hypot(deltaX, deltaY)
      );

      const stageH = el.clientHeight || window.innerHeight || 700;
      const visualOffset =
        videosLenRef.current > 1
          ? Math.max(-stageH, Math.min(stageH, deltaY))
          : Math.max(-85, Math.min(85, deltaY * 0.22));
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
  }, [finishSwipeGesture]);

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
        : Math.max(-85, Math.min(85, deltaY * 0.22));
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
    }, 250);
  };

  const handleLikeTap = () => {
    if (!currentVideo) return;
    onToggleLike(currentVideo.id);
    setHeartPulse(true);
    if (!isMuted) playStarChime();
    setTimeout(() => setHeartPulse(false), 260);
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
              ? 'Offline-Only Travel Mode is active, and no videos for this child’s age group are downloaded yet. Add MP4 videos from your phone or switch off Offline Mode.'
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
      <div className="relative flex-1 min-h-0 lg:flex-none lg:w-[420px] xl:w-[445px] lg:h-[calc(100vh-2.5rem)] lg:max-h-[860px] mx-auto w-full flex items-center justify-center">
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
            background:
              'radial-gradient(circle at 50% 45%, #1e293b 0%, #090d16 70%, #020617 100%)',
          }}
          className="relative w-full h-full lg:rounded-[32px] overflow-hidden border-0 lg:border lg:border-slate-200 select-none touch-none"
        >
          {/* 3-Slide Continuous Vertical Feed Track (Prev above, Active center, Next below) */}
          <div
            ref={trackRef}
            style={{ transform: 'translate3d(0, 0, 0)' }}
            className="absolute inset-0 w-full h-full gpu-track"
          >
            {/* Previous Reel Preview */}
            {prevVideo && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 -top-full w-full h-full"
              >
                <PreviewSlide video={prevVideo} stageSize={stageSize} />
              </div>
            )}

            {/* Active Live Reel */}
            <div className="relative w-full h-full overflow-hidden gpu-slide">
              {useLocalVideo && localVideoObjectUrl ? (
                /* Native HTML5 Offline MP4/WebM Player — zero internet, zero lag on Android 10! */
                <div className="relative w-full h-full flex items-center justify-center bg-slate-950">
                  <video
                    ref={nativeVideoRef}
                    key={currentVideo.id}
                    src={localVideoObjectUrl}
                    poster={currentPosterSrc}
                    autoPlay={!isLocked}
                    loop
                    playsInline
                    muted={isMuted}
                    preload="auto"
                    onTimeUpdate={(e) => {
                      const vid = e.currentTarget;
                      if (progressBarRef.current && vid.duration > 0) {
                        progressBarRef.current.style.width = `${Math.min(
                          100,
                          (vid.currentTime / vid.duration) * 100
                        )}%`;
                      }
                    }}
                    className="pointer-events-none w-full h-full object-contain bg-black"
                  />

                  <div
                    aria-hidden="true"
                    style={{ touchAction: 'none' }}
                    className="absolute inset-0 z-10 cursor-pointer touch-none"
                  />

                  {!isPlaying && (
                    <div className="pointer-events-none absolute inset-0 z-[15] flex items-center justify-center bg-black/50">
                      <div className="w-20 h-20 rounded-full bg-white text-sky-600 flex items-center justify-center">
                        <Play className="w-10 h-10 fill-current ml-1" />
                      </div>
                    </div>
                  )}
                </div>
              ) : useYouTubeEmbed && iframeSeedYtId ? (
                /* Persistent Kid-Locked YouTube Embed — switches via loadVideoById in ~200ms instead of 1-2s iframe rebuild! */
                <div
                  className="relative w-full h-full overflow-hidden flex items-center justify-center"
                  style={{
                    background:
                      'radial-gradient(circle at 50% 45%, #1e293b 0%, #090d16 70%, #020617 100%)',
                  }}
                >
                  <div
                    className={
                      isVerticalShort
                        ? 'relative w-full h-full flex items-center justify-center overflow-hidden'
                        : 'relative z-0 w-full aspect-video max-h-full bg-black overflow-hidden'
                    }
                  >
                    <iframe
                      ref={iframeRef}
                      key="persistent-yt-player"
                      title={currentVideo.title}
                      tabIndex={-1}
                      sandbox="allow-scripts allow-same-origin allow-presentation"
                      src={`https://www.youtube-nocookie.com/embed/${iframeSeedYtId}?autoplay=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&rel=0&modestbranding=1&playsinline=1&mute=${iframeInitialMuted ? 1 : 0}&enablejsapi=1&origin=${embedOrigin}`}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      onLoad={() => {
                        ytPlayerReadyRef.current = true;
                        sendYouTubeRaw({ event: 'listening', id: 1, channel: 'widget' });
                        sendYouTubeCommand('addEventListener', ['onStateChange']);
                        sendYouTubeCommand('addEventListener', ['onReady']);
                        sendYouTubeCommand('addEventListener', ['onError']);

                        const queued = queuedYtIdRef.current;
                        if (queued && queued !== loadedYtIdRef.current) {
                          requestYouTubeVideo(queued);
                        } else {
                          if (isLockedRef.current || !isPlayingRef.current) {
                            sendYouTubeCommand('pauseVideo');
                          }
                          sendYouTubeCommand(isMutedRef.current ? 'mute' : 'unMute');
                        }
                      }}
                      style={isVerticalShort ? youtubeShortStyle : undefined}
                      className={
                        isVerticalShort
                          ? 'pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-full border-0 max-w-none'
                          : 'pointer-events-none w-full h-full border-0'
                      }
                    />
                  </div>

                  {/* Instant Poster Cover — zero black screen flash while YouTube buffers first frame */}
                  <img
                    ref={(el) => {
                      posterOverlayRef.current = el;
                      if (el) {
                        el.style.opacity = isPosterShowingRef.current ? '1' : '0';
                        delete el.dataset.fallbackApplied;
                      }
                    }}
                    src={currentPosterSrc}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    decoding="async"
                    draggable={false}
                    onError={(e) => {
                      const img = e.currentTarget;
                      if (!img.dataset.fallbackApplied) {
                        img.dataset.fallbackApplied = '1';
                        img.src = ARTWORK.garden;
                      }
                    }}
                    style={{
                      transition: 'opacity 140ms ease-out',
                      ...(isVerticalShort ? youtubeShortStyle : {}),
                    }}
                    className={
                      isVerticalShort
                        ? 'pointer-events-none absolute z-[5] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-full object-cover max-w-none'
                        : 'pointer-events-none absolute z-[5] w-full aspect-video max-h-full object-cover'
                    }
                  />

                  {/* Full-Screen Kid-Safe Gesture Shield */}
                  <div
                    aria-hidden="true"
                    style={{ touchAction: 'none' }}
                    className="absolute inset-0 z-10 cursor-pointer touch-none"
                  />

                  {/* Opaque dark pause curtain (zero blur filter cost, completely hides YouTube pause cards) */}
                  {!isPlaying && (
                    <div className="pointer-events-none absolute inset-0 z-[15] flex items-center justify-center bg-slate-950/80">
                      <div className="w-20 h-20 rounded-full bg-white text-sky-600 flex items-center justify-center">
                        <Play className="w-10 h-10 fill-current ml-1" />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* Offline Storybook Reel — smooth lightweight playback */
                <div className="relative w-full h-full cursor-pointer overflow-hidden bg-slate-900">
                  <img
                    src={currentPosterSrc}
                    alt={currentVideo.title}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    draggable={false}
                    onError={(e) => {
                      const img = e.currentTarget;
                      if (!img.dataset.fallbackApplied) {
                        img.dataset.fallbackApplied = '1';
                        img.src = ARTWORK.garden;
                      }
                    }}
                    className="w-full h-full object-cover object-center"
                  />

                  {!isPlaying && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50">
                      <div className="w-20 h-20 rounded-full bg-white text-sky-600 flex items-center justify-center">
                        <Play className="w-10 h-10 fill-current ml-1" />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Next Reel Preview */}
            {nextVideo && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-full w-full h-full"
              >
                <PreviewSlide video={nextVideo} stageSize={stageSize} />
              </div>
            )}
          </div>

          {/* Ultra-Minimal Floating Corner Controls (NO backdrop-blur for 60fps Android 10!) */}
          <div
            style={{ top: 'max(env(safe-area-inset-top), 0.75rem)' }}
            className="lg:hidden absolute left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none"
          >
            <div className="flex items-center gap-2 pointer-events-auto">
              <button
                type="button"
                onClick={onOpenExplore}
                aria-label="Back to library"
                className="w-10 h-10 rounded-full bg-black/55 border border-white/15 active:bg-black/75 text-white flex items-center justify-center"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={onOpenChildSwitcher}
                aria-label="Switch child profile"
                className="h-10 pl-1 pr-2.5 rounded-full bg-black/55 border border-white/15 active:bg-black/75 text-white flex items-center gap-1.5"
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
              className="pointer-events-auto h-10 px-3 rounded-full bg-black/55 border border-white/15 active:bg-black/75 text-white text-xs font-mono tabular-nums font-bold flex items-center gap-1.5 whitespace-nowrap"
            >
              <Clock className="w-3.5 h-3.5 text-sky-300" />
              <span>{remainingMinutes}m</span>
            </button>
          </div>

          {/* Subtle Bottom Playback Progress Line (updated directly via ref, zero React re-renders) */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[2.5px] bg-white/25">
            <div
              ref={progressBarRef}
              className="h-full bg-white/95"
              style={{ width: '0%' }}
            />
          </div>

          {/* Clean Right-Side Vertical Controls (zero backdrop-blur GPU stall!) */}
          <div
            style={{ bottom: 'max(env(safe-area-inset-bottom), 1.25rem)' }}
            className="absolute right-2.5 sm:right-3 z-20 flex flex-col items-center gap-2.5 sm:gap-3"
          >
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous video"
              disabled={videos.length <= 1}
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-black/55 border border-white/15 active:scale-95 text-white flex items-center justify-center disabled:opacity-35"
            >
              <ChevronUp className="w-6 h-6" />
            </button>

            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pause video' : 'Play video'}
              className="w-12 h-12 sm:w-13 sm:h-13 rounded-full bg-black/65 border border-white/20 active:scale-95 text-white flex items-center justify-center"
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
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border border-white/15 active:scale-95 flex items-center justify-center ${
                isMuted
                  ? 'bg-black/55 text-white'
                  : 'bg-emerald-600 text-white border-emerald-400/40'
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
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border active:scale-95 flex items-center justify-center transition-transform ${
                heartPulse ? 'scale-110' : ''
              } ${
                isLiked
                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                  : 'bg-black/55 text-white border-white/15'
              }`}
            >
              <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
            </button>

            <button
              type="button"
              onClick={handleDownloadTap}
              aria-label={currentVideo.downloaded ? 'Saved offline' : 'Download for offline travel'}
              className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border active:scale-95 flex items-center justify-center ${
                currentVideo.downloaded
                  ? 'bg-emerald-600 text-white border-emerald-400/40'
                  : 'bg-black/55 text-white border-white/15'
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
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-black/55 border border-white/15 active:scale-95 text-white flex items-center justify-center disabled:opacity-35"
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
                      decoding="async"
                      onError={(e) => {
                        const img = e.currentTarget;
                        if (!img.dataset.fallbackApplied) {
                          img.dataset.fallbackApplied = '1';
                          img.src = ARTWORK.garden;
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
                      {video.hasLocalVideoBlob
                        ? ' · MP4 Offline'
                        : video.downloaded
                          ? ' · Offline Ready'
                          : ''}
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
