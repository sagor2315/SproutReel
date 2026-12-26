import React from 'react';
import { CheckCircle2, Download, Plane, Play, Trash2, WifiOff } from 'lucide-react';
import { ChildProfile, VideoItem } from '../types';
import { SOURCE_LABELS, formatDuration } from '../utils/contentFilter';

interface OfflineTravelViewProps {
  allChildVideos: VideoItem[];
  downloadedVideos: VideoItem[];
  activeChild: ChildProfile;
  offlineOnlyMode: boolean;
  onPlayVideo: (videoId: string) => void;
  onToggleDownload: (videoId: string) => void;
  onOpenParentOfflineSettings: () => void;
}

export const OfflineTravelView: React.FC<OfflineTravelViewProps> = ({
  allChildVideos,
  downloadedVideos,
  activeChild,
  offlineOnlyMode,
  onPlayVideo,
  onToggleDownload,
  onOpenParentOfflineSettings,
}) => {
  const totalMb = downloadedVideos.reduce((acc, v) => acc + v.downloadSizeMb, 0);
  const notDownloaded = allChildVideos.filter((v) => !v.downloaded);

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10">
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Travel Mode Hero Banner */}
        <section className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700">
              {offlineOnlyMode ? <WifiOff className="w-4 h-4" /> : <Plane className="w-4 h-4" />}
              <span>
                {offlineOnlyMode
                  ? 'Offline-Only Travel Mode Active'
                  : 'Ready for Flights & Road Trips'}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
              {activeChild.name}’s Travel Suitcase
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Downloaded stories play smoothly with zero internet connection and zero ads. Saved strictly on this device (<span className="font-mono tabular-nums font-semibold text-slate-800">{totalMb.toFixed(1)} MB</span> used across {downloadedVideos.length} videos).
            </p>
          </div>

          <div className="flex flex-col sm:flex-row md:flex-col gap-2.5 shrink-0">
            {downloadedVideos.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayVideo(downloadedVideos[0].id)}
                className="min-h-[52px] px-6 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all whitespace-nowrap"
              >
                <Play className="w-5 h-5 fill-current" />
                <span>Play Offline Reels</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenParentOfflineSettings}
              className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold text-xs transition-colors whitespace-nowrap"
            >
              {offlineOnlyMode ? 'Change Offline Lock (Parent)' : 'Enable Offline-Only Mode'}
            </button>
          </div>
        </section>

        {/* Downloaded Videos Shelf */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">Saved on This Device</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {downloadedVideos.length} videos ready
            </span>
          </div>

          {downloadedVideos.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-2">
              <p className="text-base font-bold text-slate-900">No travel downloads yet</p>
              <p className="text-sm text-slate-600">
                Tap Save Offline on any story below before your next trip.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {downloadedVideos.map((video) => (
                <div
                  key={video.id}
                  className="bg-white rounded-3xl border border-slate-200 overflow-hidden flex flex-col"
                >
                  <button
                    type="button"
                    onClick={() => onPlayVideo(video.id)}
                    className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 text-left group"
                  >
                    <img
                      src={video.artworkUrl}
                      alt={video.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                    <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-white">
                      <span className="w-11 h-11 rounded-full bg-emerald-500 text-white shadow flex items-center justify-center">
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      </span>
                      <span className="font-mono tabular-nums text-xs font-semibold bg-black/55 px-2.5 py-1 rounded-lg">
                        {formatDuration(video.durationSeconds)} · {video.downloadSizeMb.toFixed(1)} MB
                      </span>
                    </div>
                  </button>
                  <div className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 truncate">{video.title}</h3>
                      <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span className="truncate">{video.channelName}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleDownload(video.id)}
                      aria-label={`Remove ${video.title} from offline downloads`}
                      className="min-h-[44px] min-w-[44px] rounded-xl text-slate-500 hover:bg-orange-50 hover:text-orange-700 flex items-center justify-center transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Available to Download for Trip (only shown when online) */}
        {!offlineOnlyMode && notDownloaded.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Available to Save for Travel</h2>
              <span className="text-xs text-slate-500">Whitelisted for {activeChild.name}</span>
            </div>

            <div className="bg-white rounded-3xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              {notDownloaded.map((video) => (
                <div
                  key={video.id}
                  className="p-4 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <img
                      src={video.artworkUrl}
                      alt={video.title}
                      referrerPolicy="no-referrer"
                      className="w-16 h-12 rounded-xl object-cover shrink-0 bg-slate-100"
                    />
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
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-4 h-4" />
                    <span>Save Offline</span>
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
