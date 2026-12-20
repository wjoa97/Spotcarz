import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const UPLOAD_DIR = path.resolve(__dirname, 'data', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const ALLOWED_MEDIA_MIME = new Map<string, string>([
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['video/mp4', 'mp4'],
  ['video/webm', 'webm'],
  ['video/quicktime', 'mov'],
]);

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
};

const app = express();
app.use(express.json({ limit: '50mb' }));

// Helper to strip data URL prefix if present
function parseDataUrl(input: string, fallbackMime = 'image/jpeg'): { mimeType: string; base64: string } {
  const match = input.match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1].toLowerCase(), base64: match[2] };
  }
  return { mimeType: fallbackMime.toLowerCase(), base64: input };
}

function clamp(num: number, min: number, max: number): number {
  if (!Number.isFinite(num)) return min;
  return Math.max(min, Math.min(max, num));
}

function normalizeBoxes(rawBoxes: unknown): Array<{
  id: string;
  type: 'plate' | 'face' | 'manual';
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  enabled: boolean;
}> {
  if (!Array.isArray(rawBoxes)) return [];
  return rawBoxes
    .slice(0, 30)
    .map((item, idx) => {
      if (!item || typeof item !== 'object') return null;
      const b = item as Record<string, unknown>;
      const type: 'plate' | 'face' | 'manual' =
        b.type === 'face' ? 'face' : b.type === 'manual' ? 'manual' : 'plate';
      const x = clamp(Number(b.x ?? 0), 0, 96);
      const y = clamp(Number(b.y ?? 0), 0, 96);
      const width = clamp(Number(b.width ?? 8), 2, 100 - x);
      const height = clamp(Number(b.height ?? 5), 2, 100 - y);
      const label = typeof b.label === 'string' && b.label.trim() ? b.label.trim().slice(0, 40) : type === 'face' ? 'Rostro' : 'Matrícula';
      return {
        id: `ai_${type}_${idx}_${crypto.randomBytes(2).toString('hex')}`,
        type,
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        width: Math.round(width * 10) / 10,
        height: Math.round(height * 10) / 10,
        label,
        enabled: true,
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Upload image or video to server media store
app.post('/api/media/upload', (req, res) => {
  try {
    const { dataUrl, mimeType: providedMime } = req.body as { dataUrl?: string; mimeType?: string };
    if (!dataUrl || typeof dataUrl !== 'string') {
      return res.status(400).json({ error: 'Falta el archivo media.' });
    }
    const parsed = parseDataUrl(dataUrl, providedMime || 'image/jpeg');
    const ext = ALLOWED_MEDIA_MIME.get(parsed.mimeType);
    if (!ext) {
      return res.status(400).json({ error: `Formato no compatible: ${parsed.mimeType}` });
    }
    const buffer = Buffer.from(parsed.base64, 'base64');
    const maxBytes = parsed.mimeType.startsWith('video/') ? 30 * 1024 * 1024 : 12 * 1024 * 1024;
    if (buffer.length === 0 || buffer.length > maxBytes) {
      return res.status(413).json({ error: 'El archivo supera el límite permitido.' });
    }
    const id = `m_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
    const filename = `${id}.${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), buffer);
    return res.json({
      id,
      url: `/api/media/${filename}`,
      mimeType: parsed.mimeType,
      size: buffer.length,
    });
  } catch (err) {
    console.error('Media upload error:', err);
    return res.status(500).json({ error: 'No se pudo guardar el archivo multimedia.' });
  }
});

// Serve media files with Range support for smooth mobile & desktop video playback
app.get('/api/media/:filename', (req, res) => {
  const filename = req.params.filename;
  if (!/^m_[a-zA-Z0-9_]+\.(jpg|png|webp|gif|mp4|webm|mov)$/.test(filename)) {
    return res.status(400).send('Invalid media ID');
  }
  const filePath = path.join(UPLOAD_DIR, filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).send('Media not found');
  }
  const ext = filename.split('.').pop() || 'jpg';
  const contentType = EXT_TO_MIME[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);
  const range = req.headers.range;

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'public, max-age=86400');

  if (range && contentType.startsWith('video/')) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    if (start >= stat.size || end >= stat.size || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`);
      return res.end();
    }
    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
    res.setHeader('Content-Length', chunkSize);
    res.setHeader('Content-Type', contentType);
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.setHeader('Content-Length', stat.size);
  res.setHeader('Content-Type', contentType);
  fs.createReadStream(filePath).pipe(res);
});

// AI Car Identification + Specs + Rarity + Privacy Detection (plates & faces)
app.post('/api/analyze-car', async (req, res) => {
  try {
    const { imageBase64, mimeType, country } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      country?: string;
    };
    if (!imageBase64 || typeof imageBase64 !== 'string') {
      return res.status(400).json({ error: 'Se requiere una imagen del coche.' });
    }
    const parsed = parseDataUrl(imageBase64, mimeType || 'image/jpeg');
    const targetCountry = typeof country === 'string' && country.trim() ? country.trim().slice(0, 80) : 'España';

    const prompt = `Analiza cuidadosamente esta fotografía de un coche (car spotting). Responde SIEMPRE en español.

1. Identifica el vehículo principal con la máxima precisión posible: marca (make), modelo exacto (model), versión/acabado exacto (trim), año aproximado (year), generación/chasis (generation, ej. 992, F8, W223), color exterior (color), carrocería (bodyStyle).
2. Clasifica su rareza (rarityTier): exactamente uno de ['Hypercar', 'Limited', 'Exotic', 'GT', 'Classic', 'Rare', 'Common'].
3. Proporciona sus especificaciones técnicas reales: motor (engine), potencia en CV (horsepower), par (torque), 0 a 100 km/h (zeroToHundred), velocidad máxima (topSpeed), transmisión (transmission), tracción (drivetrain), peso aproximado (weight), país de origen de la marca (countryOfOrigin).
4. Estima con rigor:
   - productionTotalWorld: cuántas unidades se fabricaron o existen en el mundo (ej. "~500 unidades fabricadas", "~3.200 unidades aprox.").
   - estimatedInCountry: cuántas unidades se estima que existen en ${targetCountry} (ej. "~15-25 unidades estimadas en España").
   - rarityNotes: 1-2 frases breves sobre su exclusividad, motorización o dato curioso para spotters.
5. Detecta TODAS las matrículas visibles (delanteras, traseras, del coche principal y de coches cercanos si son legibles) y TODOS los rostros humanos visibles (conductores, pasajeros, peatones).
   Para cada detección devuelve un bounding box en PORCENTAJES (0 a 100) respecto al tamaño total de la imagen:
   - x: porcentaje desde el borde izquierdo hasta el borde izquierdo del objeto (0-100)
   - y: porcentaje desde el borde superior hasta el borde superior del objeto (0-100)
   - width: ancho del objeto en porcentaje (0-100)
   - height: alto del objeto en porcentaje (0-100)
   Da un pequeño margen cómodo (+1.5% en placas y +1% en rostros) para que la censura los tape por completo.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        {
          type: 'image',
          mime_type: parsed.mimeType.startsWith('image/') ? parsed.mimeType : 'image/jpeg',
          data: parsed.base64,
        },
        {
          type: 'text',
          text: prompt,
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            make: { type: 'string' },
            model: { type: 'string' },
            trim: { type: 'string' },
            year: { type: 'number' },
            generation: { type: 'string' },
            color: { type: 'string' },
            bodyStyle: { type: 'string' },
            rarityTier: {
              type: 'string',
              enum: ['Hypercar', 'Limited', 'Exotic', 'GT', 'Classic', 'Rare', 'Common'],
            },
            confidence: { type: 'number' },
            engine: { type: 'string' },
            horsepower: { type: 'string' },
            torque: { type: 'string' },
            zeroToHundred: { type: 'string' },
            topSpeed: { type: 'string' },
            transmission: { type: 'string' },
            drivetrain: { type: 'string' },
            weight: { type: 'string' },
            countryOfOrigin: { type: 'string' },
            productionTotalWorld: { type: 'string' },
            estimatedInCountry: { type: 'string' },
            rarityNotes: { type: 'string' },
            redactions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  type: { type: 'string', enum: ['plate', 'face'] },
                  x: { type: 'number' },
                  y: { type: 'number' },
                  width: { type: 'number' },
                  height: { type: 'number' },
                  label: { type: 'string' },
                },
                required: ['type', 'x', 'y', 'width', 'height', 'label'],
              },
            },
          },
          required: [
            'make',
            'model',
            'year',
            'rarityTier',
            'engine',
            'horsepower',
            'productionTotalWorld',
            'estimatedInCountry',
            'redactions',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      return res.status(502).json({ error: 'La IA no devolvió datos para esta imagen.' });
    }
    const data = JSON.parse(rawText);
    return res.json({
      ...data,
      year: clamp(Math.round(Number(data.year || new Date().getFullYear())), 1886, 2035),
      redactions: normalizeBoxes(data.redactions),
    });
  } catch (err) {
    console.error('Analyze car error:', err);
    const message = err instanceof Error ? err.message : 'Error al analizar la fotografía con IA.';
    if (message.includes('API_KEY') || message.includes('403') || message.includes('401')) {
      return res.status(502).json({ error: 'Revisa la clave de Gemini en Settings > Secrets.' });
    }
    if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
      return res.status(429).json({ error: 'Límite de solicitudes de IA alcanzado temporalmente.' });
    }
    return res.status(500).json({ error: 'No se pudo identificar el coche automáticamente. Puedes introducir los datos manualmente.' });
  }
});

