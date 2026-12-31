import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { ProQBand } from '../types/mixer';
import { X32LedRingSvg, X32LedPalette } from './X32GainLedKnob';

export type DynEqFilterShape =
  | 'Bell'
  | 'Low Shelf'
  | 'High Shelf'
  | 'Low Cut'
  | 'High Cut'
  | 'Band Pass'
  | 'Notch';

export type DynEqSlope = '6 dB/oct' | '12 dB/oct' | '18 dB/oct' | '24 dB/oct' | '36 dB/oct' | '48 dB/oct';
export type DynEqStereoMode = 'Stereo' | 'Left' | 'Right' | 'Mid' | 'Side';

export interface DynEq6BandState {
  id: number;
  enabled: boolean;
  shape: DynEqFilterShape;
  slope: DynEqSlope;
  stereoMode: DynEqStereoMode;
  freqHz: number;
  gainDb: number;
  q: number;
  thresholdDb: number;
  autoThreshold: boolean;
  ratio: number;
  kneeDb: number;
  rangeDb: number;
  attackMs: number;
  releaseMs: number;
  scListen: boolean;
  solo: boolean;
  mute?: boolean;
  color: string;
}

export interface DynEq6GlobalState {
  inputDb: number;
  mixPct: number;
  outputDb: number;
  autoGain: boolean;
  bands: DynEq6BandState[];
}

const BAND_COLORS = [
  '#34d399', // 1 emerald
  '#3b82f6', // 2 blue
  '#a78bfa', // 3 purple
  '#f59e0b', // 4 amber/orange
  '#fb7185', // 5 rose/pink
  '#22d3ee', // 6 cyan
];

const SHAPES: DynEqFilterShape[] = [
  'Bell',
  'Low Shelf',
  'High Shelf',
  'Low Cut',
  'High Cut',
  'Band Pass',
  'Notch',
];

const SLOPES: DynEqSlope[] = [
  '6 dB/oct',
  '12 dB/oct',
  '18 dB/oct',
  '24 dB/oct',
  '36 dB/oct',
  '48 dB/oct',
];

const STEREO_MODES: DynEqStereoMode[] = ['Stereo', 'Left', 'Right', 'Mid', 'Side'];

const MIN_FREQ = 20;
const MAX_FREQ = 20000;
const MIN_LOG_F = Math.log10(MIN_FREQ);
const MAX_LOG_F = Math.log10(MAX_FREQ);

const DB_MIN = -30;
const DB_MAX = 30;

export function createDefaultDynEq6State(): DynEq6GlobalState {
  return {
    inputDb: 0.0,
    mixPct: 100,
    outputDb: 0.0,
    autoGain: true,
    bands: [
      {
        id: 1,
        enabled: true,
        shape: 'Low Shelf',
        slope: '12 dB/oct',
        stereoMode: 'Stereo',
        freqHz: 110,
        gainDb: 0,
        q: 0.9,
        thresholdDb: -24,
        autoThreshold: false,
        ratio: 3.0,
        kneeDb: 6,
        rangeDb: 0,
        attackMs: 12,
        releaseMs: 140,
        scListen: false,
        solo: false,
        color: BAND_COLORS[0],
      },
      {
        id: 2,
        enabled: true,
        shape: 'Bell',
        slope: '12 dB/oct',
        stereoMode: 'Stereo',
        freqHz: 280,
        gainDb: 0,
        q: 1.4,
        thresholdDb: -24,
        autoThreshold: false,
        ratio: 4.0,
        kneeDb: 6,
        rangeDb: -3,
        attackMs: 10,
        releaseMs: 120,
        scListen: false,
        solo: false,
        color: BAND_COLORS[1],
      },
      {
        id: 3,
        enabled: true,
        shape: 'Bell',
        slope: '12 dB/oct',
        stereoMode: 'Stereo',
        freqHz: 620,
        gainDb: 0,
        q: 1.1,
        thresholdDb: -22,
        autoThreshold: false,
        ratio: 3.5,
        kneeDb: 6,
        rangeDb: 0,
        attackMs: 10,
        releaseMs: 120,
        scListen: false,
        solo: false,
        color: BAND_COLORS[2],
      },
      {
        id: 4,
        enabled: true,
        shape: 'Bell',
        slope: '6 dB/oct',
        stereoMode: 'Stereo',
        freqHz: 2400,
        gainDb: 0,
        q: 1.01,
        thresholdDb: -24,
        autoThreshold: false,
        ratio: 4.0,
        kneeDb: 6,
        rangeDb: 0,
        attackMs: 10,
        releaseMs: 120,
        scListen: false,
        solo: false,
        color: BAND_COLORS[3],
      },
      {
        id: 5,
        enabled: true,
        shape: 'Bell',
        slope: '12 dB/oct',
        stereoMode: 'Stereo',
        freqHz: 4800,
        gainDb: 0,
        q: 1.2,
        thresholdDb: -20,
        autoThreshold: false,
        ratio: 3.0,
        kneeDb: 6,
        rangeDb: 0,
        attackMs: 8,
        releaseMs: 100,
        scListen: false,
        solo: false,
        color: BAND_COLORS[4],
      },
      {
        id: 6,
        enabled: true,
        shape: 'High Shelf',
        slope: '12 dB/oct',
        stereoMode: 'Stereo',
        freqHz: 9500,
        gainDb: 0,
        q: 0.85,
        thresholdDb: -22,
        autoThreshold: false,
        ratio: 2.5,
        kneeDb: 6,
        rangeDb: 0,
        attackMs: 8,
        releaseMs: 110,
        scListen: false,
        solo: false,
        color: BAND_COLORS[5],
      },
    ],
  };
}

