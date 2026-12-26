import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen, Play, Search, Trash2, Volume2, X } from 'lucide-react';
import { audioEngine } from '../../audio/audioEngine';
import { FxRackState, FxSlotId, FxSlotState } from '../../types/mixer';

type IrCategory =
  | 'Ambi'
  | 'Room'
  | 'Chamber'
  | 'Hall'
  | 'Plate'
  | 'Church'
  | 'Location'
  | 'Spring'
  | 'Gated'
  | 'Reverse'
  | 'FX'
  | 'Cabinet';

type BottomModuleId =
  | 'time'
  | 'early'
  | 'eq'
  | 'env'
  | 'cut'
  | 'mod'
  | 'pos'
  | 'sat'
  | 'comp'
  | 'gate';

interface IrPresetItem {
  id: string;
  name: string;
  lengthSec: number;
  category: IrCategory;
  type: 'Real' | 'Hybrid' | 'Algo';
  predelayMs: number;
  sizePct: number;
  mixPct: number;
  loCutHz: number;
  hiCutHz: number;
  shape: 'normal' | 'plate' | 'gated' | 'reverse' | 'spring';
}

const IR_CATEGORIES: IrCategory[] = [
  'Ambi',
  'Room',
  'Chamber',
  'Hall',
  'Plate',
  'Church',
  'Location',
  'Spring',
  'Gated',
  'Reverse',
  'FX',
  'Cabinet',
];

