import React, { useEffect, useRef } from 'react';
import { GEQ_31_FREQS, MASTER_CH_ID } from '../../data/consolePresets';
import { GeqState, MixerChannel } from '../../types/mixer';
import { formatHzCompact } from '../../utils/dspMath';
import { audioEngine } from '../../audio/audioEngine';
import { MeterTickPayload } from './MetersHomeView';

interface EqRtaViewProps {
  channels: MixerChannel[];
  geq: GeqState;
  onUpdateGeq: (updater: (prev: GeqState) => GeqState) => void;
  onApplyGeqPreset: (preset: 'flat' | 'vocal' | 'bolero' | 'edm' | 'antifb') => void;
  onCopyAB: () => void;
  onAutoAlignSub: () => void;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

export const EqRtaView: React.FC<EqRtaViewProps> = ({
  channels,
  geq,
  onUpdateGeq,
  onApplyGeqPreset,
  onCopyAB,
  onAutoAlignSub,
  registerTick,
}) => {
  const rtaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const subPhaseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const subMagCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const peakHoldRef = useRef<number[]>(new Array(31).fill(0));
  const frozenSpectrumRef = useRef<number[]>(new Array(31).fill(0.1));
  const dragGeqRef = useRef(false);
  const geqRef = useRef(geq);
  geqRef.current = geq;

  const drawRtaGeq = () => {
    const cvs = rtaCanvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.floor(rect.width * dpr);
    const h = Math.floor(rect.height * dpr);
    if (cvs.width !== w || cvs.height !== h) {
      cvs.width = w;
      cvs.height = h;
    }
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cw = rect.width;
    const ch = rect.height;

    ctx.fillStyle = '#06090f';
    ctx.fillRect(0, 0, cw, ch);

    const g = geqRef.current;
    const bands = g.abSlot === 'B' ? g.bandsB : g.bandsA;
    const midY = ch * 0.48;

    [-12, -6, 0, 6, 12].forEach((db) => {
      const y = midY - (db / 15) * (ch * 0.38);
      ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.35)' : 'rgba(148,163,184,0.08)';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(cw, y);
      ctx.stroke();
    });

    const stepW = cw / 31;
    const analyser =
      g.rtaTap === 'pre' ? audioEngine.masterPreAnalyser : audioEngine.masterAnalyser;
    const fft = audioEngine.masterFft;
    if (analyser && audioEngine.isAudioRunning && !g.freeze) {
      analyser.getByteFrequencyData(fft);
    }
    const sr = audioEngine.sampleRate;

    for (let i = 0; i < 31; i++) {
      const freq = GEQ_31_FREQS[i];
      let norm = frozenSpectrumRef.current[i] || 0.08;
      if (!g.freeze && analyser && audioEngine.isAudioRunning) {
        const bin = Math.min(fft.length - 1, Math.max(1, Math.round((freq / (sr / 2)) * fft.length)));
        norm = fft[bin] / 255;
        frozenSpectrumRef.current[i] = norm;
      }
      if (g.peakHold) {
        peakHoldRef.current[i] = Math.max(norm, (peakHoldRef.current[i] || 0) * 0.99);
      } else {
        peakHoldRef.current[i] = norm;
      }

      const bx = i * stepW + 1;
      const bw = Math.max(3, stepW - 2);
      const rtaH = norm * (ch - 16) * 0.85;
      ctx.fillStyle = i === g.selectedBand ? 'rgba(250,204,21,0.35)' : 'rgba(56,189,248,0.24)';
      ctx.fillRect(bx, ch - 14 - rtaH, bw, rtaH);

      if (g.peakHold) {
        const py = ch - 14 - peakHoldRef.current[i] * (ch - 16) * 0.85;
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(bx, py, bw, 1.5);
      }

      ctx.fillStyle = i === g.selectedBand ? '#fde047' : '#94a3b8';
      ctx.font = '700 7px monospace';
      if (i % 2 === 0) ctx.fillText(formatHzCompact(freq), bx, ch - 3);
    }

    ctx.beginPath();
    bands.forEach((db, i) => {
      const x = i * stepW + stepW / 2;
      const y = midY - (db / 15) * (ch * 0.38);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = g.active ? '#f59e0b' : '#64748b';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    bands.forEach((db, i) => {
      const x = i * stepW + stepW / 2;
      const y = midY - (db / 15) * (ch * 0.38);
      ctx.beginPath();
      ctx.arc(x, y, i === g.selectedBand ? 4.5 : 2.8, 0, Math.PI * 2);
      ctx.fillStyle = i === g.selectedBand ? '#fde047' : '#fb923c';
      ctx.fill();
    });
  };

  const drawSubAlign = () => {
    const pCvs = subPhaseCanvasRef.current;
    const mCvs = subMagCanvasRef.current;
    const g = geqRef.current;
    if (pCvs) {
      const rect = pCvs.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        pCvs.width = Math.floor(rect.width * dpr);
        pCvs.height = Math.floor(rect.height * dpr);
        const ctx = pCvs.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = '#05080d';
          ctx.fillRect(0, 0, rect.width, rect.height);
          ctx.strokeStyle = 'rgba(148,163,184,0.22)';
          ctx.beginPath();
          ctx.moveTo(0, rect.height / 2);
          ctx.lineTo(rect.width, rect.height / 2);
          ctx.stroke();

          ctx.beginPath();
          for (let px = 0; px <= rect.width; px += 2) {
            const t = (px / rect.width) * Math.PI * 4;
            const y = rect.height / 2 - Math.sin(t) * (rect.height * 0.35);
            if (px === 0) ctx.moveTo(px, y);
            else ctx.lineTo(px, y);
          }
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.6;
          ctx.stroke();

          ctx.beginPath();
          const shift = (g.subAlign.delayMs / 10) * Math.PI + (g.subAlign.polInvert ? Math.PI : 0);
          for (let px = 0; px <= rect.width; px += 2) {
            const t = (px / rect.width) * Math.PI * 4 + shift;
            const y = rect.height / 2 - Math.sin(t) * (rect.height * 0.35);
            if (px === 0) ctx.moveTo(px, y);
            else ctx.lineTo(px, y);
          }
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      }
    }

    if (mCvs) {
      const rect = mCvs.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        mCvs.width = Math.floor(rect.width * dpr);
        mCvs.height = Math.floor(rect.height * dpr);
        const ctx = mCvs.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = '#05080d';
          ctx.fillRect(0, 0, rect.width, rect.height);
          ctx.beginPath();
          for (let px = 0; px <= rect.width; px += 2) {
            const f = 20 * Math.pow(20, px / rect.width);
            const sumDb =
              f < g.subAlign.lpfHz
                ? ((g.subAlign.corrPct - 50) / 50) * 4.5
                : -Math.min(18, Math.log2(f / g.subAlign.lpfHz) * 9);
            const y = rect.height * 0.45 - (sumDb / 15) * (rect.height * 0.35);
            if (px === 0) ctx.moveTo(px, y);
            else ctx.lineTo(px, y);
          }
          ctx.strokeStyle = '#10b981';
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
      }
    }
  };

