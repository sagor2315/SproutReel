import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Compass,
  Lock,
  Plane,
  PlaySquare,
  ShieldCheck,
  Unlock,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ActiveTab,
  AgeGroup,
  AppState,
  EncryptedVaultStats,
  VideoCategory,
  VideoItem,
} from './types';
import { ARTWORK, CATEGORY_META, createInitialAppState, getTodayDateString } from './data/seedData';
import {
  clearEncryptedVault,
  hashPin,
  loadEncryptedState,
  loadFastTimerSnapshot,
  saveEncryptedState,
  saveFastTimerSnapshot,
} from './utils/cryptoVault';
import {
  cacheThumbnailOffline,
  clearAllOfflineMedia,
  deleteOfflineVideoBlob,
} from './utils/offlineMediaStore';
import {
  fetchMoreYouTubeVideos,
  resolveYouTubeUrl,
} from './utils/youtubeClient';
import {
  AGE_GROUP_LABELS,
  filterVideosForChild,
  isTextBlockedByRules,
  isWithinBedtimeWindow,
} from './utils/contentFilter';
import { ChildAvatar } from './components/ChildAvatar';
import { ReelPlayer } from './components/ReelPlayer';
import { ExploreLibrary } from './components/ExploreLibrary';
import { OfflineTravelView } from './components/OfflineTravelView';
import { ParentDashboard } from './components/ParentDashboard';
import { PinGateModal } from './components/PinGateModal';
import { TimeLimitLockScreen } from './components/TimeLimitLockScreen';
import { PWAInstallBanner, PWAInstallButton } from './components/PWAInstallButton';

type PinPurpose = 'open_parent' | 'unlock_extra_time' | 'switch_child';

