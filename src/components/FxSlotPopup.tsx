import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Power, RotateCcw, Waves, X } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import { X32_PLUGIN_CATALOG } from '../data/consolePresets';
import { FxEqBand, FxEqBandType, FxSlotId, FxSlotState, MixerChannel } from '../types/mixer';
import {
  dbToFaderPct,
  faderPctToDb,
  faderToDbLabel,
  getDefaultPluginParams,
  mergePluginParams,
  resolveX32PluginDef,
} from '../utils/dspMath';

export interface FxSlotPopupProps {
  slotId: FxSlotId;
  slot: FxSlotState;
  allSlots?: Record<FxSlotId, FxSlotState>;
  inputChannels?: MixerChannel[];
  activeChannelId?: number;
  fxChannel: MixerChannel;
  onClose: () => void;
  onSwitchSlot?: (slotId: FxSlotId) => void;
  onUpdateSlot: (
    slotId: FxSlotId,
    patch: Partial<FxSlotState> | ((cur: FxSlotState) => Partial<FxSlotState>),
  ) => void;
  onUpdateFxChannel?: (chId: number, patch: Partial<MixerChannel>) => void;
  onUpdateChannelSend?: (chId: number, slotIdx: number, pct: number) => void;
  onUpdateReturnFader: (chId: number, pct: number) => void;
  onToggleReturnMute: (chId: number) => void;
  onOpenFullRack: (slotId: FxSlotId) => void;
}

const BAND_COLORS = ['#38bdf8', '#a78bfa', '#34d399', '#facc15', '#fb7185', '#fb923c'] as const;
const EQ_TYPE_OPTIONS: { id: FxEqBandType; label: string }[] = [
  { id: 'bell', label: 'Bell' },
  { id: 'highpass', label: 'High-pass' },
  { id: 'lowshelf', label: 'Low Shelf' },
  { id: 'highshelf', label: 'High Shelf' },
  { id: 'notch', label: 'Notch' },
];

const EQ_FREQ_GRID = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const EQ_DB_GRID = [12, 6, 0, -6, -12];

