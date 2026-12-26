import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { apiUrl } from './api';

export interface ResolvedYouTubeVideo {
  videoId: string;
  title: string;
  thumbnailUrl: string;
  watchUrl: string;
  isShort: boolean;
  publishedAt?: string;
}

export interface ResolvedYouTubeResult {
  channelId?: string;
  channelName: string;
  canonicalUrl: string;
  videos: ResolvedYouTubeVideo[];
  shortsContinuation?: string;
  videosContinuation?: string;
  hasMore: boolean;
}

const ALLOWED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
]);

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;
const PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{10,60}$/;
const HANDLE_RE = /^@[A-Za-z0-9._%-]{2,140}$/;
const CUSTOM_SEGMENT_RE = /^[A-Za-z0-9._%-]{2,140}$/;
const CONTINUATION_TOKEN_RE = /^[A-Za-z0-9._~%+=/:-]{10,8000}$/;
const INNERTUBE_KEY_RE = /^[A-Za-z0-9_-]{20,60}$/;

const YT_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+667',
};

const DESKTOP_YT_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+667',
};

let cachedInnerTubeKey: string | null = null;
let cachedClientVersion = '2.20250215.01.00';

const SKIP_YT_KEYS = new Set([
  'responseContext',
  'topbar',
  'header',
  'microformat',
  'trackingParams',
  'clickTrackingParams',
  'loggingDirectives',
  'accessibility',
  'accessibilityData',
  'thumbnailViewModel',
  'themedPalette',
  'menuButton',
  'menu',
  'frameworkUpdates',
  'serviceTrackingParams',
]);

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&apos;/g, "'")
    .trim();
}

function isAllowedYouTubeUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return ALLOWED_YOUTUBE_HOSTS.has(host);
  } catch {
    return false;
  }
}

async function nativeGetText(url: string, headers = DESKTOP_YT_HEADERS): Promise<string | null> {
  try {
    const res = await CapacitorHttp.get({
      url,
      headers,
      responseType: 'text',
      connectTimeout: 10000,
      readTimeout: 12000,
    });
    if (res.status < 200 || res.status >= 300) return null;
    if (res.url && !isAllowedYouTubeUrl(res.url)) return null;
    if (typeof res.data === 'string') return res.data;
    if (res.data != null) return JSON.stringify(res.data);
    return null;
  } catch {
    return null;
  }
}

