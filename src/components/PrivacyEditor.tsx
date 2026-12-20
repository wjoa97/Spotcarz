import React, { useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Plus,
  ScanFace,
  ShieldCheck,
  Trash2,
  RectangleHorizontal,
  Sparkles,
  Loader2,
} from 'lucide-react';
import type { CensorStyle, RedactionBox, RedactionType } from '../types';

interface PrivacyEditorProps {
  imageSrc: string;
  boxes: RedactionBox[];
  censorStyle: CensorStyle;
  onChangeBoxes: (next: RedactionBox[]) => void;
  onChangeStyle: (style: CensorStyle) => void;
  onRunAiDetect?: () => Promise<void>;
  isDetecting?: boolean;
  compact?: boolean;
}

type DragMode =
  | { kind: 'move'; id: string; startX: number; startY: number; origX: number; origY: number }
  | { kind: 'resize'; id: string; startX: number; startY: number; origW: number; origH: number; origX: number; origY: number };

export function PrivacyEditor({
  imageSrc,
  boxes,
  censorStyle,
  onChangeBoxes,
  onChangeStyle,
  onRunAiDetect,
  isDetecting = false,
  compact = false,
}: PrivacyEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragMode | null>(null);
  const [showAllOutlines, setShowAllOutlines] = useState(true);

  const activeCount = boxes.filter((b) => b.enabled).length;

  const getPointerPct = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { px: 0, py: 0 };
    return {
      px: ((clientX - rect.left) / rect.width) * 100,
      py: ((clientY - rect.top) / rect.height) * 100,
    };
  };

  const handlePointerDownMove = (e: React.PointerEvent, box: RedactionBox) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const { px, py } = getPointerPct(e.clientX, e.clientY);
    setSelectedId(box.id);
    setDrag({
      kind: 'move',
      id: box.id,
      startX: px,
      startY: py,
      origX: box.x,
      origY: box.y,
    });
  };

  const handlePointerDownResize = (e: React.PointerEvent, box: RedactionBox) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const { px, py } = getPointerPct(e.clientX, e.clientY);
    setSelectedId(box.id);
    setDrag({
      kind: 'resize',
      id: box.id,
      startX: px,
      startY: py,
      origX: box.x,
      origY: box.y,
      origW: box.width,
      origH: box.height,
    });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const { px, py } = getPointerPct(e.clientX, e.clientY);
    const dx = px - drag.startX;
    const dy = py - drag.startY;

    onChangeBoxes(
      boxes.map((b) => {
        if (b.id !== drag.id) return b;
        if (drag.kind === 'move') {
          const nextX = Math.max(0, Math.min(100 - b.width, drag.origX + dx));
          const nextY = Math.max(0, Math.min(100 - b.height, drag.origY + dy));
          return { ...b, x: Math.round(nextX * 10) / 10, y: Math.round(nextY * 10) / 10 };
        }
        const nextW = Math.max(4, Math.min(100 - drag.origX, drag.origW + dx));
        const nextH = Math.max(3, Math.min(100 - drag.origY, drag.origH + dy));
        return { ...b, width: Math.round(nextW * 10) / 10, height: Math.round(nextH * 10) / 10 };
      })
    );
  };

  const handlePointerUp = () => {
    setDrag(null);
  };

  const addBox = (type: RedactionType) => {
    const newBox: RedactionBox = {
      id: `man_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      type,
      x: type === 'plate' ? 38 : 42,
      y: type === 'plate' ? 62 : 28,
      width: type === 'plate' ? 22 : 12,
      height: type === 'plate' ? 8 : 14,
      label: type === 'plate' ? 'Matrícula' : type === 'face' ? 'Rostro' : 'Zona libre',
      enabled: true,
    };
    onChangeBoxes([...boxes, newBox]);
    setSelectedId(newBox.id);
    setShowAllOutlines(true);
  };

  const toggleBox = (id: string) => {
    onChangeBoxes(boxes.map((b) => (b.id === id ? { ...b, enabled: !b.enabled } : b)));
  };

  const removeBox = (id: string) => {
    onChangeBoxes(boxes.filter((b) => b.id !== id));
    if (selectedId === id) setSelectedId(null);
  };

  const getCensorClass = (enabled: boolean) => {
    if (!enabled) return 'bg-transparent';
    if (censorStyle === 'black') return 'bg-[#0B0C0F]';
    if (censorStyle === 'pixelate') {
      return 'backdrop-blur-[14px] bg-[repeating-conic-gradient(#1f2937_0%_25%,#6b7280_0%_50%)] bg-[length:10px_10px] opacity-90';
    }
    return 'backdrop-blur-[18px] bg-white/25 dark:bg-zinc-900/25';
  };

  return (
    <div className="space-y-3">
      {/* Interactive Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
          <ShieldCheck className="w-4 h-4 text-[#DC2626] shrink-0" />
          <span className="font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
            {activeCount} {activeCount === 1 ? 'tapón activo' : 'tapones activos'}
          </span>
          <span aria-hidden="true">·</span>
          <span>Arrastra para mover o redimensionar</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onRunAiDetect && (
            <button
              type="button"
              onClick={onRunAiDetect}
              disabled={isDetecting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {isDetecting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-[#DC2626]" />
              )}
              {isDetecting ? 'Detectando...' : 'Detectar IA'}
            </button>
          )}
          <button
            type="button"
            onClick={() => addBox('plate')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
          >
            <RectangleHorizontal className="w-3.5 h-3.5" />
            Matrícula
          </button>
          <button
            type="button"
            onClick={() => addBox('face')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
          >
            <ScanFace className="w-3.5 h-3.5" />
            Rostro
          </button>
          <button
            type="button"
            onClick={() => addBox('manual')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Libre
          </button>
        </div>
      </div>

      {/* Interactive Image Surface */}
      <div
        ref={containerRef}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={() => setSelectedId(null)}
        className={`relative w-full overflow-hidden rounded-xl bg-zinc-950 select-none touch-none border border-zinc-200 dark:border-zinc-800 ${
          compact ? 'max-h-[46vh]' : 'max-h-[60vh]'
        } flex items-center justify-center`}
      >
        <div className="relative inline-block w-full">
          <img
            src={imageSrc}
            alt="Vista previa de censura de matrícula y rostros"
            draggable={false}
            referrerPolicy="no-referrer"
            className="block w-full h-auto max-h-[58vh] object-contain pointer-events-none"
          />

          {boxes.map((box) => {
            const isSelected = selectedId === box.id;
            const outlineColor = !box.enabled
              ? 'border-dashed border-zinc-400/70'
              : isSelected
              ? 'border-[#DC2626] ring-2 ring-[#DC2626]/40'
              : box.type === 'face'
              ? 'border-amber-400/80'
              : 'border-sky-400/80';

            return (
              <div
                key={box.id}
                onPointerDown={(e) => handlePointerDownMove(e, box)}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedId(box.id);
                }}
                style={{
                  left: `${box.x}%`,
                  top: `${box.y}%`,
                  width: `${box.width}%`,
                  height: `${box.height}%`,
                }}
                className={`absolute cursor-move transition-shadow ${
                  box.type === 'face' ? 'rounded-full' : 'rounded-md'
                } ${getCensorClass(box.enabled)} ${
                  showAllOutlines || isSelected ? `border-2 ${outlineColor}` : 'border border-transparent'
                }`}
              >
                {(showAllOutlines || isSelected) && (
                  <span className="absolute -top-5 left-0 px-1.5 py-0.5 text-[10px] font-semibold bg-zinc-950/90 text-white rounded whitespace-nowrap pointer-events-none">
                    {box.label}
                  </span>
                )}

                {isSelected && (
                  <div
                    onPointerDown={(e) => handlePointerDownResize(e, box)}
                    title="Redimensionar tapón"
                    className="absolute -right-2 -bottom-2 w-5 h-5 rounded-full bg-[#DC2626] border-2 border-white shadow cursor-nwse-resize"
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Style Switcher & Outline Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
          {(
            [
              { id: 'blur', label: 'Desenfoque' },
              { id: 'pixelate', label: 'Pixelado' },
              { id: 'black', label: 'Barra negra' },
            ] as Array<{ id: CensorStyle; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeStyle(opt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                censorStyle === opt.id
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowAllOutlines((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          {showAllOutlines ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          {showAllOutlines ? 'Ocultar guías' : 'Mostrar guías'}
        </button>
      </div>

      {/* List of redaction boxes for one-tap mobile toggling & deletion */}
      {boxes.length > 0 && (
        <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border-t border-b border-zinc-200 dark:border-zinc-800 max-h-40 overflow-y-auto">
          {boxes.map((box) => (
            <div
              key={box.id}
              onClick={() => setSelectedId(box.id)}
              className={`flex items-center justify-between gap-3 py-2 px-2 cursor-pointer transition-colors ${
                selectedId === box.id
                  ? 'bg-zinc-100 dark:bg-zinc-800/70'
                  : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0 text-xs">
                {box.type === 'face' ? (
                  <ScanFace className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <RectangleHorizontal className="w-4 h-4 text-sky-500 shrink-0" />
                )}
                <span className={`font-medium truncate ${!box.enabled ? 'line-through text-zinc-400' : 'text-zinc-900 dark:text-zinc-100'}`}>
                  {box.label}
                </span>
                <span className="text-zinc-400 font-mono-data shrink-0">
                  {Math.round(box.width)}×{Math.round(box.height)}%
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleBox(box.id);
                  }}
                  aria-label={box.enabled ? 'Desactivar tapón' : 'Activar tapón'}
                  className="p-1.5 rounded-md text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors"
                >
                  {box.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    removeBox(box.id);
                  }}
                  aria-label="Eliminar tapón"
                  className="p-1.5 rounded-md text-zinc-500 hover:text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
