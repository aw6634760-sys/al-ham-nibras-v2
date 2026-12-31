import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Camera, CheckCircle2, RefreshCw, X, Zap, ZapOff, AlertCircle} from 'lucide-react';
import {compressCanvasToJpeg, type CompressedImageResult} from '@/src/utils/imageCompressor';

interface SmartCameraScannerProps {
  mode: 'single' | 'batch';
  title: string;
  initialCount?: number;
  onCapture: (result: CompressedImageResult, source: 'camera' | 'auto-scan') => void;
  onClose: () => void;
}

type DetectorPhase = 'aligning' | 'steady' | 'captured' | 'cooldown';

const SAMPLE_W = 120;
const SAMPLE_H = 90;
const CHECK_INTERVAL_MS = 180;
const STEADY_FRAMES_REQUIRED = 4; // ~0.72s steady alignment before auto-capture
const COOLDOWN_MS = 1900; // Wait for teacher to flip to the next sheet

export const SmartCameraScanner: React.FC<SmartCameraScannerProps> = ({
  mode,
  title,
  initialCount = 0,
  onCapture,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevGrayRef = useRef<Uint8Array | null>(null);
  const steadyCountRef = useRef(0);
  const cooldownUntilRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const lastCapturedHashRef = useRef<Uint8Array | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [autoEnabled, setAutoEnabled] = useState(mode === 'batch');
  const [phase, setPhase] = useState<DetectorPhase>('aligning');
  const [capturedCount, setCapturedCount] = useState(initialCount);
  const [flash, setFlash] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const captureFrame = useCallback(
    (source: 'camera' | 'auto-scan') => {
      const video = videoRef.current;
      if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const compressed = compressCanvasToJpeg(canvas);
      onCapture(compressed, source);
      setCapturedCount((c) => c + 1);
      setFlash(true);
      setTimeout(() => setFlash(false), 180);

      if (mode === 'single') {
        stopStream();
        onClose();
        return;
      }

      // Store signature to avoid re-capturing the exact unmoved sheet
      if (prevGrayRef.current) {
        lastCapturedHashRef.current = new Uint8Array(prevGrayRef.current);
      }
      steadyCountRef.current = 0;
      cooldownUntilRef.current = Date.now() + COOLDOWN_MS;
      setPhase('captured');
      setTimeout(() => {
        setPhase((p) => (p === 'captured' ? 'cooldown' : p));
      }, 650);
    },
    [mode, onCapture, onClose, stopStream],
  );

  // Boot camera stream
  useEffect(() => {
    let cancelled = false;
    setCameraError(null);
    setReady(false);
    stopStream();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera access is not available on this device/browser. Please use Upload instead.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: {ideal: facingMode},
          width: {ideal: 1280},
          height: {ideal: 960},
        },
        audio: false,
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().then(() => {
            if (!cancelled) setReady(true);
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCameraError('Could not open camera. Check camera permission or upload images manually.');
        }
      });

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [facingMode, stopStream]);

  // Lightweight edge/contrast/stability auto-capture detector
  useEffect(() => {
    if (!ready || !autoEnabled) {
      steadyCountRef.current = 0;
      setPhase('aligning');
      return;
    }

    if (!sampleCanvasRef.current) {
      const c = document.createElement('canvas');
      c.width = SAMPLE_W;
      c.height = SAMPLE_H;
      sampleCanvasRef.current = c;
    }

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      const sample = sampleCanvasRef.current;
      if (!video || !sample || video.videoWidth === 0 || video.readyState < 2) return;

      const ctx = sample.getContext('2d', {willReadFrequently: true});
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, SAMPLE_W, SAMPLE_H);
      const {data} = ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H);

      // Build grayscale ROI (inside alignment box: 10% margin on sides/top/bottom)
      const x0 = Math.floor(SAMPLE_W * 0.1);
      const x1 = Math.floor(SAMPLE_W * 0.9);
      const y0 = Math.floor(SAMPLE_H * 0.1);
      const y1 = Math.floor(SAMPLE_H * 0.9);

      const roiLen = (x1 - x0) * (y1 - y0);
      const gray = new Uint8Array(roiLen);
      let idx = 0;
      let sumLuma = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const p = (y * SAMPLE_W + x) * 4;
          const lum = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
          gray[idx++] = lum;
          sumLuma += lum;
        }
      }

      const avgLuma = sumLuma / Math.max(1, roiLen);
      const roiW = x1 - x0;
      const roiH = y1 - y0;

      // Compute simple Sobel-like gradient edge density (detects paper edges & text)
      let strongEdges = 0;
      for (let y = 1; y < roiH - 1; y++) {
        for (let x = 1; x < roiW - 1; x++) {
          const i = y * roiW + x;
          const gx = Math.abs(gray[i + 1] - gray[i - 1]);
          const gy = Math.abs(gray[i + roiW] - gray[i - roiW]);
          if (gx + gy > 36) strongEdges++;
        }
      }
      const edgeDensity = strongEdges / Math.max(1, roiLen);

      // Frame-to-frame motion delta (stability check)
      const prev = prevGrayRef.current;
      let motionDiff = 255;
      if (prev && prev.length === gray.length) {
        let sumDiff = 0;
        for (let i = 0; i < gray.length; i += 2) {
          sumDiff += Math.abs(gray[i] - prev[i]);
        }
        motionDiff = sumDiff / Math.max(1, gray.length / 2);
      }
      prevGrayRef.current = gray;

      const now = Date.now();
      if (now < cooldownUntilRef.current) {
        return;
      }

      // Check whether user moved to a new sheet compared to last auto-captured sheet
      let diffFromLastShot = 255;
      if (lastCapturedHashRef.current && lastCapturedHashRef.current.length === gray.length) {
        let sumLast = 0;
        for (let i = 0; i < gray.length; i += 3) {
          sumLast += Math.abs(gray[i] - lastCapturedHashRef.current[i]);
        }
        diffFromLastShot = sumLast / Math.max(1, gray.length / 3);
      }

      // Valid document heuristic: reasonably lit, visible text/edges, and steady hands
      const hasPaperContent = avgLuma > 68 && edgeDensity > 0.045;
      const isSteady = motionDiff < 9.5;
      const isNewPage = diffFromLastShot > 12;

      if (hasPaperContent && isSteady && isNewPage) {
        steadyCountRef.current += 1;
        setPhase('steady');
        if (steadyCountRef.current >= STEADY_FRAMES_REQUIRED) {
          captureFrame('auto-scan');
        }
      } else {
        steadyCountRef.current = Math.max(0, steadyCountRef.current - 1);
        setPhase('aligning');
      }
    }, CHECK_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [ready, autoEnabled, captureFrame]);

  const isGreen = phase === 'steady' || phase === 'captured';

  const statusText =
    phase === 'captured'
      ? `Captured Sheet #${capturedCount}`
      : phase === 'cooldown'
      ? 'Place next sheet in frame...'
      : phase === 'steady'
      ? 'Sheet aligned — capturing...'
      : autoEnabled
      ? 'Align paper sheet inside grid'
      : 'Manual capture ready';

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950 text-white">
      {/* Top scanner bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10 bg-slate-950/90">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold truncate">{title}</h3>
          <p className="text-[11px] text-slate-300 tabular-nums">
            {mode === 'batch' ? `${capturedCount} sheets ready` : 'Single page capture'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {mode === 'batch' && (
            <button
              type="button"
              onClick={() => setAutoEnabled((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                autoEnabled
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white/10 text-slate-200 hover:bg-white/20'
              }`}
            >
              {autoEnabled ? <Zap className="h-3.5 w-3.5" /> : <ZapOff className="h-3.5 w-3.5" />}
              <span>{autoEnabled ? 'Auto ON' : 'Auto OFF'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setFacingMode((f) => (f === 'environment' ? 'user' : 'environment'))}
            className="rounded-lg bg-white/10 p-2 text-white hover:bg-white/20 cursor-pointer"
            aria-label="Switch camera"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            className="rounded-lg bg-white/10 p-2 text-white hover:bg-white/20 cursor-pointer"
            aria-label="Close scanner"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Live viewfinder */}
      <div className="relative flex-1 overflow-hidden bg-black flex items-center justify-center">
        {cameraError ? (
          <div className="max-w-sm p-6 text-center">
            <AlertCircle className="h-10 w-10 text-amber-400 mx-auto mb-3" />
            <p className="text-sm text-slate-200">{cameraError}</p>
            <button
              type="button"
              onClick={onClose}
              className="mt-4 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              Close
            </button>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="h-full w-full object-cover"
            />

            {/* White shutter flash */}
            {flash && <div className="pointer-events-none absolute inset-0 bg-white/60" />}

            {/* Alignment Rectangle Grid Overlay */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 sm:p-10">
              <div
                className={`relative h-full w-full max-w-lg max-h-[78%] rounded-xl border-2 transition-colors duration-150 ${
                  isGreen
                    ? 'border-[#10B981] shadow-[0_0_0_2px_rgba(16,185,129,0.45)]'
                    : 'border-gray-300'
                }`}
              >
                {/* Subtle inner rule-of-thirds grid lines */}
                <div className="absolute inset-x-0 top-1/3 border-t border-white/20" />
                <div className="absolute inset-x-0 top-2/3 border-t border-white/20" />
                <div className="absolute inset-y-0 left-1/3 border-l border-white/20" />
                <div className="absolute inset-y-0 left-2/3 border-l border-white/20" />

                {/* Corner alignment brackets */}
                <div
                  className={`absolute -top-0.5 -left-0.5 h-7 w-7 rounded-tl-xl border-t-4 border-l-4 ${
                    isGreen ? 'border-[#10B981]' : 'border-white'
                  }`}
                />
                <div
                  className={`absolute -top-0.5 -right-0.5 h-7 w-7 rounded-tr-xl border-t-4 border-r-4 ${
                    isGreen ? 'border-[#10B981]' : 'border-white'
                  }`}
                />
                <div
                  className={`absolute -bottom-0.5 -left-0.5 h-7 w-7 rounded-bl-xl border-b-4 border-l-4 ${
                    isGreen ? 'border-[#10B981]' : 'border-white'
                  }`}
                />
                <div
                  className={`absolute -bottom-0.5 -right-0.5 h-7 w-7 rounded-br-xl border-b-4 border-r-4 ${
                    isGreen ? 'border-[#10B981]' : 'border-white'
                  }`}
                />

                {/* Captured checkmark indicator */}
                {phase === 'captured' && (
                  <div className="absolute inset-0 flex items-center justify-center bg-emerald-500/20 rounded-xl">
                    <div className="flex items-center gap-2 rounded-full bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-lg">
                      <CheckCircle2 className="h-5 w-5" />
                      <span>Captured #{capturedCount}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Bottom status readout */}
            <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-slate-950/75 text-xs font-medium text-white backdrop-blur-sm whitespace-nowrap">
              {statusText}
            </div>
          </>
        )}
      </div>

      {/* Bottom shutter / Done controls */}
      <div className="flex items-center justify-between gap-4 px-6 py-4 border-t border-white/10 bg-slate-950">
        <div className="w-20 text-left text-xs text-slate-400">
          {autoEnabled && mode === 'batch' ? 'Hands-free' : 'Tap shutter'}
        </div>

        <button
          type="button"
          disabled={!ready}
          onClick={() => captureFrame('camera')}
          className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-emerald-600 text-white shadow-lg transition-transform active:scale-95 disabled:opacity-50 cursor-pointer"
          aria-label="Capture photo"
        >
          <Camera className="h-7 w-7" />
        </button>

        <div className="w-20 text-right">
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            className="rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
