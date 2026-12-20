import React, { useMemo, useState } from 'react';
import {
  Check,
  CloudUpload,
  Edit3,
  Loader2,
  LogIn,
  LogOut,
  MailWarning,
  Moon,
  Plus,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import type { SpotRecord, UserPublicProfile } from '../types';
import { updatePublicProfile } from '../lib/firebase';
import { saveLocalProfile } from '../lib/localStore';
import { RARITY_LABELS_ES } from '../lib/showcase';

interface GarageViewProps {
  profile: UserPublicProfile;
  authMode: 'local' | 'cloud';
  emailVerified: boolean;
  hasFirebaseUser: boolean;
  spots: SpotRecord[];
  localSpotCount: number;
  friendsCount: number;
  isDark: boolean;
  isSyncing: boolean;
  onToggleTheme: () => void;
  onSelectSpot: (spot: SpotRecord) => void;
  onNewSpot: () => void;
  onOpenAuth: () => void;
  onSignOut: () => void;
  onSyncLocalToCloud: () => Promise<void>;
  onResendVerification: () => Promise<void>;
  onReloadAuthUser: () => Promise<void>;
  onProfileUpdated: (next: UserPublicProfile) => void;
}

export function GarageView({
  profile,
  authMode,
  emailVerified,
  hasFirebaseUser,
  spots,
  localSpotCount,
  friendsCount,
  isDark,
  isSyncing,
  onToggleTheme,
  onSelectSpot,
  onNewSpot,
  onOpenAuth,
  onSignOut,
  onSyncLocalToCloud,
  onResendVerification,
  onReloadAuthUser,
  onProfileUpdated,
}: GarageViewProps) {
  const [editing, setEditing] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [handle, setHandle] = useState(profile.handle);
  const [bio, setBio] = useState(profile.bio || '');
  const [homeCity, setHomeCity] = useState(profile.homeCity || '');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<'all' | 'rare'>('all');

  const mySpots = useMemo(
    () => spots.filter((s) => !s.isShowcase && (s.ownerId === profile.uid || s.isLocal)),
    [spots, profile.uid]
  );

  const visibleSpots = useMemo(() => {
    if (tab === 'rare') {
      return mySpots.filter((s) => ['Hypercar', 'Limited', 'Exotic'].includes(s.rarityTier));
    }
    return mySpots;
  }, [mySpots, tab]);

  const countriesCount = useMemo(() => {
    const set = new Set<string>();
    mySpots.forEach((s) => {
      if (s.country) set.add(s.country);
    });
    return set.size;
  }, [mySpots]);

  const exoticCount = useMemo(
    () => mySpots.filter((s) => ['Hypercar', 'Limited', 'Exotic'].includes(s.rarityTier)).length,
    [mySpots]
  );

  const startEdit = () => {
    setDisplayName(profile.displayName);
    setHandle(profile.handle);
    setBio(profile.bio || '');
    setHomeCity(profile.homeCity || '');
    setEditing(true);
  };

  const handleSaveProfile = async () => {
    setSaving(true);
    try {
      if (authMode === 'local') {
        const updated = saveLocalProfile({ displayName, handle, bio, homeCity });
        onProfileUpdated(updated);
      } else {
        await updatePublicProfile(profile.uid, { displayName, handle, bio, homeCity });
        onProfileUpdated({
          ...profile,
          displayName: displayName.trim() || profile.displayName,
          handle: handle.toLowerCase().replace(/[^a-z0-9_]/g, '_') || profile.handle,
          bio: bio.trim(),
          homeCity: homeCity.trim(),
        });
      }
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-28 space-y-5">
      {/* Verification or Sync prompt only when genuinely relevant */}
      {hasFirebaseUser && !emailVerified && (
        <div className="rounded-2xl border border-amber-200/70 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/25 p-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-bold text-zinc-900 dark:text-white">
              Confirma tu correo electrónico
            </div>
            <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
              Verifica tu bandeja de entrada para activar amigos y sincronización.
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                void onResendVerification().then(() => setNotice('Enlace reenviado.'));
              }}
              className="p-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300"
              aria-label="Reenviar correo"
            >
              <MailWarning className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void onReloadAuthUser()}
              className="px-3 h-8 rounded-xl bg-[#DC2626] text-white text-xs font-semibold"
            >
              Ya verifiqué
            </button>
          </div>
        </div>
      )}

      {authMode === 'cloud' && localSpotCount > 0 && (
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0D0F14] p-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-bold text-zinc-900 dark:text-white tabular-nums">
              {localSpotCount} {localSpotCount === 1 ? 'spot pendiente' : 'spots pendientes'} de subir a tu cuenta
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Guárdalos en la nube para verlos desde cualquier dispositivo.
            </p>
          </div>
          <button
            type="button"
            disabled={isSyncing}
            onClick={() => void onSyncLocalToCloud()}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-[#DC2626] text-white text-xs font-semibold shrink-0 disabled:opacity-60"
          >
            {isSyncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CloudUpload className="w-3.5 h-3.5" />}
            Subir
          </button>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2 text-xs text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {/* CarSpotterGT-style Profile Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          {profile.photoURL ? (
            <img
              src={profile.photoURL}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              className="w-[72px] h-[72px] rounded-full object-cover ring-2 ring-[#DC2626]/40 shrink-0"
            />
          ) : (
            <div className="w-[72px] h-[72px] rounded-full bg-zinc-200 dark:bg-zinc-900 ring-2 ring-[#DC2626]/40 flex items-center justify-center font-display text-2xl font-extrabold shrink-0">
              {profile.displayName.slice(0, 1).toUpperCase()}
            </div>
          )}

          <div className="min-w-0 space-y-0.5">
            <h1 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-zinc-900 dark:text-white truncate">
              {profile.displayName}
            </h1>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono-data truncate">
              @{profile.handle}
              {profile.homeCity && ` · ${profile.homeCity}`}
            </div>
            {profile.bio && (
              <p className="text-xs text-zinc-600 dark:text-zinc-300 pt-0.5 line-clamp-2">
                {profile.bio}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label="Ajustes"
          className="min-w-[40px] min-h-[40px] rounded-full border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0D0F14] flex items-center justify-center text-zinc-700 dark:text-zinc-300 active:scale-95 transition-transform shrink-0"
        >
          <Settings className="w-5 h-5" />
        </button>
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-4 gap-2 py-3.5 rounded-2xl bg-white dark:bg-[#0D0F14] border border-zinc-200/80 dark:border-zinc-800/80 text-center">
        {[
          { label: 'Spots', value: mySpots.length },
          { label: 'Exóticos', value: exoticCount },
          { label: 'Países', value: countriesCount },
          { label: 'Amigos', value: friendsCount },
        ].map((stat) => (
          <div key={stat.label}>
            <div className="font-display text-xl sm:text-2xl font-extrabold text-zinc-900 dark:text-white tabular-nums">
              {stat.value}
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium">
              {stat.label}
            </div>
          </div>
        ))}
      </div>

      {/* Compact Action Strip */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={startEdit}
          className="h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-zinc-200/80 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-900 dark:text-white active:scale-[0.98] transition-transform"
        >
          <Edit3 className="w-3.5 h-3.5" />
          Editar perfil
        </button>
        {authMode === 'cloud' ? (
          <button
            type="button"
            onClick={onNewSpot}
            className="h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#DC2626] text-white text-xs font-semibold active:scale-[0.98] transition-transform"
          >
            <Plus className="w-4 h-4" />
            Nuevo spot
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#DC2626] text-white text-xs font-semibold active:scale-[0.98] transition-transform"
          >
            <LogIn className="w-3.5 h-3.5" />
            Iniciar sesión
          </button>
        )}
      </div>

      {/* Inline Profile Editor */}
      {editing && (
        <div className="p-4 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0D0F14] space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="text-xs font-medium text-zinc-500 space-y-1">
              Nombre
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={60}
                className="w-full h-11 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm text-zinc-900 dark:text-white"
              />
            </label>
            <label className="text-xs font-medium text-zinc-500 space-y-1">
              Usuario (@handle)
              <input
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                maxLength={32}
                className="w-full h-11 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm text-zinc-900 dark:text-white font-mono-data"
              />
            </label>
            <label className="text-xs font-medium text-zinc-500 space-y-1">
              Ciudad base
              <input
                value={homeCity}
                onChange={(e) => setHomeCity(e.target.value)}
                placeholder="Madrid, España"
                maxLength={80}
                className="w-full h-11 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm text-zinc-900 dark:text-white"
              />
            </label>
          </div>
          <label className="block text-xs font-medium text-zinc-500 space-y-1">
            Bio
            <input
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Cazando V12 y clásicos por Europa..."
              maxLength={200}
              className="w-full h-11 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-transparent text-sm text-zinc-900 dark:text-white"
            />
          </label>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="px-4 h-10 rounded-xl text-xs font-medium border border-zinc-200 dark:border-zinc-700"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveProfile()}
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-[#DC2626] text-white text-xs font-semibold"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        </div>
      )}

      {/* Garage Collection Tabs */}
      <div className="space-y-3">
        <div className="grid grid-cols-2 border-b border-zinc-200 dark:border-zinc-800/80">
          <button
            type="button"
            onClick={() => setTab('all')}
            className={`py-2.5 text-xs font-bold tracking-wide uppercase border-b-2 transition-colors ${
              tab === 'all'
                ? 'border-[#DC2626] text-zinc-900 dark:text-white'
                : 'border-transparent text-zinc-500'
            }`}
          >
            Garaje ({mySpots.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('rare')}
            className={`py-2.5 text-xs font-bold tracking-wide uppercase border-b-2 transition-colors ${
              tab === 'rare'
                ? 'border-[#DC2626] text-zinc-900 dark:text-white'
                : 'border-transparent text-zinc-500'
            }`}
          >
            Exóticos ({exoticCount})
          </button>
        </div>

        {visibleSpots.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-800 p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-zinc-900 dark:text-white">
              {tab === 'rare' ? 'Aún no tienes exóticos o hypercars' : 'Tu garaje está vacío'}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Pulsa el botón central + para registrar tu primer coche.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-3 lg:grid-cols-4 gap-1 sm:gap-4">
            {visibleSpots.map((spot) => (
              <article
                key={spot.id}
                onClick={() => onSelectSpot(spot)}
                className="group cursor-pointer sm:rounded-2xl overflow-hidden bg-zinc-900 sm:bg-white sm:dark:bg-[#0D0F14] sm:border sm:border-zinc-200 sm:dark:border-zinc-800"
              >
                <div className="relative aspect-square sm:aspect-[4/3] overflow-hidden bg-zinc-950">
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
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  )}
                  <div className="sm:hidden absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/80 to-transparent flex items-end p-1.5">
                    <span className="text-[10px] font-bold text-white truncate leading-none">
                      {spot.model}
                    </span>
                  </div>
                </div>
                <div className="hidden sm:block p-3 space-y-0.5">
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {RARITY_LABELS_ES[spot.rarityTier]} · {spot.year}
                  </div>
                  <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-white truncate">
                    {spot.make} {spot.model}
                  </h3>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Native Settings Bottom Sheet (Apariencia + Cuenta) */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#0D0F14] border border-zinc-200 dark:border-zinc-800 shadow-2xl pb-safe overflow-hidden"
          >
            <div className="sm:hidden flex justify-center pt-2.5 pb-1">
              <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            </div>

            <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-100 dark:border-zinc-800">
              <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
                Ajustes
              </h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Cerrar ajustes"
                className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {/* Theme Switcher cleanly tucked inside Settings */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                  Apariencia
                </div>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isDark) onToggleTheme();
                    }}
                    className={`h-10 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      isDark
                        ? 'bg-zinc-800 text-white shadow-sm'
                        : 'text-zinc-500'
                    }`}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    Oscuro
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isDark) onToggleTheme();
                    }}
                    className={`h-10 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      !isDark
                        ? 'bg-white text-zinc-900 shadow-sm'
                        : 'text-zinc-500'
                    }`}
                  >
                    <Sun className="w-3.5 h-3.5" />
                    Claro
                  </button>
                </div>
              </div>

              {/* Account section */}
              <div className="space-y-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <div className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                  Cuenta
                </div>
                {hasFirebaseUser ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      onSignOut();
                    }}
                    className="w-full h-11 rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-red-600 dark:text-red-400 inline-flex items-center justify-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    Cerrar sesión
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      onOpenAuth();
                    }}
                    className="w-full h-11 rounded-xl bg-[#DC2626] text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
                  >
                    <LogIn className="w-4 h-4" />
                    Entrar o crear cuenta
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
