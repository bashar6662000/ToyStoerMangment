import { useEffect, useRef } from 'react';

/**
 * Plays a short, subtle beep using the Web Audio API.
 * Safe no-op if audio is blocked or unsupported.
 */
export function playScanBeep(kind: 'success' | 'error' = 'success'): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === 'success' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(kind === 'success' ? 1046 : 260, ctx.currentTime);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (kind === 'success' ? 0.11 : 0.22));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (kind === 'success' ? 0.12 : 0.24));
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    // Audio feedback is strictly optional
  }
}

interface UseBarcodeScannerOptions {
  enabled: boolean;
  onScan: (code: string) => void;
  minLength?: number;
  maxKeyIntervalMs?: number;
}

/**
 * Detects USB / Bluetooth HID (keyboard-wedge) barcode scanner input globally.
 * Hardware scanners burst characters rapidly (< 80ms apart) and finish with Enter.
 * Normal human typing inside inputs/textareas/selects is safely ignored.
 */
export function useBarcodeScanner({
  enabled,
  onScan,
  minLength = 3,
  maxKeyIntervalMs = 80,
}: UseBarcodeScannerOptions): void {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled) return;

    let buffer = '';
    let lastKeyTime = 0;
    let resetTimer: number | null = null;

    const clearBuffer = () => {
      buffer = '';
      lastKeyTime = 0;
      if (resetTimer !== null) {
        window.clearTimeout(resetTimer);
        resetTimer = null;
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore modifier shortcuts
      if (e.ctrlKey || e.metaKey || e.altKey) {
        clearBuffer();
        return;
      }

      // Skip when user is typing inside a form element (those inputs handle Enter directly)
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          clearBuffer();
          return;
        }
      }

      const now = Date.now();
      if (lastKeyTime > 0 && now - lastKeyTime > maxKeyIntervalMs) {
        buffer = '';
      }
      lastKeyTime = now;

      if (e.key === 'Enter' || e.key === 'Tab') {
        const code = buffer.trim();
        clearBuffer();
        if (code.length >= minLength) {
          e.preventDefault();
          onScanRef.current(code);
        }
        return;
      }

      if (e.key.length === 1) {
        buffer += e.key;
        if (resetTimer !== null) window.clearTimeout(resetTimer);
        resetTimer = window.setTimeout(clearBuffer, 260);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      clearBuffer();
    };
  }, [enabled, minLength, maxKeyIntervalMs]);
}
