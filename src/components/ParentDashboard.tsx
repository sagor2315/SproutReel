import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Crown,
  Download,
  Film,
  HardDrive,
  History,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Tv,
  Upload,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import {
  AgeGroup,
  AppState,
  AvatarId,
  ChildProfile,
  EncryptedVaultStats,
  VideoCategory,
  VideoItem,
  WhitelistedChannel,
} from '../types';
import { ARTWORK, CATEGORY_META, getTodayDateString } from '../data/seedData';
import {
  AGE_GROUP_LABELS,
  SOURCE_LABELS,
  extractYouTubeVideoId,
  formatDuration,
  inspectExternalLink,
  isTextBlockedByRules,
} from '../utils/contentFilter';
import {
  createEncryptedDriveBackup,
  decryptDriveBackup,
  hashPin,
  hashRecoveryAnswer,
  verifyPin,
} from '../utils/cryptoVault';
import { AVATAR_CATALOG, ChildAvatar } from './ChildAvatar';
import { PWAInstallButton } from './PWAInstallButton';
import { apiUrl } from '../utils/api';

type ParentSection = 'overview' | 'channels' | 'timer' | 'profiles' | 'vault';

interface ParentDashboardProps {
  state: AppState;
  vaultStats: EncryptedVaultStats | null;
  loadingMoreChannelId: string | null;
  isCheckingNewVideos: boolean;
  autoImportNotice: string | null;
  onCheckNewVideos: () => void;
  onSyncAllChannel: (
    channelId: string,
    overrideShortsToken?: string,
    overrideVideosToken?: string,
    overrideChannelMeta?: {
      name: string;
      handleOrUrl: string;
      category: VideoCategory;
      ageGroup: AgeGroup;
    }
  ) => void;
  onDeleteVideo: (videoId: string) => void;
  onDeleteChannel: (channelId: string) => void;
  onUpdateState: (updater: (prev: AppState) => AppState) => void;
  onRestoreState: (restored: AppState) => void;
  onWatchVideoNow: (videoId: string) => void;
  onExitParentMode: () => void;
}

