import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { FolderOpen, Heart, Mic, Play, RotateCw, Save, Search, SlidersHorizontal, Trash2, Volume2, X } from 'lucide-react';
import { audioEngine } from '../../audio/audioEngine';
import { EchoBpmDivision, EchoParams, FxRackState, FxSlotId, FxSlotState, MixerChannel } from '../../types/mixer';
import { computeDelayMsFromBpm, countActiveFxSendChannels } from '../../utils/dspMath';
import { X32LedRingSvg, resolveX32Palette } from '../X32GainLedKnob';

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
  | 'duck'
  | 'mod'
  | 'pos'
  | 'sat'
  | 'send';

interface IrPresetItem {
  id: string;
  name: string;
  lengthSec: number;
  category: IrCategory;
  type: 'Real' | 'Hybrid' | 'Algo' | 'User';
  predelayMs: number;
  sizePct: number;
  mixPct: number;
  loCutHz: number;
  hiCutHz: number;
  shape: 'normal' | 'plate' | 'gated' | 'reverse' | 'spring';
}

const FAV_STORAGE_KEY = 'htnprox_iq_ir_favs_v1';
const USER_IR_STORAGE_KEY = 'htnprox_iq_ir_user_v1';
const FX_FADER_STUDIO_KEY = 'htnprox_fx_fader_studio_v1';

type FxFaderModeId = 'REVERB' | 'HALL' | 'PLATE' | 'SPRING' | 'GATED' | 'REVERSE' | 'DELAY' | 'ECHO';

const FX_FADER_MODE_META: Record<
  FxFaderModeId,
  { label: string; faderName: string; irId: string; engine: string; isDelay: boolean }
> = {
  REVERB: { label: 'Reverb', faderName: 'VOC REV', irId: 'gold_chamber', engine: 'X32 Vintage Room', isDelay: false },
  HALL: { label: 'Hall', faderName: 'HALL REV', irId: 'vn_stage_hall', engine: 'X32 Hall Reverb', isDelay: false },
  PLATE: { label: 'Plate', faderName: 'SILK PLT', irId: 'bright_plate', engine: 'X32 Vintage Plate', isDelay: false },
  SPRING: { label: 'Spring', faderName: 'SPRING', irId: 'spring_surf', engine: 'X32 Spring Reverb', isDelay: false },
  GATED: { label: 'Gated', faderName: 'GATED', irId: 'gated_80s', engine: 'X32 Gated Reverb', isDelay: false },
  REVERSE: { label: 'Reverse', faderName: 'REVERSE', irId: 'rev_swell', engine: 'X32 Reverse Reverb', isDelay: false },
  DELAY: { label: 'Delay', faderName: 'ECHO DLY', irId: 'dried', engine: 'X32 Stereo Delay', isDelay: true },
  ECHO: { label: 'Echo', faderName: 'TAPE ECH', irId: 'dried', engine: 'X32 Stereo Delay', isDelay: true },
};

interface FxFaderStudioConfig {
  mode: FxFaderModeId;
  irId: string;
  inGainDb: number;
  earlyMixPct: number;
  layer2MixPct: number;
  modRatePct: number;
  modDepthPct: number;
  satDrivePct: number;
  compThrPct: number;
  gateThrPct: number;
  lowShelfDb: number;
  midPeakDb: number;
  midPeakFreqHz: number;
  highShelfDb: number;
  envAttackPct: number;
  envHoldPct: number;
  envDecayPct: number;
  duckAmountPct: number;
  duckAttackMs: number;
  duckReleaseMs: number;
  posX: number;
  posY: number;
  stereoWidthPct: number;
  delayToReverbPct: number;
}

const DEFAULT_STUDIO_CONFIG_BASE: Omit<FxFaderStudioConfig, 'mode' | 'irId'> = {
  inGainDb: 0,
  earlyMixPct: 36,
  layer2MixPct: 18,
  modRatePct: 22,
  modDepthPct: 16,
  satDrivePct: 12,
  compThrPct: 64,
  gateThrPct: 14,
  lowShelfDb: -2,
  midPeakDb: -1.5,
  midPeakFreqHz: 2600,
  highShelfDb: -3,
  envAttackPct: 6,
  envHoldPct: 28,
  envDecayPct: 72,
  duckAmountPct: 0,
  duckAttackMs: 22,
  duckReleaseMs: 260,
  posX: 0,
  posY: 0.42,
  stereoWidthPct: 115,
  delayToReverbPct: 28,
};

function createDefaultFxFaderConfigs(): Record<1 | 2 | 3 | 4, FxFaderStudioConfig> {
  return {
    1: { ...DEFAULT_STUDIO_CONFIG_BASE, mode: 'REVERB', irId: 'gold_chamber' },
    2: { ...DEFAULT_STUDIO_CONFIG_BASE, mode: 'HALL', irId: 'vn_stage_hall', posY: 0.62, stereoWidthPct: 130 },
    3: { ...DEFAULT_STUDIO_CONFIG_BASE, mode: 'DELAY', irId: 'dried', duckAmountPct: 18 },
    4: { ...DEFAULT_STUDIO_CONFIG_BASE, mode: 'PLATE', irId: 'bright_plate', layer2MixPct: 34 },
  };
}

