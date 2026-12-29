import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  HardDrive,
  Loader2,
  Plane,
  Play,
  Plus,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { ChildProfile, VideoItem } from '../types';
import { ARTWORK } from '../data/seedData';
import { SOURCE_LABELS, formatDuration } from '../utils/contentFilter';
import {
  generateVideoPosterBlob,
  getOfflineArtworkBlob,
  saveOfflineArtworkBlob,
  saveOfflineVideoBlob,
} from '../utils/offlineMediaStore';

interface OfflineTravelViewProps {
  allChildVideos: VideoItem[];
  downloadedVideos: VideoItem[];
  activeChild: ChildProfile;
  offlineOnlyMode: boolean;
  onPlayVideo: (videoId: string) => void;
  onToggleDownload: (videoId: string) => void;
  onAddLocalOfflineVideo: (video: VideoItem) => void;
  onOpenParentOfflineSettings: () => void;
}

const OFFLINE_LIST_PAGE = 24;

/** Renders locally cached IndexedDB thumbnail when available so offline cards never break */
const OfflineThumb: React.FC<{ video: VideoItem; className?: string }> = ({
  video,
  className = 'w-full h-full object-cover',
}) => {
  const fallback = video.artworkUrl || ARTWORK.garden;
  const [blobEntry, setBlobEntry] = useState<{ id: string; url: string } | null>(null);

  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    if (!video.downloaded && !video.hasLocalVideoBlob) {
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
  }, [video.id, video.downloaded, video.hasLocalVideoBlob]);

  const src = blobEntry && blobEntry.id === video.id ? blobEntry.url : fallback;

  return (
    <img
      src={src}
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
      className={className}
    />
  );
};