async function nativeGetJson(url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await CapacitorHttp.get({
      url,
      headers: YT_HEADERS,
      responseType: 'json',
      connectTimeout: 8000,
      readTimeout: 10000,
    });
    if (res.status < 200 || res.status >= 300) return null;
    if (typeof res.data === 'string') {
      return JSON.parse(res.data) as Record<string, unknown>;
    }
    if (res.data && typeof res.data === 'object') {
      return res.data as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

async function nativePostJson(
  url: string,
  body: Record<string, unknown>
): Promise<unknown | null> {
  try {
    const res = await CapacitorHttp.post({
      url,
      headers: {
        ...DESKTOP_YT_HEADERS,
        'Content-Type': 'application/json',
        Origin: 'https://www.youtube.com',
        Referer: 'https://www.youtube.com/',
      },
      data: body,
      responseType: 'json',
      connectTimeout: 10000,
      readTimeout: 12000,
    });
    if (res.status < 200 || res.status >= 300) return null;
    if (typeof res.data === 'string') {
      return JSON.parse(res.data) as unknown;
    }
    return res.data ?? null;
  } catch {
    return null;
  }
}

function extractInnerTubeConfig(html: string): void {
  const keyMatch = html.match(/"INNERTUBE_API_KEY":"([A-Za-z0-9_-]{20,60})"/);
  if (keyMatch?.[1] && INNERTUBE_KEY_RE.test(keyMatch[1])) {
    cachedInnerTubeKey = keyMatch[1];
  }
  const verMatch = html.match(/"INNERTUBE_CLIENT_VERSION":"([0-9.]{5,30})"/);
  if (verMatch?.[1]) {
    cachedClientVersion = verMatch[1];
  }
}

async function ensureInnerTubeKey(): Promise<string | null> {
  if (cachedInnerTubeKey) return cachedInnerTubeKey;
  const html = await nativeGetText('https://www.youtube.com/');
  if (html) {
    extractInnerTubeConfig(html);
  }
  return cachedInnerTubeKey;
}

function extractJsonObjectAfter(html: string, marker: string): unknown | null {
  const idx = html.indexOf(marker);
  if (idx === -1) return null;

  const start = html.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function readTextFromYtObj(obj: unknown): string {
  if (!obj || typeof obj !== 'object') return '';
  const rec = obj as Record<string, unknown>;
  if (typeof rec.simpleText === 'string') return rec.simpleText.trim();
  if (typeof rec.content === 'string') return rec.content.trim();
  if (Array.isArray(rec.runs)) {
    return rec.runs
      .map((r) =>
        r && typeof r === 'object' && typeof (r as Record<string, unknown>).text === 'string'
          ? (r as Record<string, unknown>).text
          : ''
      )
      .join('')
      .trim();
  }
  return '';
}

function walkYouTubeData(
  root: unknown,
  defaultShort: boolean
): { videos: ResolvedYouTubeVideo[]; continuationToken?: string } {
  const videos: ResolvedYouTubeVideo[] = [];
  const seen = new Set<string>();
  let continuationToken: string | undefined;

  const stack: unknown[] = [root];
  let visited = 0;
  const MAX_NODES = 450_000;

  while (stack.length > 0 && visited < MAX_NODES) {
    const node = stack.pop();
    visited++;
    if (!node || typeof node !== 'object') continue;

    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) {
        stack.push(node[i]);
      }
      continue;
    }

    const rec = node as Record<string, unknown>;

    if (rec.continuationItemRenderer && typeof rec.continuationItemRenderer === 'object') {
      const cir = rec.continuationItemRenderer as Record<string, unknown>;
      const ep = cir.continuationEndpoint as Record<string, unknown> | undefined;
      const cmd = ep?.continuationCommand as Record<string, unknown> | undefined;
      if (typeof cmd?.token === 'string' && CONTINUATION_TOKEN_RE.test(cmd.token)) {
        continuationToken = cmd.token;
      }
    }

    if (rec.shortsLockupViewModel && typeof rec.shortsLockupViewModel === 'object') {
      const vm = rec.shortsLockupViewModel as Record<string, unknown>;
      const onTap = vm.onTap as Record<string, unknown> | undefined;
      const innertube = onTap?.innertubeCommand as Record<string, unknown> | undefined;
      const reelEp = innertube?.reelWatchEndpoint as Record<string, unknown> | undefined;
      let videoId = typeof reelEp?.videoId === 'string' ? reelEp.videoId : '';
      if (!videoId && typeof vm.entityId === 'string') {
        const em = vm.entityId.match(/([A-Za-z0-9_-]{11})$/);
        if (em?.[1]) videoId = em[1];
      }
      if (VIDEO_ID_RE.test(videoId) && !seen.has(videoId)) {
        seen.add(videoId);
        const overlay = vm.overlayMetadata as Record<string, unknown> | undefined;
        const title =
          readTextFromYtObj(overlay?.primaryText) ||
          (typeof vm.accessibilityText === 'string'
            ? vm.accessibilityText.split(',')[0].trim()
            : '') ||
          'YouTube Short';
        videos.push({
          videoId,
          title,
          thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          watchUrl: `https://www.youtube.com/shorts/${videoId}`,
          isShort: true,
        });
      }
      continue;
    }

    if (rec.reelItemRenderer && typeof rec.reelItemRenderer === 'object') {
      const rr = rec.reelItemRenderer as Record<string, unknown>;
      const videoId = typeof rr.videoId === 'string' ? rr.videoId : '';
      if (VIDEO_ID_RE.test(videoId) && !seen.has(videoId)) {
        seen.add(videoId);
        const title = readTextFromYtObj(rr.headline) || 'YouTube Short';
        videos.push({
          videoId,
          title,
          thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          watchUrl: `https://www.youtube.com/shorts/${videoId}`,
          isShort: true,
        });
      }
      continue;
    }

    if (rec.lockupViewModel && typeof rec.lockupViewModel === 'object') {
      const lvm = rec.lockupViewModel as Record<string, unknown>;
      const contentId = typeof lvm.contentId === 'string' ? lvm.contentId : '';
      const contentType = typeof lvm.contentType === 'string' ? lvm.contentType : '';
      if (
        VIDEO_ID_RE.test(contentId) &&
        (!contentType || contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') &&
        !seen.has(contentId)
      ) {
        seen.add(contentId);
        const meta = lvm.metadata as Record<string, unknown> | undefined;
        const lmv = meta?.lockupMetadataViewModel as Record<string, unknown> | undefined;
        const title = readTextFromYtObj(lmv?.title) || 'YouTube Video';
        videos.push({
          videoId: contentId,
          title,
          thumbnailUrl: `https://i.ytimg.com/vi/${contentId}/hqdefault.jpg`,
          watchUrl: defaultShort
            ? `https://www.youtube.com/shorts/${contentId}`
            : `https://www.youtube.com/watch?v=${contentId}`,
          isShort: defaultShort,
        });
      }
      continue;
    }

    const vidObj = (rec.videoRenderer ??
      rec.gridVideoRenderer ??
      rec.playlistVideoRenderer) as Record<string, unknown> | undefined;
    if (vidObj && typeof vidObj === 'object') {
      const videoId = typeof vidObj.videoId === 'string' ? vidObj.videoId : '';
      if (VIDEO_ID_RE.test(videoId) && !seen.has(videoId)) {
        seen.add(videoId);
        const title = readTextFromYtObj(vidObj.title) || 'YouTube Video';
        videos.push({
          videoId,
          title,
          thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          watchUrl: defaultShort
            ? `https://www.youtube.com/shorts/${videoId}`
            : `https://www.youtube.com/watch?v=${videoId}`,
          isShort: defaultShort,
        });
      }
      continue;
    }

    const keys = Object.keys(rec);
    for (let i = keys.length - 1; i >= 0; i--) {
      const k = keys[i];
      if (!SKIP_YT_KEYS.has(k)) {
        stack.push(rec[k]);
      }
    }
  }

  return { videos, continuationToken };
}

function parseAtomFeed(
  xml: string,
  forceShort = false
): { channelName?: string; channelId?: string; videos: ResolvedYouTubeVideo[] } {
  const channelNameMatch =
    xml.match(/<author>\s*<name>([^<]+)<\/name>/i) ?? xml.match(/<title>([^<]+)<\/title>/i);
  const channelIdMatch = xml.match(/<yt:channelId>(UC[A-Za-z0-9_-]{22})<\/yt:channelId>/i);

  const videos: ResolvedYouTubeVideo[] = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
  let match: RegExpExecArray | null;

  while ((match = entryRegex.exec(xml)) !== null) {
    const entry = match[1];
    const idMatch = entry.match(/<yt:videoId>([A-Za-z0-9_-]{11})<\/yt:videoId>/i);
    const titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/i);
    const pubMatch = entry.match(/<published>([^<]+)<\/published>/i);
    const linkMatch = entry.match(/<link[^>]+href="([^"]+)"/i);

    if (!idMatch || !VIDEO_ID_RE.test(idMatch[1])) continue;
    const videoId = idMatch[1];
    const rawHref = linkMatch?.[1] ?? '';
    const isShort = forceShort || rawHref.includes('/shorts/');
    const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : 'YouTube Video';

    videos.push({
      videoId,
      title,
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      watchUrl: isShort
        ? `https://www.youtube.com/shorts/${videoId}`
        : `https://www.youtube.com/watch?v=${videoId}`,
      isShort,
      publishedAt: pubMatch?.[1],
    });
  }

  return {
    channelName: channelNameMatch ? decodeXmlEntities(channelNameMatch[1]) : undefined,
    channelId: channelIdMatch?.[1],
    videos,
  };
}

