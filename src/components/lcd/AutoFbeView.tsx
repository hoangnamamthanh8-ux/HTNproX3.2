import React, { useEffect, useRef } from 'react';
import { MixerChannel } from '../../types/mixer';
import { formatHzCompact } from '../../utils/dspMath';
import { audioEngine } from '../../audio/audioEngine';
import { MeterTickPayload } from './MetersHomeView';

interface AutoFbeViewProps {
  channel: MixerChannel;
  autoFbeActive: boolean;
  vocalActivityDetected: boolean;
  onToggleAutoFbe: () => void;
  onScanChannel: (chId: number) => void;
  onScanVocalBank: () => void;
  onClearNotches: (chId: number) => void;
  onToggleNotch: (chId: number, idx: number) => void;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

export const AutoFbeView: React.FC<AutoFbeViewProps> = ({
  channel: ch,
  autoFbeActive,
  vocalActivityDetected,
  onToggleAutoFbe,
  onScanChannel,
  onScanVocalBank,
  onClearNotches,
  onToggleNotch,
  registerTick,
}) => {
  const cvsRef = useRef<HTMLCanvasElement | null>(null);
  const chRef = useRef(ch);
  chRef.current = ch;

  const drawFbe = () => {
    const cvs = cvsRef.current;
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
    const chH = rect.height;

    ctx.fillStyle = '#06090f';
    ctx.fillRect(0, 0, cw, chH);

    const curCh = chRef.current;
    const xFromFreq = (f: number) => ((Math.log10(Math.max(20, Math.min(20000, f))) - Math.log10(20)) / 3) * cw;
    const midY = chH * 0.42;

    ctx.strokeStyle = 'rgba(148,163,184,0.22)';
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(cw, midY);
    ctx.stroke();

    // Pre-FBE FFT spectrum bars
    const chain = audioEngine.chains.get(curCh.id);
    if (chain && audioEngine.isAudioRunning) {
      chain.analyser.getByteFrequencyData(chain.fftData);
      const count = 48;
      const bw = cw / count;
      for (let i = 0; i < count; i++) {
        const bin = Math.min(chain.fftData.length - 1, Math.floor((i / count) * chain.fftData.length * 0.8));
        const val = chain.fftData[bin] / 255;
        const bh = val * (chH - 14) * 0.8;
        ctx.fillStyle = 'rgba(249,115,22,0.28)';
        ctx.fillRect(i * bw + 1, chH - 12 - bh, Math.max(2, bw - 2), bh);
      }
    }

    // Notch response curve
    ctx.beginPath();
    for (let px = 0; px <= cw; px += 2) {
      const f = 20 * Math.pow(10, (px / cw) * 3);
      let db = 0;
      curCh.fbeNotches
        .filter((n) => n.active)
        .forEach((n) => {
          const oct = Math.log2(f / Math.max(20, n.freq));
          db += n.gain * Math.exp(-oct * oct * 36);
        });
      const y = midY - (db / 16) * (chH * 0.48);
      if (px === 0) ctx.moveTo(px, y);
      else ctx.lineTo(px, y);
    }
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Notch points
    curCh.fbeNotches.forEach((n, idx) => {
      const x = xFromFreq(n.freq);
      const y = midY - (n.gain / 16) * (chH * 0.48);
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = n.active ? '#ef4444' : '#475569';
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.font = '800 8px monospace';
      ctx.fillText(`N${idx + 1}:${formatHzCompact(n.freq)}`, Math.min(cw - 42, x + 5), y + 3);
    });
  };

  useEffect(() => {
    drawFbe();
  }, [ch.fbeNotches, autoFbeActive]);

  useEffect(() => {
    registerTick(() => {
      drawFbe();
    });
    return () => registerTick(null);
  }, [registerTick]);

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-1">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-extrabold text-orange-300 uppercase">
            AUTO FBE • CHỐNG HÚ ĐỘNG ({ch.code} {ch.name})
          </span>
          <span
            className={`px-1.5 py-0.5 rounded text-[7.5px] font-extrabold ${vocalActivityDetected ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}
          >
            {vocalActivityDetected ? 'VOCAL ACTIVE (SAFE HOLD)' : 'IDLE / SCAN READY'}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleAutoFbe}
            aria-pressed={autoFbeActive}
            className={`hw-btn px-2 py-0.5 rounded text-[8px] font-extrabold ${autoFbeActive ? 'active-orange' : ''}`}
          >
            {autoFbeActive ? '🛡 AUTO FBE ON' : '🛡 AUTO FBE OFF'}
          </button>
          <button
            type="button"
            onClick={() => onScanChannel(ch.id)}
            className="hw-btn px-2 py-0.5 rounded text-[8px] font-extrabold text-amber-300"
          >
            Quét 1 Kênh
          </button>
          <button
            type="button"
            onClick={onScanVocalBank}
            className="hw-btn px-2 py-0.5 rounded text-[8px] font-extrabold text-sky-300"
          >
            Quét CH1–8
          </button>
          <button
            type="button"
            onClick={() => onClearNotches(ch.id)}
            className="hw-btn px-2 py-0.5 rounded text-[8px] font-bold text-rose-300"
          >
            Xả Notch
          </button>
        </div>
      </div>

      <canvas
        ref={cvsRef}
        data-testid="autofbe-canvas"
        className="w-full flex-1 min-h-[115px] rounded border border-slate-800"
      />

      <div className="grid grid-cols-4 sm:grid-cols-8 gap-1 shrink-0">
        {Array.from({ length: 8 }, (_, idx) => {
          const n = ch.fbeNotches[idx];
          return (
            <button
              key={idx}
              type="button"
              disabled={!n}
              onClick={() => n && onToggleNotch(ch.id, idx)}
              className={`rounded border p-1 text-left ${n ? (n.active ? 'bg-rose-950/50 border-rose-500/70' : 'bg-slate-900 border-slate-700 opacity-60') : 'bg-black/50 border-slate-800/70 opacity-45'}`}
            >
              <div className="text-[7px] font-mono-tech text-slate-400">NOTCH {idx + 1}</div>
              <div className="text-[8.5px] font-mono-tech font-extrabold text-white">
                {n ? `${formatHzCompact(n.freq)}Hz` : '—'}
              </div>
              <div className="text-[7px] font-mono-tech text-amber-300">
                {n ? `${n.gain.toFixed(1)}dB` : 'EMPTY'}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
