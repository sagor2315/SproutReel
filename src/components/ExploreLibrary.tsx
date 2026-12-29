import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Heart, Loader2, Play, Tv } from 'lucide-react';
import { ChildProfile, VideoCategory, VideoItem, WhitelistedChannel } from '../types';
import { ARTWORK, CATEGORY_META } from '../data/seedData';
import { AGE_GROUP_LABELS, SOURCE_LABELS, formatDuration } from '../utils/contentFilter';
import { getOfflineArtworkBlob } from '../utils/offlineMediaStore';

const CardThumb: React.FC<{ video: VideoItem }> = ({ video }) => {
  const fallback = video.artworkUrl || ARTWORK.garden;
  const [blobEntry, setBlobEntry] = useState<{ id: string; url: string } | null>(null);

  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    if (!video.hasLocalVideoBlob && !video.downloaded) return;
    getOfflineArtworkBlob(video.id).then((blob) => {
      if (!active || !blob) return;
      objUrl = URL.createObjectURL(blob);
      setBlobEntry({ id: video.id, url: objUrl });
    });
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [video.id, video.hasLocalVideoBlob, video.downloaded]);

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
      className="w-full h-full object-cover object-center group-hover:scale-[1.03] transition-transform duration-300"
    />
  );
};

interface ExploreLibraryProps {
  videos: VideoItem[];
  channels: WhitelistedChannel[];
  activeChild: ChildProfile;
  offlineOnlyMode: boolean;
  hasMoreVideos: boolean;
  isLoadingMore: boolean;
  onLoadMore: (channelId?: string) => void;
  onPlayVideo: (videoId: string) => void;
  onToggleDownload: (videoId: string) => void;
  onToggleLike: (videoId: string) => void;
}

const CATEGORY_ORDER: Array<'all' | VideoCategory> = [
  'all',
  'animals',
  'learning',
  'music',
  'ocean',
  'space',
  'bedtime',
];

