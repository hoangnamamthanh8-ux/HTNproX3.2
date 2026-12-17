import React, { useEffect, useRef } from 'react';
import { EqBandKey, MixerChannel } from '../../types/mixer';
import { evalPEQCurveDb } from '../../utils/dspMath';

interface ChEqViewProps {
  channel: MixerChannel;
  activeEqBand: EqBandKey;
  licenseActivated: boolean;
  onSelectEqBand: (band: EqBandKey) => void;
  onToggleEqOn: () => void;
  onSetEqModel: (model: 'WING' | 'VINTAGE') => void;
  onToggleHpf: () => void;
  onToggleLpf: () => void;
  onResetEqFlat: () => void;
  onUpdateBand: (band: EqBandKey, freq: number, gain: number) => void;
}

const BAND_META: { key: EqBandKey; label: string; color: string; bgCls: string }[] = [
  { key: 'low', label: 'LOW', color: '#ef4444', bgCls: 'text-rose-400' },
  { key: 'lomid', label: 'LO-MID', color: '#f59e0b', bgCls: 'text-amber-400' },
  { key: 'himid', label: 'HI-MID', color: '#22c55e', bgCls: 'text-emerald-400' },
  { key: 'high', label: 'HIGH', color: '#38bdf8', bgCls: 'text-sky-400' },
];

