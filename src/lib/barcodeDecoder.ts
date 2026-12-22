import type { QuaggaJSResultObject } from '@ericblade/quagga2';

type BarcodeDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

type BarcodeDetectorConstructor = {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
};

const NATIVE_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'code_93',
  'codabar',
  'itf',
  'qr_code',
];

const QUAGGA_READERS = [
  'ean_reader',
  'ean_8_reader',
  'upc_reader',
  'upc_e_reader',
  'code_128_reader',
  'code_39_reader',
  'codabar_reader',
  'i2of5_reader',
] as const;

let cachedNativeDetector: BarcodeDetectorLike | null | undefined;
let cachedQuagga: Promise<typeof import('@ericblade/quagga2').default> | null = null;

function getQuagga() {
  if (!cachedQuagga) {
    cachedQuagga = import('@ericblade/quagga2').then((m) => m.default);
  }
  return cachedQuagga;
}

/**
 * Verifies mathematical check digits for EAN-13, UPC-A, and EAN-8 barcodes.
 * Allows instant single-frame acceptance on mobile with near-zero false positives.
 */
export function hasValidRetailChecksum(code: string): boolean {
  if (!/^\d+$/.test(code)) return false;
  const digits = code.split('').map(Number);

  if (digits.length === 13) {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += digits[i] * (i % 2 === 0 ? 1 : 3);
    return (10 - (sum % 10)) % 10 === digits[12];
  }
  if (digits.length === 12 || digits.length === 8) {
    let sum = 0;
    const len = digits.length - 1;
    for (let i = 0; i < len; i++) sum += digits[i] * (i % 2 === 0 ? 3 : 1);
    return (10 - (sum % 10)) % 10 === digits[len];
  }
  return false;
}

export async function getNativeBarcodeDetector(): Promise<BarcodeDetectorLike | null> {
  if (cachedNativeDetector !== undefined) return cachedNativeDetector;
  const ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
  if (!ctor) {
    cachedNativeDetector = null;
    return null;
  }
  try {
    let formats = NATIVE_FORMATS;
    if (typeof ctor.getSupportedFormats === 'function') {
      const supported = await ctor.getSupportedFormats();
      const filtered = NATIVE_FORMATS.filter((f) => supported.includes(f));
      if (filtered.length === 0) {
        cachedNativeDetector = null;
        return null;
      }
      formats = filtered;
    }
    cachedNativeDetector = new ctor({ formats });
    return cachedNativeDetector;
  } catch {
    cachedNativeDetector = null;
    return null;
  }
}

export async function detectWithNative(source: ImageBitmapSource): Promise<string | null> {
  const detector = await getNativeBarcodeDetector();
  if (!detector) return null;
  try {
    const results = await detector.detect(source);
    for (const r of results) {
      const val = (r.rawValue || '').trim();
      if (val.length >= 3) return val;
    }
  } catch {
    // Frame or image unsupported by native detector — fall through to JS decoders
  }
  return null;
}

function evaluateQuaggaResult(
  result: QuaggaJSResultObject | null | undefined
): { code: string; strongConfidence: boolean } | null {
  const codeResult = result?.codeResult;
  const code = (codeResult?.code || '').trim();
  if (!code || code.length < 4) return null;

  const format = String(codeResult?.format || '');
  const isRetail = format.includes('ean') || format.includes('upc');
  const checksumOk = isRetail ? hasValidRetailChecksum(code) : false;

  const decodedCodes = codeResult?.decodedCodes || [];
  const errors = decodedCodes
    .map((d) => d.error)
    .filter((e): e is number => typeof e === 'number' && Number.isFinite(e));

  const avgError = errors.length > 0 ? errors.reduce((s, e) => s + e, 0) / errors.length : 0.12;

  if (checksumOk) {
    // Strict EAN/UPC checksum already verified mathematically — accept even on softer mobile focus!
    if (avgError > 0.34) return null;
    return { code, strongConfidence: avgError <= 0.24 };
  }

  if (isRetail && !checksumOk) {
    // Reject corrupted EAN/UPC reads immediately
    return null;
  }

  const maxAvgErr = format.includes('code_128') ? 0.22 : 0.16;
  if (avgError > maxAvgErr) return null;

  return { code, strongConfidence: format.includes('code_128') && avgError <= 0.1 };
}

async function runQuaggaOnCanvas(
  canvas: HTMLCanvasElement,
  options: {
    size: number;
    patchSize?: 'x-small' | 'small' | 'medium' | 'large' | 'x-large';
    halfSample?: boolean;
    locate?: boolean;
  }
): Promise<{ code: string; strongConfidence: boolean } | null> {
  try {
    const Quagga = await getQuagga();
    // JPEG encoding is ~6x faster than PNG on mobile Safari/Chrome
    const src = canvas.toDataURL('image/jpeg', 0.88);
    const result = await Quagga.decodeSingle({
      src,
      numOfWorkers: 0,
      inputStream: {
        size: options.size,
      },
      locator: {
        patchSize: options.patchSize || 'medium',
        halfSample: options.halfSample ?? false,
      },
      locate: options.locate ?? true,
      decoder: {
        readers: [...QUAGGA_READERS],
        multiple: false,
      },
    });
    return evaluateQuaggaResult(result);
  } catch {
    return null;
  }
}