export const ExploreLibrary: React.FC<ExploreLibraryProps> = ({
  videos,
  channels,
  activeChild,
  offlineOnlyMode,
  hasMoreVideos,
  isLoadingMore,
  onLoadMore,
  onPlayVideo,
  onToggleDownload,
  onToggleLike,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<'all' | VideoCategory>('all');
  const [selectedChannelId, setSelectedChannelId] = useState<string>('all');
  const [displayLimit, setDisplayLimit] = useState<number>(36);

  const approvedChannels = useMemo(
    () => channels.filter((c) => c.approved),
    [channels]
  );

  const visibleVideos = useMemo(() => {
    return videos.filter((v) => {
      if (selectedCategory !== 'all' && v.category !== selectedCategory) return false;
      if (selectedChannelId !== 'all' && v.channelId !== selectedChannelId) return false;
      return true;
    });
  }, [videos, selectedCategory, selectedChannelId]);

  const renderedVideos = useMemo(
    () => visibleVideos.slice(0, displayLimit),
    [visibleVideos, displayLimit]
  );

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10">
      <div className="max-w-6xl mx-auto space-y-7">
        {/* Friendly Kid Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
              Hi {activeChild.name}, pick a story!
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              <span className="font-mono tabular-nums font-semibold text-slate-800">
                {visibleVideos.length.toLocaleString()}
              </span>{' '}
              safe videos · {AGE_GROUP_LABELS[activeChild.ageGroup]} · Ad-free viewing
              {isLoadingMore ? ' · Syncing all channel videos...' : ''}
              {offlineOnlyMode ? ' · Offline Travel Mode' : ''}
            </p>
          </div>
          {videos.length > 0 && (
            <button
              type="button"
              onClick={() => onPlayVideo(visibleVideos[0]?.id ?? videos[0].id)}
              className="min-h-[52px] px-6 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 active:scale-[0.98] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition-all whitespace-nowrap shrink-0"
            >
              <Play className="w-5 h-5 fill-current" />
              <span>Watch Shorts Feed</span>
            </button>
          )}
        </div>

        {/* Big Tactile Toddler Category Filter Buttons */}
        <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1" role="tablist" aria-label="Video categories">
          {CATEGORY_ORDER.map((cat) => {
            const active = selectedCategory === cat;
            const label = cat === 'all' ? 'All Fun' : CATEGORY_META[cat].label;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setSelectedCategory(cat);
                  setDisplayLimit(36);
                }}
                className={`min-h-[48px] px-5 py-2.5 rounded-2xl text-sm font-bold transition-all whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'bg-white text-slate-700 border border-slate-200 hover:border-sky-300 hover:text-sky-700'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Whitelisted Channels Filter Row */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Approved Channels</h2>
            <span className="text-xs text-slate-500">
              {approvedChannels.length} whitelisted sources
            </span>
          </div>
          <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => {
                setSelectedChannelId('all');
                setDisplayLimit(36);
              }}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 ${
                selectedChannelId === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Tv className="w-4 h-4" />
              <span>All Channels</span>
            </button>
            {approvedChannels.map((channel) => {
              const active = selectedChannelId === channel.id;
              return (
                <button
                  key={channel.id}
                  type="button"
                  onClick={() => {
                    setSelectedChannelId(channel.id);
                    setDisplayLimit(36);
                  }}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {channel.name} · {SOURCE_LABELS[channel.source]}
                </button>
              );
            })}
          </div>
        </section>

        {/* Video Cards Grid */}
        {visibleVideos.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center space-y-3">
            <p className="text-lg font-bold text-slate-900">No videos in this corner yet</p>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Tap another topic above or switch back to All Fun to watch all approved stories.
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                setSelectedChannelId('all');
              }}
              className="min-h-[48px] px-5 py-2.5 rounded-2xl bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 transition-colors"
            >
              Show All Videos
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {renderedVideos.map((video) => {
              const liked = video.likedByChildIds.includes(activeChild.id);
              return (
                <article
                  key={video.id}
                  className="group bg-white rounded-3xl border border-slate-200 overflow-hidden flex flex-col hover:border-sky-300 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onPlayVideo(video.id)}
                    className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 text-left"
                  >
                    <CardThumb video={video} />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
                    <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-white">
                      <span className="w-12 h-12 rounded-full bg-white/95 text-sky-700 flex items-center justify-center">
                        <Play className="w-6 h-6 fill-current ml-0.5" />
                      </span>
                      <span className="font-mono tabular-nums text-xs font-semibold bg-black/65 px-2.5 py-1 rounded-lg">
                        {formatDuration(video.durationSeconds)}
                      </span>
                    </div>
                  </button>

                  <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                    <div>
                      <button
                        type="button"
                        onClick={() => onPlayVideo(video.id)}
                        className="text-left text-base font-bold text-slate-900 hover:text-sky-700 leading-snug transition-colors"
                      >
                        {video.title}
                      </button>
                      <p className="text-xs text-slate-500 mt-1.5 flex items-center flex-wrap gap-x-1.5 gap-y-0.5">
                        <span className="font-medium text-slate-700">{video.channelName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{SOURCE_LABELS[video.source]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{AGE_GROUP_LABELS[video.ageGroup]}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => onPlayVideo(video.id)}
                        className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        <span>Watch</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleLike(video.id)}
                        aria-label={liked ? 'Unfavorite video' : 'Favorite video'}
                        className={`min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center transition-colors ${
                          liked
                            ? 'bg-amber-50 border-amber-300 text-amber-600'
                            : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleDownload(video.id)}
                        aria-label={video.downloaded ? 'Remove offline copy' : 'Save for offline travel'}
                        className={`min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center transition-colors ${
                          video.downloaded
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                            : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                        }`}
                      >
                        {video.downloaded ? (
                          <CheckCircle2 className="w-4 h-4" />
                        ) : (
                          <Download className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Show More Loaded Videos / Fetch More Channel Videos */}
        {(renderedVideos.length < visibleVideos.length || (!offlineOnlyMode && hasMoreVideos)) && (
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {renderedVideos.length < visibleVideos.length && (
              <button
                type="button"
                onClick={() => setDisplayLimit((prev) => prev + 48)}
                className="min-h-[52px] px-8 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm transition-colors"
              >
                Show More ({renderedVideos.length} of {visibleVideos.length.toLocaleString()})
              </button>
            )}
            {!offlineOnlyMode && hasMoreVideos && (
              <button
                type="button"
                disabled={isLoadingMore}
                onClick={() =>
                  onLoadMore(selectedChannelId === 'all' ? undefined : selectedChannelId)
                }
                className="min-h-[52px] px-7 py-3 rounded-2xl bg-white hover:bg-sky-50 border border-slate-200 hover:border-sky-300 text-sky-700 font-bold text-sm flex items-center gap-2 shadow-sm disabled:opacity-60 transition-colors"
              >
                {isLoadingMore ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Syncing All Videos from Channel...</span>
                  </>
                ) : (
                  <span>Sync More Videos from YouTube</span>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