export function loadDynEq6State(storageKey: string, seedProQ?: ProQBand[]): DynEq6GlobalState {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DynEq6GlobalState>;
      if (parsed && Array.isArray(parsed.bands) && parsed.bands.length === 6) {
        const def = createDefaultDynEq6State();
        return {
          inputDb: Number.isFinite(parsed.inputDb) ? Number(parsed.inputDb) : def.inputDb,
          mixPct: Number.isFinite(parsed.mixPct) ? Number(parsed.mixPct) : def.mixPct,
          outputDb: Number.isFinite(parsed.outputDb) ? Number(parsed.outputDb) : def.outputDb,
          autoGain: typeof parsed.autoGain === 'boolean' ? parsed.autoGain : def.autoGain,
          bands: parsed.bands.map((b, i) => ({
            ...def.bands[i],
            ...b,
            id: i + 1,
            color: BAND_COLORS[i],
          })),
        };
      }
    }
  } catch {
    // ignore storage errors
  }

  const base = createDefaultDynEq6State();
  if (Array.isArray(seedProQ) && seedProQ.length > 0) {
    base.bands = base.bands.map((b, i) => {
      const s = seedProQ[i];
      if (!s) return b;
      return {
        ...b,
        shape: s.type === 'hpf' ? 'Low Cut' : s.type === 'shelf' ? (s.freq > 1500 ? 'High Shelf' : 'Low Shelf') : 'Bell',
        freqHz: Math.max(MIN_FREQ, Math.min(MAX_FREQ, s.freq || b.freqHz)),
        gainDb: Math.max(-24, Math.min(24, s.gain ?? b.gainDb)),
        q: Math.max(0.25, Math.min(10, s.q || b.q)),
        rangeDb: typeof s.dyn === 'number' ? Math.max(-18, Math.min(18, s.dyn)) : b.rangeDb,
      };
    });
  }
  return base;
}

export function dynEq6ToProQBands(state: DynEq6GlobalState): ProQBand[] {
  return state.bands.map((b, i) => {
    const type: ProQBand['type'] =
      b.shape === 'Low Cut' || b.shape === 'High Cut'
        ? 'hpf'
        : b.shape === 'Low Shelf' || b.shape === 'High Shelf'
          ? 'shelf'
          : 'bell';
    return {
      type,
      freq: Math.round(Math.max(MIN_FREQ, Math.min(MAX_FREQ, b.freqHz))),
      gain: b.enabled ? Number(((b.gainDb * state.mixPct) / 100).toFixed(2)) : 0,
      q: Number(Math.max(0.3, Math.min(10, b.q)).toFixed(2)),
      color: BAND_COLORS[i],
      fill: `${BAND_COLORS[i]}33`,
      halo: b.enabled && Math.abs(b.rangeDb) > 0.1,
      dyn: b.enabled ? b.rangeDb : 0,
    };
  });
}

function bandResponseDb(f: number, b: DynEq6BandState, extraGainDb = 0): number {
  if (!b.enabled) return 0;
  const g = b.gainDb + extraGainDb;
  const fc = Math.max(MIN_FREQ, Math.min(MAX_FREQ, b.freqHz));
  const q = Math.max(0.25, Math.min(10, b.q));
  const logRatio = Math.log2(Math.max(1, f) / fc);
  const slopeOrder = Math.max(1, parseInt(b.slope, 10) / 6 || 2);

  if (b.shape === 'Low Cut') {
    if (f <= 1) return -36;
    const mag = 1 / Math.sqrt(1 + Math.pow(fc / f, slopeOrder * 2));
    return Math.max(-36, Math.min(30, 20 * Math.log10(Math.max(1e-4, mag))));
  }
  if (b.shape === 'High Cut') {
    const mag = 1 / Math.sqrt(1 + Math.pow(f / fc, slopeOrder * 2));
    return Math.max(-36, Math.min(30, 20 * Math.log10(Math.max(1e-4, mag))));
  }
  if (b.shape === 'Low Shelf') {
    const s = 1 / (1 + Math.pow(f / fc, 2.2 * Math.min(2, q)));
    return g * s;
  }
  if (b.shape === 'High Shelf') {
    const s = 1 / (1 + Math.pow(fc / Math.max(1, f), 2.2 * Math.min(2, q)));
    return g * s;
  }
  if (b.shape === 'Notch') {
    const bw = Math.max(0.08, 0.7 / q);
    const bell = Math.exp(-Math.pow(logRatio / bw, 2));
    return -30 * bell;
  }
  if (b.shape === 'Band Pass') {
    const bw = Math.max(0.18, 1.4 / q);
    const bell = Math.exp(-Math.pow(logRatio / bw, 2));
    return Math.max(-36, -30 * (1 - bell) + g * 0.4);
  }
  // Bell
  const bw = Math.max(0.12, 1.15 / q);
  return g * Math.exp(-Math.pow(logRatio / bw, 2) * 1.45);
}

function fmtFreq(hz: number): string {
  if (hz >= 1000) return `${(hz / 1000).toFixed(2)} kHz`;
  return `${Math.round(hz)} Hz`;
}

function fmtSignedDb(v: number, digits = 1): string {
  const s = Math.abs(v) < 0.05 ? '0.0' : v.toFixed(digits);
  return v >= 0.05 ? `${s} dB` : `${s} dB`;
}

interface MiniX32KnobProps {
  label: string;
  valueText: string;
  norm: number;
  palette: X32LedPalette;
  bipolar?: boolean;
  onDelta: (dn: number) => void;
  onReset: () => void;
}