function extractPageMeta(html: string): { channelId?: string; channelName?: string } {
  extractInnerTubeConfig(html);
  const channelIdMatch =
    html.match(/"externalId":"(UC[A-Za-z0-9_-]{22})"/) ??
    html.match(/"channelId":"(UC[A-Za-z0-9_-]{22})"/) ??
    html.match(/https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})/);

  const ogTitleMatch =
    html.match(/<meta property="og:title" content="([^"]+)"/i) ??
    html.match(/<meta name="title" content="([^"]+)"/i);

  return {
    channelId: channelIdMatch?.[1],
    channelName: ogTitleMatch
      ? decodeXmlEntities(ogTitleMatch[1]).replace(/\s*-\s*YouTube$/i, '')
      : undefined,
  };
}

function parseYouTubeInput(rawInput: string): {
  kind: 'video' | 'playlist' | 'channel_id' | 'handle' | 'custom_channel';
  id: string;
  isShortUrl?: boolean;
} | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (HANDLE_RE.test(trimmed)) return { kind: 'handle', id: trimmed };
  if (CHANNEL_ID_RE.test(trimmed)) return { kind: 'channel_id', id: trimmed };

  let parsed: URL;
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    parsed = new URL(withProto);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) return null;

  const segments = parsed.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' && segments[0] && VIDEO_ID_RE.test(segments[0])) {
    return { kind: 'video', id: segments[0], isShortUrl: false };
  }

  const vParam = parsed.searchParams.get('v');
  if (vParam && VIDEO_ID_RE.test(vParam)) {
    return { kind: 'video', id: vParam, isShortUrl: false };
  }

  if (segments[0] === 'shorts' && segments[1] && VIDEO_ID_RE.test(segments[1])) {
    return { kind: 'video', id: segments[1], isShortUrl: true };
  }

  if (segments[0] === 'embed' && segments[1] && VIDEO_ID_RE.test(segments[1])) {
    return { kind: 'video', id: segments[1], isShortUrl: false };
  }

  const listParam = parsed.searchParams.get('list');
  if (segments[0] === 'playlist' && listParam && PLAYLIST_ID_RE.test(listParam)) {
    return { kind: 'playlist', id: listParam };
  }

  if (segments[0] === 'channel' && segments[1] && CHANNEL_ID_RE.test(segments[1])) {
    return { kind: 'channel_id', id: segments[1] };
  }

  if (segments[0] && HANDLE_RE.test(segments[0])) {
    return { kind: 'handle', id: segments[0] };
  }

  if (
    (segments[0] === 'c' || segments[0] === 'user') &&
    segments[1] &&
    CUSTOM_SEGMENT_RE.test(segments[1])
  ) {
    return { kind: 'custom_channel', id: `${segments[0]}/${segments[1]}` };
  }

  if (
    segments[0] &&
    !['watch', 'shorts', 'feed', 'results', 'playlist', 'embed', 'live'].includes(segments[0]) &&
    CUSTOM_SEGMENT_RE.test(segments[0])
  ) {
    return { kind: 'custom_channel', id: segments[0] };
  }

  return null;
}

