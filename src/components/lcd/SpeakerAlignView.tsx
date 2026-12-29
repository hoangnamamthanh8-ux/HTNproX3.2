import React, { useEffect, useMemo, useRef, useState } from 'react';
import { audioEngine } from '../../audio/audioEngine';
import { MATRIX_BUS_IDS } from '../../data/consolePresets';
import { MatrixBusId, MatrixMr32State, MatrixOutputBus } from '../../types/mixer';

export interface SpeakerAlignViewProps {
  matrixMr32: MatrixMr32State;
  onUpdateMatrixBus: (
    busId: MatrixBusId,
    updater: (bus: MatrixOutputBus) => Partial<MatrixOutputBus>,
  ) => void;
}

const calcSumDb = (phaseDiffDeg: number): number => {
  const rad = (phaseDiffDeg * Math.PI) / 180;
  // Vector sum magnitude of two equal-level signals |1 + e^(j*phi)|
  const mag = Math.sqrt(2 + 2 * Math.cos(rad));
  if (mag < 0.001) return -36;
  return Math.max(-36, 20 * Math.log10(mag));
};

const normPhase180 = (deg: number): number => {
  const r = ((deg % 360) + 360) % 360;
  return r > 180 ? r - 360 : r;
};

export const SpeakerAlignView: React.FC<SpeakerAlignViewProps> = ({
  matrixMr32,
  onUpdateMatrixBus,
}) => {
  const cvsRef = useRef<HTMLCanvasElement | null>(null);
  const [refBusId, setRefBusId] = useState<MatrixBusId>(1);
  const [targetBusId, setTargetBusId] = useState<MatrixBusId>(3);
  const [crossFreqHz, setCrossFreqHz] = useState<number>(95);
  const [delayMs, setDelayMs] = useState<number>(() => matrixMr32.buses[3]?.delayMs ?? 0);
  const [invertPolarity, setInvertPolarity] = useState<boolean>(() => Boolean(matrixMr32.buses[3]?.polarity));
  const [measureSource, setMeasureSource] = useState<'MIC' | 'CH1' | 'CH2' | 'MASTER'>('MIC');
  const [measuring, setMeasuring] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string>(
    'Chọn cặp loa FULL/SUB → chỉnh Delay & Cực (Ø) hoặc bấm Đo Xung để tự động gợi ý độ trễ.',
  );
  const [impulseTrace, setImpulseTrace] = useState<number[]>([]);
  const [lastCoherence, setLastCoherence] = useState<number | null>(null);
  const [appliedFlash, setAppliedFlash] = useState<boolean>(false);

  const refBus = matrixMr32.buses[refBusId];
  const targetBus = matrixMr32.buses[targetBusId];

  useEffect(() => {
    const b = matrixMr32.buses[targetBusId];
    if (b) {
      setDelayMs(b.delayMs ?? 0);
      setInvertPolarity(Boolean(b.polarity));
    }
  }, [targetBusId]);

  const refDelay = refBus?.delayMs ?? 0;
  const effectiveDiffMs = delayMs - refDelay;
  const effectivePolDiff = invertPolarity !== Boolean(refBus?.polarity);

  const alignStats = useMemo(() => {
    const deg = normPhase180((effectiveDiffMs / 1000) * crossFreqHz * 360 + (effectivePolDiff ? 180 : 0));
    const sumDb = calcSumDb(deg);
    const distM = effectiveDiffMs * 0.343;
    const status: 'LOCKED' | 'WARN' | 'CANCEL' =
      Math.abs(deg) <= 40 ? 'LOCKED' : Math.abs(deg) <= 105 ? 'WARN' : 'CANCEL';
    return { deg, sumDb, distM, status };
  }, [effectiveDiffMs, crossFreqHz, effectivePolDiff]);

  useEffect(() => {
    const cvs = cvsRef.current;
    if (!cvs) return;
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

    ctx.fillStyle = '#05080f';
    ctx.fillRect(0, 0, w, h);

    const minF = 30;
    const maxF = 400;
    const xOf = (f: number) =>
      ((Math.log10(f) - Math.log10(minF)) / (Math.log10(maxF) - Math.log10(minF))) * w;
    const ySumOf = (db: number) => {
      // map +8..-24 dB into top 68% of canvas
      const top = 12;
      const plotH = h * 0.62;
      const norm = (8 - Math.max(-24, Math.min(8, db))) / 32;
      return top + norm * plotH;
    };

    // Grid frequency lines
    [40, 60, 80, 100, 125, 160, 200, 300].forEach((f) => {
      const x = xOf(f);
      ctx.strokeStyle = f === crossFreqHz ? 'rgba(250,204,21,0.55)' : 'rgba(148,163,184,0.12)';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h - 14);
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.font = '700 8px monospace';
      ctx.fillText(`${f}`, x + 2, h - 4);
    });

    // Horizontal dB lines
    [6, 0, -6, -12, -18].forEach((db) => {
      const y = ySumOf(db);
      ctx.strokeStyle = db === 0 ? 'rgba(148,163,184,0.3)' : 'rgba(148,163,184,0.09)';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      ctx.fillStyle = db === 6 ? '#34d399' : '#64748b';
      ctx.font = '700 7.5px monospace';
      ctx.fillText(`${db > 0 ? '+' : ''}${db}dB`, 4, y - 2);
    });

    // Crossover highlight line
    const cx = xOf(crossFreqHz);
    ctx.strokeStyle = 'rgba(250,204,21,0.85)';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, h - 14);
    ctx.stroke();
    ctx.setLineDash([]);

    // Sum Magnitude curve across 30..400Hz (weighted around crossover)
    ctx.beginPath();
    for (let px = 0; px <= w; px += 2) {
      const f = minF * Math.pow(10, (px / w) * (Math.log10(maxF) - Math.log10(minF)));
      const deg = normPhase180((effectiveDiffMs / 1000) * f * 360 + (effectivePolDiff ? 180 : 0));
      const sumDb = calcSumDb(deg);
      const y = ySumOf(sumDb);
      if (px === 0) ctx.moveTo(px, y);
      else ctx.lineTo(px, y);
    }
    ctx.strokeStyle =
      alignStats.status === 'LOCKED'
        ? '#34d399'
        : alignStats.status === 'WARN'
          ? '#fbbf24'
          : '#fb7185';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Crossover marker dot
    const cy = ySumOf(alignStats.sumDb);
    ctx.fillStyle =
      alignStats.status === 'LOCKED'
        ? '#34d399'
        : alignStats.status === 'WARN'
          ? '#fbbf24'
          : '#fb7185';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 9px monospace';
    ctx.fillText(
      `XO ${crossFreqHz}Hz: ${alignStats.sumDb > 0 ? '+' : ''}${alignStats.sumDb.toFixed(1)}dB (${alignStats.deg.toFixed(0)}°)`,
      Math.min(w - 155, Math.max(8, cx + 8)),
      Math.max(14, cy - 6),
    );

    // Optional real measured Impulse Trace in lower strip
    if (impulseTrace.length > 0) {
      const baseLine = h - 18;
      const traceH = h * 0.22;
      ctx.strokeStyle = 'rgba(56,189,248,0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      impulseTrace.forEach((v, idx) => {
        const x = (idx / Math.max(1, impulseTrace.length - 1)) * w;
        const y = baseLine - v * traceH;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 7.5px monospace';
      ctx.fillText('IMPULSE RESPONSE (MEASURED)', 6, baseLine - traceH - 3);
    }
  }, [effectiveDiffMs, effectivePolDiff, crossFreqHz, alignStats, impulseTrace]);

  const handleMeasure = async () => {
    setMeasuring(true);
    setStatusMsg('Đang phát xung Chirp & phân tích đáp ứng pha...');
    const res = await audioEngine.measureSpeakerAlignment({
      crossFreqHz,
      useMic: measureSource === 'MIC',
      chId: measureSource === 'CH1' ? 1 : measureSource === 'CH2' ? 2 : undefined,
    });
    setMeasuring(false);
    setStatusMsg(res.message);
    if (res.ok) {
      setDelayMs(Math.max(0, Math.min(50, Math.round((refDelay + res.delayMs) * 10) / 10)));
      setInvertPolarity(res.invertPolarity);
      setImpulseTrace(res.impulseTrace);
      setLastCoherence(res.coherencePct);
    }
  };

  const handleApplyToMatrix = () => {
    onUpdateMatrixBus(targetBusId, () => ({
      delayMs: Math.round(delayMs * 10) / 10,
      polarity: invertPolarity,
    }));
    setAppliedFlash(true);
    setStatusMsg(
      `Đã áp dụng sang ${targetBus?.name ?? `MTX ${targetBusId}`}: Delay ${delayMs.toFixed(1)} ms · Cực ${invertPolarity ? '180° Ø' : '0°'}.`,
    );
    window.setTimeout(() => setAppliedFlash(false), 1200);
  };

  const handleAutoOptimal = () => {
    // Flip polarity if currently cancelling, and round delay offset to nearest 0° lock
    if (Math.abs(alignStats.deg) > 90) {
      setInvertPolarity((v) => !v);
    } else {
      setDelayMs(Math.max(0, Math.min(50, refDelay)));
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-y-auto">
      {/* Top Status & Quick Readout Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 shrink-0">
        <div className="rounded border border-slate-800 bg-[#070b14] px-2 py-1">
          <div className="text-[6.5px] font-mono-tech text-slate-400">LỆCH PHA @ {crossFreqHz}Hz</div>
          <div
            className={`text-xs font-mono-tech font-extrabold tabular-nums ${
              alignStats.status === 'LOCKED'
                ? 'text-emerald-300'
                : alignStats.status === 'WARN'
                  ? 'text-amber-300'
                  : 'text-rose-400'
            }`}
          >
            {alignStats.deg > 0 ? `+${alignStats.deg.toFixed(0)}°` : `${alignStats.deg.toFixed(0)}°`}
          </div>
        </div>
        <div className="rounded border border-slate-800 bg-[#070b14] px-2 py-1">
          <div className="text-[6.5px] font-mono-tech text-slate-400">TỔNG BIÊN ĐỘ (SUM)</div>
          <div
            className={`text-xs font-mono-tech font-extrabold tabular-nums ${
              alignStats.sumDb >= 4 ? 'text-emerald-300' : alignStats.sumDb >= 0 ? 'text-amber-300' : 'text-rose-400'
            }`}
          >
            {alignStats.sumDb >= 0 ? '+' : ''}
            {alignStats.sumDb.toFixed(1)} dB
          </div>
        </div>
        <div className="rounded border border-slate-800 bg-[#070b14] px-2 py-1">
          <div className="text-[6.5px] font-mono-tech text-slate-400">CHÊNH KHOẢNG CÁCH</div>
          <div className="text-xs font-mono-tech font-extrabold text-sky-300 tabular-nums">
            {effectiveDiffMs >= 0 ? '+' : ''}
            {effectiveDiffMs.toFixed(1)} ms <span className="text-[8px] text-slate-400">({alignStats.distM.toFixed(2)}m)</span>
          </div>
        </div>
        <div className="rounded border border-slate-800 bg-[#070b14] px-2 py-1 flex items-center justify-between">
          <div>
            <div className="text-[6.5px] font-mono-tech text-slate-400">TRẠNG THÁI</div>
            <div
              className={`text-[10px] font-extrabold ${
                alignStats.status === 'LOCKED'
                  ? 'text-emerald-300'
                  : alignStats.status === 'WARN'
                    ? 'text-amber-300'
                    : 'text-rose-400'
              }`}
            >
              {alignStats.status === 'LOCKED'
                ? 'ĐỒNG PHA ✓'
                : alignStats.status === 'WARN'
                  ? 'CẦN CÂN THÊM'
                  : 'NGƯỢC PHA!'}
            </div>
          </div>
          {lastCoherence !== null && (
            <span className="text-[7px] font-mono-tech px-1 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-500/40">
              COH {lastCoherence}%
            </span>
          )}
        </div>
      </div>

      {/* Phase & Summation Canvas */}
      <canvas
        ref={cvsRef}
        className="w-full flex-1 min-h-[140px] rounded border border-slate-800"
      />

      {/* Alignment Controls */}
      <div className="rounded-lg border border-sky-500/35 bg-[#090f1b] p-2 flex flex-col gap-1.5 shrink-0">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[7px] font-mono-tech">
          <label className="flex flex-col gap-0.5">
            <span className="text-slate-400 font-bold">LOA CHUẨN (REF)</span>
            <select
              value={refBusId}
              onChange={(e) => setRefBusId(Number(e.target.value) as MatrixBusId)}
              className="bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[8px] text-white"
            >
              {MATRIX_BUS_IDS.map((id) => (
                <option key={id} value={id}>
                  MTX{id} {matrixMr32.buses[id]?.name ?? ''} ({(matrixMr32.buses[id]?.delayMs ?? 0).toFixed(1)}ms)
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="text-amber-300 font-bold">LOA CẦN CÂN (SUB/DELAY)</span>
            <select
              value={targetBusId}
              onChange={(e) => setTargetBusId(Number(e.target.value) as MatrixBusId)}
              className="bg-slate-950 border border-amber-500/50 rounded px-1.5 py-1 text-[8px] text-amber-100"
            >
              {MATRIX_BUS_IDS.map((id) => (
                <option key={id} value={id}>
                  MTX{id} {matrixMr32.buses[id]?.name ?? ''}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="text-sky-300 font-bold flex justify-between">
              <span>CROSSOVER</span>
              <span className="text-white">{crossFreqHz} Hz</span>
            </span>
            <input
              type="range"
              min={60}
              max={200}
              step={5}
              value={crossFreqHz}
              onChange={(e) => setCrossFreqHz(Number(e.target.value))}
              className="w-full h-1.5 accent-sky-400 cursor-pointer"
            />
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="text-emerald-300 font-bold flex justify-between">
              <span>DELAY MTX{targetBusId}</span>
              <span className="text-white">{delayMs.toFixed(1)} ms</span>
            </span>
            <input
              type="range"
              min={0}
              max={50}
              step={0.1}
              value={delayMs}
              onChange={(e) => setDelayMs(Number(e.target.value))}
              className="w-full h-1.5 accent-emerald-400 cursor-pointer"
            />
          </label>
        </div>

        {/* Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-slate-800/80">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setInvertPolarity((v) => !v)}
              aria-pressed={invertPolarity}
              className={`hw-btn px-2 py-1 rounded text-[7.5px] font-extrabold cursor-pointer ${
                invertPolarity ? 'active-red' : 'text-slate-200'
              }`}
            >
              CỰC Ø {invertPolarity ? '180° (ĐẢO)' : '0° (THUẬN)'}
            </button>
            <button
              type="button"
              onClick={handleAutoOptimal}
              className="hw-btn px-2 py-1 rounded text-[7.5px] font-extrabold text-amber-300 cursor-pointer"
            >
              ⚡ Tự cân nhanh
            </button>
            <select
              value={measureSource}
              onChange={(e) => setMeasureSource(e.target.value as 'MIC' | 'CH1' | 'CH2' | 'MASTER')}
              className="bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[7.5px] text-cyan-200"
            >
              <option value="MIC">Nguồn đo: Micro USB/Line</option>
              <option value="CH1">Nguồn đo: Kênh CH01</option>
              <option value="CH2">Nguồn đo: Kênh CH02</option>
              <option value="MASTER">Nguồn đo: Master L/R</option>
            </select>
            <button
              type="button"
              disabled={measuring}
              onClick={handleMeasure}
              className="hw-btn px-2.5 py-1 rounded text-[7.5px] font-extrabold text-cyan-200 border-cyan-500/50 cursor-pointer disabled:opacity-50"
            >
              {measuring ? '⏳ Đang đo...' : '📡 Đo xung (Chirp)'}
            </button>
          </div>

          <button
            type="button"
            onClick={handleApplyToMatrix}
            className={`hw-btn px-3 py-1 rounded text-[7.5px] font-extrabold cursor-pointer ${
              appliedFlash ? 'active-green' : 'active-blue'
            }`}
          >
            {appliedFlash ? '✓ ĐÃ ÁP DỤNG!' : `ÁP DỤNG → MTX${targetBusId}`}
          </button>
        </div>

        <div className="text-[7px] font-mono-tech text-slate-400 truncate">{statusMsg}</div>
      </div>
    </div>
  );
};
