import type { CensorStyle, RedactionBox } from '../types';

/** Compress an uploaded/captured image cleanly before AI analysis and server upload */
export function compressImageToDataUrl(
  fileOrDataUrl: File | Blob | string,
  maxDimension = 1600,
  quality = 0.86
): Promise<{ dataUrl: string; mimeType: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    let objectUrl: string | null = null;
    img.onload = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      let { naturalWidth: w, naturalHeight: h } = img;
      if (w > maxDimension || h > maxDimension) {
        const scale = maxDimension / Math.max(w, h);
        w = Math.round(w * scale);
        h = Math.round(h * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('No se pudo inicializar el lienzo.'));
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      resolve({ dataUrl, mimeType: 'image/jpeg', width: w, height: h });
    };
    img.onerror = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new Error('No se pudo leer la imagen seleccionada.'));
    };

    if (typeof fileOrDataUrl === 'string') {
      img.src = fileOrDataUrl;
    } else {
      objectUrl = URL.createObjectURL(fileOrDataUrl);
      img.src = objectUrl;
    }
  });
}

/** Read a video File/Blob as a data URL for upload to Express */
export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Bake active privacy redaction boxes (blur, pixelate, or solid black)
 * directly onto an image so the saved media hides plates & faces permanently.
 */
export function bakeRedactionsToDataUrl(
  imageSrc: string,
  boxes: RedactionBox[],
  style: CensorStyle
): Promise<string> {
  const active = boxes.filter((b) => b.enabled);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Canvas no disponible.'));

      ctx.drawImage(img, 0, 0, w, h);

      for (const box of active) {
        const bx = Math.max(0, (box.x / 100) * w);
        const by = Math.max(0, (box.y / 100) * h);
        const bw = Math.min(w - bx, (box.width / 100) * w);
        const bh = Math.min(h - by, (box.height / 100) * h);
        if (bw < 2 || bh < 2) continue;

        ctx.save();
        // Rounded rect clip matching face oval/plate look
        const radius = box.type === 'face' ? Math.min(bw, bh) * 0.45 : Math.min(bw, bh) * 0.14;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, radius);
        ctx.clip();

        if (style === 'black') {
          ctx.fillStyle = '#0B0C0F';
          ctx.fillRect(bx, by, bw, bh);
        } else if (style === 'pixelate') {
          const sampleSize = Math.max(4, Math.round(Math.max(bw, bh) / 10));
          const tempW = Math.max(2, Math.round(bw / sampleSize));
          const tempH = Math.max(2, Math.round(bh / sampleSize));
          const off = document.createElement('canvas');
          off.width = tempW;
          off.height = tempH;
          const offCtx = off.getContext('2d');
          if (offCtx) {
            offCtx.drawImage(img, bx, by, bw, bh, 0, 0, tempW, tempH);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(off, 0, 0, tempW, tempH, bx, by, bw, bh);
            ctx.imageSmoothingEnabled = true;
          }
        } else {
          // Gaussian blur + subtle frosted tint for crisp plate/face anonymization
          const blurPx = Math.max(10, Math.round(Math.min(bw, bh) * 0.28));
          ctx.filter = `blur(${blurPx}px)`;
          ctx.drawImage(
            img,
            Math.max(0, bx - blurPx),
            Math.max(0, by - blurPx),
            Math.min(w, bw + blurPx * 2),
            Math.min(h, bh + blurPx * 2),
            bx - blurPx,
            by - blurPx,
            bw + blurPx * 2,
            bh + blurPx * 2
          );
          ctx.filter = 'none';
          ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
          ctx.fillRect(bx, by, bw, bh);
        }
        ctx.restore();
      }

      resolve(canvas.toDataURL('image/jpeg', 0.88));
    };
    img.onerror = () => reject(new Error('No se pudo aplicar la censura a la imagen.'));
    img.src = imageSrc;
  });
}

/** Upload a dataUrl image or video to the Express media store */
export async function uploadMediaToServer(dataUrl: string, mimeType: string): Promise<string> {
  const res = await fetch('/api/media/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dataUrl, mimeType }),
  });
  const text = await res.text();
  let data: { url?: string; error?: string } = {};
  try {
    data = text ? (JSON.parse(text) as { url?: string; error?: string }) : {};
  } catch {
    throw new Error('El servidor de subida no está disponible todavía. Intenta más tarde.');
  }
  if (!res.ok || !data.url) {
    throw new Error(data.error || 'Error al subir el archivo multimedia.');
  }
  return data.url;
}