async function fetchInnerTubeContinuationNative(
  continuationToken: string,
  isShort: boolean,
  maxPages = 1
): Promise<{ videos: ResolvedYouTubeVideo[]; nextContinuation?: string }> {
  const apiKey = await ensureInnerTubeKey();
  if (!apiKey) {
    return { videos: [], nextContinuation: undefined };
  }

  const collected = new Map<string, ResolvedYouTubeVideo>();
  let currentToken: string | undefined = continuationToken;
  const clampedPages = Math.max(1, Math.min(5, maxPages));

  for (let page = 0; page < clampedPages && currentToken; page++) {
    if (!CONTINUATION_TOKEN_RE.test(currentToken)) break;
    const json = await nativePostJson(
      `https://www.youtube.com/youtubei/v1/browse?key=${encodeURIComponent(apiKey)}`,
      {
        context: {
          client: {
            clientName: 'WEB',
            clientVersion: cachedClientVersion,
            hl: 'en',
            gl: 'US',
          },
        },
        continuation: currentToken,
      }
    );

    if (!json) {
      currentToken = undefined;
      break;
    }

    const walked = walkYouTubeData(json, isShort);
    for (const v of walked.videos) {
      if (!collected.has(v.videoId)) {
        collected.set(v.videoId, v);
      }
    }
    if (!walked.continuationToken || walked.continuationToken === currentToken) {
      currentToken = undefined;
    } else {
      currentToken = walked.continuationToken;
    }
  }

  return {
    videos: Array.from(collected.values()),
    nextContinuation: currentToken,
  };
}