const DEMO_CHANNEL_IDS = new Set([
  'ch-sprout-originals',
  'ch-savanna-yt',
  'ch-sunny-blocks-yt',
  'ch-coral-cove-fb',
  'ch-astronaut-fb',
  'ch-lullaby-pine',
]);

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [vaultStats, setVaultStats] = useState<EncryptedVaultStats | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('shorts');
  const [activeVideoId, setActiveVideoId] = useState<string>('vid-safari-splash');
  const [parentUnlocked, setParentUnlocked] = useState(false);
  const [pinModalPurpose, setPinModalPurpose] = useState<PinPurpose | null>(null);
  const [childSwitcherOpen, setChildSwitcherOpen] = useState(false);
  const [loadingMoreChannelId, setLoadingMoreChannelId] = useState<string | null>(null);
  const [isCheckingNewVideos, setIsCheckingNewVideos] = useState(false);
  const [autoImportNotice, setAutoImportNotice] = useState<string | null>(null);

  const saveTimerRef = useRef<number | null>(null);
  const historyFlushTimerRef = useRef<number | null>(null);
  const pendingHistoryRef = useRef<AppState['history']>([]);
  const timerDirtyRef = useRef<boolean>(false);
  const vaultDirtyRef = useRef<boolean>(false);
  const [liveUsedSeconds, setLiveUsedSeconds] = useState<number>(0);
  const loadingMoreRef = useRef<boolean>(false);
  const checkingNewRef = useRef<boolean>(false);
  const lastNewCheckTsRef = useRef<number>(0);
  const stateRef = useRef<AppState | null>(null);
  const autoSyncedChannelsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Hydrate encrypted local vault on startup (merge any newer fast timer tick snapshot)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { state: loaded, stats } = await loadEncryptedState();
      if (cancelled) return;

      const today = getTodayDateString();
      const fastTick = loadFastTimerSnapshot();
      if (loaded) {
        const normalized: AppState = {
          ...loaded,
          profiles: loaded.profiles.map((p) => {
            if (p.lastResetDate !== today) {
              return { ...p, usedSecondsToday: 0, lastResetDate: today };
            }
            if (
              fastTick &&
              fastTick.dateStr === today &&
              fastTick.childId === p.id &&
              fastTick.usedSecondsToday > p.usedSecondsToday
            ) {
              return { ...p, usedSecondsToday: fastTick.usedSecondsToday };
            }
            return p;
          }),
        };
        const current =
          normalized.profiles.find((p) => p.id === normalized.activeChildId) ??
          normalized.profiles[0];
        setLiveUsedSeconds(current?.usedSecondsToday ?? 0);
        setState(normalized);
        setVaultStats(stats);
        if (normalized.videos[0]) {
          setActiveVideoId(normalized.videos[0].id);
        }
      } else {
        const defaultPinHash = await hashPin('1234');
        if (cancelled) return;
        const fresh = createInitialAppState(defaultPinHash);
        setLiveUsedSeconds(fresh.profiles[0]?.usedSecondsToday ?? 0);
        setState(fresh);
        const savedStats = await saveEncryptedState(fresh);
        if (!cancelled) {
          setVaultStats(savedStats);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Keep liveUsedSeconds synced whenever activeChild switches or parent resets timer
  useEffect(() => {
    if (!state) return;
    const child =
      state.profiles.find((p) => p.id === state.activeChildId) ?? state.profiles[0];
    if (child) {
      setLiveUsedSeconds(child.usedSecondsToday);
      liveUsedSecondsRef.current = child.usedSecondsToday;
      timerDirtyRef.current = false;
      saveFastTimerSnapshot(child.id, child.usedSecondsToday, getTodayDateString());
    }
  }, [state?.activeChildId, state?.profiles]);

  // Debounced AES-256-GCM persistence — ONLY runs when real data changes (never on 1-second ticks!)
  useEffect(() => {
    if (!state) return;
    if (!vaultDirtyRef.current) return;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(async () => {
      vaultDirtyRef.current = false;
      const stats = await saveEncryptedState(state);
      setVaultStats(stats);
    }, 650);

    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, [state]);

  const updateState = useCallback((updater: (prev: AppState) => AppState) => {
    vaultDirtyRef.current = true;
    setState((prev) => (prev ? updater(prev) : prev));
  }, []);

  const activeChild = useMemo(() => {
    if (!state) return null;
    return state.profiles.find((p) => p.id === state.activeChildId) ?? state.profiles[0] ?? null;
  }, [state?.profiles, state?.activeChildId]);

  const activeChildAgeGroup = activeChild?.ageGroup;
  const activeChildLimitSec = (activeChild?.dailyLimitMinutes ?? 30) * 60;

  // Granular memo dependencies prevent re-filtering 1,500+ videos on unrelated updates
  const ageSafeVideos = useMemo(() => {
    if (!state || !activeChildAgeGroup) return [];
    return filterVideosForChild(
      state.videos,
      state.channels,
      activeChildAgeGroup,
      state.safetyRules,
      false
    );
  }, [state?.videos, state?.channels, activeChildAgeGroup, state?.safetyRules]);

  const playableVideos = useMemo(() => {
    if (!state || !activeChildAgeGroup) return [];
    return filterVideosForChild(
      state.videos,
      state.channels,
      activeChildAgeGroup,
      state.safetyRules,
      state.offlineOnlyMode
    );
  }, [
    state?.videos,
    state?.channels,
    activeChildAgeGroup,
    state?.safetyRules,
    state?.offlineOnlyMode,
  ]);

  const downloadedVideos = useMemo(
    () => ageSafeVideos.filter((v) => v.downloaded),
    [ageSafeVideos]
  );

  // Keep activeVideoId synced with playable list
  useEffect(() => {
    if (playableVideos.length > 0 && !playableVideos.some((v) => v.id === activeVideoId)) {
      setActiveVideoId(playableVideos[0].id);
    }
  }, [playableVideos, activeVideoId]);

  const lockReason: 'daily_limit' | 'bedtime' | null = useMemo(() => {
    if (!state || !activeChild || parentUnlocked) return null;
    if (isWithinBedtimeWindow(state.safetyRules)) return 'bedtime';
    if (liveUsedSeconds >= activeChildLimitSec) {
      return 'daily_limit';
    }
    return null;
  }, [state?.safetyRules, activeChild, parentUnlocked, liveUsedSeconds, activeChildLimitSec]);

  // Flush fast timer counter into encrypted state periodically (every 30s) or on lock/visibility hide
  const flushTimerToVault = useCallback(() => {
    if (!timerDirtyRef.current) return;
    timerDirtyRef.current = false;
    const currentSnap = stateRef.current;
    if (!currentSnap) return;
    const latestSec = liveUsedSecondsRef.current;
    updateState((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === prev.activeChildId
          ? { ...p, usedSecondsToday: Math.max(p.usedSecondsToday, latestSec) }
          : p
      ),
    }));
  }, [updateState]);

  const liveUsedSecondsRef = useRef<number>(liveUsedSeconds);
  useEffect(() => {
    liveUsedSecondsRef.current = liveUsedSeconds;
  }, [liveUsedSeconds]);

  // Lightweight 1-second Kid Mode timer: writes only a 60-byte localStorage snapshot (0.05ms!),
  // ZERO PBKDF2, ZERO AES encryption, ZERO 1,500-video refilter per second!
  const isKidTimerActive = Boolean(
    state &&
      activeChild &&
      !parentUnlocked &&
      !lockReason &&
      !pinModalPurpose &&
      activeTab !== 'parent'
  );

  useEffect(() => {
    if (!isKidTimerActive || !activeChild) return;
    const childId = activeChild.id;
    const today = getTodayDateString();
    let ticksSinceFlush = 0;

    const interval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const next = liveUsedSecondsRef.current + 1;
      liveUsedSecondsRef.current = next;
      timerDirtyRef.current = true;
      saveFastTimerSnapshot(childId, next, today);
      ticksSinceFlush++;

      // Update React timer state only when crossing a minute boundary OR when reaching the exact lock second!
      if (next >= activeChildLimitSec || next % 15 === 0) {
        setLiveUsedSeconds(next);
      }

      if (ticksSinceFlush >= 30 || next >= activeChildLimitSec) {
        ticksSinceFlush = 0;
        flushTimerToVault();
      }
    }, 1000);

    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        flushTimerToVault();
      }
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flushTimerToVault);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flushTimerToVault);
    };
  }, [isKidTimerActive, activeChild?.id, activeChildLimitSec, flushTimerToVault]);

  // Flush buffered watch-history entries into encrypted state when user pauses swiping or leaves Shorts
  const flushHistoryToVault = useCallback(() => {
    if (historyFlushTimerRef.current !== null) {
      window.clearTimeout(historyFlushTimerRef.current);
      historyFlushTimerRef.current = null;
    }
    const batch = pendingHistoryRef.current;
    if (batch.length === 0) return;
    pendingHistoryRef.current = [];
    updateState((prev) => ({
      ...prev,
      history: [...batch.reverse(), ...prev.history].slice(0, 200),
    }));
  }, [updateState]);

  useEffect(() => {
    const onHideHistory = () => {
      if (document.visibilityState === 'hidden') {
        flushHistoryToVault();
      }
    };
    document.addEventListener('visibilitychange', onHideHistory);
    window.addEventListener('pagehide', flushHistoryToVault);
    return () => {
      document.removeEventListener('visibilitychange', onHideHistory);
      window.removeEventListener('pagehide', flushHistoryToVault);
      if (historyFlushTimerRef.current !== null) {
        window.clearTimeout(historyFlushTimerRef.current);
      }
    };
  }, [flushHistoryToVault]);

  const handleVideoStarted = useCallback(
    (video: VideoItem) => {
      const snap = stateRef.current;
      if (!snap) return;
      const child = snap.profiles.find((p) => p.id === snap.activeChildId);
      if (!child) return;

      pendingHistoryRef.current.push({
        id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        childId: child.id,
        childName: child.name,
        videoId: video.id,
        videoTitle: video.title,
        channelName: video.channelName,
        source: video.source,
        watchedAt: new Date().toISOString(),
        durationSeconds: video.durationSeconds,
      });

      if (pendingHistoryRef.current.length > 50) {
        pendingHistoryRef.current = pendingHistoryRef.current.slice(-50);
      }

      // Wait until swiping pauses for 3.5s before touching App state / AES-256 vault
      if (historyFlushTimerRef.current !== null) {
        window.clearTimeout(historyFlushTimerRef.current);
      }
      historyFlushTimerRef.current = window.setTimeout(() => {
        flushHistoryToVault();
      }, 3500);
    },
    [flushHistoryToVault]
  );

  const handleSelectVideo = useCallback((id: string) => {
    setActiveVideoId(id);
  }, []);

  const handleOpenExplore = useCallback(() => {
    flushHistoryToVault();
    setActiveTab('explore');
  }, [flushHistoryToVault]);

  const handleOpenParentFromPlayer = useCallback(() => {
    flushHistoryToVault();
    if (parentUnlocked) {
      setActiveTab('parent');
    } else {
      setPinModalPurpose('open_parent');
    }
  }, [flushHistoryToVault, parentUnlocked]);

  const handleToggleLike = useCallback(
    (videoId: string) => {
      updateState((prev) => ({
        ...prev,
        videos: prev.videos.map((v) => {
          if (v.id !== videoId) return v;
          const exists = v.likedByChildIds.includes(prev.activeChildId);
          return {
            ...v,
            likedByChildIds: exists
              ? v.likedByChildIds.filter((id) => id !== prev.activeChildId)
              : [...v.likedByChildIds, prev.activeChildId],
          };
        }),
      }));
    },
    [updateState]
  );

  const handleToggleDownload = useCallback(
    (videoId: string) => {
      const target = stateRef.current?.videos.find((v) => v.id === videoId);
      if (target) {
        if (target.downloaded) {
          deleteOfflineVideoBlob(videoId).catch(() => {});
        } else {
          cacheThumbnailOffline(videoId, target.artworkUrl).catch(() => {});
        }
      }
      updateState((prev) => {
        const item = prev.videos.find((v) => v.id === videoId);
        if (!item) return prev;
        // Completely remove imported local MP4 entries when user deletes them from offline suitcase
        if (item.downloaded && item.isLocalFile) {
          return {
            ...prev,
            videos: prev.videos.filter((v) => v.id !== videoId),
          };
        }
        return {
          ...prev,
          videos: prev.videos.map((v) =>
            v.id === videoId
              ? {
                  ...v,
                  downloaded: !v.downloaded,
                  hasLocalVideoBlob: v.downloaded ? false : v.hasLocalVideoBlob,
                }
              : v
          ),
        };
      });
    },
    [updateState]
  );

  const handleAddLocalOfflineVideo = useCallback(
    (video: VideoItem) => {
      updateState((prev) => ({
        ...prev,
        videos: [video, ...prev.videos],
      }));
    },
    [updateState]
  );

  const handleDeleteVideo = useCallback(
    (videoId: string) => {
      deleteOfflineVideoBlob(videoId).catch(() => {});
      updateState((prev) => {
        const target = prev.videos.find((v) => v.id === videoId);
        if (!target) return prev;
        const nextBlocked = target.youtubeId
          ? Array.from(new Set([...(prev.blockedYouTubeIds ?? []), target.youtubeId]))
          : prev.blockedYouTubeIds;
        return {
          ...prev,
          videos: prev.videos.filter((v) => v.id !== videoId),
          blockedYouTubeIds: nextBlocked,
        };
      });
    },
    [updateState]
  );

  const handleDeleteChannel = useCallback(
    (channelId: string) => {
      autoSyncedChannelsRef.current.delete(channelId);
      updateState((prev) => ({
        ...prev,
        channels: prev.channels.filter((c) => c.id !== channelId),
        videos: prev.videos.filter((v) => v.channelId !== channelId),
      }));
    },
    [updateState]
  );

  // Background full-channel sync: streams ALL Shorts & Videos (up to 1,500 per channel) cleanly in batches
  const syncAllChannelVideos = useCallback(
    async (
      requestedChannelId?: string,
      overrideShortsToken?: string,
      overrideVideosToken?: string,
      overrideChannelMeta?: {
        name: string;
        handleOrUrl: string;
        category: VideoCategory;
        ageGroup: AgeGroup;
      }
    ) => {
      const snap = stateRef.current;
      if (!snap || snap.offlineOnlyMode || loadingMoreRef.current) return;

      const foundChannel = requestedChannelId
        ? snap.channels.find(
            (c) => c.id === requestedChannelId && c.source === 'youtube' && !c.singleVideoOnly
          )
        : snap.channels.find(
            (c) =>
              c.approved &&
              c.source === 'youtube' &&
              !c.singleVideoOnly &&
              !DEMO_CHANNEL_IDS.has(c.id) &&
              c.hasMore !== false
          );

      if (requestedChannelId && !overrideChannelMeta && !foundChannel) {
        return;
      }

      const channelId = requestedChannelId ?? foundChannel?.id;
      const channelName = overrideChannelMeta?.name ?? foundChannel?.name;
      const handleOrUrl = overrideChannelMeta?.handleOrUrl ?? foundChannel?.handleOrUrl;
      const category = overrideChannelMeta?.category ?? foundChannel?.category ?? 'learning';
      const ageGroup = overrideChannelMeta?.ageGroup ?? foundChannel?.ageGroup ?? 'toddler';

      if (!channelId || !channelName || !handleOrUrl || DEMO_CHANNEL_IDS.has(channelId)) {
        return;
      }

      loadingMoreRef.current = true;
      setLoadingMoreChannelId(channelId);

      const fallbackArtwork = CATEGORY_META[category]?.artwork ?? ARTWORK.garden;

      const appendBatch = (
        batch: Array<{
          videoId: string;
          title: string;
          thumbnailUrl: string;
          watchUrl: string;
          isShort: boolean;
          publishedAt?: string;
        }>,
        shortsTok: string | undefined,
        videosTok: string | undefined
      ) => {
        updateState((prev) => {
          // If the user deleted this channel while it was syncing, abort without adding videos
          if (!prev.channels.some((c) => c.id === channelId)) {
            return prev;
          }
          const existingYtIds = new Set(
            prev.videos.map((v) => v.youtubeId).filter(Boolean)
          );
          const deletedYtIds = new Set(prev.blockedYouTubeIds ?? []);
          const nowTs = Date.now();
          const filteredNew: VideoItem[] = batch
            .filter((rv) => !existingYtIds.has(rv.videoId) && !deletedYtIds.has(rv.videoId))
            .filter(
              (rv) =>
                isTextBlockedByRules(`${rv.title} ${channelName}`, prev.safetyRules).length === 0
            )
            .map((rv, idx) => ({
              id: `vid-yt-${rv.videoId}-${nowTs + idx}`,
              title: rv.title,
              channelId,
              channelName,
              source: 'youtube',
              sourceUrl: rv.watchUrl,
              youtubeId: rv.videoId,
              isShort: rv.isShort,
              category,
              ageGroup,
              durationSeconds: rv.isShort ? 45 : 90,
              artworkUrl: rv.thumbnailUrl || fallbackArtwork,
              learningBeats: [rv.title],
              melodyNotes: [523.25, 587.33, 659.25, 783.99],
              downloaded: false,
              downloadSizeMb: 12.0,
              likedByChildIds: [],
              createdAt: rv.publishedAt || new Date().toISOString(),
            }));

          return {
            ...prev,
            channels: prev.channels.map((c) =>
              c.id === channelId
                ? {
                    ...c,
                    shortsContinuation: shortsTok,
                    videosContinuation: videosTok,
                    hasMore: Boolean(shortsTok || videosTok),
                  }
                : c
            ),
            videos: filteredNew.length > 0 ? [...prev.videos, ...filteredNew] : prev.videos,
          };
        });
      };

      try {
        let shortsTok = overrideShortsToken ?? foundChannel?.shortsContinuation;
        let videosTok = overrideVideosToken ?? foundChannel?.videosContinuation;

        // If channel was saved previously without pagination tokens (or user clicked Re-Sync), resolve fresh first!
        if (!shortsTok && !videosTok) {
          try {
            const data = await resolveYouTubeUrl(handleOrUrl);
            shortsTok = data.shortsContinuation;
            videosTok = data.videosContinuation;
            appendBatch(data.videos ?? [], shortsTok, videosTok);
          } catch {
            // Keep existing videos if transient refresh fails
          }
        }

        // Continuously fetch all remaining Shorts & Videos pages (up to 1,500 videos per channel)
        const MAX_LOOPS = 12; // Up to ~12 * 150 = 1,800 videos
        for (let loop = 0; loop < MAX_LOOPS; loop++) {
          const currentSnap = stateRef.current;
          if (
            !currentSnap ||
            currentSnap.offlineOnlyMode ||
            !currentSnap.channels.some((c) => c.id === channelId)
          ) {
            break;
          }
          const currentChannelCount = currentSnap.videos.filter(
            (v) => v.channelId === channelId
          ).length;
          if (currentChannelCount >= 1500) break;

          const useShorts = Boolean(shortsTok);
          const token = useShorts ? shortsTok : videosTok;
          if (!token) break;

          const data = await fetchMoreYouTubeVideos(token, useShorts, 5);
          if (!data.videos || data.videos.length === 0) {
            if (useShorts) shortsTok = undefined;
            else videosTok = undefined;
            appendBatch([], shortsTok, videosTok);
            continue;
          }

          if (useShorts) {
            shortsTok = data.nextContinuation;
          } else {
            videosTok = data.nextContinuation;
          }
          appendBatch(data.videos, shortsTok, videosTok);
          // Yield briefly so touch swiping stays silky smooth on older Android 10 phones during background sync
          await new Promise((r) => window.setTimeout(r, 120));
        }
      } catch {
        // Ignore transient network errors gracefully
      } finally {
        loadingMoreRef.current = false;
        setLoadingMoreChannelId(null);
      }
    },
    [updateState]
  );

  // Auto-sync any already-saved real YouTube channels that haven't finished loading all videos yet
  useEffect(() => {
    if (!state || state.offlineOnlyMode || loadingMoreRef.current) return;
    const pendingChannel = state.channels.find(
      (c) =>
        c.approved &&
        c.source === 'youtube' &&
        !c.singleVideoOnly &&
        !DEMO_CHANNEL_IDS.has(c.id) &&
        c.hasMore !== false &&
        !autoSyncedChannelsRef.current.has(c.id)
    );
    if (pendingChannel) {
      autoSyncedChannelsRef.current.add(pendingChannel.id);
      syncAllChannelVideos(pendingChannel.id);
    }
  }, [state, syncAllChannelVideos]);

  // Automatically check all whitelisted YouTube channels for newly published videos & Shorts
  const checkChannelsForNewVideos = useCallback(
    async (manual = false) => {
      const snap = stateRef.current;
      if (!snap || snap.offlineOnlyMode || checkingNewRef.current || loadingMoreRef.current) {
        return;
      }

      const eligibleChannels = snap.channels.filter(
        (c) =>
          c.approved &&
          c.source === 'youtube' &&
          !c.singleVideoOnly &&
          !DEMO_CHANNEL_IDS.has(c.id)
      );

      if (eligibleChannels.length === 0) {
        if (manual) {
          setAutoImportNotice('No YouTube channels added yet to check for new videos.');
        }
        return;
      }

      checkingNewRef.current = true;
      lastNewCheckTsRef.current = Date.now();
      setIsCheckingNewVideos(true);
      if (manual) setAutoImportNotice(null);

      let totalImported = 0;

      try {
        for (const ch of eligibleChannels) {
          const latestSnap = stateRef.current;
          if (!latestSnap || latestSnap.offlineOnlyMode) break;
          if (!latestSnap.channels.some((c) => c.id === ch.id)) continue;

          try {
            const data = await resolveYouTubeUrl(ch.handleOrUrl);
            const fetched = data.videos ?? [];
            const fallbackArtwork = CATEGORY_META[ch.category]?.artwork ?? ARTWORK.garden;
            const checkedAt = new Date().toISOString();

            const snapBefore = stateRef.current;
            if (!snapBefore) continue;
            const existingBefore = new Set(
              snapBefore.videos.map((v) => v.youtubeId).filter(Boolean)
            );
            const deletedBefore = new Set(snapBefore.blockedYouTubeIds ?? []);
            const addedForChannel = fetched.filter(
              (rv) =>
                !existingBefore.has(rv.videoId) &&
                !deletedBefore.has(rv.videoId) &&
                isTextBlockedByRules(`${rv.title} ${ch.name}`, snapBefore.safetyRules).length === 0
            ).length;

            updateState((prev) => {
              if (!prev.channels.some((c) => c.id === ch.id)) return prev;
              const existingYtIds = new Set(
                prev.videos.map((v) => v.youtubeId).filter(Boolean)
              );
              const deletedYtIds = new Set(prev.blockedYouTubeIds ?? []);
              const nowTs = Date.now();

              const brandNew: VideoItem[] = fetched
                .filter((rv) => !existingYtIds.has(rv.videoId) && !deletedYtIds.has(rv.videoId))
                .filter(
                  (rv) =>
                    isTextBlockedByRules(`${rv.title} ${ch.name}`, prev.safetyRules).length === 0
                )
                .map((rv, idx) => ({
                  id: `vid-yt-${rv.videoId}-${nowTs + idx}`,
                  title: rv.title,
                  channelId: ch.id,
                  channelName: ch.name,
                  source: 'youtube',
                  sourceUrl: rv.watchUrl,
                  youtubeId: rv.videoId,
                  isShort: rv.isShort,
                  category: ch.category,
                  ageGroup: ch.ageGroup,
                  durationSeconds: rv.isShort ? 45 : 90,
                  artworkUrl: rv.thumbnailUrl || fallbackArtwork,
                  learningBeats: [rv.title],
                  melodyNotes: [523.25, 587.33, 659.25, 783.99],
                  downloaded: false,
                  downloadSizeMb: 12.0,
                  likedByChildIds: [],
                  createdAt: rv.publishedAt || checkedAt,
                }));

              return {
                ...prev,
                channels: prev.channels.map((c) =>
                  c.id === ch.id ? { ...c, lastAutoCheckedAt: checkedAt } : c
                ),
                videos: brandNew.length > 0 ? [...brandNew, ...prev.videos] : prev.videos,
              };
            });

            totalImported += addedForChannel;
          } catch {
            // Skip transient errors for individual channels
          }
        }

        if (totalImported > 0) {
          setAutoImportNotice(
            `Auto-imported ${totalImported} new ${totalImported === 1 ? 'video' : 'videos'} from your whitelisted YouTube channels.`
          );
        } else if (manual) {
          setAutoImportNotice('All whitelisted YouTube channels are up to date — no new videos yet.');
        }
      } finally {
        checkingNewRef.current = false;
        setIsCheckingNewVideos(false);
      }
    },
    [updateState]
  );

  // Run automatic new-video check on startup, on tab return (after 10m), and every 15 minutes
  const hasHydratedRef = useRef(false);
  useEffect(() => {
    if (!state || state.offlineOnlyMode) return;

    if (!hasHydratedRef.current) {
      hasHydratedRef.current = true;
      const startupTimer = window.setTimeout(() => {
        checkChannelsForNewVideos(false);
      }, 3500);
      return () => window.clearTimeout(startupTimer);
    }
  }, [state, checkChannelsForNewVideos]);

  useEffect(() => {
    const INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
    const interval = window.setInterval(() => {
      checkChannelsForNewVideos(false);
    }, INTERVAL_MS);

    const onVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastNewCheckTsRef.current > 10 * 60 * 1000
      ) {
        checkChannelsForNewVideos(false);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [checkChannelsForNewVideos]);

  const hasMoreYouTubeVideos = useMemo(() => {
    if (!state || state.offlineOnlyMode) return false;
    return state.channels.some(
      (c) =>
        c.approved &&
        c.source === 'youtube' &&
        !c.singleVideoOnly &&
        !DEMO_CHANNEL_IDS.has(c.id) &&
        c.hasMore !== false
    );
  }, [state?.channels, state?.offlineOnlyMode]);

  const handleLoadMoreFromPlayer = useCallback(() => {
    syncAllChannelVideos();
  }, [syncAllChannelVideos]);

  const handleSelectTab = (tab: ActiveTab) => {
    flushHistoryToVault();
    if (tab === 'parent') {
      if (parentUnlocked) {
        setActiveTab('parent');
      } else {
        setPinModalPurpose('open_parent');
      }
      return;
    }
    setActiveTab(tab);
  };

  const isProfileSwitchLocked = state?.safetyRules.lockProfileSwitching !== false;

  const handleRequestChildSwitch = () => {
    if (parentUnlocked || !isProfileSwitchLocked) {
      setChildSwitcherOpen(true);
      return;
    }
    setPinModalPurpose('switch_child');
  };

  const handleResetPinLocally = (newPinHash: string) => {
    updateState((prev) => ({
      ...prev,
      pinHash: newPinHash,
      isDefaultPin: false,
    }));
  };

  const handleFactoryResetLocalVault = async () => {
    await clearEncryptedVault();
    await clearAllOfflineMedia();
    const defaultPinHash = await hashPin('1234');
    const fresh = createInitialAppState(defaultPinHash);
    setLiveUsedSeconds(fresh.profiles[0]?.usedSecondsToday ?? 0);
    setState(fresh);
    const savedStats = await saveEncryptedState(fresh);
    setVaultStats(savedStats);
    setParentUnlocked(false);
    setActiveTab('shorts');
    if (fresh.videos[0]) {
      setActiveVideoId(fresh.videos[0].id);
    }
  };

  const handlePinSuccess = () => {
    const purpose = pinModalPurpose;
    setPinModalPurpose(null);
    if (purpose === 'open_parent') {
      setParentUnlocked(true);
      setActiveTab('parent');
    } else if (purpose === 'switch_child') {
      setChildSwitcherOpen(true);
    } else if (purpose === 'unlock_extra_time') {
      updateState((prev) => ({
        ...prev,
        safetyRules: { ...prev.safetyRules, bedtimeEnabled: false },
        profiles: prev.profiles.map((p) =>
          p.id === prev.activeChildId
            ? { ...p, dailyLimitMinutes: p.dailyLimitMinutes + 15 }
            : p
        ),
      }));
    }
  };

  if (!state || !activeChild) {
    return (
      <div className="app-full-h flex items-center justify-center bg-[#F7F9FC] text-slate-700">
        <p className="text-sm font-medium">Unlocking local encrypted vault...</p>
      </div>
    );
  }

  const remainingSeconds = Math.max(
    0,
    activeChild.dailyLimitMinutes * 60 - liveUsedSeconds
  );
  const remainingMinutes = Math.ceil(remainingSeconds / 60);
  const usedPct = Math.min(
    100,
    Math.round(
      (liveUsedSeconds / Math.max(1, activeChild.dailyLimitMinutes * 60)) *
        100
    )
  );

  const navDestinations: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'shorts', label: 'Shorts', icon: <PlaySquare className="w-5 h-5" /> },
    { id: 'explore', label: 'Explore', icon: <Compass className="w-5 h-5" /> },
    { id: 'offline', label: 'Offline', icon: <Plane className="w-5 h-5" /> },
    {
      id: 'parent',
      label: 'Parents',
      icon: parentUnlocked ? <Unlock className="w-5 h-5" /> : <Lock className="w-5 h-5" />,
    },
  ];

  return (
    <div className="app-full-h w-full flex flex-col lg:flex-row bg-[#F7F9FC] overflow-hidden">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex flex-col w-64 shrink-0 bg-white border-r border-slate-200 p-5 justify-between">
        <div className="space-y-6">
          {/* Brand Wordmark (Single clean element) */}
          <button
            type="button"
            onClick={() => setActiveTab('shorts')}
            className="text-left px-1 text-2xl font-extrabold tracking-tight text-sky-700 font-display whitespace-nowrap"
          >
            SproutReel
          </button>

          {/* Active Child Profile Card (Parent PIN required to switch when locked) */}
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
            <button
              type="button"
              onClick={handleRequestChildSwitch}
              className="w-full flex items-center gap-3 text-left group"
            >
              <ChildAvatar avatarId={activeChild.avatarId} size="md" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-slate-900 truncate group-hover:text-sky-700 transition-colors">
                  {activeChild.name}
                </p>
                <p className="text-xs text-slate-500 flex items-center gap-1">
                  <span>{AGE_GROUP_LABELS[activeChild.ageGroup]}</span>
                  {isProfileSwitchLocked ? (
                    <>
                      <span>·</span>
                      <Lock className="w-3 h-3 text-slate-400" />
                    </>
                  ) : (
                    <span>· Switch</span>
                  )}
                </p>
              </div>
            </button>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-sky-600" />
                  <span>Time left</span>
                </span>
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  {remainingMinutes}m
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    usedPct >= 85 ? 'bg-orange-500' : 'bg-sky-600'
                  }`}
                  style={{ width: `${usedPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav className="space-y-1.5" aria-label="Main navigation">
            {navDestinations.map((dest) => {
              const active = activeTab === dest.id;
              return (
                <button
                  key={dest.id}
                  type="button"
                  onClick={() => handleSelectTab(dest.id)}
                  className={`w-full min-h-[50px] px-4 py-3 rounded-2xl text-sm font-bold flex items-center gap-3 transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-sky-600 text-white shadow-sm'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {dest.icon}
                  <span>{dest.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Install Action & Quiet Privacy / Mode Note */}
        <div className="pt-4 border-t border-slate-100 space-y-3 text-xs text-slate-500 px-1">
          <PWAInstallButton />
          <div className="space-y-1.5">
            {state.offlineOnlyMode ? (
              <p className="font-semibold text-emerald-700 flex items-center gap-1.5">
                <WifiOff className="w-4 h-4 shrink-0" />
                <span>Offline-Only Travel Mode</span>
              </p>
            ) : (
              <p className="font-medium text-slate-600 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Ad-free · Whitelist Only</span>
              </p>
            )}
            <p className="text-[11px] text-slate-400">
              Local AES-256 vault · Zero server tracking
            </p>
          </div>
        </div>
      </aside>

      {/* Dismissible Mobile Install App Bar (hidden on Shorts for true fullscreen Reels experience; auto-hides once installed) */}
      {activeTab !== 'parent' && activeTab !== 'shorts' && <PWAInstallBanner />}

      {/* Mobile Compact Top App Bar (hidden on Shorts tab so Shorts fill the full smartphone viewport like YouTube Shorts) */}
      {activeTab !== 'shorts' && (
        <header className="lg:hidden sticky top-0 z-30 h-[52px] shrink-0 bg-white border-b border-slate-200 px-3 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleRequestChildSwitch}
            aria-label="Switch child profile"
            className="min-h-[44px] flex items-center gap-2 pr-2 rounded-full hover:bg-slate-100 transition-colors"
          >
            <ChildAvatar avatarId={activeChild.avatarId} size="sm" />
            <span className="text-xs font-bold text-slate-900 max-w-[72px] truncate">
              {activeChild.name}
            </span>
          </button>

          <span className="text-lg font-extrabold tracking-tight text-sky-700 font-display whitespace-nowrap">
            SproutReel
          </span>

          <button
            type="button"
            onClick={() => handleSelectTab('parent')}
            aria-label="Open parent controls"
            className="min-h-[44px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-mono tabular-nums font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Clock className="w-3.5 h-3.5 text-sky-600" />
            <span>{remainingMinutes}m</span>
          </button>
        </header>
      )}

      {/* Main Responsive Content Canvas */}
      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {activeTab === 'shorts' && (
          <ReelPlayer
            videos={playableVideos}
            activeVideoId={activeVideoId}
            activeChild={activeChild}
            remainingMinutes={remainingMinutes}
            offlineOnlyMode={state.offlineOnlyMode}
            isLocked={Boolean(lockReason) || Boolean(pinModalPurpose)}
            hasMoreVideos={hasMoreYouTubeVideos}
            isLoadingMore={Boolean(loadingMoreChannelId)}
            onLoadMore={handleLoadMoreFromPlayer}
            onSelectVideo={handleSelectVideo}
            onToggleLike={handleToggleLike}
            onToggleDownload={handleToggleDownload}
            onVideoStarted={handleVideoStarted}
            onOpenExplore={handleOpenExplore}
            onOpenChildSwitcher={handleRequestChildSwitch}
            onOpenParentControls={handleOpenParentFromPlayer}
          />
        )}

        {activeTab === 'explore' && (
          <ExploreLibrary
            videos={playableVideos}
            channels={state.channels}
            activeChild={activeChild}
            offlineOnlyMode={state.offlineOnlyMode}
            hasMoreVideos={hasMoreYouTubeVideos}
            isLoadingMore={Boolean(loadingMoreChannelId)}
            onLoadMore={(chId) => syncAllChannelVideos(chId)}
            onPlayVideo={(id) => {
              setActiveVideoId(id);
              setActiveTab('shorts');
            }}
            onToggleDownload={handleToggleDownload}
            onToggleLike={handleToggleLike}
          />
        )}

        {activeTab === 'offline' && (
          <OfflineTravelView
            allChildVideos={ageSafeVideos}
            downloadedVideos={downloadedVideos}
            activeChild={activeChild}
            offlineOnlyMode={state.offlineOnlyMode}
            onPlayVideo={(id) => {
              setActiveVideoId(id);
              setActiveTab('shorts');
            }}
            onToggleDownload={handleToggleDownload}
            onAddLocalOfflineVideo={handleAddLocalOfflineVideo}
            onOpenParentOfflineSettings={() => handleSelectTab('parent')}
          />
        )}

        {activeTab === 'parent' && parentUnlocked && (
          <ParentDashboard
            state={state}
            vaultStats={vaultStats}
            loadingMoreChannelId={loadingMoreChannelId}
            isCheckingNewVideos={isCheckingNewVideos}
            autoImportNotice={autoImportNotice}
            onCheckNewVideos={() => checkChannelsForNewVideos(true)}
            onSyncAllChannel={(chId, sTok, vTok, meta) =>
              syncAllChannelVideos(chId, sTok, vTok, meta)
            }
            onDeleteVideo={handleDeleteVideo}
            onDeleteChannel={handleDeleteChannel}
            onUpdateState={updateState}
            onRestoreState={(restored) => {
              setState(restored);
              if (restored.videos[0]) {
                setActiveVideoId(restored.videos[0].id);
              }
            }}
            onWatchVideoNow={(videoId) => {
              setActiveVideoId(videoId);
              setParentUnlocked(false);
              setActiveTab('shorts');
            }}
            onExitParentMode={() => {
              setParentUnlocked(false);
              setActiveTab('shorts');
            }}
          />
        )}
      </main>

      {/* Mobile Ergonomic Bottom Tab Bar (hidden during Shorts for full edge-to-edge YouTube Shorts / FB Reels immersion) */}
      {activeTab !== 'shorts' && (
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden shrink-0 z-30 bg-white border-t border-slate-200 pb-safe"
        >
          <div className="grid grid-cols-4 h-16 items-center">
            {navDestinations.map((dest) => {
              const active = activeTab === dest.id;
              return (
                <button
                  key={dest.id}
                  type="button"
                  onClick={() => handleSelectTab(dest.id)}
                  className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-colors ${
                    active ? 'text-sky-600' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {dest.icon}
                  <span className="text-[11px] font-bold tracking-tight">{dest.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Toddler-Friendly Child Profile Switcher Bottom Sheet / Modal */}
      {childSwitcherOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Choose who is watching"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 p-6 space-y-5 shadow-2xl">
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold text-slate-900">Who is watching?</h2>
              <button
                type="button"
                onClick={() => setChildSwitcherOpen(false)}
                aria-label="Close profile switcher"
                className="min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {state.profiles.map((child) => {
                const selected = child.id === activeChild.id;
                const usedSec = selected ? liveUsedSeconds : child.usedSecondsToday;
                const minsLeft = Math.max(
                  0,
                  Math.ceil((child.dailyLimitMinutes * 60 - usedSec) / 60)
                );
                return (
                  <button
                    key={child.id}
                    type="button"
                    onClick={() => {
                      flushHistoryToVault();
                      flushTimerToVault();
                      updateState((prev) => ({ ...prev, activeChildId: child.id }));
                      setChildSwitcherOpen(false);
                    }}
                    className={`p-4 rounded-2xl border-2 flex flex-col items-center text-center gap-2 transition-all ${
                      selected
                        ? 'border-sky-600 bg-sky-50'
                        : 'border-slate-200 bg-white hover:border-sky-300'
                    }`}
                  >
                    <ChildAvatar avatarId={child.avatarId} size="lg" />
                    <div>
                      <p className="text-base font-bold text-slate-900">{child.name}</p>
                      <p className="text-xs text-slate-500">
                        {AGE_GROUP_LABELS[child.ageGroup]} · {minsLeft}m left
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Daily Screen Time / Bedtime Lock Overlay */}
      {lockReason && (
        <TimeLimitLockScreen
          child={activeChild}
          reason={lockReason}
          hasOtherChildren={state.profiles.length > 1}
          onRequestParentUnlock={() => setPinModalPurpose('unlock_extra_time')}
          onSwitchChild={handleRequestChildSwitch}
        />
      )}

      {/* Passcode-Protected Parent Gate with 100% Local Recovery */}
      <PinGateModal
        open={Boolean(pinModalPurpose)}
        title={
          pinModalPurpose === 'unlock_extra_time'
            ? 'Unlock Extra Screen Time'
            : pinModalPurpose === 'switch_child'
              ? 'Switch Child Profile'
              : 'Parent Controls'
        }
        subtitle={
          pinModalPurpose === 'unlock_extra_time'
            ? `Add 15 minutes for ${activeChild.name}`
            : pinModalPurpose === 'switch_child'
              ? 'Parent passcode required to switch child'
              : 'Passcode protected settings'
        }
        pinHash={state.pinHash}
        isDefaultPin={state.isDefaultPin}
        recoveryQuestion={state.recoveryQuestion}
        recoveryAnswerHash={state.recoveryAnswerHash}
        onSuccess={handlePinSuccess}
        onResetPinLocally={handleResetPinLocally}
        onFactoryResetLocalVault={handleFactoryResetLocalVault}
        onClose={() => setPinModalPurpose(null)}
      />
    </div>
  );
}