export const OfflineTravelView: React.FC<OfflineTravelViewProps> = ({
  allChildVideos,
  downloadedVideos,
  activeChild,
  offlineOnlyMode,
  onPlayVideo,
  onToggleDownload,
  onAddLocalOfflineVideo,
  onOpenParentOfflineSettings,
}) => {
  const [visibleLimit, setVisibleLimit] = useState(OFFLINE_LIST_PAGE);
  const [isImporting, setIsImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const totalMb = useMemo(
    () => downloadedVideos.reduce((acc, v) => acc + v.downloadSizeMb, 0),
    [downloadedVideos]
  );

  const notDownloaded = useMemo(
    () => allChildVideos.filter((v) => !v.downloaded),
    [allChildVideos]
  );

  const renderedNotDownloaded = useMemo(
    () => notDownloaded.slice(0, visibleLimit),
    [notDownloaded, visibleLimit]
  );

  const handleImportVideoFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setIsImporting(true);
    setImportMessage(null);

    let savedCount = 0;
    try {
      for (const file of files) {
        const isVideoMime = file.type.startsWith('video/');
        const isVideoExt = /\.(mp4|webm|mov|m4v|mkv|3gp)$/i.test(file.name);
        if (!isVideoMime && !isVideoExt) continue;
        const videoId = `vid-local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const sizeMb = await saveOfflineVideoBlob(videoId, file);
        const { posterBlob, durationSeconds } = await generateVideoPosterBlob(file);
        if (posterBlob) {
          await saveOfflineArtworkBlob(videoId, posterBlob);
        }

        const cleanTitle = file.name
          .replace(/\.[^/.]+$/, '')
          .replace(/[_-]+/g, ' ')
          .trim() || 'Saved Video';

        const newVideo: VideoItem = {
          id: videoId,
          title: cleanTitle,
          channelId: 'ch-sprout-originals',
          channelName: 'Saved on Device',
          source: 'original',
          sourceUrl: `local://${videoId}`,
          isShort: true,
          category: 'learning',
          ageGroup: activeChild.ageGroup,
          durationSeconds,
          artworkUrl: ARTWORK.garden,
          learningBeats: [cleanTitle],
          melodyNotes: [],
          downloaded: true,
          downloadSizeMb: sizeMb,
          hasLocalVideoBlob: true,
          isLocalFile: true,
          likedByChildIds: [],
          createdAt: new Date().toISOString(),
        };
        onAddLocalOfflineVideo(newVideo);
        savedCount++;
      }

      if (savedCount > 0) {
        setImportMessage({
          type: 'success',
          text: `${savedCount} ${savedCount === 1 ? 'video' : 'videos'} saved locally! Plays fast with zero internet.`,
        });
      } else {
        setImportMessage({
          type: 'error',
          text: 'Please choose an MP4, WebM, or MOV video file.',
        });
      }
    } catch (err) {
      setImportMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not save video offline.',
      });
    } finally {
      setIsImporting(false);
      e.target.value = '';
    }
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Travel Mode Hero Banner */}
        <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-2 max-w-xl">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700">
              {offlineOnlyMode ? <WifiOff className="w-4 h-4" /> : <Plane className="w-4 h-4" />}
              <span>
                {offlineOnlyMode
                  ? 'Offline-Only Travel Mode Active'
                  : 'Fast Offline Video Player'}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
              {activeChild.name}’s Travel Suitcase
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Save MP4 videos directly from your phone or bookmark approved stories for smooth, zero-internet playback (<span className="font-mono tabular-nums font-semibold text-slate-800">{totalMb.toFixed(1)} MB</span> across {downloadedVideos.length} saved items).
            </p>
          </div>

          <div className="flex flex-col gap-2.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*"
              multiple
              onChange={handleImportVideoFiles}
              className="hidden"
            />
            <button
              type="button"
              disabled={isImporting}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[48px] px-5 py-2.5 rounded-2xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {isImporting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Saving Video...</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  <span>Add Video from Phone</span>
                </>
              )}
            </button>

            {downloadedVideos.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayVideo(downloadedVideos[0].id)}
                className="min-h-[48px] px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Play Offline Reels</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenParentOfflineSettings}
              className="min-h-[42px] px-4 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs transition-colors whitespace-nowrap"
            >
              {offlineOnlyMode ? 'Change Offline Lock (Parent)' : 'Enable Offline-Only Mode'}
            </button>
          </div>
        </section>

        {importMessage && (
          <div
            className={`rounded-2xl px-4 py-3 text-xs font-semibold border flex items-center gap-2 ${
              importMessage.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-orange-50 border-orange-200 text-orange-800'
            }`}
          >
            {importMessage.type === 'success' ? (
              <HardDrive className="w-4 h-4 shrink-0" />
            ) : (
              <Film className="w-4 h-4 shrink-0" />
            )}
            <span>{importMessage.text}</span>
          </div>
        )}

        {/* Downloaded Videos Shelf */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">Saved on This Device</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {downloadedVideos.length} ready
            </span>
          </div>

          {downloadedVideos.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-2">
              <p className="text-base font-bold text-slate-900">No offline videos yet</p>
              <p className="text-sm text-slate-600">
                Tap <strong>Add Video from Phone</strong> to store any MP4/WebM video for fast, zero-internet viewing, or save stories below.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {downloadedVideos.map((video) => (
                <div
                  key={video.id}
                  className="bg-white rounded-3xl border border-slate-200 overflow-hidden flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => onPlayVideo(video.id)}
                    className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 text-left"
                  >
                    <OfflineThumb video={video} />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                    <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-white">
                      <span className="w-10 h-10 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      </span>
                      <span className="font-mono tabular-nums text-xs font-semibold bg-black/65 px-2.5 py-1 rounded-lg">
                        {video.hasLocalVideoBlob ? 'MP4 · ' : ''}
                        {formatDuration(video.durationSeconds)} · {video.downloadSizeMb.toFixed(1)} MB
                      </span>
                    </div>
                  </button>
                  <div className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 truncate">{video.title}</h3>
                      <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span className="truncate">
                          {video.hasLocalVideoBlob
                            ? 'Local video file (100% offline)'
                            : video.source === 'youtube'
                              ? 'Saved link (plays story offline)'
                              : video.channelName}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleDownload(video.id)}
                      aria-label={`Remove ${video.title} from offline downloads`}
                      className="min-h-[42px] min-w-[42px] rounded-xl text-slate-500 hover:bg-orange-50 hover:text-orange-700 flex items-center justify-center transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Available to Download for Trip (paginated for fast scrolling on older phones) */}
        {!offlineOnlyMode && notDownloaded.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Available to Save for Travel</h2>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {notDownloaded.length.toLocaleString()} videos
              </span>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              {renderedNotDownloaded.map((video) => (
                <div
                  key={video.id}
                  className="p-3.5 sm:p-4 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-16 h-12 rounded-xl overflow-hidden shrink-0 bg-slate-100">
                      <OfflineThumb video={video} className="w-full h-full object-cover" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">{video.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {video.channelName} · {SOURCE_LABELS[video.source]} ·{' '}
                        <span className="font-mono tabular-nums">{video.downloadSizeMb.toFixed(1)} MB</span>
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleDownload(video.id)}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-4 h-4" />
                    <span>Save Offline</span>
                  </button>
                </div>
              ))}
            </div>

            {notDownloaded.length > visibleLimit && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + OFFLINE_LIST_PAGE)}
                  className="min-h-[44px] px-6 py-2.5 rounded-2xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-bold transition-colors"
                >
                  Show More ({(notDownloaded.length - visibleLimit).toLocaleString()} remaining)
                </button>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