async function resolveYouTubeNative(rawUrl: string): Promise<ResolvedYouTubeResult> {
  const target = parseYouTubeInput(rawUrl);
  if (!target) {
    throw new Error(
      'Please enter a valid YouTube channel link (e.g. youtube.com/@SuperSimpleSongs), playlist link, or Shorts/video link.'
    );
  }

  // 1. Single Video or Short
  if (target.kind === 'video') {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${target.id}`
    )}&format=json`;
    let title = target.isShortUrl ? 'YouTube Short' : 'YouTube Video';
    let channelName = 'Whitelisted YouTube Channel';

    const data = await nativeGetJson(oembedUrl);
    if (data) {
      if (typeof data.title === 'string' && data.title.trim()) title = data.title.trim();
      if (typeof data.author_name === 'string' && data.author_name.trim()) {
        channelName = data.author_name.trim();
      }
    }

    return {
      channelName,
      canonicalUrl: target.isShortUrl
        ? `https://www.youtube.com/shorts/${target.id}`
        : `https://www.youtube.com/watch?v=${target.id}`,
      videos: [
        {
          videoId: target.id,
          title,
          thumbnailUrl: `https://i.ytimg.com/vi/${target.id}/hqdefault.jpg`,
          watchUrl: target.isShortUrl
            ? `https://www.youtube.com/shorts/${target.id}`
            : `https://www.youtube.com/watch?v=${target.id}`,
          isShort: Boolean(target.isShortUrl),
        },
      ],
      hasMore: false,
    };
  }

  // 2. Playlist URL
  if (target.kind === 'playlist') {
    const html = await nativeGetText(
      `https://www.youtube.com/playlist?list=${encodeURIComponent(target.id)}`
    );
    let videos: ResolvedYouTubeVideo[] = [];
    let videosContinuation: string | undefined;
    let channelName = 'YouTube Playlist';

    if (html) {
      const meta = extractPageMeta(html);
      if (meta.channelName) channelName = meta.channelName;
      const initialData = extractJsonObjectAfter(html, 'var ytInitialData =');
      if (initialData) {
        const walked = walkYouTubeData(initialData, false);
        videos = walked.videos;
        videosContinuation = walked.continuationToken;
      }
    }

    if (videos.length === 0) {
      const feedXml = await nativeGetText(
        `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(target.id)}`
      );
      if (feedXml) {
        const parsed = parseAtomFeed(feedXml, false);
        videos = parsed.videos;
        if (parsed.channelName) channelName = parsed.channelName;
      }
    }

    if (videos.length === 0) {
      throw new Error('No public videos were found in this YouTube playlist.');
    }

    return {
      channelName,
      canonicalUrl: `https://www.youtube.com/playlist?list=${target.id}`,
      videos,
      videosContinuation,
      hasMore: Boolean(videosContinuation),
    };
  }

  // 3. Full Channel URL (BOTH /shorts AND /videos tabs directly from the Android device!)
  const channelBasePath =
    target.kind === 'channel_id' ? `channel/${target.id}` : target.id;

  const [shortsHtml, videosHtml] = await Promise.all([
    nativeGetText(`https://www.youtube.com/${channelBasePath}/shorts`),
    nativeGetText(`https://www.youtube.com/${channelBasePath}/videos`),
  ]);

  let channelId: string | undefined =
    target.kind === 'channel_id' ? target.id : undefined;
  let channelName: string | undefined;
  let shortsContinuation: string | undefined;
  let videosContinuation: string | undefined;

  const shortsMap = new Map<string, ResolvedYouTubeVideo>();
  const videosMap = new Map<string, ResolvedYouTubeVideo>();

  if (shortsHtml) {
    const meta = extractPageMeta(shortsHtml);
    if (!channelId && meta.channelId) channelId = meta.channelId;
    if (meta.channelName) channelName = meta.channelName;

    const initialData = extractJsonObjectAfter(shortsHtml, 'var ytInitialData =');
    if (initialData) {
      const walked = walkYouTubeData(initialData, true);
      for (const v of walked.videos) {
        shortsMap.set(v.videoId, { ...v, isShort: true });
      }
      shortsContinuation = walked.continuationToken;
    }
  }

  if (videosHtml) {
    const meta = extractPageMeta(videosHtml);
    if (!channelId && meta.channelId) channelId = meta.channelId;
    if (!channelName && meta.channelName) channelName = meta.channelName;

    const initialData = extractJsonObjectAfter(videosHtml, 'var ytInitialData =');
    if (initialData) {
      const walked = walkYouTubeData(initialData, false);
      for (const v of walked.videos) {
        if (!shortsMap.has(v.videoId)) {
          videosMap.set(v.videoId, v);
        }
      }
      videosContinuation = walked.continuationToken;
    }
  }

  const [extraShorts, extraVideos] = await Promise.all([
    shortsContinuation
      ? fetchInnerTubeContinuationNative(shortsContinuation, true, 1)
      : Promise.resolve({ videos: [], nextContinuation: undefined }),
    videosContinuation
      ? fetchInnerTubeContinuationNative(videosContinuation, false, 1)
      : Promise.resolve({ videos: [], nextContinuation: undefined }),
  ]);

  if (shortsContinuation) {
    for (const v of extraShorts.videos) {
      if (!shortsMap.has(v.videoId)) {
        shortsMap.set(v.videoId, { ...v, isShort: true });
      }
    }
    shortsContinuation = extraShorts.nextContinuation;
  }

  if (videosContinuation) {
    for (const v of extraVideos.videos) {
      if (!shortsMap.has(v.videoId) && !videosMap.has(v.videoId)) {
        videosMap.set(v.videoId, v);
      }
    }
    videosContinuation = extraVideos.nextContinuation;
  }

  // Fallback to official Atom RSS if HTML parsing returned zero videos
  if (shortsMap.size === 0 && videosMap.size === 0 && channelId && CHANNEL_ID_RE.test(channelId)) {
    const [shortsRss, channelRss] = await Promise.all([
      nativeGetText(
        `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(
          `UUSH${channelId.slice(2)}`
        )}`
      ),
      nativeGetText(
        `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`
      ),
    ]);
    if (shortsRss) {
      const parsed = parseAtomFeed(shortsRss, true);
      if (!channelName && parsed.channelName) channelName = parsed.channelName;
      for (const v of parsed.videos) shortsMap.set(v.videoId, v);
    }
    if (channelRss) {
      const parsed = parseAtomFeed(channelRss, false);
      if (!channelName && parsed.channelName) channelName = parsed.channelName;
      for (const v of parsed.videos) {
        if (!shortsMap.has(v.videoId)) videosMap.set(v.videoId, v);
      }
    }
  }

  const combinedVideos = [...shortsMap.values(), ...videosMap.values()];
  if (combinedVideos.length === 0) {
    throw new Error(
      'Could not find public Shorts or videos on this YouTube channel. Try a direct channel link like https://www.youtube.com/@SuperSimpleSongs or a specific Shorts link.'
    );
  }

  return {
    channelId,
    channelName: channelName || (target.kind === 'handle' ? target.id : 'YouTube Channel'),
    canonicalUrl: channelId
      ? `https://www.youtube.com/channel/${channelId}`
      : `https://www.youtube.com/${channelBasePath}`,
    videos: combinedVideos,
    shortsContinuation,
    videosContinuation,
    hasMore: Boolean(shortsContinuation || videosContinuation),
  };
}