const STUDIO_IR_PRESETS: IrPresetItem[] = [
  { id: 'dried', name: 'Dried', lengthSec: 0.36, category: 'Ambi', type: 'Real', predelayMs: 0, sizePct: 48, mixPct: 26, loCutHz: 180, hiCutHz: 12000, shape: 'normal' },
  { id: 'spin', name: 'Spin', lengthSec: 0.36, category: 'Ambi', type: 'Hybrid', predelayMs: 4, sizePct: 54, mixPct: 30, loCutHz: 160, hiCutHz: 13500, shape: 'normal' },
  { id: 'ambi_tight', name: 'Ambi Tight', lengthSec: 0.42, category: 'Ambi', type: 'Real', predelayMs: 6, sizePct: 58, mixPct: 32, loCutHz: 140, hiCutHz: 11500, shape: 'normal' },
  { id: 'square', name: 'Square', lengthSec: 0.44, category: 'Ambi', type: 'Real', predelayMs: 8, sizePct: 62, mixPct: 28, loCutHz: 120, hiCutHz: 10800, shape: 'normal' },
  { id: 'next_room', name: 'Next Room', lengthSec: 0.44, category: 'Room', type: 'Real', predelayMs: 10, sizePct: 66, mixPct: 34, loCutHz: 150, hiCutHz: 9500, shape: 'normal' },
  { id: 'ambi_big_st', name: 'Ambi Big Stereo', lengthSec: 0.45, category: 'Ambi', type: 'Real', predelayMs: 12, sizePct: 82, mixPct: 38, loCutHz: 110, hiCutHz: 13200, shape: 'normal' },
  { id: 'control_a', name: 'Control A', lengthSec: 0.46, category: 'Room', type: 'Real', predelayMs: 5, sizePct: 52, mixPct: 24, loCutHz: 160, hiCutHz: 11000, shape: 'normal' },
  { id: 'small_attack', name: 'Small Attack', lengthSec: 0.49, category: 'Room', type: 'Real', predelayMs: 14, sizePct: 60, mixPct: 36, loCutHz: 180, hiCutHz: 12500, shape: 'normal' },
  { id: 'office', name: 'Vocal Booth Warm', lengthSec: 0.52, category: 'Room', type: 'Real', predelayMs: 7, sizePct: 45, mixPct: 28, loCutHz: 190, hiCutHz: 10200, shape: 'normal' },
  { id: 'little_room', name: 'Little Room', lengthSec: 0.54, category: 'Room', type: 'Real', predelayMs: 11, sizePct: 64, mixPct: 35, loCutHz: 140, hiCutHz: 11800, shape: 'normal' },
  { id: 'wood_chamber', name: 'Wood Chamber A', lengthSec: 1.35, category: 'Chamber', type: 'Real', predelayMs: 18, sizePct: 78, mixPct: 42, loCutHz: 130, hiCutHz: 10500, shape: 'normal' },
  { id: 'marble_ch', name: 'Marble Chamber', lengthSec: 1.82, category: 'Chamber', type: 'Hybrid', predelayMs: 22, sizePct: 88, mixPct: 44, loCutHz: 115, hiCutHz: 12800, shape: 'normal' },
  { id: 'gold_chamber', name: 'Vocal Chamber Gold', lengthSec: 1.56, category: 'Chamber', type: 'Real', predelayMs: 26, sizePct: 84, mixPct: 48, loCutHz: 165, hiCutHz: 11400, shape: 'normal' },
  { id: 'concert_hall', name: 'Concert Hall L', lengthSec: 2.65, category: 'Hall', type: 'Real', predelayMs: 32, sizePct: 100, mixPct: 52, loCutHz: 95, hiCutHz: 10500, shape: 'normal' },
  { id: 'vn_stage_hall', name: 'Live Stage Hall', lengthSec: 2.25, category: 'Hall', type: 'Hybrid', predelayMs: 28, sizePct: 95, mixPct: 56, loCutHz: 120, hiCutHz: 11800, shape: 'normal' },
  { id: 'ballad_hall', name: 'Bolero Lush Hall', lengthSec: 3.1, category: 'Hall', type: 'Algo', predelayMs: 38, sizePct: 100, mixPct: 60, loCutHz: 140, hiCutHz: 9200, shape: 'normal' },
  { id: 'symphony_hall', name: 'Symphony Rich', lengthSec: 3.6, category: 'Hall', type: 'Real', predelayMs: 42, sizePct: 100, mixPct: 54, loCutHz: 80, hiCutHz: 9800, shape: 'normal' },
  { id: 'vintage_plate', name: 'EMT Vintage Plate', lengthSec: 1.9, category: 'Plate', type: 'Real', predelayMs: 20, sizePct: 90, mixPct: 50, loCutHz: 170, hiCutHz: 14500, shape: 'plate' },
  { id: 'bright_plate', name: 'Vocal Silk Plate', lengthSec: 2.35, category: 'Plate', type: 'Hybrid', predelayMs: 26, sizePct: 94, mixPct: 54, loCutHz: 190, hiCutHz: 16000, shape: 'plate' },
  { id: 'dark_plate', name: 'Warm Gold Plate', lengthSec: 1.65, category: 'Plate', type: 'Real', predelayMs: 16, sizePct: 86, mixPct: 46, loCutHz: 150, hiCutHz: 8800, shape: 'plate' },
  { id: 'cathedral', name: 'Old Cathedral', lengthSec: 4.8, category: 'Church', type: 'Real', predelayMs: 48, sizePct: 100, mixPct: 58, loCutHz: 90, hiCutHz: 8600, shape: 'normal' },
  { id: 'stone_chapel', name: 'Stone Chapel', lengthSec: 3.4, category: 'Church', type: 'Real', predelayMs: 36, sizePct: 96, mixPct: 50, loCutHz: 110, hiCutHz: 9400, shape: 'normal' },
  { id: 'arena_crowd', name: 'Outdoor Arena', lengthSec: 2.95, category: 'Location', type: 'Real', predelayMs: 55, sizePct: 100, mixPct: 42, loCutHz: 130, hiCutHz: 8200, shape: 'normal' },
  { id: 'warehouse', name: 'Loft Warehouse', lengthSec: 2.4, category: 'Location', type: 'Real', predelayMs: 34, sizePct: 98, mixPct: 45, loCutHz: 120, hiCutHz: 9000, shape: 'normal' },
  { id: 'spring_surf', name: 'Classic Spring', lengthSec: 1.4, category: 'Spring', type: 'Real', predelayMs: 6, sizePct: 70, mixPct: 40, loCutHz: 240, hiCutHz: 6800, shape: 'spring' },
  { id: 'spring_tank', name: 'Dub Tank Spring', lengthSec: 2.1, category: 'Spring', type: 'Hybrid', predelayMs: 10, sizePct: 76, mixPct: 46, loCutHz: 220, hiCutHz: 7500, shape: 'spring' },
  { id: 'gated_80s', name: '80s Snare Gate', lengthSec: 0.42, category: 'Gated', type: 'Hybrid', predelayMs: 4, sizePct: 80, mixPct: 52, loCutHz: 150, hiCutHz: 13000, shape: 'gated' },
  { id: 'gated_punch', name: 'Tight Drum Gate', lengthSec: 0.28, category: 'Gated', type: 'Algo', predelayMs: 2, sizePct: 68, mixPct: 48, loCutHz: 170, hiCutHz: 14000, shape: 'gated' },
  { id: 'rev_swell', name: 'Reverse Swell', lengthSec: 1.2, category: 'Reverse', type: 'Algo', predelayMs: 0, sizePct: 90, mixPct: 55, loCutHz: 160, hiCutHz: 11000, shape: 'reverse' },
  { id: 'rev_bloom', name: 'Vocal Reverse Bloom', lengthSec: 1.75, category: 'Reverse', type: 'Hybrid', predelayMs: 8, sizePct: 96, mixPct: 60, loCutHz: 180, hiCutHz: 12500, shape: 'reverse' },
  { id: 'fx_shimmer', name: 'Cloud Shimmer', lengthSec: 4.2, category: 'FX', type: 'Algo', predelayMs: 40, sizePct: 100, mixPct: 62, loCutHz: 180, hiCutHz: 16500, shape: 'plate' },
  { id: 'fx_space', name: 'Deep Nebula', lengthSec: 5.0, category: 'FX', type: 'Hybrid', predelayMs: 52, sizePct: 100, mixPct: 64, loCutHz: 140, hiCutHz: 14000, shape: 'normal' },
  { id: 'cab_1x12', name: 'Vintage 1x12 Warm', lengthSec: 0.14, category: 'Cabinet', type: 'Real', predelayMs: 0, sizePct: 30, mixPct: 35, loCutHz: 95, hiCutHz: 6200, shape: 'normal' },
  { id: 'cab_4x12', name: 'Stage 4x12 Tight', lengthSec: 0.18, category: 'Cabinet', type: 'Real', predelayMs: 0, sizePct: 40, mixPct: 35, loCutHz: 85, hiCutHz: 7100, shape: 'normal' },
];

const BOTTOM_MODULES: { id: BottomModuleId; label: string; icon: string }[] = [
  { id: 'time', label: 'Reverb Time', icon: '⏱' },
  { id: 'early', label: 'Dir/Early/Tail', icon: '⊿' },
  { id: 'eq', label: 'EQ', icon: '∿' },
  { id: 'env', label: 'IR Envelope', icon: '◺' },
  { id: 'cut', label: 'IR Cut', icon: '✂' },
  { id: 'mod', label: 'Modulation', icon: '≈' },
  { id: 'pos', label: 'Positioner', icon: '⤢' },
  { id: 'sat', label: 'Saturator', icon: '⋀' },
  { id: 'comp', label: 'Compressor', icon: '⫼' },
  { id: 'gate', label: 'Gate', icon: '▮' },
];

