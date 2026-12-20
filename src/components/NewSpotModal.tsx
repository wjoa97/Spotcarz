import React, { useRef, useState } from 'react';
import {
  Camera,
  Calendar,
  Clock,
  ImagePlus,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type {
  CarAnalysisResult,
  CensorStyle,
  RarityTier,
  RedactionBox,
  SpotVisibility,
  UserPublicProfile,
} from '../types';
import {
  bakeRedactionsToDataUrl,
  blobToDataUrl,
  compressImageToDataUrl,
  uploadMediaToServer,
} from '../lib/canvasRedaction';
import { createSpotWithMedia, makeId } from '../lib/firebase';
import { saveLocalSpotWithMedia } from '../lib/localStore';
import { RARITY_LABELS_ES } from '../lib/showcase';
import { PrivacyEditor } from './PrivacyEditor';
import { CameraModal } from './CameraModal';
import { LocationPicker, type SelectedLocation } from './LocationPicker';

interface DraftMedia {
  localId: string;
  type: 'image' | 'video';
  mimeType: string;
  previewUrl: string;
  rawDataUrl: string;
  caption: string;
  redactions: RedactionBox[];
  censorStyle: CensorStyle;
  privacyScanned: boolean;
}

interface NewSpotModalProps {
  open: boolean;
  onClose: () => void;
  profile: UserPublicProfile;
  saveMode: 'local' | 'cloud';
  isDark: boolean;
  onSpotCreated: () => void;
}

function nowDatetimeLocal(): string {
  const d = new Date();
  const off = d.getTimezoneOffset();
  const local = new Date(d.getTime() - off * 60000);
  return local.toISOString().slice(0, 16);
}

async function parseJsonSafe<T>(res: Response): Promise<T & { error?: string }> {
  const text = await res.text();
  if (!text.trim()) {
    throw new Error(
      'El servidor de IA no respondió. Si estás en Cloudflare, conecta el Worker y añade GEMINI_API_KEY.'
    );
  }
  try {
    return JSON.parse(text) as T & { error?: string };
  } catch {
    throw new Error(
      'El servidor devolvió una respuesta no válida. Revisa que el backend de IA esté activo.'
    );
  }
}

export function NewSpotModal({
  open,
  onClose,
  profile,
  saveMode,
  isDark,
  onSpotCreated,
}: NewSpotModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<'media' | 'details' | 'location'>('media');
  const [media, setMedia] = useState<DraftMedia[]>([]);
  const [activeMediaIdx, setActiveMediaIdx] = useState(0);
  const [cameraOpen, setCameraOpen] = useState(false);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isDetectingPrivacy, setIsDetectingPrivacy] = useState(false);
  const [isRefreshingSpecs, setIsRefreshingSpecs] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [aiIdentified, setAiIdentified] = useState(false);

  // Car metadata (fully editable)
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [trim, setTrim] = useState('');
  const [year, setYear] = useState<number>(new Date().getFullYear());
  const [generation, setGeneration] = useState('');
  const [color, setColor] = useState('');
  const [bodyStyle, setBodyStyle] = useState('');
  const [rarityTier, setRarityTier] = useState<RarityTier>('GT');
  const [engine, setEngine] = useState('');
  const [horsepower, setHorsepower] = useState('');
  const [torque, setTorque] = useState('');
  const [zeroToHundred, setZeroToHundred] = useState('');
  const [topSpeed, setTopSpeed] = useState('');
  const [transmission, setTransmission] = useState('');
  const [drivetrain, setDrivetrain] = useState('');
  const [weight, setWeight] = useState('');
  const [countryOfOrigin, setCountryOfOrigin] = useState('');
  const [productionTotalWorld, setProductionTotalWorld] = useState('');
  const [estimatedInCountry, setEstimatedInCountry] = useState('');
  const [rarityNotes, setRarityNotes] = useState('');
  const [notes, setNotes] = useState('');

  // Date & Time (auto or manual)
  const [dateMode, setDateMode] = useState<'auto' | 'manual'>('auto');
  const [spottedAt, setSpottedAt] = useState<string>(nowDatetimeLocal);

  // Location & Visibility
  const [location, setLocation] = useState<SelectedLocation>({
    lat: 40.4168,
    lng: -3.7038,
    locationName: '',
    city: '',
    country: 'España',
    countryCode: 'ES',
  });
  const [visibility, setVisibility] = useState<SpotVisibility>('public');

  if (!open) return null;

  const activeItem = media[activeMediaIdx] || null;

  const resetAll = () => {
    setStep('media');
    setMedia([]);
    setActiveMediaIdx(0);
    setAiError(null);
    setSaveError(null);
    setAiIdentified(false);
    setMake('');
    setModel('');
    setTrim('');
    setYear(new Date().getFullYear());
    setGeneration('');
    setColor('');
    setBodyStyle('');
    setRarityTier('GT');
    setEngine('');
    setHorsepower('');
    setTorque('');
    setZeroToHundred('');
    setTopSpeed('');
    setTransmission('');
    setDrivetrain('');
    setWeight('');
    setCountryOfOrigin('');
    setProductionTotalWorld('');
    setEstimatedInCountry('');
    setRarityNotes('');
    setNotes('');
    setDateMode('auto');
    setSpottedAt(nowDatetimeLocal());
    setVisibility('public');
  };

  const handleClose = () => {
    if (isSaving) return;
    resetAll();
    onClose();
  };

  const runCarAnalysis = async (item: DraftMedia) => {
    if (item.type !== 'image') return;
    setIsAnalyzing(true);
    setAiError(null);
    try {
      const res = await fetch('/api/analyze-car', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: item.rawDataUrl,
          mimeType: item.mimeType,
          country: location.country || 'España',
        }),
      });
      const data = await parseJsonSafe<CarAnalysisResult>(res);
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo analizar el coche.');
      }
      setMake(data.make || '');
      setModel(data.model || '');
      setTrim(data.trim || '');
      setYear(data.year || new Date().getFullYear());
      setGeneration(data.generation || '');
      setColor(data.color || '');
      setBodyStyle(data.bodyStyle || '');
      setRarityTier(data.rarityTier || 'GT');
      setEngine(data.engine || '');
      setHorsepower(data.horsepower || '');
      setTorque(data.torque || '');
      setZeroToHundred(data.zeroToHundred || '');
      setTopSpeed(data.topSpeed || '');
      setTransmission(data.transmission || '');
      setDrivetrain(data.drivetrain || '');
      setWeight(data.weight || '');
      setCountryOfOrigin(data.countryOfOrigin || '');
      setProductionTotalWorld(data.productionTotalWorld || '');
      setEstimatedInCountry(data.estimatedInCountry || '');
      setRarityNotes(data.rarityNotes || '');
      setAiIdentified(true);

      setMedia((prev) =>
        prev.map((m) =>
          m.localId === item.localId
            ? { ...m, redactions: data.redactions || [], privacyScanned: true }
            : m
        )
      );
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Error al identificar con IA. Puedes editar los campos manualmente.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const runPrivacyDetectForItem = async (item: DraftMedia) => {
    if (item.type !== 'image') return;
    setIsDetectingPrivacy(true);
    setAiError(null);
    try {
      const res = await fetch('/api/detect-privacy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: item.rawDataUrl,
          mimeType: item.mimeType,
        }),
      });
      const data = await parseJsonSafe<{ redactions?: RedactionBox[] }>(res);
      if (!res.ok) throw new Error(data.error || 'No se pudo escanear privacidad.');
      setMedia((prev) =>
        prev.map((m) =>
          m.localId === item.localId
            ? { ...m, redactions: data.redactions || [], privacyScanned: true }
            : m
        )
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Error al detectar matrículas/rostros.');
    } finally {
      setIsDetectingPrivacy(false);
    }
  };

  const ingestBlob = async (blob: Blob, type: 'image' | 'video', mimeType: string) => {
    try {
      const localId = makeId('draft');
      let draft: DraftMedia;
      if (type === 'image') {
        const compressed = await compressImageToDataUrl(blob, 1600, 0.86);
        draft = {
          localId,
          type: 'image',
          mimeType: compressed.mimeType,
          previewUrl: compressed.dataUrl,
          rawDataUrl: compressed.dataUrl,
          caption: '',
          redactions: [],
          censorStyle: 'blur',
          privacyScanned: false,
        };
      } else {
        const dataUrl = await blobToDataUrl(blob);
        draft = {
          localId,
          type: 'video',
          mimeType: mimeType || 'video/mp4',
          previewUrl: URL.createObjectURL(blob),
          rawDataUrl: dataUrl,
          caption: '',
          redactions: [],
          censorStyle: 'blur',
          privacyScanned: true,
        };
      }

      const wasEmpty = media.length === 0;
      setMedia((prev) => {
        const next = [...prev, draft];
        if (prev.length === 0) setActiveMediaIdx(0);
        return next;
      });

      // Automatically identify car + detect plates/faces on the first uploaded image
      if (draft.type === 'image' && wasEmpty) {
        void runCarAnalysis(draft);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'No se pudo cargar el archivo.');
    }
  };

  const handleGallerySelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const isVideo = file.type.startsWith('video/');
      await ingestBlob(file, isVideo ? 'video' : 'image', file.type);
    }
  };

  const handleRefreshSpecs = async () => {
    if (!make.trim() || !model.trim()) {
      setAiError('Escribe al menos marca y modelo para actualizar la ficha.');
      return;
    }
    setIsRefreshingSpecs(true);
    setAiError(null);
    try {
      const res = await fetch('/api/lookup-car-stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          make: make.trim(),
          model: model.trim(),
          trim: trim.trim(),
          year,
          country: location.country || 'España',
        }),
      });
      const data = await parseJsonSafe<Partial<CarAnalysisResult>>(res);
      if (!res.ok) throw new Error(data.error || 'No se pudieron obtener los datos.');
      if (data.generation) setGeneration(data.generation);
      if (data.bodyStyle) setBodyStyle(data.bodyStyle);
      if (data.rarityTier) setRarityTier(data.rarityTier);
      if (data.engine) setEngine(data.engine);
      if (data.horsepower) setHorsepower(data.horsepower);
      if (data.torque) setTorque(data.torque);
      if (data.zeroToHundred) setZeroToHundred(data.zeroToHundred);
      if (data.topSpeed) setTopSpeed(data.topSpeed);
      if (data.transmission) setTransmission(data.transmission);
      if (data.drivetrain) setDrivetrain(data.drivetrain);
      if (data.weight) setWeight(data.weight);
      if (data.countryOfOrigin) setCountryOfOrigin(data.countryOfOrigin);
      if (data.productionTotalWorld) setProductionTotalWorld(data.productionTotalWorld);
      if (data.estimatedInCountry) setEstimatedInCountry(data.estimatedInCountry);
      if (data.rarityNotes) setRarityNotes(data.rarityNotes);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Error al consultar especificaciones.');
    } finally {
      setIsRefreshingSpecs(false);
    }
  };

  const makeCover = (idx: number) => {
    if (idx === 0) return;
    setMedia((prev) => {
      const copy = [...prev];
      const [picked] = copy.splice(idx, 1);
      copy.unshift(picked);
      return copy;
    });
    setActiveMediaIdx(0);
  };

  const removeMedia = (idx: number) => {
    setMedia((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      setActiveMediaIdx((cur) => Math.max(0, Math.min(cur, next.length - 1)));
      return next;
    });
  };

  const handlePublish = async () => {
    setSaveError(null);
    if (media.length === 0) {
      setSaveError('Añade al menos una foto o vídeo del coche.');
      setStep('media');
      return;
    }
    if (!make.trim() || !model.trim()) {
      setSaveError('Indica la marca y el modelo del coche.');
      setStep('details');
      return;
    }

    setIsSaving(true);
    try {
      const spotId = makeId('sp');
      const uploadedItems = [];

      for (let i = 0; i < media.length; i++) {
        const item = media[i];
        let finalUrl = '';
        let originalUrl = '';

        if (item.type === 'image') {
          const hasActiveCensor = item.redactions.some((b) => b.enabled);
          const originalUploaded = await uploadMediaToServer(item.rawDataUrl, item.mimeType);
          originalUrl = originalUploaded;
          if (hasActiveCensor) {
            const baked = await bakeRedactionsToDataUrl(
              item.rawDataUrl,
              item.redactions,
              item.censorStyle
            );
            finalUrl = await uploadMediaToServer(baked, 'image/jpeg');
          } else {
            finalUrl = originalUploaded;
          }
        } else {
          finalUrl = await uploadMediaToServer(item.rawDataUrl, item.mimeType);
          originalUrl = finalUrl;
        }

        uploadedItems.push({
          id: makeId('md'),
          type: item.type,
          url: finalUrl,
          originalUrl,
          mimeType: item.mimeType,
          caption: item.caption,
          order: i,
          censorStyle: item.censorStyle,
          redactions: item.redactions,
        });
      }

      const cover = uploadedItems[0];
      const finalDate = dateMode === 'auto' ? nowDatetimeLocal() : spottedAt || nowDatetimeLocal();
      const locLabel =
        location.locationName.trim() ||
        [location.city, location.country].filter(Boolean).join(', ') ||
        `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}`;

      const spotPayload = {
        id: spotId,
        ownerId: saveMode === 'local' ? 'local_user' : profile.uid,
        ownerName: profile.displayName,
        ownerHandle: profile.handle,
        ownerPhotoURL: profile.photoURL || '',
        visibility,
        make: make.trim(),
        model: model.trim(),
        trim: trim.trim(),
        year: Number(year) || new Date().getFullYear(),
        generation: generation.trim(),
        color: color.trim(),
        bodyStyle: bodyStyle.trim(),
        rarityTier,
        engine: engine.trim(),
        horsepower: horsepower.trim(),
        torque: torque.trim(),
        zeroToHundred: zeroToHundred.trim(),
        topSpeed: topSpeed.trim(),
        transmission: transmission.trim(),
        drivetrain: drivetrain.trim(),
        weight: weight.trim(),
        countryOfOrigin: countryOfOrigin.trim(),
        productionTotalWorld: productionTotalWorld.trim(),
        estimatedInCountry: estimatedInCountry.trim(),
        rarityNotes: rarityNotes.trim(),
        notes: notes.trim(),
        aiIdentified,
        spottedAt: finalDate,
        dateMode,
        locationName: locLabel,
        city: location.city,
        country: location.country,
        countryCode: location.countryCode,
        lat: location.lat,
        lng: location.lng,
        coverMediaUrl: cover.url,
        coverMediaType: cover.type,
        mediaCount: uploadedItems.length,
      };

      if (saveMode === 'local') {
        saveLocalSpotWithMedia(
          {
            ...spotPayload,
            likesCount: 0,
            commentsCount: 0,
            isLocal: true,
          },
          uploadedItems.map((m) => ({
            ...m,
            spotId,
            ownerId: 'local_user',
          }))
        );
      } else {
        await createSpotWithMedia(spotPayload, uploadedItems);
      }

      resetAll();
      onSpotCreated();
      onClose();
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'No se pudo publicar el spot. Inténtalo de nuevo.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
        <div className="w-full sm:max-w-4xl h-[94dvh] sm:h-auto sm:max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#12141A] border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
          {/* Mobile bottom-sheet drag handle */}
          <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 shrink-0">
            <div className="w-10 h-1 rounded-full bg-zinc-300 dark:bg-zinc-700" />
          </div>
          {/* Header */}
          <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white truncate">
                Nuevo Spot
              </h2>
              {isAnalyzing && (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#DC2626] whitespace-nowrap">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Identificando coche y matrículas...
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={handleClose}
              aria-label="Cerrar"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Step Tabs */}
          <div className="px-5 pt-3 pb-2 border-b border-zinc-100 dark:border-zinc-800/70 shrink-0">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900">
              {(
                [
                  { id: 'media', label: '1. Fotos y Censura' },
                  { id: 'details', label: '2. Modelo y Ficha' },
                  { id: 'location', label: '3. Lugar y Fecha' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStep(tab.id)}
                  className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap truncate ${
                    step === tab.id
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
            {aiError && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                {aiError}
              </div>
            )}
            {saveError && (
              <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-2.5 text-xs text-red-800 dark:text-red-200">
                {saveError}
              </div>
            )}

            {/* STEP 1: MEDIA & PRIVACY EDITOR */}
            {step === 'media' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-14 inline-flex items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900/50 hover:border-[#DC2626] hover:text-[#DC2626] text-sm font-semibold text-zinc-800 dark:text-zinc-100 transition-colors"
                  >
                    <ImagePlus className="w-5 h-5" />
                    Subir de galería
                  </button>
                  <button
                    type="button"
                    onClick={() => setCameraOpen(true)}
                    className="h-14 inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 hover:opacity-90 text-sm font-semibold transition-opacity"
                  >
                    <Camera className="w-5 h-5" />
                    Usar cámara
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/*"
                    multiple
                    onChange={(e) => void handleGallerySelect(e)}
                    className="hidden"
                  />
                </div>

                {media.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-800 p-10 text-center space-y-2">
                    <ShieldCheck className="w-8 h-8 text-[#DC2626] mx-auto" />
                    <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                      Sube una o varias fotos y vídeos del mismo coche
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
                      La primera foto se analiza automáticamente para identificar el modelo exacto, estimar cuántas unidades existen y tapar matrículas y rostros.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Multi-media thumbnail strip */}
                    <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                      {media.map((m, idx) => (
                        <div
                          key={m.localId}
                          onClick={() => setActiveMediaIdx(idx)}
                          className={`relative w-20 h-20 rounded-xl overflow-hidden shrink-0 cursor-pointer border-2 transition-all ${
                            idx === activeMediaIdx
                              ? 'border-[#DC2626] ring-2 ring-[#DC2626]/25'
                              : 'border-zinc-200 dark:border-zinc-800 opacity-75 hover:opacity-100'
                          }`}
                        >
                          {m.type === 'video' ? (
                            <div className="w-full h-full bg-zinc-900 flex items-center justify-center text-white">
                              <Video className="w-6 h-6" />
                            </div>
                          ) : (
                            <img
                              src={m.previewUrl}
                              alt={`Archivo ${idx + 1}`}
                              className="w-full h-full object-cover"
                            />
                          )}
                          {idx === 0 && (
                            <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-white text-[9px] font-semibold">
                              Portada
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeMedia(idx);
                            }}
                            aria-label="Quitar archivo"
                            className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center hover:bg-[#DC2626]"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {activeItem && (
                      <div className="space-y-3 pt-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs text-zinc-500 dark:text-zinc-400">
                            Archivo {activeMediaIdx + 1} de {media.length} ·{' '}
                            {activeItem.type === 'video' ? 'Vídeo' : 'Fotografía'}
                          </div>
                          <div className="flex items-center gap-2">
                            {activeMediaIdx !== 0 && (
                              <button
                                type="button"
                                onClick={() => makeCover(activeMediaIdx)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                <Star className="w-3.5 h-3.5" />
                                Hacer portada
                              </button>
                            )}
                            {activeItem.type === 'image' && (
                              <button
                                type="button"
                                disabled={isAnalyzing}
                                onClick={() => void runCarAnalysis(activeItem)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#DC2626] text-white hover:bg-[#B91C1C] disabled:opacity-50"
                              >
                                {isAnalyzing ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="w-3.5 h-3.5" />
                                )}
                                Identificar con IA
                              </button>
                            )}
                          </div>
                        </div>

                        {activeItem.type === 'video' ? (
                          <video
                            src={activeItem.previewUrl}
                            controls
                            playsInline
                            className="w-full max-h-[50vh] rounded-xl bg-black border border-zinc-200 dark:border-zinc-800"
                          />
                        ) : (
                          <PrivacyEditor
                            imageSrc={activeItem.rawDataUrl}
                            boxes={activeItem.redactions}
                            censorStyle={activeItem.censorStyle}
                            isDetecting={isDetectingPrivacy}
                            onRunAiDetect={() => runPrivacyDetectForItem(activeItem)}
                            onChangeBoxes={(next) =>
                              setMedia((prev) =>
                                prev.map((m) =>
                                  m.localId === activeItem.localId ? { ...m, redactions: next } : m
                                )
                              )
                            }
                            onChangeStyle={(style) =>
                              setMedia((prev) =>
                                prev.map((m) =>
                                  m.localId === activeItem.localId ? { ...m, censorStyle: style } : m
                                )
                              )
                            }
                            compact
                          />
                        )}

                        <input
                          type="text"
                          value={activeItem.caption}
                          onChange={(e) =>
                            setMedia((prev) =>
                              prev.map((m) =>
                                m.localId === activeItem.localId
                                  ? { ...m, caption: e.target.value }
                                  : m
                              )
                            )
                          }
                          placeholder="Pie de foto o nota breve (opcional)"
                          maxLength={200}
                          className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm focus:outline-none focus:ring-2 focus:ring-[#DC2626]/40"
                        />
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* STEP 2: MODEL & SPECS */}
            {step === 'details' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-200 dark:border-zinc-800">
                  <div>
                    <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                      {aiIdentified ? 'Identificado automáticamente — edita cualquier dato si hace falta' : 'Introduce o corrige los datos del vehículo'}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Si cambias el modelo o el año, puedes actualizar su ficha técnica y rareza automáticamente.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRefreshSpecs()}
                    disabled={isRefreshingSpecs}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {isRefreshingSpecs ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5 text-[#DC2626]" />
                    )}
                    Actualizar ficha
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Marca *
                    <input
                      value={make}
                      onChange={(e) => setMake(e.target.value)}
                      placeholder="Porsche"
                      maxLength={60}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Modelo *
                    <input
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder="911 GT3 RS"
                      maxLength={80}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Versión / Acabado
                    <input
                      value={trim}
                      onChange={(e) => setTrim(e.target.value)}
                      placeholder="Weissach Package"
                      maxLength={80}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Año
                    <input
                      type="number"
                      min={1886}
                      max={2035}
                      value={year}
                      onChange={(e) => setYear(Number(e.target.value))}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white font-mono-data"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Generación / Chasis
                    <input
                      value={generation}
                      onChange={(e) => setGeneration(e.target.value)}
                      placeholder="992"
                      maxLength={60}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Rareza / Categoría
                    <select
                      value={rarityTier}
                      onChange={(e) => setRarityTier(e.target.value as RarityTier)}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white"
                    >
                      {Object.entries(RARITY_LABELS_ES).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Production / Rarity Numbers */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Unidades en el mundo
                    <input
                      value={productionTotalWorld}
                      onChange={(e) => setProductionTotalWorld(e.target.value)}
                      placeholder="~4.900 unidades fabricadas"
                      maxLength={100}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Estimación en {location.country || 'el país'}
                    <input
                      value={estimatedInCountry}
                      onChange={(e) => setEstimatedInCountry(e.target.value)}
                      placeholder="~140 unidades estimadas"
                      maxLength={100}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white"
                    />
                  </label>
                </div>

                {/* Technical Specs Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <label className="col-span-2 space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Motor
                    <input
                      value={engine}
                      onChange={(e) => setEngine(e.target.value)}
                      placeholder="4.0L Boxer-6 Atmosférico"
                      maxLength={120}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Potencia
                    <input
                      value={horsepower}
                      onChange={(e) => setHorsepower(e.target.value)}
                      placeholder="525 CV"
                      maxLength={40}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white font-mono-data"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Par
                    <input
                      value={torque}
                      onChange={(e) => setTorque(e.target.value)}
                      placeholder="465 Nm"
                      maxLength={40}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white font-mono-data"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    0–100 km/h
                    <input
                      value={zeroToHundred}
                      onChange={(e) => setZeroToHundred(e.target.value)}
                      placeholder="3,2 s"
                      maxLength={30}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white font-mono-data"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Vel. máxima
                    <input
                      value={topSpeed}
                      onChange={(e) => setTopSpeed(e.target.value)}
                      placeholder="296 km/h"
                      maxLength={40}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white font-mono-data"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Transmisión
                    <input
                      value={transmission}
                      onChange={(e) => setTransmission(e.target.value)}
                      placeholder="PDK 7 vel."
                      maxLength={60}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Tracción
                    <input
                      value={drivetrain}
                      onChange={(e) => setDrivetrain(e.target.value)}
                      placeholder="RWD"
                      maxLength={40}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Color
                    <input
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      placeholder="Plata GT"
                      maxLength={50}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Peso
                    <input
                      value={weight}
                      onChange={(e) => setWeight(e.target.value)}
                      placeholder="1.450 kg"
                      maxLength={40}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white font-mono-data"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    Carrocería
                    <input
                      value={bodyStyle}
                      onChange={(e) => setBodyStyle(e.target.value)}
                      placeholder="Coupé"
                      maxLength={40}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                    País origen
                    <input
                      value={countryOfOrigin}
                      onChange={(e) => setCountryOfOrigin(e.target.value)}
                      placeholder="Alemania"
                      maxLength={60}
                      className="w-full h-10 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white"
                    />
                  </label>
                </div>

                <label className="block space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Notas de rareza / datos curiosos
                  <textarea
                    rows={2}
                    value={rarityNotes}
                    onChange={(e) => setRarityNotes(e.target.value)}
                    maxLength={450}
                    className="w-full p-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white resize-none"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Tu comentario del spot
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Dónde lo viste, cómo sonaba, detalles únicos..."
                    maxLength={500}
                    className="w-full p-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white resize-none"
                  />
                </label>
              </div>
            )}

            {/* STEP 3: WORLD LOCATION, DATE/TIME & VISIBILITY */}
            {step === 'location' && (
              <div className="space-y-6">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-white">
                    <MapPin className="w-4 h-4 text-[#DC2626]" />
                    Ubicación del avistamiento (todo el mundo)
                  </div>
                  <LocationPicker value={location} onChange={setLocation} isDark={isDark} />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-4 border-t border-zinc-200 dark:border-zinc-800">
                  {/* Date & Time Mode */}
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-white">
                      <Calendar className="w-4 h-4 text-[#DC2626]" />
                      Fecha y hora
                    </div>
                    <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900">
                      <button
                        type="button"
                        onClick={() => {
                          setDateMode('auto');
                          setSpottedAt(nowDatetimeLocal());
                        }}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                          dateMode === 'auto'
                            ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        Automática (ahora)
                      </button>
                      <button
                        type="button"
                        onClick={() => setDateMode('manual')}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                          dateMode === 'manual'
                            ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                            : 'text-zinc-600 dark:text-zinc-400'
                        }`}
                      >
                        Manual
                      </button>
                    </div>
                    {dateMode === 'manual' ? (
                      <input
                        type="datetime-local"
                        value={spottedAt}
                        onChange={(e) => setSpottedAt(e.target.value)}
                        className="w-full h-11 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-white font-mono-data"
                      />
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 h-11 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 font-mono-data">
                        <Clock className="w-4 h-4 shrink-0" />
                        Se registrará la fecha y hora actual al guardar
                      </div>
                    )}
                  </div>

                  {/* Visibility */}
                  <div className="space-y-2.5">
                    <div className="text-sm font-semibold text-zinc-900 dark:text-white">
                      Quién puede ver este spot
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'public', label: 'Público' },
                          { id: 'friends', label: 'Amigos' },
                          { id: 'private', label: 'Privado' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setVisibility(opt.id)}
                          className={`h-11 rounded-lg border text-xs font-semibold transition-colors ${
                            visibility === opt.id
                              ? 'border-[#DC2626] bg-[#DC2626]/10 text-[#DC2626]'
                              : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="px-5 py-3.5 pb-safe border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12141A] flex items-center justify-between gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (step === 'media') handleClose();
                else if (step === 'details') setStep('media');
                else setStep('details');
              }}
              className="px-4 h-11 rounded-lg border border-zinc-200 dark:border-zinc-700 text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              {step === 'media' ? 'Cancelar' : 'Atrás'}
            </button>

            {step !== 'location' ? (
              <button
                type="button"
                onClick={() => setStep(step === 'media' ? 'details' : 'location')}
                className="px-6 h-11 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-sm font-semibold hover:opacity-90 transition-opacity"
              >
                Siguiente
              </button>
            ) : (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handlePublish()}
                className="inline-flex items-center justify-center gap-2 px-6 h-11 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold transition-colors disabled:opacity-60"
              >
                {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                {isSaving ? 'Publicando...' : 'Publicar spot'}
              </button>
            )}
          </div>
        </div>
      </div>

      <CameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCaptureMedia={(blob, type, mime) => {
          void ingestBlob(blob, type, mime);
        }}
      />
    </>
  );
}