function applyAdaptiveContrast(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  let sum = 0;
  const pixels = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  const mean = pixels > 0 ? sum / pixels : 128;
  const gain = 2.0;
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const enhanced = Math.max(0, Math.min(255, (lum - mean) * gain + 128));
    data[i] = enhanced;
    data[i + 1] = enhanced;
    data[i + 2] = enhanced;
  }
  ctx.putImageData(imgData, 0, 0);
}

function makeScaledCanvas(
  source: HTMLImageElement | ImageBitmap,
  maxDim: number,
  options?: {
    rotateDeg?: 0 | 90 | 180 | 270;
    crop?: { x: number; y: number; w: number; h: number };
    highContrastGray?: boolean;
  }
): HTMLCanvasElement {
  const srcW = source instanceof ImageBitmap ? source.width : source.naturalWidth || source.width;
  const srcH = source instanceof ImageBitmap ? source.height : source.naturalHeight || source.height;

  const crop = options?.crop || { x: 0, y: 0, w: 1, h: 1 };
  const sx = Math.floor(srcW * crop.x);
  const sy = Math.floor(srcH * crop.y);
  const sw = Math.max(1, Math.floor(srcW * crop.w));
  const sh = Math.max(1, Math.floor(srcH * crop.h));

  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));

  const rot = options?.rotateDeg || 0;
  const canvas = document.createElement('canvas');
  canvas.width = rot === 90 || rot === 270 ? dh : dw;
  canvas.height = rot === 90 || rot === 270 ? dw : dh;

  const ctx = canvas.getContext('2d', { willReadFrequently: Boolean(options?.highContrastGray) });
  if (!ctx) return canvas;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(source, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();

  if (options?.highContrastGray) {
    applyAdaptiveContrast(ctx, canvas.width, canvas.height);
  }

  return canvas;
}

async function loadImageSource(file: File): Promise<{
  source: ImageBitmap | HTMLImageElement;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, cleanup: () => bitmap.close() };
    } catch {
      try {
        const bitmap = await createImageBitmap(file);
        return { source: bitmap, cleanup: () => bitmap.close() };
      } catch {
        // Fall through to HTMLImageElement loader
      }
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load image'));
      el.src = objectUrl;
    });
    return { source: img, cleanup: () => URL.revokeObjectURL(objectUrl) };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

async function canvasToFile(canvas: HTMLCanvasElement, name: string): Promise<File | null> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92)
  );
  if (!blob) return null;
  return new File([blob], name, { type: 'image/jpeg' });
}

async function runHtml5QrcodeOnCanvas(
  canvas: HTMLCanvasElement,
  tempElementId: string
): Promise<string | null> {
  const resizedFile = await canvasToFile(canvas, 'barcode-scan.jpg');
  if (!resizedFile) return null;
  const host = document.getElementById(tempElementId);
  if (!host) return null;
  host.replaceChildren();

  try {
    const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
    const scanner = new Html5Qrcode(tempElementId, {
      formatsToSupport: [
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.CODE_93,
        Html5QrcodeSupportedFormats.ITF,
        Html5QrcodeSupportedFormats.CODABAR,
        Html5QrcodeSupportedFormats.QR_CODE,
      ],
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
      verbose: false,
    });
    try {
      const text = await scanner.scanFile(resizedFile, false);
      const clean = text.trim();
      return clean.length >= 3 ? clean : null;
    } finally {
      try {
        scanner.clear();
      } catch {
        // Ignore cleanup errors
      }
    }
  } catch {
    return null;
  }
}

/**
 * Robust multi-engine, multi-pass barcode decoder for mobile camera photos.
 * Downscales large phone photos, respects EXIF orientation, boosts contrast,
 * checks center crops & rotations, and runs Native BarcodeDetector + Quagga2 + ZXing.
 */