const MiniX32Knob: React.FC<MiniX32KnobProps> = ({
  label,
  valueText,
  norm,
  palette,
  bipolar = false,
  onDelta,
  onReset,
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const dragRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <div className="flex flex-col items-center select-none shrink-0 min-w-[48px]">
      <span className="text-[8.5px] font-bold text-slate-300 tracking-wide mb-0.5 leading-none">
        {label}
      </span>
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(Math.max(0, Math.min(1, norm)) * 100)}
        title={`${label}: ${valueText} • Kéo/Cuộn (Shift tinh chỉnh) • Nhấp đúp reset`}
        onPointerDown={(e) => {
          e.preventDefault();
          dragRef.current = e.clientY;
          setDragging(true);
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (dragRef.current === null) return;
          const dy = dragRef.current - e.clientY;
          if (Math.abs(dy) >= 1) {
            dragRef.current = e.clientY;
            onDelta((dy / 130) * (e.shiftKey ? 0.25 : 1));
          }
        }}
        onPointerUp={() => {
          dragRef.current = null;
          setDragging(false);
        }}
        onPointerCancel={() => {
          dragRef.current = null;
          setDragging(false);
        }}
        onWheel={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onDelta((e.deltaY < 0 ? 0.035 : -0.035) * (e.shiftKey ? 0.25 : 1));
        }}
        onDoubleClick={onReset}
        className={`relative w-[44px] h-[44px] shrink-0 rounded-full cursor-ns-resize touch-none outline-none focus-visible:ring-1 focus-visible:ring-amber-400/80 transition-transform duration-150 ${
          dragging ? 'scale-[1.05]' : ''
        }`}
      >
        <X32LedRingSvg
          uid={`deq6-${uid}`}
          norm={norm}
          palette={palette}
          bipolar={bipolar}
          dragging={dragging}
        />
      </div>
      <span className="text-[9px] font-mono-tech font-extrabold text-white tabular-nums mt-0.5 leading-none">
        {valueText}
      </span>
    </div>
  );
};

export interface DynamicEq6BandRackProps {
  storageKey: string;
  seedProQBands?: ProQBand[];
  bypassed?: boolean;
  onSyncProQBands?: (bands: ProQBand[]) => void;
  titleLabel?: string;
  rtaTint?: 'blue' | 'green';
  initialBandIdx?: number;
  onSelectBandChange?: (idx: number) => void;
  onOpenChannelSettings?: () => void;
}