function shouldUseNativeDirectFetch(): boolean {
  const configuredApiBase = (import.meta.env.VITE_API_BASE_URL ?? '').trim();
  return Capacitor.isNativePlatform() && !configuredApiBase;
}

/**
 * Resolves any public YouTube channel, playlist, Short, or video link.
 * - Inside the standalone Android APK: fetches DIRECTLY from the phone via CapacitorHttp (zero server needed!).
 * - On Web (or when VITE_API_BASE_URL is configured): calls the Express proxy route.
 */
export async function resolveYouTubeUrl(rawUrl: string): Promise<ResolvedYouTubeResult> {
  if (shouldUseNativeDirectFetch()) {
    return await resolveYouTubeNative(rawUrl);
  }

  const res = await fetch(apiUrl('/api/youtube/resolve'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: rawUrl.trim() }),
  });

  const data = (await res.json()) as ResolvedYouTubeResult & { error?: string };
  if (!res.ok || !data.videos || data.videos.length === 0) {
    throw new Error(
      data.error ||
        'Could not fetch that YouTube link. Please verify the video or channel is public.'
    );
  }
  return data;
}

/**
 * Fetches additional pages of Shorts/videos for a channel.
 * - Inside the standalone Android APK: calls YouTube InnerTube DIRECTLY via CapacitorHttp.
 * - On Web (or when VITE_API_BASE_URL is configured): calls /api/youtube/more.
 */
export async function fetchMoreYouTubeVideos(
  continuationToken: string,
  isShort: boolean,
  pages = 5
): Promise<{
  videos: ResolvedYouTubeVideo[];
  nextContinuation?: string;
  hasMore: boolean;
}> {
  if (shouldUseNativeDirectFetch()) {
    const result = await fetchInnerTubeContinuationNative(continuationToken, isShort, pages);
    return {
      videos: result.videos,
      nextContinuation: result.nextContinuation,
      hasMore: Boolean(result.nextContinuation),
    };
  }

  const res = await fetch(apiUrl('/api/youtube/more'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      continuationToken,
      isShort,
      pages,
    }),
  });

  if (!res.ok) {
    return { videos: [], nextContinuation: undefined, hasMore: false };
  }

  const data = (await res.json()) as {
    videos?: ResolvedYouTubeVideo[];
    nextContinuation?: string;
    hasMore?: boolean;
  };
  return {
    videos: data.videos ?? [],
    nextContinuation: data.nextContinuation,
    hasMore: Boolean(data.hasMore),
  };
}
