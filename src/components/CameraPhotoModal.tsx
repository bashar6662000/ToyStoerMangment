import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, Loader2, RefreshCw, RotateCcw, Upload, X } from 'lucide-react';

const MAX_PRODUCT_IMAGE_CHARS = 115000;

function compressCanvasToJpeg(source: CanvasImageSource, sourceW: number, sourceH: number): string {
  const sizes = [320, 260, 200];
  const qualities = [0.76, 0.64, 0.52, 0.4];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('المتصفح لا يدعم التقاط الصورة.');

  for (const maxDim of sizes) {
    const ratio = Math.min(1, maxDim / Math.max(sourceW || 1, sourceH || 1));
    const width = Math.max(1, Math.round((sourceW || 1) * ratio));
    const height = Math.max(1, Math.round((sourceH || 1) * ratio));
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);

    for (const quality of qualities) {
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= MAX_PRODUCT_IMAGE_CHARS) {
        return dataUrl;
      }
    }
  }

  throw new Error('تعذّر ضغط الصورة، يرجى إعادة المحاولة.');
}

interface CameraPhotoModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (dataUrl: string) => void;
  onFallbackFile: (file: File) => void;
}

export function CameraPhotoModal({ open, onClose, onCapture, onFallbackFile }: CameraPhotoModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fallbackInputRef = useRef<HTMLInputElement | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setError(null);
      setStarting(true);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setStarting(false);
        setError('الكاميرا المباشرة غير مدعومة في هذا المتصفح. يمكنك استخدام زر كاميرا الجهاز بالأسفل.');
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: mode },
              width: { ideal: 1280 },
              height: { ideal: 960 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setError('تم رفض صلاحية الكاميرا. اسمح للمتصفح بالوصول للكاميرا أو استخدم زر كاميرا الجهاز بالأسفل.');
        } else {
          setError('تعذّر فتح الكاميرا المباشرة. يمكنك استخدام زر كاميرا الجهاز بالأسفل.');
        }
      } finally {
        setStarting(false);
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      setPreviewUrl(null);
      setError(null);
      return;
    }
    if (!previewUrl) {
      void startCamera(facingMode);
    }
    return () => {
      stopStream();
    };
  }, [open, facingMode, previewUrl, startCamera, stopStream]);

  if (!open) return null;

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError('انتظر لحظة حتى تجهز صورة الكاميرا ثم أعد المحاولة.');
      return;
    }
    try {
      const dataUrl = compressCanvasToJpeg(video, video.videoWidth, video.videoHeight);
      stopStream();
      setPreviewUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل التقاط الصورة.');
    }
  };

  const handleConfirm = () => {
    if (!previewUrl) return;
    onCapture(previewUrl);
    setPreviewUrl(null);
    onClose();
  };

  const handleClose = () => {
    stopStream();
    setPreviewUrl(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">تصوير صورة المنتج</h3>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-slate-900 flex items-center justify-center">
            {previewUrl ? (
              <img src={previewUrl} alt="معاينة الصورة الملتقطة" className="h-full w-full object-contain bg-slate-950" />
            ) : (
              <>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="h-full w-full object-cover"
                />
                {starting && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/70 text-white text-xs">
                    <Loader2 className="h-6 w-6 animate-spin text-teal-400" />
                    جاري تشغيل الكاميرا...
                  </div>
                )}
              </>
            )}
          </div>

          {error && (
            <p className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              {error}
            </p>
          )}

          {previewUrl ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleConfirm}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                <Check className="h-4 w-4" />
                اعتماد الصورة
              </button>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                إعادة التصوير
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={starting || Boolean(error && !streamRef.current)}
                onClick={handleSnap}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 px-4 py-2.5 text-xs font-semibold text-white cursor-pointer"
              >
                <Camera className="h-4 w-4" />
                التقاط الصورة
              </button>
              <button
                type="button"
                onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                title="تبديل الكاميرا"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                تبديل
              </button>
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <input
              ref={fallbackInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.currentTarget.value = '';
                if (file) {
                  handleClose();
                  onFallbackFile(file);
                }
              }}
            />
            <button
              type="button"
              onClick={() => fallbackInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              أو فتح كاميرا/ملفات الجهاز مباشرة
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