// Privacy-only detection for additional photos in a spot gallery
app.post('/api/detect-privacy', async (req, res) => {
  try {
    const { imageBase64, mimeType } = req.body as { imageBase64?: string; mimeType?: string };
    if (!imageBase64 || typeof imageBase64 !== 'string') {
      return res.status(400).json({ error: 'Se requiere una imagen.' });
    }
    const parsed = parseDataUrl(imageBase64, mimeType || 'image/jpeg');
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        {
          type: 'image',
          mime_type: parsed.mimeType.startsWith('image/') ? parsed.mimeType : 'image/jpeg',
          data: parsed.base64,
        },
        {
          type: 'text',
          text: `Detecta TODAS las matrículas de vehículos (type: "plate") y TODOS los rostros humanos visibles (type: "face") en esta foto. Devuelve cajas en PORCENTAJES (0 a 100): x (izquierda), y (arriba), width (ancho), height (alto). Añade un margen ligero para asegurar que quedan completamente cubiertos. Si no hay matrículas ni rostros, devuelve un array vacío.`,
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            redactions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  type: { type: 'string', enum: ['plate', 'face'] },
                  x: { type: 'number' },
                  y: { type: 'number' },
                  width: { type: 'number' },
                  height: { type: 'number' },
                  label: { type: 'string' },
                },
                required: ['type', 'x', 'y', 'width', 'height', 'label'],
              },
            },
          },
          required: ['redactions'],
        },
      },
    });
    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      return res.json({ redactions: [] });
    }
    const data = JSON.parse(rawText);
    return res.json({ redactions: normalizeBoxes(data.redactions) });
  } catch (err) {
    console.error('Detect privacy error:', err);
    return res.status(500).json({ error: 'No se pudo ejecutar la detección de privacidad.' });
  }
});