export const ParentDashboard: React.FC<ParentDashboardProps> = ({
  state,
  vaultStats,
  loadingMoreChannelId,
  isCheckingNewVideos,
  autoImportNotice,
  onCheckNewVideos,
  onSyncAllChannel,
  onDeleteVideo,
  onDeleteChannel,
  onUpdateState,
  onRestoreState,
  onWatchVideoNow,
  onExitParentMode,
}) => {
  const [section, setSection] = useState<ParentSection>('overview');

  // Link importer form state
  const [importMode, setImportMode] = useState<'channel' | 'single_video'>('channel');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkChannelName, setLinkChannelName] = useState('');
  const [linkAgeGroup, setLinkAgeGroup] = useState<AgeGroup>('toddler');
  const [linkCategory, setLinkCategory] = useState<VideoCategory>('learning');
  const [isFetchingYouTube, setIsFetchingYouTube] = useState(false);
  const [linkFeedback, setLinkFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
    firstVideoId?: string;
  } | null>(null);

  // Channel & individual video manager state
  const [confirmDeleteChannelId, setConfirmDeleteChannelId] = useState<string | null>(null);
  const [selectedManageChannelId, setSelectedManageChannelId] = useState<string>('all');
  const [videoSearchQuery, setVideoSearchQuery] = useState('');
  const [videoManagerLimit, setVideoManagerLimit] = useState(40);
  const videoManagerRef = useRef<HTMLDivElement | null>(null);

  // Watch history pagination & filter
  const HISTORY_PAGE_SIZE = 8;
  const [historyPage, setHistoryPage] = useState(1);
  const [historyChildFilter, setHistoryChildFilter] = useState<string>('all');

  // Custom daily screen time inputs per child
  const [customMinutesMap, setCustomMinutesMap] = useState<Record<string, string>>({});

  // Blocked keyword input
  const [newKeyword, setNewKeyword] = useState('');

  // Child profile editing & creation state
  const [editingChildId, setEditingChildId] = useState<string | null>(null);
  const [editChildName, setEditChildName] = useState('');
  const [editChildAge, setEditChildAge] = useState(4);
  const [editChildAgeGroup, setEditChildAgeGroup] = useState<AgeGroup>('toddler');
  const [confirmDeleteProfileId, setConfirmDeleteProfileId] = useState<string | null>(null);
  const [newChildName, setNewChildName] = useState('');
  const [newChildAge, setNewChildAge] = useState(4);
  const [newChildAgeGroup, setNewChildAgeGroup] = useState<AgeGroup>('toddler');
  const [newChildAvatar, setNewChildAvatar] = useState<AvatarId>('bunny');

  // Parent Passcode & 100% Local Recovery Question state
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmNewPin, setConfirmNewPin] = useState('');
  const [pinFeedback, setPinFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [recoveryQuestionInput, setRecoveryQuestionInput] = useState(
    state.recoveryQuestion || 'What city were you born in?'
  );
  const [recoveryAnswerInput, setRecoveryAnswerInput] = useState('');
  const [recoveryFeedback, setRecoveryFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Drive Backup state
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [backupStatus, setBackupStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isPlus = state.subscription.tier === 'family_plus';
  const activeChild =
    state.profiles.find((p) => p.id === state.activeChildId) ?? state.profiles[0];

  const liveInspection = useMemo(() => {
    if (!linkUrl.trim() && !linkTitle.trim()) return null;
    return inspectExternalLink(linkUrl, linkTitle, linkChannelName, state.safetyRules);
  }, [linkUrl, linkTitle, linkChannelName, state.safetyRules]);

  const managedVideos = useMemo(() => {
    const query = videoSearchQuery.trim().toLowerCase();
    return state.videos.filter((v) => {
      if (selectedManageChannelId !== 'all' && v.channelId !== selectedManageChannelId) {
        return false;
      }
      if (query) {
        const haystack = `${v.title} ${v.channelName}`.toLowerCase();
        return haystack.includes(query);
      }
      return true;
    });
  }, [state.videos, selectedManageChannelId, videoSearchQuery]);

  const handleAddExternalLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkUrl.trim()) {
      setLinkFeedback({
        type: 'error',
        message:
          importMode === 'single_video'
            ? 'Paste a specific YouTube video/Shorts link (e.g. youtube.com/shorts/... or youtube.com/watch?v=...) or Facebook video link.'
            : 'Paste a YouTube channel link (e.g. youtube.com/@SuperSimpleSongs), YouTube Shorts link, or Facebook link.',
      });
      return;
    }

    const inspection = inspectExternalLink(
      linkUrl,
      linkTitle,
      linkChannelName,
      state.safetyRules
    );

    if (!inspection.allowed || !inspection.detectedSource) {
      setLinkFeedback({
        type: 'error',
        message: inspection.reasons.join(' '),
      });
      return;
    }

    const directYtVideoId =
      inspection.detectedSource === 'youtube' ? extractYouTubeVideoId(linkUrl) : undefined;

    // Enforce specific video/Short URL when parent explicitly chooses "Single Video / Short" mode
    if (
      importMode === 'single_video' &&
      inspection.detectedSource === 'youtube' &&
      !directYtVideoId
    ) {
      setLinkFeedback({
        type: 'error',
        message:
          'That looks like a full channel link. Paste a specific video or Shorts URL (youtube.com/watch?v=... or youtube.com/shorts/...) to import just 1 video, or switch to "Whole Channel".',
      });
      return;
    }

    const isSingleVideoImport = importMode === 'single_video' || Boolean(directYtVideoId);
    const categoryArtwork = CATEGORY_META[linkCategory]?.artwork ?? ARTWORK.garden;

    // REAL YOUTUBE CHANNEL / SHORTS / SINGLE VIDEO RESOLUTION
    if (inspection.detectedSource === 'youtube') {
      setIsFetchingYouTube(true);
      setLinkFeedback(null);
      try {
        const res = await fetch(apiUrl('/api/youtube/resolve'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: linkUrl.trim() }),
        });
        const data = (await res.json()) as {
          error?: string;
          channelId?: string;
          channelName?: string;
          canonicalUrl?: string;
          shortsContinuation?: string;
          videosContinuation?: string;
          hasMore?: boolean;
          videos?: Array<{
            videoId: string;
            title: string;
            thumbnailUrl: string;
            watchUrl: string;
            isShort: boolean;
            publishedAt?: string;
          }>;
        };

        if (!res.ok || !data.videos || data.videos.length === 0) {
          setLinkFeedback({
            type: 'error',
            message:
              data.error ||
              'Could not fetch that YouTube link. Please verify the video or channel is public.',
          });
          return;
        }

        const rawVideos = isSingleVideoImport ? data.videos.slice(0, 1) : data.videos;
        const resolvedCreatorName =
          linkChannelName.trim() || data.channelName || inspection.normalizedChannelName;

        // Filter every fetched YouTube Short/video through local blocked-keyword rules
        const blockedVideos: string[] = [];
        const approvedResolved = rawVideos.filter((v) => {
          const hits = isTextBlockedByRules(
            `${v.title} ${resolvedCreatorName}`,
            state.safetyRules
          );
          if (hits.length > 0) {
            blockedVideos.push(v.title);
            return false;
          }
          return true;
        });

        if (approvedResolved.length === 0) {
          setLinkFeedback({
            type: 'error',
            message: `Blocked by your local safety keywords (${rawVideos.length} video${rawVideos.length > 1 ? 's' : ''} filtered).`,
          });
          return;
        }

        const deletedYtIds = new Set(state.blockedYouTubeIds ?? []);

        let targetChannelId: string;
        let newChannel: WhitelistedChannel | null = null;

        if (isSingleVideoImport) {
          // Single-video handpick: NEVER pull or auto-sync the rest of the creator's channel
          const customCollectionName = linkChannelName.trim();
          if (customCollectionName) {
            const existingSingle = state.channels.find(
              (c) =>
                c.singleVideoOnly &&
                c.source === 'youtube' &&
                c.name.toLowerCase() === customCollectionName.toLowerCase()
            );
            targetChannelId = existingSingle ? existingSingle.id : `ch-yt-single-${Date.now()}`;
            if (!existingSingle) {
              newChannel = {
                id: targetChannelId,
                name: customCollectionName,
                source: 'youtube',
                handleOrUrl: linkUrl.trim(),
                ageGroup: linkAgeGroup,
                category: linkCategory,
                approved: true,
                addedAt: new Date().toISOString(),
                description: 'Handpicked individual YouTube videos approved by parent.',
                hasMore: false,
                singleVideoOnly: true,
              };
            }
          } else {
            const existingPicks = state.channels.find((c) => c.id === 'ch-handpicked-yt');
            targetChannelId = 'ch-handpicked-yt';
            if (!existingPicks) {
              newChannel = {
                id: targetChannelId,
                name: 'Handpicked YouTube Videos',
                source: 'youtube',
                handleOrUrl: 'Individual handpicked videos',
                ageGroup: linkAgeGroup,
                category: linkCategory,
                approved: true,
                addedAt: new Date().toISOString(),
                description: 'Specific individual YouTube videos & Shorts added one by one.',
                hasMore: false,
                singleVideoOnly: true,
              };
            }
          }
        } else {
          const existingChannel = state.channels.find(
            (c) =>
              c.source === 'youtube' &&
              !c.singleVideoOnly &&
              (c.name.toLowerCase() === resolvedCreatorName.toLowerCase() ||
                c.handleOrUrl.toLowerCase() === (data.canonicalUrl || linkUrl.trim()).toLowerCase())
          );

          targetChannelId = existingChannel ? existingChannel.id : `ch-yt-${Date.now()}`;

          if (!existingChannel) {
            newChannel = {
              id: targetChannelId,
              name: resolvedCreatorName,
              source: 'youtube',
              handleOrUrl: data.canonicalUrl || linkUrl.trim(),
              ageGroup: linkAgeGroup,
              category: linkCategory,
              approved: true,
              addedAt: new Date().toISOString(),
              description: `Parent-approved YouTube channel with ${approvedResolved.length}+ videos & Shorts.`,
              shortsContinuation: data.shortsContinuation,
              videosContinuation: data.videosContinuation,
              hasMore: Boolean(data.hasMore),
            };
          }
        }

        const existingYtIds = new Set(
          state.videos.map((v) => v.youtubeId).filter(Boolean)
        );

        const nowTs = Date.now();
        const newVideoItems: VideoItem[] = approvedResolved
          .filter((rv) => {
            if (existingYtIds.has(rv.videoId)) return false;
            // For full-channel imports, keep previously deleted videos hidden; for explicit single-video import, allow re-adding!
            if (!isSingleVideoImport && deletedYtIds.has(rv.videoId)) return false;
            return true;
          })
          .map((rv, idx) => ({
            id: `vid-yt-${rv.videoId}-${nowTs + idx}`,
            title:
              approvedResolved.length === 1 && linkTitle.trim()
                ? linkTitle.trim()
                : rv.title,
            channelId: targetChannelId,
            channelName: resolvedCreatorName,
            source: 'youtube',
            sourceUrl: rv.watchUrl,
            youtubeId: rv.videoId,
            isShort: rv.isShort,
            category: linkCategory,
            ageGroup: linkAgeGroup,
            durationSeconds: rv.isShort ? 45 : 90,
            artworkUrl: rv.thumbnailUrl || categoryArtwork,
            learningBeats: [rv.title],
            melodyNotes: [523.25, 587.33, 659.25, 783.99],
            downloaded: false,
            downloadSizeMb: 12.0,
            likedByChildIds: [],
            createdAt: rv.publishedAt || new Date().toISOString(),
          }));

        const importedYtIds = new Set(newVideoItems.map((v) => v.youtubeId).filter(Boolean));
        const firstPlayableId =
          newVideoItems[0]?.id ??
          state.videos.find((v) => v.youtubeId === approvedResolved[0].videoId)?.id;

        onUpdateState((prev) => ({
          ...prev,
          offlineOnlyMode: false, // Ensure online YouTube Shorts can play immediately
          // If parent intentionally re-imported a single video, remove it from blockedYouTubeIds
          blockedYouTubeIds: isSingleVideoImport
            ? (prev.blockedYouTubeIds ?? []).filter((id) => !importedYtIds.has(id))
            : prev.blockedYouTubeIds,
          channels: newChannel
            ? [newChannel, ...prev.channels]
            : prev.channels.map((c) =>
                c.id === targetChannelId
                  ? isSingleVideoImport
                    ? { ...c, approved: true }
                    : {
                        ...c,
                        approved: true,
                        handleOrUrl: data.canonicalUrl || c.handleOrUrl,
                        shortsContinuation: data.shortsContinuation ?? c.shortsContinuation,
                        videosContinuation: data.videosContinuation ?? c.videosContinuation,
                        hasMore: Boolean(data.hasMore || c.hasMore),
                      }
                  : c
              ),
          videos: [...newVideoItems, ...prev.videos],
        }));

        // Only background-sync remaining channel videos for Whole Channel imports (never for Single Video picks!)
        if (!isSingleVideoImport && (data.shortsContinuation || data.videosContinuation)) {
          onSyncAllChannel(
            targetChannelId,
            data.shortsContinuation,
            data.videosContinuation,
            {
              name: resolvedCreatorName,
              handleOrUrl: data.canonicalUrl || linkUrl.trim(),
              category: linkCategory,
              ageGroup: linkAgeGroup,
            }
          );
        }

        setLinkUrl('');
        setLinkTitle('');
        setLinkChannelName('');
        setLinkFeedback({
          type: 'success',
          message: isSingleVideoImport
            ? newVideoItems.length > 0
              ? `Imported only "${newVideoItems[0].title}" (single video pick — no other videos from that channel were added).`
              : `"${approvedResolved[0].title}" is already in your library.`
            : newVideoItems.length > 0
              ? `Loaded ${newVideoItems.length} videos from "${resolvedCreatorName}"${
                  data.hasMore
                    ? ' — syncing all remaining channel videos in the background!'
                    : ''
                }${
                  blockedVideos.length > 0
                    ? ` · ${blockedVideos.length} filtered out by safety rules`
                    : ''
                }`
              : `"${resolvedCreatorName}" is synced and ready to watch.`,
          firstVideoId: firstPlayableId,
        });
      } catch {
        setLinkFeedback({
          type: 'error',
          message:
            'Could not reach YouTube right now. Check your internet connection or try again.',
        });
      } finally {
        setIsFetchingYouTube(false);
      }
      return;
    }

    // FACEBOOK OR ORIGINAL LINK
    if (!linkTitle.trim()) {
      setLinkFeedback({
        type: 'error',
        message: 'Enter a child-friendly title for this Facebook link.',
      });
      return;
    }

    const channelId = isSingleVideoImport
      ? `ch-fb-single-${Date.now()}`
      : `ch-custom-${Date.now()}`;
    const existingChannel = state.channels.find(
      (c) =>
        c.name.toLowerCase() === inspection.normalizedChannelName.toLowerCase() &&
        c.source === inspection.detectedSource
    );

    const targetChannelId = existingChannel ? existingChannel.id : channelId;

    const newChannel: WhitelistedChannel | null = existingChannel
      ? null
      : {
          id: channelId,
          name: inspection.normalizedChannelName,
          source: inspection.detectedSource,
          handleOrUrl: linkUrl.trim(),
          ageGroup: linkAgeGroup,
          category: linkCategory,
          approved: true,
          addedAt: new Date().toISOString(),
          description: isSingleVideoImport
            ? `Handpicked ${SOURCE_LABELS[inspection.detectedSource]} video added via local filter.`
            : `Parent-approved ${SOURCE_LABELS[inspection.detectedSource]} channel added via local filter.`,
          singleVideoOnly: isSingleVideoImport,
          hasMore: false,
        };

    const newVideo: VideoItem = {
      id: `vid-custom-${Date.now()}`,
      title: linkTitle.trim(),
      channelId: targetChannelId,
      channelName: existingChannel ? existingChannel.name : inspection.normalizedChannelName,
      source: inspection.detectedSource,
      sourceUrl: linkUrl.trim(),
      youtubeId: inspection.youtubeId,
      category: linkCategory,
      ageGroup: linkAgeGroup,
      durationSeconds: 45,
      artworkUrl: categoryArtwork,
      learningBeats: [
        `Now watching ${linkTitle.trim()} from ${existingChannel ? existingChannel.name : inspection.normalizedChannelName}.`,
        'Parent-approved and filtered locally on this device.',
        'Ad-free viewing mode is protecting this session.',
      ],
      melodyNotes: [523.25, 587.33, 659.25, 783.99, 659.25],
      downloaded: false,
      downloadSizeMb: 14.0,
      likedByChildIds: [],
      createdAt: new Date().toISOString(),
    };

    onUpdateState((prev) => ({
      ...prev,
      channels: newChannel ? [newChannel, ...prev.channels] : prev.channels,
      videos: [newVideo, ...prev.videos],
    }));

    setLinkUrl('');
    setLinkTitle('');
    setLinkChannelName('');
    setLinkFeedback({
      type: 'success',
      message: `"${newVideo.title}" passed all local safety rules and was added to the whitelist.`,
      firstVideoId: newVideo.id,
    });
  };

  const handleAddKeyword = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newKeyword.trim().toLowerCase();
    if (!cleaned) return;
    if (state.safetyRules.blockedKeywords.includes(cleaned)) {
      setNewKeyword('');
      return;
    }
    onUpdateState((prev) => ({
      ...prev,
      safetyRules: {
        ...prev.safetyRules,
        blockedKeywords: [cleaned, ...prev.safetyRules.blockedKeywords],
      },
    }));
    setNewKeyword('');
  };

  const handleAddChild = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newChildName.trim()) return;
    if (!isPlus && state.profiles.length >= 2) {
      return;
    }
    const avatarDef = AVATAR_CATALOG.find((a) => a.id === newChildAvatar);
    const safeAvatar: AvatarId =
      avatarDef?.premium && !isPlus ? 'fox' : newChildAvatar;

    const child: ChildProfile = {
      id: `child-${Date.now()}`,
      name: newChildName.trim(),
      age: newChildAge,
      ageGroup: newChildAgeGroup,
      avatarId: safeAvatar,
      dailyLimitMinutes: 30,
      usedSecondsToday: 0,
      lastResetDate: getTodayDateString(),
    };

    onUpdateState((prev) => ({
      ...prev,
      profiles: [...prev.profiles, child],
      activeChildId: child.id,
    }));
    setNewChildName('');
  };

  const handleStartEditChild = (child: ChildProfile) => {
    setEditingChildId(child.id);
    setEditChildName(child.name);
    setEditChildAge(child.age);
    setEditChildAgeGroup(child.ageGroup);
    setConfirmDeleteProfileId(null);
  };

  const handleSaveEditChild = (e: React.FormEvent, childId: string) => {
    e.preventDefault();
    const trimmed = editChildName.trim();
    if (!trimmed) return;
    const safeAge = Math.max(1, Math.min(14, Number(editChildAge) || 4));
    onUpdateState((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === childId
          ? { ...p, name: trimmed, age: safeAge, ageGroup: editChildAgeGroup }
          : p
      ),
      history: prev.history.map((h) =>
        h.childId === childId ? { ...h, childName: trimmed } : h
      ),
    }));
    setEditingChildId(null);
  };

  const handleSetChildLimitMinutes = (childId: string, minutes: number) => {
    const safeMins = Math.max(1, Math.min(360, Math.round(minutes)));
    onUpdateState((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === childId ? { ...p, dailyLimitMinutes: safeMins } : p
      ),
    }));
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinFeedback(null);

    if (!/^\d{4}$/.test(currentPin)) {
      setPinFeedback({ type: 'error', text: 'Enter your current 4-digit passcode first.' });
      return;
    }
    const matchesCurrent = await verifyPin(currentPin, state.pinHash);
    if (!matchesCurrent) {
      setPinFeedback({
        type: 'error',
        text: 'Current passcode is incorrect. Default initial passcode is 1234.',
      });
      return;
    }
    if (!/^\d{4}$/.test(newPin)) {
      setPinFeedback({ type: 'error', text: 'New passcode must be exactly 4 digits.' });
      return;
    }
    if (newPin !== confirmNewPin) {
      setPinFeedback({
        type: 'error',
        text: 'New passcode and confirmation do not match.',
      });
      return;
    }

    const nextHash = await hashPin(newPin);
    onUpdateState((prev) => ({
      ...prev,
      pinHash: nextHash,
      isDefaultPin: false,
    }));
    setCurrentPin('');
    setNewPin('');
    setConfirmNewPin('');
    setPinFeedback({
      type: 'success',
      text: 'Parent passcode updated and hashed locally on this device with SHA-256.',
    });
  };

  const handleSaveRecoveryQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryFeedback(null);
    const q = recoveryQuestionInput.trim();
    const ans = recoveryAnswerInput.trim();
    if (q.length < 5) {
      setRecoveryFeedback({
        type: 'error',
        text: 'Enter a clear security question (at least 5 characters).',
      });
      return;
    }
    if (ans.length < 2) {
      setRecoveryFeedback({
        type: 'error',
        text: 'Enter a secret answer (at least 2 characters).',
      });
      return;
    }
    const answerHash = await hashRecoveryAnswer(ans);
    onUpdateState((prev) => ({
      ...prev,
      recoveryQuestion: q,
      recoveryAnswerHash: answerHash,
    }));
    setRecoveryAnswerInput('');
    setRecoveryFeedback({
      type: 'success',
      text: 'Local recovery question saved in your encrypted on-device vault (zero server or cloud needed).',
    });
  };

  const filteredHistory = useMemo(() => {
    if (historyChildFilter === 'all') return state.history;
    return state.history.filter((h) => h.childId === historyChildFilter);
  }, [state.history, historyChildFilter]);

  const totalHistoryPages = Math.max(1, Math.ceil(filteredHistory.length / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
  const paginatedHistory = useMemo(() => {
    const start = (safeHistoryPage - 1) * HISTORY_PAGE_SIZE;
    return filteredHistory.slice(start, start + HISTORY_PAGE_SIZE);
  }, [filteredHistory, safeHistoryPage]);

  const handleExportBackup = async () => {
    try {
      setBackupStatus(null);
      const { filename, content, sizeBytes } = await createEncryptedDriveBackup(
        state,
        backupPassphrase
      );
      const blob = new Blob([content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupStatus({
        type: 'success',
        text: `Encrypted vault exported (${filename}, ${sizeBytes.toLocaleString()} bytes). Upload it directly to your personal Google Drive or device files.`,
      });
    } catch (err) {
      setBackupStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to export backup.',
      });
    }
  };

  const handleRestoreBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setBackupStatus(null);
      const text = await file.text();
      const restored = await decryptDriveBackup(text, restorePassphrase);
      onRestoreState(restored);
      setBackupStatus({
        type: 'success',
        text: `Vault decrypted and restored (${restored.profiles.length} profiles, ${restored.channels.length} channels, ${restored.videos.length} videos).`,
      });
      setRestorePassphrase('');
    } catch (err) {
      setBackupStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to decrypt vault file.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const navItems: Array<{ id: ParentSection; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Activity & History', icon: <History className="w-4 h-4" /> },
    { id: 'channels', label: 'Channels & Links', icon: <Link2 className="w-4 h-4" /> },
    { id: 'timer', label: 'Screen Time & Offline', icon: <Clock className="w-4 h-4" /> },
    { id: 'profiles', label: 'Profiles & Plan', icon: <Users className="w-4 h-4" /> },
    { id: 'vault', label: 'Passcode & Vault', icon: <KeyRound className="w-4 h-4" /> },
  ];

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 pb-12 bg-[#F7F9FC]">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Parent Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-700">
              <ShieldCheck className="w-4 h-4" />
              <span>Passcode-Protected Parent Controls · Local Device Only</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
              Parent Dashboard
            </h1>
          </div>
          <div className="flex items-center flex-wrap gap-2.5 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onExitParentMode}
              className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Lock className="w-4 h-4" />
              <span>Lock & Return to Kid View</span>
            </button>
          </div>
        </div>

        {/* Prominent Passcode Security Prompt when still using default 1234 */}
        {state.isDefaultPin && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-amber-950">
              <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed">
                <p className="font-bold text-sm">Default passcode (1234) is active</p>
                <p className="text-amber-900/90 mt-0.5">
                  Change your 4-digit parent passcode and set a local recovery question so only you can unlock settings — 100% stored on this device.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSection('vault')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
            >
              Change Passcode Now
            </button>
          </div>
        )}

        {/* Section Tabs — all 5 sections visible at a glance on mobile & desktop */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          {navItems.map((item, idx) => {
            const active = section === item.id;
            const isLastOdd = idx === navItems.length - 1 && navItems.length % 2 === 1;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`min-h-[44px] px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center sm:justify-start gap-2 transition-colors whitespace-nowrap ${
                  isLastOdd ? 'col-span-2 sm:col-span-1' : ''
                } ${
                  active
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* SECTION 1: OVERVIEW & WATCH HISTORY */}
        {section === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {state.profiles.map((child) => {
                const limitSec = child.dailyLimitMinutes * 60;
                const pct = Math.min(100, Math.round((child.usedSecondsToday / Math.max(1, limitSec)) * 100));
                const remainingMin = Math.max(0, Math.ceil((limitSec - child.usedSecondsToday) / 60));

                return (
                  <div
                    key={child.id}
                    className="bg-white rounded-3xl border border-slate-200 p-5 space-y-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <ChildAvatar avatarId={child.avatarId} size="md" />
                        <div className="min-w-0">
                          <h2 className="text-base font-bold text-slate-900 truncate">
                            {child.name}
                          </h2>
                          <p className="text-xs text-slate-500">
                            Age {child.age} · {AGE_GROUP_LABELS[child.ageGroup]}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono tabular-nums text-sm font-bold text-slate-900">
                          {remainingMin}m left
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            handleStartEditChild(child);
                            setSection('profiles');
                          }}
                          aria-label={`Edit ${child.name} profile`}
                          title="Edit or delete child profile"
                          className="min-h-[34px] min-w-[34px] px-2 rounded-lg bg-slate-100 hover:bg-sky-50 text-slate-600 hover:text-sky-700 flex items-center justify-center transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            pct >= 90 ? 'bg-orange-500' : 'bg-sky-600'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <p className="text-xs text-slate-500 font-mono tabular-nums flex justify-between">
                        <span>{Math.floor(child.usedSecondsToday / 60)}m watched today</span>
                        <span>Limit {child.dailyLimitMinutes}m</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateState((prev) => ({
                            ...prev,
                            profiles: prev.profiles.map((p) =>
                              p.id === child.id
                                ? { ...p, dailyLimitMinutes: p.dailyLimitMinutes + 15 }
                                : p
                            ),
                          }))
                        }
                        className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        +15 min
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateState((prev) => ({
                            ...prev,
                            profiles: prev.profiles.map((p) =>
                              p.id === child.id ? { ...p, usedSecondsToday: 0 } : p
                            ),
                          }))
                        }
                        className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        Reset Today
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateState((prev) => ({
                            ...prev,
                            activeChildId: child.id,
                            profiles: prev.profiles.map((p) =>
                              p.id === child.id
                                ? { ...p, usedSecondsToday: p.dailyLimitMinutes * 60 }
                                : p
                            ),
                          }));
                          onExitParentMode();
                        }}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-700 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        Test Lock
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Watch History Table with Pagination */}
            <section className="bg-white rounded-3xl border border-slate-200 overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Watch History Log</h2>
                  <p className="text-xs text-slate-500">
                    Stored encrypted on this device only ({filteredHistory.length}{' '}
                    {filteredHistory.length === 1 ? 'entry' : 'entries'})
                  </p>
                </div>
                <div className="flex items-center flex-wrap gap-2">
                  {state.profiles.length > 1 && (
                    <select
                      aria-label="Filter history by child"
                      value={historyChildFilter}
                      onChange={(e) => {
                        setHistoryChildFilter(e.target.value);
                        setHistoryPage(1);
                      }}
                      className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
                    >
                      <option value="all">All Children</option>
                      {state.profiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {state.history.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateState((prev) => ({ ...prev, history: [] }));
                        setHistoryPage(1);
                      }}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold text-orange-700 hover:bg-orange-50 transition-colors whitespace-nowrap"
                    >
                      Clear History
                    </button>
                  )}
                </div>
              </div>

              {filteredHistory.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No watch activity recorded yet. History updates automatically as kids watch reels.
                </div>
              ) : (
                <>
                  <div className="divide-y divide-slate-100">
                    {paginatedHistory.map((entry) => (
                      <div
                        key={entry.id}
                        className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {entry.videoTitle}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {entry.childName} · {entry.channelName} · {SOURCE_LABELS[entry.source]}
                          </p>
                        </div>
                        <div className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                          {formatDuration(entry.durationSeconds)} ·{' '}
                          {new Date(entry.watchedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Clean Pagination Bar */}
                  {totalHistoryPages > 1 && (
                    <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-xs font-mono tabular-nums text-slate-600">
                        Showing {(safeHistoryPage - 1) * HISTORY_PAGE_SIZE + 1}–
                        {Math.min(safeHistoryPage * HISTORY_PAGE_SIZE, filteredHistory.length)} of{' '}
                        {filteredHistory.length}
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={safeHistoryPage <= 1}
                          onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-40 text-slate-700 text-xs font-bold flex items-center gap-1 transition-colors whitespace-nowrap"
                        >
                          <ChevronLeft className="w-4 h-4" />
                          <span>Previous</span>
                        </button>
                        <span className="text-xs font-mono tabular-nums font-bold text-slate-700 px-2">
                          Page {safeHistoryPage} / {totalHistoryPages}
                        </span>
                        <button
                          type="button"
                          disabled={safeHistoryPage >= totalHistoryPages}
                          onClick={() =>
                            setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))
                          }
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-40 text-slate-700 text-xs font-bold flex items-center gap-1 transition-colors whitespace-nowrap"
                        >
                          <span>Next</span>
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>
        )}

        {/* SECTION 2: CHANNELS, YOUTUBE/FACEBOOK LINK IMPORTER & LOCAL SAFETY RULES */}
        {section === 'channels' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Add YouTube or Facebook Link Form */}
            <section className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-6 space-y-5">
              <div className="space-y-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Import Whole Channel or Single Video
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    {importMode === 'single_video'
                      ? 'Pick just 1 specific YouTube video, YouTube Short, or Facebook clip without importing the rest of the creator’s channel.'
                      : 'Paste any YouTube channel link (like youtube.com/@SuperSimpleSongs) to automatically import its videos and Shorts through your local safety rules.'}
                  </p>
                </div>

                {/* Segmented Mode Switcher: Whole Channel vs Single Video / Short */}
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setImportMode('channel');
                      setLinkFeedback(null);
                    }}
                    className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                      importMode === 'channel'
                        ? 'bg-white text-sky-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Tv className="w-4 h-4 shrink-0" />
                    <span>Whole Channel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImportMode('single_video');
                      setLinkFeedback(null);
                    }}
                    className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                      importMode === 'single_video'
                        ? 'bg-white text-sky-700 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Film className="w-4 h-4 shrink-0" />
                    <span>Single Video / Short</span>
                  </button>
                </div>
              </div>

              {importMode === 'channel' && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-slate-500">Quick fill:</span>
                  {[
                    { label: '@SuperSimpleSongs', url: 'https://www.youtube.com/@SuperSimpleSongs' },
                    { label: '@CoComelon', url: 'https://www.youtube.com/@CoComelon' },
                    { label: '@Pinkfong', url: 'https://www.youtube.com/@Pinkfong' },
                  ].map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      onClick={() => {
                        setLinkUrl(sample.url);
                        setLinkTitle('');
                        setLinkChannelName('');
                      }}
                      className="min-h-[36px] px-3 py-1 rounded-xl bg-slate-100 hover:bg-sky-50 hover:text-sky-700 text-slate-700 text-xs font-semibold transition-colors"
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={handleAddExternalLink} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {importMode === 'single_video'
                      ? 'Specific Video or Shorts Link (YouTube or Facebook)'
                      : 'YouTube Channel Link or Facebook Link'}
                  </label>
                  <input
                    type="text"
                    value={linkUrl}
                    onChange={(e) => setLinkUrl(e.target.value)}
                    placeholder={
                      importMode === 'single_video'
                        ? 'https://www.youtube.com/shorts/... or https://www.youtube.com/watch?v=...'
                        : 'https://www.youtube.com/@ChannelName or facebook.com/reel/...'
                    }
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Custom Title (auto-fetched for YouTube)
                    </label>
                    <input
                      type="text"
                      value={linkTitle}
                      onChange={(e) => setLinkTitle(e.target.value)}
                      placeholder={
                        importMode === 'single_video'
                          ? 'Optional override for this video'
                          : 'Optional for YouTube channels'
                      }
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {importMode === 'single_video'
                        ? 'Collection / Creator Label (optional)'
                        : 'Channel Name (optional)'}
                    </label>
                    <input
                      type="text"
                      value={linkChannelName}
                      onChange={(e) => setLinkChannelName(e.target.value)}
                      placeholder={
                        importMode === 'single_video'
                          ? 'Defaults to Handpicked YouTube Videos'
                          : 'Auto-detected from channel'
                      }
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Age Rating
                    </label>
                    <select
                      value={linkAgeGroup}
                      onChange={(e) => setLinkAgeGroup(e.target.value as AgeGroup)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                    >
                      <option value="toddler">Toddlers (Ages 2–4 — visible to all kids)</option>
                      <option value="preschool">Preschool (Ages 4–6)</option>
                      <option value="early">Early Readers (Ages 6–8)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Category
                    </label>
                    <select
                      value={linkCategory}
                      onChange={(e) => setLinkCategory(e.target.value as VideoCategory)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                    >
                      {(Object.keys(CATEGORY_META) as VideoCategory[]).map((cat) => (
                        <option key={cat} value={cat}>
                          {CATEGORY_META[cat].label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Live Local Content Filter Verdict */}
                {liveInspection && (
                  <div
                    className={`rounded-2xl p-3.5 text-xs space-y-1 border ${
                      liveInspection.allowed
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-orange-50 border-orange-200 text-orange-900'
                    }`}
                  >
                    <p className="font-bold">
                      {liveInspection.allowed
                        ? `Local Rule Filter: Approved (${liveInspection.detectedSource ? SOURCE_LABELS[liveInspection.detectedSource] : ''})`
                        : 'Local Rule Filter: Blocked'}
                    </p>
                    {liveInspection.reasons.map((r, i) => (
                      <p key={i}>{r}</p>
                    ))}
                  </div>
                )}

                {linkFeedback && (
                  <div
                    className={`text-xs font-semibold rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      linkFeedback.type === 'success'
                        ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                        : 'bg-orange-50 text-orange-900 border border-orange-200'
                    }`}
                  >
                    <span>{linkFeedback.message}</span>
                    {linkFeedback.type === 'success' && linkFeedback.firstVideoId && (
                      <button
                        type="button"
                        onClick={() => onWatchVideoNow(linkFeedback.firstVideoId!)}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Watch Now</span>
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isFetchingYouTube}
                  className="min-h-[48px] px-5 py-2.5 rounded-2xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  {isFetchingYouTube ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>
                        {importMode === 'single_video'
                          ? 'Importing Specific Video...'
                          : 'Fetching YouTube Channel Videos...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4" />
                      <span>
                        {importMode === 'single_video'
                          ? 'Import Only This Video'
                          : 'Import & Filter Channel Videos'}
                      </span>
                    </>
                  )}
                </button>
              </form>

              {/* Whitelisted Channels List */}
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Whitelisted Channels ({state.channels.length})
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      New videos from your YouTube channels are auto-imported on app launch and every 15 minutes.
                    </p>
                  </div>
                  <div className="flex items-center flex-wrap gap-3">
                    <button
                      type="button"
                      disabled={isCheckingNewVideos || Boolean(loadingMoreChannelId) || state.offlineOnlyMode}
                      onClick={onCheckNewVideos}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 disabled:opacity-50 text-sky-700 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isCheckingNewVideos ? 'animate-spin' : ''}`} />
                      <span>{isCheckingNewVideos ? 'Checking New...' : 'Check New Videos'}</span>
                    </button>
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={state.safetyRules.whitelistOnly}
                        onChange={(e) =>
                          onUpdateState((prev) => ({
                            ...prev,
                            safetyRules: {
                              ...prev.safetyRules,
                              whitelistOnly: e.target.checked,
                            },
                          }))
                        }
                        className="w-4 h-4 accent-sky-600 rounded"
                      />
                      <span>Strict Whitelist-Only</span>
                    </label>
                  </div>
                </div>

                {autoImportNotice && (
                  <div className="text-xs font-semibold rounded-2xl px-4 py-2.5 bg-sky-50 text-sky-900 border border-sky-200">
                    {autoImportNotice}
                  </div>
                )}

                {state.channels.length === 0 ? (
                  <div className="p-6 text-center text-sm text-slate-500 border border-slate-200 rounded-2xl">
                    No channels added yet. Import a YouTube channel or single video above.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                    {state.channels.map((ch) => {
                      const count = state.videos.filter((v) => v.channelId === ch.id).length;
                      const isLoadingThis = loadingMoreChannelId === ch.id;
                      const isDemoChannel =
                        ch.id === 'ch-savanna-yt' || ch.id === 'ch-sunny-blocks-yt';
                      const canSyncYt =
                        ch.source === 'youtube' && !isDemoChannel && !ch.singleVideoOnly;
                      const isConfirmingDelete = confirmDeleteChannelId === ch.id;

                      return (
                        <div
                          key={ch.id}
                          className="p-3.5 flex flex-col gap-3 bg-white"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 truncate">{ch.name}</p>
                              <p className="text-xs text-slate-500 mt-0.5 truncate">
                                {SOURCE_LABELS[ch.source]}
                                {ch.singleVideoOnly ? ' · Single Picks' : ''} ·{' '}
                                {AGE_GROUP_LABELS[ch.ageGroup]} ·{' '}
                                <span className="font-mono tabular-nums font-semibold text-slate-700">
                                  {count.toLocaleString()} {count === 1 ? 'video' : 'videos'}
                                </span>
                              </p>
                            </div>

                            <div className="flex items-center flex-wrap gap-2 shrink-0">
                              {count > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedManageChannelId(ch.id);
                                    setVideoSearchQuery('');
                                    setVideoManagerLimit(40);
                                    videoManagerRef.current?.scrollIntoView({
                                      behavior: 'smooth',
                                      block: 'start',
                                    });
                                  }}
                                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors whitespace-nowrap"
                                >
                                  Manage Videos
                                </button>
                              )}

                              {canSyncYt && (
                                <button
                                  type="button"
                                  disabled={Boolean(loadingMoreChannelId)}
                                  onClick={() => onSyncAllChannel(ch.id)}
                                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 disabled:opacity-50 text-sky-700 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                                >
                                  {isLoadingThis ? (
                                    <>
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      <span>Syncing ({count.toLocaleString()})...</span>
                                    </>
                                  ) : (
                                    <span>
                                      {ch.hasMore === false ? 'Re-Sync' : 'Sync All'}
                                    </span>
                                  )}
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateState((prev) => ({
                                    ...prev,
                                    channels: prev.channels.map((c) =>
                                      c.id === ch.id ? { ...c, approved: !c.approved } : c
                                    ),
                                  }))
                                }
                                className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                                  ch.approved
                                    ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                              >
                                {ch.approved ? 'Approved' : 'Paused'}
                              </button>

                              {!isConfirmingDelete && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteChannelId(ch.id)}
                                  aria-label={`Delete channel ${ch.name}`}
                                  title="Delete entire channel"
                                  className="min-h-[40px] min-w-[40px] px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Inline 2-step delete confirmation for whole channel (no window.confirm) */}
                          {isConfirmingDelete && (
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200">
                              <p className="text-xs font-semibold text-rose-900">
                                Delete &ldquo;{ch.name}&rdquo; and all {count.toLocaleString()}{' '}
                                {count === 1 ? 'video' : 'videos'}?
                              </p>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteChannelId(null)}
                                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold whitespace-nowrap"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteChannel(ch.id);
                                    setConfirmDeleteChannelId(null);
                                    if (selectedManageChannelId === ch.id) {
                                      setSelectedManageChannelId('all');
                                    }
                                  }}
                                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete Channel</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            {/* Local Rule-Based Blocked Keywords Panel */}
            <section className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-6 space-y-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">On-Device Content Rules</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Videos or pasted links matching any blocked word below are automatically hidden on-device.
                </p>
              </div>

              <form onSubmit={handleAddKeyword} className="flex gap-2">
                <input
                  type="text"
                  value={newKeyword}
                  onChange={(e) => setNewKeyword(e.target.value)}
                  placeholder="Add blocked word (e.g. scary)"
                  className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <button
                  type="submit"
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap"
                >
                  Block Word
                </button>
              </form>

              <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl max-h-96 overflow-y-auto">
                {state.safetyRules.blockedKeywords.map((kw) => (
                  <div
                    key={kw}
                    className="px-4 py-2.5 flex items-center justify-between text-sm text-slate-800"
                  >
                    <span className="font-medium">{kw}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateState((prev) => ({
                          ...prev,
                          safetyRules: {
                            ...prev.safetyRules,
                            blockedKeywords: prev.safetyRules.blockedKeywords.filter(
                              (w) => w !== kw
                            ),
                          },
                        }))
                      }
                      aria-label={`Remove blocked keyword ${kw}`}
                      className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-orange-700 hover:bg-orange-50 flex items-center justify-center transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </section>

            {/* Manage Individual Videos from Any Channel (Delete unwanted videos) */}
            <section
              ref={videoManagerRef}
              className="lg:col-span-12 bg-white rounded-3xl border border-slate-200 p-6 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    Manage Channel Videos ({managedVideos.length.toLocaleString()})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Delete any individual video you do not want your child to watch — deleted YouTube videos stay hidden even if you re-sync the channel.
                  </p>
                </div>

                {(state.blockedYouTubeIds?.length ?? 0) > 0 && (
                  <div className="flex items-center gap-3 text-xs text-slate-600 shrink-0">
                    <span className="font-mono tabular-nums">
                      {state.blockedYouTubeIds!.length} hidden on re-sync
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateState((prev) => ({ ...prev, blockedYouTubeIds: [] }))
                      }
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold whitespace-nowrap"
                    >
                      Reset Hidden
                    </button>
                  </div>
                )}
              </div>

              {/* Filter by Channel & Search by Title */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-5">
                  <select
                    value={selectedManageChannelId}
                    onChange={(e) => {
                      setSelectedManageChannelId(e.target.value);
                      setVideoManagerLimit(40);
                    }}
                    aria-label="Filter videos by channel"
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="all">
                      All Channels ({state.videos.length.toLocaleString()} videos)
                    </option>
                    {state.channels.map((ch) => {
                      const cnt = state.videos.filter((v) => v.channelId === ch.id).length;
                      return (
                        <option key={ch.id} value={ch.id}>
                          {ch.name} ({cnt.toLocaleString()})
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div className="sm:col-span-7 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={videoSearchQuery}
                    onChange={(e) => {
                      setVideoSearchQuery(e.target.value);
                      setVideoManagerLimit(40);
                    }}
                    placeholder="Search videos by title or channel name..."
                    className="w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  {videoSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setVideoSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[32px] min-w-[32px] rounded-lg text-slate-400 hover:text-slate-700 flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {managedVideos.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500 border border-slate-200 rounded-2xl">
                  No videos match this filter.
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                    {managedVideos.slice(0, videoManagerLimit).map((video) => {
                      const fallbackImg =
                        CATEGORY_META[video.category]?.artwork ?? ARTWORK.garden;
                      return (
                        <div
                          key={video.id}
                          className="p-3 sm:px-4 flex items-center justify-between gap-3 bg-white hover:bg-slate-50/70 transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <img
                              src={video.artworkUrl}
                              alt=""
                              loading="lazy"
                              onError={(e) => {
                                const img = e.currentTarget;
                                if (img.src !== fallbackImg) {
                                  img.src = fallbackImg;
                                }
                              }}
                              className="w-16 h-12 rounded-xl object-cover bg-slate-100 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold text-slate-900 truncate">
                                {video.title}
                              </p>
                              <p className="text-xs text-slate-500 mt-0.5 truncate">
                                {video.channelName} · {SOURCE_LABELS[video.source]} ·{' '}
                                {AGE_GROUP_LABELS[video.ageGroup]}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => onWatchVideoNow(video.id)}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              <span className="hidden sm:inline">Watch</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteVideo(video.id)}
                              aria-label={`Delete video ${video.title}`}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {managedVideos.length > videoManagerLimit && (
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        onClick={() => setVideoManagerLimit((prev) => prev + 40)}
                        className="min-h-[44px] px-5 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors whitespace-nowrap"
                      >
                        Show More Videos ({(managedVideos.length - videoManagerLimit).toLocaleString()} remaining)
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {/* SECTION 3: SCREEN TIME, PROFILE SWITCH LOCK & OFFLINE TRAVEL CONTROLS */}
        {section === 'timer' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white rounded-3xl border border-slate-200 p-6 space-y-5">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Daily Screen Time Limits</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Set any exact time (e.g. 5 min, 30 min, or 1 hr). When time finishes, SproutReel automatically locks the screen until a parent unlocks it.
                </p>
              </div>

              <div className="space-y-4">
                {state.profiles.map((child) => {
                  const limitSec = child.dailyLimitMinutes * 60;
                  const remSec = Math.max(0, limitSec - child.usedSecondsToday);
                  const remMins = Math.floor(remSec / 60);
                  const remOnlySecs = remSec % 60;
                  const customDraft = customMinutesMap[child.id] ?? '';

                  return (
                    <div
                      key={child.id}
                      className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ChildAvatar avatarId={child.avatarId} size="sm" />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 truncate">{child.name}</p>
                            <p className="text-xs font-mono tabular-nums text-slate-500">
                              {remMins}m {remOnlySecs.toString().padStart(2, '0')}s left today
                            </p>
                          </div>
                        </div>
                        <span className="font-mono tabular-nums text-sm font-bold text-sky-700 shrink-0">
                          {child.dailyLimitMinutes >= 60 && child.dailyLimitMinutes % 60 === 0
                            ? `${child.dailyLimitMinutes / 60} hr`
                            : `${child.dailyLimitMinutes} min`}
                        </span>
                      </div>

                      {/* Quick Presets (5m up to 2h) */}
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: '5m', mins: 5 },
                          { label: '10m', mins: 10 },
                          { label: '15m', mins: 15 },
                          { label: '30m', mins: 30 },
                          { label: '45m', mins: 45 },
                          { label: '1 hr', mins: 60 },
                          { label: '90m', mins: 90 },
                          { label: '2 hr', mins: 120 },
                        ].map((preset) => (
                          <button
                            key={preset.mins}
                            type="button"
                            onClick={() => handleSetChildLimitMinutes(child.id, preset.mins)}
                            className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-mono font-semibold transition-colors whitespace-nowrap ${
                              child.dailyLimitMinutes === preset.mins
                                ? 'bg-sky-600 text-white'
                                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      {/* Custom Minutes Input & Timer Reset */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            handleSetChildLimitMinutes(
                              child.id,
                              Math.max(1, child.dailyLimitMinutes - 5)
                            )
                          }
                          className="min-h-[40px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-mono font-bold text-slate-700"
                        >
                          -5m
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleSetChildLimitMinutes(child.id, child.dailyLimitMinutes + 5)
                          }
                          className="min-h-[40px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-mono font-bold text-slate-700"
                        >
                          +5m
                        </button>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const parsed = Number(customDraft);
                            if (Number.isFinite(parsed) && parsed >= 1) {
                              handleSetChildLimitMinutes(child.id, parsed);
                              setCustomMinutesMap((prev) => ({ ...prev, [child.id]: '' }));
                            }
                          }}
                          className="flex items-center gap-1.5 flex-1 min-w-[150px]"
                        >
                          <input
                            type="number"
                            min={1}
                            max={360}
                            value={customDraft}
                            onChange={(e) =>
                              setCustomMinutesMap((prev) => ({
                                ...prev,
                                [child.id]: e.target.value,
                              }))
                            }
                            placeholder="Custom min (1-360)"
                            className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                          />
                          <button
                            type="submit"
                            className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap"
                          >
                            Set
                          </button>
                        </form>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateState((prev) => ({
                              ...prev,
                              profiles: prev.profiles.map((p) =>
                                p.id === child.id ? { ...p, usedSecondsToday: 0 } : p
                              ),
                            }))
                          }
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold whitespace-nowrap"
                        >
                          Reset Timer
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Lock Child Profile Switching (prevents kids switching profiles to bypass screen time) */}
              <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Lock Kid Profile Switching</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Require your 4-digit parent passcode to switch between child profiles so kids cannot bypass their timer.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateState((prev) => ({
                      ...prev,
                      safetyRules: {
                        ...prev.safetyRules,
                        lockProfileSwitching:
                          prev.safetyRules.lockProfileSwitching === false ? true : false,
                      },
                    }))
                  }
                  className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                    state.safetyRules.lockProfileSwitching !== false
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {state.safetyRules.lockProfileSwitching !== false ? 'Locked (Safe)' : 'Unlocked'}
                </button>
              </div>

              {/* Bedtime Quiet Hours */}
              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Bedtime Quiet Hours</h3>
                    <p className="text-xs text-slate-500">Automatically pause playback overnight</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateState((prev) => ({
                        ...prev,
                        safetyRules: {
                          ...prev.safetyRules,
                          bedtimeEnabled: !prev.safetyRules.bedtimeEnabled,
                        },
                      }))
                    }
                    className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                      state.safetyRules.bedtimeEnabled
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {state.safetyRules.bedtimeEnabled ? 'Enabled' : 'Off'}
                  </button>
                </div>

                {state.safetyRules.bedtimeEnabled && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Bedtime Starts
                      </label>
                      <input
                        type="time"
                        value={state.safetyRules.bedtimeStart}
                        onChange={(e) =>
                          onUpdateState((prev) => ({
                            ...prev,
                            safetyRules: { ...prev.safetyRules, bedtimeStart: e.target.value },
                          }))
                        }
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Morning Wake-up
                      </label>
                      <input
                        type="time"
                        value={state.safetyRules.bedtimeEnd}
                        onChange={(e) =>
                          onUpdateState((prev) => ({
                            ...prev,
                            safetyRules: { ...prev.safetyRules, bedtimeEnd: e.target.value },
                          }))
                        }
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Offline-Only Mode & Storage Controls */}
            <section className="bg-white rounded-3xl border border-slate-200 p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <WifiOff className="w-5 h-5 text-emerald-700" />
                    <span>Offline-Only Travel Mode</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    Disables all online YouTube/Facebook stream loads and limits playback strictly to downloaded stories stored on this device. Ideal for airplanes, cars, and zero-network peace of mind.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateState((prev) => ({
                      ...prev,
                      offlineOnlyMode: !prev.offlineOnlyMode,
                    }))
                  }
                  className={`min-h-[44px] px-5 py-2 rounded-2xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                    state.offlineOnlyMode
                      ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                      : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                  }`}
                >
                  {state.offlineOnlyMode ? 'Offline-Only Active' : 'Switch On'}
                </button>
              </div>

              <div className="pt-4 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span className="font-semibold text-slate-900">Downloaded Offline Library</span>
                  <span className="font-mono tabular-nums">
                    {state.videos.filter((v) => v.downloaded).length} / {state.videos.length} saved
                  </span>
                </div>

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateState((prev) => ({
                        ...prev,
                        videos: prev.videos.map((v) => ({ ...v, downloaded: true })),
                      }))
                    }
                    className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-bold transition-colors"
                  >
                    Download All Approved Videos
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateState((prev) => ({
                        ...prev,
                        videos: prev.videos.map((v) => ({ ...v, downloaded: false })),
                      }))
                    }
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors"
                  >
                    Clear Downloads
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* SECTION 4: CHILD PROFILES & FAMILY PLUS SUBSCRIPTION */}
        {section === 'profiles' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Existing Profiles + Create New */}
            <section className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-6 space-y-6">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Child Profiles & Custom Icons</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Each child gets their own age-appropriate feed, daily timer, and favorite stories.
                </p>
              </div>

              <div className="space-y-3">
                {state.profiles.map((child) => {
                  const isEditing = editingChildId === child.id;
                  const isConfirmingDelete = confirmDeleteProfileId === child.id;
                  const isActiveChild = child.id === state.activeChildId;

                  return (
                    <div
                      key={child.id}
                      className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3"
                    >
                      {isEditing ? (
                        <form
                          onSubmit={(e) => handleSaveEditChild(e, child.id)}
                          className="space-y-3"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Child Name
                              </label>
                              <input
                                type="text"
                                value={editChildName}
                                onChange={(e) => setEditChildName(e.target.value)}
                                autoFocus
                                className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Age
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={14}
                                value={editChildAge}
                                onChange={(e) => setEditChildAge(Number(e.target.value))}
                                className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-sm font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                Age Filter
                              </label>
                              <select
                                value={editChildAgeGroup}
                                onChange={(e) =>
                                  setEditChildAgeGroup(e.target.value as AgeGroup)
                                }
                                className="w-full min-h-[42px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                              >
                                <option value="toddler">Ages 2–4</option>
                                <option value="preschool">Ages 4–6</option>
                                <option value="early">Ages 6–8</option>
                              </select>
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingChildId(null)}
                              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Save Changes</span>
                            </button>
                          </div>
                        </form>
                      ) : (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <ChildAvatar avatarId={child.avatarId} size="md" />
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 truncate">
                                {child.name}
                              </p>
                              <p className="text-xs text-slate-500">
                                Age {child.age} · {AGE_GROUP_LABELS[child.ageGroup]} ·{' '}
                                {child.dailyLimitMinutes}m/day
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center flex-wrap gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateState((prev) => ({
                                  ...prev,
                                  activeChildId: child.id,
                                }))
                              }
                              className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
                                isActiveChild
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-sky-50 hover:text-sky-700'
                              }`}
                            >
                              {isActiveChild ? 'Active Now' : 'Set Active'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartEditChild(child)}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                            {state.profiles.length > 1 && !isConfirmingDelete && (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteProfileId(child.id)}
                                aria-label={`Delete ${child.name} profile`}
                                className="min-h-[38px] min-w-[38px] px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 flex items-center justify-center"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {isConfirmingDelete && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200">
                          <p className="text-xs font-semibold text-rose-900">
                            Delete &ldquo;{child.name}&rdquo; profile permanently from this device?
                          </p>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteProfileId(null)}
                              className="min-h-[36px] px-3 py-1 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onUpdateState((prev) => {
                                  const remaining = prev.profiles.filter(
                                    (p) => p.id !== child.id
                                  );
                                  if (remaining.length === 0) return prev;
                                  return {
                                    ...prev,
                                    profiles: remaining,
                                    activeChildId:
                                      prev.activeChildId === child.id
                                        ? remaining[0].id
                                        : prev.activeChildId,
                                  };
                                });
                                setConfirmDeleteProfileId(null);
                              }}
                              className="min-h-[36px] px-3 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                            >
                              Delete Profile
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Icon Picker */}
                      <div className="flex items-center gap-2 flex-wrap">
                        {AVATAR_CATALOG.map((av) => {
                          const locked = av.premium && !isPlus;
                          const selected = child.avatarId === av.id;
                          return (
                            <button
                              key={av.id}
                              type="button"
                              disabled={locked}
                              onClick={() =>
                                onUpdateState((prev) => ({
                                  ...prev,
                                  profiles: prev.profiles.map((p) =>
                                    p.id === child.id ? { ...p, avatarId: av.id } : p
                                  ),
                                }))
                              }
                              title={
                                locked
                                  ? `${av.label} icon unlocks with Family Plus`
                                  : `Choose ${av.label} icon`
                              }
                              className={`relative p-1 rounded-full transition-all ${
                                selected
                                  ? 'ring-2 ring-sky-600 ring-offset-2'
                                  : 'opacity-85 hover:opacity-100'
                              } ${locked ? 'opacity-40 cursor-not-allowed' : ''}`}
                            >
                              <ChildAvatar avatarId={av.id} size="sm" />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Add Child Form */}
              <form onSubmit={handleAddChild} className="pt-4 border-t border-slate-100 space-y-3.5">
                <h3 className="text-sm font-bold text-slate-900">Add Another Child</h3>
                {!isPlus && state.profiles.length >= 2 ? (
                  <p className="text-xs text-amber-800 bg-amber-50 rounded-xl p-3">
                    Free plan includes up to 2 child profiles. Activate Family Plus on the right for unlimited children and custom animal icons.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <input
                        type="text"
                        value={newChildName}
                        onChange={(e) => setNewChildName(e.target.value)}
                        placeholder="Child name"
                        className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
                      />
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={newChildAge}
                        onChange={(e) => setNewChildAge(Number(e.target.value))}
                        aria-label="Child age"
                        className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                      />
                      <select
                        value={newChildAgeGroup}
                        onChange={(e) => setNewChildAgeGroup(e.target.value as AgeGroup)}
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                      >
                        <option value="toddler">Ages 2–4</option>
                        <option value="preschool">Ages 4–6</option>
                        <option value="early">Ages 6–8</option>
                      </select>
                    </div>
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-2">
                        {AVATAR_CATALOG.filter((a) => !a.premium || isPlus).map((av) => (
                          <button
                            key={av.id}
                            type="button"
                            onClick={() => setNewChildAvatar(av.id)}
                            className={`p-0.5 rounded-full ${
                              newChildAvatar === av.id ? 'ring-2 ring-sky-600' : 'opacity-75'
                            }`}
                          >
                            <ChildAvatar avatarId={av.id} size="sm" />
                          </button>
                        ))}
                      </div>
                      <button
                        type="submit"
                        className="min-h-[44px] px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold whitespace-nowrap"
                      >
                        Create Profile
                      </button>
                    </div>
                  </>
                )}
              </form>
            </section>

            {/* Family Plus Subscription Model Panel */}
            <section className="lg:col-span-5 bg-white rounded-3xl border border-slate-200 p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-amber-700 font-bold text-sm">
                  <Crown className="w-5 h-5" />
                  <span>SproutReel Family Plus</span>
                </div>
                <span className="text-xs font-semibold text-slate-600">
                  {isPlus ? 'Active Plan' : 'Free Plan'}
                </span>
              </div>

              <div>
                <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  $3.99 <span className="text-sm font-sans font-normal text-slate-500">/ month via Google Play</span>
                </p>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                  Supports independent, 100% ad-free local software with zero tracking or data brokers.
                </p>
              </div>

              <ul className="space-y-2.5 text-sm text-slate-700">
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>100% ad-free viewing across all whitelisted videos</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Custom animal & astronaut profile icons (Dino, Owl, Whale, Astro)</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Unlimited child profiles with separate daily limits</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Unlimited offline travel suitcase downloads</span>
                </li>
              </ul>

              <button
                type="button"
                onClick={() =>
                  onUpdateState((prev) => ({
                    ...prev,
                    subscription:
                      prev.subscription.tier === 'family_plus'
                        ? { tier: 'free' }
                        : { tier: 'family_plus', activatedAt: new Date().toISOString() },
                  }))
                }
                className={`w-full min-h-[48px] px-5 py-3 rounded-2xl text-sm font-bold transition-colors ${
                  isPlus
                    ? 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                    : 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                }`}
              >
                {isPlus ? 'Switch Back to Free Tier' : 'Activate Family Plus (Unlock Custom Icons)'}
              </button>
            </section>
          </div>
        )}

        {/* SECTION 5: PARENT PASSCODE, 100% LOCAL RECOVERY & ENCRYPTED VAULT */}
        {section === 'vault' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Parent Passcode Change & Local Forgot-Passcode Recovery */}
            <section className="bg-white rounded-3xl border border-slate-200 p-6 space-y-6">
              <div>
                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <KeyRound className="w-5 h-5 text-sky-700" />
                  <span>Parent Passcode &amp; Local Recovery</span>
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Everything is hashed and encrypted locally on this device using SHA-256 and AES-256-GCM. No server, email, cloud, or third-party account is ever used.
                </p>
              </div>

              {/* Change Parent 4-Digit Passcode */}
              <form onSubmit={handleChangePin} className="space-y-3 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">Change 4-Digit Parent Passcode</h3>
                  <span className="text-xs font-semibold text-slate-500">
                    {state.isDefaultPin ? 'Default (1234)' : 'Custom PIN Set'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Current PIN
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={currentPin}
                      onChange={(e) =>
                        setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                      }
                      placeholder={state.isDefaultPin ? '1234' : '••••'}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-mono tracking-widest"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      New 4-Digit PIN
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={newPin}
                      onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-mono tracking-widest"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Confirm New PIN
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={confirmNewPin}
                      onChange={(e) =>
                        setConfirmNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                      }
                      placeholder="••••"
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-mono tracking-widest"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold whitespace-nowrap"
                >
                  Update Parent Passcode
                </button>

                {pinFeedback && (
                  <p
                    className={`text-xs font-medium rounded-xl px-3 py-2 ${
                      pinFeedback.type === 'success'
                        ? 'text-emerald-800 bg-emerald-50 border border-emerald-200'
                        : 'text-orange-800 bg-orange-50 border border-orange-200'
                    }`}
                  >
                    {pinFeedback.text}
                  </p>
                )}
              </form>

              {/* 100% Local Forgot-Passcode Security Question */}
              <form
                onSubmit={handleSaveRecoveryQuestion}
                className="space-y-3 p-4 rounded-2xl bg-slate-50 border border-slate-200"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">
                    Local Forgot-Passcode Recovery Question
                  </h3>
                  <span className="text-xs font-semibold text-emerald-700">
                    {state.recoveryAnswerHash ? 'Configured' : 'Not Set Yet'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  If you ever forget your 4-digit passcode, tap &ldquo;Forgot Passcode?&rdquo; on the PIN lock screen to reset it locally using this secret question — keeping all your channels and profiles safe.
                </p>

                <div className="space-y-2.5">
                  <select
                    aria-label="Choose preset security question"
                    value={
                      [
                        'What city were you born in?',
                        "What is your mother's maiden name?",
                        'What was the name of your first school?',
                        'What is your favorite childhood book?',
                      ].includes(recoveryQuestionInput)
                        ? recoveryQuestionInput
                        : '__custom__'
                    }
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        setRecoveryQuestionInput(e.target.value);
                      }
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                  >
                    <option value="What city were you born in?">What city were you born in?</option>
                    <option value="What is your mother's maiden name?">
                      What is your mother&apos;s maiden name?
                    </option>
                    <option value="What was the name of your first school?">
                      What was the name of your first school?
                    </option>
                    <option value="What is your favorite childhood book?">
                      What is your favorite childhood book?
                    </option>
                    <option value="__custom__">Custom question (edit below)</option>
                  </select>

                  <input
                    type="text"
                    value={recoveryQuestionInput}
                    onChange={(e) => setRecoveryQuestionInput(e.target.value)}
                    placeholder="Your custom security question"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
                  />

                  <input
                    type="password"
                    value={recoveryAnswerInput}
                    onChange={(e) => setRecoveryAnswerInput(e.target.value)}
                    placeholder={
                      state.recoveryAnswerHash
                        ? 'Enter new secret answer to update'
                        : 'Enter secret answer (stored hashed locally)'
                    }
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold whitespace-nowrap"
                >
                  {state.recoveryAnswerHash
                    ? 'Update Local Recovery Question'
                    : 'Save Local Recovery Question'}
                </button>

                {recoveryFeedback && (
                  <p
                    className={`text-xs font-medium rounded-xl px-3 py-2 ${
                      recoveryFeedback.type === 'success'
                        ? 'text-emerald-800 bg-emerald-50 border border-emerald-200'
                        : 'text-orange-800 bg-orange-50 border border-orange-200'
                    }`}
                  >
                    {recoveryFeedback.text}
                  </p>
                )}
              </form>

              {/* On-Device Encryption Summary */}
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-bold text-slate-900 pb-1">
                  <HardDrive className="w-4 h-4 text-sky-700" />
                  <span>On-Device Encrypted Storage</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Cipher</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {vaultStats?.algorithm ?? 'AES-256-GCM (PBKDF2-SHA256)'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Encrypted Payload Size</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {vaultStats ? `${vaultStats.ciphertextBytes.toLocaleString()} bytes` : 'Syncing...'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">External Server Sync</span>
                  <span className="font-semibold text-emerald-700">Disabled (100% Local)</span>
                </div>
              </div>
            </section>

            {/* Encrypted Personal Drive Backup & Restore */}
            <section className="bg-white rounded-3xl border border-slate-200 p-6 space-y-5">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Encrypted Personal Drive Backup
                </h2>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Export a password-encrypted <code className="font-mono">.sproutvault.json</code> file to store in your own Google Drive or device storage for seamless migration across devices.
                </p>
              </div>

              <div className="space-y-3 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                <h3 className="text-sm font-bold text-slate-900">1. Export Encrypted Vault</h3>
                <input
                  type="password"
                  value={backupPassphrase}
                  onChange={(e) => setBackupPassphrase(e.target.value)}
                  placeholder="Create backup passphrase (min 6 chars)"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                />
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Encrypted Vault for Google Drive</span>
                </button>
              </div>

              <div className="space-y-3 p-4 rounded-2xl bg-slate-50 border border-slate-200">
                <h3 className="text-sm font-bold text-slate-900">2. Restore from Personal Drive</h3>
                <input
                  type="password"
                  value={restorePassphrase}
                  onChange={(e) => setRestorePassphrase(e.target.value)}
                  placeholder="Enter backup passphrase to decrypt"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.sproutvault.json"
                  onChange={handleRestoreBackupFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <Upload className="w-4 h-4" />
                  <span>Choose .sproutvault.json File & Restore</span>
                </button>
              </div>

              {backupStatus && (
                <p
                  className={`text-xs font-semibold rounded-xl px-3.5 py-2.5 ${
                    backupStatus.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'bg-orange-50 text-orange-800'
                  }`}
                >
                  {backupStatus.text}
                </p>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
