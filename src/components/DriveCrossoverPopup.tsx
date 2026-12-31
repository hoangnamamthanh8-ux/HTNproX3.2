import React, { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../audio/audioEngine';
import {
  DriveHardwareOutPair,
  DriveRackState,
  DriveRouteTarget,
  DriveWayId,
} from '../types/mixer';
import { faderToDbLabel, formatHzCompact } from '../utils/dspMath';
import { DynamicEq6BandRack } from './DynamicEq6BandRack';

export interface DriveCrossoverPopupProps {
  driveRack: DriveRackState;
  initialWayId: DriveWayId;
  onClose: () => void;
  onUpdateDriveRack: (updater: (prev: DriveRackState) => DriveRackState) => void;
  onEnsureAudio?: () => void;
}

const DRIVE_UI_PREFS_KEY = 'htnprox_drive_xover_ui_v1';

type OutMode = '2CH OUT STEREO' | '2CH OUT MONO' | '2.1 OUT';
type SlopeDb = 6 | 12 | 24 | 48;

const SLOPES: SlopeDb[] = [6, 12, 24, 48];

const ROUTE_TARGETS: { id: DriveRouteTarget; label: string }[] = [
  { id: 'MAIN', label: 'MAIN L/R' },
  { id: 'AUX1', label: 'AUX 1' },
  { id: 'AUX2', label: 'AUX 2' },
  { id: 'AUX3', label: 'AUX 3' },
  { id: 'AUX4', label: 'AUX 4' },
  { id: 'AUX5', label: 'AUX 5' },
  { id: 'AUX6', label: 'AUX 6' },
  { id: 'MON1', label: 'MON 1' },
  { id: 'MON2', label: 'MON 2' },
  { id: 'MON3', label: 'MON 3' },
  { id: 'MON4', label: 'MON 4' },
  { id: 'MON5', label: 'MON 5' },
];

const HW_OUT_PAIRS: { id: DriveHardwareOutPair; label: string }[] = [
  { id: 'DEFAULT', label: 'Auto L/R' },
  { id: 'OUT_1_2', label: 'OUT 1–2' },
  { id: 'OUT_3_4', label: 'OUT 3–4' },
  { id: 'OUT_5_6', label: 'OUT 5–6' },
  { id: 'OUT_7_8', label: 'OUT 7–8' },
];

const WAY_COLORS: Record<
  DriveWayId,
  { stroke: string; fill: string; text: string; border: string; accent: string; title: string }
> = {
  sub: {
    stroke: '#ff3b4e',
    fill: 'rgba(255,59,78,0.22)',
    text: 'text-rose-400',
    border: 'border-rose-500/80',
    accent: 'accent-rose-500',
    title: 'SUB',
  },
  mid: {
    stroke: '#ff8a1e',
    fill: 'rgba(255,138,30,0.20)',
    text: 'text-amber-400',
    border: 'border-amber-500/80',
    accent: 'accent-amber-400',
    title: 'MID / LOW',
  },
  high: {
    stroke: '#29b6ff',
    fill: 'rgba(41,182,255,0.20)',
    text: 'text-sky-400',
    border: 'border-sky-500/80',
    accent: 'accent-sky-400',
    title: 'HIGH',
  },
};

type DragMode =
  | { kind: 'freq'; target: 'subHpf' | 'subMid' | 'midHigh' | 'highLpf' }
  | { kind: 'gain'; way: DriveWayId }
  | null;

function fmtHzPill(hz: number): string {
  if (hz >= 1000) return `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2).replace(/\.?0+$/, '')} kHz`;
  return `${Math.round(hz)} Hz`;
}

function faderPctToDb(pct: number): number {
  if (pct <= 0) return -36;
  return Number((((pct - 82) / 18) * 6).toFixed(1));
}

function dbToFaderPct(db: number): number {
  return Math.max(0, Math.min(100, 82 + (db / 6) * 18));
}

function loadDriveUiPrefs(): { link: boolean; signalRta: boolean; outMode: OutMode } {
  try {
    const raw = localStorage.getItem(DRIVE_UI_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<{ link: boolean; signalRta: boolean; outMode: OutMode }>;
      return {
        link: typeof parsed.link === 'boolean' ? parsed.link : true,
        signalRta: typeof parsed.signalRta === 'boolean' ? parsed.signalRta : true,
        outMode:
          parsed.outMode === '2CH OUT MONO' || parsed.outMode === '2.1 OUT'
            ? parsed.outMode
            : '2CH OUT STEREO',
      };
    }
  } catch {
    // ignore storage errors
  }
  return { link: true, signalRta: true, outMode: '2CH OUT STEREO' };
}

export const DriveCrossoverPopup: React.FC<DriveCrossoverPopupProps> = ({
  driveRack,
  initialWayId,
  onClose,
  onUpdateDriveRack,
  onEnsureAudio,
}) => {
  const initialPrefs = useRef(loadDriveUiPrefs()).current;
  const [selectedWay, setSelectedWay] = useState<DriveWayId>(initialWayId);
  const [viewMode, setViewMode] = useState<'crossover' | 'dyneq6'>('crossover');
  const [activeEqBandIdx, setActiveEqBandIdx] = useState<number>(0);
  const [linkXover, setLinkXover] = useState<boolean>(initialPrefs.link);
  const [signalRta, setSignalRta] = useState<boolean>(initialPrefs.signalRta);
  const [outMode, setOutMode] = useState<OutMode>(initialPrefs.outMode);
  const [hoverTarget, setHoverTarget] = useState<string | null>(null);
  const [activeHint, setActiveHint] = useState<string | null>(null);
  const [phaseReadout, setPhaseReadout] = useState(() =>
    audioEngine.measureDrivePhaseAndDelay('mid', 'sub'),
  );
  const initialGen = audioEngine.getTestSignalStatus();
  const [genMode, setGenMode] = useState<'off' | 'pink' | 'white' | 'sine' | 'sweep'>(initialGen.mode);
  const [genTarget, setGenTarget] = useState<'MAIN' | 'SUB' | 'MID' | 'HIGH'>(initialGen.target);
  const [genFreq, setGenFreq] = useState<number>(initialGen.freqHz);
  const [genLevelDb, setGenLevelDb] = useState<number>(
    Math.max(-42, Math.min(-6, initialGen.levelDb)),
  );
  const [wayLevels, setWayLevels] = useState<Record<DriveWayId, number>>({
    sub: 0,
    mid: 0,
    high: 0,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fftBufRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(new ArrayBuffer(512)));
  const dragRef = useRef<DragMode>(null);
  const stateRef = useRef({ driveRack, selectedWay, hoverTarget, signalRta });
  stateRef.current = { driveRack, selectedWay, hoverTarget, signalRta };

  useEffect(() => {
    try {
      localStorage.setItem(
        DRIVE_UI_PREFS_KEY,
        JSON.stringify({ link: linkXover, signalRta, outMode }),
      );
    } catch {
      // ignore storage errors
    }
  }, [linkXover, signalRta, outMode]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setPhaseReadout(audioEngine.measureDrivePhaseAndDelay('mid', 'sub'));
    }, 280);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setSelectedWay(initialWayId);
  }, [initialWayId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const toggleTestGen = (mode: 'pink' | 'white' | 'sine' | 'sweep') => {
    if (genMode === mode) {
      audioEngine.stopTestSignal();
      setGenMode('off');
      return;
    }
    onEnsureAudio?.();
    audioEngine.startTestSignal(mode, genFreq, genLevelDb, genTarget);
    setGenMode(mode);
  };

  const cycleOutMode = () => {
    const next: OutMode =
      outMode === '2CH OUT STEREO'
        ? '2CH OUT MONO'
        : outMode === '2CH OUT MONO'
          ? '2.1 OUT'
          : '2CH OUT STEREO';
    setOutMode(next);
    if (next === '2.1 OUT') {
      onUpdateDriveRack((prev) => ({
        sub: { ...prev.sub, outputPair: 'OUT_3_4' },
        mid: { ...prev.mid, outputPair: 'OUT_1_2' },
        high: { ...prev.high, outputPair: 'OUT_1_2' },
      }));
      setActiveHint('2.1 OUT: SUB → OUT 3–4, MID/HIGH → OUT 1–2');
    } else {
      setActiveHint(`Chế độ đầu ra: ${next}`);
    }
    window.setTimeout(() => setActiveHint(null), 1800);
  };

  const subHpf = driveRack.sub.hpfHz ?? 35;
  const xSubMid = driveRack.sub.lpfHz ?? 237;
  const xMidHigh = driveRack.mid.lpfHz ?? 1120;
  const highLpf = driveRack.high.lpfHz ?? 18000;

  const syncCrossover = (
    nextSubHpf: number,
    nextSubMid: number,
    nextMidHigh: number,
    nextHighLpf: number,
  ) => {
    const sh = Math.max(20, Math.min(160, Math.round(nextSubHpf)));
    const sm = Math.max(sh + 30, Math.min(1800, Math.round(nextSubMid)));
    const mh = Math.max(sm + 120, Math.min(12000, Math.round(nextMidHigh)));
    const hl = Math.max(mh + 400, Math.min(20000, Math.round(nextHighLpf)));
    onUpdateDriveRack((prev) => ({
      sub: { ...prev.sub, hpfHz: sh, lpfHz: sm, shortRange: `${sh}-${formatHzCompact(sm)}` },
      mid: linkXover
        ? { ...prev.mid, hpfHz: sm, lpfHz: mh, shortRange: `${formatHzCompact(sm)}-${formatHzCompact(mh)}` }
        : { ...prev.mid, lpfHz: mh, shortRange: `${formatHzCompact(prev.mid.hpfHz ?? sm)}-${formatHzCompact(mh)}` },
      high: linkXover
        ? { ...prev.high, hpfHz: mh, lpfHz: hl, shortRange: `${formatHzCompact(mh)}-${formatHzCompact(hl)}` }
        : { ...prev.high, lpfHz: hl, shortRange: `${formatHzCompact(prev.high.hpfHz ?? mh)}-${formatHzCompact(hl)}` },
    }));
  };

  const resetDefaults = () => {
    onUpdateDriveRack((prev) => ({
      sub: {
        ...prev.sub,
        hpfHz: 35,
        lpfHz: 237,
        slope: 24,
        delayMs: 0,
        polarity: false,
        faderPct: dbToFaderPct(2),
        mute: false,
        shortRange: '35-237',
      },
      mid: {
        ...prev.mid,
        hpfHz: 237,
        lpfHz: 1120,
        slope: 24,
        delayMs: 0.4,
        polarity: false,
        faderPct: dbToFaderPct(0),
        mute: false,
        shortRange: '237-1.1k',
      },
      high: {
        ...prev.high,
        hpfHz: 1120,
        lpfHz: 18000,
        slope: 24,
        delayMs: 0.9,
        polarity: false,
        faderPct: dbToFaderPct(-1),
        mute: false,
        shortRange: '1.1k-18k',
      },
    }));
    setActiveHint('ĐÃ ĐẶT LẠI MẶC ĐỊNH 3-WAY (24 dB/oct)');
    window.setTimeout(() => setActiveHint(null), 1600);
  };

  // Live animated 3-way Crossover Canvas + live green RTA + 12-segment LED meter sampling
  useEffect(() => {
    let rafId = 0;
    let lastMeterMs = 0;

    const draw = (now: number) => {
      const { driveRack: dr, selectedWay: sel, hoverTarget: hot, signalRta: showRta } = stateRef.current;
      const spec = audioEngine.readMasterSpectrum(fftBufRef.current);

      // Update vertical card 12-segment LED meters (~15 Hz to stay light)
      if (now - lastMeterMs > 65) {
        lastMeterMs = now;
        if (spec.ok) {
          const bins = fftBufRef.current;
          const nyq = spec.sampleRate / 2;
          const avgBand = (fLo: number, fHi: number) => {
            const b0 = Math.max(0, Math.floor((fLo / nyq) * (bins.length - 1)));
            const b1 = Math.min(bins.length - 1, Math.ceil((fHi / nyq) * (bins.length - 1)));
            let sum = 0;
            let cnt = 0;
            for (let i = b0; i <= b1; i++) {
              sum += bins[i];
              cnt++;
            }
            return cnt > 0 ? sum / (cnt * 255) : 0;
          };
          setWayLevels({
            sub: dr.sub.mute ? 0 : Math.min(1, avgBand(dr.sub.hpfHz ?? 35, dr.sub.lpfHz ?? 237) * 1.45),
            mid: dr.mid.mute ? 0 : Math.min(1, avgBand(dr.mid.hpfHz ?? 237, dr.mid.lpfHz ?? 1120) * 1.55),
            high: dr.high.mute ? 0 : Math.min(1, avgBand(dr.high.hpfHz ?? 1120, dr.high.lpfHz ?? 18000) * 1.75),
          });
        } else {
          setWayLevels({ sub: 0, mid: 0, high: 0 });
        }
      }

      const cvs = canvasRef.current;
      if (viewMode === 'crossover' && cvs) {
        const rect = cvs.getBoundingClientRect();
        if (rect.width >= 40 && rect.height >= 40) {
          const dpr = Math.min(2, window.devicePixelRatio || 1);
          const cw = rect.width;
          const ch = rect.height;
          const w = Math.floor(cw * dpr);
          const h = Math.floor(ch * dpr);
          if (cvs.width !== w || cvs.height !== h) {
            cvs.width = w;
            cvs.height = h;
          }
          const ctx = cvs.getContext('2d');
          if (ctx) {
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const padL = 36;
            const padR = 16;
            const padT = 24;
            const padB = 24;
            const pw = Math.max(10, cw - padL - padR);
            const ph = Math.max(10, ch - padT - padB);
            const minLog = Math.log10(20);
            const maxLog = Math.log10(20000);
            const fToX = (f: number) =>
              padL + ((Math.log10(Math.max(20, Math.min(20000, f))) - minLog) / (maxLog - minLog)) * pw;
            const dbToY = (db: number) =>
              padT + ((12 - Math.max(-42, Math.min(12, db))) / 54) * ph;

            // Deep sapphire backdrop
            const bg = ctx.createLinearGradient(0, 0, 0, ch);
            bg.addColorStop(0, '#071226');
            bg.addColorStop(1, '#040914');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, cw, ch);

            // Grid
            ctx.lineWidth = 1;
            ctx.font = 'bold 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
            [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach((f) => {
              const x = fToX(f);
              ctx.strokeStyle = 'rgba(41,182,255,0.11)';
              ctx.beginPath();
              ctx.moveTo(x, padT);
              ctx.lineTo(x, padT + ph);
              ctx.stroke();
              ctx.fillStyle = 'rgba(143,166,201,0.72)';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'top';
              ctx.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x, padT + ph + 6);
            });

            [12, 6, 0, -6, -12, -24, -36].forEach((db) => {
              const y = dbToY(db);
              ctx.strokeStyle = db === 0 ? 'rgba(232,240,255,0.34)' : 'rgba(41,182,255,0.09)';
              ctx.beginPath();
              ctx.moveTo(padL, y);
              ctx.lineTo(padL + pw, y);
              ctx.stroke();
              ctx.fillStyle = db === 0 ? 'rgba(232,240,255,0.92)' : 'rgba(143,166,201,0.68)';
              ctx.textAlign = 'right';
              ctx.textBaseline = 'middle';
              ctx.fillText(db > 0 ? `+${db}` : String(db), padL - 6, y);
            });

            // Live green RTA spectrum overlay
            if (showRta && spec.ok) {
              const bins = fftBufRef.current;
              const nyquist = spec.sampleRate / 2;
              const rtaGrad = ctx.createLinearGradient(0, padT, 0, padT + ph);
              rtaGrad.addColorStop(0, 'rgba(47,224,122,0.52)');
              rtaGrad.addColorStop(0.65, 'rgba(16,185,129,0.22)');
              rtaGrad.addColorStop(1, 'rgba(6,78,59,0.04)');
              ctx.beginPath();
              ctx.moveTo(padL, padT + ph);
              const samples = 110;
              for (let i = 0; i <= samples; i++) {
                const f = Math.pow(10, minLog + (i / samples) * (maxLog - minLog));
                const idx = Math.min(bins.length - 1, Math.max(0, Math.round((f / nyquist) * (bins.length - 1))));
                const v = bins[idx] / 255;
                ctx.lineTo(fToX(f), padT + ph - v * ph * 0.92);
              }
              ctx.lineTo(padL + pw, padT + ph);
              ctx.closePath();
              ctx.fillStyle = rtaGrad;
              ctx.fill();
            }

            const bandDb = (
              f: number,
              hpf: number,
              lpf: number,
              slope: number,
              gainDb: number,
              muted: boolean,
            ): number => {
              if (muted) return -42;
              const order = Math.max(1, Math.round(slope / 6));
              const hpMag = 1 / Math.sqrt(1 + Math.pow(hpf / Math.max(1, f), order * 2));
              const lpMag = 1 / Math.sqrt(1 + Math.pow(f / Math.max(1, lpf), order * 2));
              return Math.max(-42, Math.min(12, gainDb + 20 * Math.log10(Math.max(1e-4, hpMag * lpMag))));
            };

            const sHpf = dr.sub.hpfHz ?? 35;
            const sMid = dr.sub.lpfHz ?? 237;
            const mHpf = dr.mid.hpfHz ?? sMid;
            const mHigh = dr.mid.lpfHz ?? 1120;
            const hHpf = dr.high.hpfHz ?? mHigh;
            const hLpf = dr.high.lpfHz ?? 18000;

            const ways: {
              id: DriveWayId;
              hpf: number;
              lpf: number;
              slope: number;
              gain: number;
              title: string;
              range: string;
            }[] = [
              {
                id: 'sub',
                hpf: sHpf,
                lpf: sMid,
                slope: dr.sub.slope ?? 24,
                gain: faderPctToDb(dr.sub.faderPct),
                title: 'DRV1 SUB',
                range: `${Math.round(sHpf)}–${formatHzCompact(sMid)}`,
              },
              {
                id: 'mid',
                hpf: mHpf,
                lpf: mHigh,
                slope: dr.mid.slope ?? 24,
                gain: faderPctToDb(dr.mid.faderPct),
                title: 'DRV2 MID',
                range: `${formatHzCompact(mHpf)}–${formatHzCompact(mHigh)}`,
              },
              {
                id: 'high',
                hpf: hHpf,
                lpf: hLpf,
                slope: dr.high.slope ?? 24,
                gain: faderPctToDb(dr.high.faderPct),
                title: 'DRV3 HIGH',
                range: `${formatHzCompact(hHpf)}–${formatHzCompact(hLpf)}`,
              },
            ];

            ways.forEach((way) => {
              const col = WAY_COLORS[way.id];
              const muted = dr[way.id].mute;
              const isSel = sel === way.id;
              const isPol = Boolean(dr[way.id].polarity);

              ctx.save();
              ctx.beginPath();
              ctx.moveTo(padL, padT + ph);
              for (let i = 0; i <= 150; i++) {
                const f = Math.pow(10, minLog + (i / 150) * (maxLog - minLog));
                ctx.lineTo(fToX(f), dbToY(bandDb(f, way.hpf, way.lpf, way.slope, way.gain, muted)));
              }
              ctx.lineTo(padL + pw, padT + ph);
              ctx.closePath();
              ctx.fillStyle = isSel ? col.fill.replace('0.20', '0.32').replace('0.22', '0.34') : col.fill;
              ctx.fill();

              ctx.beginPath();
              for (let i = 0; i <= 150; i++) {
                const f = Math.pow(10, minLog + (i / 150) * (maxLog - minLog));
                const px = fToX(f);
                const py = dbToY(bandDb(f, way.hpf, way.lpf, way.slope, way.gain, muted));
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.strokeStyle = col.stroke;
              ctx.lineWidth = isSel ? 3 : 2;
              if (isSel) {
                ctx.shadowColor = col.stroke;
                ctx.shadowBlur = 8;
              }
              ctx.stroke();
              ctx.shadowBlur = 0;

              // Gain node handle + label badge
              const centerF = Math.sqrt(Math.max(20, way.hpf) * Math.max(40, way.lpf));
              const cx = fToX(centerF);
              const cy = muted ? dbToY(-36) : dbToY(Math.max(-18, Math.min(8, way.gain)));
              const badgeW = 96;
              const badgeH = 31;
              const bx = Math.max(padL + 4, Math.min(padL + pw - badgeW - 4, cx - badgeW / 2));
              const by = Math.max(padT + 4, Math.min(padT + ph - badgeH - 4, cy - badgeH - 12));

              ctx.strokeStyle = col.stroke;
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.moveTo(cx, cy);
              ctx.lineTo(bx + badgeW / 2, by + badgeH);
              ctx.stroke();

              ctx.fillStyle = isSel ? col.stroke : '#071226';
              ctx.strokeStyle = isSel ? '#f8fafc' : col.stroke;
              ctx.lineWidth = 2.2;
              ctx.beginPath();
              ctx.arc(cx, cy, isSel ? 7 : 5.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();

              ctx.fillStyle = isSel ? 'rgba(11,23,48,0.94)' : 'rgba(6,13,29,0.84)';
              ctx.strokeStyle = isSel ? col.stroke : 'rgba(148,163,184,0.32)';
              ctx.lineWidth = isSel ? 1.5 : 1;
              ctx.beginPath();
              if (typeof ctx.roundRect === 'function') ctx.roundRect(bx, by, badgeW, badgeH, 6);
              else ctx.rect(bx, by, badgeW, badgeH);
              ctx.fill();
              ctx.stroke();

              ctx.font = '800 9.5px "Segoe UI", system-ui, sans-serif';
              ctx.fillStyle = col.stroke;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'top';
              ctx.fillText(`${way.title}${muted ? ' [OFF]' : isPol ? ' Ø' : ''}`, bx + badgeW / 2, by + 3.5);

              ctx.font = '700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
              ctx.fillStyle = '#e8f0ff';
              ctx.fillText(
                `${way.range} · ${muted ? 'MUTE' : `${way.gain >= 0 ? '+' : ''}${way.gain.toFixed(1)}dB`}`,
                bx + badgeW / 2,
                by + 16.5,
              );
              ctx.restore();
            });

            // Diamond ◆ draggable crossover handles
            const drawDiamond = (f: number, color: string, label: string, isHot: boolean) => {
              const x = fToX(f);
              const y = dbToY(0);
              const r = isHot ? 11 : 9;
              ctx.save();
              ctx.setLineDash([4, 4]);
              ctx.strokeStyle = color;
              ctx.lineWidth = isHot ? 2.6 : 1.7;
              ctx.beginPath();
              ctx.moveTo(x, padT);
              ctx.lineTo(x, padT + ph);
              ctx.stroke();
              ctx.setLineDash([]);

              const tagW = 50;
              const tx = Math.max(padL, Math.min(padL + pw - tagW, x - tagW / 2));
              ctx.fillStyle = color;
              ctx.beginPath();
              if (typeof ctx.roundRect === 'function') ctx.roundRect(tx, 3, tagW, 15, 4);
              else ctx.rect(tx, 3, tagW, 15);
              ctx.fill();
              ctx.font = '800 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
              ctx.fillStyle = '#040914';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(label, tx + tagW / 2, 10.5);

              // Diamond shape ◆
              ctx.beginPath();
              ctx.moveTo(x, y - r);
              ctx.lineTo(x + r, y);
              ctx.lineTo(x, y + r);
              ctx.lineTo(x - r, y);
              ctx.closePath();
              ctx.fillStyle = isHot ? color : '#060d1d';
              ctx.strokeStyle = isHot ? '#ffffff' : color;
              ctx.lineWidth = 2.6;
              if (isHot) {
                ctx.shadowColor = color;
                ctx.shadowBlur = 12;
              }
              ctx.fill();
              ctx.stroke();
              ctx.restore();
            };

            drawDiamond(sHpf, '#ff3b4e', fmtHzPill(sHpf), hot === 'subHpf');
            drawDiamond(sMid, '#ff8a1e', fmtHzPill(sMid), hot === 'subMid');
            drawDiamond(mHigh, '#29b6ff', fmtHzPill(mHigh), hot === 'midHigh');
            drawDiamond(hLpf, '#2fe07a', fmtHzPill(hLpf), hot === 'highLpf');
          }
        }
      }
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [viewMode]);

  const getPointerCoords = (e: React.PointerEvent<HTMLCanvasElement> | React.WheelEvent<HTMLCanvasElement>) => {
    const cvs = canvasRef.current;
    if (!cvs) return null;
    const rect = cvs.getBoundingClientRect();
    const padL = 36;
    const padR = 16;
    const padT = 24;
    const padB = 24;
    const pw = Math.max(10, rect.width - padL - padR);
    const ph = Math.max(10, rect.height - padT - padB);
    const rx = Math.max(0, Math.min(1, (e.clientX - rect.left - padL) / pw));
    const ry = Math.max(0, Math.min(1, (e.clientY - rect.top - padT) / ph));
    const hz = Math.pow(10, Math.log10(20) + rx * (Math.log10(20000) - Math.log10(20)));
    const db = 12 - ry * 54;
    return { hz, db };
  };

  const detectWayAtHz = (hz: number): DriveWayId => {
    if (hz < xSubMid) return 'sub';
    if (hz < xMidHigh) return 'mid';
    return 'high';
  };

  const detectFreqMarker = (hz: number): 'subHpf' | 'subMid' | 'midHigh' | 'highLpf' | null => {
    const candidates: { id: 'subHpf' | 'subMid' | 'midHigh' | 'highLpf'; dist: number }[] = [
      { id: 'subHpf', dist: Math.abs(Math.log10(hz / subHpf)) },
      { id: 'subMid', dist: Math.abs(Math.log10(hz / xSubMid)) },
      { id: 'midHigh', dist: Math.abs(Math.log10(hz / xMidHigh)) },
      { id: 'highLpf', dist: Math.abs(Math.log10(hz / highLpf)) },
    ];
    candidates.sort((a, b) => a.dist - b.dist);
    return candidates[0].dist < 0.085 ? candidates[0].id : null;
  };

  const handleCanvasPointer = (e: React.PointerEvent<HTMLCanvasElement>, phase: 'down' | 'move' | 'up') => {
    if (phase === 'up') {
      dragRef.current = null;
      setActiveHint(null);
      return;
    }
    const coords = getPointerCoords(e);
    if (!coords) return;

    if (phase === 'down') {
      const marker = detectFreqMarker(coords.hz);
      if (marker) {
        dragRef.current = { kind: 'freq', target: marker };
        setHoverTarget(marker);
        if (marker === 'subHpf' || marker === 'subMid') setSelectedWay('sub');
        else if (marker === 'midHigh') setSelectedWay('mid');
        else setSelectedWay('high');
      } else {
        const way = detectWayAtHz(coords.hz);
        setSelectedWay(way);
        dragRef.current = { kind: 'gain', way };
        const clampedDb = Math.max(-18, Math.min(6, Math.round(coords.db * 2) / 2));
        onUpdateDriveRack((prev) => ({
          ...prev,
          [way]: { ...prev[way], faderPct: dbToFaderPct(clampedDb), mute: false },
        }));
        setActiveHint(`${WAY_COLORS[way].title} GAIN ${clampedDb >= 0 ? '+' : ''}${clampedDb.toFixed(1)} dB`);
      }
      (e.target as HTMLCanvasElement).setPointerCapture?.(e.pointerId);
      return;
    }

    if (!dragRef.current) {
      setHoverTarget(detectFreqMarker(coords.hz));
      return;
    }

    if (dragRef.current.kind === 'freq') {
      const t = dragRef.current.target;
      if (t === 'subHpf') {
        syncCrossover(coords.hz, xSubMid, xMidHigh, highLpf);
        setActiveHint(`HPF SUB: ${fmtHzPill(coords.hz)}`);
      } else if (t === 'subMid') {
        syncCrossover(subHpf, coords.hz, xMidHigh, highLpf);
        setActiveHint(`SUB / MID: ${fmtHzPill(coords.hz)}`);
      } else if (t === 'midHigh') {
        syncCrossover(subHpf, xSubMid, coords.hz, highLpf);
        setActiveHint(`MID / HIGH: ${fmtHzPill(coords.hz)}`);
      } else {
        syncCrossover(subHpf, xSubMid, xMidHigh, coords.hz);
        setActiveHint(`LPF HIGH: ${fmtHzPill(coords.hz)}`);
      }
    } else {
      const way = dragRef.current.way;
      const clampedDb = Math.max(-18, Math.min(6, Math.round(coords.db * 2) / 2));
      onUpdateDriveRack((prev) => ({
        ...prev,
        [way]: { ...prev[way], faderPct: dbToFaderPct(clampedDb), mute: false },
      }));
      setActiveHint(`${WAY_COLORS[way].title} GAIN ${clampedDb >= 0 ? '+' : ''}${clampedDb.toFixed(1)} dB`);
    }
  };

  const handleCanvasWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const coords = getPointerCoords(e);
    if (!coords) return;
    const way = detectWayAtHz(coords.hz);
    setSelectedWay(way);
    const dir = e.deltaY < 0 ? 1 : -1;
    if (e.shiftKey) {
      onUpdateDriveRack((prev) => {
        const nextDly = Math.max(0, Math.min(20, Number(((prev[way].delayMs ?? 0) + dir * 0.1).toFixed(1))));
        setActiveHint(`${WAY_COLORS[way].title} DELAY ${nextDly.toFixed(1)} ms`);
        return { ...prev, [way]: { ...prev[way], delayMs: nextDly } };
      });
    } else {
      onUpdateDriveRack((prev) => {
        const nextDb = Math.max(-18, Math.min(6, Number((faderPctToDb(prev[way].faderPct) + dir * 0.5).toFixed(1))));
        setActiveHint(`${WAY_COLORS[way].title} GAIN ${nextDb >= 0 ? '+' : ''}${nextDb.toFixed(1)} dB`);
        return { ...prev, [way]: { ...prev[way], faderPct: dbToFaderPct(nextDb), mute: false } };
      });
    }
  };

  const activeWay = driveRack[selectedWay];
  const activeCol = WAY_COLORS[selectedWay];
  const activeIdx = selectedWay === 'sub' ? 1 : selectedWay === 'mid' ? 2 : 3;
  const routingStatus = audioEngine.getDriveRoutingStatus(driveRack);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 backdrop-blur-sm p-1.5 sm:p-3"
      onClick={onClose}
    >
      <div
        className="app-popup-surface w-full max-w-[1160px] max-h-[94vh] rounded-2xl border border-sky-500/45 bg-gradient-to-b from-[#0b1730] via-[#071124] to-[#050a16] shadow-[0_0_50px_rgba(31,123,255,0.18),0_28px_80px_rgba(0,0,0,0.92)] overflow-y-auto flex flex-col text-[#e8f0ff]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="flex flex-col gap-1.5 px-3 py-2 border-b border-[#1d335c] bg-[#09142b]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-black tracking-[0.2em] text-[#8fa6c9]">HTNproX</span>
            <h2 className="text-xs sm:text-sm font-extrabold text-white">
              Crossover 3-Way + Dynamic EQ 6-Band
            </h2>
            <span
              className={`px-2 py-0.5 rounded border text-[9px] font-mono-tech font-bold ${
                routingStatus.mode === 'discrete'
                  ? 'border-emerald-500/70 bg-emerald-950/50 text-emerald-200'
                  : 'border-[#1d335c] bg-[#060d1d] text-[#8fa6c9]'
              }`}
            >
              {phaseReadout.hasSignal
                ? `PHA ${phaseReadout.correlation >= 0 ? '+' : ''}${phaseReadout.correlation.toFixed(2)} · Δ${phaseReadout.delayMs.toFixed(1)}ms`
                : routingStatus.mode === 'discrete'
                  ? `TÁCH ${routingStatus.activeOutChannels}/${routingStatus.maxOutChannels}CH LIVE`
                  : `${routingStatus.maxOutChannels}CH OUT · ${outMode}`}
            </span>

            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const mSub = audioEngine.measureDrivePhaseAndDelay('mid', 'sub');
                  const mHigh = audioEngine.measureDrivePhaseAndDelay('mid', 'high');
                  setPhaseReadout(mSub);
                  if (mSub.hasSignal) {
                    onUpdateDriveRack((prev) => ({
                      sub: {
                        ...prev.sub,
                        delayMs: Number(Math.min(20, mSub.delayMs).toFixed(1)),
                        polarity: mSub.invertSuggested,
                      },
                      mid: { ...prev.mid, delayMs: 0, polarity: false },
                      high: {
                        ...prev.high,
                        delayMs: Number(Math.min(20, mHigh.hasSignal ? mHigh.delayMs : 0).toFixed(1)),
                        polarity: mHigh.hasSignal ? mHigh.invertSuggested : false,
                      },
                    }));
                    setActiveHint(
                      `CÂN PHA: SUB ${mSub.delayMs.toFixed(1)}ms ${mSub.invertSuggested ? 'Ø180°' : 'Ø0°'}`,
                    );
                  } else {
                    onUpdateDriveRack((prev) => ({
                      sub: { ...prev.sub, delayMs: 0, polarity: false },
                      mid: { ...prev.mid, delayMs: 0.4, polarity: false },
                      high: { ...prev.high, delayMs: 0.9, polarity: false },
                    }));
                    setActiveHint('CÂN PHA CHUẨN: 0.0 / 0.4 / 0.9 ms');
                  }
                }}
                className="px-2.5 py-1 rounded-md bg-[#1f7bff] hover:brightness-115 text-[10px] font-extrabold text-white cursor-pointer shadow-[0_0_12px_rgba(31,123,255,0.45)]"
              >
                AUTO CÂN PHA
              </button>
              <button
                type="button"
                onClick={cycleOutMode}
                className="px-2 py-1 rounded-md border border-[#1d335c] bg-[#0c1a38] hover:border-sky-400 text-[9.5px] font-extrabold text-sky-200 cursor-pointer"
              >
                {outMode}
              </button>
              <button
                type="button"
                onClick={resetDefaults}
                className="px-2 py-1 rounded-md border border-[#1d335c] bg-[#0c1a38] hover:border-amber-400 text-[9.5px] font-extrabold text-slate-200 cursor-pointer"
              >
                MẶC ĐỊNH
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Đóng crossover"
                className="w-7 h-7 rounded-full bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { label: `HPF ${fmtHzPill(subHpf)}`, color: '#ff3b4e', way: 'sub' as DriveWayId },
              { label: fmtHzPill(xSubMid), color: '#ff8a1e', way: 'sub' as DriveWayId },
              { label: fmtHzPill(xMidHigh), color: '#29b6ff', way: 'mid' as DriveWayId },
              { label: `LPF ${fmtHzPill(highLpf)}`, color: '#2fe07a', way: 'high' as DriveWayId },
            ]).map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => setSelectedWay(chip.way)}
                className="px-2 py-0.5 rounded-full border text-[9.5px] font-mono-tech font-extrabold cursor-pointer transition"
                style={{
                  borderColor: chip.color,
                  color: chip.color,
                  backgroundColor: selectedWay === chip.way ? `${chip.color}26` : 'transparent',
                }}
              >
                {chip.label}
              </button>
            ))}

            <button
              type="button"
              aria-pressed={linkXover}
              onClick={() => setLinkXover((v) => !v)}
              className="px-2 py-0.5 rounded-full border text-[9.5px] font-extrabold cursor-pointer transition"
              style={{
                borderColor: linkXover ? '#2fe07a' : '#1d335c',
                color: linkXover ? '#2fe07a' : '#8fa6c9',
                backgroundColor: linkXover ? 'rgba(47,224,122,0.14)' : 'transparent',
              }}
            >
              LINK {linkXover ? 'BẬT' : 'TẮT'}
            </button>

            <button
              type="button"
              aria-pressed={signalRta}
              onClick={() => setSignalRta((v) => !v)}
              className="px-2 py-0.5 rounded-full border text-[9.5px] font-extrabold cursor-pointer transition"
              style={{
                borderColor: signalRta ? '#29b6ff' : '#1d335c',
                color: signalRta ? '#29b6ff' : '#8fa6c9',
                backgroundColor: signalRta ? 'rgba(41,182,255,0.14)' : 'transparent',
              }}
            >
              TÍN HIỆU / RTA {signalRta ? 'BẬT' : 'TẮT'}
            </button>

            <div className="ml-auto flex items-center bg-[#050b16] border border-[#1d335c] rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('crossover')}
                className={`px-2 py-0.5 rounded text-[9px] font-extrabold cursor-pointer ${
                  viewMode === 'crossover'
                    ? 'bg-sky-500/25 border border-sky-400/80 text-sky-100'
                    : 'text-[#8fa6c9] hover:text-white border border-transparent'
                }`}
              >
                CROSSOVER 3-WAY
              </button>
              <button
                type="button"
                onClick={() => setViewMode('dyneq6')}
                className={`px-2 py-0.5 rounded text-[9px] font-extrabold cursor-pointer ${
                  viewMode === 'dyneq6'
                    ? 'bg-emerald-500/25 border border-emerald-400/80 text-emerald-100'
                    : 'text-[#8fa6c9] hover:text-white border border-transparent'
                }`}
              >
                6-BAND DYN EQ
              </button>
            </div>
          </div>
        </div>

        {/* Main Interactive Graph */}
        {viewMode === 'crossover' ? (
          <div className="relative h-[265px] sm:h-[300px] w-full bg-[#040914]">
            <canvas
              ref={canvasRef}
              onPointerDown={(e) => handleCanvasPointer(e, 'down')}
              onPointerMove={(e) => handleCanvasPointer(e, 'move')}
              onPointerUp={(e) => handleCanvasPointer(e, 'up')}
              onPointerCancel={(e) => handleCanvasPointer(e, 'up')}
              onPointerLeave={() => {
                if (!dragRef.current) setHoverTarget(null);
              }}
              onWheel={handleCanvasWheel}
              className={`w-full h-full block touch-none ${
                hoverTarget ? 'cursor-ew-resize' : 'cursor-crosshair'
              }`}
            />
            {activeHint && (
              <div className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-[#0b1730]/95 border border-sky-400/70 text-[10px] font-mono-tech font-extrabold text-sky-200 shadow-lg">
                {activeHint}
              </div>
            )}
            <div className="pointer-events-none absolute right-3 bottom-7 text-[8px] font-mono-tech text-slate-400/80 bg-[#050a16]/75 px-1.5 py-0.5 rounded">
              Kéo ◆ đổi tần số cắt · Kéo đường cong chỉnh Gain · Cuộn Shift đổi Delay
            </div>
          </div>
        ) : (
          <div className="p-2.5 bg-[#050b16]">
            <DynamicEq6BandRack
              storageKey={`htnprox_drive_dyneq6_${selectedWay}_v1`}
              bypassed={driveRack[selectedWay].mute}
              rtaTint="green"
              initialBandIdx={activeEqBandIdx}
              onSelectBandChange={setActiveEqBandIdx}
              titleLabel={`DRV${activeIdx} ${activeCol.title} — 6-Band Dynamic EQ`}
            />
          </div>
        )}

        {/* Bottom Workspace: 3 Drive Way Vertical Fader Cards + XỬ LÝ RIÊNG DRVn */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.15fr] gap-2.5 p-2.5 border-t border-[#1d335c] bg-[#060d1d]">
          {/* 3 Vertical Drive Rack Way Cards with 12-Segment LED Meters */}
          <div className="grid grid-cols-3 gap-2">
            {(['sub', 'mid', 'high'] as DriveWayId[]).map((wayId, idx) => {
              const w = driveRack[wayId];
              const col = WAY_COLORS[wayId];
              const isSel = selectedWay === wayId;
              const lvl = wayLevels[wayId];
              const litSegs = Math.round(lvl * 12);
              const gainDb = faderPctToDb(w.faderPct);
              const st = routingStatus.ways[wayId];

              return (
                <div
                  key={wayId}
                  onClick={() => setSelectedWay(wayId)}
                  className="rounded-xl border p-2 flex flex-col gap-1.5 cursor-pointer transition-all"
                  style={{
                    borderColor: isSel ? col.stroke : '#1d335c',
                    background: isSel
                      ? 'linear-gradient(180deg, #102145 0%, #091329 100%)'
                      : 'linear-gradient(180deg, #0b1730 0%, #070f20 100%)',
                    boxShadow: isSel ? `0 0 16px ${col.stroke}44` : undefined,
                    opacity: w.mute ? 0.62 : 1,
                  }}
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="min-w-0 leading-tight">
                      <div className="text-[8.5px] font-mono-tech font-extrabold text-[#8fa6c9]">
                        DRV{idx + 1}
                      </div>
                      <div className={`text-[10px] font-extrabold truncate ${col.text}`}>
                        {col.title}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateDriveRack((prev) => ({
                          ...prev,
                          [wayId]: { ...prev[wayId], mute: !prev[wayId].mute },
                        }));
                      }}
                      className={`px-1.5 py-0.5 rounded border text-[8px] font-extrabold cursor-pointer ${
                        w.mute
                          ? 'bg-rose-600/80 border-rose-400 text-white'
                          : 'bg-emerald-500/20 border-emerald-400/70 text-emerald-200'
                      }`}
                    >
                      {w.mute ? 'OFF' : 'ON'}
                    </button>
                  </div>

                  <div className="text-[8px] font-mono-tech text-slate-300 text-center bg-[#050b16] border border-[#1d335c] rounded py-0.5">
                    {fmtHzPill(w.hpfHz ?? 35)} – {fmtHzPill(w.lpfHz ?? 18000)}
                  </div>

                  {/* Vertical Fader + 12-Segment LED Meter */}
                  <div
                    className="flex items-center justify-center gap-2 py-1 h-[112px]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {/* Vertical Slider */}
                    <div className="relative h-full w-7 flex items-center justify-center">
                      <div className="w-1.5 h-full rounded-full bg-[#040812] border border-[#1d335c]" />
                      <div
                        className="absolute bottom-0 w-1.5 rounded-full pointer-events-none"
                        style={{ height: `${w.faderPct}%`, backgroundColor: col.stroke }}
                      />
                      <input
                        type="range"
                        aria-label={`Fader ${col.title}`}
                        min={0}
                        max={100}
                        step={0.5}
                        value={w.faderPct}
                        onChange={(e) =>
                          onUpdateDriveRack((prev) => ({
                            ...prev,
                            [wayId]: { ...prev[wayId], faderPct: Number(e.target.value) },
                          }))
                        }
                        className="absolute w-[104px] h-7 -rotate-90 opacity-0 cursor-pointer"
                      />
                      <div
                        className="pointer-events-none absolute w-5 h-3 rounded bg-gradient-to-b from-slate-200 to-slate-500 border border-slate-900 shadow-md -translate-y-1/2"
                        style={{ top: `${Math.max(6, Math.min(94, 100 - w.faderPct))}%` }}
                      />
                    </div>

                    {/* 12-Segment LED Meter */}
                    <div className="h-full w-3 flex flex-col-reverse gap-[2px] py-0.5">
                      {Array.from({ length: 12 }).map((_, sIdx) => {
                        const isOn = sIdx < litSegs;
                        const segColor =
                          sIdx >= 10 ? '#ff3b4e' : sIdx >= 7 ? '#ff8a1e' : '#2fe07a';
                        return (
                          <div
                            key={sIdx}
                            className="flex-1 rounded-[1px]"
                            style={{
                              backgroundColor: isOn ? segColor : '#112244',
                              boxShadow: isOn ? `0 0 5px ${segColor}` : undefined,
                            }}
                          />
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[9px] font-mono-tech font-extrabold">
                    <span style={{ color: col.stroke }}>
                      {gainDb >= 0 ? `+${gainDb.toFixed(1)}` : gainDb.toFixed(1)} dB
                    </span>
                    <span className="text-[#8fa6c9]">{w.slope ?? 24}dB</span>
                  </div>
                  <div className="text-[7.5px] font-mono-tech text-slate-400 truncate">
                    {st.isDiscrete ? `● ${st.activePairLabel}` : `${w.routeTarget ?? 'MAIN'} · ${st.activePairLabel}`}
                  </div>
                  <div className="text-[7px] font-mono-tech text-slate-500">
                    Fader: {faderToDbLabel(w.faderPct)} dB · {w.polarity ? 'Ø180°' : 'Ø0°'}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Dedicated Per-Way Processor Panel: XỬ LÝ RIÊNG DRVn */}
          <div className="rounded-xl border border-[#1d335c] bg-[#0b1730] p-2.5 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#1d335c]">
              <div className="flex items-center gap-2">
                <span
                  className="px-2 py-0.5 rounded text-[9.5px] font-extrabold text-black"
                  style={{ backgroundColor: activeCol.stroke }}
                >
                  DRV{activeIdx}
                </span>
                <span className="text-xs font-extrabold text-white">
                  XỬ LÝ RIÊNG {activeCol.title}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateDriveRack((prev) => ({
                      ...prev,
                      [selectedWay]: { ...prev[selectedWay], polarity: !prev[selectedWay].polarity },
                    }))
                  }
                  className={`px-2 py-0.5 rounded border text-[9px] font-mono-tech font-extrabold cursor-pointer ${
                    activeWay.polarity
                      ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                      : 'bg-[#071022] border-[#1d335c] text-slate-300'
                  }`}
                >
                  PHA {activeWay.polarity ? '180°' : '0°'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateDriveRack((prev) => ({
                      ...prev,
                      [selectedWay]: { ...prev[selectedWay], mute: !prev[selectedWay].mute },
                    }))
                  }
                  className={`px-2 py-0.5 rounded border text-[9px] font-extrabold cursor-pointer ${
                    activeWay.mute
                      ? 'bg-rose-600 border-rose-400 text-white'
                      : 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                  }`}
                >
                  {activeWay.mute ? 'OFF' : 'ON'}
                </button>
              </div>
            </div>

            {/* Routing */}
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-0.5 text-[8px] font-bold text-[#8fa6c9]">
                <span>ĐỊNH TUYẾN BUS</span>
                <select
                  aria-label={`Chọn đầu ra cho ${activeCol.title}`}
                  value={activeWay.routeTarget ?? 'MAIN'}
                  onChange={(e) =>
                    onUpdateDriveRack((prev) => ({
                      ...prev,
                      [selectedWay]: {
                        ...prev[selectedWay],
                        routeTarget: e.target.value as DriveRouteTarget,
                      },
                    }))
                  }
                  className="bg-[#071022] border border-[#1d335c] rounded px-1.5 py-1 text-[9.5px] font-mono-tech font-bold text-emerald-300"
                >
                  {ROUTE_TARGETS.map((rt) => (
                    <option key={rt.id} value={rt.id}>
                      {rt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-0.5 text-[8px] font-bold text-[#8fa6c9]">
                <span>CẶP CỔNG VẬT LÝ</span>
                <select
                  aria-label={`Chọn cặp cổng vật lý cho ${activeCol.title}`}
                  value={activeWay.outputPair ?? 'DEFAULT'}
                  onChange={(e) =>
                    onUpdateDriveRack((prev) => ({
                      ...prev,
                      [selectedWay]: {
                        ...prev[selectedWay],
                        outputPair: e.target.value as DriveHardwareOutPair,
                      },
                    }))
                  }
                  className="bg-[#071022] border border-[#1d335c] rounded px-1.5 py-1 text-[9.5px] font-mono-tech font-bold text-sky-300"
                >
                  {HW_OUT_PAIRS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* HPF / LPF / Gain / Delay Sliders */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1.5">
              <label className="flex flex-col gap-0.5 text-[8.5px] font-mono-tech">
                <div className="flex justify-between">
                  <span className="text-[#8fa6c9]">Cắt thấp HPF</span>
                  <span className="text-white font-bold">{fmtHzPill(activeWay.hpfHz ?? 35)}</span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={8000}
                  step={5}
                  value={activeWay.hpfHz ?? 35}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (selectedWay === 'sub') syncCrossover(val, xSubMid, xMidHigh, highLpf);
                    else if (selectedWay === 'mid') syncCrossover(subHpf, val, xMidHigh, highLpf);
                    else syncCrossover(subHpf, xSubMid, val, highLpf);
                  }}
                  className={`w-full h-1.5 cursor-pointer ${activeCol.accent}`}
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[8.5px] font-mono-tech">
                <div className="flex justify-between">
                  <span className="text-[#8fa6c9]">Cắt cao LPF</span>
                  <span className="text-white font-bold">{fmtHzPill(activeWay.lpfHz ?? 18000)}</span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={20000}
                  step={10}
                  value={activeWay.lpfHz ?? 18000}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (selectedWay === 'sub') syncCrossover(subHpf, val, xMidHigh, highLpf);
                    else if (selectedWay === 'mid') syncCrossover(subHpf, xSubMid, val, highLpf);
                    else syncCrossover(subHpf, xSubMid, xMidHigh, val);
                  }}
                  className={`w-full h-1.5 cursor-pointer ${activeCol.accent}`}
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[8.5px] font-mono-tech">
                <div className="flex justify-between">
                  <span className="text-[#8fa6c9]">Gain</span>
                  <span className="text-white font-bold">
                    {faderPctToDb(activeWay.faderPct) >= 0 ? '+' : ''}
                    {faderPctToDb(activeWay.faderPct).toFixed(1)} dB
                  </span>
                </div>
                <input
                  type="range"
                  min={-18}
                  max={6}
                  step={0.5}
                  value={Math.max(-18, Math.min(6, faderPctToDb(activeWay.faderPct)))}
                  onChange={(e) =>
                    onUpdateDriveRack((prev) => ({
                      ...prev,
                      [selectedWay]: {
                        ...prev[selectedWay],
                        faderPct: dbToFaderPct(Number(e.target.value)),
                      },
                    }))
                  }
                  className={`w-full h-1.5 cursor-pointer ${activeCol.accent}`}
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[8.5px] font-mono-tech">
                <div className="flex justify-between">
                  <span className="text-[#8fa6c9]">Delay</span>
                  <span className="text-white font-bold">{(activeWay.delayMs ?? 0).toFixed(1)} ms</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={20}
                  step={0.1}
                  value={activeWay.delayMs ?? 0}
                  onChange={(e) =>
                    onUpdateDriveRack((prev) => ({
                      ...prev,
                      [selectedWay]: { ...prev[selectedWay], delayMs: Number(e.target.value) },
                    }))
                  }
                  className={`w-full h-1.5 cursor-pointer ${activeCol.accent}`}
                />
              </label>
            </div>

            {/* Slope + Quick DYN EQ 1-6 Band Jump */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#1d335c]">
              <div className="flex items-center gap-1">
                <span className="text-[8px] font-bold text-[#8fa6c9] mr-0.5">Độ dốc:</span>
                {SLOPES.map((sl) => {
                  const active = (activeWay.slope ?? 24) === sl;
                  return (
                    <button
                      key={sl}
                      type="button"
                      onClick={() =>
                        onUpdateDriveRack((prev) => ({
                          ...prev,
                          [selectedWay]: { ...prev[selectedWay], slope: sl },
                        }))
                      }
                      className={`px-1.5 py-0.5 rounded border text-[8.5px] font-mono-tech font-bold cursor-pointer ${
                        active
                          ? 'bg-sky-500/25 border-sky-400 text-sky-100'
                          : 'bg-[#071022] border-[#1d335c] text-slate-400 hover:text-white'
                      }`}
                    >
                      {sl}
                    </button>
                  );
                })}
                <span className="text-[7.5px] text-slate-500 ml-0.5">dB/oct</span>
              </div>

              <div className="flex items-center gap-1">
                <span className="text-[8px] font-bold text-emerald-300 mr-0.5">DYN EQ:</span>
                {[0, 1, 2, 3, 4, 5].map((bIdx) => (
                  <button
                    key={bIdx}
                    type="button"
                    onClick={() => {
                      setActiveEqBandIdx(bIdx);
                      setViewMode('dyneq6');
                    }}
                    className={`w-5 h-5 rounded-full border text-[8.5px] font-extrabold cursor-pointer ${
                      viewMode === 'dyneq6' && activeEqBandIdx === bIdx
                        ? 'bg-emerald-500/30 border-emerald-400 text-white'
                        : 'bg-[#071022] border-[#1d335c] text-slate-300 hover:border-emerald-400'
                    }`}
                  >
                    {bIdx + 1}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Built-in Speaker Test Signal Generator (THỬ LOA) */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-t border-[#1d335c] bg-[#050a16]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[9px] font-extrabold tracking-wider text-[#8fa6c9] mr-1">
              THỬ LOA:
            </span>
            {([
              ['pink', 'PINK NOISE'],
              ['white', 'WHITE'],
              ['sine', 'SINE'],
              ['sweep', 'SWEEP'],
            ] as const).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => toggleTestGen(m)}
                className={`px-2 py-1 rounded border text-[9px] font-extrabold cursor-pointer transition ${
                  genMode === m
                    ? 'bg-amber-500 border-amber-300 text-black shadow-[0_0_12px_rgba(245,158,11,0.45)]'
                    : 'bg-[#0c1a38] border-[#1d335c] text-slate-200 hover:border-sky-400'
                }`}
              >
                {genMode === m ? `● ${label}` : label}
              </button>
            ))}
            {genMode !== 'off' && (
              <button
                type="button"
                onClick={() => {
                  audioEngine.stopTestSignal();
                  setGenMode('off');
                }}
                className="px-2 py-1 rounded border border-rose-400 bg-rose-600 text-white text-[9px] font-extrabold cursor-pointer"
              >
                ■ DỪNG
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              aria-label="Chọn loa phát tín hiệu thử"
              value={genTarget}
              onChange={(e) => {
                const next = e.target.value as 'MAIN' | 'SUB' | 'MID' | 'HIGH';
                setGenTarget(next);
                if (genMode !== 'off') {
                  audioEngine.startTestSignal(genMode, genFreq, genLevelDb, next);
                }
              }}
              className="bg-[#071022] border border-[#1d335c] rounded px-1.5 py-0.5 text-[9px] font-mono-tech font-bold text-emerald-300"
            >
              <option value="MAIN">MAIN ALL</option>
              <option value="SUB">CHỈ SUB</option>
              <option value="MID">CHỈ MID</option>
              <option value="HIGH">CHỈ HIGH</option>
            </select>

            {genMode === 'sine' && (
              <label className="flex items-center gap-1 text-[9px] font-mono-tech text-sky-300">
                <span>{genFreq >= 1000 ? `${(genFreq / 1000).toFixed(1)}kHz` : `${genFreq}Hz`}</span>
                <input
                  type="range"
                  min={40}
                  max={12000}
                  step={10}
                  value={genFreq}
                  onChange={(e) => {
                    const f = Number(e.target.value);
                    setGenFreq(f);
                    audioEngine.updateTestSignalParams(f, genLevelDb);
                  }}
                  className="w-20 h-1.5 accent-sky-400 cursor-pointer"
                />
              </label>
            )}

            <label className="flex items-center gap-1 text-[9px] font-mono-tech text-amber-300">
              <span className="text-[#8fa6c9]">Mức thử</span>
              <input
                type="range"
                min={-42}
                max={-6}
                step={1}
                value={genLevelDb}
                onChange={(e) => {
                  const db = Number(e.target.value);
                  setGenLevelDb(db);
                  audioEngine.updateTestSignalParams(genFreq, db);
                }}
                className="w-20 h-1.5 accent-amber-400 cursor-pointer"
              />
              <span>{genLevelDb}dB</span>
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