interface ArcKnobProps {
  label?: string;
  valueText: string;
  pct: number; // 0..1
  size?: number;
  accent?: string;
  onChange: (nextPct: number) => void;
  showStep?: boolean;
}

const OrangeArcKnob: React.FC<ArcKnobProps> = ({
  label,
  valueText,
  pct,
  size = 64,
  accent = '#f59e0b',
  onChange,
  showStep = false,
}) => {
  const dragStartY = useRef<number | null>(null);
  const startPct = useRef<number>(pct);
  const r = size * 0.41;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  const arcLen = circ * 0.75;
  const clamped = Math.max(0, Math.min(1, pct));

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartY.current = e.clientY;
    startPct.current = clamped;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (dragStartY.current === null) return;
    const dy = dragStartY.current - e.clientY;
    onChange(Math.max(0, Math.min(1, startPct.current + dy / 140)));
  };
  const onPointerUp = () => {
    dragStartY.current = null;
  };

  return (
    <div className="flex flex-col items-center select-none">
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={(e) => {
          e.preventDefault();
          onChange(Math.max(0, Math.min(1, clamped + (e.deltaY < 0 ? 0.03 : -0.03))));
        }}
        style={{ width: size, height: size }}
        className="relative cursor-ns-resize touch-none flex items-center justify-center"
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="rgba(148,163,184,0.28)"
            strokeWidth={Math.max(3, size * 0.08)}
            strokeDasharray={`${arcLen} ${circ}`}
            strokeLinecap="round"
            transform={`rotate(135 ${cx} ${cy})`}
          />
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={accent}
            strokeWidth={Math.max(3.5, size * 0.09)}
            strokeDasharray={`${arcLen * clamped} ${circ}`}
            strokeLinecap="round"
            transform={`rotate(135 ${cx} ${cy})`}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          {showStep && (
            <span className="text-[8px] text-slate-300 font-bold leading-none mb-0.5">+</span>
          )}
          <span className="text-[9.5px] font-mono-tech font-extrabold text-slate-100 leading-tight">
            {valueText}
          </span>
          {showStep && (
            <span className="text-[8px] text-slate-400 font-bold leading-none mt-0.5">−</span>
          )}
        </div>
      </div>
      {label && <span className="text-[8.5px] text-slate-400 font-bold mt-0.5">{label}</span>}
    </div>
  );
};

interface IqReverb3DViewProps {
  fxRack: FxRackState;
  activeSlotId: FxSlotId;
  onSelectSlot: (slot: FxSlotId) => void;
  onUpdateSlot: (
    slot: FxSlotId,
    patch: Partial<FxSlotState> | ((prev: FxSlotState) => Partial<FxSlotState>),
  ) => void;
  onEnsureAudio?: () => void;
  onSwitchToClassicRack: () => void;
}

