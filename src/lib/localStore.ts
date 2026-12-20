import type { SpotComment, SpotMediaItem, SpotRecord, UserPublicProfile } from '../types';

const KEYS = {
  profile: 'apexspot_local_profile_v1',
  spots: 'apexspot_local_spots_v1',
  media: 'apexspot_local_media_v1',
  likes: 'apexspot_local_likes_v1',
  comments: 'apexspot_local_comments_v1',
  mode: 'apexspot_auth_mode_v1',
};

export interface LocalMediaMap {
  [spotId: string]: SpotMediaItem[];
}

export interface LocalCommentsMap {
  [spotId: string]: SpotComment[];
}

export const DEFAULT_LOCAL_PROFILE: UserPublicProfile = {
  uid: 'local_user',
  displayName: 'Spotter Local',
  handle: 'mi_garaje',
  photoURL: '',
  bio: 'Guardando avistamientos en este dispositivo.',
  homeCity: '',
  spotCount: 0,
  isPublic: false,
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn('Local storage write failed:', err);
  }
}

export function loadLocalProfile(): UserPublicProfile {
  const stored = readJson<UserPublicProfile | null>(KEYS.profile, null);
  if (stored && stored.uid === 'local_user') return stored;
  return { ...DEFAULT_LOCAL_PROFILE };
}

export function saveLocalProfile(next: Partial<UserPublicProfile>): UserPublicProfile {
  const current = loadLocalProfile();
  const merged: UserPublicProfile = {
    ...current,
    ...next,
    uid: 'local_user',
    displayName: (next.displayName ?? current.displayName).trim().slice(0, 60) || 'Spotter Local',
    handle:
      (next.handle ?? current.handle)
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '_')
        .slice(0, 32) || 'mi_garaje',
  };
  writeJson(KEYS.profile, merged);
  return merged;
}

export function loadLocalSpots(): SpotRecord[] {
  const list = readJson<SpotRecord[]>(KEYS.spots, []);
  return list.sort((a, b) => new Date(b.spottedAt || 0).getTime() - new Date(a.spottedAt || 0).getTime());
}

export function loadLocalSpotMedia(spotId: string): SpotMediaItem[] {
  const map = readJson<LocalMediaMap>(KEYS.media, {});
  return map[spotId] || [];
}

export function saveLocalSpotWithMedia(
  spot: SpotRecord,
  mediaItems: SpotMediaItem[]
): void {
  const spots = loadLocalSpots().filter((s) => s.id !== spot.id);
  const nextSpots = [spot, ...spots];
  writeJson(KEYS.spots, nextSpots);

  const mediaMap = readJson<LocalMediaMap>(KEYS.media, {});
  mediaMap[spot.id] = mediaItems;
  writeJson(KEYS.media, mediaMap);

  saveLocalProfile({ spotCount: nextSpots.length });
}

export function updateLocalSpotFields(spotId: string, updates: Partial<SpotRecord>): void {
  const spots = loadLocalSpots();
  const next = spots.map((s) => (s.id === spotId ? { ...s, ...updates } : s));
  writeJson(KEYS.spots, next);
}

export function updateLocalSpotMediaRedactions(
  spotId: string,
  mediaId: string,
  newUrl: string,
  censorStyle: SpotMediaItem['censorStyle'],
  redactions: SpotMediaItem['redactions'],
  isCover: boolean
): void {
  const mediaMap = readJson<LocalMediaMap>(KEYS.media, {});
  const items = mediaMap[spotId] || [];
  mediaMap[spotId] = items.map((m) =>
    m.id === mediaId ? { ...m, url: newUrl, censorStyle, redactions } : m
  );
  writeJson(KEYS.media, mediaMap);
  if (isCover) {
    updateLocalSpotFields(spotId, { coverMediaUrl: newUrl });
  }
}

export function deleteLocalSpot(spotId: string): void {
  const nextSpots = loadLocalSpots().filter((s) => s.id !== spotId);
  writeJson(KEYS.spots, nextSpots);

  const mediaMap = readJson<LocalMediaMap>(KEYS.media, {});
  delete mediaMap[spotId];
  writeJson(KEYS.media, mediaMap);

  const commentsMap = readJson<LocalCommentsMap>(KEYS.comments, {});
  delete commentsMap[spotId];
  writeJson(KEYS.comments, commentsMap);

  saveLocalProfile({ spotCount: nextSpots.length });
}

export function hasLocalLiked(spotId: string): boolean {
  const likes = readJson<string[]>(KEYS.likes, []);
  return likes.includes(spotId);
}

export function toggleLocalLike(spotId: string): boolean {
  const likes = readJson<string[]>(KEYS.likes, []);
  const exists = likes.includes(spotId);
  const next = exists ? likes.filter((id) => id !== spotId) : [...likes, spotId];
  writeJson(KEYS.likes, next);

  const spots = loadLocalSpots();
  const updated = spots.map((s) =>
    s.id === spotId
      ? { ...s, likesCount: Math.max(0, (s.likesCount || 0) + (exists ? -1 : 1)) }
      : s
  );
  writeJson(KEYS.spots, updated);
  return !exists;
}

export function loadLocalComments(spotId: string): SpotComment[] {
  const map = readJson<LocalCommentsMap>(KEYS.comments, {});
  return map[spotId] || [];
}

export function addLocalComment(
  spotId: string,
  author: UserPublicProfile,
  text: string
): SpotComment {
  const map = readJson<LocalCommentsMap>(KEYS.comments, {});
  const list = map[spotId] || [];
  const comment: SpotComment = {
    id: `lcm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    spotId,
    authorId: author.uid,
    authorName: author.displayName,
    authorHandle: author.handle,
    authorPhotoURL: author.photoURL,
    text: text.trim().slice(0, 400),
  };
  map[spotId] = [...list, comment];
  writeJson(KEYS.comments, map);

  const spots = loadLocalSpots();
  writeJson(
    KEYS.spots,
    spots.map((s) =>
      s.id === spotId ? { ...s, commentsCount: (s.commentsCount || 0) + 1 } : s
    )
  );
  return comment;
}

export function clearLocalSpots(): void {
  writeJson(KEYS.spots, []);
  writeJson(KEYS.media, {});
  writeJson(KEYS.comments, {});
  writeJson(KEYS.likes, []);
  saveLocalProfile({ spotCount: 0 });
}

export function getPreferredLocalMode(): boolean {
  return readJson<boolean>(KEYS.mode, true);
}

export function setPreferredLocalMode(useLocal: boolean): void {
  writeJson(KEYS.mode, useLocal);
}