export const DynamicEq6BandRack: React.FC<DynamicEq6BandRackProps> = ({
  storageKey,
  seedProQBands,
  bypassed = false,
  onSyncProQBands,
  titleLabel,
  rtaTint = 'blue',
  initialBandIdx = 3,
  onSelectBandChange,
  onOpenChannelSettings,
}) => {
  const [state, setState] = useState<DynEq6GlobalState>(() =>
    loadDynEq6State(storageKey, seedProQBands),
  );
  const [selectedBandIdx, setSelectedBandIdx] = useState<number>(
    Math.max(0, Math.min(5, initialBandIdx)),
  );
  const liveGrBarRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fftBufRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(new ArrayBuffer(512)));
  const rtaSmoothRef = useRef<Float32Array>(new Float32Array(72));
  const dragNodeRef = useRef<number | null>(null);
  const stateRef = useRef<DynEq6GlobalState>(state);
  stateRef.current = state;
  const syncCbRef = useRef(onSyncProQBands);
  syncCbRef.current = onSyncProQBands;
  const hasInteractedRef = useRef(false);

  useEffect(() => {
    setSelectedBandIdx(Math.max(0, Math.min(5, initialBandIdx)));
  }, [initialBandIdx]);

  const selectBand = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(5, idx));
      setSelectedBandIdx(clamped);
      onSelectBandChange?.(clamped);
    },
    [onSelectBandChange],
  );

  // Reload if storageKey changes (e.g., switching SUB / MID / HIGH way inside Drive popup)
  useEffect(() => {
    hasInteractedRef.current = false;
    setState(loadDynEq6State(storageKey, seedProQBands));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // Persist locally on state changes; sync to real audio engine only after user edits
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // ignore storage errors
    }
    if (hasInteractedRef.current && syncCbRef.current) {
      syncCbRef.current(dynEq6ToProQBands(state));
    }
  }, [state, storageKey]);

  const activeBand = state.bands[selectedBandIdx] || state.bands[0];

  const computedAutoGainDb = useMemo(() => {
    const activeSum = state.bands.reduce(
      (acc, b) => acc + (b.enabled ? b.gainDb * 0.24 + b.rangeDb * 0.12 : 0),
      0,
    );
    return Number(Math.max(-12, Math.min(12, -activeSum)).toFixed(1));
  }, [state.bands]);

  const updateState = useCallback(
    (updater: (prev: DynEq6GlobalState) => DynEq6GlobalState) => {
      hasInteractedRef.current = true;
      setState(updater);
    },
    [],
  );

  const updateBand = useCallback(
    (idx: number, patch: Partial<DynEq6BandState>) => {
      hasInteractedRef.current = true;
      setState((prev) => ({
        ...prev,
        bands: prev.bands.map((b, i) => (i === idx ? { ...b, ...patch } : b)),
      }));
    },
    [],
  );

  // Live animation loop for spectrum analyzer + 6-band curves + dynamic ribbons
  useEffect(() => {
    let rafId = 0;

    const renderFrame = () => {
      const cvs = canvasRef.current;
      if (cvs) {
        const rect = cvs.getBoundingClientRect();
        if (rect.width >= 60 && rect.height >= 60) {
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const cw = rect.width;
          const ch = rect.height;
          const targetW = Math.floor(cw * dpr);
          const targetH = Math.floor(ch * dpr);
          if (cvs.width !== targetW || cvs.height !== targetH) {
            cvs.width = targetW;
            cvs.height = targetH;
          }
          const ctx = cvs.getContext('2d');
          if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const st = stateRef.current;
            const padL = 28;
            const padR = 30;
            const padT = 10;
            const padB = 20;
            const pw = Math.max(20, cw - padL - padR);
            const ph = Math.max(20, ch - padT - padB);

            const fToX = (f: number) =>
              padL + ((Math.log10(Math.max(MIN_FREQ, Math.min(MAX_FREQ, f))) - MIN_LOG_F) / (MAX_LOG_F - MIN_LOG_F)) * pw;
            const dbToY = (db: number) =>
              padT + ((DB_MAX - Math.max(DB_MIN, Math.min(DB_MAX, db))) / (DB_MAX - DB_MIN)) * ph;

            // Background deep sapphire console slate
            const bgGrad = ctx.createLinearGradient(0, 0, 0, ch);
            bgGrad.addColorStop(0, '#071022');
            bgGrad.addColorStop(0.55, '#050b18');
            bgGrad.addColorStop(1, '#03060f');
            ctx.fillStyle = bgGrad;
            ctx.fillRect(0, 0, cw, ch);

            // Grid lines (Freq vertical)
            ctx.lineWidth = 1;
            ctx.font = '700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
            const freqs = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
            freqs.forEach((f) => {
              const x = fToX(f);
              ctx.strokeStyle = 'rgba(56,189,248,0.10)';
              ctx.beginPath();
              ctx.moveTo(x, padT);
              ctx.lineTo(x, padT + ph);
              ctx.stroke();
              ctx.fillStyle = 'rgba(148,163,184,0.68)';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'top';
              ctx.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x, padT + ph + 4);
            });

            // Grid lines (dB horizontal + left dBFS / right dB labels)
            [30, 18, 12, 6, 0, -6, -12, -18, -30].forEach((db) => {
              const y = dbToY(db);
              ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.34)' : 'rgba(56,189,248,0.08)';
              ctx.beginPath();
              ctx.moveTo(padL, y);
              ctx.lineTo(padL + pw, y);
              ctx.stroke();

              if ([30, 18, 6, 0, -6, -18, -30].includes(db)) {
                ctx.fillStyle = db === 0 ? 'rgba(226,232,240,0.88)' : 'rgba(148,163,184,0.58)';
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(db > 0 ? `+${db}` : String(db), padL + pw + 5, y);
              }
            });

            // Left dBFS markers
            [
              [-20, 20],
              [-40, 0],
              [-60, -16],
              [-80, -28],
            ].forEach(([lblDb, plotDb]) => {
              const y = dbToY(plotDb);
              ctx.fillStyle = 'rgba(148,163,184,0.42)';
              ctx.textAlign = 'right';
              ctx.textBaseline = 'middle';
              ctx.fillText(String(lblDb), padL - 5, y);
            });

            // Live real Web Audio FFT spectrum bars (electric blue for CH/Master, emerald green for Drive)
            const spec = audioEngine.readMasterSpectrum(fftBufRef.current);
            const smooth = rtaSmoothRef.current;
            const barCount = smooth.length;
            const gap = 2;
            const barW = Math.max(1.5, pw / barCount - gap);
            let energy = 0;

            for (let i = 0; i < barCount; i++) {
              let target = 0;
              if (spec.ok) {
                const bins = fftBufRef.current;
                const nyquist = spec.sampleRate / 2;
                const f = Math.pow(10, MIN_LOG_F + (i / (barCount - 1)) * (MAX_LOG_F - MIN_LOG_F));
                const binIdx = Math.min(
                  bins.length - 1,
                  Math.max(0, Math.round((f / nyquist) * (bins.length - 1))),
                );
                target = bins[binIdx] / 255;
              }
              smooth[i] += (target - smooth[i]) * (target > smooth[i] ? 0.55 : 0.16);
              const vNorm = smooth[i];
              energy += vNorm;
              if (vNorm > 0.015) {
                const bh = vNorm * ph * 0.9;
                const bx = padL + (i / barCount) * pw;
                const by = padT + ph - bh;
                const bGrad = ctx.createLinearGradient(0, padT + ph, 0, by);
                if (rtaTint === 'green') {
                  bGrad.addColorStop(0, 'rgba(16, 185, 129, 0.12)');
                  bGrad.addColorStop(0.65, 'rgba(47, 224, 122, 0.44)');
                  bGrad.addColorStop(1, 'rgba(134, 239, 172, 0.85)');
                } else {
                  bGrad.addColorStop(0, 'rgba(30, 64, 175, 0.16)');
                  bGrad.addColorStop(0.65, 'rgba(56, 189, 248, 0.46)');
                  bGrad.addColorStop(1, 'rgba(125, 211, 252, 0.88)');
                }
                ctx.fillStyle = bGrad;
                ctx.fillRect(bx, by, barW, bh);
              }
            }
            if (liveGrBarRef.current) {
              liveGrBarRef.current.style.width = `${spec.ok ? Math.min(100, Math.round((energy / barCount) * 200)) : 0}%`;
            }

            // Dynamic range ribbons + dashed dynamic curves for active bands
            const activeBands = st.bands.filter((b) => b.enabled && !b.mute);
            const anySolo = activeBands.some((b) => b.solo);
            const audibleBands = anySolo ? activeBands.filter((b) => b.solo) : activeBands;

            st.bands.forEach((b, idx) => {
              if (!b.enabled || b.mute) return;
              const isSel = idx === selectedBandIdx;
              const hasDyn = Math.abs(b.rangeDb) > 0.1;
              if (!hasDyn && !isSel) return;

              ctx.save();
              const steps = 120;
              const yZero = dbToY(0);

              if (hasDyn) {
                ctx.beginPath();
                for (let i = 0; i <= steps; i++) {
                  const f = Math.pow(10, MIN_LOG_F + (i / steps) * (MAX_LOG_F - MIN_LOG_F));
                  const dbBase = bandResponseDb(f, b, 0);
                  const px = fToX(f);
                  const py = dbToY(dbBase);
                  if (i === 0) ctx.moveTo(px, py);
                  else ctx.lineTo(px, py);
                }
                for (let i = steps; i >= 0; i--) {
                  const f = Math.pow(10, MIN_LOG_F + (i / steps) * (MAX_LOG_F - MIN_LOG_F));
                  const dbDyn = bandResponseDb(f, b, b.rangeDb);
                  ctx.lineTo(fToX(f), dbToY(dbDyn));
                }
                ctx.closePath();
                ctx.fillStyle = `${b.color}2b`;
                ctx.fill();

                // Per-band dashed dynamic curve
                ctx.beginPath();
                ctx.setLineDash([4, 3]);
                for (let i = 0; i <= steps; i++) {
                  const f = Math.pow(10, MIN_LOG_F + (i / steps) * (MAX_LOG_F - MIN_LOG_F));
                  const px = fToX(f);
                  const py = dbToY(bandResponseDb(f, b, b.rangeDb));
                  if (i === 0) ctx.moveTo(px, py);
                  else ctx.lineTo(px, py);
                }
                ctx.strokeStyle = `${b.color}cc`;
                ctx.lineWidth = isSel ? 1.5 : 1.0;
                ctx.stroke();
                ctx.setLineDash([]);
              }

              if (isSel) {
                ctx.beginPath();
                for (let i = 0; i <= steps; i++) {
                  const f = Math.pow(10, MIN_LOG_F + (i / steps) * (MAX_LOG_F - MIN_LOG_F));
                  const dbVal = bandResponseDb(f, b, 0);
                  const px = fToX(f);
                  const py = dbToY(dbVal);
                  if (i === 0) ctx.moveTo(px, py);
                  else ctx.lineTo(px, py);
                }
                ctx.strokeStyle = b.color;
                ctx.lineWidth = 1.6;
                ctx.stroke();

                // Soft tint between 0 dB and selected curve
                ctx.lineTo(padL + pw, yZero);
                ctx.lineTo(padL, yZero);
                ctx.closePath();
                ctx.fillStyle = `${b.color}1c`;
                ctx.fill();
              }
              ctx.restore();
            });

            // Dashed yellow composite dynamic curve (static + live/range dynamic excursion)
            const mixFactor = bypassed ? 0 : st.mixPct / 100;
            const steps = 180;
            const dynExcursion = spec.ok ? Math.min(1, (energy / barCount) * 2.2) : 0.65;
            if (!bypassed && audibleBands.some((b) => Math.abs(b.rangeDb) > 0.1)) {
              ctx.save();
              ctx.beginPath();
              ctx.setLineDash([5, 4]);
              for (let i = 0; i <= steps; i++) {
                const f = Math.pow(10, MIN_LOG_F + (i / steps) * (MAX_LOG_F - MIN_LOG_F));
                let sumDyn = 0;
                audibleBands.forEach((b) => {
                  sumDyn += bandResponseDb(f, b, b.rangeDb * dynExcursion);
                });
                sumDyn *= mixFactor;
                const px = fToX(f);
                const py = dbToY(sumDyn);
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
              ctx.lineWidth = 1.8;
              ctx.stroke();
              ctx.setLineDash([]);
              ctx.restore();
            }

            // Master white luminous composite EQ curve
            ctx.save();
            ctx.beginPath();
            for (let i = 0; i <= steps; i++) {
              const f = Math.pow(10, MIN_LOG_F + (i / steps) * (MAX_LOG_F - MIN_LOG_F));
              let sum = 0;
              audibleBands.forEach((b) => {
                sum += bandResponseDb(f, b, 0);
              });
              sum *= mixFactor;
              const px = fToX(f);
              const py = dbToY(sum);
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.shadowColor = bypassed ? 'transparent' : 'rgba(186,230,253,0.65)';
            ctx.shadowBlur = 7;
            ctx.strokeStyle = bypassed ? 'rgba(148,163,184,0.55)' : '#f8fafc';
            ctx.lineWidth = 2.5;
            ctx.stroke();
            ctx.restore();

            // 6 numbered draggable nodes
            st.bands.forEach((b, idx) => {
              const nx = fToX(b.freqHz);
              const ny = dbToY(b.enabled && !b.mute ? b.gainDb : 0);
              const isSel = idx === selectedBandIdx;
              ctx.save();
              ctx.globalAlpha = b.enabled && !b.mute ? 1 : 0.38;

              if (isSel) {
                ctx.beginPath();
                ctx.arc(nx, ny, 13.5, 0, Math.PI * 2);
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1.8;
                ctx.shadowColor = b.color;
                ctx.shadowBlur = 14;
                ctx.stroke();
                ctx.shadowBlur = 0;
              }

              ctx.beginPath();
              ctx.arc(nx, ny, 9.2, 0, Math.PI * 2);
              ctx.fillStyle = b.color;
              ctx.fill();

              ctx.font = '800 9.5px ui-sans-serif, system-ui, sans-serif';
              ctx.fillStyle = '#050b18';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(String(b.id), nx, ny + 0.5);
              ctx.restore();
            });
          }
        }
      }
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [selectedBandIdx, bypassed, rtaTint]);

  const coordsToFreqGain = (e: React.PointerEvent<HTMLCanvasElement> | React.WheelEvent<HTMLCanvasElement>) => {
    const cvs = canvasRef.current;
    if (!cvs) return null;
    const rect = cvs.getBoundingClientRect();
    const padL = 28;
    const padR = 30;
    const padT = 10;
    const padB = 20;
    const pw = Math.max(20, rect.width - padL - padR);
    const ph = Math.max(20, rect.height - padT - padB);
    const rx = Math.max(0, Math.min(1, (e.clientX - rect.left - padL) / pw));
    const ry = Math.max(0, Math.min(1, (e.clientY - rect.top - padT) / ph));
    const freqHz = Math.pow(10, MIN_LOG_F + rx * (MAX_LOG_F - MIN_LOG_F));
    const gainDb = DB_MAX - ry * (DB_MAX - DB_MIN);
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      pw,
      ph,
      padL,
      padT,
      freqHz: Math.max(MIN_FREQ, Math.min(MAX_FREQ, Math.round(freqHz))),
      gainDb: Math.max(-24, Math.min(24, Number((Math.round(gainDb * 2) / 2).toFixed(1)))),
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = coordsToFreqGain(e);
    if (!c) return;
    let bestIdx = selectedBandIdx;
    let bestDist = Infinity;
    state.bands.forEach((b, idx) => {
      const bx =
        c.padL + ((Math.log10(Math.max(MIN_FREQ, Math.min(MAX_FREQ, b.freqHz))) - MIN_LOG_F) / (MAX_LOG_F - MIN_LOG_F)) * c.pw;
      const by = c.padT + ((DB_MAX - Math.max(DB_MIN, Math.min(DB_MAX, b.gainDb))) / (DB_MAX - DB_MIN)) * c.ph;
      const d = Math.hypot(c.x - bx, c.y - by);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = idx;
      }
    });
    selectBand(bestIdx);
    dragNodeRef.current = bestIdx;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (bestDist < 36) {
      updateBand(bestIdx, { enabled: true, freqHz: c.freqHz, gainDb: c.gainDb });
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragNodeRef.current === null) return;
    const c = coordsToFreqGain(e);
    if (!c) return;
    updateBand(dragNodeRef.current, { enabled: true, freqHz: c.freqHz, gainDb: c.gainDb });
  };

  const handleCanvasPointerUp = () => {
    dragNodeRef.current = null;
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const step = (e.shiftKey ? 0.08 : 0.25) * (e.deltaY < 0 ? 1 : -1);
    updateBand(selectedBandIdx, {
      q: Number(Math.max(0.25, Math.min(10, activeBand.q + step)).toFixed(2)),
    });
  };

  const handleCanvasDoubleClick = () => {
    updateBand(selectedBandIdx, { enabled: !activeBand.enabled });
  };

  const freqNorm =
    (Math.log10(Math.max(MIN_FREQ, Math.min(MAX_FREQ, activeBand.freqHz))) - MIN_LOG_F) /
    (MAX_LOG_F - MIN_LOG_F);
  const gainNorm = (activeBand.gainDb + 24) / 48;
  const qNorm = (activeBand.q - 0.25) / 9.75;
  const thrNorm = (activeBand.thresholdDb + 60) / 60;
  const ratioNorm = (activeBand.ratio - 1) / 19;
  const kneeNorm = activeBand.kneeDb / 24;
  const rangeNorm = (activeBand.rangeDb + 24) / 48;
  const atkNorm = Math.log10(Math.max(0.5, activeBand.attackMs) / 0.5) / Math.log10(200 / 0.5);
  const relNorm = Math.log10(Math.max(10, activeBand.releaseMs) / 10) / Math.log10(1500 / 10);
  const inNorm = (state.inputDb + 18) / 36;
  const mixNorm = state.mixPct / 100;
  const outNorm = (state.outputDb + 18) / 36;

  return (
    <div className="flex flex-col rounded-xl border border-sky-500/35 bg-[#060c1a] overflow-hidden shadow-[0_0_24px_rgba(14,165,233,0.12),inset_0_1px_0_rgba(255,255,255,0.08)]">
      {/* Subtle Top Strip Label */}
      {titleLabel && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 border-b border-sky-900/60 bg-gradient-to-r from-[#0a162d] via-[#071022] to-[#0a162d]">
          <div className="flex items-center gap-2">
            <span className="text-[9.5px] font-extrabold tracking-wider text-sky-100 uppercase">
              {titleLabel}
            </span>
            <span className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-[7.5px] font-mono-tech font-bold text-sky-300">
              RTA {rtaTint === 'green' ? 'GREEN' : 'BLUE'} LIVE
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="hidden md:inline text-[8px] font-mono-tech text-slate-400">
              Kéo điểm = Freq/Gain • Cuộn = Q • Đúp = Bật/Tắt
            </span>
            {onOpenChannelSettings && (
              <button
                type="button"
                onClick={onOpenChannelSettings}
                className="px-2 py-0.5 rounded border border-sky-400/60 bg-sky-500/20 text-[8.5px] font-extrabold text-sky-100 hover:bg-sky-500/30 cursor-pointer"
              >
                Cài đặt kênh
              </button>
            )}
            <button
              type="button"
              onClick={() => updateState(() => createDefaultDynEq6State())}
              className="px-2 py-0.5 rounded border border-slate-700 bg-slate-900 text-[8.5px] font-extrabold text-amber-300 hover:border-amber-400 cursor-pointer"
            >
              FLAT 6-BAND
            </button>
          </div>
        </div>
      )}

      {/* Main Spectrum + Interactive 6-Band Dynamic EQ Graph */}
      <div className="relative h-[220px] sm:h-[248px] w-full bg-[#090c13]">
        <canvas
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={handleCanvasPointerUp}
          onWheel={handleCanvasWheel}
          onDoubleClick={handleCanvasDoubleClick}
          className="w-full h-full block touch-none cursor-crosshair"
        />
      </div>

      {/* Middle 6-Band Selector Strip + Active Band ON/OFF, SC, SOLO, MUTE */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 bg-[#081022] border-y border-sky-900/60">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[8px] font-extrabold tracking-widest text-slate-400 uppercase mr-0.5">
            BAND
          </span>
          {state.bands.map((b, idx) => {
            const isSel = idx === selectedBandIdx;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => selectBand(idx)}
                aria-pressed={isSel}
                title={`Band ${b.id}: ${fmtFreq(b.freqHz)} · ${fmtSignedDb(b.gainDb)}`}
                className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold cursor-pointer transition"
                style={{
                  border: `1.5px solid ${isSel ? b.color : 'rgba(100,116,139,0.45)'}`,
                  backgroundColor: isSel ? `${b.color}28` : 'rgba(10,18,36,0.9)',
                  color: b.enabled && !b.mute ? (isSel ? '#ffffff' : b.color) : '#64748b',
                  boxShadow: isSel ? `0 0 12px ${b.color}66` : undefined,
                  opacity: b.enabled && !b.mute ? 1 : 0.52,
                }}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: b.color }}
                />
                <span>{b.id}</span>
                {b.scListen && (
                  <span className="px-1 rounded bg-emerald-500/25 text-emerald-300 text-[6.5px] font-mono-tech leading-tight">
                    SC
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1">
          <span className="hidden sm:inline text-[8px] font-mono-tech font-bold text-slate-400 mr-1">
            DYNAMIC · BAND {activeBand.id}
          </span>
          <button
            type="button"
            onClick={() => updateBand(selectedBandIdx, { enabled: !activeBand.enabled })}
            aria-pressed={activeBand.enabled}
            className={`px-2 py-0.5 rounded border text-[8.5px] font-extrabold cursor-pointer transition ${
              activeBand.enabled
                ? 'border-sky-400 bg-sky-500/25 text-sky-100 shadow-[0_0_8px_rgba(56,189,248,0.3)]'
                : 'border-slate-700 bg-slate-900 text-slate-500'
            }`}
          >
            {activeBand.enabled ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => updateBand(selectedBandIdx, { scListen: !activeBand.scListen })}
            aria-pressed={activeBand.scListen}
            title={`Sidechain Dynamic Band ${activeBand.id}`}
            className={`px-2 py-0.5 rounded border text-[8.5px] font-extrabold cursor-pointer transition ${
              activeBand.scListen
                ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300 shadow-[0_0_8px_rgba(52,211,153,0.4)]'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
            }`}
          >
            SC
          </button>
          <button
            type="button"
            onClick={() => updateBand(selectedBandIdx, { solo: !activeBand.solo })}
            aria-pressed={activeBand.solo}
            title={`Nghe riêng (Solo) Band ${activeBand.id}`}
            className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[8.5px] font-extrabold cursor-pointer transition ${
              activeBand.solo
                ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
            }`}
          >
            {activeBand.solo ? <Volume2 size={10} /> : <VolumeX size={10} className="opacity-70" />}
            <span>SOLO</span>
          </button>
          <button
            type="button"
            onClick={() => updateBand(selectedBandIdx, { mute: !activeBand.mute })}
            aria-pressed={Boolean(activeBand.mute)}
            title={`Tắt tiếng (Mute) Band ${activeBand.id}`}
            className={`px-2 py-0.5 rounded border text-[8.5px] font-extrabold cursor-pointer transition ${
              activeBand.mute
                ? 'border-rose-400 bg-rose-600/35 text-rose-100'
                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
            }`}
          >
            MUTE
          </button>
        </div>
      </div>

      {/* Bottom Studio Console Bar: Dropdowns | Freq Gain Q | Thr Ratio Knee Range | Atk Rel | In Mix Out */}
      <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 px-2.5 py-2 bg-gradient-to-b from-[#131722] to-[#0a0d14]">
        {/* Left: 3 Filter / Slope / Stereo Dropdowns */}
        <div className="flex flex-col gap-1 min-w-[96px] shrink-0">
          <select
            aria-label="Kiểu lọc Band"
            value={activeBand.shape}
            onChange={(e) => updateBand(selectedBandIdx, { shape: e.target.value as DynEqFilterShape })}
            className="bg-[#0b0f18] border border-slate-700/90 rounded px-1.5 py-1 text-[9.5px] font-bold text-slate-100 outline-none focus:border-sky-400 cursor-pointer"
          >
            {SHAPES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            aria-label="Độ dốc Slope"
            value={activeBand.slope}
            onChange={(e) => updateBand(selectedBandIdx, { slope: e.target.value as DynEqSlope })}
            className="bg-[#0b0f18] border border-slate-700/90 rounded px-1.5 py-1 text-[9.5px] font-bold text-slate-100 outline-none focus:border-sky-400 cursor-pointer"
          >
            {SLOPES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            aria-label="Chế độ Stereo"
            value={activeBand.stereoMode}
            onChange={(e) => updateBand(selectedBandIdx, { stereoMode: e.target.value as DynEqStereoMode })}
            className="bg-[#0b0f18] border border-slate-700/90 rounded px-1.5 py-1 text-[9.5px] font-bold text-slate-100 outline-none focus:border-sky-400 cursor-pointer"
          >
            {STEREO_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        {/* Group 1: EQ (Blue/Cyan X32 LED Ring Knobs) */}
        <div className="flex items-start gap-1.5 pl-2 border-l border-slate-800/80">
          <MiniX32Knob
            label="Freq"
            valueText={fmtFreq(activeBand.freqHz)}
            norm={freqNorm}
            palette="cyan"
            onDelta={(dn) => {
              const nextLog = Math.max(MIN_LOG_F, Math.min(MAX_LOG_F, Math.log10(activeBand.freqHz) + dn * (MAX_LOG_F - MIN_LOG_F)));
              updateBand(selectedBandIdx, { freqHz: Math.round(Math.pow(10, nextLog)) });
            }}
            onReset={() => updateBand(selectedBandIdx, { freqHz: createDefaultDynEq6State().bands[selectedBandIdx].freqHz })}
          />
          <MiniX32Knob
            label="Gain"
            valueText={fmtSignedDb(activeBand.gainDb)}
            norm={gainNorm}
            palette="cyan"
            bipolar
            onDelta={(dn) =>
              updateBand(selectedBandIdx, {
                gainDb: Number(Math.max(-24, Math.min(24, activeBand.gainDb + dn * 48)).toFixed(1)),
              })
            }
            onReset={() => updateBand(selectedBandIdx, { gainDb: 0 })}
          />
          <MiniX32Knob
            label="Q"
            valueText={activeBand.q.toFixed(2)}
            norm={qNorm}
            palette="cyan"
            onDelta={(dn) =>
              updateBand(selectedBandIdx, {
                q: Number(Math.max(0.25, Math.min(10, activeBand.q + dn * 9.75)).toFixed(2)),
              })
            }
            onReset={() => updateBand(selectedBandIdx, { q: 1.0 })}
          />
        </div>

        {/* Group 2: Dynamics (Amber X32 LED Ring Knobs + AUTO Threshold) */}
        <div className="flex items-start gap-1.5 pl-2 border-l border-slate-800/80">
          <div className="flex flex-col items-center">
            <MiniX32Knob
              label="Threshold"
              valueText={`${activeBand.thresholdDb.toFixed(1)} dB`}
              norm={thrNorm}
              palette="amber"
              onDelta={(dn) =>
                updateBand(selectedBandIdx, {
                  thresholdDb: Number(Math.max(-60, Math.min(0, activeBand.thresholdDb + dn * 60)).toFixed(1)),
                })
              }
              onReset={() => updateBand(selectedBandIdx, { thresholdDb: -24 })}
            />
            <div className="relative w-11 h-1 rounded-full bg-slate-900 overflow-hidden mt-1 border border-slate-800">
              <div
                ref={liveGrBarRef}
                className="h-full bg-emerald-400 transition-[width] duration-75"
                style={{ width: '0%' }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-white"
                style={{ left: `${Math.max(2, Math.min(98, thrNorm * 100))}%` }}
              />
            </div>
            <button
              type="button"
              onClick={() => updateBand(selectedBandIdx, { autoThreshold: !activeBand.autoThreshold })}
              aria-pressed={activeBand.autoThreshold}
              className={`mt-1 px-2 py-0.2 rounded-full border text-[7px] font-extrabold cursor-pointer transition ${
                activeBand.autoThreshold
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
              }`}
            >
              {activeBand.autoThreshold ? 'AUTO THR' : 'AUTO'}
            </button>
          </div>
          <MiniX32Knob
            label="Ratio"
            valueText={`${activeBand.ratio.toFixed(1)}:1`}
            norm={ratioNorm}
            palette="amber"
            onDelta={(dn) =>
              updateBand(selectedBandIdx, {
                ratio: Number(Math.max(1, Math.min(20, activeBand.ratio + dn * 19)).toFixed(1)),
              })
            }
            onReset={() => updateBand(selectedBandIdx, { ratio: 4.0 })}
          />
          <MiniX32Knob
            label="Knee"
            valueText={`${activeBand.kneeDb.toFixed(1)} dB`}
            norm={kneeNorm}
            palette="amber"
            onDelta={(dn) =>
              updateBand(selectedBandIdx, {
                kneeDb: Number(Math.max(0, Math.min(24, activeBand.kneeDb + dn * 24)).toFixed(1)),
              })
            }
            onReset={() => updateBand(selectedBandIdx, { kneeDb: 6.0 })}
          />
          <MiniX32Knob
            label="Range"
            valueText={fmtSignedDb(activeBand.rangeDb)}
            norm={rangeNorm}
            palette="amber"
            bipolar
            onDelta={(dn) =>
              updateBand(selectedBandIdx, {
                rangeDb: Number(Math.max(-24, Math.min(24, activeBand.rangeDb + dn * 48)).toFixed(1)),
              })
            }
            onReset={() => updateBand(selectedBandIdx, { rangeDb: 0 })}
          />
        </div>

        {/* Group 3: Envelope (Purple X32 LED Ring Knobs) */}
        <div className="flex items-start gap-1.5 pl-2 border-l border-slate-800/80">
          <MiniX32Knob
            label="Attack"
            valueText={`${activeBand.attackMs.toFixed(1)} ms`}
            norm={atkNorm}
            palette="purple"
            onDelta={(dn) => {
              const cur = Math.log10(Math.max(0.5, activeBand.attackMs) / 0.5) / Math.log10(200 / 0.5);
              const nxt = Math.max(0, Math.min(1, cur + dn));
              updateBand(selectedBandIdx, {
                attackMs: Number((0.5 * Math.pow(200 / 0.5, nxt)).toFixed(1)),
              });
            }}
            onReset={() => updateBand(selectedBandIdx, { attackMs: 10 })}
          />
          <MiniX32Knob
            label="Release"
            valueText={`${Math.round(activeBand.releaseMs)} ms`}
            norm={relNorm}
            palette="purple"
            onDelta={(dn) => {
              const cur = Math.log10(Math.max(10, activeBand.releaseMs) / 10) / Math.log10(1500 / 10);
              const nxt = Math.max(0, Math.min(1, cur + dn));
              updateBand(selectedBandIdx, {
                releaseMs: Math.round(10 * Math.pow(1500 / 10, nxt)),
              });
            }}
            onReset={() => updateBand(selectedBandIdx, { releaseMs: 120 })}
          />
        </div>

        {/* Group 4: Input / Mix / Output (Green X32 LED Ring Knobs + AUTO GAIN Bar) */}
        <div className="flex flex-col gap-1 pl-2 border-l border-slate-800/80">
          <div className="flex items-start gap-1.5">
            <MiniX32Knob
              label="Input"
              valueText={fmtSignedDb(state.inputDb)}
              norm={inNorm}
              palette="green"
              bipolar
              onDelta={(dn) =>
                updateState((p) => ({
                  ...p,
                  inputDb: Number(Math.max(-18, Math.min(18, p.inputDb + dn * 36)).toFixed(1)),
                }))
              }
              onReset={() => updateState((p) => ({ ...p, inputDb: 0 }))}
            />
            <MiniX32Knob
              label="Mix"
              valueText={`${state.mixPct.toFixed(1)} %`}
              norm={mixNorm}
              palette="green"
              onDelta={(dn) =>
                updateState((p) => ({
                  ...p,
                  mixPct: Number(Math.max(0, Math.min(100, p.mixPct + dn * 100)).toFixed(1)),
                }))
              }
              onReset={() => updateState((p) => ({ ...p, mixPct: 100 }))}
            />
            <MiniX32Knob
              label="Output"
              valueText={fmtSignedDb(state.outputDb)}
              norm={outNorm}
              palette="green"
              bipolar
              onDelta={(dn) =>
                updateState((p) => ({
                  ...p,
                  outputDb: Number(Math.max(-18, Math.min(18, p.outputDb + dn * 36)).toFixed(1)),
                }))
              }
              onReset={() => updateState((p) => ({ ...p, outputDb: 0 }))}
            />
          </div>

          <button
            type="button"
            onClick={() => updateState((p) => ({ ...p, autoGain: !p.autoGain }))}
            className="flex flex-col gap-0.5 cursor-pointer group"
            title="Tự động bù âm lượng theo mức tăng/giảm EQ"
          >
            <div className="flex items-center justify-between text-[7.5px] font-mono-tech font-extrabold">
              <span className={state.autoGain ? 'text-emerald-300' : 'text-slate-500'}>
                AUTO GAIN
              </span>
              <span className="text-sky-300 tabular-nums">
                {computedAutoGainDb >= 0 ? `+${computedAutoGainDb.toFixed(1)}` : computedAutoGainDb.toFixed(1)} dB
              </span>
            </div>
            <div className="relative w-full h-1.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
              <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-600" />
              <div
                className="h-full bg-amber-400 transition-[left,width] duration-100 absolute top-0 bottom-0"
                style={{
                  left: `${Math.min(50, 50 + (computedAutoGainDb / 24) * 100)}%`,
                  width: `${Math.min(50, Math.abs((computedAutoGainDb / 24) * 100))}%`,
                  opacity: state.autoGain ? 1 : 0.3,
                }}
              />
            </div>
          </button>
        </div>
      </div>
    </div>
  );
};
