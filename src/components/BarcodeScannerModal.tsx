import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Camera,
  Flashlight,
  ImagePlus,
  Keyboard,
  Loader2,
  RotateCw,
  ScanBarcode,
  SwitchCamera,
  X,
  ZoomIn,
} from 'lucide-react';
import { playScanBeep } from '../hooks/useBarcodeScanner';
import { decodeBarcodeFromFile, decodeBarcodeFromVideoFrame } from '../lib/barcodeDecoder';

interface BarcodeScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScan: (code: string) => void;
  title?: string;
  subtitle?: string;
  /** When true, displays a toggle allowing repeated scans without closing the modal (ideal for POS). */
  allowContinuous?: boolean;
  defaultContinuous?: boolean;
}

function friendlyCameraError(err: unknown): string {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = `${name} ${msg}`.toLowerCase();
  if (lower.includes('notallowed') || lower.includes('permission') || lower.includes('denied')) {
    return 'تم منع الوصول إلى الكاميرا المباشرة. اضغط «تصوير الباركود بالكاميرا» بالأسفل لالتقاط صورة مباشرة، أو اسمح بالكاميرا من إعدادات المتصفح.';
  }
  if (lower.includes('notfound') || lower.includes('no camera') || lower.includes('devicesnotfound')) {
    return 'لم يتم العثور على كاميرا مباشرة في هذا الجهاز. يمكنك استخدام زر «تصوير الباركود» أو «من المعرض» بالأسفل.';
  }
  if (lower.includes('notreadable') || lower.includes('trackstart') || lower.includes('in use')) {
    return 'الكاميرا مستخدمة حالياً من تطبيق آخر. أغلق التطبيق الآخر ثم أعد المحاولة.';
  }
  return 'تعذّر فتح البث المباشر للكاميرا. استخدم زر «تصوير الباركود بالكاميرا» بالأسفل — يعمل على جميع الهواتف.';
}

type ExtendedTrackCapabilities = MediaTrackCapabilities & {
  torch?: boolean;
  focusMode?: string[];
  zoom?: { min: number; max: number; step?: number };
};