function loadFxFaderConfigs(): Record<1 | 2 | 3 | 4, FxFaderStudioConfig> {
  const base = createDefaultFxFaderConfigs();
  try {
    const raw = localStorage.getItem(FX_FADER_STUDIO_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<Record<1 | 2 | 3 | 4, Partial<FxFaderStudioConfig>>>;
    for (const sid of [1, 2, 3, 4] as const) {
      if (parsed[sid]) {
        const merged = { ...base[sid], ...parsed[sid] };
        if (!(merged.mode in FX_FADER_MODE_META)) merged.mode = base[sid].mode;
        base[sid] = merged;
      }
    }
    return base;
  } catch {
    return base;
  }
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
  { id: 'time', label: 'Time / BPM', icon: '⏱' },
  { id: 'early', label: 'Early/Layer2', icon: '⊿' },
  { id: 'eq', label: 'EQ Damping', icon: '∿' },
  { id: 'env', label: 'IR Envelope', icon: '◺' },
  { id: 'duck', label: 'Ducking', icon: '⤓' },
  { id: 'mod', label: 'Modulation', icon: '≈' },
  { id: 'pos', label: '2D / M-S', icon: '⤢' },
  { id: 'sat', label: 'Sat/Cmp/Gt', icon: '⋀' },
  { id: 'send', label: 'Send / Ret', icon: '⇄' },
];

interface ArcKnobProps {
  label?: string;
  valueText: string;
  pct: number;
  size?: number;
  accent?: string;
  onChange: (nextPct: number) => void;
  showStep?: boolean;
}

const OrangeArcKnob: React.FC<ArcKnobProps> = ({
  label,
  valueText,
  pct,
  size = 60,
  accent = '#f59e0b',
  onChange,
  showStep = false,
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const dragStartY = useRef<number | null>(null);
  const startPct = useRef<number>(pct);
  const [dragging, setDragging] = useState(false);
  const clamped = Math.max(0, Math.min(1, pct));
  const palette = resolveX32Palette(accent);

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartY.current = e.clientY;
    startPct.current = clamped;
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (dragStartY.current === null) return;
    const dy = dragStartY.current - e.clientY;
    const sens = e.shiftKey ? 0.3 : 1;
    onChange(Math.max(0, Math.min(1, startPct.current + (dy / 140) * sens)));
  };
  const onPointerUp = () => {
    dragStartY.current = null;
    setDragging(false);
  };

  return (
    <div className="flex flex-col items-center select-none shrink-0">
      <div
        role="slider"
        tabIndex={0}
        aria-label={label || 'FX Knob'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamped * 100)}
        title={label ? `${label}: ${valueText} • Kéo/Cuộn (Shift tinh chỉnh)` : `${valueText}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={(e) => {
          e.preventDefault();
          const s = e.shiftKey ? 0.01 : 0.03;
          onChange(Math.max(0, Math.min(1, clamped + (e.deltaY < 0 ? s : -s))));
        }}
        style={{ width: size, height: size }}
        className={`relative cursor-ns-resize touch-none flex items-center justify-center rounded-full shrink-0 outline-none focus-visible:ring-1 focus-visible:ring-amber-400/80 transition-transform duration-150 ${
          dragging ? 'scale-[1.04]' : ''
        }`}
      >
        <X32LedRingSvg
          uid={`fxk-${uid}`}
          norm={clamped}
          palette={palette}
          dragging={dragging}
          hidePointerLine
        />
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none leading-none">
          {showStep && <span className="text-[7px] text-slate-300 font-bold leading-none mb-0.5">+</span>}
          <span className="text-[8.5px] font-mono-tech font-extrabold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] tabular-nums leading-tight">
            {valueText}
          </span>
          {showStep && <span className="text-[7px] text-slate-400 font-bold leading-none mt-0.5">−</span>}
        </div>
      </div>
      {label && <span className="text-[8px] text-slate-300 font-bold mt-0.5 leading-none">{label}</span>}
    </div>
  );
};

interface IqReverb3DViewProps {
  channels?: MixerChannel[];
  selectedChId?: number;
  fxRack: FxRackState;
  activeSlotId: FxSlotId;
  bpm?: number;
  sendsOnFaderIdx?: number | null;
  onSelectSlot: (slot: FxSlotId) => void;
  onUpdateSlot: (
    slot: FxSlotId,
    patch: Partial<FxSlotState> | ((prev: FxSlotState) => Partial<FxSlotState>),
  ) => void;
  onToggleSof?: (idx: number) => void;
  onUpdateChannelSend?: (chId: number, slotIdx: number, pct: number) => void;
  onToggleFxReturnMute?: (fxChId: number) => void;
  onChangeFxReturnFader?: (fxChId: number, pct: number) => void;
  onRenameFxFader?: (fxChId: number, name: string) => void;
  onEnsureAudio?: () => void;
}

export const IqReverb3DView: React.FC<IqReverb3DViewProps> = ({
  channels = [],
  selectedChId = 8,
  fxRack,
  activeSlotId,
  bpm = 124,
  sendsOnFaderIdx = null,
  onSelectSlot,
  onUpdateSlot,
  onToggleSof,
  onUpdateChannelSend,
  onToggleFxReturnMute,
  onChangeFxReturnFader,
  onRenameFxFader,
  onEnsureAudio,
}) => {
  const slotObj = fxRack.slots[activeSlotId];
  const p = slotObj?.pluginParams || {};
  const clampedFxId: 1 | 2 | 3 | 4 = activeSlotId >= 1 && activeSlotId <= 4 ? (activeSlotId as 1 | 2 | 3 | 4) : 1;

  const [slotConfigs, setSlotConfigs] = useState<Record<1 | 2 | 3 | 4, FxFaderStudioConfig>>(() => loadFxFaderConfigs());
  const [autoSavedAt, setAutoSavedAt] = useState<string>('');
  const hydratingSlotRef = useRef<number | null>(null);
  const initCfg = slotConfigs[clampedFxId];
  const activeDelaySlotId: 1 | 2 | 3 | 4 = FX_FADER_MODE_META[initCfg.mode].isDelay ? clampedFxId : 3;
  const delaySlot = fxRack.slots[activeDelaySlotId];

  const [studioTab, setStudioTab] = useState<'IR' | 'DELAY'>(FX_FADER_MODE_META[initCfg.mode].isDelay ? 'DELAY' : 'IR');
  const [activeCategory, setActiveCategory] = useState<'ALL' | 'FAV' | IrCategory>('ALL');
  const [sortBy, setSortBy] = useState<'name' | 'length' | 'category'>('length');
  const [sortAsc, setSortAsc] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [selectedIr, setSelectedIr] = useState<IrPresetItem>(STUDIO_IR_PRESETS[0]);
  const [customIrInfo, setCustomIrInfo] = useState<{
    name: string;
    lengthSec: number;
    sampleRate: number;
    envelope: number[];
  } | null>(null);
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(FAV_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as string[]) : ['vn_stage_hall', 'bright_plate'];
    } catch {
      return ['vn_stage_hall', 'bright_plate'];
    }
  });
  const [userPresets, setUserPresets] = useState<IrPresetItem[]>(() => {
    try {
      const raw = localStorage.getItem(USER_IR_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as IrPresetItem[]) : [];
    } catch {
      return [];
    }
  });

  const [activeModule, setActiveModule] = useState<BottomModuleId>('time');
  const [abSlot, setAbSlot] = useState<'A' | 'B'>('A');
  const [bSnapshot, setBSnapshot] = useState<Partial<FxSlotState> | null>(null);
  const [testKind, setTestKind] = useState<'snare' | 'click'>('snare');

  // All Studio DSP Controls wired live to audioEngine.setReverbStudioParams()
  const [inGainDb, setInGainDb] = useState<number>(0);
  const [earlyMixPct, setEarlyMixPct] = useState<number>(36);
  const [layer2MixPct, setLayer2MixPct] = useState<number>(18);
  const [modRatePct, setModRatePct] = useState<number>(22);
  const [modDepthPct, setModDepthPct] = useState<number>(16);
  const [satDrivePct, setSatDrivePct] = useState<number>(12);
  const [compThrPct, setCompThrPct] = useState<number>(64);
  const [gateThrPct, setGateThrPct] = useState<number>(14);

  // Pro EQ Damping Curve (3 draggable real BiquadFilter nodes)
  const [lowShelfDb, setLowShelfDb] = useState<number>(-2);
  const [midPeakDb, setMidPeakDb] = useState<number>(-1.5);
  const [midPeakFreqHz, setMidPeakFreqHz] = useState<number>(2600);
  const [highShelfDb, setHighShelfDb] = useState<number>(-3);

  // Pro IR Envelope shape (interactive Attack/Hold/Decay preview + early balance)
  const [envAttackPct, setEnvAttackPct] = useState<number>(6);
  const [envHoldPct, setEnvHoldPct] = useState<number>(28);
  const [envDecayPct, setEnvDecayPct] = useState<number>(72);

  // Pro Sidechain Ducking (real dry-input follower attenuating Reverb & Delay wet)
  const [duckAmountPct, setDuckAmountPct] = useState<number>(0);
  const [duckAttackMs, setDuckAttackMs] = useState<number>(22);
  const [duckReleaseMs, setDuckReleaseMs] = useState<number>(260);
  const [duckGrDb, setDuckGrDb] = useState<number>(0);
  const [drySendPct, setDrySendPct] = useState<number>(0);

  // Pro 2D Positioner & Mid/Side Stereo Width
  const [posX, setPosX] = useState<number>(0); // -1 Left .. +1 Right
  const [posY, setPosY] = useState<number>(0.42); // 0 Near .. 1 Far
  const [stereoWidthPct, setStereoWidthPct] = useState<number>(115);

  // Pro Series Routing: Delay -> Reverb
  const [delayToReverbPct, setDelayToReverbPct] = useState<number>(28);

  // Room IR Sweep Measurement state
  const [isMeasuringIr, setIsMeasuringIr] = useState<boolean>(false);
  const [measureMsg, setMeasureMsg] = useState<string | null>(null);

  // Interactive 3D camera orbit + direct drag
  const [orbitMode, setOrbitMode] = useState(false);
  const [yawTilt, setYawTilt] = useState(0); // -1..+1
  const [pitchTilt, setPitchTilt] = useState(0); // -1..+1
  const [liveSpectrum, setLiveSpectrum] = useState<number[]>(() => new Array(24).fill(0));
  const dragRef = useRef<{ x: number; y: number; startPre: number; startDec: number; startYaw: number; startPitch: number } | null>(null);
  const eqDragRef = useRef<'low' | 'mid' | 'high' | null>(null);
  const envDragRef = useRef<'atk' | 'hold' | 'dec' | null>(null);
  const posDragRef = useRef<boolean>(false);

  // Local Tap Tempo for integrated Delay/Echo tab
  const [tapBpm, setTapBpm] = useState(bpm);
  const tapTimesRef = useRef<number[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const decaySec = typeof p.decay === 'number' ? p.decay : selectedIr.lengthSec;
  const sizePct = typeof p.size === 'number' ? p.size : selectedIr.sizePct;
  const predelayMs = typeof p.preDelay === 'number' ? p.preDelay : selectedIr.predelayMs;
  const wetMixPct = typeof p.mix === 'number' ? p.mix : selectedIr.mixPct;
  const loCutHz = typeof p.loCut === 'number' ? p.loCut : selectedIr.loCutHz;
  const hiCutHz = typeof p.hiCut === 'number' ? p.hiCut : selectedIr.hiCutHz;
  const timeScalePct = Math.round(Math.max(15, Math.min(200, (decaySec / Math.max(0.25, selectedIr.lengthSec)) * 100)));

  // Hydrate independent saved Studio settings whenever active FX1-FX4 fader changes
  useEffect(() => {
    hydratingSlotRef.current = clampedFxId;
    const cfg = slotConfigs[clampedFxId];
    if (!cfg) return;
    setInGainDb(cfg.inGainDb);
    setEarlyMixPct(cfg.earlyMixPct);
    setLayer2MixPct(cfg.layer2MixPct);
    setModRatePct(cfg.modRatePct);
    setModDepthPct(cfg.modDepthPct);
    setSatDrivePct(cfg.satDrivePct);
    setCompThrPct(cfg.compThrPct);
    setGateThrPct(cfg.gateThrPct);
    setLowShelfDb(cfg.lowShelfDb);
    setMidPeakDb(cfg.midPeakDb);
    setMidPeakFreqHz(cfg.midPeakFreqHz);
    setHighShelfDb(cfg.highShelfDb);
    setEnvAttackPct(cfg.envAttackPct);
    setEnvHoldPct(cfg.envHoldPct);
    setEnvDecayPct(cfg.envDecayPct);
    setDuckAmountPct(cfg.duckAmountPct);
    setDuckAttackMs(cfg.duckAttackMs);
    setDuckReleaseMs(cfg.duckReleaseMs);
    setPosX(cfg.posX);
    setPosY(cfg.posY);
    setStereoWidthPct(cfg.stereoWidthPct);
    setDelayToReverbPct(cfg.delayToReverbPct);
    const matchedIr = [...userPresets, ...STUDIO_IR_PRESETS].find((it) => it.id === cfg.irId);
    if (matchedIr) setSelectedIr(matchedIr);
    setStudioTab(FX_FADER_MODE_META[cfg.mode].isDelay ? 'DELAY' : 'IR');
    const t = window.setTimeout(() => {
      if (hydratingSlotRef.current === clampedFxId) hydratingSlotRef.current = null;
    }, 30);
    return () => window.clearTimeout(t);
  }, [clampedFxId]);

  // Auto-save current FX1-FX4 studio parameters independently to localStorage
  useEffect(() => {
    if (hydratingSlotRef.current === clampedFxId) return;
    setSlotConfigs((prev) => {
      const cur = prev[clampedFxId];
      const nextCfg: FxFaderStudioConfig = {
        mode: cur.mode,
        irId: selectedIr.id,
        inGainDb,
        earlyMixPct,
        layer2MixPct,
        modRatePct,
        modDepthPct,
        satDrivePct,
        compThrPct,
        gateThrPct,
        lowShelfDb,
        midPeakDb,
        midPeakFreqHz,
        highShelfDb,
        envAttackPct,
        envHoldPct,
        envDecayPct,
        duckAmountPct,
        duckAttackMs,
        duckReleaseMs,
        posX,
        posY,
        stereoWidthPct,
        delayToReverbPct,
      };
      if (JSON.stringify(cur) === JSON.stringify(nextCfg)) return prev;
      const updated = { ...prev, [clampedFxId]: nextCfg };
      try {
        localStorage.setItem(FX_FADER_STUDIO_KEY, JSON.stringify(updated));
        const now = new Date();
        setAutoSavedAt(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`);
      } catch {
        // ignore quota errors
      }
      return updated;
    });
  }, [
    clampedFxId,
    selectedIr.id,
    inGainDb,
    earlyMixPct,
    layer2MixPct,
    modRatePct,
    modDepthPct,
    satDrivePct,
    compThrPct,
    gateThrPct,
    lowShelfDb,
    midPeakDb,
    midPeakFreqHz,
    highShelfDb,
    envAttackPct,
    envHoldPct,
    envDecayPct,
    duckAmountPct,
    duckAttackMs,
    duckReleaseMs,
    posX,
    posY,
    stereoWidthPct,
    delayToReverbPct,
  ]);

  const handleChangeFaderMode = (sid: 1 | 2 | 3 | 4, nextMode: FxFaderModeId) => {
    onEnsureAudio?.();
    const meta = FX_FADER_MODE_META[nextMode];
    const presetIr = [...userPresets, ...STUDIO_IR_PRESETS].find((it) => it.id === meta.irId) || STUDIO_IR_PRESETS[0];
    setSlotConfigs((prev) => {
      const updated = {
        ...prev,
        [sid]: {
          ...prev[sid],
          mode: nextMode,
          irId: presetIr.id,
        },
      };
      try {
        localStorage.setItem(FX_FADER_STUDIO_KEY, JSON.stringify(updated));
        const now = new Date();
        setAutoSavedAt(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`);
      } catch {
        // ignore
      }
      return updated;
    });
    onSelectSlot(sid);
    onRenameFxFader?.(32 + sid, meta.faderName);
    if (meta.isDelay) {
      setStudioTab('DELAY');
      onUpdateSlot(sid, (prev) => ({
        power: true,
        engine: meta.engine,
        title: `${meta.label.toUpperCase()} • FX${sid}`,
        sub: `${meta.engine} • Tự lưu`,
        echo: prev.echo || {
          levelPct: 72,
          directPct: 100,
          delayMs: nextMode === 'ECHO' ? 320 : 230,
          repeatPct: nextMode === 'ECHO' ? 66 : 52,
          preDelayMs: 0,
          rChDelayOffsetPct: 12,
          rChPreDelayPct: 0,
          hpfHz: 95,
          lpfHz: nextMode === 'ECHO' ? 6500 : 11000,
          mode: nextMode === 'ECHO' ? 'MOD_TAPE' : 'PING_PONG',
          bpmSync: false,
          bpmDivision: '1/4',
          modDepthPct: nextMode === 'ECHO' ? 28 : 10,
        },
      }));
    } else {
      setStudioTab('IR');
      setCustomIrInfo(null);
      setSelectedIr(presetIr);
      audioEngine.clearCustomReverbIr();
      audioEngine.setReverbStudioParams({ shape: presetIr.shape, decaySec: presetIr.lengthSec });
      onUpdateSlot(sid, (prev) => ({
        power: true,
        engine: meta.engine,
        title: `${meta.label.toUpperCase()} • ${presetIr.name.toUpperCase()}`,
        sub: `${presetIr.category} • ${presetIr.lengthSec.toFixed(2)}s • Tự lưu`,
        pluginParams: {
          ...(prev.pluginParams || {}),
          decay: presetIr.lengthSec,
          size: presetIr.sizePct,
          preDelay: presetIr.predelayMs,
          mix: presetIr.mixPct,
          loCut: presetIr.loCutHz,
          hiCut: presetIr.hiCutHz,
        },
      }));
    }
  };

  // Push ALL Studio DSP parameters directly to real Web Audio Engine A & Series Delay->Reverb
  useEffect(() => {
    const distanceEarly = Math.round(earlyMixPct * (1.2 - posY * 0.55));
    audioEngine.setReverbStudioParams({
      inGainDb,
      earlyMixPct: Math.max(0, Math.min(100, distanceEarly)),
      modRatePct,
      modDepthPct,
      satDrivePct,
      compThrPct,
      gateThrPct,
      layer2MixPct,
      lowShelfDb,
      midPeakDb,
      midPeakFreqHz,
      highShelfDb,
      duckAmountPct,
      duckAttackMs,
      duckReleaseMs,
      posX,
      posY,
      stereoWidthPct,
      delayToReverbPct,
      shape: selectedIr.shape,
      decaySec,
    });
  }, [
    inGainDb,
    earlyMixPct,
    modRatePct,
    modDepthPct,
    satDrivePct,
    compThrPct,
    gateThrPct,
    layer2MixPct,
    lowShelfDb,
    midPeakDb,
    midPeakFreqHz,
    highShelfDb,
    duckAmountPct,
    duckAttackMs,
    duckReleaseMs,
    posX,
    posY,
    stereoWidthPct,
    delayToReverbPct,
    selectedIr.shape,
    decaySec,
  ]);

  // Poll live Reverb FFT spectrum + Ducking GR telemetry
  useEffect(() => {
    let raf = 0;
    let lastT = 0;
    const loop = (now: number) => {
      if (now - lastT >= 75) {
        lastT = now;
        const tel = audioEngine.getReverbTelemetry(24);
        const peak = tel.bins.reduce((a, b) => Math.max(a, b), 0);
        if (peak > 0.015 || tel.dryInputPct > 2 || duckAmountPct > 2) {
          setLiveSpectrum(tel.bins);
        }
        setDuckGrDb(tel.duckReductionDb);
        setDrySendPct(tel.dryInputPct);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [duckAmountPct]);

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
    audioEngine.setReverbStudioParams({ shape: preset.shape, decaySec: preset.lengthSec });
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

  const toggleFavorite = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleSaveUserPreset = () => {
    const label = `${selectedIr.name.slice(0, 12)} ${decaySec.toFixed(1)}s`;
    const nextItem: IrPresetItem = {
      id: `user_${Date.now()}`,
      name: label,
      lengthSec: Number(decaySec.toFixed(2)),
      category: selectedIr.category,
      type: 'User',
      predelayMs: Math.round(predelayMs),
      sizePct: Math.round(sizePct),
      mixPct: Math.round(wetMixPct),
      loCutHz: Math.round(loCutHz),
      hiCutHz: Math.round(hiCutHz),
      shape: selectedIr.shape,
    };
    setUserPresets((prev) => {
      const next = [nextItem, ...prev].slice(0, 20);
      try {
        localStorage.setItem(USER_IR_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    setSelectedIr(nextItem);
  };

  const handleLoadIrFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    onEnsureAudio?.();
    const res = await audioEngine.loadCustomReverbIr(file);
    if (res) {
      setCustomIrInfo(res);
      setMeasureMsg(`Đã nạp IR: ${res.name} (${res.lengthSec.toFixed(2)}s)`);
      onUpdateSlot(activeSlotId, (prev) => ({
        power: true,
        title: res.name.toUpperCase(),
        sub: `Custom IR • ${res.lengthSec.toFixed(2)}s • ${Math.round(res.sampleRate / 1000)}kHz`,
        pluginParams: { ...(prev.pluginParams || {}), decay: Math.min(6, Math.max(0.2, res.lengthSec)) },
      }));
    }
  };

  const handleMeasureRoomSweep = async () => {
    if (isMeasuringIr) return;
    onEnsureAudio?.();
    setIsMeasuringIr(true);
    setMeasureMsg('Đang phát Sweep & thu micro phòng...');
    const res = await audioEngine.captureRoomImpulseSweep();
    setIsMeasuringIr(false);
    if ('error' in res) {
      setMeasureMsg(res.error);
      return;
    }
    setCustomIrInfo(res);
    setMeasureMsg(`Đã đo IR phòng: ${res.lengthSec.toFixed(2)}s @ ${Math.round(res.sampleRate / 1000)}kHz`);
    onUpdateSlot(activeSlotId, (prev) => ({
      power: true,
      title: res.name.toUpperCase(),
      sub: `Measured Sweep • ${res.lengthSec.toFixed(2)}s`,
      pluginParams: { ...(prev.pluginParams || {}), decay: Math.min(6, Math.max(0.25, res.lengthSec)) },
    }));
  };

  const allPresets = useMemo(() => [...userPresets, ...STUDIO_IR_PRESETS], [userPresets]);

  const filteredPresets = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = allPresets.filter((item) => {
      if (activeCategory === 'FAV' && !favorites.includes(item.id)) return false;
      if (activeCategory !== 'ALL' && activeCategory !== 'FAV' && item.category !== activeCategory) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.category.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const dir = sortAsc ? 1 : -1;
      if (sortBy === 'length') return (a.lengthSec - b.lengthSec) * dir;
      if (sortBy === 'category') return a.category.localeCompare(b.category) * dir;
      return a.name.localeCompare(b.name) * dir;
    });
  }, [allPresets, activeCategory, favorites, searchText, sortBy, sortAsc]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    allPresets.forEach((it) => {
      map[it.category] = (map[it.category] || 0) + 1;
    });
    return map;
  }, [allPresets]);

  // Draw Interactive 3D Perspective Multi-Colored Waterfall IR Decay Graph + Live Spectrum
  useEffect(() => {
    if (studioTab !== 'IR') return;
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

    ctx.fillStyle = '#020408';
    ctx.fillRect(0, 0, W, H);

    const slices = 30;
    const freqBins = 44;
    const originX = W * (0.22 + yawTilt * 0.08);
    const originY = H * (0.62 + pitchTilt * 0.08);
    const dxTime = W * (0.44 - yawTilt * 0.14);
    const dyTime = H * (0.14 - pitchTilt * 0.09);
    const dxFreq = W * (0.26 + yawTilt * 0.11);
    const dyFreq = -H * (0.34 - pitchTilt * 0.1);
    const maxAmp = H * 0.36;

    const proj = (tNorm: number, fNorm: number, amp: number) => ({
      x: originX + (1 - tNorm) * dxTime + fNorm * dxFreq,
      y: originY + (1 - tNorm) * dyTime + fNorm * dyFreq - amp * maxAmp,
    });

    // Subtle 3D wireframe grid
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
      const t = proj(tN, 1, 0.92);
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(t.x, t.y);
      ctx.stroke();
    }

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

    const loNorm = Math.max(0, Math.min(0.45, Math.log10(Math.max(20, loCutHz) / 20) / 3));
    const hiNorm = Math.max(0.45, Math.min(1, Math.log10(Math.max(1000, hiCutHz) / 20) / 3));
    const customEnv = customIrInfo?.envelope;
    const sizeScale = 0.65 + (sizePct / 100) * 0.45;
    const livePeak = liveSpectrum.reduce((a, b) => Math.max(a, b), 0);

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
          const dampRate = (2.1 + fNorm * (3.1 - (hiCutHz / 20000) * 1.4)) / Math.max(0.4, decaySec * 0.52 * sizeScale);
          baseEnv = Math.exp(-localT * dampRate);
        }

        const loAtten = fNorm < loNorm ? Math.max(0.08, fNorm / Math.max(0.05, loNorm)) : 1;
        const hiAtten = fNorm > hiNorm ? Math.max(0.08, 1 - (fNorm - hiNorm) / Math.max(0.05, 1 - hiNorm)) : 1;
        const ripple =
          0.74 +
          0.18 * Math.sin(fNorm * 14 + localT * 7 + selectedIr.lengthSec * 2) +
          0.08 * Math.cos(fNorm * 29 - localT * 11);
        const liveIdx = Math.min(liveSpectrum.length - 1, Math.floor(fNorm * liveSpectrum.length));
        const liveBoost = livePeak > 0.015 ? liveSpectrum[liveIdx] * (1 - localT * 0.65) * 0.55 : 0;
        const layer2Lift = (layer2MixPct / 100) * 0.14 * Math.exp(-localT * 2.5);
        const amp = Math.max(
          0,
          Math.min(1, (baseEnv * loAtten * hiAtten * ripple + layer2Lift) * (0.52 + (wetMixPct / 100) * 0.5) + liveBoost),
        );
        if (amp > slicePeak) slicePeak = amp;
        pts.push({ ...proj(tNorm, fNorm, amp), amp });
      }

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

    const pStart = proj(preRatio, 0, 0);
    const pEnd = proj(1, 0, 0);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(pStart.x, pStart.y + 10);
    ctx.lineTo(pEnd.x, pEnd.y + 10);
    ctx.stroke();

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
    const leftTop = proj(0.08, 0.25, 0.42);
    drawTag(leftTop.x - 16, leftTop.y - 12, `${Math.round(wetMixPct)}%`);
  }, [studioTab, decaySec, sizePct, predelayMs, wetMixPct, loCutHz, hiCutHz, selectedIr, customIrInfo, timeScalePct, layer2MixPct, yawTilt, pitchTilt, liveSpectrum]);

  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      x: e.clientX,
      y: e.clientY,
      startPre: predelayMs,
      startDec: decaySec,
      startYaw: yawTilt,
      startPitch: pitchTilt,
    };
  };
  const handleCanvasPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (orbitMode || e.buttons === 2) {
      setYawTilt(Math.max(-1, Math.min(1, d.startYaw + dx / 180)));
      setPitchTilt(Math.max(-1, Math.min(1, d.startPitch + dy / 140)));
    } else if (e.shiftKey) {
      updateRevParam({ decay: Number(Math.max(0.2, Math.min(6, d.startDec + dx / 90)).toFixed(2)) });
    } else {
      updateRevParam({ preDelay: Math.round(Math.max(0, Math.min(180, d.startPre + dx * 0.55))) });
    }
  };
  const handleCanvasPointerUp = () => {
    dragRef.current = null;
  };

  const handleToggleAB = () => {
    if (!slotObj) return;
    if (abSlot === 'A') {
      if (!bSnapshot) {
        setBSnapshot({ title: slotObj.title, pluginParams: { ...(slotObj.pluginParams || {}) } });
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

  // Integrated Delay/Echo controls synced directly to FX3 real EchoParams DSP
  const defaultEcho: EchoParams = {
    levelPct: 72,
    directPct: 100,
    delayMs: 230,
    repeatPct: 55,
    preDelayMs: 0,
    rChDelayOffsetPct: 10,
    rChPreDelayPct: 0,
    hpfHz: 90,
    lpfHz: 11000,
    mode: 'PING_PONG',
    bpmSync: false,
    bpmDivision: '1/4',
    modDepthPct: 12,
  };
  const echoState: EchoParams = delaySlot?.echo ? { ...defaultEcho, ...delaySlot.echo } : defaultEcho;
  const updateDelayEcho = (patch: Partial<EchoParams>) => {
    onEnsureAudio?.();
    onUpdateSlot(activeDelaySlotId, (prev) => {
      const nextEcho: EchoParams = { ...(prev.echo ? { ...defaultEcho, ...prev.echo } : defaultEcho), ...patch };
      return {
        power: true,
        echo: nextEcho,
        p1: Math.round(Math.min(100, (nextEcho.delayMs / 600) * 100)),
        p2: nextEcho.repeatPct,
      };
    });
  };
  const handleTapTempo = () => {
    const now = performance.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2600);
    recent.push(now);
    tapTimesRef.current = recent.slice(-5);
    if (recent.length >= 2) {
      let sum = 0;
      for (let i = 1; i < recent.length; i++) sum += recent[i] - recent[i - 1];
      const nextBpm = Math.max(50, Math.min(220, Math.round(60000 / (sum / (recent.length - 1)))));
      setTapBpm(nextBpm);
      updateDelayEcho({
        delayMs: computeDelayMsFromBpm(nextBpm, echoState.bpmDivision ?? '1/4'),
        bpmSync: true,
      });
    }
  };

  const toggleSort = (col: 'name' | 'length' | 'category') => {
    if (sortBy === col) setSortAsc((v) => !v);
    else {
      setSortBy(col);
      setSortAsc(true);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#080a0f] border border-slate-700/80 rounded-lg overflow-hidden text-slate-100 select-none">
      {/* Top Studio Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1 bg-[#14171f] border-b border-slate-800 text-[9px]">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={handleToggleAB}
            className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 font-mono-tech font-extrabold text-amber-300 cursor-pointer hover:border-amber-400"
          >
            {abSlot === 'A' ? 'A → B' : 'B → A'}
          </button>
          <button
            type="button"
            onClick={() => setStudioTab('IR')}
            className={`px-2 py-0.5 rounded border font-extrabold cursor-pointer ${
              studioTab === 'IR' ? 'bg-amber-500/25 border-amber-400 text-amber-200' : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            IQ REVERB 3D
          </button>
          <button
            type="button"
            onClick={() => setStudioTab('DELAY')}
            className={`px-2 py-0.5 rounded border font-extrabold cursor-pointer ${
              studioTab === 'DELAY' ? 'bg-sky-500/25 border-sky-400 text-sky-200' : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            DELAY / ECHO
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {studioTab === 'IR' && (
            <>
              <button
                type="button"
                onClick={handleSaveUserPreset}
                className="px-2 py-0.5 rounded bg-emerald-600/20 border border-emerald-400/60 text-emerald-200 font-bold flex items-center gap-1 cursor-pointer hover:bg-emerald-600/35"
                title="Lưu cấu hình Reverb hiện tại vào danh sách cá nhân"
              >
                <Save size={10} /> Lưu Preset
              </button>
              <button
                type="button"
                onClick={() => setOrbitMode((v) => !v)}
                className={`px-2 py-0.5 rounded border font-bold flex items-center gap-1 cursor-pointer ${
                  orbitMode ? 'bg-sky-500/30 border-sky-400 text-sky-200' : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
                title="Bật để kéo xoay góc nhìn thác nước 3D"
              >
                <RotateCw size={10} /> Xoay 3D
              </button>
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
              >
                <Trash2 size={10} /> Clear IR
              </button>
              <button
                type="button"
                disabled={isMeasuringIr}
                onClick={() => void handleMeasureRoomSweep()}
                className={`px-2 py-0.5 rounded border font-bold flex items-center gap-1 cursor-pointer ${
                  isMeasuringIr
                    ? 'bg-rose-500/30 border-rose-400 text-rose-200 animate-pulse'
                    : 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200 hover:bg-cyan-500/35'
                }`}
                title="Phát tín hiệu Sweep qua loa và thu micro để tự tạo IR phòng thật"
              >
                <Mic size={10} /> {isMeasuringIr ? 'Đang đo...' : 'Đo IR Phòng'}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-2 py-0.5 rounded bg-amber-600/25 border border-amber-400/70 text-amber-200 hover:bg-amber-600/40 font-bold flex items-center gap-1 cursor-pointer"
              >
                <FolderOpen size={10} /> Load IR
              </button>
            </>
          )}
        </div>
      </div>

      {/* Upper Signal Bar */}
      <div className="flex flex-wrap items-center gap-2 px-2.5 py-1.5 bg-[#0e1118] border-b border-slate-800/90">
        <OrangeArcKnob
          label="In"
          valueText={`${inGainDb >= 0 ? '+' : ''}${inGainDb.toFixed(1)}dB`}
          pct={(inGainDb + 24) / 36}
          size={60}
          onChange={(v) => setInGainDb(Number((v * 36 - 24).toFixed(1)))}
        />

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
          >
            <Play size={10} /> Nghe thử
          </button>
        </div>

        <div className="flex-1 min-w-[260px] grid grid-cols-4 gap-1">
          {([1, 2, 3, 4] as const).map((sid) => {
            const fxCh = channels.find((c) => c.id === 32 + sid);
            const isActive = clampedFxId === sid;
            const cfg = slotConfigs[sid];
            const faderPct = Math.round(fxCh?.fader ?? 80);
            const isMuted = Boolean(fxCh?.mute);
            return (
              <div
                key={sid}
                onClick={() => onSelectSlot(sid)}
                className={`px-1.5 py-1 rounded border flex flex-col gap-0.5 cursor-pointer transition ${
                  isActive
                    ? 'bg-slate-900 border-amber-400/90 shadow-[inset_0_0_12px_rgba(245,158,11,0.2)]'
                    : 'bg-slate-950/70 border-slate-800 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-[8.5px] font-extrabold ${isActive ? 'text-amber-300' : 'text-slate-200'}`}>
                    FX {sid}
                  </span>
                  <span className="text-[7px] font-mono-tech text-emerald-300">{faderPct}%</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (fxCh) onToggleFxReturnMute?.(fxCh.id);
                    }}
                    title={isMuted ? `Bỏ mute FX${sid}` : `Mute FX${sid}`}
                    className={`px-1 rounded text-[6.5px] font-extrabold cursor-pointer ${
                      isMuted ? 'bg-rose-600 text-white' : 'bg-emerald-500/85 text-black'
                    }`}
                  >
                    {isMuted ? 'M' : 'ON'}
                  </button>
                </div>
                <select
                  aria-label={`Chế độ độc lập FX${sid}`}
                  value={cfg.mode}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    e.stopPropagation();
                    handleChangeFaderMode(sid, e.target.value as FxFaderModeId);
                  }}
                  className="w-full bg-black/70 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-bold text-sky-200 outline-none cursor-pointer"
                >
                  {(Object.keys(FX_FADER_MODE_META) as FxFaderModeId[]).map((mKey) => (
                    <option key={mKey} value={mKey}>
                      {FX_FADER_MODE_META[mKey].label}
                    </option>
                  ))}
                </select>
                <div className="w-full h-1 bg-slate-900 rounded overflow-hidden">
                  <div
                    className={`h-full transition-[width] duration-75 ${isMuted ? 'bg-rose-500/60' : isActive ? 'bg-amber-400' : 'bg-emerald-400/80'}`}
                    style={{ width: `${isMuted ? 10 : faderPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
        {autoSavedAt && (
          <span className="hidden xl:inline text-[7px] font-mono-tech text-emerald-300/90 whitespace-nowrap" title="Mỗi cần fader FX1-FX4 tự động lưu chế độ và thông số riêng">
            ✓ Tự lưu {autoSavedAt}
          </span>
        )}

        <OrangeArcKnob
          label="Wet Mix"
          valueText={`${Math.round(wetMixPct)}%`}
          pct={wetMixPct / 100}
          size={60}
          onChange={(v) => updateRevParam({ mix: Math.round(v * 100) })}
        />
      </div>

      {studioTab === 'DELAY' ? (
        <div className="flex-1 min-h-0 flex flex-col justify-center items-center gap-4 p-4 bg-gradient-to-b from-[#060912] to-[#0a101d]">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={handleTapTempo}
              className="px-4 py-2 rounded-xl bg-amber-500/20 border-2 border-amber-400 text-amber-200 font-mono-tech font-extrabold text-sm cursor-pointer hover:bg-amber-500/35"
            >
              TAP TEMPO · {tapBpm} BPM
            </button>
            {(['1/4', '1/8', '1/8D', '1/16'] as EchoBpmDivision[]).map((div) => (
              <button
                key={div}
                type="button"
                onClick={() => updateDelayEcho({ bpmDivision: div, delayMs: computeDelayMsFromBpm(tapBpm, div), bpmSync: true })}
                className={`px-3 py-2 rounded-lg border font-mono-tech text-xs font-bold cursor-pointer ${
                  echoState.bpmDivision === div ? 'bg-sky-600/30 border-sky-400 text-sky-200' : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                {div}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 w-full max-w-2xl bg-slate-950/70 border border-slate-800 rounded-2xl p-4">
            <OrangeArcKnob
              label="Delay Time"
              valueText={`${Math.round(echoState.delayMs)}ms`}
              pct={echoState.delayMs / 800}
              size={60}
              accent="#38bdf8"
              onChange={(v) => updateDelayEcho({ delayMs: Math.round(40 + v * 760), bpmSync: false })}
            />
            <OrangeArcKnob
              label="Feedback"
              valueText={`${Math.round(echoState.repeatPct)}%`}
              pct={echoState.repeatPct / 95}
              size={60}
              accent="#f59e0b"
              onChange={(v) => updateDelayEcho({ repeatPct: Math.round(v * 95) })}
            />
            <OrangeArcKnob
              label="HPF Cut"
              valueText={`${Math.round(echoState.hpfHz)}Hz`}
              pct={(echoState.hpfHz - 20) / 580}
              size={60}
              accent="#34d399"
              onChange={(v) => updateDelayEcho({ hpfHz: Math.round(20 + v * 580) })}
            />
            <OrangeArcKnob
              label="LPF Damp"
              valueText={`${(echoState.lpfHz / 1000).toFixed(1)}k`}
              pct={(echoState.lpfHz - 1500) / 14500}
              size={60}
              accent="#a855f7"
              onChange={(v) => updateDelayEcho({ lpfHz: Math.round(1500 + v * 14500) })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            {(['PING_PONG', 'STEREO', 'MOD_TAPE'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => updateDelayEcho({ mode })}
                className={`px-3 py-1.5 rounded-lg border text-[10px] font-extrabold cursor-pointer ${
                  echoState.mode === mode ? 'bg-purple-600/30 border-purple-400 text-purple-200' : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                {mode === 'PING_PONG' ? '⇄ PING-PONG' : mode === 'MOD_TAPE' ? '≈ MOD TAPE' : 'STEREO'}
              </button>
            ))}
            <label className="flex items-center gap-2 bg-slate-950/90 border border-emerald-500/50 rounded-lg px-3 py-1.5 text-[10px] font-mono-tech text-emerald-200">
              <span className="font-extrabold">Delay → Reverb</span>
              <input
                type="range"
                min={0}
                max={100}
                value={delayToReverbPct}
                onChange={(e) => {
                  onEnsureAudio?.();
                  setDelayToReverbPct(Number(e.target.value));
                }}
                className="w-24 h-1.5 accent-emerald-400 cursor-pointer"
              />
              <span className="w-8 text-right font-extrabold">{delayToReverbPct}%</span>
            </label>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Interactive 3D Waterfall Canvas */}
          <div className="flex-1 min-w-0 min-h-[185px] relative bg-[#020408] overflow-hidden">
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              onContextMenu={(e) => e.preventDefault()}
              className={`w-full h-full block touch-none ${orbitMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-ew-resize'}`}
            />
            <span className="pointer-events-none absolute right-2 bottom-1.5 text-[7.5px] font-mono-tech text-slate-400/80 bg-black/50 px-1.5 py-0.5 rounded">
              {orbitMode ? 'Kéo để xoay góc 3D' : 'Kéo ngang = Predelay • Shift+Kéo = Decay'}
            </span>

            <div className="absolute left-2.5 top-2 flex flex-col gap-1.5 bg-black/55 backdrop-blur-[2px] rounded-xl p-2 border border-slate-800/70">
              <div className="text-xs font-extrabold text-slate-100 truncate max-w-[175px]">
                {customIrInfo ? customIrInfo.name : selectedIr.name}
                <span className="ml-1.5 text-[8px] font-mono-tech text-amber-400 uppercase">{selectedIr.shape}</span>
              </div>
              <div className="flex items-start gap-2">
                <OrangeArcKnob
                  label="Reverb Time"
                  valueText={`${timeScalePct}%`}
                  pct={Math.min(1, decaySec / 5.5)}
                  size={60}
                  showStep
                  onChange={(v) => updateRevParam({ decay: Number(Math.max(0.2, v * 5.5).toFixed(2)) })}
                />
                <div className="flex flex-col gap-1 pt-0.5">
                  <div className="flex items-center gap-1.5">
                    <OrangeArcKnob
                      label="Size"
                      valueText={`${Math.round(sizePct)}%`}
                      pct={sizePct / 100}
                      size={48}
                      accent="#22d3ee"
                      onChange={(v) => updateRevParam({ size: Math.round(v * 100) })}
                    />
                    <OrangeArcKnob
                      label="Predelay"
                      valueText={`${Math.round(predelayMs)}ms`}
                      pct={predelayMs / 160}
                      size={48}
                      accent="#22d3ee"
                      onChange={(v) => updateRevParam({ preDelay: Math.round(v * 160) })}
                    />
                  </div>
                  <div className="text-[8.5px] font-mono-tech text-slate-300 leading-tight">
                    <div>IR: <strong className="text-amber-300">{decaySec.toFixed(2)}s</strong> · RT60: <strong className="text-sky-300">{(decaySec * 0.56).toFixed(2)}s</strong></div>
                    <div>IR2 Blend: <strong className="text-emerald-300">{layer2MixPct}%</strong></div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right IR Browser with Favorites + Sort */}
          <div className="w-full lg:w-[275px] xl:w-[300px] shrink-0 bg-[#0d1017] border-t lg:border-t-0 lg:border-l border-slate-800 flex flex-col min-h-[140px]">
            <div className="grid grid-cols-4 lg:grid-cols-3 gap-1 p-1.5 border-b border-slate-800">
              <button
                type="button"
                onClick={() => setActiveCategory('ALL')}
                className={`col-span-2 px-1.5 py-0.5 rounded border text-[8px] font-bold cursor-pointer ${
                  activeCategory === 'ALL' ? 'bg-amber-500/20 border-amber-400 text-amber-200' : 'bg-slate-900 border-slate-700 text-slate-400'
                }`}
              >
                Tất cả ({allPresets.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveCategory('FAV')}
                className={`col-span-2 lg:col-span-1 px-1.5 py-0.5 rounded border text-[8px] font-bold flex items-center justify-center gap-0.5 cursor-pointer ${
                  activeCategory === 'FAV' ? 'bg-rose-500/25 border-rose-400 text-rose-200' : 'bg-slate-900 border-slate-700 text-slate-300'
                }`}
              >
                <Heart size={9} fill={activeCategory === 'FAV' ? 'currentColor' : 'none'} /> {favorites.length}
              </button>
              {IR_CATEGORIES.map((cat) => {
                const active = activeCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`px-1.5 py-0.5 rounded border text-[8px] flex items-center justify-between cursor-pointer ${
                      active ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-bold' : 'bg-slate-900/90 border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <span className="truncate">{cat}</span>
                    <span className="text-[7px] text-slate-500 font-mono-tech">{categoryCounts[cat] || 0}</span>
                  </button>
                );
              })}
            </div>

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

            <div className="flex-1 min-h-0 overflow-y-auto">
              <table className="w-full text-[8.5px] font-mono-tech">
                <thead className="sticky top-0 bg-[#141821] text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="w-5" />
                    <th onClick={() => toggleSort('name')} className="text-left px-1 py-1 font-bold cursor-pointer hover:text-amber-300">
                      IR {sortBy === 'name' ? (sortAsc ? '▲' : '▼') : ''}
                    </th>
                    <th onClick={() => toggleSort('length')} className="text-right px-1.5 py-1 font-bold cursor-pointer hover:text-amber-300">
                      Len {sortBy === 'length' ? (sortAsc ? '▲' : '▼') : ''}
                    </th>
                    <th onClick={() => toggleSort('category')} className="text-left px-1 py-1 font-bold cursor-pointer hover:text-amber-300">
                      Cat
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPresets.map((item) => {
                    const sel = !customIrInfo && selectedIr.id === item.id;
                    const fav = favorites.includes(item.id);
                    return (
                      <tr
                        key={item.id}
                        onClick={() => applyPreset(item)}
                        className={`border-b border-slate-900/80 cursor-pointer ${
                          sel ? 'bg-amber-500/20 text-amber-200 font-bold' : 'text-slate-300 hover:bg-slate-800/70'
                        }`}
                      >
                        <td className="pl-1.5 text-center" onClick={(e) => toggleFavorite(item.id, e)}>
                          <Heart size={9} className={fav ? 'text-rose-400' : 'text-slate-600'} fill={fav ? 'currentColor' : 'none'} />
                        </td>
                        <td className="px-1 py-1 truncate max-w-[118px]">{item.name}</td>
                        <td className="px-1.5 py-1 text-right">{item.lengthSec.toFixed(2)}s</td>
                        <td className="px-1 py-1 text-slate-400">{item.category}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-2 py-0.5 text-[7.5px] font-mono-tech text-slate-500 border-t border-slate-800 bg-[#0a0c12]">
              {filteredPresets.length} IR presets {customIrInfo ? `• Custom: ${customIrInfo.name}` : ''}
            </div>
          </div>
        </div>
      )}

      {/* Interactive Pro DSP Module Strip */}
      <div className="px-2.5 py-1.5 bg-[#11151e] border-t border-slate-800 flex flex-wrap items-center gap-3 text-[8.5px] font-mono-tech">
        {measureMsg && (
          <span className="px-2 py-0.5 rounded bg-cyan-950/70 border border-cyan-500/40 text-cyan-200 text-[7.5px] font-bold">
            {measureMsg}
          </span>
        )}
        {activeModule === 'time' && (
          <>
            <span className="text-amber-300 font-bold">⏱ TIME / BPM</span>
            <label className="flex items-center gap-1.5">
              Decay {decaySec.toFixed(2)}s
              <input type="range" min={0.2} max={6} step={0.05} value={decaySec} onChange={(e) => updateRevParam({ decay: Number(e.target.value) })} className="w-20 h-1.5 accent-amber-400 cursor-pointer" />
            </label>
            <label className="flex items-center gap-1.5">
              Predelay {Math.round(predelayMs)}ms
              <input type="range" min={0} max={180} step={1} value={predelayMs} onChange={(e) => updateRevParam({ preDelay: Number(e.target.value) })} className="w-20 h-1.5 accent-amber-400 cursor-pointer" />
            </label>
            <div className="flex items-center gap-1">
              <span className="text-sky-300">BPM Pre:</span>
              {([['1/32', 0.125], ['1/16', 0.25], ['1/8', 0.5]] as const).map(([lbl, mult]) => (
                <button
                  key={lbl}
                  type="button"
                  onClick={() => updateRevParam({ preDelay: Math.min(180, Math.round((60000 / Math.max(50, tapBpm)) * mult)) })}
                  className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 hover:border-sky-400 text-[7px] text-sky-200 cursor-pointer"
                >
                  {lbl}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1.5 text-emerald-300">
              Dly→Rev {delayToReverbPct}%
              <input type="range" min={0} max={100} value={delayToReverbPct} onChange={(e) => { onEnsureAudio?.(); setDelayToReverbPct(Number(e.target.value)); }} className="w-16 h-1.5 accent-emerald-400 cursor-pointer" />
            </label>
          </>
        )}
        {activeModule === 'early' && (
          <>
            <span className="text-amber-300 font-bold">⊿ EARLY / LAYER 2</span>
            <label className="flex items-center gap-1.5">
              Early {earlyMixPct}%
              <input type="range" min={0} max={100} value={earlyMixPct} onChange={(e) => { onEnsureAudio?.(); setEarlyMixPct(Number(e.target.value)); }} className="w-24 h-1.5 accent-amber-400 cursor-pointer" />
            </label>
            <label className="flex items-center gap-1.5">
              IR2 Plate {layer2MixPct}%
              <input type="range" min={0} max={100} value={layer2MixPct} onChange={(e) => { onEnsureAudio?.(); setLayer2MixPct(Number(e.target.value)); }} className="w-24 h-1.5 accent-emerald-400 cursor-pointer" />
            </label>
          </>
        )}
        {activeModule === 'eq' && (
          <div className="flex flex-wrap items-center gap-3 w-full">
            <svg
              viewBox="0 0 320 62"
              className="w-[260px] h-[54px] bg-[#060a12] border border-slate-700 rounded cursor-crosshair touch-none shrink-0"
              onPointerMove={(e) => {
                if (!eqDragRef.current) return;
                const r = e.currentTarget.getBoundingClientRect();
                const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
                const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
                const db = Number(((0.5 - ny) * 24).toFixed(1));
                onEnsureAudio?.();
                if (eqDragRef.current === 'low') setLowShelfDb(Math.max(-15, Math.min(12, db)));
                if (eqDragRef.current === 'mid') {
                  setMidPeakDb(Math.max(-15, Math.min(12, db)));
                  setMidPeakFreqHz(Math.round(350 + nx * 6200));
                }
                if (eqDragRef.current === 'high') setHighShelfDb(Math.max(-15, Math.min(12, db)));
              }}
              onPointerUp={() => { eqDragRef.current = null; }}
              onPointerLeave={() => { eqDragRef.current = null; }}
            >
              <line x1="0" y1="31" x2="320" y2="31" stroke="rgba(148,163,184,0.22)" strokeDasharray="3 3" />
              <path
                d={`M 0 ${31 - (lowShelfDb / 24) * 52} Q 75 ${31 - (lowShelfDb / 24) * 52} ${(midPeakFreqHz - 350) / 6200 * 320} ${31 - (midPeakDb / 24) * 52} T 320 ${31 - (highShelfDb / 24) * 52}`}
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2.2"
              />
              <circle cx="48" cy={31 - (lowShelfDb / 24) * 52} r="6" fill="#22c55e" stroke="#fff" strokeWidth="1.2" className="cursor-ns-resize" onPointerDown={() => { eqDragRef.current = 'low'; }} />
              <circle cx={Math.max(20, Math.min(300, ((midPeakFreqHz - 350) / 6200) * 320))} cy={31 - (midPeakDb / 24) * 52} r="6" fill="#f59e0b" stroke="#fff" strokeWidth="1.2" className="cursor-move" onPointerDown={() => { eqDragRef.current = 'mid'; }} />
              <circle cx="272" cy={31 - (highShelfDb / 24) * 52} r="6" fill="#a855f7" stroke="#fff" strokeWidth="1.2" className="cursor-ns-resize" onPointerDown={() => { eqDragRef.current = 'high'; }} />
            </svg>
            <div className="flex flex-wrap items-center gap-2.5 text-[7.5px]">
              <span className="text-emerald-300 font-bold">Low {lowShelfDb >= 0 ? '+' : ''}{lowShelfDb.toFixed(1)}dB</span>
              <span className="text-amber-300 font-bold">Mid {midPeakFreqHz}Hz {midPeakDb >= 0 ? '+' : ''}{midPeakDb.toFixed(1)}dB</span>
              <span className="text-purple-300 font-bold">High {highShelfDb >= 0 ? '+' : ''}{highShelfDb.toFixed(1)}dB</span>
              <label className="flex items-center gap-1">
                HPF {Math.round(loCutHz)}Hz
                <input type="range" min={20} max={600} step={5} value={loCutHz} onChange={(e) => updateRevParam({ loCut: Number(e.target.value) })} className="w-16 h-1.5 accent-emerald-400 cursor-pointer" />
              </label>
              <label className="flex items-center gap-1">
                LPF {(hiCutHz / 1000).toFixed(1)}k
                <input type="range" min={1500} max={20000} step={100} value={hiCutHz} onChange={(e) => updateRevParam({ hiCut: Number(e.target.value) })} className="w-16 h-1.5 accent-sky-400 cursor-pointer" />
              </label>
            </div>
          </div>
        )}
        {activeModule === 'env' && (
          <div className="flex flex-wrap items-center gap-3 w-full">
            <svg
              viewBox="0 0 260 56"
              className="w-[220px] h-[50px] bg-[#060a12] border border-slate-700 rounded cursor-pointer touch-none shrink-0"
              onPointerMove={(e) => {
                if (!envDragRef.current) return;
                const r = e.currentTarget.getBoundingClientRect();
                const nx = Math.max(0.02, Math.min(0.95, (e.clientX - r.left) / r.width));
                onEnsureAudio?.();
                if (envDragRef.current === 'atk') {
                  const pct = Math.round(nx * 45);
                  setEnvAttackPct(pct);
                  updateRevParam({ preDelay: Math.round(pct * 2.5) });
                } else if (envDragRef.current === 'hold') {
                  const pct = Math.round(nx * 80);
                  setEnvHoldPct(pct);
                  setEarlyMixPct(Math.max(10, Math.min(95, Math.round(pct * 1.1))));
                } else if (envDragRef.current === 'dec') {
                  const pct = Math.round(nx * 100);
                  setEnvDecayPct(pct);
                  updateRevParam({ decay: Number(Math.max(0.25, (pct / 100) * 5.2).toFixed(2)) });
                }
              }}
              onPointerUp={() => { envDragRef.current = null; }}
              onPointerLeave={() => { envDragRef.current = null; }}
            >
              <polygon
                points={`4,52 ${4 + envAttackPct * 1.8},10 ${Math.min(220, 30 + envHoldPct * 1.6)},14 ${Math.min(256, 40 + envDecayPct * 2.1)},52`}
                fill="rgba(245,158,11,0.22)"
                stroke="#f59e0b"
                strokeWidth="2"
              />
              <circle cx={4 + envAttackPct * 1.8} cy="10" r="5" fill="#fbbf24" stroke="#fff" onPointerDown={() => { envDragRef.current = 'atk'; }} />
              <circle cx={Math.min(220, 30 + envHoldPct * 1.6)} cy="14" r="5" fill="#34d399" stroke="#fff" onPointerDown={() => { envDragRef.current = 'hold'; }} />
              <circle cx={Math.min(256, 40 + envDecayPct * 2.1)} cy="50" r="5" fill="#38bdf8" stroke="#fff" onPointerDown={() => { envDragRef.current = 'dec'; }} />
            </svg>
            <span className="text-[7.5px] text-slate-300">
              Kéo điểm vàng (Attack/Pre {Math.round(predelayMs)}ms) • xanh lá (Early {earlyMixPct}%) • xanh dương (Decay {decaySec.toFixed(2)}s)
            </span>
          </div>
        )}
        {activeModule === 'duck' && (
          <>
            <span className="text-rose-300 font-bold">⤓ SIDECHAIN DUCKING</span>
            <label className="flex items-center gap-1.5">
              Duck {duckAmountPct}%
              <input type="range" min={0} max={100} value={duckAmountPct} onChange={(e) => { onEnsureAudio?.(); setDuckAmountPct(Number(e.target.value)); }} className="w-20 h-1.5 accent-rose-400 cursor-pointer" />
            </label>
            <label className="flex items-center gap-1.5">
              Atk {duckAttackMs}ms
              <input type="range" min={5} max={150} value={duckAttackMs} onChange={(e) => setDuckAttackMs(Number(e.target.value))} className="w-16 h-1.5 accent-amber-400 cursor-pointer" />
            </label>
            <label className="flex items-center gap-1.5">
              Rel {duckReleaseMs}ms
              <input type="range" min={60} max={1200} step={10} value={duckReleaseMs} onChange={(e) => setDuckReleaseMs(Number(e.target.value))} className="w-16 h-1.5 accent-sky-400 cursor-pointer" />
            </label>
            <div className="flex items-center gap-2 bg-black/60 border border-slate-700 rounded px-2 py-0.5">
              <span className="text-[7px] text-slate-400">GR</span>
              <div className="w-16 h-2 bg-slate-900 rounded overflow-hidden">
                <div className="h-full bg-rose-400 transition-[width] duration-75" style={{ width: `${Math.min(100, Math.abs(duckGrDb) * 6)}%` }} />
              </div>
              <span className="text-[7px] font-bold text-rose-300">{duckGrDb.toFixed(1)}dB</span>
              <span className="text-[7px] text-emerald-300">In:{drySendPct}%</span>
            </div>
          </>
        )}
        {activeModule === 'mod' && (
          <>
            <span className="text-amber-300 font-bold">≈ MODULATION (DSP)</span>
            <label className="flex items-center gap-1.5">
              Rate {modRatePct}%
              <input type="range" min={0} max={100} value={modRatePct} onChange={(e) => { onEnsureAudio?.(); setModRatePct(Number(e.target.value)); }} className="w-24 h-1.5 accent-purple-400 cursor-pointer" />
            </label>
            <label className="flex items-center gap-1.5">
              Depth {modDepthPct}%
              <input type="range" min={0} max={100} value={modDepthPct} onChange={(e) => { onEnsureAudio?.(); setModDepthPct(Number(e.target.value)); }} className="w-24 h-1.5 accent-purple-400 cursor-pointer" />
            </label>
          </>
        )}
        {activeModule === 'pos' && (
          <div className="flex flex-wrap items-center gap-3 w-full">
            <div
              className="w-28 h-14 bg-[#060a12] border border-sky-500/50 rounded relative cursor-crosshair touch-none shrink-0"
              onPointerDown={(e) => {
                posDragRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!posDragRef.current) return;
                const r = e.currentTarget.getBoundingClientRect();
                const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
                const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
                onEnsureAudio?.();
                setPosX(Number((nx * 2 - 1).toFixed(2)));
                setPosY(Number((1 - ny).toFixed(2)));
              }}
              onPointerUp={() => { posDragRef.current = false; }}
            >
              <div className="absolute inset-x-0 top-1/2 border-t border-slate-800" />
              <div className="absolute inset-y-0 left-1/2 border-l border-slate-800" />
              <span
                className="w-3.5 h-3.5 rounded-full bg-amber-400 border-2 border-white shadow-[0_0_10px_#f59e0b] absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                style={{ left: `${((posX + 1) / 2) * 100}%`, top: `${(1 - posY) * 100}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[7.5px]">
              <span className="text-amber-300 font-bold">Pan: {posX === 0 ? 'C' : posX < 0 ? `L${Math.round(-posX * 100)}` : `R${Math.round(posX * 100)}`}</span>
              <span className="text-sky-300 font-bold">Khoảng cách: {Math.round(posY * 100)}%</span>
              <label className="flex items-center gap-1.5 text-emerald-300">
                Stereo M/S {stereoWidthPct}%
                <input type="range" min={0} max={200} value={stereoWidthPct} onChange={(e) => { onEnsureAudio?.(); setStereoWidthPct(Number(e.target.value)); }} className="w-24 h-1.5 accent-emerald-400 cursor-pointer" />
              </label>
            </div>
          </div>
        )}
        {activeModule === 'sat' && (
          <>
            <span className="text-amber-300 font-bold flex items-center gap-1">
              <Volume2 size={11} /> DYN / SAT (DSP)
            </span>
            <label className="flex items-center gap-1.5">
              Sat {satDrivePct}%
              <input type="range" min={0} max={100} value={satDrivePct} onChange={(e) => { onEnsureAudio?.(); setSatDrivePct(Number(e.target.value)); }} className="w-20 h-1.5 accent-orange-400 cursor-pointer" />
            </label>
            <label className="flex items-center gap-1.5">
              Comp {compThrPct}%
              <input type="range" min={0} max={100} value={compThrPct} onChange={(e) => { onEnsureAudio?.(); setCompThrPct(Number(e.target.value)); }} className="w-20 h-1.5 accent-sky-400 cursor-pointer" />
            </label>
            <label className="flex items-center gap-1.5">
              Gate {gateThrPct}%
              <input type="range" min={0} max={100} value={gateThrPct} onChange={(e) => { onEnsureAudio?.(); setGateThrPct(Number(e.target.value)); }} className="w-20 h-1.5 accent-rose-400 cursor-pointer" />
            </label>
          </>
        )}
        {activeModule === 'send' && (() => {
          const sendIdx = activeSlotId - 1;
          const fxRetCh = channels.find((c) => c.id === 32 + activeSlotId);
          const inputChs = channels.filter((c) => c.kind === 'input');
          const selCh = inputChs.find((c) => c.id === selectedChId) || inputChs[0];
          const quickIds = Array.from(new Set([selCh?.id ?? 8, 8, 9, 10, 1, 2].filter((id) => inputChs.some((c) => c.id === id)))).slice(0, 5);
          const activeCnt = countActiveFxSendChannels(channels, sendIdx);
          const isSof = sendsOnFaderIdx === sendIdx;
          return (
            <div className="flex flex-wrap items-center gap-2 w-full">
              <span className="text-sky-300 font-bold flex items-center gap-1">
                <SlidersHorizontal size={11} /> FX{activeSlotId} SEND ({activeCnt})
              </span>
              {quickIds.map((cid) => {
                const c = channels.find((x) => x.id === cid);
                if (!c) return null;
                const val = Math.round(c.sends?.[sendIdx] ?? c.fxSend ?? 0);
                return (
                  <label key={cid} className="flex items-center gap-1 bg-black/50 border border-slate-800 rounded px-1.5 py-0.5 text-[7px]">
                    <span className={cid === selectedChId ? 'text-amber-300 font-bold' : 'text-slate-300'}>{c.code}</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={val}
                      onChange={(e) => onUpdateChannelSend?.(cid, sendIdx, Number(e.target.value))}
                      className="w-12 h-1 accent-purple-400 cursor-pointer"
                    />
                    <span className="w-5 text-right text-purple-300">{val}</span>
                  </label>
                );
              })}
              {fxRetCh && (
                <div className="flex items-center gap-1 bg-black/50 border border-emerald-500/40 rounded px-1.5 py-0.5 text-[7px]">
                  <span className="text-emerald-300 font-bold">RET</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(fxRetCh.fader)}
                    onChange={(e) => onChangeFxReturnFader?.(fxRetCh.id, Number(e.target.value))}
                    className="w-14 h-1 accent-emerald-400 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => onToggleFxReturnMute?.(fxRetCh.id)}
                    className={`px-1 rounded font-extrabold cursor-pointer ${fxRetCh.mute ? 'bg-rose-600 text-white' : 'bg-emerald-600 text-black'}`}
                  >
                    {fxRetCh.mute ? 'M' : 'ON'}
                  </button>
                </div>
              )}
              {onToggleSof && (
                <button
                  type="button"
                  onClick={() => onToggleSof(sendIdx)}
                  className={`px-2 py-0.5 rounded border text-[7px] font-extrabold cursor-pointer ${
                    isSof ? 'bg-amber-500/30 border-amber-400 text-amber-200' : 'bg-slate-900 border-slate-700 text-sky-300'
                  }`}
                >
                  {isSof ? 'SOF ON' : 'SOF'}
                </button>
              )}
            </div>
          );
        })()}
      </div>

      {/* Bottom Module Icon Bar */}
      <div className="grid grid-cols-5 sm:grid-cols-9 bg-[#0b0d13] border-t border-slate-800">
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
