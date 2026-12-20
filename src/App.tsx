import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  Camera,
  Heart,
  Home,
  Map as MapIcon,
  MapPin,
  MessageSquare,
  Search,
  User,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  auth,
  createSpotWithMedia,
  ensureUserProfile,
  loadFriendRequests,
  loadFriendships,
  loadSpotsFeed,
  resendVerificationEmail,
  signOutUser,
  updateUserThemePreference,
} from './lib/firebase';
import {
  clearLocalSpots,
  loadLocalProfile,
  loadLocalSpotMedia,
  loadLocalSpots,
  toggleLocalLike,
} from './lib/localStore';
import { RARITY_LABELS_ES, SHOWCASE_SPOTS } from './lib/showcase';
import type {
  AppView,
  FriendRequestRecord,
  FriendshipRecord,
  RarityTier,
  SpotRecord,
  UserPublicProfile,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { WorldMapView } from './components/WorldMapView';
import { FriendsView } from './components/FriendsView';
import { GarageView } from './components/GarageView';
import { NewSpotModal } from './components/NewSpotModal';
import { SpotDetailModal } from './components/SpotDetailModal';
import { AuthSheet } from './components/AuthSheet';

function formatRelativeSpotDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
}

function AppInner() {
  const [view, setView] = useState<AppView>('feed');
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('apexspot_theme');
      if (saved === 'light') return false;
      if (saved === 'dark') return true;
      return true;
    } catch {
      return true;
    }
  });

  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [cloudProfile, setCloudProfile] = useState<UserPublicProfile | null>(null);
  const [localProfile, setLocalProfile] = useState<UserPublicProfile>(() => loadLocalProfile());
  const [localSpots, setLocalSpots] = useState<SpotRecord[]>(() => loadLocalSpots());
  const [cloudSpots, setCloudSpots] = useState<SpotRecord[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);

  const [authError, setAuthError] = useState<string | null>(null);
  const [authSheetOpen, setAuthSheetOpen] = useState(false);

  const [friendships, setFriendships] = useState<FriendshipRecord[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequestRecord[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequestRecord[]>([]);

  const [feedScope, setFeedScope] = useState<'all' | 'mine' | 'friends'>('all');
  const [rarityFilter, setRarityFilter] = useState<'all' | RarityTier>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  const [newSpotOpen, setNewSpotOpen] = useState(false);
  const [selectedSpot, setSelectedSpot] = useState<SpotRecord | null>(null);

  const isCloudVerified = Boolean(fbUser && fbUser.emailVerified && cloudProfile);
  const saveMode: 'local' | 'cloud' = isCloudVerified ? 'cloud' : 'local';
  const activeProfile: UserPublicProfile = isCloudVerified && cloudProfile ? cloudProfile : localProfile;

  // Sync Tailwind v4 dark class & localStorage
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('apexspot_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  const toggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      if (isCloudVerified && cloudProfile) {
        void updateUserThemePreference(cloudProfile.uid, next ? 'dark' : 'light');
      }
      return next;
    });
  }, [isCloudVerified, cloudProfile]);

  const refreshLocal = useCallback(() => {
    setLocalProfile(loadLocalProfile());
    setLocalSpots(loadLocalSpots());
  }, []);

  const refreshSocialAndSpots = useCallback(async (uid: string) => {
    try {
      const [fList, reqs] = await Promise.all([
        loadFriendships(uid),
        loadFriendRequests(uid),
      ]);
      setFriendships(fList);
      setIncomingRequests(reqs.incoming);
      setOutgoingRequests(reqs.outgoing);
      const friendUids = fList.map((f) => (f.userA === uid ? f.userB : f.userA));
      const fetchedSpots = await loadSpotsFeed(uid, friendUids);
      setCloudSpots(fetchedSpots);
    } catch (err) {
      console.error('Error loading user data:', err);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFbUser(user);
      if (!user) {
        setCloudProfile(null);
        setCloudSpots([]);
        setFriendships([]);
        setIncomingRequests([]);
        setOutgoingRequests([]);
        return;
      }
      if (!user.emailVerified) {
        // Unverified email/password user: operate safely in local mode until verified
        setCloudProfile(null);
        return;
      }
      try {
        setAuthError(null);
        const p = await ensureUserProfile(user, isDark ? 'dark' : 'light');
        setCloudProfile(p);
        await refreshSocialAndSpots(user.uid);
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'No se pudo cargar tu perfil.');
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleReloadAuthUser = async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    const refreshed = auth.currentUser;
    setFbUser(refreshed);
    if (refreshed.emailVerified) {
      const p = await ensureUserProfile(refreshed, isDark ? 'dark' : 'light');
      setCloudProfile(p);
      await refreshSocialAndSpots(refreshed.uid);
    }
  };

  const handleSyncLocalToCloud = async () => {
    if (!isCloudVerified || !cloudProfile) return;
    const toSync = loadLocalSpots();
    if (toSync.length === 0) return;
    setIsSyncing(true);
    try {
      for (const s of toSync) {
        const media = loadLocalSpotMedia(s.id);
        await createSpotWithMedia(
          {
            ...s,
            ownerId: cloudProfile.uid,
            ownerName: cloudProfile.displayName,
            ownerHandle: cloudProfile.handle,
            ownerPhotoURL: cloudProfile.photoURL || '',
          },
          (media.length > 0
            ? media
            : [
                {
                  id: `md_${s.id}`,
                  type: s.coverMediaType,
                  url: s.coverMediaUrl,
                  originalUrl: s.coverMediaUrl,
                  mimeType: s.coverMediaType === 'video' ? 'video/mp4' : 'image/jpeg',
                  caption: '',
                  order: 0,
                  censorStyle: 'blur' as const,
                  redactions: [],
                },
              ]
          ).map((m, idx) => ({
            id: m.id,
            type: m.type,
            url: m.url,
            originalUrl: m.originalUrl || m.url,
            mimeType: m.mimeType,
            caption: m.caption,
            order: idx,
            censorStyle: m.censorStyle,
            redactions: m.redactions,
          }))
        );
      }
      clearLocalSpots();
      refreshLocal();
      await refreshSocialAndSpots(cloudProfile.uid);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Error al sincronizar spots locales.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    setView('feed');
  };

  const handleSpotMutation = () => {
    refreshLocal();
    if (isCloudVerified && cloudProfile) {
      void refreshSocialAndSpots(cloudProfile.uid);
    }
  };

  const friendUidSet = useMemo(() => {
    if (!cloudProfile) return new Set<string>();
    return new Set(friendships.map((f) => (f.userA === cloudProfile.uid ? f.userB : f.userA)));
  }, [friendships, cloudProfile]);

  const combinedSpots = useMemo(() => {
    const all = [...localSpots, ...cloudSpots];
    if (all.length === 0) return SHOWCASE_SPOTS;
    return all.sort(
      (a, b) => new Date(b.spottedAt || 0).getTime() - new Date(a.spottedAt || 0).getTime()
    );
  }, [localSpots, cloudSpots]);

  const usingShowcaseOnly = localSpots.length === 0 && cloudSpots.length === 0;

  const filteredFeedSpots = useMemo(() => {
    const needle = searchTerm.trim().toLowerCase();
    return combinedSpots.filter((s) => {
      if (!usingShowcaseOnly) {
        if (feedScope === 'mine' && s.ownerId !== activeProfile.uid && !s.isLocal) return false;
        if (feedScope === 'friends' && !friendUidSet.has(s.ownerId)) return false;
      }
      if (rarityFilter !== 'all' && s.rarityTier !== rarityFilter) return false;
      if (needle) {
        const hay = `${s.make} ${s.model} ${s.trim || ''} ${s.city || ''} ${s.country || ''} ${s.locationName} ${s.ownerHandle}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [combinedSpots, usingShowcaseOnly, feedScope, activeProfile.uid, friendUidSet, rarityFilter, searchTerm]);

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#F4F5F7] dark:bg-[#050608] text-[#111318] dark:text-[#F4F5F7] transition-colors">

      {/* DESKTOP TOP BAR (strict 3-zone contract) */}
      <header className="hidden md:flex sticky top-0 z-30 h-16 items-center justify-between gap-8 px-6 lg:px-10 bg-white/95 dark:bg-[#090A0D]/95 backdrop-blur-md border-b border-zinc-200 dark:border-zinc-800/80">
        <button
          type="button"
          onClick={() => setView('feed')}
          className="font-display text-2xl font-black italic tracking-tight text-zinc-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          Spot<span className="text-[#DC2626]">carz</span>
        </button>

        <nav className="flex items-center gap-7 text-sm font-medium">
          {(
            [
              { id: 'feed', label: 'Feed' },
              { id: 'map', label: 'Mapa' },
              {
                id: 'friends',
                label: incomingRequests.length > 0 ? `Amigos (${incomingRequests.length})` : 'Amigos',
              },
              { id: 'garage', label: 'Garaje' },
            ] as Array<{ id: AppView; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer py-1 border-b-2 ${
                view === item.id
                  ? 'border-[#DC2626] text-zinc-900 dark:text-white'
                  : 'border-transparent text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <button
          type="button"
          onClick={() => setNewSpotOpen(true)}
          className="px-4 py-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
        >
          Nuevo spot
        </button>
      </header>

      {/* MOBILE NATIVE APP TOP BAR (ultra-clean CarSpotterGT header: no theme icon, no local badge) */}
      <header className="flex md:hidden sticky top-0 z-30 h-[52px] pt-safe items-center justify-between px-4 bg-white/95 dark:bg-[#050608]/95 backdrop-blur-xl border-b border-zinc-200/70 dark:border-zinc-900">
        {mobileSearchOpen ? (
          <div className="flex-1 flex items-center gap-2">
            <Search className="w-4 h-4 text-zinc-400 shrink-0" />
            <input
              autoFocus
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar modelo, marca o ciudad..."
              className="flex-1 bg-transparent text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setMobileSearchOpen(false);
              }}
              aria-label="Cerrar búsqueda"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center text-zinc-500"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setView('feed')}
              className="font-display text-[22px] font-black italic tracking-tight text-zinc-900 dark:text-white whitespace-nowrap shrink-0"
            >
              Spot<span className="text-[#DC2626]">carz</span>
            </button>

            <div className="flex items-center gap-1">
              {view === 'feed' && (
                <button
                  type="button"
                  onClick={() => setMobileSearchOpen(true)}
                  aria-label="Buscar"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full text-zinc-700 dark:text-zinc-200 active:scale-95 transition-transform"
                >
                  <Search className="w-5 h-5" />
                </button>
              )}
              {!isCloudVerified && (
                <button
                  type="button"
                  onClick={() => setAuthSheetOpen(true)}
                  className="px-3 h-8 rounded-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-900 dark:text-white active:scale-95 transition-transform"
                >
                  Entrar
                </button>
              )}
            </div>
          </>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {authError && (
          <div className="max-w-7xl mx-auto px-4 pt-3">
            <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-2.5 text-xs text-red-800 dark:text-red-200 flex items-center justify-between gap-2">
              <span>{authError}</span>
              <button type="button" onClick={() => setAuthError(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* FEED VIEW */}
        {view === 'feed' && (
          <div className="md:max-w-7xl md:mx-auto md:px-6 lg:px-10 md:py-7 pb-24 md:space-y-6">
            {/* Horizontal Native Filter Strip (Mobile + Compact Desktop Toolbar) */}
            <div className="bg-white dark:bg-[#050608] md:bg-transparent md:dark:bg-transparent border-b border-zinc-200/70 dark:border-zinc-900 md:border-none">
              {/* MOBILE Horizontal scrollable chip bar */}
              <div className="flex md:hidden items-center gap-2 overflow-x-auto px-4 py-3 no-scrollbar">
                {(
                  [
                    { id: 'all', label: 'Todos' },
                    { id: 'mine', label: 'Míos' },
                    ...(isCloudVerified ? [{ id: 'friends', label: 'Amigos' }] : []),
                  ] as Array<{ id: 'all' | 'mine' | 'friends'; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setFeedScope(opt.id);
                      setRarityFilter('all');
                    }}
                    className={`px-3.5 h-8 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors active:scale-95 ${
                      feedScope === opt.id && rarityFilter === 'all'
                        ? 'bg-zinc-900 dark:bg-white text-white dark:text-black'
                        : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                <div className="w-px h-5 bg-zinc-200 dark:bg-zinc-800 shrink-0" />
                {(['Hypercar', 'Limited', 'Exotic', 'GT', 'Classic'] as RarityTier[]).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setRarityFilter((r) => (r === tier ? 'all' : tier))}
                    className={`px-3.5 h-8 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors active:scale-95 ${
                      rarityFilter === tier
                        ? 'bg-[#DC2626] text-white'
                        : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    {RARITY_LABELS_ES[tier]}
                  </button>
                ))}
              </div>

              {/* DESKTOP Toolbar */}
              <div className="hidden md:flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-200/70 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                    {(
                      [
                        { id: 'all', label: 'Todos' },
                        { id: 'mine', label: 'Mis spots' },
                        { id: 'friends', label: 'Amigos' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setFeedScope(opt.id)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          feedScope === opt.id
                            ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                            : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <select
                    value={rarityFilter}
                    onChange={(e) => setRarityFilter(e.target.value as 'all' | RarityTier)}
                    aria-label="Filtrar por categoría"
                    className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12141A] text-xs font-medium text-zinc-900 dark:text-zinc-100"
                  >
                    <option value="all">Todas las categorías</option>
                    {Object.entries(RARITY_LABELS_ES).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative w-64">
                    <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Buscar modelo o ciudad..."
                      className="w-full h-9 pl-9 pr-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12141A] text-xs text-zinc-900 dark:text-white"
                    />
                  </div>
                  {!isCloudVerified ? (
                    <button
                      type="button"
                      onClick={() => setAuthSheetOpen(true)}
                      className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12141A] text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Iniciar sesión
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setView('garage')}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12141A] text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      @{cloudProfile?.handle}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {usingShowcaseOnly && (
              <div className="px-4 py-2.5 md:px-0 md:py-0 flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                <span>Spots destacados · Pulsa la cámara para subir el tuyo</span>
                <button
                  type="button"
                  onClick={() => setNewSpotOpen(true)}
                  className="inline-flex items-center gap-1 font-semibold text-[#DC2626] shrink-0"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Capturar
                </button>
              </div>
            )}

            {/* FEED CARDS: Native full-bleed IG/GT-Spotters stream on mobile, 3-col editorial grid on desktop */}
            {filteredFeedSpots.length === 0 ? (
              <div className="px-6 py-16 text-center space-y-2">
                <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                  No hay spots en este filtro
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Prueba otra categoría o pulsa + para añadir tu primer coche.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-3 md:grid md:grid-cols-2 lg:grid-cols-3 md:gap-6">
                {filteredFeedSpots.map((spot) => (
                  <article
                    key={spot.id}
                    className="bg-white dark:bg-[#0B0C0F] md:dark:bg-[#12141A] border-y md:border border-zinc-200/80 dark:border-zinc-900 md:dark:border-zinc-800 md:rounded-2xl overflow-hidden flex flex-col"
                  >
                    {/* Mobile Native Card Author Bar */}
                    <div className="flex md:hidden items-center justify-between px-3.5 py-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {spot.ownerPhotoURL ? (
                          <img
                            src={spot.ownerPhotoURL}
                            alt={spot.ownerName}
                            referrerPolicy="no-referrer"
                            className="w-8 h-8 rounded-full object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center text-xs font-bold shrink-0">
                            {spot.ownerName.slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0 leading-tight">
                          <div className="text-xs font-bold text-zinc-900 dark:text-white truncate">
                            @{spot.ownerHandle}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1 truncate">
                            <MapPin className="w-3 h-3 shrink-0 text-[#DC2626]" />
                            <span className="truncate">{spot.city || spot.country || spot.locationName}</span>
                          </div>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono-data text-zinc-400 shrink-0 ml-2">
                        {formatRelativeSpotDate(spot.spottedAt)}
                      </span>
                    </div>

                    {/* Full-bleed Media on Mobile (CarSpotterGT bottom overlay) / 4:3 on Desktop */}
                    <div
                      onClick={() => setSelectedSpot(spot)}
                      className="relative aspect-[4/3] w-full overflow-hidden bg-zinc-950 cursor-pointer active:opacity-95"
                    >
                      {spot.coverMediaType === 'video' ? (
                        <video
                          src={spot.coverMediaUrl}
                          muted
                          playsInline
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <img
                          src={spot.coverMediaUrl}
                          alt={`${spot.make} ${spot.model}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover md:hover:scale-[1.03] md:transition-transform md:duration-300"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
                      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                        {spot.coverMediaType === 'video' && (
                          <span className="px-2 py-0.5 rounded bg-black/70 text-white text-[10px] font-semibold inline-flex items-center gap-1">
                            <Video className="w-3 h-3" />
                            Vídeo
                          </span>
                        )}
                        {spot.mediaCount > 1 && (
                          <span className="px-2 py-0.5 rounded bg-black/70 text-white text-[10px] font-mono-data font-semibold">
                            1/{spot.mediaCount}
                          </span>
                        )}
                      </div>
                      {/* CarSpotterGT-style model & specs overlay on mobile photo */}
                      <div className="md:hidden absolute bottom-3 left-3.5 right-3.5 text-white">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-200/90">
                          {RARITY_LABELS_ES[spot.rarityTier]} · {spot.year}
                        </div>
                        <h3 className="font-display text-lg font-extrabold leading-tight tracking-tight truncate">
                          {spot.make} {spot.model}
                        </h3>
                      </div>
                      <div className="hidden md:flex absolute bottom-3 left-3.5 right-3.5 items-center justify-between text-white text-xs">
                        <span className="truncate font-medium">
                          {spot.city || spot.country || spot.locationName}
                        </span>
                      </div>
                    </div>

                    {/* Native Mobile Action Bar + Compact Caption */}
                    <div className="px-3.5 py-2.5 md:p-4 flex-1 flex flex-col justify-between gap-2">
                      <div className="flex md:hidden items-center justify-between">
                        <div className="flex items-center gap-4">
                          <button
                            type="button"
                            onClick={() => {
                              if (spot.isLocal) {
                                toggleLocalLike(spot.id);
                                refreshLocal();
                              } else {
                                setSelectedSpot(spot);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 text-zinc-800 dark:text-zinc-200 active:scale-90 transition-transform"
                          >
                            <Heart className="w-5 h-5" />
                            <span className="text-xs font-semibold tabular-nums">
                              {spot.likesCount}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedSpot(spot)}
                            className="inline-flex items-center gap-1.5 text-zinc-800 dark:text-zinc-200 active:scale-90 transition-transform"
                          >
                            <MessageSquare className="w-5 h-5" />
                            <span className="text-xs font-semibold tabular-nums">
                              {spot.commentsCount}
                            </span>
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedSpot(spot)}
                          className="text-xs font-semibold text-[#DC2626]"
                        >
                          Ver ficha
                        </button>
                      </div>

                      {(spot.horsepower || spot.productionTotalWorld) && (
                        <div
                          onClick={() => setSelectedSpot(spot)}
                          className="md:hidden text-xs text-zinc-600 dark:text-zinc-400 font-mono-data truncate cursor-pointer"
                        >
                          {spot.horsepower}
                          {spot.horsepower && spot.productionTotalWorld && ' · '}
                          {spot.productionTotalWorld}
                        </div>
                      )}

                      {/* Desktop Title Block */}
                      <div onClick={() => setSelectedSpot(spot)} className="hidden md:block cursor-pointer space-y-0.5">
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {RARITY_LABELS_ES[spot.rarityTier]} · {spot.year}
                        </div>
                        <h3 className="font-display text-lg font-bold text-zinc-900 dark:text-white leading-snug truncate">
                          {spot.make} {spot.model}
                        </h3>
                        {(spot.horsepower || spot.productionTotalWorld) && (
                          <div className="text-xs text-zinc-600 dark:text-zinc-300 font-mono-data truncate">
                            {spot.horsepower}
                            {spot.horsepower && spot.productionTotalWorld && ' · '}
                            {spot.productionTotalWorld}
                          </div>
                        )}
                      </div>

                      {/* Desktop Footer */}
                      <div className="hidden md:flex items-center justify-between pt-2.5 border-t border-zinc-100 dark:border-zinc-800/80 text-xs text-zinc-500 dark:text-zinc-400">
                        <span className="font-mono-data truncate">
                          @{spot.ownerHandle}
                        </span>
                        {!spot.isShowcase && (
                          <span className="inline-flex items-center gap-1 tabular-nums shrink-0">
                            <Heart className="w-3.5 h-3.5" />
                            {spot.likesCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* WORLD MAP VIEW */}
        {view === 'map' && (
          <WorldMapView
            spots={combinedSpots}
            currentUid={activeProfile.uid}
            friendUids={friendUidSet}
            isDark={isDark}
            onSelectSpot={setSelectedSpot}
          />
        )}

        {/* FRIENDS VIEW */}
        {view === 'friends' && (
          <FriendsView
            profile={isCloudVerified ? cloudProfile : null}
            friendships={friendships}
            incomingRequests={incomingRequests}
            outgoingRequests={outgoingRequests}
            onRefresh={() =>
              isCloudVerified && cloudProfile
                ? refreshSocialAndSpots(cloudProfile.uid)
                : Promise.resolve()
            }
            onSignIn={() => setAuthSheetOpen(true)}
          />
        )}

        {/* GARAGE / PROFILE VIEW */}
        {view === 'garage' && (
          <GarageView
            profile={activeProfile}
            authMode={saveMode}
            emailVerified={Boolean(fbUser?.emailVerified)}
            hasFirebaseUser={Boolean(fbUser)}
            spots={combinedSpots}
            localSpotCount={localSpots.length}
            friendsCount={friendships.length}
            isDark={isDark}
            isSyncing={isSyncing}
            onToggleTheme={toggleTheme}
            onSelectSpot={setSelectedSpot}
            onNewSpot={() => setNewSpotOpen(true)}
            onOpenAuth={() => setAuthSheetOpen(true)}
            onSignOut={() => void handleSignOut()}
            onSyncLocalToCloud={handleSyncLocalToCloud}
            onResendVerification={() => resendVerificationEmail()}
            onReloadAuthUser={handleReloadAuthUser}
            onProfileUpdated={(next) => {
              if (saveMode === 'local') setLocalProfile(next);
              else setCloudProfile(next);
            }}
          />
        )}
      </main>

      {/* MOBILE NATIVE BOTTOM TAB BAR */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-16 pb-safe bg-white/95 dark:bg-[#090A0D]/95 backdrop-blur-xl border-t border-zinc-200/80 dark:border-zinc-900 grid grid-cols-5 items-center">
        <button
          type="button"
          onClick={() => setView('feed')}
          className={`flex flex-col items-center justify-center min-h-[48px] text-[10px] font-semibold active:scale-95 transition-transform ${
            view === 'feed' ? 'text-[#DC2626]' : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Home className={`w-5 h-5 mb-0.5 ${view === 'feed' ? 'stroke-[2.5]' : ''}`} />
          Inicio
        </button>

        <button
          type="button"
          onClick={() => setView('map')}
          className={`flex flex-col items-center justify-center min-h-[48px] text-[10px] font-semibold active:scale-95 transition-transform ${
            view === 'map' ? 'text-[#DC2626]' : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <MapIcon className={`w-5 h-5 mb-0.5 ${view === 'map' ? 'stroke-[2.5]' : ''}`} />
          Mapa
        </button>

        <div className="flex items-center justify-center -mt-4">
          <button
            type="button"
            onClick={() => setNewSpotOpen(true)}
            aria-label="Nuevo spot"
            className="w-14 h-14 rounded-2xl bg-[#DC2626] text-white shadow-lg shadow-red-600/35 ring-4 ring-white dark:ring-[#050608] flex items-center justify-center active:scale-90 transition-transform"
          >
            <Camera className="w-6 h-6 stroke-[2.2]" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setView('friends')}
          className={`relative flex flex-col items-center justify-center min-h-[48px] text-[10px] font-semibold active:scale-95 transition-transform ${
            view === 'friends' ? 'text-[#DC2626]' : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Users className={`w-5 h-5 mb-0.5 ${view === 'friends' ? 'stroke-[2.5]' : ''}`} />
          Amigos
          {incomingRequests.length > 0 && (
            <span className="absolute top-2 right-4 w-2 h-2 rounded-full bg-[#DC2626]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setView('garage')}
          className={`flex flex-col items-center justify-center min-h-[48px] text-[10px] font-semibold active:scale-95 transition-transform ${
            view === 'garage' ? 'text-[#DC2626]' : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <User className={`w-5 h-5 mb-0.5 ${view === 'garage' ? 'stroke-[2.5]' : ''}`} />
          Garaje
        </button>
      </nav>

      {/* Auth Sheet (Google / Manual Email & Password / Local Mode) */}
      <AuthSheet
        open={authSheetOpen}
        onClose={() => setAuthSheetOpen(false)}
        onUseLocal={() => {
          setAuthSheetOpen(false);
        }}
        onAuthSuccess={() => {
          // Firebase onAuthStateChanged refreshes everything
        }}
      />

      {/* New Spot Upload Modal (works in BOTH Local and Cloud mode!) */}
      <NewSpotModal
        open={newSpotOpen}
        onClose={() => setNewSpotOpen(false)}
        profile={activeProfile}
        saveMode={saveMode}
        isDark={isDark}
        onSpotCreated={handleSpotMutation}
      />

      {/* Spot Detail Monograph Modal */}
      <SpotDetailModal
        spot={selectedSpot}
        profile={activeProfile}
        onClose={() => setSelectedSpot(null)}
        onUpdated={handleSpotMutation}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppInner />
    </ErrorBoundary>
  );
}
