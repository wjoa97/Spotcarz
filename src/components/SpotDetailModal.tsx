import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  ExternalLink,
  Heart,
  Loader2,
  MapPin,
  MessageSquare,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CensorStyle,
  RarityTier,
  RedactionBox,
  SpotComment,
  SpotMediaItem,
  SpotRecord,
  UserPublicProfile,
} from '../types';
import {
  addSpotComment,
  deleteSpot,
  hasUserLikedSpot,
  loadSpotComments,
  loadSpotMedia,
  toggleSpotLike,
  updateSpotFields,
  updateSpotMediaRedactions,
} from '../lib/firebase';
import {
  addLocalComment,
  deleteLocalSpot,
  hasLocalLiked,
  loadLocalComments,
  loadLocalSpotMedia,
  toggleLocalLike,
  updateLocalSpotFields,
  updateLocalSpotMediaRedactions,
} from '../lib/localStore';
import { bakeRedactionsToDataUrl, uploadMediaToServer } from '../lib/canvasRedaction';
import { RARITY_LABELS_ES } from '../lib/showcase';
import { PrivacyEditor } from './PrivacyEditor';

interface SpotDetailModalProps {
  spot: SpotRecord | null;
  profile: UserPublicProfile | null;
  onClose: () => void;
  onUpdated: () => void;
}

