import React, { useEffect, useState } from 'react';
import { audioEngine } from '../../audio/audioEngine';
import { MixerChannel } from '../../types/mixer';

export interface DynEqDeEsserStripProps {
  channel: MixerChannel;
  onUpdateChannel: (chId: number, patch: Partial<MixerChannel>) => void;
  defaultExpanded?: boolean;
  compact?: boolean;
}

const fmtHz = (hz: number) => (hz >= 1000 ? `${(hz / 1000).toFixed(1)}kHz` : `${Math.round(hz)}Hz`);

export const DynEqDeEsserStrip: React.FC<DynEqDeEsserStripProps> = ({
  channel: ch,
  onUpdateChannel,
  defaultExpanded = false,
  compact = false,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [gr, setGr] = useState<{ dynEqGrDb: number; deEsserGrDb: number }>({
    dynEqGrDb: 0,
    deEsserGrDb: 0,
  });

  const dynOn = Boolean(ch.dynEqOn);
  const dynFreq = ch.dynEqFreq ?? 2800;
  const dynThresh = ch.dynEqThreshDb ?? -24;
  const dynMaxCut = ch.dynEqMaxCutDb ?? -9;

  const deOn = Boolean(ch.deEsserOn);
  const deFreq = ch.deEsserFreq ?? 6800;
  const deThresh = ch.deEsserThreshDb ?? -26;
  const deMaxCut = ch.deEsserMaxCutDb ?? -10;

  useEffect(() => {
    if (!dynOn && !deOn) {
      setGr({ dynEqGrDb: 0, deEsserGrDb: 0 });
      return;
    }
    const id = window.setInterval(() => {
      setGr(audioEngine.getChannelDynTelemetry(ch.id));
    }, 100);
    return () => window.clearInterval(id);
  }, [ch.id, dynOn, deOn]);

  const dynGrPct = Math.min(100, (Math.abs(gr.dynEqGrDb) / Math.max(1, Math.abs(dynMaxCut))) * 100);
  const deGrPct = Math.min(100, (Math.abs(gr.deEsserGrDb) / Math.max(1, Math.abs(deMaxCut))) * 100);

  const applyPreset = (preset: 'vocal' | 'mc' | 'harsh') => {
    if (preset === 'vocal') {
      onUpdateChannel(ch.id, {
        dynEqOn: true,
        dynEqFreq: 2800,
        dynEqQ: 2.2,
        dynEqThreshDb: -24,
        dynEqMaxCutDb: -8,
        deEsserOn: true,
        deEsserFreq: 6800,
        deEsserThreshDb: -26,
        deEsserMaxCutDb: -9,
      });
    } else if (preset === 'mc') {
      onUpdateChannel(ch.id, {
        dynEqOn: true,
        dynEqFreq: 420,
        dynEqQ: 1.8,
        dynEqThreshDb: -26,
        dynEqMaxCutDb: -7,
        deEsserOn: true,
        deEsserFreq: 6200,
        deEsserThreshDb: -28,
        deEsserMaxCutDb: -11,
      });
    } else {
      onUpdateChannel(ch.id, {
        dynEqOn: true,
        dynEqFreq: 3400,
        dynEqQ: 3.0,
        dynEqThreshDb: -22,
        dynEqMaxCutDb: -10,
        deEsserOn: true,
        deEsserFreq: 7600,
        deEsserThreshDb: -25,
        deEsserMaxCutDb: -8,
      });
    }
    setExpanded(true);
  };

  return (
    <div
      className={`rounded-lg border border-fuchsia-500/35 bg-[#0c0d18] ${
        compact ? 'p-1.5' : 'p-2'
      } flex flex-col gap-1.5 shrink-0`}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="px-1.5 py-0.5 rounded bg-fuchsia-600/30 border border-fuchsia-400/60 text-[7px] font-extrabold text-fuchsia-200 tracking-wide">
            DYN EQ &amp; DE-ESSER
          </span>
          <button
            type="button"
            onClick={() => onUpdateChannel(ch.id, { dynEqOn: !dynOn })}
            aria-pressed={dynOn}
            className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold cursor-pointer ${
              dynOn ? 'active-green' : 'text-slate-400'
            }`}
          >
            DYN {dynOn ? `ON · ${fmtHz(dynFreq)}` : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => onUpdateChannel(ch.id, { deEsserOn: !deOn })}
            aria-pressed={deOn}
            className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold cursor-pointer ${
              deOn ? 'active-yellow' : 'text-slate-400'
            }`}
          >
            DE-ESS {deOn ? `ON · ${fmtHz(deFreq)}` : 'OFF'}
          </button>
          {(dynOn || deOn) && (
            <span className="text-[7px] font-mono-tech text-fuchsia-300 tabular-nums">
              GR: {gr.dynEqGrDb.toFixed(1)} / {gr.deEsserGrDb.toFixed(1)} dB
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => applyPreset('vocal')}
            className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-emerald-300 cursor-pointer"
          >
            Vocal Mượt
          </button>
          <button
            type="button"
            onClick={() => applyPreset('mc')}
            className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-sky-300 cursor-pointer"
          >
            Cắt Xì MC
          </button>
          <button
            type="button"
            onClick={() => applyPreset('harsh')}
            className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-amber-300 cursor-pointer"
          >
            Chống Chói
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-fuchsia-200 cursor-pointer"
          >
            {expanded ? '▴' : '▾'}
          </button>
        </div>
      </div>

      {/* Expandable Controls */}
      {expanded && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-slate-800/80">
          {/* Dynamic EQ Panel */}
          <div className="rounded bg-black/45 border border-fuchsia-500/25 p-1.5 flex flex-col gap-1">
            <div className="flex items-center justify-between text-[7px] font-mono-tech">
              <span className="font-extrabold text-fuchsia-300">DYNAMIC EQ (NÉN DẢI TẦN)</span>
              <span className="text-white font-bold tabular-nums">{gr.dynEqGrDb.toFixed(1)} dB</span>
            </div>
            <div className="w-full h-1.5 rounded bg-slate-900 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-fuchsia-400 to-rose-500 transition-[width] duration-75"
                style={{ width: `${dynOn ? dynGrPct : 0}%` }}
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-[6.5px] font-mono-tech">
              <label className="flex flex-col gap-0.5">
                <span className="text-slate-400 flex justify-between">
                  <span>TẦN SỐ</span>
                  <span className="text-white">{fmtHz(dynFreq)}</span>
                </span>
                <input
                  type="range"
                  min={200}
                  max={8000}
                  step={50}
                  value={dynFreq}
                  onChange={(e) => onUpdateChannel(ch.id, { dynEqOn: true, dynEqFreq: Number(e.target.value) })}
                  className="w-full h-1.5 accent-fuchsia-400 cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-slate-400 flex justify-between">
                  <span>NGƯỠNG</span>
                  <span className="text-white">{dynThresh}dB</span>
                </span>
                <input
                  type="range"
                  min={-45}
                  max={-6}
                  step={1}
                  value={dynThresh}
                  onChange={(e) => onUpdateChannel(ch.id, { dynEqOn: true, dynEqThreshDb: Number(e.target.value) })}
                  className="w-full h-1.5 accent-fuchsia-400 cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-slate-400 flex justify-between">
                  <span>CẮT MAX</span>
                  <span className="text-white">{dynMaxCut}dB</span>
                </span>
                <input
                  type="range"
                  min={-14}
                  max={-1}
                  step={1}
                  value={dynMaxCut}
                  onChange={(e) => onUpdateChannel(ch.id, { dynEqOn: true, dynEqMaxCutDb: Number(e.target.value) })}
                  className="w-full h-1.5 accent-rose-400 cursor-pointer"
                />
              </label>
            </div>
          </div>

          {/* De-Esser Panel */}
          <div className="rounded bg-black/45 border border-amber-500/25 p-1.5 flex flex-col gap-1">
            <div className="flex items-center justify-between text-[7px] font-mono-tech">
              <span className="font-extrabold text-amber-300">DE-ESSER (CẮT TIẾNG XÌ S/X/CH)</span>
              <span className="text-white font-bold tabular-nums">{gr.deEsserGrDb.toFixed(1)} dB</span>
            </div>
            <div className="w-full h-1.5 rounded bg-slate-900 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-amber-400 to-orange-500 transition-[width] duration-75"
                style={{ width: `${deOn ? deGrPct : 0}%` }}
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-[6.5px] font-mono-tech">
              <label className="flex flex-col gap-0.5">
                <span className="text-slate-400 flex justify-between">
                  <span>TẦN SỐ</span>
                  <span className="text-white">{fmtHz(deFreq)}</span>
                </span>
                <input
                  type="range"
                  min={3500}
                  max={10500}
                  step={100}
                  value={deFreq}
                  onChange={(e) => onUpdateChannel(ch.id, { deEsserOn: true, deEsserFreq: Number(e.target.value) })}
                  className="w-full h-1.5 accent-amber-400 cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-slate-400 flex justify-between">
                  <span>NGƯỠNG</span>
                  <span className="text-white">{deThresh}dB</span>
                </span>
                <input
                  type="range"
                  min={-45}
                  max={-6}
                  step={1}
                  value={deThresh}
                  onChange={(e) => onUpdateChannel(ch.id, { deEsserOn: true, deEsserThreshDb: Number(e.target.value) })}
                  className="w-full h-1.5 accent-amber-400 cursor-pointer"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="text-slate-400 flex justify-between">
                  <span>CẮT MAX</span>
                  <span className="text-white">{deMaxCut}dB</span>
                </span>
                <input
                  type="range"
                  min={-14}
                  max={-1}
                  step={1}
                  value={deMaxCut}
                  onChange={(e) => onUpdateChannel(ch.id, { deEsserOn: true, deEsserMaxCutDb: Number(e.target.value) })}
                  className="w-full h-1.5 accent-orange-400 cursor-pointer"
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
