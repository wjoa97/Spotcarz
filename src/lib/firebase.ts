import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  writeBatch,
  increment,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  FriendRequestRecord,
  FriendshipRecord,
  SpotComment,
  SpotMediaItem,
  SpotRecord,
  UserPublicProfile,
} from '../types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function sanitizeHandle(raw: string, uidFallback: string): string {
  const cleaned = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 24);
  if (cleaned.length >= 2) return cleaned;
  return `spotter_${uidFallback.slice(0, 6).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`;
}

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
}

export function friendshipIdFor(uidA: string, uidB: string): string {
  return uidA < uidB ? `${uidA}_${uidB}` : `${uidB}_${uidA}`;
}

export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, provider);
}

export async function signInWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email, password);
}

export async function signUpWithEmail(displayName: string, email: string, password: string) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName.trim()) {
    await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 60) });
  }
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // Non-blocking
  }
  return cred;
}

export async function sendPasswordReset(email: string) {
  return sendPasswordResetEmail(auth, email);
}

export async function resendVerificationEmail() {
  if (!auth.currentUser) return;
  return sendEmailVerification(auth.currentUser);
}

export async function signOutUser() {
  return signOut(auth);
}

export async function ensureUserProfile(
  user: User,
  preferredTheme: 'light' | 'dark'
): Promise<UserPublicProfile> {
  const pubRef = doc(db, 'users_public', user.uid);
  const privRef = doc(db, 'users_private', user.uid);

  let existingPub: UserPublicProfile | null = null;
  try {
    const snap = await getDoc(pubRef);
    if (snap.exists()) {
      existingPub = snap.data() as UserPublicProfile;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users_public/${user.uid}`);
  }

  if (!existingPub) {
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Spotter').slice(0, 60);
    const handle = sanitizeHandle(user.email?.split('@')[0] || displayName, user.uid);
    const newPub: Record<string, unknown> = {
      uid: user.uid,
      displayName,
      handle,
      photoURL: (user.photoURL || '').slice(0, 600),
      bio: '',
      homeCity: '',
      spotCount: 0,
      isPublic: true,
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(pubRef, newPub);
      existingPub = {
        uid: user.uid,
        displayName,
        handle,
        photoURL: user.photoURL || '',
        bio: '',
        homeCity: '',
        spotCount: 0,
        isPublic: true,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users_public/${user.uid}`);
    }
  }

  // Ensure strictly isolated private PII doc exists
  try {
    const privSnap = await getDoc(privRef);
    if (!privSnap.exists()) {
      await setDoc(privRef, {
        uid: user.uid,
        email: (user.email || `${user.uid}@users.local`).slice(0, 200),
        themePreference: preferredTheme,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users_private/${user.uid}`);
  }

  return existingPub;
}

export async function updateUserThemePreference(uid: string, theme: 'light' | 'dark') {
  const email = auth.currentUser?.email || `${uid}@users.local`;
  const privRef = doc(db, 'users_private', uid);
  try {
    await updateDoc(privRef, {
      email: email.slice(0, 200),
      themePreference: theme,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking theme sync
  }
}

export async function updatePublicProfile(
  uid: string,
  updates: { displayName: string; handle: string; bio: string; homeCity: string }
): Promise<void> {
  const pubRef = doc(db, 'users_public', uid);
  try {
    await updateDoc(pubRef, {
      displayName: updates.displayName.trim().slice(0, 60),
      handle: sanitizeHandle(updates.handle, uid),
      bio: updates.bio.trim().slice(0, 200),
      homeCity: updates.homeCity.trim().slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users_public/${uid}`);
  }
}

export async function loadSpotsFeed(uid: string, friendUids: string[]): Promise<SpotRecord[]> {
  const results = new Map<string, SpotRecord>();

  // 1. Own spots
  try {
    const ownQ = query(
      collection(db, 'spots'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    const snap = await getDocs(ownQ);
    snap.forEach((d) => {
      results.set(d.id, d.data() as SpotRecord);
    });
  } catch (error) {
    // Fallback without orderBy in case composite index is still building
    try {
      const ownQ = query(collection(db, 'spots'), where('ownerId', '==', uid), limit(60));
      const snap = await getDocs(ownQ);
      snap.forEach((d) => {
        results.set(d.id, d.data() as SpotRecord);
      });
    } catch (inner) {
      handleFirestoreError(inner, OperationType.LIST, 'spots');
    }
    void error;
  }

  // 2. Public spots
  try {
    const pubQ = query(
      collection(db, 'spots'),
      where('visibility', '==', 'public'),
      limit(80)
    );
    const snap = await getDocs(pubQ);
    snap.forEach((d) => {
      results.set(d.id, d.data() as SpotRecord);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'spots');
  }

  // 3. Friends-only spots (capped to first 15 friends to be quota-friendly)
  const friendsToFetch = friendUids.slice(0, 15);
  await Promise.all(
    friendsToFetch.map(async (fUid) => {
      try {
        const fq = query(
          collection(db, 'spots'),
          where('ownerId', '==', fUid),
          where('visibility', '==', 'friends'),
          limit(25)
        );
        const snap = await getDocs(fq);
        snap.forEach((d) => {
          results.set(d.id, d.data() as SpotRecord);
        });
      } catch {
        // Ignore individual friend query errors
      }
    })
  );

  return Array.from(results.values()).sort((a, b) => {
    const ta = new Date(a.spottedAt || 0).getTime();
    const tb = new Date(b.spottedAt || 0).getTime();
    return tb - ta;
  });
}

export async function createSpotWithMedia(
  spot: Omit<SpotRecord, 'likesCount' | 'commentsCount' | 'createdAt' | 'updatedAt' | 'isShowcase' | 'showcaseMedia'>,
  mediaItems: Array<Omit<SpotMediaItem, 'createdAt' | 'spotId' | 'ownerId'>>
): Promise<void> {
  const batch = writeBatch(db);
  const spotRef = doc(db, 'spots', spot.id);

  // Strip undefined values and enforce strict schema limits
  const cleanSpot: Record<string, unknown> = {
    id: spot.id,
    ownerId: spot.ownerId,
    ownerName: spot.ownerName.slice(0, 80),
    ownerHandle: spot.ownerHandle.slice(0, 32),
    ownerPhotoURL: (spot.ownerPhotoURL || '').slice(0, 600),
    visibility: spot.visibility,
    make: spot.make.trim().slice(0, 60),
    model: spot.model.trim().slice(0, 80),
    trim: (spot.trim || '').trim().slice(0, 80),
    year: Math.min(2035, Math.max(1886, Math.round(Number(spot.year) || new Date().getFullYear()))),
    generation: (spot.generation || '').trim().slice(0, 60),
    color: (spot.color || '').trim().slice(0, 50),
    bodyStyle: (spot.bodyStyle || '').trim().slice(0, 40),
    rarityTier: spot.rarityTier,
    engine: (spot.engine || '').trim().slice(0, 120),
    horsepower: (spot.horsepower || '').trim().slice(0, 40),
    torque: (spot.torque || '').trim().slice(0, 40),
    zeroToHundred: (spot.zeroToHundred || '').trim().slice(0, 30),
    topSpeed: (spot.topSpeed || '').trim().slice(0, 40),
    transmission: (spot.transmission || '').trim().slice(0, 60),
    drivetrain: (spot.drivetrain || '').trim().slice(0, 40),
    weight: (spot.weight || '').trim().slice(0, 40),
    countryOfOrigin: (spot.countryOfOrigin || '').trim().slice(0, 60),
    productionTotalWorld: (spot.productionTotalWorld || '').trim().slice(0, 100),
    estimatedInCountry: (spot.estimatedInCountry || '').trim().slice(0, 100),
    rarityNotes: (spot.rarityNotes || '').trim().slice(0, 450),
    notes: (spot.notes || '').trim().slice(0, 500),
    aiIdentified: Boolean(spot.aiIdentified),
    spottedAt: spot.spottedAt.slice(0, 40),
    dateMode: spot.dateMode,
    locationName: spot.locationName.trim().slice(0, 160),
    city: (spot.city || '').trim().slice(0, 80),
    country: (spot.country || '').trim().slice(0, 80),
    countryCode: (spot.countryCode || '').trim().slice(0, 8),
    lat: Number(spot.lat),
    lng: Number(spot.lng),
    coverMediaUrl: spot.coverMediaUrl.slice(0, 600),
    coverMediaType: spot.coverMediaType,
    mediaCount: Math.max(1, Math.min(25, mediaItems.length)),
    likesCount: 0,
    commentsCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(spotRef, cleanSpot);

  mediaItems.forEach((m, idx) => {
    const mRef = doc(db, 'spots', spot.id, 'media', m.id);
    batch.set(mRef, {
      id: m.id,
      spotId: spot.id,
      ownerId: spot.ownerId,
      type: m.type,
      url: m.url.slice(0, 600),
      originalUrl: (m.originalUrl || m.url).slice(0, 600),
      mimeType: (m.mimeType || (m.type === 'video' ? 'video/mp4' : 'image/jpeg')).slice(0, 80),
      caption: (m.caption || '').slice(0, 200),
      order: idx,
      censorStyle: m.censorStyle,
      redactions: m.redactions.slice(0, 40).map((b) => ({
        id: b.id,
        type: b.type,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        label: (b.label || '').slice(0, 40),
        enabled: Boolean(b.enabled),
      })),
      createdAt: serverTimestamp(),
    });
  });

  // Update user spot count
  const pubRef = doc(db, 'users_public', spot.ownerId);
  batch.update(pubRef, {
    spotCount: increment(1),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `spots/${spot.id}`);
  }
}

export async function updateSpotFields(
  spotId: string,
  updates: Partial<SpotRecord>
): Promise<void> {
  const spotRef = doc(db, 'spots', spotId);
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  const strFields: Array<[keyof SpotRecord, number]> = [
    ['make', 60],
    ['model', 80],
    ['trim', 80],
    ['generation', 60],
    ['color', 50],
    ['bodyStyle', 40],
    ['engine', 120],
    ['horsepower', 40],
    ['torque', 40],
    ['zeroToHundred', 30],
    ['topSpeed', 40],
    ['transmission', 60],
    ['drivetrain', 40],
    ['weight', 40],
    ['countryOfOrigin', 60],
    ['productionTotalWorld', 100],
    ['estimatedInCountry', 100],
    ['rarityNotes', 450],
    ['notes', 500],
    ['spottedAt', 40],
    ['locationName', 160],
    ['city', 80],
    ['country', 80],
    ['countryCode', 8],
    ['coverMediaUrl', 600],
  ];
  for (const [k, maxLen] of strFields) {
    if (updates[k] !== undefined) {
      payload[k] = String(updates[k] ?? '').trim().slice(0, maxLen);
    }
  }
  if (updates.year !== undefined) {
    payload.year = Math.min(2035, Math.max(1886, Math.round(Number(updates.year))));
  }
  if (updates.rarityTier !== undefined) payload.rarityTier = updates.rarityTier;
  if (updates.visibility !== undefined) payload.visibility = updates.visibility;
  if (updates.dateMode !== undefined) payload.dateMode = updates.dateMode;
  if (updates.lat !== undefined) payload.lat = Number(updates.lat);
  if (updates.lng !== undefined) payload.lng = Number(updates.lng);
  if (updates.coverMediaType !== undefined) payload.coverMediaType = updates.coverMediaType;

  try {
    await updateDoc(spotRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `spots/${spotId}`);
  }
}

export async function updateSpotMediaRedactions(
  spotId: string,
  mediaId: string,
  newUrl: string,
  censorStyle: SpotMediaItem['censorStyle'],
  redactions: SpotMediaItem['redactions'],
  isCover: boolean
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'spots', spotId, 'media', mediaId), {
    url: newUrl.slice(0, 600),
    censorStyle,
    redactions: redactions.slice(0, 40),
  });
  if (isCover) {
    batch.update(doc(db, 'spots', spotId), {
      coverMediaUrl: newUrl.slice(0, 600),
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `spots/${spotId}/media/${mediaId}`);
  }
}

export async function deleteSpot(spotId: string, ownerId: string): Promise<void> {
  const batch = writeBatch(db);
  try {
    const mediaSnap = await getDocs(collection(db, 'spots', spotId, 'media'));
    mediaSnap.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'spots', spotId));
    batch.update(doc(db, 'users_public', ownerId), {
      spotCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `spots/${spotId}`);
  }
}

export async function loadSpotMedia(spotId: string): Promise<SpotMediaItem[]> {
  try {
    const q = query(collection(db, 'spots', spotId, 'media'), orderBy('order', 'asc'), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SpotMediaItem);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `spots/${spotId}/media`);
  }
}

export async function hasUserLikedSpot(spotId: string, uid: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'spots', spotId, 'likes', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function toggleSpotLike(spotId: string, uid: string, currentlyLiked: boolean): Promise<boolean> {
  const batch = writeBatch(db);
  const likeRef = doc(db, 'spots', spotId, 'likes', uid);
  const spotRef = doc(db, 'spots', spotId);
  if (currentlyLiked) {
    batch.delete(likeRef);
    batch.update(spotRef, { likesCount: increment(-1), updatedAt: serverTimestamp() });
  } else {
    batch.set(likeRef, { userId: uid, spotId, createdAt: serverTimestamp() });
    batch.update(spotRef, { likesCount: increment(1), updatedAt: serverTimestamp() });
  }
  try {
    await batch.commit();
    return !currentlyLiked;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `spots/${spotId}/likes/${uid}`);
  }
}

export async function loadSpotComments(spotId: string): Promise<SpotComment[]> {
  try {
    const q = query(collection(db, 'spots', spotId, 'comments'), orderBy('createdAt', 'asc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SpotComment);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `spots/${spotId}/comments`);
  }
}

export async function addSpotComment(
  spotId: string,
  profile: UserPublicProfile,
  text: string
): Promise<SpotComment> {
  const commentId = makeId('cm');
  const trimmed = text.trim().slice(0, 400);
  const batch = writeBatch(db);
  batch.set(doc(db, 'spots', spotId, 'comments', commentId), {
    id: commentId,
    spotId,
    authorId: profile.uid,
    authorName: profile.displayName.slice(0, 80),
    authorHandle: profile.handle.slice(0, 32),
    authorPhotoURL: (profile.photoURL || '').slice(0, 600),
    text: trimmed,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'spots', spotId), {
    commentsCount: increment(1),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
    return {
      id: commentId,
      spotId,
      authorId: profile.uid,
      authorName: profile.displayName,
      authorHandle: profile.handle,
      authorPhotoURL: profile.photoURL,
      text: trimmed,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `spots/${spotId}/comments/${commentId}`);
  }
}

export async function searchSpotters(term: string, currentUid: string): Promise<UserPublicProfile[]> {
  try {
    const q = query(collection(db, 'users_public'), where('isPublic', '==', true), limit(50));
    const snap = await getDocs(q);
    const needle = term.trim().toLowerCase().replace(/^@/, '');
    return snap.docs
      .map((d) => d.data() as UserPublicProfile)
      .filter((u) => u.uid !== currentUid)
      .filter((u) => {
        if (!needle) return true;
        return (
          u.displayName.toLowerCase().includes(needle) ||
          u.handle.toLowerCase().includes(needle) ||
          (u.homeCity || '').toLowerCase().includes(needle)
        );
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users_public');
  }
}

export async function loadFriendships(uid: string): Promise<FriendshipRecord[]> {
  try {
    const q = query(collection(db, 'friendships'), where('users', 'array-contains', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FriendshipRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'friendships');
  }
}

export async function loadFriendRequests(uid: string): Promise<{
  incoming: FriendRequestRecord[];
  outgoing: FriendRequestRecord[];
}> {
  try {
    const [inSnap, outSnap] = await Promise.all([
      getDocs(query(collection(db, 'friendRequests'), where('toUid', '==', uid), limit(50))),
      getDocs(query(collection(db, 'friendRequests'), where('fromUid', '==', uid), limit(50))),
    ]);
    return {
      incoming: inSnap.docs
        .map((d) => d.data() as FriendRequestRecord)
        .filter((r) => r.status === 'pending'),
      outgoing: outSnap.docs
        .map((d) => d.data() as FriendRequestRecord)
        .filter((r) => r.status === 'pending'),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'friendRequests');
  }
}

export async function sendFriendRequest(
  fromProfile: UserPublicProfile,
  toProfile: UserPublicProfile
): Promise<void> {
  const reqId = `${fromProfile.uid}_${toProfile.uid}`;
  try {
    await setDoc(doc(db, 'friendRequests', reqId), {
      id: reqId,
      fromUid: fromProfile.uid,
      fromName: fromProfile.displayName.slice(0, 80),
      fromHandle: fromProfile.handle.slice(0, 32),
      fromPhotoURL: (fromProfile.photoURL || '').slice(0, 600),
      toUid: toProfile.uid,
      toName: toProfile.displayName.slice(0, 80),
      toHandle: toProfile.handle.slice(0, 32),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `friendRequests/${reqId}`);
  }
}

export async function acceptFriendRequest(
  req: FriendRequestRecord,
  myProfile: UserPublicProfile
): Promise<void> {
  const sorted = req.fromUid < myProfile.uid;
  const userA = sorted ? req.fromUid : myProfile.uid;
  const userB = sorted ? myProfile.uid : req.fromUid;
  const fId = `${userA}_${userB}`;

  const batch = writeBatch(db);
  batch.update(doc(db, 'friendRequests', req.id), {
    status: 'accepted',
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'friendships', fId), {
    id: fId,
    userA,
    userB,
    users: [userA, userB],
    userAName: (sorted ? req.fromName : myProfile.displayName).slice(0, 80),
    userAHandle: (sorted ? req.fromHandle : myProfile.handle).slice(0, 32),
    userAPhotoURL: ((sorted ? req.fromPhotoURL : myProfile.photoURL) || '').slice(0, 600),
    userBName: (sorted ? myProfile.displayName : req.fromName).slice(0, 80),
    userBHandle: (sorted ? myProfile.handle : req.fromHandle).slice(0, 32),
    userBPhotoURL: ((sorted ? myProfile.photoURL : req.fromPhotoURL) || '').slice(0, 600),
    createdAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `friendships/${fId}`);
  }
}

export async function rejectFriendRequest(reqId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'friendRequests', reqId), {
      status: 'rejected',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `friendRequests/${reqId}`);
  }
}

export async function removeFriendship(friendshipId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'friendships', friendshipId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `friendships/${friendshipId}`);
  }
}