export function SpotDetailModal({
  spot,
  profile,
  onClose,
  onUpdated,
}: SpotDetailModalProps) {
  const [media, setMedia] = useState<SpotMediaItem[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [comments, setComments] = useState<SpotComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [liked, setLiked] = useState(false);
  const [likesCount, setLikesCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const [editing, setEditing] = useState(false);
  const [editingPrivacy, setEditingPrivacy] = useState(false);
  const [privacyBoxes, setPrivacyBoxes] = useState<RedactionBox[]>([]);
  const [privacyStyle, setPrivacyStyle] = useState<CensorStyle>('blur');
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [isDetecting, setIsDetecting] = useState(false);

  // Editable car fields
  const [draft, setDraft] = useState<Partial<SpotRecord>>({});
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isOwner = Boolean(
    spot && !spot.isShowcase && (spot.isLocal || (profile && spot.ownerId === profile.uid))
  );

  useEffect(() => {
    if (!spot) return;
    setActiveIdx(0);
    setEditing(false);
    setEditingPrivacy(false);
    setConfirmDelete(false);
    setLikesCount(spot.likesCount || 0);
    setDraft({
      make: spot.make,
      model: spot.model,
      trim: spot.trim || '',
      year: spot.year,
      generation: spot.generation || '',
      color: spot.color || '',
      rarityTier: spot.rarityTier,
      engine: spot.engine || '',
      horsepower: spot.horsepower || '',
      torque: spot.torque || '',
      zeroToHundred: spot.zeroToHundred || '',
      topSpeed: spot.topSpeed || '',
      transmission: spot.transmission || '',
      drivetrain: spot.drivetrain || '',
      weight: spot.weight || '',
      productionTotalWorld: spot.productionTotalWorld || '',
      estimatedInCountry: spot.estimatedInCountry || '',
      rarityNotes: spot.rarityNotes || '',
      notes: spot.notes || '',
      spottedAt: spot.spottedAt,
      locationName: spot.locationName,
      visibility: spot.visibility,
    });

    if (spot.isShowcase) {
      setMedia(spot.showcaseMedia || []);
      setComments([]);
      setLiked(false);
      return;
    }

    if (spot.isLocal) {
      const m = loadLocalSpotMedia(spot.id);
      setMedia(
        m.length > 0
          ? m
          : [
              {
                id: 'cover',
                spotId: spot.id,
                ownerId: 'local_user',
                type: spot.coverMediaType,
                url: spot.coverMediaUrl,
                order: 0,
                censorStyle: 'blur',
                redactions: [],
              },
            ]
      );
      setComments(loadLocalComments(spot.id));
      setLiked(hasLocalLiked(spot.id));
      return;
    }

    let cancelled = false;
    setLoading(true);
    Promise.all([
      loadSpotMedia(spot.id),
      loadSpotComments(spot.id),
      profile ? hasUserLikedSpot(spot.id, profile.uid) : Promise.resolve(false),
    ])
      .then(([m, c, l]) => {
        if (cancelled) return;
        setMedia(
          m.length > 0
            ? m
            : [
                {
                  id: 'cover',
                  spotId: spot.id,
                  ownerId: spot.ownerId,
                  type: spot.coverMediaType,
                  url: spot.coverMediaUrl,
                  order: 0,
                  censorStyle: 'blur',
                  redactions: [],
                },
              ]
        );
        setComments(c);
        setLiked(l);
      })
      .catch(() => {
        if (cancelled) return;
        setMedia([
          {
            id: 'cover',
            spotId: spot.id,
            ownerId: spot.ownerId,
            type: spot.coverMediaType,
            url: spot.coverMediaUrl,
            order: 0,
            censorStyle: 'blur',
            redactions: [],
          },
        ]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [spot, profile]);

  if (!spot) return null;

  const activeMedia = media[activeIdx] || media[0];

  const handleLike = async () => {
    if (spot.isShowcase) return;
    if (spot.isLocal) {
      const next = toggleLocalLike(spot.id);
      setLiked(next);
      setLikesCount((c) => Math.max(0, c + (next ? 1 : -1)));
      onUpdated();
      return;
    }
    if (!profile) return;
    const prev = liked;
    setLiked(!prev);
    setLikesCount((c) => Math.max(0, c + (prev ? -1 : 1)));
    try {
      await toggleSpotLike(spot.id, profile.uid, prev);
      onUpdated();
    } catch {
      setLiked(prev);
      setLikesCount((c) => Math.max(0, c + (prev ? 1 : -1)));
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || spot.isShowcase || !commentText.trim()) return;
    const text = commentText.trim();
    setCommentText('');
    if (spot.isLocal) {
      const added = addLocalComment(spot.id, profile, text);
      setComments((prev) => [...prev, added]);
      onUpdated();
      return;
    }
    try {
      const added = await addSpotComment(spot.id, profile, text);
      setComments((prev) => [...prev, added]);
      onUpdated();
    } catch {
      setCommentText(text);
    }
  };

  const handleSaveEdit = async () => {
    setSavingEdit(true);
    try {
      if (spot.isLocal) {
        updateLocalSpotFields(spot.id, draft);
      } else {
        await updateSpotFields(spot.id, draft);
      }
      setEditing(false);
      onUpdated();
    } finally {
      setSavingEdit(false);
    }
  };

  const startPrivacyEdit = () => {
    if (!activeMedia || activeMedia.type !== 'image') return;
    setPrivacyBoxes(activeMedia.redactions || []);
    setPrivacyStyle(activeMedia.censorStyle || 'blur');
    setEditingPrivacy(true);
  };

  const handleAiRedetect = async () => {
    if (!activeMedia) return;
    setIsDetecting(true);
    try {
      const sourceUrl = activeMedia.originalUrl || activeMedia.url;
      const blob = await fetch(sourceUrl).then((r) => r.blob());
      const reader = new FileReader();
      const dataUrl: string = await new Promise((res, rej) => {
        reader.onload = () => res(String(reader.result));
        reader.onerror = rej;
        reader.readAsDataURL(blob);
      });
      const resp = await fetch('/api/detect-privacy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: dataUrl, mimeType: blob.type || 'image/jpeg' }),
      });
      const raw = await resp.text();
      if (raw.trim()) {
        const json = JSON.parse(raw) as { redactions?: RedactionBox[] };
        if (json.redactions) setPrivacyBoxes(json.redactions);
      }
    } finally {
      setIsDetecting(false);
    }
  };

  const savePrivacyEdit = async () => {
    if (!activeMedia) return;
    setSavingPrivacy(true);
    try {
      const baseSrc = activeMedia.originalUrl || activeMedia.url;
      let newUrl = baseSrc;
      if (privacyBoxes.some((b) => b.enabled)) {
        const baked = await bakeRedactionsToDataUrl(baseSrc, privacyBoxes, privacyStyle);
        newUrl = await uploadMediaToServer(baked, 'image/jpeg');
      }
      if (spot.isLocal) {
        updateLocalSpotMediaRedactions(
          spot.id,
          activeMedia.id,
          newUrl,
          privacyStyle,
          privacyBoxes,
          activeIdx === 0
        );
      } else {
        await updateSpotMediaRedactions(
          spot.id,
          activeMedia.id,
          newUrl,
          privacyStyle,
          privacyBoxes,
          activeIdx === 0
        );
      }
      setMedia((prev) =>
        prev.map((m, i) =>
          i === activeIdx ? { ...m, url: newUrl, censorStyle: privacyStyle, redactions: privacyBoxes } : m
        )
      );
      setEditingPrivacy(false);
      onUpdated();
    } finally {
      setSavingPrivacy(false);
    }
  };

  const handleDelete = async () => {
    if (spot.isLocal) {
      deleteLocalSpot(spot.id);
      onUpdated();
      onClose();
      return;
    }
    if (!profile) return;
    await deleteSpot(spot.id, profile.uid);
    onUpdated();
    onClose();
  };

  const formattedDate = (() => {
    try {
      const d = new Date(spot.spottedAt);
      if (Number.isNaN(d.getTime())) return spot.spottedAt;
      return d.toLocaleString('es-ES', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return spot.spottedAt;
    }
  })();

  const specRows: Array<[string, string | undefined]> = [
    ['Motor', spot.engine],
    ['Potencia', spot.horsepower],
    ['Par motor', spot.torque],
    ['0–100 km/h', spot.zeroToHundred],
    ['Vel. máxima', spot.topSpeed],
    ['Transmisión', spot.transmission],
    ['Tracción', spot.drivetrain],
    ['Peso', spot.weight],
    ['Generación', spot.generation],
    ['Color', spot.color],
    ['Carrocería', spot.bodyStyle],
    ['Origen', spot.countryOfOrigin],
  ].filter((r): r is [string, string] => Boolean(r[1]));

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-5xl h-[94dvh] sm:h-auto sm:max-h-[92dvh] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#12141A] border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden flex flex-col">
        {/* Mobile bottom-sheet drag handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 shrink-0">
          <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
        </div>
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <div className="min-w-0">
            <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              {RARITY_LABELS_ES[spot.rarityTier]} · {spot.year} · @{spot.ownerHandle}
            </div>
            <h2 className="font-display text-xl font-bold text-zinc-900 dark:text-white truncate">
              {spot.make} {spot.model} {spot.trim || ''}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isOwner && !editingPrivacy && (
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <Edit3 className="w-3.5 h-3.5" />
                {editing ? 'Cerrar edición' : 'Editar datos'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar detalle"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {editingPrivacy && activeMedia ? (
            <div className="p-5 space-y-4">
              <PrivacyEditor
                imageSrc={activeMedia.originalUrl || activeMedia.url}
                boxes={privacyBoxes}
                censorStyle={privacyStyle}
                onChangeBoxes={setPrivacyBoxes}
                onChangeStyle={setPrivacyStyle}
                onRunAiDetect={handleAiRedetect}
                isDetecting={isDetecting}
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingPrivacy(false)}
                  className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={savingPrivacy}
                  onClick={() => void savePrivacyEdit()}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#DC2626] text-white text-xs font-semibold"
                >
                  {savingPrivacy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Guardar tapones
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12">
              {/* Media Gallery Column */}
              <div className="lg:col-span-7 bg-zinc-950 flex flex-col">
                <div className="relative aspect-[4/3] lg:aspect-auto lg:flex-1 min-h-[260px] max-h-[62vh] flex items-center justify-center overflow-hidden">
                  {loading ? (
                    <Loader2 className="w-7 h-7 animate-spin text-zinc-400" />
                  ) : activeMedia?.type === 'video' ? (
                    <video
                      src={activeMedia.url}
                      controls
                      playsInline
                      className="w-full h-full object-contain bg-black"
                    />
                  ) : (
                    <img
                      src={activeMedia?.url || spot.coverMediaUrl}
                      alt={`${spot.make} ${spot.model}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain bg-black"
                    />
                  )}

                  {media.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() => setActiveIdx((i) => (i - 1 + media.length) % media.length)}
                        aria-label="Anterior"
                        className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveIdx((i) => (i + 1) % media.length)}
                        aria-label="Siguiente"
                        className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                      <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded bg-black/70 text-white text-xs font-mono-data">
                        {activeIdx + 1} / {media.length}
                      </div>
                    </>
                  )}

                  {isOwner && activeMedia?.type === 'image' && (
                    <button
                      type="button"
                      onClick={startPrivacyEdit}
                      className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/75 text-white text-xs font-medium hover:bg-black transition-colors"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-[#EF4444]" />
                      Editar tapones
                    </button>
                  )}
                </div>

                {media.length > 1 && (
                  <div className="flex items-center gap-2 p-3 bg-zinc-900 overflow-x-auto">
                    {media.map((m, idx) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setActiveIdx(idx)}
                        className={`w-14 h-14 rounded-lg overflow-hidden shrink-0 border-2 ${
                          idx === activeIdx ? 'border-[#DC2626]' : 'border-transparent opacity-60 hover:opacity-100'
                        }`}
                      >
                        {m.type === 'video' ? (
                          <div className="w-full h-full bg-zinc-800 text-[10px] text-white flex items-center justify-center font-semibold">
                            VID
                          </div>
                        ) : (
                          <img src={m.url} alt="" className="w-full h-full object-cover" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Specs & Social Column */}
              <div className="lg:col-span-5 p-5 space-y-5 overflow-y-auto max-h-[75vh]">
                {editing ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2.5">
                      <input
                        value={draft.make || ''}
                        onChange={(e) => setDraft({ ...draft, make: e.target.value })}
                        placeholder="Marca"
                        className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                      />
                      <input
                        value={draft.model || ''}
                        onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                        placeholder="Modelo"
                        className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                      />
                      <input
                        value={draft.trim || ''}
                        onChange={(e) => setDraft({ ...draft, trim: e.target.value })}
                        placeholder="Versión"
                        className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                      />
                      <input
                        type="number"
                        value={draft.year || spot.year}
                        onChange={(e) => setDraft({ ...draft, year: Number(e.target.value) })}
                        className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono-data"
                      />
                      <select
                        value={draft.rarityTier || spot.rarityTier}
                        onChange={(e) => setDraft({ ...draft, rarityTier: e.target.value as RarityTier })}
                        className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                      >
                        {Object.entries(RARITY_LABELS_ES).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                      <input
                        type="datetime-local"
                        value={draft.spottedAt || spot.spottedAt}
                        onChange={(e) => setDraft({ ...draft, spottedAt: e.target.value, dateMode: 'manual' })}
                        className="h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono-data"
                      />
                      <input
                        value={draft.productionTotalWorld || ''}
                        onChange={(e) => setDraft({ ...draft, productionTotalWorld: e.target.value })}
                        placeholder="Unidades en el mundo"
                        className="col-span-2 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                      />
                      <input
                        value={draft.estimatedInCountry || ''}
                        onChange={(e) => setDraft({ ...draft, estimatedInCountry: e.target.value })}
                        placeholder="Estimadas en el país"
                        className="col-span-2 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                      />
                      <input
                        value={draft.engine || ''}
                        onChange={(e) => setDraft({ ...draft, engine: e.target.value })}
                        placeholder="Motor"
                        className="col-span-2 h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                      />
                      <input
                        value={draft.horsepower || ''}
                        onChange={(e) => setDraft({ ...draft, horsepower: e.target.value })}
                        placeholder="Potencia"
                        className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                      />
                      <input
                        value={draft.topSpeed || ''}
                        onChange={(e) => setDraft({ ...draft, topSpeed: e.target.value })}
                        placeholder="Vel. máxima"
                        className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                      />
                    </div>
                    <textarea
                      rows={2}
                      value={draft.notes || ''}
                      onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                      placeholder="Notas del avistamiento"
                      className="w-full p-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs resize-none"
                    />
                    <div className="flex items-center justify-between pt-2">
                      {!confirmDelete ? (
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(true)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:underline"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Eliminar spot
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleDelete()}
                          className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold"
                        >
                          Confirmar borrado
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={savingEdit}
                        onClick={() => void handleSaveEdit()}
                        className="px-4 py-2 rounded-lg bg-[#DC2626] text-white text-xs font-semibold"
                      >
                        {savingEdit ? 'Guardando...' : 'Guardar cambios'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Location & Date */}
                    <div className="space-y-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-medium text-zinc-900 dark:text-zinc-100 min-w-0">
                          <MapPin className="w-3.5 h-3.5 text-[#DC2626] shrink-0" />
                          <span className="truncate">{spot.locationName}</span>
                        </div>
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${spot.lat},${spot.lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#DC2626] hover:underline whitespace-nowrap shrink-0"
                        >
                          Google Maps
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                      <div className="font-mono-data">
                        {formattedDate} · {spot.lat.toFixed(4)}, {spot.lng.toFixed(4)}
                      </div>
                    </div>

                    {/* Rarity & Production Numbers */}
                    <div className="grid grid-cols-2 gap-3 py-3 border-t border-b border-zinc-200 dark:border-zinc-800">
                      <div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          En el mundo
                        </div>
                        <div className="text-sm font-bold text-zinc-900 dark:text-white tabular-nums mt-0.5">
                          {spot.productionTotalWorld || 'No estimado'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          En {spot.country || 'el país'}
                        </div>
                        <div className="text-sm font-bold text-zinc-900 dark:text-white tabular-nums mt-0.5">
                          {spot.estimatedInCountry || 'No estimado'}
                        </div>
                      </div>
                    </div>

                    {/* Rarity notes & spotter notes */}
                    {spot.rarityNotes && (
                      <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                        {spot.rarityNotes}
                      </p>
                    )}
                    {spot.notes && (
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 italic">
                        “{spot.notes}”
                      </p>
                    )}

                    {/* Specs Table */}
                    {specRows.length > 0 && (
                      <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80 border-t border-zinc-200 dark:border-zinc-800">
                        {specRows.map(([k, v]) => (
                          <div key={k} className="flex items-center justify-between gap-3 py-2 text-xs">
                            <span className="text-zinc-500 dark:text-zinc-400">{k}</span>
                            <span className="font-medium text-zinc-900 dark:text-zinc-100 text-right font-mono-data">
                              {v}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Social Actions (real spots only) */}
                    {!spot.isShowcase && (
                      <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-4">
                        <div className="flex items-center gap-4">
                          <button
                            type="button"
                            disabled={!profile}
                            onClick={() => void handleLike()}
                            className={`inline-flex items-center gap-1.5 text-sm font-semibold transition-colors ${
                              liked ? 'text-[#DC2626]' : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                            }`}
                          >
                            <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
                            <span className="tabular-nums">{likesCount}</span>
                          </button>
                          <div className="inline-flex items-center gap-1.5 text-sm text-zinc-600 dark:text-zinc-400">
                            <MessageSquare className="w-4 h-4" />
                            <span className="tabular-nums">{comments.length}</span>
                          </div>
                        </div>

                        {comments.length > 0 && (
                          <div className="space-y-2.5">
                            {comments.map((c) => (
                              <div key={c.id} className="text-xs">
                                <span className="font-semibold text-zinc-900 dark:text-white mr-1.5">
                                  @{c.authorHandle}
                                </span>
                                <span className="text-zinc-700 dark:text-zinc-300">{c.text}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {profile && (
                          <form onSubmit={(e) => void handleSendComment(e)} className="flex items-center gap-2">
                            <input
                              value={commentText}
                              onChange={(e) => setCommentText(e.target.value)}
                              placeholder="Escribe un comentario..."
                              maxLength={400}
                              className="flex-1 h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs focus:outline-none focus:ring-2 focus:ring-[#DC2626]/40"
                            />
                            <button
                              type="submit"
                              disabled={!commentText.trim()}
                              aria-label="Enviar comentario"
                              className="h-10 w-10 rounded-lg bg-[#DC2626] text-white flex items-center justify-center disabled:opacity-40"
                            >
                              <Send className="w-4 h-4" />
                            </button>
                          </form>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
