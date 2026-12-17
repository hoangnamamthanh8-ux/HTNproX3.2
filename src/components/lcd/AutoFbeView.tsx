import React, { useEffect, useRef, useState } from 'react';
import { MixerChannel } from '../../types/mixer';
import {
  computeLogRtaSpectrum,
  evalIso226ThresholdDb,
  findLogRtaPeak,
  formatHzCompact,
} from '../../utils/dspMath';
import { audioEngine } from '../../audio/audioEngine';
import { LcdLockedOverlay } from '../LcdLockedOverlay';
import { MeterTickPayload } from './MetersHomeView';

interface AutoFbeViewProps {
  channel: MixerChannel;
  autoFbeActive: boolean;
  vocalActivityDetected: boolean;
  usbActiveLabel?: string;
  licenseActivated: boolean;
  licenseSerial: string;
  onOpenLicenseModal: () => void;
  onToggleAutoFbe: () => void;
  onScanChannel: (chId: number) => void;
  onScanVocalBank: () => void;
  onClearNotches: (chId: number) => void;
  onToggleNotch: (chId: number, idx: number) => void;
  onUpdateChannel?: (chId: number, patch: Partial<MixerChannel>) => void;
  onApplyVocalEqPreset?: (chId: number, preset: 'clean' | 'warm' | 'bright' | 'antimud') => void;
  autoDucking?: boolean;
  duckingActive?: boolean;
  onToggleAutoDucking?: () => void;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

const DB_MARKS = [-20, -40, -60, -80, -100];
const FREQ_TICKS = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export const AutoFbeView: React.FC<AutoFbeViewProps> = ({
  channel: ch,
  autoFbeActive,
  vocalActivityDetected,
  usbActiveLabel,
  licenseActivated,
  licenseSerial,
  onOpenLicenseModal,
  onToggleAutoFbe,
  onScanChannel,
  onScanVocalBank,
  onClearNotches,
  onToggleNotch,
  onUpdateChannel,
  onApplyVocalEqPreset,
  autoDucking,
  duckingActive,
  onToggleAutoDucking,
  registerTick,
}) => {
  const [scanMode, setScanMode] = useState<'auto' | 'manual' | 'live'>('auto');
  const [subTab, setSubTab] = useState<'antifb' | 'vocal'>('antifb');
  const [sensitivity, setSensitivity] = useState<'low' | 'mid' | 'high'>('mid');
  const [showIso226, setShowIso226] = useState<boolean>(false);
  const [feedbackAlert, setFeedbackAlert] = useState<string | null>(null);

  const cvsRef = useRef<HTMLCanvasElement | null>(null);
  const inputMeterRef = useRef<HTMLDivElement | null>(null);
  const chRef = useRef(ch);
  chRef.current = ch;
  const smoothRtaRef = useRef<number[]>(new Array(128).fill(0.08));
  const ghostPeakRef = useRef<number[]>(new Array(128).fill(0.12));
  const spec128BufRef = useRef<number[]>(new Array(128).fill(0));
  const cvsSizeMapRef = useRef<WeakMap<HTMLCanvasElement, { w: number; h: number }>>(new WeakMap());
  const idleSettledRef = useRef(false);
  const stateRef = useRef({ sensitivity, showIso226, subTab, autoFbeActive });
  stateRef.current = { sensitivity, showIso226, subTab, autoFbeActive };

  const sensThresholdDb = sensitivity === 'low' ? -32 : sensitivity === 'high' ? -48 : -40;

  const getCvsDims = (cvs: HTMLCanvasElement) => {
    const cached = cvsSizeMapRef.current.get(cvs);
    if (cached && cached.w >= 10 && cached.h >= 10) return cached;
    const rect = cvs.getBoundingClientRect();
    const dims = { w: rect.width, h: rect.height };
    if (dims.w >= 10 && dims.h >= 10) cvsSizeMapRef.current.set(cvs, dims);
    return dims;
  };

  const drawFbe = () => {
    const cvs = cvsRef.current;
    if (!cvs) return;
    const { w: cw, h: chH } = getCvsDims(cvs);
    if (cw < 10 || chH < 10) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.floor(cw * dpr);
    const h = Math.floor(chH * dpr);
    if (cvs.width !== w || cvs.height !== h) {
      cvs.width = w;
      cvs.height = h;
    }
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#090b0f';
    ctx.fillRect(0, 0, cw, chH);

    const curCh = chRef.current;
    const padL = 24;
    const padR = 8;
    const padT = 8;
    const padB = 14;
    const plotW = cw - padL - padR;
    const plotH = chH - padT - padB;

    const minDb = -108;
    const maxDb = -2;
    const xFromFreq = (f: number) =>
      padL + ((Math.log10(Math.max(20, Math.min(20000, f))) - Math.log10(20)) / 3) * plotW;
    const yFromDb = (db: number) =>
      padT + ((maxDb - Math.max(minDb, Math.min(maxDb, db))) / (maxDb - minDb)) * plotH;

    // Grid lines (dB horizontal & Log Hz vertical)
    ctx.lineWidth = 1;
    DB_MARKS.forEach((db) => {
      const y = yFromDb(db);
      ctx.strokeStyle = 'rgba(148,163,184,0.12)';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(cw - padR, y);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 7.5px monospace';
      ctx.fillText(String(db), 2, y + 2.5);
    });

    FREQ_TICKS.forEach((f) => {
      const x = xFromFreq(f);
      ctx.strokeStyle = 'rgba(148,163,184,0.09)';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, chH - padB);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 7.5px monospace';
      const lbl = f >= 1000 ? `${f / 1000}k` : String(f);
      ctx.fillText(lbl, x - (lbl.length * 2.2), chH - 3);
    });

    // 4 Threshold Dashed Rules matching Reference Image 1
    const rules: { db: number; maxHz?: number; color: string; label: string; alignRight?: boolean }[] = [
      { db: -10, color: '#ef4444', label: '≥ -10 dB ⇒ -12 dB', alignRight: true },
      { db: -20, color: '#f97316', label: '≥ -20 dB ⇒ -8~10 dB', alignRight: true },
      { db: -40, color: '#eab308', label: '≥ -40 dB ⇒ -4~5 dB', alignRight: true },
      { db: -55, maxHz: 800, color: '#a855f7', label: '≤ 800 Hz · ≥ -55 dB ⇒ -3~6 dB', alignRight: false },
    ];

    rules.forEach((r) => {
      const y = yFromDb(r.db);
      const endX = r.maxHz ? xFromFreq(r.maxHz) : cw - padR;
      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = 0.72;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(endX, y);
      ctx.stroke();
      if (r.maxHz) {
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(endX, y - 4);
        ctx.lineTo(endX, y + 4);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = r.color;
      ctx.font = '700 7.5px monospace';
      if (r.alignRight) {
        const tw = ctx.measureText(r.label).width;
        ctx.fillText(r.label, cw - padR - tw - 2, y + 8.5);
      } else {
        const tw = ctx.measureText(r.label).width;
        ctx.fillText(r.label, Math.max(padL + 6, endX - tw - 4), y - 3);
      }
      ctx.restore();
    });

    // Optional ISO 226 Equal-Loudness Contour
    if (stateRef.current.showIso226) {
      ctx.save();
      ctx.beginPath();
      for (let px = 0; px <= plotW; px += 4) {
        const f = 20 * Math.pow(10, (px / plotW) * 3);
        const y = yFromDb(evalIso226ThresholdDb(f, -48));
        if (px === 0) ctx.moveTo(padL + px, y);
        else ctx.lineTo(padL + px, y);
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 3]);
      ctx.stroke();
      ctx.restore();
    }

    // Live 128-Band Log FFT Analysis
    const N = 128;
    const chain = audioEngine.chains.get(curCh.id);
    const isRunning = Boolean(chain && audioEngine.isAudioRunning);
    if (chain && isRunning) {
      chain.preAnalyser.getFloatFrequencyData(chain.preFftData);
      const spec = computeLogRtaSpectrum(
        chain.preFftData,
        audioEngine.sampleRate,
        chain.preAnalyser.fftSize,
        N,
        20,
        20000,
        minDb,
        maxDb,
        spec128BufRef.current,
      );
      for (let i = 0; i < N; i++) {
        const t = spec[i] || 0;
        const p = smoothRtaRef.current[i] || 0;
        const sm = t > p ? p + (t - p) * 0.62 : p * 0.84;
        smoothRtaRef.current[i] = sm;
        ghostPeakRef.current[i] = Math.max(sm, (ghostPeakRef.current[i] || 0) * 0.994);
      }
    } else {
      for (let i = 0; i < N; i++) {
        const idleFloor = 0.08 + 0.16 * Math.exp(-Math.pow((i - 30) / 14, 2));
        smoothRtaRef.current[i] = idleFloor;
        ghostPeakRef.current[i] = Math.max(idleFloor + 0.04, ghostPeakRef.current[i] * 0.99);
      }
    }

    // Faint Peak Ghost Envelope Trace
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const x0 = padL + (i / N) * plotW;
      const x1 = padL + ((i + 1) / N) * plotW;
      const y = padT + (1 - ghostPeakRef.current[i]) * plotH;
      if (i === 0) ctx.moveTo(x0, y);
      else ctx.lineTo(x0, y);
      ctx.lineTo(x1, y);
    }
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Warm Amber Filled Stepped Real-Time Spectrum Trace (Image 1 style)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(padL, chH - padB);
    for (let i = 0; i < N; i++) {
      const x0 = padL + (i / N) * plotW;
      const x1 = padL + ((i + 1) / N) * plotW;
      const y = padT + (1 - smoothRtaRef.current[i]) * plotH;
      ctx.lineTo(x0, y);
      ctx.lineTo(x1, y);
    }
    ctx.lineTo(padL + plotW, chH - padB);
    ctx.closePath();
    const fillGrad = ctx.createLinearGradient(0, padT, 0, chH - padB);
    fillGrad.addColorStop(0, 'rgba(245, 158, 11, 0.42)');
    fillGrad.addColorStop(0.6, 'rgba(217, 119, 6, 0.16)');
    fillGrad.addColorStop(1, 'rgba(18, 14, 10, 0.04)');
    ctx.fillStyle = fillGrad;
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const x0 = padL + (i / N) * plotW;
      const x1 = padL + ((i + 1) / N) * plotW;
      const y = padT + (1 - smoothRtaRef.current[i]) * plotH;
      if (i === 0) ctx.moveTo(x0, y);
      else ctx.lineTo(x0, y);
      ctx.lineTo(x1, y);
    }
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1.45;
    ctx.stroke();
    ctx.restore();

    // Vocal EQ Assistant Target Overlay when on Trợ lý EQ giọng hát tab
    if (stateRef.current.subTab === 'vocal') {
      ctx.save();
      ctx.beginPath();
      for (let px = 0; px <= plotW; px += 4) {
        const f = 20 * Math.pow(10, (px / plotW) * 3);
        const vocalDb = f < 100 ? -70 : f < 400 ? -48 : f < 5000 ? -42 : -46;
        const y = yFromDb(vocalDb);
        if (px === 0) ctx.moveTo(padL + px, y);
        else ctx.lineTo(padL + px, y);
      }
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 2]);
      ctx.stroke();
      ctx.restore();
    }

    // Active FBE Notch Markers
    curCh.fbeNotches.forEach((n, idx) => {
      if (!n.active) return;
      const nx = xFromFreq(n.freq);
      ctx.save();
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.75)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(nx, padT);
      ctx.lineTo(nx, chH - padB);
      ctx.stroke();
      ctx.fillStyle = '#fb7185';
      ctx.font = '800 7px monospace';
      ctx.fillText(`N${idx + 1}`, nx + 2, padT + 9);
      ctx.restore();
    });

    // Live Hovering Peak Frequency Readout Tag (e.g., 100 Hz · -70 dB)
    const pk = findLogRtaPeak(smoothRtaRef.current, 20, 20000, minDb, maxDb);
    const pkX = Math.max(padL + 42, Math.min(cw - padR - 44, xFromFreq(pk.freqHz)));
    const pkY = padT + (1 - (smoothRtaRef.current[pk.idx] || 0)) * plotH;
    const tagText = `${formatHzCompact(pk.freqHz)} Hz · ${Math.round(pk.db)} dB`;
    ctx.save();
    ctx.font = '800 8px monospace';
    const boxW = ctx.measureText(tagText).width + 12;
    const boxH = 14;
    const boxX = Math.max(padL + 2, Math.min(cw - padR - boxW, pkX - boxW / 2));
    const boxY = Math.max(padT + 2, pkY - boxH - 6);
    ctx.fillStyle = '#0f131a';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(tagText, boxX + 6, boxY + 9.5);
    // Pointer triangle
    ctx.beginPath();
    ctx.moveTo(pkX - 3.5, boxY + boxH);
    ctx.lineTo(pkX + 3.5, boxY + boxH);
    ctx.lineTo(pkX, boxY + boxH + 4);
    ctx.closePath();
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.restore();
  };

  useEffect(() => {
    const cvs = cvsRef.current;
    if (!cvs || typeof ResizeObserver === 'undefined') return;
    let resizeRaf = 0;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        cvsSizeMapRef.current.set(cvs, { w: entry.contentRect.width, h: entry.contentRect.height });
      }
      idleSettledRef.current = false;
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        drawFbe();
      });
    });
    ro.observe(cvs);
    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    idleSettledRef.current = false;
    drawFbe();
  }, [ch.fbeNotches, ch.hpfFreq, ch.hpfOn, ch.lpfFreq, ch.lpfOn, autoFbeActive, sensitivity, showIso226, subTab]);

  useEffect(() => {
    let lastPct = -1;
    let lastScanMs = 0;
    let lastAlert: string | null = null;

    registerTick((info) => {
      const pct = Math.max(4, Math.min(100, Math.round(info.selectedInPct || info.masterLevelPct)));
      if (inputMeterRef.current && pct !== lastPct) {
        lastPct = pct;
        inputMeterRef.current.style.width = `${pct}%`;
      }
      if (audioEngine.isAudioRunning) {
        const now = performance.now();
        if (now - lastScanMs >= 180) {
          lastScanMs = now;
          const peakFreq = audioEngine.detectFeedbackPeakFreq(chRef.current.id);
          const nextAlert = peakFreq
            ? `Phát hiện đỉnh cộng hưởng gần ${formatHzCompact(peakFreq)} Hz (> ${sensThresholdDb} dB).`
            : null;
          if (nextAlert !== lastAlert) {
            lastAlert = nextAlert;
            setFeedbackAlert(nextAlert);
          }
        }
        idleSettledRef.current = false;
        drawFbe();
      } else {
        if (lastAlert !== null) {
          lastAlert = null;
          setFeedbackAlert(null);
        }
        if (!idleSettledRef.current) {
          idleSettledRef.current = true;
          drawFbe();
        }
      }
    });
    return () => registerTick(null);
  }, [registerTick, sensThresholdDb]);

  const activeNotches = ch.fbeNotches.filter((n) => n.active);
  const lpfK = ch.lpfFreq >= 1000 ? `${Math.round(ch.lpfFreq / 1000)} kHz` : `${Math.round(ch.lpfFreq)} Hz`;

  return (
    <div className="relative flex-1 min-h-0 flex flex-col gap-1 bg-[#14171c] rounded p-1.5 border border-slate-800/90 overflow-hidden">
      {!licenseActivated && (
        <LcdLockedOverlay
          title="Auto FBE Chống Hú Tự Động & Trợ Lý EQ Giọng Hát"
          subtitle="Bộ quét đỉnh hú FFT thời gian thực 8 điểm Notch, bảo vệ tiếng hát ISO 226 và Trợ lý EQ Micro yêu cầu kích hoạt Key Offline."
          serial={licenseSerial}
          onUnlockClick={onOpenLicenseModal}
        />
      )}
      {/* Top Bar (Image 1 Header) */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          <select
            aria-label="Chế độ Auto FBE"
            value={scanMode}
            onChange={(e) => setScanMode(e.target.value as 'auto' | 'manual' | 'live')}
            className="bg-[#1b2029] border border-slate-700/80 rounded px-2 py-0.5 text-[8.5px] font-bold text-slate-100"
          >
            <option value="auto">Tự động</option>
            <option value="manual">Thủ công (Notch)</option>
            <option value="live">Sân khấu Live</option>
          </select>

          <div className="flex items-center gap-1.5 text-[8px] text-slate-300 font-medium">
            <span
              className={`w-2 h-2 rounded-full ${audioEngine.isAudioRunning ? 'bg-emerald-400' : 'bg-slate-600'}`}
            />
            <span className="truncate max-w-[230px]">
              {audioEngine.isAudioRunning ? 'Đang nghe...' : 'Sẵn sàng...'} ·{' '}
              {usbActiveLabel ? usbActiveLabel : `${ch.code} ${ch.name} (${ch.inputSource})`}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-1 text-[7.5px] text-slate-400 font-mono-tech">
            <span>Mức vào</span>
            <div className="w-16 h-1.5 bg-[#090b0f] rounded-full overflow-hidden border border-slate-800">
              <div
                ref={inputMeterRef}
                className="h-full bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500 transition-[width] duration-75"
                style={{ width: '18%' }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => onScanChannel(ch.id)}
            className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold text-amber-300 whitespace-nowrap"
          >
            Quét 1 Kênh
          </button>
          <button
            type="button"
            onClick={onScanVocalBank}
            className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold text-sky-300 whitespace-nowrap"
          >
            Quét CH1–8
          </button>
          <button
            type="button"
            onClick={() => onClearNotches(ch.id)}
            className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-bold text-rose-300 whitespace-nowrap"
          >
            Xả Notch
          </button>
          <button
            type="button"
            onClick={onToggleAutoFbe}
            aria-pressed={autoFbeActive}
            className={`px-3 py-0.5 rounded text-[8.5px] font-extrabold tracking-wide border transition-colors whitespace-nowrap ${
              autoFbeActive
                ? 'bg-[#2a2211] border-amber-400 text-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.28)]'
                : 'bg-[#1f242d] border-slate-600 text-slate-200 hover:border-amber-400'
            }`}
          >
            {autoFbeActive ? 'DỪNG' : 'CHẠY FBE'}
          </button>
        </div>
      </div>

      {/* Sub-Mode Segmented Bar: Chống hú | Trợ lý EQ giọng hát */}
      <div className="grid grid-cols-2 gap-1 bg-[#0b0e14] p-0.5 rounded border border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => setSubTab('antifb')}
          aria-pressed={subTab === 'antifb'}
          className={`py-0.5 rounded text-[8.5px] font-extrabold transition-colors ${
            subTab === 'antifb'
              ? 'bg-[#1f242e] text-amber-400 border border-slate-700/80'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Chống hú
        </button>
        <button
          type="button"
          onClick={() => setSubTab('vocal')}
          aria-pressed={subTab === 'vocal'}
          className={`py-0.5 rounded text-[8.5px] font-extrabold transition-colors ${
            subTab === 'vocal'
              ? 'bg-[#1f242e] text-emerald-300 border border-slate-700/80'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Trợ lý EQ giọng hát
        </button>
      </div>

      {/* Main High-Resolution Amber RTA Spectrum Canvas */}
      <canvas
        ref={cvsRef}
        data-testid="autofbe-canvas"
        className="w-full flex-1 min-h-[115px] rounded border border-slate-800/90"
      />

      {/* Sensitivity, HPF/LPF, ISO 226 & Feedback Status Strip */}
      <div className="flex flex-col gap-0.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[7.5px]">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-slate-400 font-semibold">Độ nhạy</span>
            <div className="inline-flex bg-[#0d1016] border border-slate-800 rounded p-0.5 gap-0.5">
              {(
                [
                  ['low', 'Thấp'],
                  ['mid', 'Vừa'],
                  ['high', 'Cao'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSensitivity(k)}
                  className={`px-2 py-0.5 rounded text-[7.5px] font-extrabold transition-colors ${
                    sensitivity === k ? 'bg-amber-400 text-black' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                onUpdateChannel &&
                onUpdateChannel(ch.id, {
                  hpfOn: !ch.hpfOn,
                  hpfFreq: ch.hpfFreq === 99 ? 85 : 99,
                })
              }
              className="font-mono-tech text-[7.5px] font-bold px-1.5 py-0.5 rounded bg-[#0d1016] border border-slate-800 hover:border-rose-400"
            >
              <span className="text-slate-400">HPF </span>
              <span className={ch.hpfOn ? 'text-rose-400' : 'text-slate-500'}>
                {Math.round(ch.hpfFreq)} Hz
              </span>
            </button>

            <div className="flex items-center gap-1">
              <span className="text-slate-400 font-semibold">LPF</span>
              <div className="inline-flex bg-[#0d1016] border border-slate-800 rounded p-0.5 gap-0.5">
                {[12000, 13000, 14000].map((hz) => {
                  const isSel = Math.round(ch.lpfFreq / 1000) === hz / 1000 && ch.lpfOn;
                  return (
                    <button
                      key={hz}
                      type="button"
                      onClick={() =>
                        onUpdateChannel && onUpdateChannel(ch.id, { lpfOn: true, lpfFreq: hz })
                      }
                      className={`px-1.5 py-0.5 rounded text-[7.5px] font-extrabold ${
                        isSel ? 'bg-amber-400 text-black' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {hz / 1000}k
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-300 font-medium">
              <input
                type="checkbox"
                checked={showIso226}
                onChange={(e) => setShowIso226(e.target.checked)}
                className="accent-sky-400 w-3 h-3"
              />
              <span>Đường đẳng thính ISO 226</span>
            </label>
          </div>

          {subTab === 'vocal' && onApplyVocalEqPreset && (
            <div className="flex items-center gap-1">
              {(
                [
                  ['antimud', 'Cắt ù 220Hz'],
                  ['clean', 'Sạch giọng'],
                  ['warm', 'Ấm Bolero'],
                  ['bright', 'Sáng Air'],
                ] as const
              ).map(([pk, lbl]) => (
                <button
                  key={pk}
                  type="button"
                  onClick={() => onApplyVocalEqPreset(ch.id, pk)}
                  className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-emerald-300"
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="text-[7.5px] font-medium text-slate-400 flex items-center justify-between gap-2">
          <span className={feedbackAlert ? 'text-amber-300 font-bold' : ''}>
            {feedbackAlert ||
              `Chưa phát hiện hú. Chỉ báo khi một tần số vượt ngưỡng ${sensThresholdDb} dB liên tục trên 0,75 giây.`}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {onToggleAutoDucking && (
              <button
                type="button"
                onClick={onToggleAutoDucking}
                aria-pressed={Boolean(autoDucking)}
                className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${
                  duckingActive
                    ? 'active-yellow'
                    : autoDucking
                      ? 'active-green'
                      : 'text-cyan-300'
                }`}
              >
                {duckingActive ? 'DUCKING MUSIC' : autoDucking ? 'AUTO DUCK ON' : 'MC AUTO DUCK'}
              </button>
            )}
            <span className={vocalActivityDetected ? 'text-emerald-300 font-bold' : 'text-slate-500'}>
              {vocalActivityDetected ? 'VOCAL SAFE HOLD' : 'MONITOR READY'}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom: Mô phỏng đường EQ micro sau khi cắt */}
      <div className="bg-[#181b21] border border-slate-800 rounded p-1.5 flex flex-col gap-1 shrink-0">
        <div className="flex items-center justify-between text-[7.5px]">
          <div className="flex items-center gap-1.5">
            <span className="px-1.5 py-0.5 rounded bg-sky-600 text-white font-extrabold tracking-wide">
              MIC EQ
            </span>
            <span className="text-slate-300 font-semibold">
              AI Auto Feedback · PEQ ({ch.code} {ch.name})
            </span>
          </div>
          <span className="font-mono-tech text-slate-400">
            HPF {Math.round(ch.hpfFreq)} Hz · {activeNotches.length} Cắt · LPF {lpfK}
          </span>
        </div>

        <div className="flex items-stretch gap-1 overflow-x-auto no-scrollbar pb-0.5">
          {/* HPF Filter Card */}
          <button
            type="button"
            onClick={() => onUpdateChannel && onUpdateChannel(ch.id, { hpfOn: !ch.hpfOn })}
            className={`w-[58px] shrink-0 rounded border p-1 flex flex-col items-center gap-0.5 text-center transition-opacity ${
              ch.hpfOn ? 'bg-[#101318] border-rose-500/60' : 'bg-[#0b0d11] border-slate-800 opacity-55'
            }`}
          >
            <span className="text-[7.5px] font-extrabold text-rose-400">HPF</span>
            <svg width="36" height="20" viewBox="0 0 36 20" aria-hidden="true">
              <path
                d="M 2 18 Q 10 17 13 7 Q 15 3 34 3"
                fill="none"
                stroke="#fb7185"
                strokeWidth="1.8"
              />
            </svg>
            <span className="text-[6px] text-slate-400 leading-none">12 dB/oct</span>
            <span className="px-1.5 rounded bg-rose-500 text-white text-[6.5px] font-extrabold">
              L
            </span>
            <div className="w-full text-[6.5px] font-mono-tech text-slate-300 bg-black/50 rounded px-0.5">
              {ch.hpfFreq.toFixed(1)}
            </div>
            <div className="w-full text-[6px] font-mono-tech text-slate-500">Q 0.71</div>
          </button>

          {/* LPF Filter Card */}
          <button
            type="button"
            onClick={() => onUpdateChannel && onUpdateChannel(ch.id, { lpfOn: !ch.lpfOn })}
            className={`w-[58px] shrink-0 rounded border p-1 flex flex-col items-center gap-0.5 text-center transition-opacity ${
              ch.lpfOn ? 'bg-[#101318] border-sky-500/60' : 'bg-[#0b0d11] border-slate-800 opacity-55'
            }`}
          >
            <span className="text-[7.5px] font-extrabold text-sky-400">LPF</span>
            <svg width="36" height="20" viewBox="0 0 36 20" aria-hidden="true">
              <path
                d="M 2 3 Q 21 3 23 7 Q 26 17 34 18"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="1.8"
              />
            </svg>
            <span className="text-[6px] text-slate-400 leading-none">12 dB/oct</span>
            <span className="px-1.5 rounded bg-sky-500 text-black text-[6.5px] font-extrabold">
              H
            </span>
            <div className="w-full text-[6.5px] font-mono-tech text-slate-300 bg-black/50 rounded px-0.5">
              {Math.round(ch.lpfFreq)}
            </div>
            <div className="w-full text-[6px] font-mono-tech text-slate-500">Q 0.71</div>
          </button>

          {/* Notch Cut Filter Cards */}
          {Array.from({ length: 8 }, (_, idx) => {
            const n = ch.fbeNotches[idx];
            return (
              <button
                key={idx}
                type="button"
                disabled={!n}
                onClick={() => n && onToggleNotch(ch.id, idx)}
                className={`flex-1 min-w-[54px] rounded border p-1 flex flex-col items-center gap-0.5 text-center ${
                  n
                    ? n.active
                      ? 'bg-[#171216] border-amber-500/70'
                      : 'bg-[#101318] border-slate-700 opacity-55'
                    : 'bg-[#0d1015] border-slate-800/70 opacity-40'
                }`}
              >
                <span className="text-[7px] font-extrabold text-amber-300">
                  CUT {idx + 1}
                </span>
                <svg width="36" height="20" viewBox="0 0 36 20" aria-hidden="true">
                  <path
                    d={n ? 'M 2 5 L 13 5 Q 18 19 23 5 L 34 5' : 'M 2 10 L 34 10'}
                    fill="none"
                    stroke={n?.active ? '#f59e0b' : '#475569'}
                    strokeWidth="1.6"
                  />
                </svg>
                <span className="text-[6px] font-mono-tech text-amber-200 leading-none">
                  {n ? `${n.gain.toFixed(1)} dB` : 'EMPTY'}
                </span>
                <div className="w-full text-[6.5px] font-mono-tech font-bold text-white bg-black/50 rounded px-0.5">
                  {n ? `${formatHzCompact(n.freq)}Hz` : '—'}
                </div>
                <div className="w-full text-[6px] font-mono-tech text-slate-400">
                  {n ? `Q ${n.q.toFixed(1)}` : '—'}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
