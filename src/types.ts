export type AgeGroup = 'toddler' | 'preschool' | 'early';

export type VideoSource = 'original' | 'youtube' | 'facebook';

export type VideoCategory =
  | 'animals'
  | 'learning'
  | 'music'
  | 'space'
  | 'ocean'
  | 'bedtime';

export type AvatarId =
  | 'fox'
  | 'bear'
  | 'bunny'
  | 'panda'
  | 'dino'
  | 'owl'
  | 'whale'
  | 'astronaut';

export interface ChildProfile {
  id: string;
  name: string;
  age: number;
  ageGroup: AgeGroup;
  avatarId: AvatarId;
  dailyLimitMinutes: number;
  usedSecondsToday: number;
  lastResetDate: string; // YYYY-MM-DD
}

export interface WhitelistedChannel {
  id: string;
  name: string;
  source: VideoSource;
  handleOrUrl: string;
  ageGroup: AgeGroup;
  category: VideoCategory;
  approved: boolean;
  addedAt: string;
  description: string;
  shortsContinuation?: string;
  videosContinuation?: string;
  hasMore?: boolean;
  singleVideoOnly?: boolean;
  lastAutoCheckedAt?: string;
}

export interface VideoItem {
  id: string;
  title: string;
  channelId: string;
  channelName: string;
  source: VideoSource;
  sourceUrl: string;
  youtubeId?: string;
  isShort?: boolean;
  category: VideoCategory;
  ageGroup: AgeGroup;
  durationSeconds: number;
  artworkUrl: string;
  learningBeats: string[];
  melodyNotes: number[];
  downloaded: boolean;
  downloadSizeMb: number;
  hasLocalVideoBlob?: boolean;
  isLocalFile?: boolean;
  likedByChildIds: string[];
  createdAt: string;
}

export interface WatchHistoryEntry {
  id: string;
  childId: string;
  childName: string;
  videoId: string;
  videoTitle: string;
  channelName: string;
  source: VideoSource;
  watchedAt: string;
  durationSeconds: number;
}

export interface SafetyRules {
  whitelistOnly: boolean;
  adFreeEnforced: boolean;
  blockedKeywords: string[];
  bedtimeEnabled: boolean;
  bedtimeStart: string; // HH:MM
  bedtimeEnd: string; // HH:MM
  lockProfileSwitching?: boolean;
}

export interface SubscriptionState {
  tier: 'free' | 'family_plus';
  activatedAt?: string;
}

export interface AppState {
  pinHash: string;
  isDefaultPin: boolean;
  activeChildId: string;
  profiles: ChildProfile[];
  channels: WhitelistedChannel[];
  videos: VideoItem[];
  history: WatchHistoryEntry[];
  safetyRules: SafetyRules;
  offlineOnlyMode: boolean;
  subscription: SubscriptionState;
  blockedYouTubeIds?: string[];
  recoveryQuestion?: string;
  recoveryAnswerHash?: string;
  lastEncryptedAt: string;
}

export type ActiveTab = 'shorts' | 'explore' | 'offline' | 'parent';

export interface EncryptedVaultStats {
  storageKey: string;
  algorithm: string;
  ciphertextBytes: number;
  ciphertextPreview: string;
  lastSavedAt: string;
}
