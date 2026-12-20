import React, { useEffect, useState } from 'react';
import { Check, Search, UserMinus, UserPlus, Users, X, Loader2 } from 'lucide-react';
import type {
  FriendRequestRecord,
  FriendshipRecord,
  UserPublicProfile,
} from '../types';
import {
  acceptFriendRequest,
  rejectFriendRequest,
  removeFriendship,
  searchSpotters,
  sendFriendRequest,
} from '../lib/firebase';

interface FriendsViewProps {
  profile: UserPublicProfile | null;
  friendships: FriendshipRecord[];
  incomingRequests: FriendRequestRecord[];
  outgoingRequests: FriendRequestRecord[];
  onRefresh: () => Promise<void>;
  onSignIn: () => void;
}

export function FriendsView({
  profile,
  friendships,
  incomingRequests,
  outgoingRequests,
  onRefresh,
  onSignIn,
}: FriendsViewProps) {
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<UserPublicProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      searchSpotters(term, profile.uid)
        .then((list) => {
          if (!cancelled) setResults(list);
        })
        .catch(() => {
          if (!cancelled) setResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [term, profile]);

  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16 pb-28 text-center space-y-4">
        <Users className="w-10 h-10 text-[#DC2626] mx-auto" />
        <h2 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
          Conecta con tus amigos spotters
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Inicia sesión con Google o con tu cuenta de correo para buscar amigos por @usuario, aceptar solicitudes y ver sus avistamientos en el mapa.
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="px-6 py-3 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold transition-colors active:scale-95"
        >
          Entrar / Crear cuenta
        </button>
      </div>
    );
  }

  const friendUidSet = new Set<string>(
    friendships.map((f) => (f.userA === profile.uid ? f.userB : f.userA))
  );
  const outgoingUidSet = new Set<string>(outgoingRequests.map((r) => r.toUid));
  const incomingByFromUid = new Map<string, FriendRequestRecord>(
    incomingRequests.map((r) => [r.fromUid, r])
  );

  const handleSend = async (target: UserPublicProfile) => {
    setBusyId(target.uid);
    setFeedback(null);
    try {
      await sendFriendRequest(profile, target);
      await onRefresh();
      setFeedback(`Solicitud enviada a @${target.handle}.`);
    } catch {
      setFeedback('No se pudo enviar la solicitud.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAccept = async (req: FriendRequestRecord) => {
    setBusyId(req.id);
    setFeedback(null);
    try {
      await acceptFriendRequest(req, profile);
      await onRefresh();
      setFeedback(`Ahora eres amigo de @${req.fromHandle}.`);
    } catch {
      setFeedback('No se pudo aceptar la solicitud.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (req: FriendRequestRecord) => {
    setBusyId(req.id);
    try {
      await rejectFriendRequest(req.id);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveFriend = async (f: FriendshipRecord) => {
    setBusyId(f.id);
    try {
      await removeFriendship(f.id);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-10">
      <div className="space-y-1">
        <h1 className="font-display text-3xl font-bold tracking-tight text-zinc-900 dark:text-white">
          Amigos
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Tu usuario público es <span className="font-mono-data font-semibold text-zinc-900 dark:text-white">@{profile.handle}</span>
        </p>
      </div>

      {feedback && (
        <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12141A] px-4 py-2.5 text-xs text-zinc-800 dark:text-zinc-200">
          {feedback}
        </div>
      )}

      {/* Incoming Friend Requests */}
      {incomingRequests.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white tabular-nums">
            Solicitudes recibidas ({incomingRequests.length})
          </h2>
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border-t border-b border-zinc-200 dark:border-zinc-800">
            {incomingRequests.map((req) => (
              <div key={req.id} className="flex items-center justify-between gap-3 py-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  {req.fromPhotoURL ? (
                    <img
                      src={req.fromPhotoURL}
                      alt={req.fromName}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center font-bold text-sm shrink-0">
                      {req.fromName.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                      {req.fromName}
                    </div>
                    <div className="text-xs text-zinc-500 font-mono-data truncate">
                      @{req.fromHandle}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => void handleAccept(req)}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Aceptar
                  </button>
                  <button
                    type="button"
                    disabled={busyId === req.id}
                    onClick={() => void handleReject(req)}
                    aria-label="Rechazar"
                    className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Search Spotters */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
            Buscar spotters
          </h2>
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Buscar por nombre, @usuario o ciudad"
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#12141A] text-sm focus:outline-none focus:ring-2 focus:ring-[#DC2626]/40"
            />
          </div>
        </div>

        {searching ? (
          <div className="py-6 flex items-center gap-2 text-xs text-zinc-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            Buscando...
          </div>
        ) : results.length === 0 ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400 py-4 border-t border-zinc-200 dark:border-zinc-800">
            Aún no hay otros spotters registrados que coincidan con tu búsqueda. Comparte la app con tus amigos para añadirlos aquí.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {results.map((u) => {
              const isFriend = friendUidSet.has(u.uid);
              const isOutgoing = outgoingUidSet.has(u.uid);
              const incoming = incomingByFromUid.get(u.uid);

              return (
                <div
                  key={u.uid}
                  className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12141A] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {u.photoURL ? (
                      <img
                        src={u.photoURL}
                        alt={u.displayName}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center font-bold text-sm shrink-0">
                        {u.displayName.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                        {u.displayName}
                      </div>
                      <div className="text-xs text-zinc-500 truncate">
                        @{u.handle} · <span className="tabular-nums">{u.spotCount} spots</span>
                      </div>
                    </div>
                  </div>

                  {isFriend ? (
                    <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                      Amigos
                    </span>
                  ) : incoming ? (
                    <button
                      type="button"
                      disabled={busyId === incoming.id}
                      onClick={() => void handleAccept(incoming)}
                      className="px-3 py-1.5 rounded-lg bg-[#DC2626] text-white text-xs font-semibold shrink-0"
                    >
                      Aceptar
                    </button>
                  ) : isOutgoing ? (
                    <span className="text-xs text-zinc-400 shrink-0">Enviada</span>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === u.uid}
                      onClick={() => void handleSend(u)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-[#DC2626] hover:text-[#DC2626] text-xs font-semibold shrink-0 transition-colors"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Añadir
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Confirmed Friends Roster */}
      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white tabular-nums">
          Tus amigos ({friendships.length})
        </h2>
        {friendships.length === 0 ? (
          <p className="text-sm text-zinc-500 dark:text-zinc-400 py-4 border-t border-zinc-200 dark:border-zinc-800">
            Todavía no tienes amigos añadidos. Cuando acepten tu solicitud verás sus spots en el feed y en el mapa mundial.
          </p>
        ) : (
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border-t border-b border-zinc-200 dark:border-zinc-800">
            {friendships.map((f) => {
              const otherIsB = f.userA === profile.uid;
              const name = otherIsB ? f.userBName : f.userAName;
              const handle = otherIsB ? f.userBHandle : f.userAHandle;
              const photo = otherIsB ? f.userBPhotoURL : f.userAPhotoURL;

              return (
                <div key={f.id} className="flex items-center justify-between gap-3 py-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    {photo ? (
                      <img
                        src={photo}
                        alt={name}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center font-bold text-sm shrink-0">
                        {name.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                        {name}
                      </div>
                      <div className="text-xs text-zinc-500 font-mono-data truncate">
                        @{handle}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyId === f.id}
                    onClick={() => void handleRemoveFriend(f)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-zinc-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                  >
                    <UserMinus className="w-3.5 h-3.5" />
                    Eliminar
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