// Lookup/refresh specs and rarity when user manually edits car make/model/year or location country
app.post('/api/lookup-car-stats', async (req, res) => {
  try {
    const { make, model, trim, year, country } = req.body as {
      make?: string;
      model?: string;
      trim?: string;
      year?: number | string;
      country?: string;
    };
    if (!make || !model) {
      return res.status(400).json({ error: 'Indica marca y modelo.' });
    }
    const targetCountry = typeof country === 'string' && country.trim() ? country.trim().slice(0, 80) : 'España';
    const fullName = `${make} ${model} ${trim || ''} ${year || ''}`.trim();

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Proporciona la ficha técnica y estimación de producción/rareza real en español para el coche: ${fullName}. Indica especialmente cuántas unidades existen en el mundo (productionTotalWorld) y una estimación realista en ${targetCountry} (estimatedInCountry).`,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            generation: { type: 'string' },
            bodyStyle: { type: 'string' },
            rarityTier: {
              type: 'string',
              enum: ['Hypercar', 'Limited', 'Exotic', 'GT', 'Classic', 'Rare', 'Common'],
            },
            engine: { type: 'string' },
            horsepower: { type: 'string' },
            torque: { type: 'string' },
            zeroToHundred: { type: 'string' },
            topSpeed: { type: 'string' },
            transmission: { type: 'string' },
            drivetrain: { type: 'string' },
            weight: { type: 'string' },
            countryOfOrigin: { type: 'string' },
            productionTotalWorld: { type: 'string' },
            estimatedInCountry: { type: 'string' },
            rarityNotes: { type: 'string' },
          },
          required: ['rarityTier', 'engine', 'horsepower', 'productionTotalWorld', 'estimatedInCountry'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      return res.status(502).json({ error: 'Sin respuesta del servicio de datos.' });
    }
    return res.json(JSON.parse(rawText));
  } catch (err) {
    console.error('Lookup car stats error:', err);
    return res.status(500).json({ error: 'No se pudieron actualizar las especificaciones.' });
  }
});

// Server-side reverse geocoding proxy (uses Geocoding REST API when key available)
app.get('/api/geocode', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return res.status(400).json({ error: 'Coordenadas no válidas.' });
  }
  const key = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
  if (key) {
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&language=es&key=${encodeURIComponent(key)}`;
      const response = await fetch(url);
      if (response.status === 429) {
        return res.status(429).json({ error: 'RESOURCE_EXHAUSTED' });
      }
      const data = (await response.json()) as {
        status?: string;
        results?: Array<{
          formatted_address?: string;
          address_components?: Array<{ long_name: string; short_name: string; types: string[] }>;
        }>;
      };
      if (data.status === 'OVER_QUERY_LIMIT') {
        return res.status(429).json({ error: 'RESOURCE_EXHAUSTED' });
      }
      const first = data.results?.[0];
      if (first) {
        const comps = first.address_components || [];
        const cityComp = comps.find((c) => c.types.includes('locality') || c.types.includes('administrative_area_level_2'));
        const countryComp = comps.find((c) => c.types.includes('country'));
        return res.json({
          locationName: first.formatted_address || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
          city: cityComp?.long_name || '',
          country: countryComp?.long_name || '',
          countryCode: countryComp?.short_name || '',
        });
      }
    } catch (err) {
      console.error('Geocode proxy error:', err);
    }
  }
  return res.json({
    locationName: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    city: '',
    country: '',
    countryCode: '',
  });
});

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Spotcarz server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
