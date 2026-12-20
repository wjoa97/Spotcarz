import { GoogleGenAI } from '@google/genai';

interface R2PutOptions {
  httpMetadata?: { contentType?: string };
}

interface R2ObjectBody {
  body: ReadableStream | null;
  httpMetadata?: { contentType?: string };
  size: number;
}

interface R2BucketLike {
  put(key: string, value: ArrayBuffer | Uint8Array, options?: R2PutOptions): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
}

interface FetcherLike {
  fetch(request: Request): Promise<Response>;
}

interface WorkerEnv {
  GEMINI_API_KEY?: string;
  ASSETS: FetcherLike;
  MEDIA_BUCKET?: R2BucketLike;
}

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

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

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

function base64ToBytes(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function normalizeBoxes(rawBoxes: unknown) {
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
      const label =
        typeof b.label === 'string' && b.label.trim()
          ? b.label.trim().slice(0, 40)
          : type === 'face'
            ? 'Rostro'
            : 'Matrícula';
      return {
        id: `ai_${type}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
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

function createAiClient(env: WorkerEnv): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: env.GEMINI_API_KEY,
    httpOptions: { headers: { 'User-Agent': 'spotcarz-worker' } },
  });
}

async function handleApi(request: Request, env: WorkerEnv, pathname: string): Promise<Response> {
  if (pathname === '/api/health' && request.method === 'GET') {
    return jsonResponse({ ok: true, runtime: 'cloudflare-worker', hasGeminiKey: Boolean(env.GEMINI_API_KEY) });
  }

  // Media upload (uses optional R2 binding MEDIA_BUCKET)
  if (pathname === '/api/media/upload' && request.method === 'POST') {
    if (!env.MEDIA_BUCKET) {
      return jsonResponse(
        { error: 'Almacenamiento R2 aún no configurado. Vincula un bucket R2 llamado MEDIA_BUCKET en Cloudflare.' },
        503
      );
    }
    try {
      const body = (await request.json()) as { dataUrl?: string; mimeType?: string };
      if (!body.dataUrl || typeof body.dataUrl !== 'string') {
        return jsonResponse({ error: 'Falta el archivo media.' }, 400);
      }
      const parsed = parseDataUrl(body.dataUrl, body.mimeType || 'image/jpeg');
      const ext = ALLOWED_MEDIA_MIME.get(parsed.mimeType);
      if (!ext) {
        return jsonResponse({ error: `Formato no compatible: ${parsed.mimeType}` }, 400);
      }
      const bytes = base64ToBytes(parsed.base64);
      const id = `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      const filename = `${id}.${ext}`;
      await env.MEDIA_BUCKET.put(filename, bytes, { httpMetadata: { contentType: parsed.mimeType } });
      return jsonResponse({ id, url: `/api/media/${filename}`, mimeType: parsed.mimeType, size: bytes.byteLength });
    } catch {
      return jsonResponse({ error: 'No se pudo guardar el archivo multimedia.' }, 500);
    }
  }

  if (pathname.startsWith('/api/media/') && request.method === 'GET') {
    const filename = pathname.slice('/api/media/'.length);
    if (!/^m_[a-zA-Z0-9_]+\.(jpg|png|webp|gif|mp4|webm|mov)$/.test(filename)) {
      return new Response('Invalid media ID', { status: 400 });
    }
    if (!env.MEDIA_BUCKET) {
      return new Response('R2 not configured', { status: 503 });
    }
    const obj = await env.MEDIA_BUCKET.get(filename);
    if (!obj || !obj.body) {
      return new Response('Media not found', { status: 404 });
    }
    const ext = filename.split('.').pop() || 'jpg';
    return new Response(obj.body, {
      status: 200,
      headers: {
        'Content-Type': obj.httpMetadata?.contentType || EXT_TO_MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'public, max-age=86400',
      },
    });
  }

  if (pathname === '/api/analyze-car' && request.method === 'POST') {
    if (!env.GEMINI_API_KEY) {
      return jsonResponse(
        { error: 'Falta configurar GEMINI_API_KEY en Cloudflare (Configuración → Variables y secretos → Secreto).' },
        503
      );
    }
    try {
      const body = (await request.json()) as { imageBase64?: string; mimeType?: string; country?: string };
      if (!body.imageBase64 || typeof body.imageBase64 !== 'string') {
        return jsonResponse({ error: 'Se requiere una imagen del coche.' }, 400);
      }
      const parsed = parseDataUrl(body.imageBase64, body.mimeType || 'image/jpeg');
      const targetCountry = typeof body.country === 'string' && body.country.trim() ? body.country.trim().slice(0, 80) : 'España';
      const prompt = `Analiza cuidadosamente esta fotografía de un coche (car spotting). Responde SIEMPRE en español.

1. Identifica el vehículo principal con la máxima precisión posible: marca (make), modelo exacto (model), versión/acabado exacto (trim), año aproximado (year), generación/chasis (generation, ej. 992, F8, W223), color exterior (color), carrocería (bodyStyle).
2. Clasifica su rareza (rarityTier): exactamente uno de ['Hypercar', 'Limited', 'Exotic', 'GT', 'Classic', 'Rare', 'Common'].
3. Proporciona sus especificaciones técnicas reales: motor (engine), potencia en CV (horsepower), par (torque), 0 a 100 km/h (zeroToHundred), velocidad máxima (topSpeed), transmisión (transmission), tracción (drivetrain), peso aproximado (weight), país de origen de la marca (countryOfOrigin).
4. Estima con rigor:
   - productionTotalWorld: cuántas unidades se fabricaron o existen en el mundo.
   - estimatedInCountry: cuántas unidades se estima que existen en ${targetCountry}.
   - rarityNotes: 1-2 frases breves sobre su exclusividad o dato curioso para spotters.
5. Detecta TODAS las matrículas visibles y TODOS los rostros humanos visibles. Devuelve cajas en PORCENTAJES (0 a 100): x, y, width, height, con un pequeño margen cómodo.`;

      const ai = createAiClient(env);
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: [
          {
            type: 'image',
            mime_type: parsed.mimeType.startsWith('image/') ? parsed.mimeType : 'image/jpeg',
            data: parsed.base64,
          },
          { type: 'text', text: prompt },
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
              rarityTier: { type: 'string', enum: ['Hypercar', 'Limited', 'Exotic', 'GT', 'Classic', 'Rare', 'Common'] },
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
            required: ['make', 'model', 'year', 'rarityTier', 'engine', 'horsepower', 'productionTotalWorld', 'estimatedInCountry', 'redactions'],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return jsonResponse({ error: 'La IA no devolvió datos para esta imagen.' }, 502);
      }
      const data = JSON.parse(rawText) as Record<string, unknown>;
      return jsonResponse({
        ...data,
        year: clamp(Math.round(Number(data.year || new Date().getFullYear())), 1886, 2035),
        redactions: normalizeBoxes(data.redactions),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('API_KEY') || msg.includes('401') || msg.includes('403')) {
        return jsonResponse({ error: 'Revisa que GEMINI_API_KEY sea válida en Cloudflare.' }, 502);
      }
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        return jsonResponse({ error: 'Límite temporal de solicitudes de IA alcanzado.' }, 429);
      }
      return jsonResponse({ error: 'No se pudo identificar el coche automáticamente. Puedes editar los campos manualmente.' }, 500);
    }
  }

  if (pathname === '/api/detect-privacy' && request.method === 'POST') {
    if (!env.GEMINI_API_KEY) {
      return jsonResponse({ error: 'Falta configurar GEMINI_API_KEY en Cloudflare.' }, 503);
    }
    try {
      const body = (await request.json()) as { imageBase64?: string; mimeType?: string };
      if (!body.imageBase64 || typeof body.imageBase64 !== 'string') {
        return jsonResponse({ error: 'Se requiere una imagen.' }, 400);
      }
      const parsed = parseDataUrl(body.imageBase64, body.mimeType || 'image/jpeg');
      const ai = createAiClient(env);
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
            text: 'Detecta TODAS las matrículas de vehículos (type: "plate") y TODOS los rostros humanos visibles (type: "face") en esta foto. Devuelve cajas en PORCENTAJES (0 a 100): x, y, width, height, con un margen ligero.',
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
      if (!rawText) return jsonResponse({ redactions: [] });
      const data = JSON.parse(rawText) as { redactions?: unknown };
      return jsonResponse({ redactions: normalizeBoxes(data.redactions) });
    } catch {
      return jsonResponse({ error: 'No se pudo ejecutar la detección de privacidad.' }, 500);
    }
  }

  if (pathname === '/api/lookup-car-stats' && request.method === 'POST') {
    if (!env.GEMINI_API_KEY) {
      return jsonResponse({ error: 'Falta configurar GEMINI_API_KEY en Cloudflare.' }, 503);
    }
    try {
      const body = (await request.json()) as {
        make?: string;
        model?: string;
        trim?: string;
        year?: number | string;
        country?: string;
      };
      if (!body.make || !body.model) {
        return jsonResponse({ error: 'Indica marca y modelo.' }, 400);
      }
      const targetCountry = typeof body.country === 'string' && body.country.trim() ? body.country.trim().slice(0, 80) : 'España';
      const fullName = `${body.make} ${body.model} ${body.trim || ''} ${body.year || ''}`.trim();
      const ai = createAiClient(env);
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
              rarityTier: { type: 'string', enum: ['Hypercar', 'Limited', 'Exotic', 'GT', 'Classic', 'Rare', 'Common'] },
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
      if (!rawText) return jsonResponse({ error: 'Sin respuesta del servicio de datos.' }, 502);
      return jsonResponse(JSON.parse(rawText));
    } catch {
      return jsonResponse({ error: 'No se pudieron actualizar las especificaciones.' }, 500);
    }
  }

  return jsonResponse({ error: 'Ruta API no encontrada.' }, 404);
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApi(request, env, url.pathname);
    }
    return env.ASSETS.fetch(request);
  },
};