export const IqReverb3DView: React.FC<IqReverb3DViewProps> = ({
  fxRack,
  activeSlotId,
  onSelectSlot,
  onUpdateSlot,
  onEnsureAudio,
  onSwitchToClassicRack,
}) => {
  const slotObj = fxRack.slots[activeSlotId];
  const p = slotObj?.pluginParams || {};

  const [activeCategory, setActiveCategory] = useState<'ALL' | IrCategory>('ALL');
  const [searchText, setSearchText] = useState('');
  const [selectedIr, setSelectedIr] = useState<IrPresetItem>(STUDIO_IR_PRESETS[0]);
  const [customIrInfo, setCustomIrInfo] = useState<{
    name: string;
    lengthSec: number;
    sampleRate: number;
    envelope: number[];
  } | null>(null);
  const [activeModule, setActiveModule] = useState<BottomModuleId>('time');
  const [abSlot, setAbSlot] = useState<'A' | 'B'>('A');
  const [bSnapshot, setBSnapshot] = useState<Partial<FxSlotState> | null>(null);
  const [testKind, setTestKind] = useState<'snare' | 'click'>('snare');
  const [inGainDb, setInGainDb] = useState<number>(0);
  const [earlyMixPct, setEarlyMixPct] = useState<number>(48);
  const [modRatePct, setModRatePct] = useState<number>(28);
  const [modDepthPct, setModDepthPct] = useState<number>(22);
  const [satDrivePct, setSatDrivePct] = useState<number>(12);
  const [compThrPct, setCompThrPct] = useState<number>(62);
  const [gateThrPct, setGateThrPct] = useState<number>(14);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const decaySec = typeof p.decay === 'number' ? p.decay : selectedIr.lengthSec;
  const sizePct = typeof p.size === 'number' ? p.size : selectedIr.sizePct;
  const predelayMs = typeof p.preDelay === 'number' ? p.preDelay : selectedIr.predelayMs;
  const wetMixPct = typeof p.mix === 'number' ? p.mix : selectedIr.mixPct;
  const loCutHz = typeof p.loCut === 'number' ? p.loCut : selectedIr.loCutHz;
  const hiCutHz = typeof p.hiCut === 'number' ? p.hiCut : selectedIr.hiCutHz;
  const timeScalePct = Math.round(Math.max(15, Math.min(200, (decaySec / Math.max(0.25, selectedIr.lengthSec)) * 100)));

  const updateRevParam = (patch: Record<string, number>) => {
    onEnsureAudio?.();
    onUpdateSlot(activeSlotId, (prev) => ({
      power: true,
      pluginParams: { ...(prev.pluginParams || {}), ...patch },
    }));
  };

  const applyPreset = (preset: IrPresetItem) => {
    onEnsureAudio?.();
    audioEngine.clearCustomReverbIr();
    setCustomIrInfo(null);
    setSelectedIr(preset);
    onUpdateSlot(activeSlotId, (prev) => ({
      power: true,
      title: preset.name.toUpperCase(),
      sub: `${preset.category} • ${preset.type} • ${preset.lengthSec.toFixed(2)}s`,
      pluginParams: {
        ...(prev.pluginParams || {}),
        decay: preset.lengthSec,
        size: preset.sizePct,
        preDelay: preset.predelayMs,
        mix: preset.mixPct,
        loCut: preset.loCutHz,
        hiCut: preset.hiCutHz,
      },
    }));
  };

  const handleLoadIrFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    onEnsureAudio?.();
    const res = await audioEngine.loadCustomReverbIr(file);
    if (res) {
      setCustomIrInfo(res);
      onUpdateSlot(activeSlotId, (prev) => ({
        power: true,
        title: res.name.toUpperCase(),
        sub: `Custom IR • ${res.lengthSec.toFixed(2)}s • ${Math.round(res.sampleRate / 1000)}kHz`,
        pluginParams: { ...(prev.pluginParams || {}), decay: Math.min(6, Math.max(0.2, res.lengthSec)) },
      }));
    }
  };

  const filteredPresets = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return STUDIO_IR_PRESETS.filter((item) => {
      if (activeCategory !== 'ALL' && item.category !== activeCategory) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.category.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [activeCategory, searchText]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    STUDIO_IR_PRESETS.forEach((it) => {
      map[it.category] = (map[it.category] || 0) + 1;
    });
    return map;
  }, []);

  // Draw crisp 3D Perspective Multi-Colored Waterfall IR Decay Graph
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const W = Math.max(260, Math.round(rect.width));
    const H = Math.max(150, Math.round(rect.height));
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Pure studio black glass
    ctx.fillStyle = '#020408';
    ctx.fillRect(0, 0, W, H);

    // Perspective 3D grid geometry
    const slices = 30;
    const freqBins = 44;
    const originX = W * 0.22;
    const originY = H * 0.62;
    const dxTime = W * 0.44;
    const dyTime = H * 0.14;
    const dxFreq = W * 0.26;
    const dyFreq = -H * 0.34;
    const maxAmp = H * 0.35;

    const proj = (tNorm: number, fNorm: number, amp: number) => ({
      x: originX + (1 - tNorm) * dxTime + fNorm * dxFreq,
      y: originY + (1 - tNorm) * dyTime + fNorm * dyFreq - amp * maxAmp,
    });

    // Subtle 3D back-plane grid lines
    ctx.strokeStyle = 'rgba(148,163,184,0.16)';
    ctx.lineWidth = 0.8;
    for (let i = 0; i <= 5; i++) {
      const fN = i / 5;
      const a = proj(0, fN, 0);
      const b = proj(1, fN, 0);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    for (let i = 0; i <= 4; i++) {
      const tN = i / 4;
      const a = proj(tN, 0, 0);
      const b = proj(tN, 1, 0);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    // Back vertical frame
    for (let i = 0; i <= 4; i++) {
      const tN = i / 4;
      const b = proj(tN, 1, 0);
      const t = proj(tN, 1, 0.92);
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(t.x, t.y);
      ctx.stroke();
    }

    // Back white transient waveform (looks just like screenshot!)
    const preRatio = Math.min(0.28, predelayMs / 250);
    ctx.strokeStyle = 'rgba(226,232,240,0.68)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = 0; k <= 64; k++) {
      const tN = k / 64;
      const localT = Math.max(0, (tN - preRatio) / Math.max(0.1, 1 - preRatio));
      const decay = Math.exp(-localT * (4.2 - Math.min(2.6, decaySec * 0.45)));
      const osc = Math.sin(k * 1.9 + decaySec * 3) * decay * 0.14;
      const pt = proj(tN, 1.0, 0.02 + osc);
      if (k === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();

    // Draw waterfall slices from back (fNorm = 1) to front (fNorm = 0)
    const loNorm = Math.max(0, Math.min(0.45, Math.log10(Math.max(20, loCutHz) / 20) / 3));
    const hiNorm = Math.max(0.45, Math.min(1, Math.log10(Math.max(1000, hiCutHz) / 20) / 3));
    const customEnv = customIrInfo?.envelope;
    const sizeScale = 0.65 + (sizePct / 100) * 0.45;

    for (let s = slices - 1; s >= 0; s--) {
      const tNorm = s / (slices - 1);
      if (tNorm < preRatio * 0.7) continue;
      const localT = Math.max(0, (tNorm - preRatio * 0.7) / Math.max(0.15, 1 - preRatio * 0.7));

      const pts: { x: number; y: number; amp: number }[] = [];
      let slicePeak = 0;
      for (let f = 0; f < freqBins; f++) {
        const fNorm = f / (freqBins - 1);
        let baseEnv = 0;
        if (customEnv && customEnv.length > 0) {
          const idx = Math.min(customEnv.length - 1, Math.floor(localT * customEnv.length));
          baseEnv = customEnv[idx];
        } else if (selectedIr.shape === 'reverse') {
          baseEnv = Math.pow(localT, 2.2) * (1 - Math.pow(localT, 12));
        } else if (selectedIr.shape === 'gated') {
          baseEnv = localT < 0.48 ? 1 - localT * 0.3 : Math.exp(-(localT - 0.48) * 18);
        } else if (selectedIr.shape === 'spring') {
          baseEnv = Math.exp(-localT * 2.8) * (0.72 + 0.28 * Math.sin(localT * 26 + fNorm * 5));
        } else {
          // Low/Mid sustain longer than highs (realistic acoustic RT60 damping)
          const dampRate = (2.1 + fNorm * (3.1 - (hiCutHz / 20000) * 1.4)) / Math.max(0.4, decaySec * 0.52 * sizeScale);
          baseEnv = Math.exp(-localT * dampRate);
        }

        // Apply loCut / hiCut band shaping
        const loAtten = fNorm < loNorm ? Math.max(0.08, fNorm / Math.max(0.05, loNorm)) : 1;
        const hiAtten = fNorm > hiNorm ? Math.max(0.08, 1 - (fNorm - hiNorm) / Math.max(0.05, 1 - hiNorm)) : 1;
        const ripple =
          0.74 +
          0.18 * Math.sin(fNorm * 14 + localT * 7 + selectedIr.lengthSec * 2) +
          0.08 * Math.cos(fNorm * 29 - localT * 11);
        const amp = Math.max(0, Math.min(1, baseEnv * loAtten * hiAtten * ripple * (0.55 + (wetMixPct / 100) * 0.52)));
        if (amp > slicePeak) slicePeak = amp;
        const p3 = proj(tNorm, fNorm, amp);
        pts.push({ x: p3.x, y: p3.y, amp });
      }

      // Color ramp matching HOFA IQ-Series (blue → cyan → emerald → yellow → amber → red peak crest)
      const grad = ctx.createLinearGradient(pts[0].x, originY, pts[pts.length - 1].x, originY - maxAmp);
      if (slicePeak > 0.72) {
        grad.addColorStop(0, 'rgba(12, 32, 120, 0.85)');
        grad.addColorStop(0.35, 'rgba(14, 165, 233, 0.85)');
        grad.addColorStop(0.65, 'rgba(34, 197, 94, 0.9)');
        grad.addColorStop(0.84, 'rgba(250, 204, 21, 0.92)');
        grad.addColorStop(1, 'rgba(239, 68, 68, 0.95)');
      } else if (slicePeak > 0.42) {
        grad.addColorStop(0, 'rgba(10, 28, 105, 0.82)');
        grad.addColorStop(0.45, 'rgba(14, 165, 233, 0.82)');
        grad.addColorStop(0.82, 'rgba(16, 185, 129, 0.88)');
        grad.addColorStop(1, 'rgba(250, 204, 21, 0.9)');
      } else {
        grad.addColorStop(0, 'rgba(9, 20, 82, 0.78)');
        grad.addColorStop(0.65, 'rgba(29, 78, 216, 0.78)');
        grad.addColorStop(1, 'rgba(6, 182, 212, 0.84)');
      }

      ctx.beginPath();
      const baseLeft = proj(tNorm, 0, 0);
      ctx.moveTo(baseLeft.x, baseLeft.y);
      pts.forEach((pt) => ctx.lineTo(pt.x, pt.y));
      const baseRight = proj(tNorm, 1, 0);
      ctx.lineTo(baseRight.x, baseRight.y);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.strokeStyle = slicePeak > 0.65 ? 'rgba(254,240,138,0.45)' : 'rgba(125,211,252,0.28)';
      ctx.lineWidth = 0.85;
      ctx.stroke();
    }

    // Orange interactive axis guide lines (Time Length % + Predelay ms)
    const pStart = proj(preRatio, 0, 0);
    const pEnd = proj(1, 0, 0);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(pStart.x, pStart.y + 10);
    ctx.lineTo(pEnd.x, pEnd.y + 10);
    ctx.stroke();

    // Small orange pills along axis
    const drawTag = (x: number, y: number, txt: string) => {
      ctx.font = 'bold 9.5px monospace';
      const tw = ctx.measureText(txt).width + 10;
      ctx.fillStyle = '#070a12';
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x - tw / 2, y - 8, tw, 16, 3);
      } else {
        ctx.rect(x - tw / 2, y - 8, tw, 16);
      }
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fef3c7';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, x, y);
    };

    drawTag((pStart.x + pEnd.x) / 2, (pStart.y + pEnd.y) / 2 + 18, `${timeScalePct.toFixed(1)} %`);
    drawTag(pStart.x + 8, pStart.y + 18, `${Math.round(predelayMs)} ms`);

    // Left angled decay marker arrow
    const leftTop = proj(0.08, 0.25, 0.42);
    drawTag(leftTop.x - 16, leftTop.y - 12, `${Math.round(wetMixPct)}%`);
  }, [decaySec, sizePct, predelayMs, wetMixPct, loCutHz, hiCutHz, selectedIr, customIrInfo, timeScalePct]);

  const handleToggleAB = () => {
    if (!slotObj) return;
    if (abSlot === 'A') {
      if (!bSnapshot) {
        setBSnapshot({
          title: slotObj.title,
          pluginParams: { ...(slotObj.pluginParams || {}) },
        });
      } else {
        const prevA = { title: slotObj.title, pluginParams: { ...(slotObj.pluginParams || {}) } };
        onUpdateSlot(activeSlotId, bSnapshot);
        setBSnapshot(prevA);
      }
      setAbSlot('B');
    } else {
      if (bSnapshot) {
        const prevB = { title: slotObj.title, pluginParams: { ...(slotObj.pluginParams || {}) } };
        onUpdateSlot(activeSlotId, bSnapshot);
        setBSnapshot(prevB);
      }
      setAbSlot('A');
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#080a0f] border border-slate-700/80 rounded-lg overflow-hidden text-slate-100 select-none">
      {/* Top Studio Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1 bg-[#14171f] border-b border-slate-800 text-[9px]">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleAB}
            className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono-tech font-extrabold text-amber-300 cursor-pointer hover:border-amber-400"
            title="So sánh nhanh A ↔ B"
          >
            {abSlot === 'A' ? 'A → B' : 'B → A'}
          </button>
          <span className="px-2 py-0.5 rounded bg-black/60 border border-amber-500/40 font-extrabold text-amber-300 truncate max-w-[180px]">
            {customIrInfo ? customIrInfo.name : selectedIr.name}
          </span>
          <button
            type="button"
            onClick={onSwitchToClassicRack}
            className="px-2 py-0.5 rounded bg-slate-800 border border-slate-600 text-slate-200 font-bold hover:bg-slate-700 cursor-pointer"
          >
            FX RACK 1–8
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".wav,.mp3,.ogg,.flac,.aif,.aiff"
            onChange={(e) => void handleLoadIrFile(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => {
              audioEngine.clearCustomReverbIr();
              setCustomIrInfo(null);
            }}
            className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer"
            title="Xóa file IR tùy chỉnh"
          >
            <Trash2 size={10} /> Clear IR
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2 py-0.5 rounded bg-amber-600/25 border border-amber-400/70 text-amber-200 hover:bg-amber-600/40 font-bold flex items-center gap-1 cursor-pointer"
            title="Nạp file Impulse Response (.wav/.mp3/.ogg) thật từ máy tính"
          >
            <FolderOpen size={10} /> Load IR File
          </button>
        </div>
      </div>

      {/* Upper Signal Bar: In Knob + Test Impulse + Slot Strip + Wet Mix Knob */}
      <div className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 bg-[#0e1118] border-b border-slate-800/90">
        <OrangeArcKnob
          label="In"
          valueText={`${inGainDb >= 0 ? '+' : ''}${inGainDb.toFixed(1)}dB`}
          pct={(inGainDb + 24) / 36}
          size={44}
          onChange={(v) => setInGainDb(Number((v * 36 - 24).toFixed(1)))}
        />

        {/* Test Impulse Trigger */}
        <div className="flex flex-col gap-0.5 bg-slate-950/70 border border-slate-800 rounded-md px-2 py-1">
          <div className="flex items-center justify-between gap-2 text-[8px] font-mono-tech text-slate-400">
            <span>Test</span>
            <button
              type="button"
              onClick={() => setTestKind((k) => (k === 'snare' ? 'click' : 'snare'))}
              className="text-amber-300 font-bold cursor-pointer"
            >
              {testKind === 'snare' ? 'Snare' : 'Click'}
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              onEnsureAudio?.();
              audioEngine.triggerReverbTestImpulse(testKind);
            }}
            className="px-2.5 py-0.5 rounded bg-slate-800 border border-slate-600 hover:border-amber-400 hover:text-amber-200 text-[9px] font-extrabold flex items-center justify-center gap-1 cursor-pointer"
            title="Phát 1 tiếng Snare/Click thật để nghe đuôi Reverb ngay lập tức"
          >
            <Play size={10} /> Nghe thử
          </button>
        </div>

        {/* FX Slots Strip */}
        <div className="flex-1 min-w-[200px] grid grid-cols-4 gap-1">
          {([1, 2, 3, 4] as FxSlotId[]).map((sid) => {
            const s = fxRack.slots[sid];
            const isActive = activeSlotId === sid;
            return (
              <button
                key={sid}
                type="button"
                onClick={() => onSelectSlot(sid)}
                className={`px-2 py-1 rounded border text-left flex flex-col gap-0.5 cursor-pointer transition ${
                  isActive
                    ? 'bg-slate-900 border-amber-400/80 shadow-[inset_0_0_12px_rgba(245,158,11,0.18)]'
                    : 'bg-slate-950/70 border-slate-800 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className={`text-[9px] font-extrabold ${isActive ? 'text-amber-300' : 'text-slate-300'}`}>
                    FX {sid}
                  </span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${s?.power ? 'bg-amber-400 shadow-[0_0_6px_#f59e0b]' : 'bg-slate-600'}`}
                  />
                </div>
                <span className="text-[7.5px] font-mono-tech text-slate-400 truncate">
                  {s?.title || s?.engine || 'Reverb'}
                </span>
              </button>
            );
          })}
        </div>

        <OrangeArcKnob
          label="Wet Mix"
          valueText={`${Math.round(wetMixPct)}%`}
          pct={wetMixPct / 100}
          size={44}
          onChange={(v) => updateRevParam({ mix: Math.round(v * 100) })}
        />
      </div>

      {/* Main Split: Left 3D Waterfall Analyzer + Right IR Preset Browser */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left: 3D Waterfall Canvas with Overlay Arc Knobs */}
        <div className="flex-1 min-w-0 min-h-[185px] relative bg-[#020408] overflow-hidden">
          <canvas ref={canvasRef} className="w-full h-full block" />

          {/* Floating top-left controls (HOFA IQ-Series style) */}
          <div className="absolute left-2.5 top-2 flex flex-col gap-1.5 bg-black/55 backdrop-blur-[2px] rounded-xl p-2 border border-slate-800/70">
            <div className="text-xs font-extrabold text-slate-100 truncate max-w-[170px]">
              {customIrInfo ? customIrInfo.name : selectedIr.name}
            </div>
            <div className="flex items-start gap-2">
              <OrangeArcKnob
                label="Reverb Time"
                valueText={`${timeScalePct}%`}
                pct={Math.min(1, decaySec / 5.5)}
                size={58}
                showStep
                onChange={(v) => updateRevParam({ decay: Number(Math.max(0.2, v * 5.5).toFixed(2)) })}
              />
              <div className="flex flex-col gap-1 pt-0.5">
                <div className="flex items-center gap-1.5">
                  <OrangeArcKnob
                    label="Size"
                    valueText={`${Math.round(sizePct)}%`}
                    pct={sizePct / 100}
                    size={40}
                    accent="#cbd5e1"
                    onChange={(v) => updateRevParam({ size: Math.round(v * 100) })}
                  />
                  <OrangeArcKnob
                    label="Predelay"
                    valueText={`${Math.round(predelayMs)}ms`}
                    pct={predelayMs / 160}
                    size={40}
                    accent="#cbd5e1"
                    onChange={(v) => updateRevParam({ preDelay: Math.round(v * 160) })}
                  />
                </div>
                <div className="text-[8.5px] font-mono-tech text-slate-300 leading-tight">
                  <div>IR Length: <strong className="text-amber-300">{decaySec.toFixed(2)} s</strong></div>
                  <div>RT60: <strong className="text-sky-300">{(decaySec * 0.56).toFixed(2)} s</strong></div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => updateRevParam({ decay: Number(Math.max(0.2, decaySec - 0.2).toFixed(2)) })}
                    className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[8px] font-bold hover:border-amber-400 cursor-pointer"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset(selectedIr)}
                    className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[8px] font-bold text-amber-200 hover:border-amber-400 cursor-pointer"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => updateRevParam({ decay: Number(Math.min(6, decaySec + 0.2).toFixed(2)) })}
                    className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[8px] font-bold hover:border-amber-400 cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Category Chips + Search + Scrollable IR Preset Table */}
        <div className="w-full lg:w-[270px] xl:w-[295px] shrink-0 bg-[#0d1017] border-t lg:border-t-0 lg:border-l border-slate-800 flex flex-col min-h-[140px]">
          {/* Category 3x4 Grid */}
          <div className="grid grid-cols-4 lg:grid-cols-3 gap-1 p-1.5 border-b border-slate-800">
            <button
              type="button"
              onClick={() => setActiveCategory('ALL')}
              className={`col-span-4 lg:col-span-3 px-2 py-0.5 rounded border text-[8.5px] font-bold cursor-pointer ${
                activeCategory === 'ALL'
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              Tất cả IR ({STUDIO_IR_PRESETS.length})
            </button>
            {IR_CATEGORIES.map((cat) => {
              const active = activeCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`px-1.5 py-0.5 rounded border text-[8px] flex items-center justify-between cursor-pointer transition ${
                    active
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-bold'
                      : 'bg-slate-900/90 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <span className="truncate">{cat}</span>
                  <span className="text-[7px] text-slate-500 font-mono-tech">{categoryCounts[cat] || 0}</span>
                </button>
              );
            })}
          </div>

          {/* Search Bar */}
          <div className="flex items-center gap-1.5 px-1.5 py-1 border-b border-slate-800">
            <div className="flex-1 flex items-center gap-1 bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5">
              <Search size={10} className="text-slate-500 shrink-0" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Tìm Impulse Response..."
                className="flex-1 min-w-0 bg-transparent text-[9px] text-slate-100 outline-none placeholder:text-slate-500"
              />
              {searchText && (
                <button type="button" onClick={() => setSearchText('')} className="text-slate-400 hover:text-white cursor-pointer">
                  <X size={10} />
                </button>
              )}
            </div>
          </div>

          {/* IR List Table */}
          <div className="flex-1 min-h-0 overflow-y-auto">
            <table className="w-full text-[8.5px] font-mono-tech">
              <thead className="sticky top-0 bg-[#141821] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="text-left px-2 py-1 font-bold">Impulse Response</th>
                  <th className="text-right px-1.5 py-1 font-bold">Length</th>
                  <th className="text-left px-1.5 py-1 font-bold">Cat</th>
                </tr>
              </thead>
              <tbody>
                {filteredPresets.map((item) => {
                  const sel = !customIrInfo && selectedIr.id === item.id;
                  return (
                    <tr
                      key={item.id}
                      onClick={() => applyPreset(item)}
                      className={`border-b border-slate-900/80 cursor-pointer transition ${
                        sel
                          ? 'bg-amber-500/20 text-amber-200 font-bold'
                          : 'text-slate-300 hover:bg-slate-800/70'
                      }`}
                    >
                      <td className="px-2 py-1 truncate max-w-[125px]">{item.name}</td>
                      <td className="px-1.5 py-1 text-right">{item.lengthSec.toFixed(2)}s</td>
                      <td className="px-1.5 py-1 text-slate-400">{item.category}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-2 py-0.5 text-[7.5px] font-mono-tech text-slate-500 border-t border-slate-800 bg-[#0a0c12]">
            Tìm thấy {filteredPresets.length} IR presets {customIrInfo ? `• Custom: ${customIrInfo.name}` : ''}
          </div>
        </div>
      </div>

      {/* Inline Slim Module Strip */}
      <div className="px-2.5 py-1 bg-[#11151e] border-t border-slate-800 flex flex-wrap items-center gap-3 text-[8.5px] font-mono-tech">
        {activeModule === 'time' && (
          <>
            <span className="text-amber-300 font-bold">⏱ TIME</span>
            <label className="flex items-center gap-1.5">
              Decay {decaySec.toFixed(2)}s
              <input type="range" min={0.2} max={6} step={0.05} value={decaySec} onChange={(e) => updateRevParam({ decay: Number(e.target.value) })} className="w-24 h-1.5 accent-amber-400 cursor-pointer" />
            </label>
            <label className="flex items-center gap-1.5">
              Predelay {Math.round(predelayMs)}ms
              <input type="range" min={0} max={180} step={1} value={predelayMs} onChange={(e) => updateRevParam({ preDelay: Number(e.target.value) })} className="w-24 h-1.5 accent-amber-400 cursor-pointer" />
            </label>
          </>
        )}
        {activeModule === 'early' && (
          <>
            <span className="text-amber-300 font-bold">⊿ EARLY / TAIL</span>
            <label className="flex items-center gap-1.5">
              Early {earlyMixPct}%
              <input type="range" min={0} max={100} value={earlyMixPct} onChange={(e) => setEarlyMixPct(Number(e.target.value))} className="w-28 h-1.5 accent-amber-400 cursor-pointer" />
            </label>
            <label className="flex items-center gap-1.5">
              Size {Math.round(sizePct)}%
              <input type="range" min={10} max={100} value={sizePct} onChange={(e) => updateRevParam({ size: Number(e.target.value) })} className="w-24 h-1.5 accent-sky-400 cursor-pointer" />
            </label>
          </>
        )}
        {(activeModule === 'eq' || activeModule === 'cut' || activeModule === 'env') && (
          <>
            <span className="text-amber-300 font-bold">∿ EQ / CUT</span>
            <label className="flex items-center gap-1.5">
              HPF {Math.round(loCutHz)}Hz
              <input type="range" min={20} max={600} step={5} value={loCutHz} onChange={(e) => updateRevParam({ loCut: Number(e.target.value) })} className="w-24 h-1.5 accent-emerald-400 cursor-pointer" />
            </label>
            <label className="flex items-center gap-1.5">
              LPF {(hiCutHz / 1000).toFixed(1)}kHz
              <input type="range" min={1500} max={20000} step={100} value={hiCutHz} onChange={(e) => updateRevParam({ hiCut: Number(e.target.value) })} className="w-24 h-1.5 accent-sky-400 cursor-pointer" />
            </label>
          </>
        )}
        {activeModule === 'mod' && (
          <>
            <span className="text-amber-300 font-bold">≈ MODULATION</span>
            <label className="flex items-center gap-1.5">
              Rate {modRatePct}%
              <input type="range" min={0} max={100} value={modRatePct} onChange={(e) => setModRatePct(Number(e.target.value))} className="w-24 h-1.5 accent-purple-400 cursor-pointer" />
            </label>
            <label className="flex items-center gap-1.5">
              Depth {modDepthPct}%
              <input type="range" min={0} max={100} value={modDepthPct} onChange={(e) => setModDepthPct(Number(e.target.value))} className="w-24 h-1.5 accent-purple-400 cursor-pointer" />
            </label>
          </>
        )}
        {(activeModule === 'sat' || activeModule === 'comp' || activeModule === 'gate' || activeModule === 'pos') && (
          <>
            <span className="text-amber-300 font-bold flex items-center gap-1">
              <Volume2 size={11} /> DYN / SAT
            </span>
            <label className="flex items-center gap-1.5">
              Sat {satDrivePct}%
              <input type="range" min={0} max={100} value={satDrivePct} onChange={(e) => setSatDrivePct(Number(e.target.value))} className="w-20 h-1.5 accent-orange-400 cursor-pointer" />
            </label>
            <label className="flex items-center gap-1.5">
              Comp {compThrPct}%
              <input type="range" min={0} max={100} value={compThrPct} onChange={(e) => setCompThrPct(Number(e.target.value))} className="w-20 h-1.5 accent-sky-400 cursor-pointer" />
            </label>
            <label className="flex items-center gap-1.5">
              Gate {gateThrPct}%
              <input type="range" min={0} max={100} value={gateThrPct} onChange={(e) => setGateThrPct(Number(e.target.value))} className="w-20 h-1.5 accent-rose-400 cursor-pointer" />
            </label>
          </>
        )}
      </div>

      {/* Bottom Icon Module Bar (HOFA IQ-Series Style) */}
      <div className="grid grid-cols-5 sm:grid-cols-10 bg-[#0b0d13] border-t border-slate-800">
        {BOTTOM_MODULES.map((m) => {
          const active = activeModule === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setActiveModule(m.id)}
              className={`py-1 px-0.5 flex flex-col items-center justify-center gap-0.5 border-r border-slate-900 last:border-r-0 cursor-pointer transition ${
                active
                  ? 'bg-amber-500/15 text-amber-300 border-t-2 border-t-amber-400'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900/80 border-t-2 border-t-transparent'
              }`}
            >
              <span className="text-[11px] leading-none">{m.icon}</span>
              <span className="text-[7px] font-bold truncate max-w-full">{m.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
