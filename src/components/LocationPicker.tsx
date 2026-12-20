import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { ExternalLink, Loader2, LocateFixed, MapPin, Search } from 'lucide-react';

export interface SelectedLocation {
  lat: number;
  lng: number;
  locationName: string;
  city: string;
  country: string;
  countryCode: string;
}

interface LocationPickerProps {
  value: SelectedLocation;
  onChange: (next: SelectedLocation) => void;
  isDark: boolean;
}

interface NominatimItem {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    county?: string;
    country?: string;
    country_code?: string;
  };
}

const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

const pinIcon = L.divIcon({
  className: '',
  iconSize: [28, 28],
  iconAnchor: [14, 14],
  html: `<div style="width:28px;height:28px;border-radius:999px;background:#DC2626;border:2.5px solid #fff;box-shadow:0 4px 14px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;">
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
  </div>`,
});

export function LocationPicker({ value, onChange, isDark }: LocationPickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const [queryText, setQueryText] = useState(value.locationName || '');
  const [results, setResults] = useState<NominatimItem[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const lastPickedRef = useRef<string>(value.locationName || '');

  const reverseGeocode = async (lat: number, lng: number) => {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=es`
      );
      if (!res.ok) throw new Error('Reverse failed');
      const data = (await res.json()) as NominatimItem;
      const addr = data.address || {};
      const city = addr.city || addr.town || addr.village || addr.municipality || addr.county || '';
      const country = addr.country || '';
      const label = data.display_name || [city, country].filter(Boolean).join(', ') || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
      const next: SelectedLocation = {
        lat,
        lng,
        locationName: label,
        city,
        country,
        countryCode: (addr.country_code || '').toUpperCase(),
      };
      lastPickedRef.current = label;
      setQueryText(label);
      onChangeRef.current(next);
    } catch {
      const fallbackLabel = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
      lastPickedRef.current = fallbackLabel;
      setQueryText(fallbackLabel);
      onChangeRef.current({
        lat,
        lng,
        locationName: fallbackLabel,
        city: '',
        country: '',
        countryCode: '',
      });
    }
  };

  // Init Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [value.lat, value.lng],
      zoom: value.locationName ? 12 : 3,
      zoomControl: true,
      attributionControl: true,
    });
    const tiles = L.tileLayer(OSM_TILES, {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);
    const marker = L.marker([value.lat, value.lng], { icon: pinIcon }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      marker.setLatLng(e.latlng);
      void reverseGeocode(e.latlng.lat, e.latlng.lng);
    });

    mapRef.current = map;
    tileLayerRef.current = tiles;
    markerRef.current = marker;

    const timer = window.setTimeout(() => map.invalidateSize(), 150);
    return () => {
      window.clearTimeout(timer);
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void isDark;
  }, [isDark]);

  useEffect(() => {
    if (!markerRef.current || !mapRef.current) return;
    markerRef.current.setLatLng([value.lat, value.lng]);
    mapRef.current.panTo([value.lat, value.lng], { animate: true });
  }, [value.lat, value.lng]);

  // Free global Nominatim autocomplete search
  useEffect(() => {
    const trimmed = queryText.trim();
    if (trimmed.length < 3 || trimmed === lastPickedRef.current) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      setSearchError(null);
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&accept-language=es&q=${encodeURIComponent(trimmed)}`
        );
        if (!res.ok) throw new Error('search failed');
        const list = (await res.json()) as NominatimItem[];
        setResults(list);
        setShowDropdown(true);
      } catch {
        setSearchError('No se pudo buscar ahora. Puedes tocar directamente el mapa.');
        setResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 400);

    return () => window.clearTimeout(timer);
  }, [queryText]);

  const handleSelectItem = (item: NominatimItem) => {
    const lat = Number(item.lat);
    const lng = Number(item.lon);
    const addr = item.address || {};
    const city = addr.city || addr.town || addr.village || addr.municipality || addr.county || '';
    const country = addr.country || '';
    lastPickedRef.current = item.display_name;
    setQueryText(item.display_name);
    setShowDropdown(false);
    setResults([]);
    mapRef.current?.setView([lat, lng], 13);
    onChange({
      lat,
      lng,
      locationName: item.display_name,
      city,
      country,
      countryCode: (addr.country_code || '').toUpperCase(),
    });
  };

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      setSearchError('Tu navegador no admite geolocalización.');
      return;
    }
    setIsLocating(true);
    setSearchError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        mapRef.current?.setView([pos.coords.latitude, pos.coords.longitude], 15);
        await reverseGeocode(pos.coords.latitude, pos.coords.longitude);
        setIsLocating(false);
      },
      () => {
        setSearchError('No se pudo obtener tu ubicación actual. Toca el mapa para elegirla.');
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="space-y-3">
      {/* Search + GPS row */}
      <div className="flex items-stretch gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={queryText}
            onChange={(e) => {
              setQueryText(e.target.value);
              setShowDropdown(true);
            }}
            placeholder="Buscar ciudad, calle o país en todo el mundo..."
            className="w-full h-11 pl-9 pr-9 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#DC2626]/40 focus:border-[#DC2626]"
          />
          {isSearching && (
            <Loader2 className="w-4 h-4 text-zinc-400 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
          )}

          {showDropdown && results.length > 0 && (
            <div className="absolute left-0 right-0 top-12 z-[500] rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#0D0F14] shadow-xl overflow-hidden max-h-60 overflow-y-auto">
              {results.map((item) => (
                <button
                  key={item.place_id}
                  type="button"
                  onClick={() => handleSelectItem(item)}
                  className="w-full text-left px-3.5 py-2.5 flex items-start gap-2.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors border-b last:border-b-0 border-zinc-100 dark:border-zinc-800"
                >
                  <MapPin className="w-4 h-4 text-[#DC2626] mt-0.5 shrink-0" />
                  <span className="text-xs text-zinc-900 dark:text-zinc-100 line-clamp-2">
                    {item.display_name}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleUseCurrentGps}
          disabled={isLocating}
          title="Usar mi ubicación actual"
          className="h-11 px-3.5 inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {isLocating ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <LocateFixed className="w-4 h-4 text-[#DC2626]" />
          )}
          <span className="hidden sm:inline">Mi GPS</span>
        </button>
      </div>

      {searchError && (
        <p className="text-xs text-amber-600 dark:text-amber-400">{searchError}</p>
      )}

      {/* Free interactive Leaflet pin picker */}
      <div className="h-56 w-full rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-800 relative">
        <div ref={containerRef} className="w-full h-full" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
        <span>Toca cualquier punto del mapa para ajustar el pin</span>
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${value.lat},${value.lng}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-mono-data text-[#DC2626] hover:underline"
        >
          {value.lat.toFixed(4)}, {value.lng.toFixed(4)}
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}
