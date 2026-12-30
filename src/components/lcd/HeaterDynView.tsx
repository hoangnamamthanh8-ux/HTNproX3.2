import React, { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../../audio/audioEngine';
import {
  CLEAN_MODES_ORDER,
  CLIP_MODES_ORDER,
  COMP_MODELS_ORDER,
  HEATER_PRESETS_ORDER,
  SAT_CIRCUITS_ORDER,
  SAT_PREAMPS_ORDER,
  TR_MODES_ORDER,
} from '../../data/consolePresets';
import { HeaterState, MixerChannel } from '../../types/mixer';
import { cloneHeaterState, formatHzCompact } from '../../utils/dspMath';
import { HeaterRingKnob } from '../Knob';
import { MeterTickPayload } from './MetersHomeView';

interface HeaterDynViewProps {
  channel: MixerChannel;
  onUpdateHeater: (updater: (prev: HeaterState) => HeaterState, saveUndo?: boolean) => void;
  onApplyPreset: (presetKey: (typeof HEATER_PRESETS_ORDER)[number]) => void;
  onUndoHeater: () => void;
  canUndo: boolean;
  onToggleChannelFlag: (key: 'mute' | 'solo') => void;
  onToggleGate: () => void;
  onUpdateGateThr: (thr: number) => void;
  onAutoSense: () => void;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

const CHAIN_MODULES: { key: keyof HeaterState['stages']; label: string }[] = [
  { key: 'sat', label: 'Saturation' },
  { key: 'tone', label: 'Tone' },
  { key: 'eq', label: 'EQ' },
  { key: 'cleaner', label: 'Cleaner' },
  { key: 'transients', label: 'Transients' },
  { key: 'comp', label: 'Compressor' },
  { key: 'clipper', label: 'Clipper' },
];

const ModuleLedHeader: React.FC<{
  title: string;
  active: boolean;
  onToggle?: () => void;
  rightSlot?: React.ReactNode;
}> = ({ title, active, onToggle, rightSlot }) => (
  <div className="flex items-center justify-between gap-1 border-b border-black/60 pb-1 mb-1">
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={active}
      className="flex items-center gap-1.5 text-left cursor-pointer group"
    >
      <span
        className={`w-1.5 h-3 rounded-sm transition ${
          active
            ? 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)]'
            : 'bg-slate-700'
        }`}
      />
      <span className="text-[9px] font-extrabold tracking-wide text-slate-100 group-hover:text-white">
        {title}
      </span>
    </button>
    {rightSlot}
  </div>
);

const StepperRow: React.FC<{
  label: string;
  value: string;
  onPrev: () => void;
  onNext: () => void;
}> = ({ label, value, onPrev, onNext }) => (
  <div className="flex items-center justify-between gap-1 bg-[#0b0d12] border border-[#2a3140] rounded px-1 py-0.5 w-full">
    <button
      type="button"
      aria-label={`Previous ${label}`}
      onClick={onPrev}
      className="text-[9px] text-slate-400 hover:text-white px-1 cursor-pointer"
    >
      ‹
    </button>
    <span className="text-[7.5px] font-bold text-slate-100 truncate text-center flex-1">
      {value}
    </span>
    <button
      type="button"
      aria-label={`Next ${label}`}
      onClick={onNext}
      className="text-[9px] text-slate-400 hover:text-white px-1 cursor-pointer"
    >
      ›
    </button>
  </div>
);

export const HeaterDynView: React.FC<HeaterDynViewProps> = ({
  channel: ch,
  onUpdateHeater,
  onApplyPreset,
  onUndoHeater,
  canUndo,
  onToggleChannelFlag,
  onToggleGate,
  onUpdateGateThr,
  onAutoSense,
  registerTick,
}) => {
  const hd = ch.heater;
  const cvsRef = useRef<HTMLCanvasElement | null>(null);
  const inMeterLRef = useRef<HTMLDivElement | null>(null);
  const inMeterRRef = useRef<HTMLDivElement | null>(null);
  const outMeterLRef = useRef<HTMLDivElement | null>(null);
  const outMeterRRef = useRef<HTMLDivElement | null>(null);
  const compGrFillRef = useRef<HTMLDivElement | null>(null);
  const compGrTextRef = useRef<HTMLSpanElement | null>(null);
  const clipMeterFillRef = useRef<HTMLDivElement | null>(null);
  const clipTextRef = useRef<HTMLSpanElement | null>(null);
  const hdRef = useRef(hd);
  hdRef.current = hd;
  const chRef = useRef(ch);
  chRef.current = ch;
  const cvsSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const idleSettledRef = useRef(false);
  const [abSlot, setAbSlot] = useState<'A' | 'B'>('A');
  const [abBank, setAbBank] = useState<{ chId: number; A: HeaterState; B: HeaterState } | null>(null);
  const [copiedHeater, setCopiedHeater] = useState<HeaterState | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<(typeof HEATER_PRESETS_ORDER)[number]>('initial');

  const activeAbSlot = abBank && abBank.chId === ch.id ? abSlot : 'A';
  const handleSelectAb = (target: 'A' | 'B') => {
    if (abBank && abBank.chId === ch.id && activeAbSlot === target) return;
    if (!abBank || abBank.chId !== ch.id) {
      const snap = cloneHeaterState(hd);
      setAbBank({ chId: ch.id, A: snap, B: cloneHeaterState(hd) });
      setAbSlot(target);
      return;
    }
    const nextBank = {
      ...abBank,
      [activeAbSlot]: cloneHeaterState(hd),
    };
    setAbBank(nextBank);
    setAbSlot(target);
    onUpdateHeater(() => cloneHeaterState(nextBank[target]), false);
  };

  const drawAnalyzer = () => {
    const cvs = cvsRef.current;
    if (!cvs) return;
    let cw = cvsSizeRef.current.w;
    let chH = cvsSizeRef.current.h;
    if (cw < 20 || chH < 20) {
      const rect = cvs.getBoundingClientRect();
      cw = rect.width;
      chH = rect.height;
      if (cw >= 20 && chH >= 20) cvsSizeRef.current = { w: cw, h: chH };
    }
    if (cw < 20 || chH < 20) return;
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

    const padL = 26;
    const padR = 26;
    const padT = 8;
    const padB = 14;
    const plotW = cw - padL - padR;
    const plotH = chH - padT - padB;
    const midY = padT + plotH * 0.5;

    ctx.fillStyle = '#090b10';
    ctx.fillRect(0, 0, cw, chH);

    const curHd = hdRef.current;
    const curCh = chRef.current;
    const satIntensity = curHd.stages.sat ? Math.min(1, curHd.satDrive / 18) : 0;

    // Warm crimson/amber saturation harmonic glow columns (matching IMG_0727)
    if (satIntensity > 0.02) {
      const glowGrad = ctx.createLinearGradient(padL, 0, padL + plotW, 0);
      glowGrad.addColorStop(0, `rgba(180, 45, 25, ${0.06 * satIntensity})`);
      glowGrad.addColorStop(0.28, `rgba(15, 23, 42, 0.0)`);
      glowGrad.addColorStop(0.55, `rgba(220, 60, 30, ${0.22 * satIntensity})`);
      glowGrad.addColorStop(0.82, `rgba(239, 68, 68, ${0.38 * satIntensity})`);
      glowGrad.addColorStop(1, `rgba(127, 29, 29, ${0.14 * satIntensity})`);
      ctx.fillStyle = glowGrad;
      ctx.fillRect(padL, padT, plotW, plotH);
    }

    // Subtle frequency & dB grid
    ctx.lineWidth = 1;
    const dbLevels = [24, 12, 0, -12, -24];
    ctx.font = '600 7px ui-monospace, monospace';
    ctx.textAlign = 'right';
    dbLevels.forEach((db) => {
      const y = padT + ((24 - db) / 48) * plotH;
      ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.22)' : 'rgba(148,163,184,0.09)';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.fillText(db > 0 ? `+${db}.0` : db === 0 ? '0' : `${db}.0`, padL - 3, y + 2.5);
    });

    // Right GR ticks
    ctx.textAlign = 'left';
    ['-6.0', '-12.0', '-18.0'].forEach((lbl, idx) => {
      const y = midY + ((idx + 1) / 3) * (plotH * 0.42);
      ctx.fillStyle = '#64748b';
      ctx.fillText(lbl, padL + plotW + 3, y + 2.5);
    });

    const freqTicks = [50, 100, 200, 500, 1000, 2000, 5000, 10000];
    ctx.textAlign = 'center';
    freqTicks.forEach((f) => {
      const norm = Math.log10(f / 20) / 3;
      const x = padL + norm * plotW;
      ctx.strokeStyle = 'rgba(148,163,184,0.09)';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.fillText(formatHzCompact(f), x, chH - 3);
    });

    // Live FFT spectrum trace
    const chain = audioEngine.chains.get(curCh.id);
    const running = audioEngine.isAudioRunning;
    if (running && chain) {
      chain.analyser.getByteFrequencyData(chain.fftData);
    }
    ctx.beginPath();
    const steps = 110;
    const nyquist = audioEngine.sampleRate * 0.5;
    for (let i = 0; i <= steps; i++) {
      const norm = i / steps;
      const f = 20 * Math.pow(10, norm * 3);
      let amp = 0.16 + Math.sin(norm * 22) * 0.05 + Math.cos(norm * 53) * 0.04;
      if (running && chain) {
        const bin = Math.min(
          chain.fftData.length - 1,
          Math.max(0, Math.floor((f / nyquist) * chain.fftData.length)),
        );
        amp = 0.06 + (chain.fftData[bin] / 255) * 0.72;
      }
      const x = padL + norm * plotW;
      const y = padT + plotH - amp * plotH * 0.82;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.42)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Glowing Violet/Blue Tone + Saturation Curve Ribbon
    const amt = (curHd.amountPct ?? 100) / 100;
    const tonePoints: { x: number; y: number }[] = [];
    for (let i = 0; i <= 80; i++) {
      const norm = i / 80;
      const f = 20 * Math.pow(10, norm * 3);
      let db = 2.0; // studio ribbon baseline
      if (curHd.stages.tone) {
        const loW = 1 / (1 + Math.pow(f / Math.max(30, curHd.toneLowFreq), 2));
        const hiW = 1 / (1 + Math.pow(Math.max(1500, curHd.toneHiFreq * 0.4) / f, 2));
        const midW = Math.exp(-Math.pow(Math.log2(f / Math.max(100, curHd.toneMidFreq)), 2) * 1.4);
        db += (curHd.toneLow * loW + curHd.toneMid * midW + curHd.toneHi * hiW) * amt;
      }
      if (curHd.stages.sat) {
        db += ((curHd.satDrive / 24) * 2.5 * (curHd.satMix / 100)) * (0.4 + 0.6 * Math.sin(norm * Math.PI));
      }
      const x = padL + norm * plotW;
      const y = padT + ((24 - Math.max(-22, Math.min(22, db))) / 48) * plotH;
      tonePoints.push({ x, y });
    }
    ctx.save();
    ctx.beginPath();
    tonePoints.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.strokeStyle = 'rgba(139, 92, 246, 0.28)';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.beginPath();
    tonePoints.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.strokeStyle = 'rgba(196, 181, 253, 0.85)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Bright Cyan Cleaner + Dynamic Compressor Notch Curve
    const cleanAmt = curHd.stages.cleaner ? Math.max(0.25, curHd.deEss / 3.2) * amt : 0;
    const compDepth = curHd.stages.comp && curCh.compOn ? (curHd.compPct / 100) * 4.5 : 0;
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= 110; i++) {
      const norm = i / 110;
      const f = 20 * Math.pow(10, norm * 3);
      let dipDb = -compDepth * 0.55;
      if (cleanAmt > 0) {
        const qMul = 8 + (curHd.cleanQ || 0.68) * 14;
        const notches = [
          { hz: 495, depth: 3.4 },
          { hz: 880, depth: 5.5 },
          { hz: 1380, depth: 11.2 },
          { hz: 2250, depth: 7.4 },
          { hz: 6200, depth: 5.2 },
        ];
        notches.forEach((n) => {
          const oct = Math.log2(f / n.hz);
          dipDb -= n.depth * cleanAmt * Math.exp(-oct * oct * qMul);
        });
      }
      const x = padL + norm * plotW;
      const y = midY - (dipDb / 24) * (plotH * 0.48);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.24)';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(45, 212, 191, 0.92)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Cleaner focus bracket guides
    const bx1 = padL + plotW * 0.34;
    const bx2 = padL + plotW * 0.92;
    ctx.strokeStyle = 'rgba(148,163,184,0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx1 + 6, padT + 4);
    ctx.lineTo(bx1, padT + 4);
    ctx.lineTo(bx1, padT + plotH - 4);
    ctx.lineTo(bx1 + 6, padT + plotH - 4);
    ctx.moveTo(bx2 - 6, padT + 4);
    ctx.lineTo(bx2, padT + 4);
    ctx.lineTo(bx2, padT + plotH - 4);
    ctx.lineTo(bx2 - 6, padT + plotH - 4);
    ctx.stroke();
  };

  useEffect(() => {
    const cvs = cvsRef.current;
    if (!cvs || typeof ResizeObserver === 'undefined') return;
    let resizeRaf = 0;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        cvsSizeRef.current = { w: entry.contentRect.width, h: entry.contentRect.height };
      }
      idleSettledRef.current = false;
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        drawAnalyzer();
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
    drawAnalyzer();
  }, [hd, ch.compThr, ch.compOn]);

  useEffect(() => {
    let lastInL = -1;
    let lastInR = -1;
    let lastOutL = -1;
    let lastOutR = -1;
    let lastGrPct = -1;
    let lastClipPct = -1;
    let lastClipThr = '';

    registerTick((info) => {
      const inL = Math.max(5, Math.min(100, Math.round(info.selectedInPct)));
      const inR = Math.max(5, Math.min(100, Math.round(info.selectedInPct * 0.95)));
      const outL = Math.max(5, Math.min(100, Math.round(info.selectedOutPct)));
      const outR = Math.max(5, Math.min(100, Math.round(info.selectedOutPct * 0.96)));
      if (inMeterLRef.current && inL !== lastInL) {
        lastInL = inL;
        inMeterLRef.current.style.height = `${inL}%`;
      }
      if (inMeterRRef.current && inR !== lastInR) {
        lastInR = inR;
        inMeterRRef.current.style.height = `${inR}%`;
      }
      if (outMeterLRef.current && outL !== lastOutL) {
        lastOutL = outL;
        outMeterLRef.current.style.height = `${outL}%`;
      }
      if (outMeterRRef.current && outR !== lastOutR) {
        lastOutR = outR;
        outMeterRRef.current.style.height = `${outR}%`;
      }
      const grPct = Math.max(4, Math.min(100, Math.round(info.selectedGrPct || (hdRef.current.compPct * 0.35))));
      if (grPct !== lastGrPct) {
        lastGrPct = grPct;
        const grDb = -((grPct / 100) * 14);
        if (compGrFillRef.current) compGrFillRef.current.style.height = `${grPct}%`;
        if (compGrTextRef.current) compGrTextRef.current.textContent = `${grDb.toFixed(1)} dB`;
      }
      const clipActive = hdRef.current.stages.clipper;
      const clipPct = clipActive ? Math.max(8, Math.min(95, Math.round((info.selectedOutPct * 0.6) + Math.abs(hdRef.current.clipThr)))) : 8;
      if (clipMeterFillRef.current && clipPct !== lastClipPct) {
        lastClipPct = clipPct;
        clipMeterFillRef.current.style.height = `${clipPct}%`;
      }
      const clipTxt = `${hdRef.current.clipThr.toFixed(1)} dB`;
      if (clipTextRef.current && clipTxt !== lastClipThr) {
        lastClipThr = clipTxt;
        clipTextRef.current.textContent = clipTxt;
      }
      if (audioEngine.isAudioRunning) {
        idleSettledRef.current = false;
        drawAnalyzer();
      } else if (!idleSettledRef.current) {
        idleSettledRef.current = true;
        drawAnalyzer();
      }
    });
    return () => registerTick(null);
  }, [registerTick]);

  const cycleArr = <T,>(arr: readonly T[], current: T, dir: number): T => {
    const idx = arr.indexOf(current);
    const next = ((idx === -1 ? 0 : idx) + dir + arr.length) % arr.length;
    return arr[next];
  };

  const inTrimDb = hd.inputTrimDb ?? 0;
  const outTrimDb = hd.masterOut ?? 0;
  const cleanerThrDb = hd.cleanerThrDb ?? 2.6;
  const trFocusHz = hd.trFocusHz ?? 1800;
  const trOutDb = hd.trOutDb ?? 0;
  const clipMode = hd.clipMode ?? 'Smooth';
  const masterMixPct = hd.masterMixPct ?? 100;
  const monoizer = hd.monoizer ?? false;
  const autoView = hd.autoView ?? true;
  const amountPct = hd.amountPct ?? 100;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1 overflow-y-auto pr-0.5 bg-[#11141b] rounded p-1">
      {/* Top Section: Input Meter + Spectrum/Dynamic Graph + Output Meter */}
      <div className="flex items-stretch gap-1.5 min-h-[128px] shrink-0">
        {/* Left Input Meter + Trim */}
        <div className="w-[62px] bg-[#0d1016] border border-[#232937] rounded px-1 py-1 flex flex-col items-center justify-between gap-0.5 shrink-0">
          <span className="text-[7px] font-bold text-slate-300 leading-none">Input</span>
          <div className="flex items-center gap-0.5 h-11 shrink-0">
            <div className="flex flex-col justify-between h-full text-[5.5px] font-mono-tech text-slate-500 pr-0.5 leading-none">
              <span>0</span>
              <span>-10</span>
              <span>-40</span>
            </div>
            <div className="w-1.5 h-full bg-black rounded-sm overflow-hidden flex flex-col justify-end">
              <div ref={inMeterLRef} className="w-full bg-amber-400" style={{ height: '38%' }} />
            </div>
            <div className="w-1.5 h-full bg-black rounded-sm overflow-hidden flex flex-col justify-end">
              <div ref={inMeterRRef} className="w-full bg-amber-400" style={{ height: '36%' }} />
            </div>
          </div>
          <span className="text-[6.5px] font-mono-tech text-slate-300 leading-none">
            {inTrimDb.toFixed(2)} dB
          </span>
          <HeaterRingKnob
            label="IN"
            value={inTrimDb}
            min={-12}
            max={12}
            defVal={0}
            displayValue={`${inTrimDb >= 0 ? '+' : ''}${inTrimDb.toFixed(0)}`}
            ringColor="#94a3b8"
            size="xs"
            subLabel="IN"
            onChange={(v) => onUpdateHeater((p) => ({ ...p, inputTrimDb: v }))}
          />
        </div>

        {/* Main Spectrum + Dynamic Curve Analyzer */}
        <div className="flex-1 min-w-0 relative rounded border border-[#252c3b] overflow-hidden bg-[#090b10]">
          <canvas
            ref={cvsRef}
            data-testid="com-gate-analyzer"
            className="w-full h-full block"
          />
          <button
            type="button"
            onClick={() => onUpdateHeater((p) => ({ ...p, autoView: !(p.autoView ?? true) }))}
            aria-pressed={autoView}
            className={`absolute bottom-1 right-1 px-1.5 py-0.5 rounded text-[6.5px] font-bold flex items-center gap-1 border cursor-pointer ${
              autoView
                ? 'bg-slate-900/90 border-sky-400/50 text-sky-200'
                : 'bg-slate-950/80 border-slate-700 text-slate-400'
            }`}
          >
            <span>👁</span>
            <span>Auto View</span>
          </button>
        </div>

        {/* Right Output Meter + Trim */}
        <div className="w-[62px] bg-[#0d1016] border border-[#232937] rounded px-1 py-1 flex flex-col items-center justify-between gap-0.5 shrink-0">
          <span className="text-[7px] font-bold text-slate-300 leading-none">Output</span>
          <div className="flex items-center gap-0.5 h-11 shrink-0">
            <div className="w-1.5 h-full bg-black rounded-sm overflow-hidden flex flex-col justify-end">
              <div ref={outMeterLRef} className="w-full bg-amber-400" style={{ height: '42%' }} />
            </div>
            <div className="w-1.5 h-full bg-black rounded-sm overflow-hidden flex flex-col justify-end">
              <div ref={outMeterRRef} className="w-full bg-amber-400" style={{ height: '40%' }} />
            </div>
            <div className="flex flex-col justify-between h-full text-[5.5px] font-mono-tech text-slate-500 pl-0.5 leading-none">
              <span>0</span>
              <span>-10</span>
              <span>-40</span>
            </div>
          </div>
          <span className="text-[6.5px] font-mono-tech text-slate-300 leading-none">
            {outTrimDb.toFixed(2)} dB
          </span>
          <HeaterRingKnob
            label="OUT"
            value={outTrimDb}
            min={-12}
            max={12}
            defVal={0}
            displayValue={`${outTrimDb >= 0 ? '+' : ''}${outTrimDb.toFixed(0)}`}
            ringColor="#94a3b8"
            size="xs"
            subLabel="OUT"
            onChange={(v) => onUpdateHeater((p) => ({ ...p, masterOut: v }))}
          />
        </div>
      </div>

      {/* Signal Chain Bar: In > Saturation > Tone > EQ > Cleaner > Transients > Compressor > Clipper > Out */}
      <div className="flex items-center gap-1 bg-[#0b0e14] border border-[#222938] rounded px-1.5 py-0.5 shrink-0 overflow-x-auto no-scrollbar">
        <span className="text-[7px] font-mono-tech text-slate-400 shrink-0">In ›</span>
        <div className="grid grid-cols-7 gap-1 flex-1 min-w-[460px]">
          {CHAIN_MODULES.map((m, idx) => {
            const on = hd.stages[m.key];
            return (
              <div key={m.key} className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateHeater(
                      (p) => ({ ...p, stages: { ...p.stages, [m.key]: !p.stages[m.key] } }),
                      true,
                    )
                  }
                  aria-pressed={on}
                  className={`flex-1 flex items-center justify-center gap-1 rounded border py-0.5 px-1 text-[7.5px] font-bold transition cursor-pointer ${
                    on
                      ? 'bg-[#1a202c] border-[#38bdf8]/50 text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                      : 'bg-[#0d1017] border-[#1f2430] text-slate-500 opacity-70'
                  }`}
                >
                  <span className={on ? 'text-sky-400' : 'text-slate-600'}>⏻</span>
                  <span className="truncate">{m.label}</span>
                </button>
                {idx < CHAIN_MODULES.length - 1 && (
                  <span className="text-[7px] text-slate-600 shrink-0">›</span>
                )}
              </div>
            );
          })}
        </div>
        <span className="text-[7px] font-mono-tech text-slate-400 shrink-0">› Out</span>
      </div>

      {/* 5-Column Studio Mastering Dynamics Rack (Matching IMG_0727) */}
      <div className="grid grid-cols-2 lg:grid-cols-12 gap-1 flex-1 min-h-[256px] shrink-0">
        {/* Col 1: Tone (3 Bands: High, Mid, Low) */}
        <div className="lg:col-span-2 bg-[#1c2029] border border-[#2c3342] rounded p-1.5 flex flex-col justify-between">
          <ModuleLedHeader
            title="Tone"
            active={hd.stages.tone}
            onToggle={() =>
              onUpdateHeater((p) => ({ ...p, stages: { ...p.stages, tone: !p.stages.tone } }), true)
            }
          />
          <div className="flex flex-col justify-around flex-1 gap-1">
            {/* High Shelf */}
            <div className="flex items-center justify-between gap-1">
              <HeaterRingKnob
                label="Hi Freq"
                value={hd.toneHiFreq}
                min={3000}
                max={20000}
                defVal={16000}
                displayValue={formatHzCompact(hd.toneHiFreq)}
                ringColor="#38bdf8"
                size="sm"
                subLabel="Freq"
                onChange={(v) => onUpdateHeater((p) => ({ ...p, toneHiFreq: Math.round(v) }))}
              />
              <span className="text-[8px] font-mono-tech text-sky-400">╭─</span>
              <HeaterRingKnob
                label="Hi Gain"
                value={hd.toneHi}
                min={-12}
                max={12}
                defVal={0}
                displayValue={`${hd.toneHi >= 0 ? '+' : ''}${hd.toneHi.toFixed(1)}`}
                ringColor="#60a5fa"
                size="sm"
                subLabel="Gain"
                onChange={(v) => onUpdateHeater((p) => ({ ...p, toneHi: v }))}
              />
            </div>

            {/* Mid Bell */}
            <div className="flex items-center justify-between gap-1">
              <HeaterRingKnob
                label="Mid Freq"
                value={hd.toneMidFreq}
                min={180}
                max={6000}
                defVal={1700}
                displayValue={formatHzCompact(hd.toneMidFreq)}
                ringColor="#38bdf8"
                size="sm"
                subLabel="Freq"
                onChange={(v) => onUpdateHeater((p) => ({ ...p, toneMidFreq: Math.round(v) }))}
              />
              <span className="text-[8px] font-mono-tech text-sky-400">∩</span>
              <HeaterRingKnob
                label="Mid Gain"
                value={hd.toneMid}
                min={-12}
                max={12}
                defVal={0}
                displayValue={`${hd.toneMid >= 0 ? '+' : ''}${hd.toneMid.toFixed(1)}`}
                ringColor="#60a5fa"
                size="sm"
                subLabel="Gain"
                onChange={(v) => onUpdateHeater((p) => ({ ...p, toneMid: v }))}
              />
            </div>

            {/* Low Shelf */}
            <div className="flex items-center justify-between gap-1">
              <HeaterRingKnob
                label="Low Freq"
                value={hd.toneLowFreq}
                min={20}
                max={400}
                defVal={32}
                displayValue={`${Math.round(hd.toneLowFreq)}`}
                ringColor="#38bdf8"
                size="sm"
                subLabel="Freq"
                onChange={(v) => onUpdateHeater((p) => ({ ...p, toneLowFreq: Math.round(v) }))}
              />
              <span className="text-[8px] font-mono-tech text-sky-400">─╮</span>
              <HeaterRingKnob
                label="Low Gain"
                value={hd.toneLow}
                min={-12}
                max={12}
                defVal={0}
                displayValue={`${hd.toneLow >= 0 ? '+' : ''}${hd.toneLow.toFixed(1)}`}
                ringColor="#60a5fa"
                size="sm"
                subLabel="Gain"
                onChange={(v) => onUpdateHeater((p) => ({ ...p, toneLow: v }))}
              />
            </div>
          </div>
        </div>

        {/* Col 2: Compressor */}
        <div className="lg:col-span-3 bg-[#1c2029] border border-[#2c3342] rounded p-1.5 flex flex-col justify-between gap-1">
          <ModuleLedHeader
            title="Compressor"
            active={hd.stages.comp && ch.compOn}
            onToggle={() =>
              onUpdateHeater((p) => ({ ...p, stages: { ...p.stages, comp: !p.stages.comp } }), true)
            }
          />

          <div className="flex items-center justify-center gap-2">
            <HeaterRingKnob
              label="Compression"
              value={hd.compPct}
              min={0}
              max={100}
              defVal={36}
              displayValue={`${hd.compPct.toFixed(1)}%`}
              ringColor="#38bdf8"
              size="lg"
              onChange={(v) => onUpdateHeater((p) => ({ ...p, compPct: v }))}
            />
            <div className="flex flex-col items-center gap-0.5">
              <div className="w-2 h-11 bg-[#090b10] border border-slate-700 rounded-sm overflow-hidden flex flex-col justify-start">
                <div ref={compGrFillRef} className="w-full bg-amber-400" style={{ height: '32%' }} />
              </div>
              <span ref={compGrTextRef} className="text-[6.5px] font-mono-tech text-amber-300">
                -4.5 dB
              </span>
            </div>
          </div>

          <StepperRow
            label="Compressor Model"
            value={hd.compModel}
            onPrev={() =>
              onUpdateHeater((p) => ({ ...p, compModel: cycleArr(COMP_MODELS_ORDER, p.compModel, -1) }), true)
            }
            onNext={() =>
              onUpdateHeater((p) => ({ ...p, compModel: cycleArr(COMP_MODELS_ORDER, p.compModel, 1) }), true)
            }
          />

          <div className="flex items-center justify-around">
            <HeaterRingKnob
              label="Attack"
              value={hd.compAtk}
              min={1}
              max={80}
              defVal={22}
              displayValue={`${hd.compAtk.toFixed(1)}%`}
              ringColor="#60a5fa"
              size="sm"
              onChange={(v) => onUpdateHeater((p) => ({ ...p, compAtk: v }))}
            />
            <HeaterRingKnob
              label="Release"
              value={hd.compRel}
              min={10}
              max={250}
              defVal={151}
              displayValue={`${Math.round((hd.compRel / 250) * 100)}%`}
              ringColor="#60a5fa"
              size="sm"
              onChange={(v) => onUpdateHeater((p) => ({ ...p, compRel: v }))}
            />
          </div>

          <div className="flex items-center justify-between gap-1 pt-0.5">
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => onUpdateHeater((p) => ({ ...p, scFltr: !p.scFltr }), true)}
                aria-pressed={hd.scFltr}
                className={`px-1.5 py-0.5 rounded text-[6.5px] font-bold border cursor-pointer ${
                  hd.scFltr
                    ? 'bg-sky-600/40 border-sky-400 text-sky-100'
                    : 'bg-[#0b0d12] border-slate-700 text-slate-400'
                }`}
              >
                SC Fltr
              </button>
              <button
                type="button"
                onClick={() => onUpdateHeater((p) => ({ ...p, limiter: !p.limiter }), true)}
                aria-pressed={hd.limiter}
                className={`px-1.5 py-0.5 rounded text-[6.5px] font-bold border cursor-pointer ${
                  hd.limiter
                    ? 'bg-amber-500/35 border-amber-400 text-amber-200'
                    : 'bg-[#0b0d12] border-slate-700 text-slate-400'
                }`}
              >
                Limiter
              </button>
            </div>
            <HeaterRingKnob
              label="Comp Mix"
              value={hd.compMix}
              min={0}
              max={100}
              defVal={100}
              displayValue={`${Math.round(hd.compMix)}%`}
              ringColor="#a855f7"
              size="sm"
              onChange={(v) => onUpdateHeater((p) => ({ ...p, compMix: v }))}
            />
            <HeaterRingKnob
              label="Comp Out"
              value={hd.compOut}
              min={-6}
              max={12}
              defVal={2}
              displayValue={`${hd.compOut >= 0 ? '+' : ''}${hd.compOut.toFixed(1)}`}
              ringColor="#94a3b8"
              size="sm"
              subLabel="Out"
              onChange={(v) => onUpdateHeater((p) => ({ ...p, compOut: v }))}
            />
          </div>
        </div>

        {/* Col 3: Saturation + Master */}
        <div className="lg:col-span-3 flex flex-col gap-1">
          {/* Saturation Top */}
          <div className="bg-[#1c2029] border border-[#2c3342] rounded p-1.5 flex flex-col justify-between gap-1 flex-1">
            <ModuleLedHeader
              title="Saturation"
              active={hd.stages.sat}
              onToggle={() =>
                onUpdateHeater((p) => ({ ...p, stages: { ...p.stages, sat: !p.stages.sat } }), true)
              }
            />

            <div className="flex items-center justify-between gap-1">
              <div className="flex flex-col items-center gap-0.5 bg-[#0b0d12] border border-[#2a3140] rounded px-1.5 py-1">
                <span className="text-[8px] font-mono-tech font-extrabold text-sky-400">
                  {hd.satPreamp}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Previous Preamp"
                    onClick={() =>
                      onUpdateHeater(
                        (p) => ({ ...p, satPreamp: cycleArr(SAT_PREAMPS_ORDER, p.satPreamp, -1) }),
                        true,
                      )
                    }
                    className="hw-btn px-1 rounded text-[7px]"
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    aria-label="Next Preamp"
                    onClick={() =>
                      onUpdateHeater(
                        (p) => ({ ...p, satPreamp: cycleArr(SAT_PREAMPS_ORDER, p.satPreamp, 1) }),
                        true,
                      )
                    }
                    className="hw-btn px-1 rounded text-[7px]"
                  >
                    ›
                  </button>
                </div>
                <span className="text-[6px] text-slate-400">Preamp</span>
              </div>

              <HeaterRingKnob
                label="Drive"
                value={hd.satDrive}
                min={0}
                max={24}
                defVal={11.4}
                displayValue={`${hd.satDrive.toFixed(1)}dB`}
                ringColor="#f97316"
                size="lg"
                onChange={(v) => onUpdateHeater((p) => ({ ...p, satDrive: v }))}
              />

              <HeaterRingKnob
                label="Sat Mix"
                value={hd.satMix}
                min={0}
                max={100}
                defVal={100}
                displayValue={`${Math.round(hd.satMix)}%`}
                ringColor="#94a3b8"
                size="sm"
                onChange={(v) => onUpdateHeater((p) => ({ ...p, satMix: v }))}
              />
            </div>

            <StepperRow
              label="Saturation Circuit"
              value={hd.satCircuit}
              onPrev={() =>
                onUpdateHeater(
                  (p) => ({ ...p, satCircuit: cycleArr(SAT_CIRCUITS_ORDER, p.satCircuit, -1) }),
                  true,
                )
              }
              onNext={() =>
                onUpdateHeater(
                  (p) => ({ ...p, satCircuit: cycleArr(SAT_CIRCUITS_ORDER, p.satCircuit, 1) }),
                  true,
                )
              }
            />
          </div>

          {/* Master Bottom */}
          <div className="bg-[#1c2029] border border-[#2c3342] rounded p-1.5 flex items-center justify-between gap-2">
            <div className="flex flex-col gap-1 flex-1 min-w-0">
              <div className="flex items-center justify-between">
                <span className="text-[8.5px] font-extrabold text-slate-200">Master</span>
                <button
                  type="button"
                  onClick={() => onUpdateHeater((p) => ({ ...p, monoizer: !p.monoizer }), true)}
                  aria-pressed={monoizer}
                  className={`px-1.5 py-0.5 rounded text-[6.5px] font-bold border cursor-pointer ${
                    monoizer
                      ? 'bg-sky-500/30 border-sky-400 text-sky-100'
                      : 'bg-[#0b0d12] border-slate-700 text-slate-300'
                  }`}
                >
                  Monoizer
                </button>
              </div>
              <div className="flex items-center gap-1">
                <span className="text-[6.5px] text-slate-400">Width</span>
                <input
                  type="range"
                  aria-label="Master Width"
                  min={0}
                  max={150}
                  value={hd.masterWidth}
                  onChange={(e) =>
                    onUpdateHeater((p) => ({ ...p, masterWidth: Number(e.target.value) }))
                  }
                  className="flex-1 h-1 accent-sky-400 cursor-pointer"
                />
                <span className="text-[6.5px] font-mono-tech text-sky-300 w-7 text-right">
                  {Math.round(hd.masterWidth)}%
                </span>
              </div>
              <div className="grid grid-cols-3 gap-0.5 bg-[#0b0d12] border border-slate-700 rounded p-0.5">
                {(['LR', 'L', 'R'] as const).map((mc) => (
                  <button
                    key={mc}
                    type="button"
                    onClick={() => onUpdateHeater((p) => ({ ...p, masterChan: mc }))}
                    aria-pressed={hd.masterChan === mc}
                    className={`rounded py-0.5 text-[6.5px] font-extrabold cursor-pointer ${
                      hd.masterChan === mc ? 'bg-slate-600 text-white' : 'text-slate-400'
                    }`}
                  >
                    {mc === 'L' ? 'M' : mc === 'R' ? 'S' : 'LR'}
                  </button>
                ))}
              </div>
            </div>

            <HeaterRingKnob
              label="Master Mix"
              value={masterMixPct}
              min={0}
              max={100}
              defVal={100}
              displayValue={`${Math.round(masterMixPct)}%`}
              ringColor="#6366f1"
              size="md"
              onChange={(v) => onUpdateHeater((p) => ({ ...p, masterMixPct: v }))}
            />
          </div>
        </div>

        {/* Col 4: Transients */}
        <div className="lg:col-span-2 bg-[#1c2029] border border-[#2c3342] rounded p-1.5 flex flex-col justify-between gap-1">
          <ModuleLedHeader
            title="Transients"
            active={hd.stages.transients}
            onToggle={() =>
              onUpdateHeater(
                (p) => ({ ...p, stages: { ...p.stages, transients: !p.stages.transients } }),
                true,
              )
            }
          />

          <div className="flex justify-center">
            <HeaterRingKnob
              label="Intensity"
              value={hd.trIntensity}
              min={0}
              max={100}
              defVal={83}
              displayValue={`${hd.trIntensity.toFixed(1)}%`}
              ringColor="#38bdf8"
              size="lg"
              onChange={(v) => onUpdateHeater((p) => ({ ...p, trIntensity: v }))}
            />
          </div>

          <StepperRow
            label="Transient Mode"
            value={hd.trMode}
            onPrev={() =>
              onUpdateHeater((p) => ({ ...p, trMode: cycleArr(TR_MODES_ORDER, p.trMode, -1) }), true)
            }
            onNext={() =>
              onUpdateHeater((p) => ({ ...p, trMode: cycleArr(TR_MODES_ORDER, p.trMode, 1) }), true)
            }
          />

          <div className="flex items-center justify-around">
            <HeaterRingKnob
              label="Tr Attack"
              value={hd.trAtk}
              min={0}
              max={100}
              defVal={100}
              displayValue={`${Math.round(hd.trAtk)}%`}
              ringColor="#60a5fa"
              size="sm"
              subLabel="Atk"
              onChange={(v) => onUpdateHeater((p) => ({ ...p, trAtk: v }))}
            />
            <HeaterRingKnob
              label="Sustain"
              value={hd.trSustain}
              min={-100}
              max={300}
              defVal={-25}
              displayValue={`${Math.round(hd.trSustain / 4)}%`}
              ringColor="#a855f7"
              size="sm"
              subLabel="Sus"
              onChange={(v) => onUpdateHeater((p) => ({ ...p, trSustain: v }))}
            />
          </div>

          <div className="flex items-center justify-between gap-1.5">
            <div className="flex-1 flex flex-col gap-0.5">
              <div className="flex items-center justify-between text-[6.5px]">
                <span className="text-slate-300 font-bold">Focus</span>
                <span className="font-mono-tech text-pink-300">{formatHzCompact(trFocusHz)}</span>
              </div>
              <input
                type="range"
                aria-label="Transient Focus"
                min={200}
                max={10000}
                step={50}
                value={trFocusHz}
                onChange={(e) =>
                  onUpdateHeater((p) => ({ ...p, trFocusHz: Number(e.target.value) }))
                }
                className="w-full h-1.5 accent-pink-400 cursor-pointer"
              />
            </div>
            <HeaterRingKnob
              label="Tr Out"
              value={trOutDb}
              min={-12}
              max={12}
              defVal={0}
              displayValue={`${trOutDb >= 0 ? '+' : ''}${trOutDb.toFixed(0)}`}
              ringColor="#94a3b8"
              size="sm"
              subLabel="Out"
              onChange={(v) => onUpdateHeater((p) => ({ ...p, trOutDb: v }))}
            />
          </div>
        </div>

        {/* Col 5: Cleaner + Clipper */}
        <div className="lg:col-span-2 flex flex-col gap-1">
          {/* Cleaner Top */}
          <div className="bg-[#1c2029] border border-[#2c3342] rounded p-1.5 flex flex-col justify-between gap-1 flex-1">
            <ModuleLedHeader
              title="Cleaner"
              active={hd.stages.cleaner}
              onToggle={() =>
                onUpdateHeater(
                  (p) => ({ ...p, stages: { ...p.stages, cleaner: !p.stages.cleaner } }),
                  true,
                )
              }
            />
            <div className="grid grid-cols-2 gap-1 items-center">
              <HeaterRingKnob
                label="Clean Amount"
                value={hd.deEss}
                min={0}
                max={8}
                defVal={1.9}
                displayValue={hd.deEss.toFixed(2)}
                ringColor="#38bdf8"
                size="sm"
                subLabel="Amt"
                onChange={(v) => onUpdateHeater((p) => ({ ...p, deEss: v }))}
              />
              <HeaterRingKnob
                label="Clean Thr"
                value={cleanerThrDb}
                min={-24}
                max={6}
                defVal={2.6}
                displayValue={`${cleanerThrDb.toFixed(1)}`}
                ringColor="#60a5fa"
                size="sm"
                subLabel="Thr"
                onChange={(v) => onUpdateHeater((p) => ({ ...p, cleanerThrDb: v }))}
              />
              <button
                type="button"
                onClick={() => onUpdateHeater((p) => ({ ...p, adaptive: !p.adaptive }), true)}
                aria-pressed={hd.adaptive}
                className={`py-1 px-1 rounded text-[6.5px] font-extrabold border cursor-pointer ${
                  hd.adaptive
                    ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                    : 'bg-[#0b0d12] border-slate-700 text-slate-400'
                }`}
              >
                Adaptive
              </button>
              <HeaterRingKnob
                label="Clean Q"
                value={hd.cleanQ}
                min={0.2}
                max={2.0}
                defVal={0.8}
                displayValue={hd.cleanQ.toFixed(2)}
                ringColor="#94a3b8"
                size="sm"
                subLabel="Q"
                onChange={(v) => onUpdateHeater((p) => ({ ...p, cleanQ: v }))}
              />
            </div>
            <StepperRow
              label="Cleaner Mode"
              value={hd.cleanMode}
              onPrev={() =>
                onUpdateHeater(
                  (p) => ({ ...p, cleanMode: cycleArr(CLEAN_MODES_ORDER, p.cleanMode, -1) }),
                  true,
                )
              }
              onNext={() =>
                onUpdateHeater(
                  (p) => ({ ...p, cleanMode: cycleArr(CLEAN_MODES_ORDER, p.cleanMode, 1) }),
                  true,
                )
              }
            />
          </div>

          {/* Clipper Bottom */}
          <div className="bg-[#1c2029] border border-[#2c3342] rounded p-1.5 flex flex-col justify-between gap-1">
            <ModuleLedHeader
              title="Clipper"
              active={hd.stages.clipper}
              onToggle={() =>
                onUpdateHeater(
                  (p) => ({ ...p, stages: { ...p.stages, clipper: !p.stages.clipper } }),
                  true,
                )
              }
            />
            <StepperRow
              label="Clipper Mode"
              value={clipMode}
              onPrev={() =>
                onUpdateHeater((p) => ({ ...p, clipMode: cycleArr(CLIP_MODES_ORDER, clipMode, -1) }), true)
              }
              onNext={() =>
                onUpdateHeater((p) => ({ ...p, clipMode: cycleArr(CLIP_MODES_ORDER, clipMode, 1) }), true)
              }
            />
            <div className="flex items-center justify-between gap-1">
              <div className="flex flex-col items-center">
                <div className="w-1.5 h-8 bg-[#090b10] border border-slate-700 rounded-sm overflow-hidden flex flex-col justify-end">
                  <div ref={clipMeterFillRef} className="w-full bg-amber-400" style={{ height: '14%' }} />
                </div>
                <span ref={clipTextRef} className="text-[6px] font-mono-tech text-slate-400 mt-0.5">
                  {hd.clipThr.toFixed(1)}
                </span>
              </div>
              <HeaterRingKnob
                label="Clip Thr"
                value={hd.clipThr}
                min={-24}
                max={0}
                defVal={-11}
                displayValue={`${hd.clipThr.toFixed(1)}`}
                ringColor="#38bdf8"
                size="md"
                onChange={(v) => onUpdateHeater((p) => ({ ...p, clipThr: v }))}
              />
              <HeaterRingKnob
                label="Clip Out"
                value={hd.clipOut}
                min={-12}
                max={12}
                defVal={0}
                displayValue={`${hd.clipOut >= 0 ? '+' : ''}${Math.round(hd.clipOut)}`}
                ringColor="#94a3b8"
                size="sm"
                subLabel="Out"
                onChange={(v) => onUpdateHeater((p) => ({ ...p, clipOut: v }))}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Bar: Natural | Auto | Undo | SENSE™ | Amount % + Gate / Channel Controls */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 bg-[#0a0c11] border border-[#232937] rounded px-2 py-1 shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onUpdateHeater((p) => ({ ...p, mode: 'natural' }), true)}
            aria-pressed={hd.mode === 'natural'}
            className={`px-2.5 py-0.5 rounded-full text-[7.5px] font-extrabold border cursor-pointer ${
              hd.mode === 'natural'
                ? 'bg-slate-800 border-slate-400 text-white'
                : 'bg-[#0e1118] border-slate-700 text-slate-400'
            }`}
          >
            Natural
          </button>
          <button
            type="button"
            onClick={() => onUpdateHeater((p) => ({ ...p, mode: 'auto' }), true)}
            aria-pressed={hd.mode === 'auto'}
            className={`px-2.5 py-0.5 rounded-full text-[7.5px] font-extrabold border cursor-pointer ${
              hd.mode === 'auto'
                ? 'bg-slate-800 border-sky-400 text-sky-200'
                : 'bg-[#0e1118] border-slate-700 text-slate-400'
            }`}
          >
            Auto
          </button>
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndoHeater}
            className={`px-2 py-0.5 rounded-full text-[7.5px] font-bold border bg-[#0e1118] border-slate-700 text-slate-300 ${
              !canUndo ? 'opacity-40' : 'hover:border-slate-500 cursor-pointer'
            }`}
          >
            ↺ Undo
          </button>
          <button
            type="button"
            onClick={onAutoSense}
            className="px-3.5 py-0.5 rounded-full text-[8px] font-extrabold tracking-wider text-white border border-indigo-400 bg-gradient-to-r from-indigo-950 via-slate-900 to-sky-950 shadow-[0_0_10px_rgba(99,102,241,0.45)] cursor-pointer"
          >
            SENSE™
          </button>
          <label className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-slate-700 bg-[#0e1118] text-[7.5px] font-bold text-slate-200">
            <span>Amount {Math.round(amountPct)}%</span>
            <input
              type="range"
              aria-label="Global Amount"
              min={0}
              max={100}
              value={amountPct}
              onChange={(e) =>
                onUpdateHeater((p) => ({ ...p, amountPct: Number(e.target.value) }))
              }
              className="w-14 h-1 accent-indigo-400 cursor-pointer"
            />
          </label>
        </div>

        {/* Integrated Gate & Channel Quick Strip */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleGate}
            aria-pressed={ch.gateOn}
            className={`hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold ${ch.gateOn ? 'active-green' : ''}`}
          >
            GATE {ch.gateOn ? 'ON' : 'OFF'}
          </button>
          <label className="flex items-center gap-1 text-[7px] font-mono-tech text-slate-300">
            <span>{ch.gateThr}dB</span>
            <input
              type="range"
              aria-label="Noise Gate Threshold"
              min={-80}
              max={-10}
              value={ch.gateThr}
              onChange={(e) => onUpdateGateThr(Number(e.target.value))}
              className="w-12 h-1 accent-emerald-400 cursor-pointer"
            />
          </label>
          <div className="flex items-center rounded border border-slate-700 overflow-hidden">
            {(['A', 'B'] as const).map((slot) => (
              <button
                key={slot}
                type="button"
                aria-pressed={activeAbSlot === slot}
                title={`So sánh A/B Heater kênh ${ch.code} (Slot ${slot})`}
                onClick={() => handleSelectAb(slot)}
                className={`px-1.5 py-0.5 text-[7px] font-extrabold cursor-pointer transition ${
                  activeAbSlot === slot
                    ? 'bg-sky-500 text-slate-950'
                    : 'bg-slate-950 text-slate-400 hover:text-white'
                }`}
              >
                {slot}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setCopiedHeater(cloneHeaterState(hd))}
            title={`Copy thông số Heater từ ${ch.code}`}
            className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-cyan-300"
          >
            COPY
          </button>
          <button
            type="button"
            disabled={!copiedHeater}
            onClick={() => {
              if (!copiedHeater) return;
              onUpdateHeater(() => cloneHeaterState(copiedHeater), true);
            }}
            title={`Paste thông số Heater sang ${ch.code}`}
            className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-emerald-300 ${
              !copiedHeater ? 'opacity-40 cursor-not-allowed' : ''
            }`}
          >
            PASTE
          </button>
          <select
            aria-label="Heater Preset"
            value={selectedPreset}
            onChange={(e) => {
              const pk = e.target.value as (typeof HEATER_PRESETS_ORDER)[number];
              setSelectedPreset(pk);
              onApplyPreset(pk);
            }}
            className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-bold text-sky-300"
          >
            {HEATER_PRESETS_ORDER.map((pk) => (
              <option key={pk} value={pk}>
                {pk}
              </option>
            ))}
          </select>
          <button
            type="button"
            title="Đưa Heater về mặc định (initial)"
            onClick={() => {
              setSelectedPreset('initial');
              onApplyPreset('initial');
            }}
            className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-amber-300"
          >
            ↺ Flat
          </button>
          <button
            type="button"
            onClick={() => onToggleChannelFlag('mute')}
            aria-pressed={ch.mute}
            className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${ch.mute ? 'active-red' : ''}`}
          >
            MUTE
          </button>
          <button
            type="button"
            onClick={() => onToggleChannelFlag('solo')}
            aria-pressed={ch.solo}
            className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${ch.solo ? 'active-yellow' : ''}`}
          >
            SOLO
          </button>
        </div>
      </div>
    </div>
  );
};
