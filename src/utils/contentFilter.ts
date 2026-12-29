import { AgeGroup, SafetyRules, VideoItem, VideoSource, WhitelistedChannel } from '../types';

export const AGE_GROUP_RANK: Record<AgeGroup, number> = {
  toddler: 1,
  preschool: 2,
  early: 3,
};

export const AGE_GROUP_LABELS: Record<AgeGroup, string> = {
  toddler: 'Ages 2–4',
  preschool: 'Ages 4–6',
  early: 'Ages 6–8',
};

export const SOURCE_LABELS: Record<VideoSource, string> = {
  original: 'SproutReel Original',
  youtube: 'YouTube',
  facebook: 'Facebook',
};

export interface LinkInspectionResult {
  allowed: boolean;
  detectedSource: VideoSource | null;
  youtubeId?: string;
  normalizedChannelName: string;
  reasons: string[];
}

export function extractYouTubeVideoId(url: string): string | undefined {
  const trimmed = url.trim();
  const patterns = [
    /(?:youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/embed\/|youtube\.com\/live\/)([A-Za-z0-9_-]{11})/,
    /youtube\.com\/watch\?[^#\s]*[?&]?v=([A-Za-z0-9_-]{11})/,
  ];
  for (const regex of patterns) {
    const match = trimmed.match(regex);
    if (match?.[1]) return match[1];
  }
  return undefined;
}

export function isTextBlockedByRules(text: string, rules: SafetyRules): string[] {
  const lower = text.toLowerCase();
  return rules.blockedKeywords.filter((kw) => {
    const clean = kw.trim().toLowerCase();
    return Boolean(clean && lower.includes(clean));
  });
}

export function inspectExternalLink(
  rawUrl: string,
  title: string,
  channelName: string,
  rules: SafetyRules
): LinkInspectionResult {
  const url = rawUrl.trim();
  const lowerUrl = url.toLowerCase();
  const combinedText = `${title} ${channelName} ${url}`.toLowerCase();
  const reasons: string[] = [];

  let detectedSource: VideoSource | null = null;
  if (
    lowerUrl.includes('youtube.com') ||
    lowerUrl.includes('youtu.be') ||
    lowerUrl.startsWith('@') ||
    /^UC[A-Za-z0-9_-]{22}$/.test(url)
  ) {
    detectedSource = 'youtube';
  } else if (
    lowerUrl.includes('facebook.com') ||
    lowerUrl.includes('fb.watch') ||
    lowerUrl.includes('fb.com')
  ) {
    detectedSource = 'facebook';
  } else if (lowerUrl.startsWith('sproutreel://') || lowerUrl === '') {
    detectedSource = 'original';
  }

  if (!detectedSource) {
    reasons.push('Only approved YouTube, Facebook, or SproutReel Original links are permitted.');
  }

  // Check local blocked keywords rule engine
  const matchedKeywords = rules.blockedKeywords.filter((kw) => {
    const clean = kw.trim().toLowerCase();
    if (!clean) return false;
    return combinedText.includes(clean);
  });

  if (matchedKeywords.length > 0) {
    reasons.push(
      `Blocked by local kids-safety filter keyword(s): ${matchedKeywords.join(', ')}.`
    );
  }

  // Check for suspicious ad/redirect trackers
  if (lowerUrl.includes('doubleclick') || lowerUrl.includes('adservice') || lowerUrl.includes('adult')) {
    reasons.push('Blocked by local ad-free & safe-domain rule.');
  }

  const youtubeId = detectedSource === 'youtube' ? extractYouTubeVideoId(url) : undefined;

  let derivedChannel = channelName.trim();
  if (!derivedChannel) {
    if (detectedSource === 'youtube') {
      const handleMatch = url.match(/@([A-Za-z0-9._-]+)/);
      derivedChannel = handleMatch ? `@${handleMatch[1]}` : 'Whitelisted YouTube Channel';
    } else if (detectedSource === 'facebook') {
      derivedChannel = 'Whitelisted Facebook Creator';
    } else {
      derivedChannel = 'SproutReel Family Clip';
    }
  }

  if (reasons.length === 0) {
    reasons.push(
      `Passed local age-safety rules (${rules.blockedKeywords.length} blocked terms checked, ad-free mode verified).`
    );
  }

  return {
    allowed: reasons.every((r) => r.startsWith('Passed')),
    detectedSource,
    youtubeId,
    normalizedChannelName: derivedChannel,
    reasons,
  };
}

export function filterVideosForChild(
  videos: VideoItem[],
  channels: WhitelistedChannel[],
  childAgeGroup: AgeGroup,
  rules: SafetyRules,
  offlineOnlyMode: boolean
): VideoItem[] {
  const approvedChannelIds = new Set(
    channels.filter((c) => c.approved).map((c) => c.id)
  );
  const childRank = AGE_GROUP_RANK[childAgeGroup];

  return videos.filter((video) => {
    // 1. Offline-only travel mode strictly allows downloaded/local content
    if (offlineOnlyMode && !video.downloaded) {
      return false;
    }

    // 2. Strict whitelist-only enforcement (parent-imported local phone files are always allowed)
    if (rules.whitelistOnly && !video.isLocalFile && !approvedChannelIds.has(video.channelId)) {
      return false;
    }

    // 3. Age-appropriateness ceiling
    if (AGE_GROUP_RANK[video.ageGroup] > childRank) {
      return false;
    }

    // 4. Local keyword safety filter
    const haystack = `${video.title} ${video.channelName} ${video.sourceUrl}`.toLowerCase();
    for (const kw of rules.blockedKeywords) {
      const clean = kw.trim().toLowerCase();
      if (clean && haystack.includes(clean)) {
        return false;
      }
    }

    return true;
  });
}

export function isWithinBedtimeWindow(rules: SafetyRules, now: Date = new Date()): boolean {
  if (!rules.bedtimeEnabled) return false;
  const [startH, startM] = rules.bedtimeStart.split(':').map(Number);
  const [endH, endM] = rules.bedtimeEnd.split(':').map(Number);
  if (Number.isNaN(startH) || Number.isNaN(endH)) return false;

  const currentMins = now.getHours() * 60 + now.getMinutes();
  const startMins = startH * 60 + (startM || 0);
  const endMins = endH * 60 + (endM || 0);

  if (startMins <= endMins) {
    return currentMins >= startMins && currentMins < endMins;
  }
  // Wraps past midnight (e.g. 20:00 to 07:00)
  return currentMins >= startMins || currentMins < endMins;
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