  useEffect(() => {
    drawRtaGeq();
    drawSubAlign();
  }, [geq]);

  useEffect(() => {
    registerTick(() => {
      drawRtaGeq();
    });
    return () => registerTick(null);
  }, [registerTick]);

  const activeBands = geq.abSlot === 'B' ? geq.bandsB : geq.bandsA;
  const selBandFreq = GEQ_31_FREQS[geq.selectedBand] || 1000;
  const selBandVal = activeBands[geq.selectedBand] || 0;

  const setBandValue = (idx: number, val: number) => {
    const clamped = Math.max(-15, Math.min(15, Math.round(val * 2) / 2));
    onUpdateGeq((prev) => {
      const nextA = [...prev.bandsA];
      const nextB = [...prev.bandsB];
      if (prev.abSlot === 'B') nextB[idx] = clamped;
      else nextA[idx] = clamped;
      return { ...prev, selectedBand: idx, bandsA: nextA, bandsB: nextB };
    });
  };

  const handleRtaPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cvs = rtaCanvasRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width - 1, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    const idx = Math.max(0, Math.min(30, Math.floor((x / rect.width) * 31)));
    const midY = rect.height * 0.48;
    const db = ((midY - y) / (rect.height * 0.38)) * 15;
    setBandValue(idx, db);
  };

  const targetOptions = channels.filter((c) => c.isMaster || c.kind === 'grp' || c.kind === 'aux' || c.id <= 16);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 pb-1">
        <div className="flex items-center gap-1.5">
          <select
            aria-label="Target Bus GEQ"
            value={geq.targetId}
            onChange={(e) => onUpdateGeq((p) => ({ ...p, targetId: Number(e.target.value) || MASTER_CH_ID }))}
            className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[8.5px] font-bold text-amber-300"
          >
            {targetOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} {c.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onUpdateGeq((p) => ({ ...p, active: !p.active }))}
            aria-pressed={geq.active}
            className={`hw-btn px-2 py-0.5 rounded text-[8px] font-extrabold ${geq.active ? 'active-green' : ''}`}
          >
            GEQ {geq.active ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateGeq((p) => ({ ...p, rtaTap: p.rtaTap === 'pre' ? 'post' : 'pre' }))}
            className="hw-btn px-2 py-0.5 rounded text-[8px] font-extrabold text-sky-300"
          >
            RTA: {geq.rtaTap.toUpperCase()}
          </button>
          <button
            type="button"
            onClick={() => onUpdateGeq((p) => ({ ...p, abSlot: p.abSlot === 'A' ? 'B' : 'A' }))}
            className="hw-btn px-2 py-0.5 rounded text-[8px] font-extrabold text-amber-300"
          >
            SLOT {geq.abSlot}
          </button>
          <button type="button" onClick={onCopyAB} className="hw-btn px-1.5 py-0.5 rounded text-[8px]">
            A→B
          </button>
          <button
            type="button"
            onClick={() => onUpdateGeq((p) => ({ ...p, peakHold: !p.peakHold }))}
            aria-pressed={geq.peakHold}
            className={`hw-btn px-1.5 py-0.5 rounded text-[8px] ${geq.peakHold ? 'active-blue' : ''}`}
          >
            PEAK
          </button>
          <button
            type="button"
            onClick={() => onUpdateGeq((p) => ({ ...p, freeze: !p.freeze }))}
            aria-pressed={geq.freeze}
            className={`hw-btn px-1.5 py-0.5 rounded text-[8px] ${geq.freeze ? 'active-yellow' : ''}`}
          >
            FREEZE
          </button>
        </div>

        <div className="flex items-center gap-1">
          {(['flat', 'vocal', 'bolero', 'edm', 'antifb'] as const).map((pr) => (
            <button
              key={pr}
              type="button"
              onClick={() => onApplyGeqPreset(pr)}
              className="hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-bold uppercase"
            >
              {pr}
            </button>
          ))}
        </div>
      </div>

      {/* Main RTA-Q + Sub-Align Grid */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-4 gap-1.5">
        <div className="lg:col-span-3 flex flex-col min-h-0 gap-1">
          <canvas
            ref={rtaCanvasRef}
            data-testid="eqrta-canvas"
            className="w-full flex-1 min-h-[120px] rounded border border-slate-800 cursor-crosshair"
            onPointerDown={(e) => {
              dragGeqRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              handleRtaPointer(e);
            }}
            onPointerMove={(e) => {
              if (dragGeqRef.current) handleRtaPointer(e);
            }}
            onPointerUp={() => {
              dragGeqRef.current = false;
            }}
          />

          <div className="grid grid-cols-3 gap-2 bg-[#080c14] border border-slate-800 rounded p-1.5 text-[8px]">
            <label className="flex flex-col gap-0.5">
              <span className="font-mono-tech text-amber-300 font-bold">
                Band {formatHzCompact(selBandFreq)}Hz: {selBandVal >= 0 ? '+' : ''}
                {selBandVal.toFixed(1)}dB
              </span>
              <input
                type="range"
                min={-15}
                max={15}
                step={0.5}
                value={selBandVal}
                onChange={(e) => setBandValue(geq.selectedBand, Number(e.target.value))}
                className="accent-amber-400"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="flex items-center justify-between font-mono-tech text-sky-300 font-bold">
                <span>HPF {geq.hpfFreq}Hz</span>
                <button
                  type="button"
                  onClick={() => onUpdateGeq((p) => ({ ...p, hpfOn: !p.hpfOn }))}
                  className={`px-1 rounded text-[7px] ${geq.hpfOn ? 'bg-sky-500 text-black font-extrabold' : 'bg-slate-800 text-slate-400'}`}
                >
                  {geq.hpfOn ? 'ON' : 'OFF'}
                </button>
              </span>
              <input
                type="range"
                min={20}
                max={160}
                value={geq.hpfFreq}
                onChange={(e) => onUpdateGeq((p) => ({ ...p, hpfFreq: Number(e.target.value) }))}
                className="accent-sky-400"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="flex items-center justify-between font-mono-tech text-emerald-300 font-bold">
                <span>LPF {formatHzCompact(geq.lpfFreq)}Hz</span>
                <button
                  type="button"
                  onClick={() => onUpdateGeq((p) => ({ ...p, lpfOn: !p.lpfOn }))}
                  className={`px-1 rounded text-[7px] ${geq.lpfOn ? 'bg-emerald-500 text-black font-extrabold' : 'bg-slate-800 text-slate-400'}`}
                >
                  {geq.lpfOn ? 'ON' : 'OFF'}
                </button>
              </span>
              <input
                type="range"
                min={8000}
                max={20000}
                step={250}
                value={geq.lpfFreq}
                onChange={(e) => onUpdateGeq((p) => ({ ...p, lpfFreq: Number(e.target.value) }))}
                className="accent-emerald-400"
              />
            </label>
          </div>
        </div>

        {/* Sub-Align Panel */}
        <div className="bg-[#080c14] border border-slate-800 rounded p-1.5 flex flex-col justify-between gap-1">
          <div className="flex items-center justify-between border-b border-slate-800 pb-0.5">
            <span className="text-[8.5px] font-extrabold text-emerald-300 uppercase">
              Sub-Align Phase
            </span>
            <span className="text-[8px] font-mono-tech font-bold text-amber-300">
              {geq.subAlign.corrPct}% CORR
            </span>
          </div>
          <canvas ref={subPhaseCanvasRef} className="w-full h-12 rounded border border-slate-800" />
          <canvas ref={subMagCanvasRef} className="w-full h-10 rounded border border-slate-800" />
          <label className="text-[7.5px] font-mono-tech text-sky-300 flex flex-col">
            <span>Sub Delay: {geq.subAlign.delayMs.toFixed(1)} ms</span>
            <input
              type="range"
              min={0}
              max={20}
              step={0.1}
              value={geq.subAlign.delayMs}
              onChange={(e) =>
                onUpdateGeq((p) => ({
                  ...p,
                  subAlign: { ...p.subAlign, delayMs: Number(e.target.value) },
                }))
              }
              className="accent-sky-400"
            />
          </label>
          <label className="text-[7.5px] font-mono-tech text-amber-300 flex flex-col">
            <span>XO LPF: {geq.subAlign.lpfHz} Hz</span>
            <input
              type="range"
              min={60}
              max={160}
              value={geq.subAlign.lpfHz}
              onChange={(e) =>
                onUpdateGeq((p) => ({
                  ...p,
                  subAlign: { ...p.subAlign, lpfHz: Number(e.target.value) },
                }))
              }
              className="accent-amber-400"
            />
          </label>
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() =>
                onUpdateGeq((p) => ({
                  ...p,
                  subAlign: { ...p.subAlign, polInvert: !p.subAlign.polInvert },
                }))
              }
              aria-pressed={geq.subAlign.polInvert}
              className={`hw-btn py-0.5 rounded text-[7.5px] font-extrabold ${geq.subAlign.polInvert ? 'active-red' : ''}`}
            >
              {geq.subAlign.polInvert ? 'Ø 180°' : 'Ø 0°'}
            </button>
            <button
              type="button"
              onClick={onAutoAlignSub}
              className="hw-btn py-0.5 rounded text-[7.5px] font-extrabold active-green"
            >
              AUTO ALIGN
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
