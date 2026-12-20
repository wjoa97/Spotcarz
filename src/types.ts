export type RarityTier =
  | 'Hypercar'
  | 'Limited'
  | 'Exotic'
  | 'GT'
  | 'Classic'
  | 'Rare'
  | 'Common';

export type SpotVisibility = 'public' | 'friends' | 'private';
export type CensorStyle = 'blur' | 'pixelate' | 'black';
export type RedactionType = 'plate' | 'face' | 'manual';

export interface RedactionBox {
  id: string;
  type: RedactionType;
  /** Left edge percentage 0..100 */
  x: number;
  /** Top edge percentage 0..100 */
  y: number;
  /** Width percentage 0..100 */
  width: number;
  /** Height percentage 0..100 */
  height: number;
  label: string;
  enabled: boolean;
}

export interface SpotMediaItem {
  id: string;
  spotId: string;
  ownerId: string;
  type: 'image' | 'video';
  url: string;
  originalUrl?: string;
  mimeType?: string;
  caption?: string;
  order: number;
  censorStyle: CensorStyle;
  redactions: RedactionBox[];
  createdAt?: unknown;
}

export interface SpotRecord {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerHandle: string;
  ownerPhotoURL?: string;
  visibility: SpotVisibility;
  make: string;
  model: string;
  trim?: string;
  year: number;
  generation?: string;
  color?: string;
  bodyStyle?: string;
  rarityTier: RarityTier;
  engine?: string;
  horsepower?: string;
  torque?: string;
  zeroToHundred?: string;
  topSpeed?: string;
  transmission?: string;
  drivetrain?: string;
  weight?: string;
  countryOfOrigin?: string;
  productionTotalWorld?: string;
  estimatedInCountry?: string;
  rarityNotes?: string;
  notes?: string;
  aiIdentified?: boolean;
  spottedAt: string;
  dateMode: 'auto' | 'manual';
  locationName: string;
  city?: string;
  country?: string;
  countryCode?: string;
  lat: number;
  lng: number;
  coverMediaUrl: string;
  coverMediaType: 'image' | 'video';
  mediaCount: number;
  likesCount: number;
  commentsCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
  /** Optional local showcase flag (never written to Firestore) */
  isShowcase?: boolean;
  /** Optional device-local flag (stored in localStorage) */
  isLocal?: boolean;
  /** Optional inline media for showcase items */
  showcaseMedia?: SpotMediaItem[];
}

export interface UserPublicProfile {
  uid: string;
  displayName: string;
  handle: string;
  photoURL?: string;
  bio?: string;
  homeCity?: string;
  spotCount: number;
  isPublic: boolean;
  updatedAt?: unknown;
}

export interface SpotComment {
  id: string;
  spotId: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorPhotoURL?: string;
  text: string;
  createdAt?: unknown;
}

export interface FriendRequestRecord {
  id: string;
  fromUid: string;
  fromName: string;
  fromHandle: string;
  fromPhotoURL?: string;
  toUid: string;
  toName: string;
  toHandle: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FriendshipRecord {
  id: string;
  userA: string;
  userB: string;
  users: string[];
  userAName: string;
  userAHandle: string;
  userAPhotoURL?: string;
  userBName: string;
  userBHandle: string;
  userBPhotoURL?: string;
  createdAt?: unknown;
}

export interface CarAnalysisResult {
  make: string;
  model: string;
  trim?: string;
  year: number;
  generation?: string;
  color?: string;
  bodyStyle?: string;
  rarityTier: RarityTier;
  confidence?: number;
  engine?: string;
  horsepower?: string;
  torque?: string;
  zeroToHundred?: string;
  topSpeed?: string;
  transmission?: string;
  drivetrain?: string;
  weight?: string;
  countryOfOrigin?: string;
  productionTotalWorld?: string;
  estimatedInCountry?: string;
  rarityNotes?: string;
  redactions: RedactionBox[];
}

export type AppView = 'feed' | 'map' | 'friends' | 'garage';