export function BarcodeScannerModal({
  open,
  onClose,
  onScan,
  title = 'مسح الباركود بالكاميرا',
  subtitle = 'وجّه الكاميرا نحو الباركود، أو التقط صورة واضحة له.',
  allowContinuous = false,
  defaultContinuous = false,
}: BarcodeScannerModalProps) {
  const rawId = useId();
  const fileReaderId = `barcode-file-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const videoRef = useRef<HTMLVideoElement>(null);
  const frameCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const scanningTimerRef = useRef<number | null>(null);
  const busyFrameRef = useRef(false);
  const streakRef = useRef<{ code: string; count: number }>({ code: '', count: 0 });
  const handledRef = useRef(false);
  const lastScanRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const onScanRef = useRef(onScan);
  const onCloseRef = useRef(onClose);
  const continuousRef = useRef(defaultContinuous);

  const [starting, setStarting] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [decodingPhoto, setDecodingPhoto] = useState(false);
  const [cameras, setCameras] = useState<{ id: string; label: string }[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomCaps, setZoomCaps] = useState<{ min: number; max: number } | null>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [continuous, setContinuous] = useState(defaultContinuous);
  const [manualCode, setManualCode] = useState('');
  const [lastDetected, setLastDetected] = useState<string | null>(null);

  onScanRef.current = onScan;
  onCloseRef.current = onClose;
  continuousRef.current = continuous;

  const stopStream = useCallback(() => {
    if (scanningTimerRef.current !== null) {
      window.clearInterval(scanningTimerRef.current);
      scanningTimerRef.current = null;
    }
    busyFrameRef.current = false;
    streakRef.current = { code: '', count: 0 };

    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore track stop errors
        }
      });
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setTorchSupported(false);
    setTorchOn(false);
    setZoomCaps(null);
    setZoomLevel(1);
  }, []);

  const emitCode = useCallback(
    (rawCode: string, fromCameraStream: boolean) => {
      const code = rawCode.trim();
      if (!code) return;

      const now = Date.now();
      if (continuousRef.current) {
        if (fromCameraStream && lastScanRef.current.code === code && now - lastScanRef.current.at < 1500) {
          return;
        }
        lastScanRef.current = { code, at: now };
        setLastDetected(code);
        playScanBeep('success');
        try {
          navigator.vibrate?.(70);
        } catch {
          // Optional haptic feedback
        }
        onScanRef.current(code);
        return;
      }

      if (handledRef.current) return;
      handledRef.current = true;
      setLastDetected(code);
      playScanBeep('success');
      try {
        navigator.vibrate?.(80);
      } catch {
        // Optional haptic feedback
      }
      stopStream();
      onScanRef.current(code);
      onCloseRef.current();
    },
    [stopStream]
  );

  // Start / stop live camera stream tuned for mobile rear cameras (sharp focus + zoom + full HD + playsInline)
  useEffect(() => {
    if (!open) {
      handledRef.current = false;
      setLastDetected(null);
      setManualCode('');
      setCameraError(null);
      setPhotoError(null);
      setSelectedCameraId(null);
      stopStream();
      return;
    }

    let cancelled = false;
    handledRef.current = false;
    setCameraError(null);
    setPhotoError(null);
    setStarting(true);

    const startCamera = async () => {
      stopStream();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (!cancelled) {
          setCameraError(
            'المتصفح الحالي لا يدعم البث المباشر للكاميرا. استخدم زر «تصوير الباركود بالكاميرا» بالأسفل.'
          );
          setStarting(false);
        }
        return;
      }

      const constraintsList: MediaStreamConstraints[] = selectedCameraId
        ? [
            {
              video: {
                deviceId: { exact: selectedCameraId },
                width: { ideal: 1920 },
                height: { ideal: 1080 },
              },
              audio: false,
            },
            { video: { deviceId: { exact: selectedCameraId } }, audio: false },
          ]
        : [
            {
              video: {
                facingMode: { ideal: 'environment' },
                width: { ideal: 1920 },
                height: { ideal: 1080 },
              },
              audio: false,
            },
            {
              video: {
                facingMode: { ideal: 'environment' },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
              audio: false,
            },
            { video: { facingMode: 'environment' }, audio: false },
            { video: true, audio: false },
          ];

      let acquired: MediaStream | null = null;
      let lastErr: unknown = null;

      for (const constraints of constraintsList) {
        if (cancelled) return;
        try {
          acquired = await navigator.mediaDevices.getUserMedia(constraints);
          break;
        } catch (err) {
          lastErr = err;
          const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
          if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
            break;
          }
        }
      }

      if (cancelled) {
        acquired?.getTracks().forEach((t) => t.stop());
        return;
      }

      if (!acquired) {
        setCameraError(friendlyCameraError(lastErr));
        setStarting(false);
        return;
      }

      streamRef.current = acquired;
      const video = videoRef.current;
      if (video) {
        video.srcObject = acquired;
        try {
          await video.play();
        } catch {
          // Autoplay may settle once metadata loads
        }
      }

      const track = acquired.getVideoTracks()[0];
      if (track) {
        try {
          const caps = (track.getCapabilities?.() || {}) as ExtendedTrackCapabilities;
          setTorchSupported(Boolean(caps.torch));

          // Enable continuous autofocus so close-up toy barcodes stay razor sharp on Android & iPhone!
          const adv: Record<string, unknown> = {};
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
            adv.focusMode = 'continuous';
          }
          if (Object.keys(adv).length > 0) {
            await track.applyConstraints({
              advanced: [adv as MediaTrackConstraintSet],
            });
          }

          if (caps.zoom && caps.zoom.max > caps.zoom.min && caps.zoom.max >= 1.5) {
            setZoomCaps({ min: caps.zoom.min || 1, max: Math.min(4, caps.zoom.max) });
            setZoomLevel(1);
          } else {
            setZoomCaps(null);
          }
        } catch {
          // Non-fatal: older browsers may not expose advanced constraints
        }
      }

      try {
        const list = await navigator.mediaDevices.enumerateDevices();
        if (!cancelled) {
          const vids = list
            .filter((d) => d.kind === 'videoinput')
            .map((d) => ({ id: d.deviceId, label: d.label }));
          setCameras(vids);
        }
      } catch {
        // Non-fatal
      }

      setCameraActive(true);
      setStarting(false);

      // Fast scanning loop: runs every 170ms with JPEG frame encoding + cycling raw/contrast/90° strategies
      let tick = 0;
      scanningTimerRef.current = window.setInterval(() => {
        if (cancelled || handledRef.current || busyFrameRef.current) return;
        const v = videoRef.current;
        const c = frameCanvasRef.current;
        if (!v || !c || v.readyState < 2) return;

        busyFrameRef.current = true;
        const currentTick = tick;
        tick += 1;

        void decodeBarcodeFromVideoFrame(v, c, currentTick)
          .then((hit) => {
            if (cancelled || handledRef.current || !hit) return;
            // Native BarcodeDetector, valid EAN/UPC checksums, and high-confidence Code-128 trigger immediately!
            if (hit.instant) {
              streakRef.current = { code: '', count: 0 };
              emitCode(hit.code, true);
              return;
            }
            if (streakRef.current.code === hit.code) {
              streakRef.current.count += 1;
            } else {
              streakRef.current = { code: hit.code, count: 1 };
            }
            if (streakRef.current.count >= 2) {
              streakRef.current = { code: '', count: 0 };
              emitCode(hit.code, true);
            }
          })
          .finally(() => {
            busyFrameRef.current = false;
          });
      }, 170);
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, selectedCameraId, retryToken, stopStream, emitCode]);

  useEffect(() => {
    if (!open) {
      setContinuous(defaultContinuous);
    }
  }, [open, defaultContinuous]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleCycleZoom = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !zoomCaps) return;
    const nextRaw = zoomLevel < 1.8 ? 2 : zoomLevel < 2.8 && zoomCaps.max >= 3 ? 3 : zoomCaps.min;
    const clamped = Math.max(zoomCaps.min, Math.min(zoomCaps.max, nextRaw));
    try {
      await track.applyConstraints({
        advanced: [{ zoom: clamped } as unknown as MediaTrackConstraintSet],
      });
      setZoomLevel(clamped);
    } catch {
      setZoomCaps(null);
    }
  };

  const handleSwitchCamera = () => {
    if (cameras.length < 2) return;
    const currentIdx = selectedCameraId
      ? cameras.findIndex((c) => c.id === selectedCameraId)
      : cameras.findIndex((c) => /back|rear|environment|خلف/i.test(c.label) && !/ultra|0\.5/i.test(c.label));
    const nextIdx = (currentIdx + 1) % cameras.length;
    setSelectedCameraId(cameras[nextIdx].id);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPhotoError(null);
    setDecodingPhoto(true);
    try {
      const decoded = await decodeBarcodeFromFile(file, fileReaderId);
      if (decoded) {
        emitCode(decoded, false);
      } else {
        playScanBeep('error');
        setPhotoError(
          'لم يتم التعرف على باركود في الصورة. حاول تقريب الكاميرا من الخطوط مباشرة بدون ظل أو انعكاس إضاءة.'
        );
      }
    } catch {
      playScanBeep('error');
      setPhotoError('تعذّر قراءة ملف الصورة. جرّب التقاط صورة جديدة واضحة للباركود.');
    } finally {
      setDecodingPhoto(false);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = manualCode.trim();
    if (!code) return;
    setManualCode('');
    emitCode(code, false);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xl my-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 shrink-0 rounded-lg bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-400 flex items-center justify-center">
              <ScanBarcode className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {title}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Camera Viewfinder */}
        <div className="p-4 space-y-3">
          {/* Offscreen decoding elements */}
          <canvas ref={frameCanvasRef} className="hidden" aria-hidden="true" />
          <div id={fileReaderId} className="hidden" aria-hidden="true" />

          {/* Direct mobile camera photo input */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void handleFileChange(e)}
          />
          {/* Gallery / saved image input */}
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handleFileChange(e)}
          />

          {/* Square-ish aspect on mobile so portrait phones aren't severely cropped! */}
          <div
            dir="ltr"
            className="relative w-full aspect-square sm:aspect-[4/3] rounded-xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-800"
          >
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="w-full h-full object-cover"
            />

            {/* Laser aiming guide matching exact decoder crop (86% x 52%) */}
            {cameraActive && !cameraError && (
              <>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-[86%] h-[52%] rounded-xl border-2 border-teal-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.35)] relative">
                    <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 bg-red-500/85 animate-pulse" />
                  </div>
                </div>
                <div className="pointer-events-none absolute top-2.5 inset-x-0 flex justify-center">
                  <span className="rounded-full bg-slate-900/75 text-white px-3 py-1 text-[11px]">
                    ضع الباركود داخل الإطار — أبعد الهاتف قليلاً لوضوح الفوكس
                  </span>
                </div>
              </>
            )}

            {starting && !cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/85 text-slate-200 text-xs">
                <Loader2 className="h-6 w-6 animate-spin text-teal-400" />
                <span>جاري تشغيل الكاميرا...</span>
              </div>
            )}

            {cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/95 p-5 text-center text-slate-200">
                <Camera className="h-8 w-8 text-amber-400" />
                <p className="text-xs leading-relaxed">{cameraError}</p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Camera className="h-4 w-4" />
                    تصوير الباركود
                  </button>
                  <button
                    type="button"
                    onClick={() => setRetryToken((t) => t + 1)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 hover:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 cursor-pointer"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                    إعادة المحاولة
                  </button>
                </div>
              </div>
            )}

            {/* Quick controls overlay (Zoom, Torch, Switch camera) */}
            {!cameraError && (
              <div className="absolute bottom-2.5 inset-x-2.5 flex items-center justify-between gap-2 pointer-events-none">
                <div className="flex items-center gap-1.5 pointer-events-auto">
                  {zoomCaps && (
                    <button
                      type="button"
                      onClick={() => void handleCycleZoom()}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
                        zoomLevel > 1
                          ? 'bg-teal-600 text-white'
                          : 'bg-slate-900/80 hover:bg-slate-900 text-white'
                      }`}
                      title="تكبير الصورة لقراءة الباركود الصغير من مسافة واضحة"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                      {zoomLevel}x
                    </button>
                  )}
                  {torchSupported && (
                    <button
                      type="button"
                      onClick={() => void handleToggleTorch()}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium cursor-pointer ${
                        torchOn
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-900/80 hover:bg-slate-900 text-white'
                      }`}
                      title="تشغيل / إيقاف الفلاش"
                    >
                      <Flashlight className="h-3.5 w-3.5" />
                      فلاش
                    </button>
                  )}
                  {cameras.length > 1 && (
                    <button
                      type="button"
                      onClick={handleSwitchCamera}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900/80 hover:bg-slate-900 text-white px-2.5 py-1.5 text-[11px] font-medium cursor-pointer"
                      title="تبديل الكاميرا (أمامية / خلفية / عدسة أخرى)"
                    >
                      <SwitchCamera className="h-3.5 w-3.5" />
                      تبديل
                    </button>
                  )}
                </div>

                {lastDetected && (
                  <span className="rounded-lg bg-emerald-600/90 text-white px-2.5 py-1 text-[11px] font-mono tabular-nums">
                    {lastDetected}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Native camera photo capture + Gallery picker */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={decodingPhoto}
              onClick={() => cameraInputRef.current?.click()}
              className="col-span-2 inline-flex items-center justify-center gap-2 rounded-lg border border-teal-600/40 bg-teal-50 dark:bg-teal-950/30 hover:bg-teal-100 dark:hover:bg-teal-950/60 disabled:opacity-60 px-3 py-2.5 text-xs font-semibold text-teal-800 dark:text-teal-300 transition-colors cursor-pointer"
            >
              {decodingPhoto ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Camera className="h-4 w-4" />
              )}
              {decodingPhoto ? 'جاري القراءة...' : 'تصوير الباركود بالكاميرا'}
            </button>
            <button
              type="button"
              disabled={decodingPhoto}
              onClick={() => galleryInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 px-2.5 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
              title="اختيار صورة باركود من الجهاز"
            >
              <ImagePlus className="h-4 w-4" />
              من المعرض
            </button>
          </div>

          {photoError && (
            <p className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
              {photoError}
            </p>
          )}

          {allowContinuous && (
            <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 px-3 py-2 cursor-pointer">
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  مسح متواصل (لإضافة عدة منتجات)
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  تبقى الكاميرا مفتوحة بعد كل مسح لتسريع البيع
                </p>
              </div>
              <input
                type="checkbox"
                checked={continuous}
                onChange={(e) => setContinuous(e.target.checked)}
                className="h-4 w-4 accent-teal-700 cursor-pointer"
              />
            </label>
          )}

          {/* USB / Manual fallback */}
          <form onSubmit={handleManualSubmit} className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <Keyboard className="h-3.5 w-3.5" />
              أو امسح بقارئ الباركود (USB / Bluetooth) أو اكتب الرقم يدوياً
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="مثال: 6281234567890"
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              />
              <button
                type="submit"
                disabled={!manualCode.trim()}
                className="rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                تأكيد
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