export const ChEqView: React.FC<ChEqViewProps> = ({
  channel: ch,
  activeEqBand,
  licenseActivated,
  onSelectEqBand,
  onToggleEqOn,
  onSetEqModel,
  onToggleHpf,
  onToggleLpf,
  onResetEqFlat,
  onUpdateBand,
}) => {
  const cvsRef = useRef<HTMLCanvasElement | null>(null);
  const dragBandRef = useRef<EqBandKey | null>(null);

  useEffect(() => {
    const cvs = cvsRef.current;
    if (!cvs) return;
    const draw = () => {
      const rect = cvs.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cvs.width = Math.floor(rect.width * dpr);
      cvs.height = Math.floor(rect.height * dpr);
      const ctx = cvs.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = rect.width;
      const h = rect.height;

      ctx.fillStyle = '#070a10';
      ctx.fillRect(0, 0, w, h);

      const xFromFreq = (f: number) => ((Math.log10(Math.max(20, Math.min(20000, f))) - Math.log10(20)) / 3) * w;
      const yFromDb = (db: number) => h * 0.5 - (db / 18) * (h * 0.4);

      [30, 50, 100, 250, 500, 1000, 2000, 5000, 10000].forEach((f) => {
        const x = xFromFreq(f);
        ctx.strokeStyle = 'rgba(148,163,184,0.12)';
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h - 14);
        ctx.stroke();
        ctx.fillStyle = '#64748b';
        ctx.font = '700 8px monospace';
        ctx.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x + 2, h - 4);
      });
      [-12, -6, 0, 6, 12].forEach((db) => {
        const y = yFromDb(db);
        ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.35)' : 'rgba(148,163,184,0.09)';
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      });

      ctx.beginPath();
      for (let px = 0; px <= w; px += 2) {
        const f = 20 * Math.pow(10, (px / w) * 3);
        const db = evalPEQCurveDb(f, {
          eqOn: ch.eqOn,
          eqModel: ch.eqModel,
          eqBands: ch.eqBands,
          hpfOn: ch.hpfOn,
          hpfFreq: ch.hpfFreq,
          lpfOn: ch.lpfOn,
          lpfFreq: ch.lpfFreq,
          fbeNotches: ch.fbeNotches,
          licenseActivated,
        });
        const y = yFromDb(db);
        if (px === 0) ctx.moveTo(px, y);
        else ctx.lineTo(px, y);
      }
      ctx.strokeStyle = ch.eqOn ? '#f59e0b' : '#64748b';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      BAND_META.forEach((m) => {
        const b = ch.eqBands[m.key];
        const x = xFromFreq(b.freq);
        const y = yFromDb(b.gain);
        const isAct = m.key === activeEqBand;
        ctx.beginPath();
        ctx.arc(x, y, isAct ? 7 : 5, 0, Math.PI * 2);
        ctx.fillStyle = m.color;
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = isAct ? 2 : 1;
        ctx.stroke();
      });
    };
    draw();
    let resizeRaf = 0;
    const ro = new ResizeObserver(() => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        draw();
      });
    });
    ro.observe(cvs);
    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
    };
  }, [ch, activeEqBand, licenseActivated]);

  const handlePointer = (e: React.PointerEvent<HTMLCanvasElement>, isDown: boolean) => {
    const cvs = cvsRef.current;
    if (!cvs) return;
    const rect = cvs.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    const freq = Math.max(25, Math.min(18000, 20 * Math.pow(10, (x / rect.width) * 3)));
    const gain = Math.max(-15, Math.min(15, ((rect.height * 0.5 - y) / (rect.height * 0.4)) * 18));

    if (isDown) {
      let best: EqBandKey = activeEqBand;
      let bestDist = 1e9;
      BAND_META.forEach((m) => {
        const b = ch.eqBands[m.key];
        const bx = ((Math.log10(b.freq) - Math.log10(20)) / 3) * rect.width;
        const by = rect.height * 0.5 - (b.gain / 18) * (rect.height * 0.4);
        const d = Math.hypot(bx - x, by - y);
        if (d < bestDist) {
          bestDist = d;
          best = m.key;
        }
      });
      dragBandRef.current = best;
      onSelectEqBand(best);
      e.currentTarget.setPointerCapture(e.pointerId);
      onUpdateBand(best, freq, gain);
    } else if (dragBandRef.current) {
      onUpdateBand(dragBandRef.current, freq, gain);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-1">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-extrabold text-amber-300 uppercase">
            {ch.code} {ch.name} • 4-Band Parametric EQ
          </span>
          <span className="text-[8px] font-mono-tech text-slate-400">
            Kéo trực tiếp các điểm EQ trên đồ thị
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onSetEqModel(ch.eqModel === 'WING' ? 'VINTAGE' : 'WING')}
            className="hw-btn px-2 py-0.5 rounded text-[8px] font-extrabold text-sky-300"
          >
            {ch.eqModel}
          </button>
          <button
            type="button"
            onClick={onToggleHpf}
            aria-pressed={ch.hpfOn}
            className={`hw-btn px-2 py-0.5 rounded text-[8px] font-extrabold ${ch.hpfOn ? 'active-blue' : ''}`}
          >
            LCUT {Math.round(ch.hpfFreq)}Hz
          </button>
          <button
            type="button"
            onClick={onToggleLpf}
            aria-pressed={ch.lpfOn}
            className={`hw-btn px-2 py-0.5 rounded text-[8px] font-extrabold ${ch.lpfOn ? 'active-blue' : ''}`}
          >
            HICUT
          </button>
          <button
            type="button"
            onClick={onToggleEqOn}
            aria-pressed={ch.eqOn}
            className={`hw-btn px-2 py-0.5 rounded text-[8px] font-extrabold ${ch.eqOn ? 'active-green' : ''}`}
          >
            {ch.eqOn ? 'EQ ON' : 'BYPASS'}
          </button>
          <button
            type="button"
            onClick={onResetEqFlat}
            className="hw-btn px-2 py-0.5 rounded text-[8px] font-bold"
          >
            FLAT
          </button>
        </div>
      </div>

      <canvas
        ref={cvsRef}
        data-testid="ch-eq-canvas"
        className="w-full flex-1 min-h-[120px] rounded border border-slate-800 cursor-crosshair"
        onPointerDown={(e) => handlePointer(e, true)}
        onPointerMove={(e) => handlePointer(e, false)}
        onPointerUp={() => {
          dragBandRef.current = null;
        }}
      />

      <div className="grid grid-cols-4 gap-1.5 shrink-0">
        {BAND_META.map((m) => {
          const b = ch.eqBands[m.key];
          const isAct = m.key === activeEqBand;
          return (
            <button
              key={m.key}
              type="button"
              onClick={() => onSelectEqBand(m.key)}
              className={`text-left rounded p-1.5 border cursor-pointer ${isAct ? 'bg-slate-800/80 border-amber-400' : 'bg-[#080c14] border-slate-800 hover:border-slate-600'}`}
            >
              <div className="flex items-center justify-between text-[8px] font-extrabold">
                <span className={m.bgCls}>{m.label}</span>
                <span className="font-mono-tech text-slate-300">
                  {b.freq >= 1000 ? `${(b.freq / 1000).toFixed(1)}kHz` : `${Math.round(b.freq)}Hz`}
                </span>
              </div>
              <div className="text-[10px] font-mono-tech font-extrabold text-white mt-0.5">
                {b.gain >= 0 ? '+' : ''}
                {b.gain.toFixed(1)} dB
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