export async function decodeBarcodeFromFile(file: File, tempElementId: string): Promise<string | null> {
  const { source, cleanup } = await loadImageSource(file);
  try {
    const c1400 = makeScaledCanvas(source, 1400);

    // Pass 1: Native hardware BarcodeDetector (instant on Android Chrome / Edge / supported Safari)
    const nativeHit = await detectWithNative(c1400);
    if (nativeHit) return nativeHit;

    // Pass 2: Quagga2 full-res pass (halfSample: false preserves thin EAN-13 bars!)
    const c1200 = makeScaledCanvas(source, 1200);
    const q1 = await runQuaggaOnCanvas(c1200, { size: 1200, patchSize: 'medium', halfSample: false, locate: true });
    if (q1) return q1.code;

    // Pass 3: Center crop strip (removes distracting toy box art)
    const cCrop = makeScaledCanvas(source, 1100, { crop: { x: 0.04, y: 0.2, w: 0.92, h: 0.6 } });
    const q2 = await runQuaggaOnCanvas(cCrop, { size: 1100, patchSize: 'medium', halfSample: false, locate: true });
    if (q2) return q2.code;

    // Pass 4: High-contrast grayscale (fixes dim shop lighting & glossy box reflections)
    const cGray = makeScaledCanvas(source, 1100, { highContrastGray: true });
    const nativeGray = await detectWithNative(cGray);
    if (nativeGray) return nativeGray;
    const q3 = await runQuaggaOnCanvas(cGray, { size: 1100, patchSize: 'medium', halfSample: false, locate: true });
    if (q3) return q3.code;

    // Pass 5: Smaller 800px pass (sweet spot for large close-up barcodes)
    const c800 = makeScaledCanvas(source, 800);
    const q4 = await runQuaggaOnCanvas(c800, { size: 800, patchSize: 'large', halfSample: true, locate: true });
    if (q4) return q4.code;

    // Pass 6: Rotated 90° and 270° (vertical barcodes photographed sideways)
    const c90 = makeScaledCanvas(source, 1000, { rotateDeg: 90 });
    const n90 = await detectWithNative(c90);
    if (n90) return n90;
    const q90 = await runQuaggaOnCanvas(c90, { size: 1000, patchSize: 'medium', halfSample: false, locate: true });
    if (q90) return q90.code;

    const c270 = makeScaledCanvas(source, 1000, { rotateDeg: 270 });
    const q270 = await runQuaggaOnCanvas(c270, { size: 1000, patchSize: 'medium', halfSample: false, locate: true });
    if (q270) return q270.code;

    // Pass 7: Html5Qrcode / ZXing fallback (supports QR codes & alternate 1D decoding)
    const c1000 = makeScaledCanvas(source, 1000);
    const z1 = await runHtml5QrcodeOnCanvas(c1000, tempElementId);
    if (z1) return z1;

    const z2 = await runHtml5QrcodeOnCanvas(cGray, tempElementId);
    if (z2) return z2;

    return null;
  } finally {
    cleanup();
  }
}

/**
 * Decodes a single live video frame matched exactly to the visible `object-cover` viewport.
 * Cycles between raw full-res crop, adaptive high-contrast grayscale, and 90° rotation
 * so mobile portrait phones read both horizontal & vertical barcodes rapidly.
 */
export async function decodeBarcodeFromVideoFrame(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  tick: number
): Promise<{ code: string; instant: boolean } | null> {
  if (video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }

  // Fast path: native hardware BarcodeDetector directly on <video>
  const nativeHit = await detectWithNative(video);
  if (nativeHit) return { code: nativeHit, instant: true };

  // Compute exact visible region under CSS object-cover (fixes mobile portrait mismatch!)
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const rect = video.getBoundingClientRect();
  const cw = rect.width || vw;
  const ch = rect.height || vh;
  const coverScale = Math.max(cw / vw, ch / vh);
  const visW = cw / coverScale;
  const visH = ch / coverScale;
  const offX = (vw - visW) / 2;
  const offY = (vh - visH) / 2;

  // Match the laser aiming guide (86% width × 52% height of visible preview)
  const sx = Math.max(0, Math.floor(offX + visW * 0.07));
  const sy = Math.max(0, Math.floor(offY + visH * 0.24));
  const sw = Math.max(1, Math.min(vw - sx, Math.floor(visW * 0.86)));
  const sh = Math.max(1, Math.min(vh - sy, Math.floor(visH * 0.52)));

  // Rotate strategy across ticks so portrait phones effortlessly read vertical, dim, or close-up barcodes
  const mode = tick % 4;
  const rotate90 = mode === 3;
  const highContrast = mode === 2;
  const halfSample = mode === 1;

  const maxTarget = rotate90 ? 820 : 960;
  const scale = Math.min(1, maxTarget / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));

  canvas.width = rotate90 ? dh : dw;
  canvas.height = rotate90 ? dw : dh;
  const ctx = canvas.getContext('2d', { willReadFrequently: highContrast });
  if (!ctx) return null;

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (rotate90) ctx.rotate(Math.PI / 2);
  ctx.drawImage(video, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();

  if (highContrast) {
    applyAdaptiveContrast(ctx, canvas.width, canvas.height);
  }

  const qHit = await runQuaggaOnCanvas(canvas, {
    size: Math.max(canvas.width, canvas.height),
    patchSize: halfSample ? 'large' : 'medium',
    halfSample,
    locate: true,
  });

  if (!qHit) return null;
  return { code: qHit.code, instant: qHit.strongConfidence };
}
