import React, { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Square, Video, X, AlertCircle } from 'lucide-react';

interface CameraModalProps {
  open: boolean;
  onClose: () => void;
  onCaptureMedia: (blob: Blob, type: 'image' | 'video', mimeType: string) => void;
}

export function CameraModal({ open, onClose, onCaptureMedia }: CameraModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);

  const [mode, setMode] = useState<'photo' | 'video'>('photo');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [capturedCount, setCapturedCount] = useState(0);

  const stopStream = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setIsRecording(false);
    setRecSeconds(0);
  };

  useEffect(() => {
    if (!open) {
      stopStream();
      setCapturedCount(0);
      setError(null);
      return;
    }

    let cancelled = false;
    setError(null);

    async function start() {
      stopStream();
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Tu navegador no permite abrir la cámara en directo.');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: mode === 'video',
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'No se pudo acceder a la cámara.';
        if (!cancelled) setError(msg);
      }
    }

    void start();
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facingMode, mode]);

  if (!open) return null;

  const takePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (blob) {
          onCaptureMedia(blob, 'image', 'image/jpeg');
          setCapturedCount((c) => c + 1);
        }
      },
      'image/jpeg',
      0.9
    );
  };

  const toggleRecording = () => {
    if (isRecording) {
      recorderRef.current?.stop();
      setIsRecording(false);
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      setError('La grabación de vídeo no está disponible en este dispositivo.');
      return;
    }
    const preferredType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : MediaRecorder.isTypeSupported('video/mp4')
      ? 'video/mp4'
      : 'video/webm';

    chunksRef.current = [];
    const recorder = new MediaRecorder(stream, { mimeType: preferredType });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      const mime = preferredType.startsWith('video/mp4') ? 'video/mp4' : 'video/webm';
      const blob = new Blob(chunksRef.current, { type: mime });
      if (blob.size > 0) {
        onCaptureMedia(blob, 'video', mime);
        setCapturedCount((c) => c + 1);
      }
      setRecSeconds(0);
    };

    recorderRef.current = recorder;
    recorder.start(200);
    setIsRecording(true);
    setRecSeconds(0);
    timerRef.current = window.setInterval(() => {
      setRecSeconds((s) => s + 1);
    }, 1000);
  };

  const handleFallbackFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    files.forEach((f) => {
      const isVideo = f.type.startsWith('video/');
      onCaptureMedia(f, isVideo ? 'video' : 'image', f.type || (isVideo ? 'video/mp4' : 'image/jpeg'));
      setCapturedCount((c) => c + 1);
    });
    e.target.value = '';
  };

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col">
      {/* Top Bar */}
      <div className="flex items-center justify-between px-4 py-3 pt-safe bg-black/70 text-white z-10">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-2 text-sm font-medium hover:text-zinc-300"
        >
          <X className="w-5 h-5" />
          Listo {capturedCount > 0 ? `(${capturedCount})` : ''}
        </button>

        {isRecording && (
          <div className="font-mono-data text-xs font-semibold text-red-400">
            REC {String(Math.floor(recSeconds / 60)).padStart(2, '0')}:
            {String(recSeconds % 60).padStart(2, '0')}
          </div>
        )}

        <button
          type="button"
          onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
          aria-label="Cambiar cámara"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 transition-colors"
        >
          <RefreshCw className="w-5 h-5" />
        </button>
      </div>

      {/* Viewfinder */}
      <div className="relative flex-1 flex items-center justify-center overflow-hidden bg-black">
        {error ? (
          <div className="max-w-sm mx-auto px-6 text-center text-white space-y-4">
            <AlertCircle className="w-10 h-10 text-amber-400 mx-auto" />
            <p className="text-sm text-zinc-200">{error}</p>
            <label className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#DC2626] text-white text-sm font-semibold cursor-pointer">
              <Camera className="w-4 h-4" />
              Abrir cámara nativa
              <input
                type="file"
                accept="image/*,video/*"
                capture="environment"
                onChange={handleFallbackFile}
                className="hidden"
              />
            </label>
          </div>
        ) : (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover"
          />
        )}
      </div>

      {/* Controls */}
      <div className="bg-black/90 pb-safe px-6 py-5 text-white flex flex-col items-center gap-4">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-zinc-900">
          <button
            type="button"
            disabled={isRecording}
            onClick={() => setMode('photo')}
            className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'photo' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Foto
          </button>
          <button
            type="button"
            disabled={isRecording}
            onClick={() => setMode('video')}
            className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
              mode === 'video' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Vídeo
          </button>
        </div>

        <div className="flex items-center justify-center gap-8">
          <button
            type="button"
            onClick={mode === 'photo' ? takePhoto : toggleRecording}
            disabled={Boolean(error)}
            aria-label={mode === 'photo' ? 'Tomar foto' : isRecording ? 'Detener grabación' : 'Grabar vídeo'}
            className={`w-[72px] h-[72px] rounded-full border-4 border-white flex items-center justify-center transition-transform active:scale-95 disabled:opacity-40 ${
              mode === 'video' ? 'bg-red-600/20' : 'bg-white/10'
            }`}
          >
            {mode === 'photo' ? (
              <span className="w-14 h-14 rounded-full bg-white flex items-center justify-center">
                <Camera className="w-6 h-6 text-black" />
              </span>
            ) : isRecording ? (
              <Square className="w-7 h-7 fill-red-500 text-red-500" />
            ) : (
              <span className="w-12 h-12 rounded-full bg-[#DC2626] flex items-center justify-center">
                <Video className="w-5 h-5 text-white" />
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
