import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { ArrowUpRight, ExternalLink, Globe, X } from 'lucide-react';
import type { RarityTier, SpotRecord } from '../types';
import { RARITY_COLORS, RARITY_LABELS_ES } from '../lib/showcase';

interface WorldMapViewProps {
  spots: SpotRecord[];
  currentUid: string | null;
  friendUids: Set<string>;
  isDark: boolean;
  onSelectSpot: (spot: SpotRecord) => void;
}

const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>';

function buildPinIcon(color: string, selected: boolean) {
  const size = selected ? 34 : 28;
  const ring = selected ? '0 0 0 4px rgba(220,38,38,0.35), 0 6px 18px rgba(0,0,0,0.55)' : '0 4px 12px rgba(0,0,0,0.45)';
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:999px;background:${color};border:2.5px solid #fff;box-shadow:${ring};display:flex;align-items:center;justify-content:center;transition:transform .15s ease;">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
    </div>`,
  });
}

export function WorldMapView({
  spots,
  currentUid,
  friendUids,
  isDark,
  onSelectSpot,
}: WorldMapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  const [scope, setScope] = useState<'all' | 'mine' | 'friends'>('all');
  const [rarityFilter, setRarityFilter] = useState<'all' | RarityTier>('all');
  const [activeSpot, setActiveSpot] = useState<SpotRecord | null>(null);

  const filtered = useMemo(() => {
    return spots.filter((s) => {
      if (scope === 'mine' && s.ownerId !== currentUid && !s.isLocal) return false;
      if (scope === 'friends' && !friendUids.has(s.ownerId)) return false;
      if (rarityFilter !== 'all' && s.rarityTier !== rarityFilter) return false;
      return true;
    });
  }, [spots, scope, rarityFilter, currentUid, friendUids]);

  const countriesCount = useMemo(() => {
    const set = new Set<string>();
    filtered.forEach((s) => {
      if (s.country) set.add(s.country);
    });
    return set.size;
  }, [filtered]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [41.9, 12.5],
      zoom: 3,
      zoomControl: false,
      attributionControl: true,
      worldCopyJump: true,
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    const tiles = L.tileLayer(OSM_TILES, {
      attribution: TILE_ATTR,
      maxZoom: 19,
    }).addTo(map);
    const group = L.layerGroup().addTo(map);
    map.on('click', () => setActiveSpot(null));

    mapRef.current = map;
    tileLayerRef.current = tiles;
    markersLayerRef.current = group;

    const timer = window.setTimeout(() => map.invalidateSize(), 120);
    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dark/light styling handled via CSS filter on .leaflet-tile-pane (no extra network reload)
  useEffect(() => {
    void isDark;
  }, [isDark]);

  // Update markers whenever filtered list or active spot changes
  useEffect(() => {
    const group = markersLayerRef.current;
    if (!group) return;
    group.clearLayers();
    filtered.forEach((spot) => {
      if (!Number.isFinite(spot.lat) || !Number.isFinite(spot.lng)) return;
      const pinColor = RARITY_COLORS[spot.rarityTier] || '#DC2626';
      const isSelected = activeSpot?.id === spot.id;
      const marker = L.marker([spot.lat, spot.lng], {
        icon: buildPinIcon(pinColor, isSelected),
        zIndexOffset: isSelected ? 500 : 10,
      });
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        setActiveSpot(spot);
        mapRef.current?.panTo([spot.lat, spot.lng], { animate: true });
      });
      marker.addTo(group);
    });
  }, [filtered, activeSpot]);

  const handleFitWorld = () => {
    const map = mapRef.current;
    if (!map) return;
    if (filtered.length === 0) {
      map.setView([40.4168, -3.7038], 3);
      return;
    }
    if (filtered.length === 1) {
      map.setView([filtered[0].lat, filtered[0].lng], 12);
      return;
    }
    const bounds = L.latLngBounds(filtered.map((s) => [s.lat, s.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [56, 56], maxZoom: 14 });
  };

  const googleMapsUrl = activeSpot
    ? `https://www.google.com/maps/search/?api=1&query=${activeSpot.lat},${activeSpot.lng}`
    : '';

  return (
    <div className="relative w-full h-[calc(100dvh-116px)] md:h-[calc(100dvh-64px)] min-h-[420px] bg-zinc-100 dark:bg-[#050608]">
      {/* Floating Filter Toolbar */}
      <div className="absolute top-3 left-3 right-3 z-[400] flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="flex flex-wrap items-center gap-2 pointer-events-auto">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/95 dark:bg-[#0D0F14]/95 border border-zinc-200 dark:border-zinc-800 shadow-lg backdrop-blur-md">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'mine', label: 'Míos' },
                { id: 'friends', label: 'Amigos' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScope(opt.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  scope === opt.id
                    ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950'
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
            aria-label="Filtrar por rareza"
            className="h-[38px] px-3 rounded-xl text-xs font-semibold bg-white/95 dark:bg-[#0D0F14]/95 text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-800 shadow-lg backdrop-blur-md focus:outline-none focus:ring-2 focus:ring-[#DC2626]/40"
          >
            <option value="all">Todas las categorías</option>
            {Object.entries(RARITY_LABELS_ES).map(([tier, label]) => (
              <option key={tier} value={tier}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2 pointer-events-auto">
          <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white/95 dark:bg-[#0D0F14]/95 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800 shadow-lg backdrop-blur-md tabular-nums">
            {filtered.length} spots · {countriesCount} {countriesCount === 1 ? 'país' : 'países'}
          </span>
          <button
            type="button"
            onClick={handleFitWorld}
            className="inline-flex items-center gap-1.5 px-3 h-[38px] rounded-xl text-xs font-semibold bg-white/95 dark:bg-[#0D0F14]/95 text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-800 shadow-lg hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 backdrop-blur-md"
          >
            <Globe className="w-3.5 h-3.5 text-[#DC2626]" />
            Encuadrar
          </button>
        </div>
      </div>

      {/* Free Interactive Leaflet Map (zero API key needed) */}
      <div ref={containerRef} className="w-full h-full" />

      {/* Active Spot Floating Preview Card with Open in Google Maps link */}
      {activeSpot && (
        <div className="absolute bottom-4 left-3 right-3 sm:left-4 sm:right-auto sm:w-96 z-[450] rounded-2xl bg-white dark:bg-[#0D0F14] border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
          <div className="relative h-40 w-full bg-zinc-950">
            {activeSpot.coverMediaType === 'video' ? (
              <video
                src={activeSpot.coverMediaUrl}
                muted
                playsInline
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                src={activeSpot.coverMediaUrl}
                alt={`${activeSpot.make} ${activeSpot.model}`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
            <button
              type="button"
              onClick={() => setActiveSpot(null)}
              aria-label="Cerrar vista previa"
              className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-black/65 text-white flex items-center justify-center hover:bg-black/85 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="absolute bottom-3 left-3.5 right-3.5 text-white">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-200/90">
                {RARITY_LABELS_ES[activeSpot.rarityTier]} · {activeSpot.year}
              </div>
              <h3 className="font-display text-lg font-extrabold leading-tight truncate">
                {activeSpot.make} {activeSpot.model}
              </h3>
            </div>
          </div>

          <div className="p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span className="truncate">{activeSpot.locationName}</span>
              <span className="font-mono-data shrink-0 ml-2">
                @{activeSpot.ownerHandle}
              </span>
            </div>

            {(activeSpot.productionTotalWorld || activeSpot.estimatedInCountry) && (
              <div className="text-xs text-zinc-700 dark:text-zinc-300 border-t border-zinc-100 dark:border-zinc-800 pt-2">
                {activeSpot.productionTotalWorld && (
                  <span className="tabular-nums">{activeSpot.productionTotalWorld}</span>
                )}
                {activeSpot.productionTotalWorld && activeSpot.estimatedInCountry && (
                  <span aria-hidden="true" className="mx-1.5 text-zinc-400">·</span>
                )}
                {activeSpot.estimatedInCountry && (
                  <span className="tabular-nums">{activeSpot.estimatedInCountry}</span>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onSelectSpot(activeSpot)}
                className="h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold transition-colors"
              >
                Ver ficha
                <ArrowUpRight className="w-4 h-4" />
              </button>
              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-900 dark:text-white text-xs font-semibold transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#DC2626]" />
                Google Maps
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