function createDefaultFxEqBands(ch?: MixerChannel, engineLoCut?: number): FxEqBand[] {
  return [
    { type: 'highpass', freq: Math.max(20, Math.min(1000, engineLoCut ?? ch?.hpfFreq ?? 95)), gain: 0, q: 0.71 },
    { type: 'bell', freq: ch?.eqBands?.low?.freq || 250, gain: ch?.eqBands?.low?.gain ?? 0, q: 1.0 },
    { type: 'bell', freq: ch?.eqBands?.lomid?.freq || 630, gain: ch?.eqBands?.lomid?.gain ?? 0, q: 1.1 },
    { type: 'bell', freq: ch?.eqBands?.himid?.freq || 1600, gain: ch?.eqBands?.himid?.gain ?? 0, q: 1.3 },
    {
      type: 'notch',
      freq: ch?.fbeNotches?.[0]?.freq || 4470,
      gain: ch?.fbeNotches?.[0]?.active ? ch.fbeNotches[0].gain : 0,
      q: ch?.fbeNotches?.[0]?.q || 6.0,
    },
    { type: 'highshelf', freq: ch?.eqBands?.high?.freq || 9800, gain: ch?.eqBands?.high?.gain ?? 0, q: 0.8 },
  ];
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function freqToNorm(freq: number): number {
  const f = clamp(freq, 20, 20000);
  return Math.log10(f / 20) / Math.log10(20000 / 20);
}

function normToFreq(norm: number): number {
  return clamp(20 * Math.pow(20000 / 20, clamp(norm, 0, 1)), 20, 20000);
}

function formatFreq(freq: number): string {
  if (freq >= 1000) return `${(freq / 1000).toFixed(freq >= 10000 ? 1 : 2)} kHz`;
  return `${Math.round(freq)} Hz`;
}

function evalBandDb(band: FxEqBand, freq: number): number {
  const q = Math.max(0.25, band.q || 1);
  if (band.type === 'highpass') {
    const ratio = Math.max(0.001, freq / Math.max(20, band.freq));
    const slope = 2 * (1 + Math.min(1.5, (q - 0.5) * 0.25));
    const mag = 1 / Math.sqrt(1 + Math.pow(1 / ratio, slope * 2));
    return clamp(20 * Math.log10(Math.max(1e-4, mag)), -24, 12);
  }
  if (band.type === 'lowshelf') {
    const oct = Math.log2(freq / Math.max(20, band.freq));
    const k = 1.6 + q * 0.6;
    return band.gain * (1 / (1 + Math.exp(oct * k)));
  }
  if (band.type === 'highshelf') {
    const oct = Math.log2(freq / Math.max(20, band.freq));
    const k = 1.6 + q * 0.6;
    return band.gain * (1 / (1 + Math.exp(-oct * k)));
  }
  if (band.type === 'notch') {
    const oct = Math.log2(freq / Math.max(20, band.freq));
    const width = 0.72 / Math.max(1.2, q);
    const depth = band.gain < 0 ? band.gain : -12;
    return depth * Math.exp(-(oct * oct) / (2 * width * width));
  }
  // bell
  const oct = Math.log2(freq / Math.max(20, band.freq));
  const width = 1.05 / Math.max(0.35, q);
  return band.gain * Math.exp(-(oct * oct) / (2 * width * width));
}

function formatParamValue(val: number, unit: string, step: number): string {
  const digits = step < 0.1 ? 2 : step < 1 ? 1 : 0;
  const numStr = Number.isFinite(val) ? val.toFixed(digits) : '0';
  return unit ? `${numStr} ${unit}` : numStr;
}

function buildRangeBackground(val: number, min: number, max: number, cyan = false): string {
  const pct = clamp(((val - min) / Math.max(0.0001, max - min)) * 100, 0, 100);
  const fill = cyan ? 'rgb(34, 211, 238)' : 'rgb(168, 85, 247)';
  return `linear-gradient(90deg, ${fill} 0%, ${fill} ${pct}%, rgb(27, 39, 69) ${pct}%, rgb(20, 31, 58) 100%)`;
}

interface ParamDefItem {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  defaultVal: number;
}

interface ParamGroup {
  title: string;
  items: ParamDefItem[];
}

function buildGroupedParams(engineName: string, category: string, nativeParams: ParamDefItem[]): ParamGroup[] {
  const eng = engineName.toLowerCase();
  if (category === 'REVERB') {
    const coreKeys = new Set(['decay', 'preDelay', 'size', 'diffusion', 'density']);
    const hasNative = (k: string) => nativeParams.some((p) => p.key === k);
    return [
      {
        title: 'REVERB CORE',
        items: [
          { key: 'decay', label: 'Decay Time', min: 0.1, max: 10, step: 0.1, unit: 's', defaultVal: 2.4 },
          { key: hasNative('preDelay') ? 'preDelay' : 'predelay', label: 'Pre-Delay', min: 0, max: 200, step: 1, unit: 'ms', defaultVal: 26 },
          { key: hasNative('size') ? 'size' : 'roomSize', label: 'Room Size', min: 0, max: 100, step: 1, unit: '%', defaultVal: 68 },
          { key: 'diffusion', label: 'Diffusion', min: 0, max: 100, step: 1, unit: '%', defaultVal: 72 },
          { key: 'density', label: 'Density', min: 0, max: 100, step: 1, unit: '%', defaultVal: 64 },
        ],
      },
      {
        title: 'TONE / DAMPING',
        items: [
          { key: hasNative('loCut') ? 'loCut' : 'lowCut', label: 'Low Cut', min: 20, max: 1000, step: 5, unit: 'Hz', defaultVal: 95 },
          { key: hasNative('hiCut') ? 'hiCut' : 'highCut', label: 'High Cut', min: 1000, max: 20000, step: 100, unit: 'Hz', defaultVal: 9800 },
          { key: 'lowShelf', label: 'Low Shelf Gain', min: -12, max: 12, step: 0.5, unit: 'dB', defaultVal: 0 },
          { key: 'highShelf', label: 'High Shelf Gain', min: -12, max: 12, step: 0.5, unit: 'dB', defaultVal: 0 },
        ],
      },
      {
        title: 'EARLY & TAIL',
        items: [
          { key: 'erLevel', label: 'ER Level', min: -24, max: 0, step: 0.5, unit: 'dB', defaultVal: -8 },
          { key: hasNative('earlyLate') ? 'earlyLate' : 'erTail', label: 'ER / Tail', min: 0, max: 100, step: 1, unit: '%', defaultVal: 55 },
        ],
      },
      {
        title: 'MODULATION',
        items: [
          { key: 'modRate', label: 'Mod Rate', min: 0.05, max: 5, step: 0.05, unit: 'Hz', defaultVal: 0.6 },
          { key: hasNative('modDepth') ? 'modDepth' : 'chorusMod', label: 'Mod Depth', min: 0, max: 100, step: 1, unit: '%', defaultVal: 32 },
        ],
      },
      {
        title: 'OUTPUT',
        items: [
          { key: 'stereoWidth', label: 'Stereo Width', min: 0, max: 200, step: 1, unit: '%', defaultVal: 100 },
          { key: 'pan', label: 'Pan', min: -100, max: 100, step: 1, unit: '', defaultVal: 0 },
          { key: 'mix', label: 'Wet Mix', min: 0, max: 100, step: 1, unit: '%', defaultVal: 100 },
          ...nativeParams.filter((p) => !coreKeys.has(p.key) && !['loCut', 'hiCut', 'earlyLate', 'modDepth'].includes(p.key)),
        ],
      },
    ];
  }
  if (category === 'DELAY') {
    const core = nativeParams.filter((p) => !['loCut', 'hiCut', 'mix'].includes(p.key));
    return [
      {
        title: 'DELAY CORE',
        items: core.length > 0 ? core : nativeParams,
      },
      {
        title: 'TONE / DAMPING',
        items: [
          { key: 'loCut', label: 'Low Cut', min: 20, max: 1000, step: 5, unit: 'Hz', defaultVal: 85 },
          { key: 'hiCut', label: 'High Cut', min: 1500, max: 20000, step: 100, unit: 'Hz', defaultVal: 12000 },
        ],
      },
      {
        title: 'OUTPUT',
        items: [{ key: 'mix', label: 'Wet Mix', min: 0, max: 100, step: 1, unit: '%', defaultVal: 100 }],
      },
    ];
  }
  if (category === 'MODULATION') {
    const title = eng.includes('flanger') ? 'FLANGER CORE' : eng.includes('chorus') ? 'CHORUS CORE' : 'MODULATION CORE';
    const core = nativeParams.filter((p) => !['loCut', 'hiCut', 'mix'].includes(p.key));
    return [
      { title, items: core },
      {
        title: 'TONE & OUTPUT',
        items: [
          { key: 'loCut', label: 'Low Cut', min: 20, max: 600, step: 5, unit: 'Hz', defaultVal: 100 },
          { key: 'mix', label: 'Wet Mix', min: 0, max: 100, step: 1, unit: '%', defaultVal: 72 },
        ],
      },
    ];
  }
  return [
    {
      title: 'PROCESSOR CORE',
      items: nativeParams,
    },
  ];
}

interface RotaryKnobProps {
  label: string;
  display: string;
  norm: number;
  accent: string;
  onChangeNorm: (next: number) => void;
  onReset: () => void;
}

const RotaryKnob: React.FC<RotaryKnobProps> = ({ label, display, norm, accent, onChangeNorm, onReset }) => {
  const dragRef = useRef<{ startY: number; startNorm: number } | null>(null);
  const clamped = clamp(norm, 0, 1);
  const deg = -135 + clamped * 270;

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startNorm: clamped };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.startY - e.clientY;
    onChangeNorm(clamp(dragRef.current.startNorm + dy / 140, 0, 1));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.03 : -0.03;
    onChangeNorm(clamp(clamped + delta, 0, 1));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChangeNorm(clamp(clamped + 0.04, 0, 1));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChangeNorm(clamp(clamped - 0.04, 0, 1));
    }
  };

  return (
    <div className="flex w-[70px] flex-col items-center">
      <span className="text-[10px] font-black tracking-[.16em] text-cyan-400">{label}</span>
      <button
        type="button"
        aria-label={`Núm ${label}: ${display}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
        onDoubleClick={onReset}
        className="relative mt-1 h-[52px] w-[52px] touch-none rounded-full border border-slate-500/60 bg-[radial-gradient(circle_at_34%_28%,#475569,#1e293b_55%,#020617_100%)] cursor-ns-resize"
        style={{
          boxShadow: `0 5px 14px rgba(0,0,0,.7), 0 0 12px ${accent}55, inset 0 1px 0 rgba(255,255,255,.35)`,
        }}
      >
        <span className="absolute inset-0" style={{ transform: `rotate(${deg}deg)` }}>
          <span
            className="absolute left-1/2 top-[5px] h-[14px] w-[3.5px] -translate-x-1/2 rounded-full"
            style={{ background: accent, boxShadow: `0 0 8px ${accent}` }}
          />
        </span>
        <span className="absolute left-1/2 top-1/2 h-[8px] w-[8px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-300/80" />
      </button>
      <span className="mt-1 whitespace-nowrap text-[12px] font-black tabular-nums text-yellow-400">
        {display}
      </span>
    </div>
  );
};

export const FxSlotPopup: React.FC<FxSlotPopupProps> = ({
  slotId,
  slot,
  allSlots,
  inputChannels,
  activeChannelId,
  fxChannel,
  onClose,
  onSwitchSlot,
  onUpdateSlot,
  onUpdateFxChannel,
  onUpdateChannelSend,
  onUpdateReturnFader,
  onToggleReturnMute,
  onOpenFullRack,
}) => {
  const [selectedBandIdx, setSelectedBandIdx] = useState(0);
  const [saveStamp, setSaveStamp] = useState(false);
  const [fxInLivePct, setFxInLivePct] = useState(0);
  const saveTimerRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const eqBoxRef = useRef<HTMLDivElement | null>(null);
  const dragNodeRef = useRef<{ idx: number; startY: number; startQ: number } | null>(null);
  const fftBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  useEffect(() => {
    if (slotId > 4) return;
    let raf = 0;
    let lastT = 0;
    let prevVal = -1;
    const tick = (now: number) => {
      if (now - lastT >= 75) {
        lastT = now;
        const lvls = audioEngine.getFxInputLevels();
        const v = lvls[slotId as 1 | 2 | 3 | 4] ?? 0;
        if (v !== prevVal) {
          prevVal = v;
          setFxInLivePct(v);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [slotId]);

  const pulseSaved = useCallback(() => {
    setSaveStamp(true);
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => setSaveStamp(false), 1200);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [onClose]);

  const pluginDef = resolveX32PluginDef(X32_PLUGIN_CATALOG, slot.engine);
  const mergedParams = mergePluginParams(pluginDef, slot.pluginParams);
  const engineLoCut = mergedParams.loCut ?? mergedParams.lowCut;
  const eqBands: FxEqBand[] = useMemo(
    () =>
      Array.isArray(slot.eqBands) && slot.eqBands.length === 6
        ? slot.eqBands
        : createDefaultFxEqBands(fxChannel, engineLoCut),
    [slot.eqBands, fxChannel, engineLoCut],
  );
  const activeSenders = useMemo(() => {
    if (!inputChannels || slotId > 4) return [];
    const idx = slotId - 1;
    return inputChannels
      .filter((c) => c.kind === 'input')
      .map((c) => {
        const pct = Array.isArray(c.sends) && c.sends.length > idx ? c.sends[idx] : idx === 0 ? c.fxSend : 0;
        return { id: c.id, code: c.code, name: c.name, pct: Math.round(pct || 0), mute: c.mute, fader: c.fader };
      })
      .filter((s) => s.pct > 0)
      .sort((a, b) => b.pct - a.pct);
  }, [inputChannels, slotId]);
  const activeBand = eqBands[selectedBandIdx] ?? eqBands[0];
  const activeColor = BAND_COLORS[selectedBandIdx] ?? BAND_COLORS[0];

  const paramGroups = useMemo(
    () =>
      buildGroupedParams(
        pluginDef.name,
        pluginDef.category,
        pluginDef.params.map((p) => ({
          key: p.key,
          label: p.label,
          min: p.min,
          max: p.max,
          step: p.step,
          unit: p.unit,
          defaultVal: p.defaultVal,
        })),
      ),
    [pluginDef],
  );

  const syncEqToChannelDsp = useCallback(
    (nextBands: FxEqBand[]) => {
      if (!onUpdateFxChannel) return;
      const b0 = nextBands[0];
      const b1 = nextBands[1];
      const b2 = nextBands[2];
      const b3 = nextBands[3];
      const b4 = nextBands[4];
      const b5 = nextBands[5];
      // Route Band 1 low-cut directly to the FX engine's internal loCut (no duplicate return HPF).
      // Only enable return-channel EQ when at least one band has non-zero gain so flat EQ is truly bypassed.
      const hasNonZeroEq = [b1, b2, b3, b5].some((b) => Math.abs(b.gain) >= 0.1);
      const hasNotch = (b4.type === 'notch' || b4.type === 'bell') && Math.abs(b4.gain) >= 0.2;
      const loCutHz = Math.round(clamp(b0.freq, 20, 1000));
      const patch: Partial<MixerChannel> = {
        eqOn: hasNonZeroEq,
        hpfOn: false,
        hpfFreq: loCutHz,
        eqBands: {
          low: { freq: Math.round(b1.freq), gain: Number(b1.gain.toFixed(1)) },
          lomid: { freq: Math.round(b2.freq), gain: Number(b2.gain.toFixed(1)) },
          himid: { freq: Math.round(b3.freq), gain: Number(b3.gain.toFixed(1)) },
          high: { freq: Math.round(b5.freq), gain: Number(b5.gain.toFixed(1)) },
        },
        fbeNotches: hasNotch
          ? [
              {
                freq: Math.round(b4.freq),
                q: Number(clamp(b4.q, 0.5, 16).toFixed(2)),
                gain: Number(clamp(b4.gain, -12, 12).toFixed(1)),
                active: true,
                source: 'fbe',
              },
            ]
          : [],
      };
      onUpdateFxChannel(fxChannel.id, patch);
    },
    [fxChannel.id, onUpdateFxChannel],
  );

  const updateEqBand = useCallback(
    (idx: number, patch: Partial<FxEqBand>) => {
      const next = eqBands.map((b, i) => (i === idx ? { ...b, ...patch } : b));
      const slotPatch: Partial<FxSlotState> = { eqBands: next };
      if (idx === 0 && typeof patch.freq === 'number') {
        const def = resolveX32PluginDef(X32_PLUGIN_CATALOG, slot.engine);
        const curParams = mergePluginParams(def, slot.pluginParams);
        const loKey = def.params.some((p) => p.key === 'loCut') || curParams.loCut !== undefined ? 'loCut' : 'lowCut';
        slotPatch.pluginParams = { ...curParams, [loKey]: Math.round(clamp(patch.freq, 20, 1000)) };
      }
      onUpdateSlot(slotId, slotPatch);
      syncEqToChannelDsp(next);
      pulseSaved();
    },
    [eqBands, onUpdateSlot, pulseSaved, slot.engine, slot.pluginParams, slotId, syncEqToChannelDsp],
  );

  const handleResetEq = () => {
    const flat: FxEqBand[] = [
      { type: 'highpass', freq: 95, gain: 0, q: 0.71 },
      { type: 'bell', freq: 250, gain: 0, q: 1.0 },
      { type: 'bell', freq: 630, gain: 0, q: 1.1 },
      { type: 'bell', freq: 1600, gain: 0, q: 1.3 },
      { type: 'notch', freq: 4470, gain: 0, q: 6.0 },
      { type: 'highshelf', freq: 9800, gain: 0, q: 0.8 },
    ];
    const def = resolveX32PluginDef(X32_PLUGIN_CATALOG, slot.engine);
    const curParams = mergePluginParams(def, slot.pluginParams);
    const loKey = def.params.some((p) => p.key === 'loCut') || curParams.loCut !== undefined ? 'loCut' : 'lowCut';
    onUpdateSlot(slotId, {
      eqBands: flat,
      pluginParams: { ...curParams, [loKey]: 95 },
    });
    syncEqToChannelDsp(flat);
    pulseSaved();
  };

  const handleSelectPlugin = (pluginName: string) => {
    const found = X32_PLUGIN_CATALOG.find((p) => p.name === pluginName) || pluginDef;
    onUpdateSlot(slotId, {
      power: true,
      engine: found.name,
      pluginParams: getDefaultPluginParams(found),
      title: `${found.name.toUpperCase()} • ${found.hardwareModel.toUpperCase()}`,
      sub: found.summary,
    });
    pulseSaved();
  };

  const handleChangeParam = (key: string, val: number) => {
    onUpdateSlot(slotId, (cur) => {
      const def = resolveX32PluginDef(X32_PLUGIN_CATALOG, cur.engine);
      const nextParams = { ...mergePluginParams(def, cur.pluginParams), [key]: val };
      const first = def.params[0];
      const second = def.params[1];
      return {
        pluginParams: nextParams,
        p1:
          first && nextParams[first.key] !== undefined
            ? Math.round(((nextParams[first.key] - first.min) / Math.max(0.001, first.max - first.min)) * 100)
            : cur.p1,
        p2:
          second && nextParams[second.key] !== undefined
            ? Math.round(((nextParams[second.key] - second.min) / Math.max(0.001, second.max - second.min)) * 100)
            : cur.p2,
      };
    });
    pulseSaved();
  };

  // Live RTA + 26-segment LED meter + 6-band EQ response canvas loop
  useEffect(() => {
    let raf = 0;
    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cssW = canvas.clientWidth || 560;
        const cssH = canvas.clientHeight || 256;
        if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
          canvas.width = Math.round(cssW * dpr);
          canvas.height = Math.round(cssH * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const meterW = 24;
          const plotX = 34;
          const plotY = 12;
          const plotW = Math.max(80, cssW - plotX - meterW - 10);
          const plotH = Math.max(80, cssH - plotY - 22);

          ctx.fillStyle = '#02050c';
          ctx.fillRect(0, 0, cssW, cssH);

          // Grid lines
          ctx.lineWidth = 1;
          for (const f of EQ_FREQ_GRID) {
            const x = plotX + freqToNorm(f) * plotW;
            ctx.strokeStyle = f === 1000 ? 'rgba(56,189,248,0.22)' : 'rgba(56,189,248,0.09)';
            ctx.beginPath();
            ctx.moveTo(x, plotY);
            ctx.lineTo(x, plotY + plotH);
            ctx.stroke();

            ctx.fillStyle = 'rgba(143,168,200,0.75)';
            ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'center';
            ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x, plotY + plotH + 14);
          }

          for (const db of EQ_DB_GRID) {
            const y = plotY + ((12 - db) / 24) * plotH;
            ctx.strokeStyle = db === 0 ? 'rgba(56,189,248,0.28)' : 'rgba(56,189,248,0.09)';
            ctx.beginPath();
            ctx.moveTo(plotX, y);
            ctx.lineTo(plotX + plotW, y);
            ctx.stroke();

            ctx.fillStyle = db === 0 ? 'rgba(226,232,240,0.85)' : 'rgba(143,168,200,0.72)';
            ctx.font = '700 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'right';
            ctx.fillText(db > 0 ? `+${db}` : `${db}`, plotX - 5, y + 3);
          }

          // Real Web Audio RTA spectrum: prefer pre-fader FX send input bus so incoming CH sends remain visible
          const retAnalyser = audioEngine.isAudioRunning ? audioEngine.chains.get(fxChannel.id)?.analyser || null : null;
          const inAnalyser =
            audioEngine.isAudioRunning && slotId <= 4
              ? audioEngine.fxSlotInputAnalysers[slotId as 1 | 2 | 3 | 4] || null
              : null;
          const analyser = inAnalyser || retAnalyser;
          let peakNorm = 0;
          if (analyser && audioEngine.ctx) {
            const binCount = analyser.frequencyBinCount;
            if (!fftBufRef.current || fftBufRef.current.length !== binCount) {
              fftBufRef.current = new Uint8Array(new ArrayBuffer(binCount));
            }
            analyser.getByteFrequencyData(fftBufRef.current);
            const nyquist = audioEngine.ctx.sampleRate / 2;
            const barCount = 44;
            const barW = Math.max(2, plotW / barCount - 2);
            for (let i = 0; i < barCount; i++) {
              const norm = i / (barCount - 1);
              const hz = normToFreq(norm);
              const bin = Math.min(binCount - 1, Math.max(0, Math.round((hz / nyquist) * binCount)));
              const val = (fftBufRef.current[bin] || 0) / 255;
              if (val > peakNorm) peakNorm = val;
              if (val > 0.01) {
                const bh = val * plotH * 0.92;
                const bx = plotX + norm * plotW - barW / 2;
                const grad = ctx.createLinearGradient(0, plotY + plotH - bh, 0, plotY + plotH);
                grad.addColorStop(0, 'rgba(34,211,238,0.45)');
                grad.addColorStop(0.55, 'rgba(168,85,247,0.32)');
                grad.addColorStop(1, 'rgba(168,85,247,0.06)');
                ctx.fillStyle = grad;
                ctx.fillRect(bx, plotY + plotH - bh, barW, bh);
              }
            }
          }

          // Per-band translucent fill curves
          const zeroY = plotY + plotH / 2;
          const samples = 140;
          eqBands.forEach((band, bIdx) => {
            const col = BAND_COLORS[bIdx];
            ctx.beginPath();
            ctx.moveTo(plotX, zeroY);
            for (let i = 0; i <= samples; i++) {
              const norm = i / samples;
              const hz = normToFreq(norm);
              const db = clamp(evalBandDb(band, hz), -12, 12);
              const x = plotX + norm * plotW;
              const y = plotY + ((12 - db) / 24) * plotH;
              ctx.lineTo(x, y);
            }
            ctx.lineTo(plotX + plotW, zeroY);
            ctx.closePath();
            ctx.fillStyle = bIdx === selectedBandIdx ? `${col}30` : `${col}18`;
            ctx.fill();
          });

          // Total combined yellow EQ response curve with glow
          ctx.beginPath();
          for (let i = 0; i <= samples; i++) {
            const norm = i / samples;
            const hz = normToFreq(norm);
            let totalDb = 0;
            for (const band of eqBands) totalDb += evalBandDb(band, hz);
            const clampedDb = clamp(totalDb, -12, 12);
            const x = plotX + norm * plotW;
            const y = plotY + ((12 - clampedDb) / 24) * plotH;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = '#facc15';
          ctx.lineWidth = 2.4;
          ctx.shadowColor = 'rgba(250,204,21,0.75)';
          ctx.shadowBlur = 10;
          ctx.stroke();
          ctx.shadowBlur = 0;

          // Right-side 26-segment green/yellow/red LED meter
          const segs = 26;
          const mx = plotX + plotW + 10;
          const segGap = 1.5;
          const segH = (plotH - segGap * (segs - 1)) / segs;
          const litCount = Math.round(clamp(peakNorm, 0, 1) * segs);
          for (let s = 0; s < segs; s++) {
            const sy = plotY + plotH - (s + 1) * segH - s * segGap;
            const active = s < litCount && !fxChannel.mute && slot.power;
            const baseCol = s >= 22 ? '#ef4444' : s >= 17 ? '#facc15' : '#22c55e';
            ctx.fillStyle = active ? baseCol : 'rgba(30,41,59,0.7)';
            ctx.fillRect(mx, sy, 12, Math.max(2, segH));
          }
        }
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [eqBands, fxChannel.id, fxChannel.mute, selectedBandIdx, slot.power, slotId]);

  const handleNodePointerDown = (idx: number, e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelectedBandIdx(idx);
    dragNodeRef.current = { idx, startY: e.clientY, startQ: eqBands[idx].q };
  };

  const handleNodePointerMove = (idx: number, e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragNodeRef.current || dragNodeRef.current.idx !== idx) return;
    if (e.shiftKey) {
      const dy = dragNodeRef.current.startY - e.clientY;
      const nextQ = clamp(dragNodeRef.current.startQ * Math.pow(2, dy / 90), 0.3, 12);
      updateEqBand(idx, { q: Number(nextQ.toFixed(2)) });
      return;
    }
    const box = eqBoxRef.current?.getBoundingClientRect();
    if (!box) return;
    const plotLeft = box.left + 34;
    const plotWidth = Math.max(80, box.width - 34 - 34);
    const plotTop = box.top + 12;
    const plotHeight = Math.max(80, box.height - 34);
    const normX = clamp((e.clientX - plotLeft) / plotWidth, 0, 1);
    const normY = clamp((e.clientY - plotTop) / plotHeight, 0, 1);
    const nextFreq = Math.round(normToFreq(normX));
    const nextGain = Number((12 - normY * 24).toFixed(1));
    updateEqBand(idx, {
      freq: nextFreq,
      gain: eqBands[idx].type === 'highpass' ? 0 : nextGain,
    });
  };

  const handleNodePointerUp = () => {
    dragNodeRef.current = null;
  };

  const returnDb = Number(faderPctToDb(fxChannel.fader).toFixed(1));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 backdrop-blur-sm p-2 sm:p-3"
      onClick={onClose}
    >
      <section
        className="app-popup-surface flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[26px] border border-cyan-400/45 bg-[linear-gradient(180deg,#0a1329_0%,#060b18_55%,#04070f_100%)] shadow-[0_0_0_1px_rgba(34,211,238,.12),0_18px_50px_rgba(0,0,0,.78),0_0_34px_rgba(34,211,238,.18),inset_0_1px_0_rgba(255,255,255,.08)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="flex-none px-3 pt-3 sm:px-5 sm:pt-4">
          <div className="flex items-start gap-3">
            <div className="fx-orb flex h-12 w-12 flex-none items-center justify-center rounded-full bg-[radial-gradient(circle_at_32%_28%,#e9d5ff,#a855f7_45%,#6d28d9_100%)] text-[14px] font-black tracking-wide text-white sm:h-14 sm:w-14 sm:text-[15px]">
              FX{slotId}
            </div>
            <div className="min-w-0 flex-1 pt-0.5">
              <h2 className="text-[clamp(16px,4vw,22px)] font-black leading-tight text-white [overflow-wrap:anywhere]">
                FX{slotId} — {slot.engine}
              </h2>
              <p className="mt-0.5 text-[10.5px] font-bold tracking-[.14em] text-cyan-400 sm:text-xs">
                {pluginDef.hardwareModel.toUpperCase()}{' '}
                <span className="text-slate-400">
                  • {slot.routeMode === 'INSERT_CH' ? 'INSERT' : 'SEND / RETURN'}
                </span>
              </p>
              {allSlots && onSwitchSlot && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {([1, 2, 3, 4] as const).map((sid) => {
                    const active = sid === slotId;
                    const powered = allSlots[sid]?.power;
                    return (
                      <button
                        key={sid}
                        type="button"
                        onClick={() => onSwitchSlot(sid)}
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-black tracking-wider transition cursor-pointer ${
                          active
                            ? 'border-purple-300 bg-purple-600/45 text-white shadow-[0_0_10px_rgba(168,85,247,0.65)]'
                            : powered
                              ? 'border-cyan-500/35 bg-[#0d1730] text-cyan-200 hover:border-cyan-300'
                              : 'border-slate-700 bg-[#091022] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        FX{sid}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={`Đóng panel FX${slotId}`}
              className="flex h-10 w-10 flex-none items-center justify-center rounded-full border border-sky-400/20 bg-[#0d1730] text-slate-300 shadow-[0_4px_12px_rgba(0,0,0,.5)] hover:text-white cursor-pointer"
            >
              <X size={19} />
            </button>
          </div>

          {/* Power & Return Live Toggles */}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={slot.power}
              onClick={() => {
                onUpdateSlot(slotId, { power: !slot.power });
                pulseSaved();
              }}
              className={`flex items-center justify-center gap-2 rounded-2xl px-2 py-2.5 text-[12px] font-black tracking-wide text-white transition cursor-pointer sm:text-sm ${
                slot.power
                  ? 'bg-gradient-to-b from-green-400 to-green-700 shadow-[0_0_18px_rgba(34,197,94,.55),inset_0_1px_0_rgba(255,255,255,.45)]'
                  : 'border border-slate-700 bg-gradient-to-b from-slate-700 to-slate-900 text-slate-300'
              }`}
            >
              {slot.power && <span className="h-2.5 w-2.5 rounded-full bg-white fx-dot-live" />}
              <Power size={15} />
              {slot.power ? 'HIỆU ỨNG BẬT' : 'HIỆU ỨNG TẮT'}
            </button>
            <button
              type="button"
              aria-pressed={!fxChannel.mute}
              onClick={() => {
                onToggleReturnMute(fxChannel.id);
                pulseSaved();
              }}
              className={`flex items-center justify-center gap-2 rounded-2xl px-2 py-2.5 text-[12px] font-black tracking-wide text-white transition cursor-pointer sm:text-sm ${
                fxChannel.mute
                  ? 'bg-gradient-to-b from-rose-500 to-rose-800 shadow-[0_0_16px_rgba(244,63,94,.45),inset_0_1px_0_rgba(255,255,255,.3)]'
                  : 'bg-gradient-to-b from-sky-400 to-blue-700 shadow-[0_0_18px_rgba(37,99,235,.6),inset_0_1px_0_rgba(255,255,255,.45)]'
              }`}
            >
              <Activity size={15} />
              {fxChannel.mute ? 'RETURN MUTED' : 'RETURN LIVE'}
            </button>
          </div>
        </header>

        {/* Scrollable Content */}
        <div className="fx-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-3 sm:px-5">
          {/* Effect Selector Card */}
          <div className="rounded-2xl border border-sky-400/20 bg-[#0a1226]/85 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,.05)]">
            <label
              htmlFor="fx-popup-effect"
              className="text-[11px] font-black tracking-[.14em] text-cyan-400"
            >
              HIỆU ỨNG ĐANG CÀI TRÊN FX{slotId}
            </label>
            <select
              id="fx-popup-effect"
              value={slot.engine}
              onChange={(e) => handleSelectPlugin(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-cyan-400/45 bg-[#081026] px-3 py-2.5 text-[14px] font-bold text-white shadow-[0_0_12px_rgba(34,211,238,.15)] outline-none focus:border-cyan-300"
            >
              {X32_PLUGIN_CATALOG.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.name} — {p.hardwareModel}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{pluginDef.summary}</p>
          </div>

          {/* Return Level Card */}
          <div className="mt-2.5 rounded-2xl border border-sky-400/20 bg-[#0a1226]/85 p-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-black tracking-[.14em] text-cyan-400">
                MỨC TRẢ VỀ (RETURN)
              </span>
              <span className="text-lg font-black tabular-nums text-yellow-400 [text-shadow:0_0_12px_rgba(250,204,21,.45)]">
                {faderToDbLabel(fxChannel.fader)} dB
              </span>
            </div>
            <input
              type="range"
              min={-60}
              max={10}
              step={0.5}
              value={returnDb}
              aria-label="Mức trả về Return"
              onChange={(e) => {
                onUpdateReturnFader(fxChannel.id, dbToFaderPct(Number(e.target.value)));
                pulseSaved();
              }}
              onDoubleClick={() => {
                onUpdateReturnFader(fxChannel.id, 82);
                pulseSaved();
              }}
              className="fx-range cyan mt-2"
              style={{ background: buildRangeBackground(returnDb, -60, 10, true) }}
            />
            <div className="mt-1 flex justify-between text-[10px] font-semibold text-slate-400">
              <span>-60 dB</span>
              <span>-30</span>
              <span>0 (double-click)</span>
              <span>+10 dB</span>
            </div>
            {inputChannels && slotId <= 4 && (() => {
              const sendIdx = slotId - 1;
              const targetInput =
                inputChannels.find((c) => c.id === activeChannelId && c.kind === 'input') ||
                inputChannels.find((c) => c.id === 8 && c.kind === 'input') ||
                inputChannels.find((c) => c.kind === 'input');
              const targetSendVal = targetInput
                ? Math.round(targetInput.sends?.[sendIdx] ?? (sendIdx === 0 ? targetInput.fxSend : 0) ?? 0)
                : 0;
              return (
                <div className="mt-2 space-y-2 border-t border-sky-400/15 pt-2 text-[10.5px]">
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 font-black tracking-[.12em] text-cyan-400">
                      FX{slotId} IN LIVE:
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-900/90 border border-sky-400/20">
                      <div
                        className="h-full rounded-full transition-[width] duration-75"
                        style={{
                          width: `${fxInLivePct}%`,
                          background:
                            fxInLivePct > 80
                              ? 'linear-gradient(90deg,#22c55e,#eab308,#ef4444)'
                              : 'linear-gradient(90deg,#06b6d4,#22c55e)',
                        }}
                      />
                    </div>
                    <span className="w-8 text-right font-black tabular-nums text-emerald-300">
                      {fxInLivePct}%
                    </span>
                  </div>
                  {targetInput && onUpdateChannelSend && (
                    <div className="flex items-center gap-2 rounded-xl border border-purple-400/25 bg-purple-950/20 px-2.5 py-1.5">
                      <span className="shrink-0 font-black text-purple-200">
                        GỬI {targetInput.code} → FX{slotId}:
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={targetSendVal}
                        aria-label={`Gửi ${targetInput.code} vào FX${slotId}`}
                        onChange={(e) => {
                          onUpdateChannelSend(targetInput.id, sendIdx, Number(e.target.value));
                          pulseSaved();
                        }}
                        className="fx-range cyan flex-1"
                        style={{ background: buildRangeBackground(targetSendVal, 0, 100, true) }}
                      />
                      <span className="w-9 text-right font-black tabular-nums text-yellow-300">
                        {targetSendVal}%
                      </span>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-black tracking-[.12em] text-cyan-400">CH GỬI VÀO FX{slotId}:</span>
                    {activeSenders.length === 0 ? (
                      <span className="font-semibold text-amber-300/90">
                        Chưa có kênh nào gửi (kéo thanh GỬI ở trên)
                      </span>
                    ) : (
                      activeSenders.slice(0, 6).map((s) => (
                        <span
                          key={s.id}
                          className={`rounded-md border px-1.5 py-0.5 font-bold tabular-nums ${
                            s.mute || s.fader <= 0
                              ? 'border-rose-400/35 bg-rose-500/10 text-rose-300'
                              : 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                          }`}
                        >
                          {s.code} {s.pct}%{s.mute ? ' (MUTE)' : ''}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* EQ 6-Band Interactive Card */}
          <div className="mt-2.5 rounded-2xl border border-cyan-400/45 bg-[#0a1226]/90 p-3 shadow-[0_0_18px_rgba(34,211,238,.15)]">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-[11px] font-black tracking-[.14em] text-cyan-400">
                EQ 6-BAND — FX{slotId} (±12 dB)
              </p>
              <button
                type="button"
                onClick={handleResetEq}
                className="flex flex-none items-center gap-1 rounded-full border border-sky-400/25 px-2.5 py-1 text-[11px] font-bold text-slate-300 hover:text-white cursor-pointer"
              >
                <RotateCcw size={12} /> Reset EQ
              </button>
            </div>

            <div
              ref={eqBoxRef}
              className="relative h-[230px] overflow-hidden rounded-xl border border-sky-400/35 bg-black shadow-[inset_0_0_24px_rgba(0,0,0,.9),0_0_16px_rgba(34,211,238,.14)] sm:h-[268px]"
            >
              <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full" aria-hidden="true" />
              {eqBands.map((band, idx) => {
                const col = BAND_COLORS[idx];
                const isSel = idx === selectedBandIdx;
                const nx = freqToNorm(band.freq);
                const ny = (12 - clamp(band.type === 'highpass' ? 0 : band.gain, -12, 12)) / 24;
                return (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`Band ${idx + 1} ${band.type} ${formatFreq(band.freq)} ${band.gain.toFixed(1)} dB Q ${band.q.toFixed(2)}`}
                    onPointerDown={(e) => handleNodePointerDown(idx, e)}
                    onPointerMove={(e) => handleNodePointerMove(idx, e)}
                    onPointerUp={handleNodePointerUp}
                    onPointerCancel={handleNodePointerUp}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      updateEqBand(idx, { gain: 0 });
                    }}
                    onWheel={(e) => {
                      e.preventDefault();
                      const factor = e.deltaY < 0 ? 1.12 : 0.9;
                      updateEqBand(idx, { q: Number(clamp(band.q * factor, 0.3, 12).toFixed(2)) });
                    }}
                    className={`absolute flex h-[28px] w-[28px] -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center rounded-full border-2 text-[11.5px] font-black text-[#04121f] transition-transform cursor-grab active:cursor-grabbing ${
                      isSel ? 'z-10 scale-125 border-white' : 'border-white/70'
                    }`}
                    style={{
                      left: `calc(34px + (100% - 68px) * ${nx})`,
                      top: `calc(12px + (100% - 34px) * ${ny})`,
                      background: `radial-gradient(circle at 34% 28%, rgba(255,255,255,0.8), ${col} 55%, ${col})`,
                      boxShadow: isSel
                        ? `rgba(0,0,0,0.75) 0 3px 10px, ${col} 0 0 18px`
                        : `rgba(0,0,0,0.75) 0 3px 10px, ${col} 0 0 10px`,
                    }}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            {/* Selected Band Type & Rotary Knobs */}
            <div className="mt-2 flex flex-col items-center gap-2 rounded-xl bg-black/40 px-2.5 py-2 sm:flex-row sm:justify-between sm:px-3">
              <div className="min-w-0">
                <p className="flex items-center justify-center gap-1.5 text-[12px] font-black text-white sm:justify-start">
                  <span
                    className="flex h-5 w-5 items-center justify-center rounded-full text-[11px] text-[#04121f]"
                    style={{ background: activeColor }}
                  >
                    {selectedBandIdx + 1}
                  </span>
                  Band {selectedBandIdx + 1} — {EQ_TYPE_OPTIONS.find((t) => t.id === activeBand.type)?.label}
                  {activeBand.type === 'highpass' && <span className="text-[10px] text-cyan-300">(Low Cut)</span>}
                </p>
                <div className="mt-1.5 flex flex-wrap justify-center gap-1 sm:max-w-[235px] sm:justify-start">
                  {EQ_TYPE_OPTIONS.map((opt) => {
                    const active = activeBand.type === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          updateEqBand(selectedBandIdx, {
                            type: opt.id,
                            gain: opt.id === 'highpass' ? 0 : activeBand.gain,
                          })
                        }
                        className={`rounded-full border px-2 py-0.5 text-[10.5px] font-extrabold transition cursor-pointer ${
                          active
                            ? 'border-transparent text-[#04121f]'
                            : 'border-sky-400/20 bg-[#0d1730] text-slate-300 hover:text-white'
                        }`}
                        style={
                          active
                            ? { background: activeColor, boxShadow: `${activeColor}88 0 0 10px` }
                            : undefined
                        }
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-none gap-2 sm:gap-3">
                <RotaryKnob
                  label="FREQ"
                  display={formatFreq(activeBand.freq)}
                  norm={freqToNorm(activeBand.freq)}
                  accent={activeColor}
                  onChangeNorm={(n) => updateEqBand(selectedBandIdx, { freq: Math.round(normToFreq(n)) })}
                  onReset={() => updateEqBand(selectedBandIdx, { freq: createDefaultFxEqBands()[selectedBandIdx].freq })}
                />
                <RotaryKnob
                  label="GAIN"
                  display={`${activeBand.gain >= 0 ? '+' : ''}${activeBand.gain.toFixed(1)} dB`}
                  norm={(activeBand.gain + 12) / 24}
                  accent={activeColor}
                  onChangeNorm={(n) =>
                    updateEqBand(selectedBandIdx, {
                      gain: activeBand.type === 'highpass' ? 0 : Number((-12 + n * 24).toFixed(1)),
                    })
                  }
                  onReset={() => updateEqBand(selectedBandIdx, { gain: 0 })}
                />
                <RotaryKnob
                  label="Q"
                  display={activeBand.q.toFixed(2)}
                  norm={Math.log(clamp(activeBand.q, 0.3, 12) / 0.3) / Math.log(12 / 0.3)}
                  accent={activeColor}
                  onChangeNorm={(n) =>
                    updateEqBand(selectedBandIdx, {
                      q: Number((0.3 * Math.pow(12 / 0.3, clamp(n, 0, 1))).toFixed(2)),
                    })
                  }
                  onReset={() => updateEqBand(selectedBandIdx, { q: createDefaultFxEqBands()[selectedBandIdx].q })}
                />
              </div>
            </div>
            <p className="mt-1.5 text-center text-[10.5px] leading-snug text-slate-400">
              Kéo node: ngang đổi FREQ, dọc đổi GAIN — lăn chuột hoặc Shift + kéo đổi Q — nhấn đúp reset 0 dB.
            </p>
          </div>

          {/* Grouped Parameter Sliders */}
          <div
            className={`mt-2.5 rounded-2xl border border-sky-400/20 bg-[#0a1226]/85 px-3 pb-3 pt-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,.04)] transition-opacity duration-200 ${
              slot.power ? '' : 'opacity-60 saturate-50'
            }`}
          >
            <p className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-black tracking-[.14em] text-cyan-400">
              <span className="flex items-center gap-2">
                <Waves size={14} /> THÔNG SỐ CHỈNH
              </span>
              {!slot.power && (
                <span className="rounded-full border border-rose-400/50 bg-rose-500/20 px-2 py-0.5 text-[10px] font-extrabold text-rose-300">
                  ĐANG BYPASS
                </span>
              )}
            </p>

            {paramGroups.map((group, gIdx) => (
              <div
                key={group.title}
                className={gIdx === 0 ? 'mt-2' : 'mt-3.5 border-t border-sky-400/15 pt-3'}
              >
                <p className="mb-2 text-[10.5px] font-black tracking-[.16em] text-violet-300">
                  {group.title}
                </p>
                <div className="space-y-2.5">
                  {group.items.map((p) => {
                    const curVal = mergedParams[p.key] ?? p.defaultVal;
                    return (
                      <div
                        key={p.key}
                        className="grid grid-cols-[108px_1fr_74px] items-center gap-2 sm:grid-cols-[142px_1fr_84px]"
                      >
                        <label
                          htmlFor={`fx-p-${p.key}`}
                          className="min-w-0 text-[12px] font-bold leading-tight text-slate-200 [overflow-wrap:anywhere] sm:text-[13px]"
                        >
                          {p.label}
                        </label>
                        <input
                          id={`fx-p-${p.key}`}
                          type="range"
                          min={p.min}
                          max={p.max}
                          step={p.step}
                          value={clamp(curVal, p.min, p.max)}
                          disabled={!slot.power}
                          onChange={(e) => handleChangeParam(p.key, Number(e.target.value))}
                          onDoubleClick={() => handleChangeParam(p.key, p.defaultVal)}
                          className="fx-range min-w-0"
                          style={{ background: buildRangeBackground(clamp(curVal, p.min, p.max), p.min, p.max) }}
                        />
                        <span className="text-right text-[12px] font-black tabular-nums text-yellow-400 [text-shadow:0_0_8px_rgba(250,204,21,.35)] sm:text-[13px]">
                          {formatParamValue(curVal, p.unit, p.step)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <footer className="flex flex-none flex-wrap items-center justify-between gap-2 border-t border-sky-400/20 bg-[#060b18] px-3 py-2.5 sm:px-5 sm:py-3">
          <div className="text-[11px] font-bold text-emerald-300">
            {saveStamp ? `✓ Đã lưu thông số FX${slotId}` : `● Tự động lưu FX${slotId}`}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => {
                onOpenFullRack(slotId);
                onClose();
              }}
              className="rounded-xl bg-gradient-to-b from-violet-500 to-violet-800 px-3 py-1.5 text-xs font-extrabold text-white shadow-[0_0_14px_rgba(168,85,247,.5),inset_0_1px_0_rgba(255,255,255,.35)] cursor-pointer"
            >
              Mở Full FX Rack
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-gradient-to-b from-cyan-300 to-cyan-600 px-4 py-1.5 text-xs font-black text-[#04202b] shadow-[0_0_16px_rgba(34,211,238,.5),inset_0_1px_0_rgba(255,255,255,.6)] cursor-pointer"
            >
              Xong
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
};
