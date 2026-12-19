import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ATT_SELS,
  AUTO_FX_9_MODES,
  FX_ENGINE_OPTIONS,
  FX_PROC_MODES,
  FX_ROUTE_MODES,
  HI_FREQS,
  LO_FREQS,
  MASTER_CH_ID,
  X32_PLUGIN_CATALOG,
} from '../../data/consolePresets';
import {
  AutoFxModePreset,
  EchoBpmDivision,
  EchoParams,
  FxActiveSlot,
  FxProcMode,
  FxRackState,
  FxRouteMode,
  FxSlotId,
  FxSlotState,
  MixerChannel,
  X32FaceplateTheme,
  X32PluginCategory,
  X32PluginDef,
  XtecSideState,
  XtecState,
} from '../../types/mixer';
import {
  FxSlotClipboard,
  clampEchoParams,
  computeDelayMsFromBpm,
  computeX32PluginCurve,
  countActiveFxSendChannels,
  extractFxSlotClipboard,
  formatFxRouteBadge,
  getDefaultPluginParams,
  isDelayPluginEngine,
  mergePluginParams,
  parseAutoFxEchoParams,
  resolveX32PluginDef,
} from '../../utils/dspMath';
import { RotaryKnob } from '../Knob';
import { MeterTickPayload } from './MetersHomeView';

interface EffectsViewProps {
  channels: MixerChannel[];
  selectedChId: number;
  bpm: number;
  fxRack: FxRackState;
  xtec: XtecState;
  licenseActivated: boolean;
  licenseSerial: string;
  onOpenLicenseModal: () => void;
  onSelectSlot: (slot: FxActiveSlot) => void;
  onToggleSlotPower: (slot: FxSlotId) => void;
  onUpdateSlot: (
    slot: FxSlotId,
    patch: Partial<FxSlotState> | ((prev: FxSlotState) => Partial<FxSlotState>),
  ) => void;
  sendsOnFaderIdx?: number | null;
  onToggleSof?: (idx: number) => void;
  onUpdateChannelSend?: (chId: number, slotIdx: number, pct: number) => void;
  onToggleFxReturnMute?: (fxChId: number) => void;
  onChangeFxReturnFader?: (fxChId: number, pct: number) => void;
  onSelectVocalPreset: (preset: 'pop' | 'bolero' | 'live') => void;
  onToggleVocalStage: (id: number) => void;
  onApplyVocalChain: (chId: number) => void;
  onSelectTargetCh: (chId: number) => void;
  onUpdateXtec: (updater: (prev: XtecState) => XtecState) => void;
  onUpdateXtecSide: (patch: Partial<XtecSideState>) => void;
  onResetCapturedMode?: (modeId: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9) => void;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

const PROC_BADGE_MAP: Record<FxProcMode, string> = {
  INDEPENDENT: 'IND',
  STEREO: 'ST',
  DUAL_MONO: 'DUAL',
  PARALLEL: 'PAR',
};

const PLUGIN_CATEGORY_TABS: { id: 'ALL' | X32PluginCategory; label: string }[] = [
  { id: 'ALL', label: 'Tất cả (23)' },
  { id: 'REVERB', label: 'Reverb' },
  { id: 'DELAY', label: 'Delay / Echo' },
  { id: 'MODULATION', label: 'Mod / Pitch' },
  { id: 'DYNAMICS', label: 'Comp / Limiter' },
  { id: 'EQ_ENHANCER', label: 'EQ / Exciter' },
];

const FACEPLATE_STYLE: Record<
  X32FaceplateTheme,
  { shell: string; accent: string; stroke: string; fill: string }
> = {
  'emerald-rev': {
    shell: 'bg-gradient-to-b from-[#0a1c19] via-[#071312] to-[#050b0b] border-emerald-700/60',
    accent: 'text-emerald-300',
    stroke: '#34d399',
    fill: 'rgba(52, 211, 153, 0.2)',
  },
  'amber-delay': {
    shell: 'bg-gradient-to-b from-[#1b1408] via-[#120d06] to-[#080705] border-amber-600/60',
    accent: 'text-amber-300',
    stroke: '#f59e0b',
    fill: 'rgba(245, 158, 11, 0.2)',
  },
  'violet-mod': {
    shell: 'bg-gradient-to-b from-[#151026] via-[#0e0b1a] to-[#07060d] border-purple-600/60',
    accent: 'text-purple-300',
    stroke: '#a855f7',
    fill: 'rgba(168, 85, 247, 0.22)',
  },
  'gunmetal-76': {
    shell: 'bg-gradient-to-b from-[#1a1f28] via-[#11151c] to-[#080b0f] border-slate-600/70',
    accent: 'text-sky-300',
    stroke: '#38bdf8',
    fill: 'rgba(56, 189, 248, 0.18)',
  },
  'tube-fair': {
    shell: 'bg-gradient-to-b from-[#211812] via-[#16100c] to-[#0a0806] border-orange-700/60',
    accent: 'text-orange-300',
    stroke: '#fb923c',
    fill: 'rgba(251, 146, 60, 0.2)',
  },
  'opto-la2a': {
    shell: 'bg-gradient-to-b from-[#1e2228] via-[#14171c] to-[#0a0c10] border-slate-500/60',
    accent: 'text-amber-200',
    stroke: '#fbbf24',
    fill: 'rgba(251, 191, 36, 0.18)',
  },
  'cobalt-xtec': {
    shell: 'bg-gradient-to-b from-[#0d2238] via-[#091828] to-[#050d18] border-sky-600/70',
    accent: 'text-cyan-300',
    stroke: '#22d3ee',
    fill: 'rgba(34, 211, 238, 0.2)',
  },
  'ruby-exciter': {
    shell: 'bg-gradient-to-b from-[#240e14] via-[#17090e] to-[#0b0508] border-rose-600/60',
    accent: 'text-rose-300',
    stroke: '#f43f5e',
    fill: 'rgba(244, 63, 94, 0.2)',
  },
  'gold-combinator': {
    shell: 'bg-gradient-to-b from-[#1d190b] via-[#131107] to-[#090804] border-yellow-600/60',
    accent: 'text-yellow-300',
    stroke: '#eab308',
    fill: 'rgba(234, 179, 8, 0.2)',
  },
};

function formatParamValue(val: number, unit: string, step: number): string {
  const numStr = step < 1 ? val.toFixed(step <= 0.1 ? 1 : 2) : String(Math.round(val));
  return unit ? `${numStr}${unit}` : numStr;
}

export const EffectsView: React.FC<EffectsViewProps> = ({
  channels,
  selectedChId,
  bpm,
  fxRack,
  xtec,
  licenseActivated,
  licenseSerial,
  onOpenLicenseModal,
  onSelectSlot,
  onToggleSlotPower,
  onUpdateSlot,
  sendsOnFaderIdx = null,
  onToggleSof,
  onUpdateChannelSend,
  onToggleFxReturnMute,
  onChangeFxReturnFader,
  onSelectVocalPreset,
  onToggleVocalStage,
  onApplyVocalChain,
  onSelectTargetCh,
  onUpdateXtec,
  onUpdateXtecSide,
  onResetCapturedMode,
  registerTick,
}) => {
  const [drawerMode, setDrawerMode] = useState<'NONE' | 'NINE_MODES' | 'PLUGIN_RACK'>('NONE');
  const [pluginCatFilter, setPluginCatFilter] = useState<'ALL' | X32PluginCategory>('ALL');
  const [copiedFxSlot, setCopiedFxSlot] = useState<FxSlotClipboard | null>(null);
  const [targetFxFor9, setTargetFxFor9] = useState<FxSlotId>(
    fxRack.activeSlot === 'XTEC' ? 1 : fxRack.activeSlot,
  );
  const meterRefs = useRef<
    Record<number, { inEl: HTMLDivElement | null; outEl: HTMLDivElement | null }>
  >({});
  const fxRackRef = useRef(fxRack);
  fxRackRef.current = fxRack;

  const targetOptions = channels.filter((c) => c.kind === 'input' && c.id <= 16);
  const vocalTarget = targetOptions.some((c) => c.id === selectedChId) ? selectedChId : 8;
  const xSide = xtec[xtec.activeSide];

  useEffect(() => {
    const lastIn = [0, 0, 0, 0, 0, 0, 0, 0];
    const lastOut = [0, 0, 0, 0, 0, 0, 0, 0];
    registerTick((info) => {
      const rack = fxRackRef.current;
      for (let i = 0; i < 8; i++) {
        const slotIdx = (i + 1) as FxSlotId;
        const slotObj = rack.slots[slotIdx];
        let inPct = 6;
        let outPct = 6;

        if (slotIdx <= 4) {
          const sendIn = info.fxInLevels?.[slotIdx as 1 | 2 | 3 | 4] ?? 6;
          const retOut = info.chLevels.get(32 + slotIdx) ?? 6;
          inPct = Math.max(6, Math.round(sendIn));
          outPct = slotObj?.power ? Math.max(6, Math.round(retOut)) : 6;
        } else {
          const mappedChId =
            slotObj?.routeMode === 'INSERT_CH' && slotObj.insertTargetChId
              ? slotObj.insertTargetChId
              : MASTER_CH_ID;
          const baseLvl = info.chLevels.get(mappedChId) ?? info.masterLevelPct ?? 12;
          const lvl = !slotObj?.power
            ? 6
            : Math.max(8, Math.round(baseLvl * (0.85 + (i - 4) * 0.03)));
          inPct = Math.max(6, Math.round(lvl * 0.9));
          outPct = Math.max(6, Math.round(lvl));
        }

        const m = meterRefs.current[slotIdx];
        if (m?.inEl && lastIn[i] !== inPct) {
          lastIn[i] = inPct;
          m.inEl.style.height = `${inPct}%`;
        }
        if (m?.outEl && lastOut[i] !== outPct) {
          lastOut[i] = outPct;
          m.outEl.style.height = `${outPct}%`;
        }
      }
    });
    return () => registerTick(null);
  }, [registerTick]);

  const activeSlot = fxRack.activeSlot;
  const slotObj = activeSlot !== 'XTEC' ? fxRack.slots[activeSlot] : null;
  const activePluginDef: X32PluginDef | null = useMemo(
    () => (slotObj ? resolveX32PluginDef(X32_PLUGIN_CATALOG, slotObj.engine) : null),
    [slotObj],
  );
  const activePluginParams = useMemo(
    () => (activePluginDef && slotObj ? mergePluginParams(activePluginDef, slotObj.pluginParams) : {}),
    [activePluginDef, slotObj],
  );
  const activeCurvePts = useMemo(
    () => (activePluginDef ? computeX32PluginCurve(activePluginDef, activePluginParams, 36) : []),
    [activePluginDef, activePluginParams],
  );

  const effective9Modes = useMemo(
    () => AUTO_FX_9_MODES.map((m) => fxRack.customAutoFxModes?.[m.id] || m),
    [fxRack.customAutoFxModes],
  );
  const targetSlotForRack: FxSlotId = activeSlot === 'XTEC' ? 5 : activeSlot;
  const active9ModeId = fxRack.slots[targetFxFor9]?.presetModeId ?? 1;
  const selected9Mode =
    effective9Modes.find((m) => m.id === active9ModeId) || effective9Modes[0];

  const handleLoadX32Plugin = (slotId: FxSlotId, plugin: X32PluginDef) => {
    if (!licenseActivated) {
      onOpenLicenseModal();
      return;
    }
    const defaults = getDefaultPluginParams(plugin);
    const nextRouteMode: FxRouteMode =
      plugin.isInsertPreferred && slotId >= 5 ? 'INSERT_CH' : slotId >= 5 ? 'INSERT_CH' : 'SEND_RETURN';
    const nextInsertTarget =
      plugin.isInsertPreferred ? fxRack.slots[slotId]?.insertTargetChId || MASTER_CH_ID : undefined;
    onUpdateSlot(slotId, {
      power: true,
      engine: plugin.name,
      routeMode: nextRouteMode,
      insertTargetChId: nextInsertTarget,
      route: formatFxRouteBadge(slotId, nextRouteMode, nextInsertTarget),
      pluginParams: defaults,
      title: `${plugin.name.toUpperCase()} • ${plugin.hardwareModel.toUpperCase()}`,
      sub: plugin.summary,
    });
    onSelectSlot(slotId);
    setDrawerMode('NONE');
  };

  const handleApply9ModeToSlot = (slotId: FxSlotId, mode: AutoFxModePreset) => {
    if (slotId >= 5 && !licenseActivated) {
      onOpenLicenseModal();
      return;
    }
    const resolved = resolveX32PluginDef(X32_PLUGIN_CATALOG, mode.recommendedEngine);
    onUpdateSlot(slotId, {
      power: true,
      presetModeId: mode.id,
      engine: mode.recommendedEngine,
      p1: mode.p1,
      p2: mode.p2,
      p3: mode.p3,
      pluginParams: getDefaultPluginParams(resolved),
      echo: parseAutoFxEchoParams(mode),
      title: `MODE ${mode.id}: ${mode.name.toUpperCase()} • FX${slotId}`,
      sub: mode.desc,
    });
  };

  const updateSlotEcho = (slotId: FxSlotId, patch: Partial<EchoParams>) => {
    if (slotId >= 5 && !licenseActivated) {
      onOpenLicenseModal();
      return;
    }
    onUpdateSlot(slotId, (curSlot) => {
      const modeDefault = parseAutoFxEchoParams(
        effective9Modes.find((m) => m.id === curSlot.presetModeId) || effective9Modes[0],
      );
      const nextEcho = clampEchoParams({ ...(curSlot.echo || modeDefault), ...patch }, modeDefault);
      return {
        echo: nextEcho,
        p1: Math.round(Math.min(100, (nextEcho.delayMs / 500) * 100)),
        p2: nextEcho.repeatPct,
        p3: Math.round(((nextEcho.lpfHz - 1500) / 18500) * 100),
      };
    });
  };

  const updatePluginParam = (slotId: FxSlotId, paramKey: string, val: number) => {
    if (slotId >= 5 && !licenseActivated) {
      onOpenLicenseModal();
      return;
    }
    onUpdateSlot(slotId, (cur) => {
      const def = resolveX32PluginDef(X32_PLUGIN_CATALOG, cur.engine);
      const nextParams = { ...mergePluginParams(def, cur.pluginParams), [paramKey]: val };
      const firstP = def.params[0];
      const secondP = def.params[1];
      const normP1 = firstP ? Math.round(((nextParams[firstP.key] - firstP.min) / Math.max(0.001, firstP.max - firstP.min)) * 100) : cur.p1;
      const normP2 = secondP ? Math.round(((nextParams[secondP.key] - secondP.min) / Math.max(0.001, secondP.max - secondP.min)) * 100) : cur.p2;
      return {
        pluginParams: nextParams,
        p1: Math.max(0, Math.min(100, normP1)),
        p2: Math.max(0, Math.min(100, normP2)),
      };
    });
  };

  const renderSlotCard = (slotId: FxSlotId) => {
    const s = fxRack.slots[slotId];
    if (!s) return null;
    const isSel = activeSlot === slotId && drawerMode === 'NONE';
    const procMode = s.procMode || 'INDEPENDENT';
    const routeMode = s.routeMode || (slotId >= 5 ? 'INSERT_CH' : 'SEND_RETURN');
    const shortEng = s.engine
      .replace(/^X32\s+/i, '')
      .replace(/^XR12\s+/i, '')
      .trim();

    return (
      <div
        key={slotId}
        className={`rounded border p-1 flex flex-col justify-between gap-0.5 ${
          isSel
            ? 'bg-slate-800/90 border-amber-400'
            : slotId >= 5
              ? 'bg-[#090e19] border-slate-800'
              : 'bg-[#080c14] border-slate-800'
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={() => {
              onSelectSlot(slotId);
              setTargetFxFor9(slotId);
              setDrawerMode('NONE');
            }}
            aria-pressed={isSel}
            className="text-left text-[7.5px] font-extrabold text-sky-300 truncate flex-1 cursor-pointer"
          >
            FX{slotId} {shortEng}
          </button>
          <button
            type="button"
            onClick={() => onToggleSlotPower(slotId)}
            aria-pressed={s.power}
            className={`px-1 rounded text-[6.5px] font-extrabold cursor-pointer ${
              s.power ? 'bg-emerald-500 text-black' : 'bg-slate-800 text-slate-400'
            }`}
          >
            {s.power ? 'ON' : 'OFF'}
          </button>
        </div>
        <div className="flex items-end justify-between gap-1 h-5">
          <div className="flex gap-0.5 h-full items-end">
            <div className="w-1 h-full bg-black rounded-sm overflow-hidden flex flex-col justify-end">
              <div
                ref={(el) => {
                  meterRefs.current[slotId] = {
                    inEl: el,
                    outEl: meterRefs.current[slotId]?.outEl || null,
                  };
                }}
                className="w-full bg-emerald-400"
                style={{ height: '14%' }}
              />
            </div>
            <div className="w-1 h-full bg-black rounded-sm overflow-hidden flex flex-col justify-end">
              <div
                ref={(el) => {
                  meterRefs.current[slotId] = {
                    inEl: meterRefs.current[slotId]?.inEl || null,
                    outEl: el,
                  };
                }}
                className="w-full bg-sky-400"
                style={{ height: '16%' }}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onSelectSlot(slotId);
              setTargetFxFor9(slotId);
              setDrawerMode('NONE');
            }}
            className="text-[6.5px] font-mono-tech text-slate-300 hover:text-white truncate text-right cursor-pointer flex flex-col items-end leading-tight"
          >
            <span className="text-amber-300 font-bold">
              {PROC_BADGE_MAP[procMode]} · {slotId === 6 || s.engine.includes('Ultimo') ? s.ratio : `${Math.round(s.p1)}/${Math.round(s.p2)}%`}
            </span>
            <span className="truncate max-w-full text-slate-400">
              {formatFxRouteBadge(slotId, routeMode, s.insertTargetChId)}
            </span>
          </button>
        </div>
      </div>
    );
  };

  const filteredCatalog = useMemo(() => {
    if (pluginCatFilter === 'ALL') return X32_PLUGIN_CATALOG;
    return X32_PLUGIN_CATALOG.filter((p) => p.category === pluginCatFilter);
  }, [pluginCatFilter]);

  const categorizedSelectGroups = useMemo(
    () => [
      { label: 'X32 Compact · Reverb', items: X32_PLUGIN_CATALOG.filter((p) => p.category === 'REVERB') },
      { label: 'X32 Compact · Delay & Echo', items: X32_PLUGIN_CATALOG.filter((p) => p.category === 'DELAY') },
      { label: 'X32 Compact · Modulation & Pitch', items: X32_PLUGIN_CATALOG.filter((p) => p.category === 'MODULATION') },
      { label: 'X32 Compact · Dynamics & Limiter', items: X32_PLUGIN_CATALOG.filter((p) => p.category === 'DYNAMICS') },
      { label: 'X32 Compact · EQ & Enhancers', items: X32_PLUGIN_CATALOG.filter((p) => p.category === 'EQ_ENHANCER') },
      {
        label: 'XR12 Legacy Engines',
        items: FX_ENGINE_OPTIONS.filter((e) => e.startsWith('XR12')).map((name) => ({ id: name, name })),
      },
    ],
    [],
  );

  return (
    <div className="relative flex-1 min-h-0 flex flex-col gap-1.5 overflow-y-auto pr-0.5">
      {!licenseActivated && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 bg-amber-950/35 border border-amber-500/45 rounded px-2 py-1 shrink-0">
          <div className="flex items-center gap-1.5 text-[7.5px] text-amber-200">
            <span className="font-extrabold text-amber-300">FX1–FX4 Send/Return đang hoạt động trực tiếp</span>
            <span className="text-slate-300 hidden sm:inline">· Serial {licenseSerial} · Nhập Key để mở 23 Plugin, 9 Mode Pro, Xtec &amp; FX5–FX8.</span>
          </div>
          <button
            type="button"
            onClick={onOpenLicenseModal}
            className="hw-btn active-orange px-2 py-0.5 rounded text-[7px] font-extrabold shrink-0"
          >
            🔑 Nhập Key Pro
          </button>
        </div>
      )}

      {/* Top 8-Slot X32 Compact FX Rack (FX1-FX4 Send/Ret + FX5-FX8 Insert) + XTEC Card */}
      <div className="grid grid-cols-5 gap-1 shrink-0">
        {([1, 2, 3, 4] as const).map(renderSlotCard)}

        {/* Dual Xtec EQ1 Quick Card */}
        <button
          type="button"
          onClick={() => {
            onSelectSlot('XTEC');
            setDrawerMode('NONE');
          }}
          aria-pressed={activeSlot === 'XTEC' && drawerMode === 'NONE'}
          className={`rounded border p-1 flex flex-col justify-between text-left cursor-pointer ${
            activeSlot === 'XTEC' && drawerMode === 'NONE'
              ? 'bg-sky-900/55 border-sky-400'
              : 'bg-[#081526] border-sky-900'
          }`}
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-[7.5px] font-extrabold text-sky-300">TUBE XTEC</span>
            <span
              className={`px-1 rounded text-[6.5px] font-extrabold ${
                xtec.active ? 'bg-emerald-500 text-black' : 'bg-slate-800 text-slate-400'
              }`}
            >
              {xtec.active ? 'IN' : 'BYP'}
            </span>
          </div>
          <div className="text-[8px] font-extrabold text-white truncate">Dual Xtec EQ1</div>
          <div className="text-[6.5px] font-mono-tech text-sky-200 truncate">
            SIDE {xtec.activeSide} · {xtec.transformer ? 'TRAFO' : 'CLEAN'}
          </div>
        </button>

        {([5, 6, 7, 8] as const).map(renderSlotCard)}

        {/* X32 Plugin Catalog Toggle Card */}
        <button
          type="button"
          onClick={() =>
            setDrawerMode((m) => (m === 'PLUGIN_RACK' ? 'NONE' : 'PLUGIN_RACK'))
          }
          aria-pressed={drawerMode === 'PLUGIN_RACK'}
          className={`rounded border p-1 flex flex-col justify-between text-left cursor-pointer ${
            drawerMode === 'PLUGIN_RACK'
              ? 'bg-amber-900/45 border-amber-400'
              : 'bg-[#111724] border-slate-700 hover:border-amber-400/60'
          }`}
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-[7.5px] font-extrabold text-amber-300">X32 COMPACT</span>
            <span className="text-[6.5px] font-mono-tech font-bold text-slate-300">23 FX</span>
          </div>
          <div className="text-[8px] font-extrabold text-white truncate">Kho Plugin FX</div>
          <div className="text-[6.5px] text-slate-300 truncate">
            {drawerMode === 'PLUGIN_RACK' ? 'Đang mở danh sách' : 'Chon plugin FX1–FX8'}
          </div>
        </button>
      </div>

      {/* Quick Bar: 9 Auto Effects + X32 Plugin Suite Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 bg-[#080c14] border border-slate-800 rounded px-2 py-1 shrink-0">
        <div className="flex items-center gap-1">
          <span className="text-[7.5px] font-extrabold text-amber-300 whitespace-nowrap shrink-0">
            9 Mode Tự Động:
          </span>
          {([1, 2, 3, 4] as const).map((sId) => {
            const mId = fxRack.slots[sId]?.presetModeId ?? 1;
            const isTarget = targetFxFor9 === sId;
            return (
              <button
                key={sId}
                type="button"
                onClick={() => {
                  setTargetFxFor9(sId);
                  onSelectSlot(sId);
                  setDrawerMode('NINE_MODES');
                }}
                aria-pressed={drawerMode === 'NINE_MODES' && isTarget}
                className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold whitespace-nowrap shrink-0 ${
                  drawerMode === 'NINE_MODES' && isTarget ? 'active-orange' : ''
                }`}
              >
                FX{sId}: M{mId}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              setDrawerMode((m) => (m === 'PLUGIN_RACK' ? 'NONE' : 'PLUGIN_RACK'))
            }
            aria-pressed={drawerMode === 'PLUGIN_RACK'}
            className={`hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold whitespace-nowrap shrink-0 ${
              drawerMode === 'PLUGIN_RACK' ? 'active-orange' : 'text-amber-300'
            }`}
          >
            {drawerMode === 'PLUGIN_RACK' ? 'Đóng Kho Plugin' : 'Bộ Plugin X32 Compact'}
          </button>
          <button
            type="button"
            onClick={() =>
              setDrawerMode((m) => (m === 'NINE_MODES' ? 'NONE' : 'NINE_MODES'))
            }
            aria-pressed={drawerMode === 'NINE_MODES'}
            className={`hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold whitespace-nowrap shrink-0 ${
              drawerMode === 'NINE_MODES' ? 'active-blue' : 'text-emerald-300'
            }`}
          >
            {drawerMode === 'NINE_MODES' ? 'Đóng 9 Mode' : 'Mở 9 Bộ Effects'}
          </button>
        </div>
      </div>

      {/* X32 COMPACT PLUGIN RACK BROWSER */}
      {drawerMode === 'PLUGIN_RACK' ? (
        <div className="bg-[#0b0e14] border border-slate-700 rounded-md p-2 flex flex-col gap-1.5 flex-1 min-h-0 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800 pb-1">
            <div>
              <div className="text-[9.5px] font-extrabold text-white">
                Kho Plugin Mixer X32 Compact — Nạp vào{' '}
                <span className="text-amber-300">FX{targetSlotForRack}</span>
              </div>
              <div className="text-[7px] text-slate-400">
                Chọn 1 trong 8 khe FX1–FX8 phía trên rồi bấm vào plugin bên dưới để nạp thuật toán DSP.
              </div>
            </div>
            <div className="flex items-center gap-1">
              {([1, 2, 3, 4, 5, 6, 7, 8] as const).map((sId) => (
                <button
                  key={sId}
                  type="button"
                  onClick={() => onSelectSlot(sId)}
                  aria-pressed={targetSlotForRack === sId}
                  className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${
                    targetSlotForRack === sId ? 'active-blue' : ''
                  }`}
                >
                  FX{sId}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setDrawerMode('NONE')}
                className="hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold active-red"
              >
                Xong
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 bg-[#070a10] p-1 rounded border border-slate-800">
            {PLUGIN_CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPluginCatFilter(tab.id)}
                aria-pressed={pluginCatFilter === tab.id}
                className={`px-2 py-0.5 rounded text-[7px] font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  pluginCatFilter === tab.id
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5">
            {filteredCatalog.map((plugin) => {
              const curEng = fxRack.slots[targetSlotForRack]?.engine;
              const isLoaded =
                curEng === plugin.name ||
                resolveX32PluginDef(X32_PLUGIN_CATALOG, curEng || '').id === plugin.id;
              const theme = FACEPLATE_STYLE[plugin.faceplateTheme];
              return (
                <button
                  key={plugin.id}
                  type="button"
                  onClick={() => handleLoadX32Plugin(targetSlotForRack, plugin)}
                  aria-pressed={isLoaded}
                  className={`rounded border text-left p-1.5 flex flex-col justify-between gap-1 cursor-pointer transition ${
                    isLoaded
                      ? 'bg-slate-800/90 border-amber-400 ring-1 ring-amber-400/50'
                      : 'bg-[#121620] border-slate-800 hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-start justify-between gap-1">
                    <span className={`text-[8.5px] font-extrabold truncate ${theme.accent}`}>
                      {plugin.name}
                    </span>
                    <span className="text-[6.5px] font-mono-tech text-slate-400 shrink-0">
                      {plugin.isInsertPreferred ? 'INS' : 'SR'}
                    </span>
                  </div>
                  <div className="text-[6.5px] font-mono-tech text-slate-300 truncate">
                    {plugin.hardwareModel} · {plugin.category}
                  </div>
                  <div className="text-[6.5px] text-slate-400 line-clamp-2 leading-snug">
                    {plugin.summary}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : drawerMode === 'NINE_MODES' ? (
        /* 9-Mode Auto Effect Matrix */
        <div className="bg-[#0b0e14] border border-slate-700 rounded-md p-2 flex flex-col gap-1.5 flex-1 min-h-0 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-800 pb-1">
            <div>
              <div className="text-[9.5px] font-extrabold text-white">
                Hiệu chỉnh Effect tự động — chọn 1 trong 9 mode cho{' '}
                <span className="text-amber-300">FX{targetFxFor9}</span>
              </div>
              <div className="text-[7px] text-slate-400">
                Bấm vào một mode để nạp ngay thông số Echo/Reverb cho FX{targetFxFor9}. Sau đó có thể chỉnh tinh từng FX1–FX8.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDrawerMode('NONE')}
              className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold active-red"
            >
              Xong
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {effective9Modes.map((m) => {
              const isSel = active9ModeId === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleApply9ModeToSlot(targetFxFor9, m)}
                  aria-pressed={isSel}
                  className={`rounded border text-left p-1.5 flex flex-col gap-1 transition cursor-pointer ${
                    isSel
                      ? 'bg-[#1f2633] ring-1 ring-amber-400 border-amber-400'
                      : 'bg-[#161a22] border-slate-700/80 hover:border-slate-500'
                  }`}
                  style={{ borderTopWidth: '3px', borderTopColor: m.accentColor }}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-4 h-4 rounded-full flex items-center justify-center text-[8px] font-extrabold text-white shrink-0"
                      style={{ backgroundColor: m.accentColor }}
                    >
                      {m.id}
                    </span>
                    <span className="text-[8.5px] font-extrabold text-white truncate flex-1">
                      {m.name}
                    </span>
                    {m.roomCaptured && (
                      <span className="px-1 py-0.2 rounded bg-cyan-500/20 border border-cyan-400/50 text-[5.5px] font-mono-tech font-extrabold text-cyan-300 shrink-0">
                        PHÒNG
                      </span>
                    )}
                  </div>
                  <div className="text-[6.5px] text-slate-400 truncate">{m.sub}</div>
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1 text-[6.5px]">
                      <span className="w-9 text-slate-300">Echo</span>
                      <div className="flex-1 h-1.5 bg-[#090c11] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-orange-500 rounded-full"
                          style={{ width: `${m.echoPct}%` }}
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-1 text-[6.5px]">
                      <span className="w-9 text-slate-300">Reverb</span>
                      <div className="flex-1 h-1.5 bg-[#090c11] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-purple-500 rounded-full"
                          style={{ width: `${m.reverbPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div
            className="bg-[#12161f] border border-slate-700 rounded p-2 text-[7.5px]"
            style={{ borderTopWidth: '2px', borderTopColor: selected9Mode.accentColor }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="font-extrabold text-white text-[8.5px] flex items-center gap-1.5 flex-wrap">
                <span>
                  Mode {selected9Mode.id}: {selected9Mode.name} (Đang gắn cho FX{targetFxFor9})
                </span>
                {selected9Mode.roomCaptured && (
                  <span className="px-1.5 py-0.2 rounded bg-cyan-500/20 border border-cyan-400/50 text-[6.5px] font-mono-tech text-cyan-200">
                    ĐO TỪ PHÒNG {selected9Mode.capturedAt ? `· ${selected9Mode.capturedAt}` : ''}
                  </span>
                )}
              </div>
              {selected9Mode.roomCaptured && onResetCapturedMode && (
                <button
                  type="button"
                  onClick={() => onResetCapturedMode(selected9Mode.id)}
                  className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-bold text-rose-300 shrink-0"
                >
                  Khôi phục gốc
                </button>
              )}
            </div>
            <div className="text-slate-300 mb-1.5">{selected9Mode.desc}</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-0.5 font-mono-tech text-[7px]">
              <div><span className="text-slate-400">Echo Level/Dir:</span> <strong className="text-white">{selected9Mode.echoLevelDirect}</strong></div>
              <div><span className="text-slate-400">Echo Delay·Rep:</span> <strong className="text-white">{selected9Mode.echoDelayMs}ms · {selected9Mode.echoRepeatPct}%</strong></div>
              <div><span className="text-slate-400">Echo Pre-dly:</span> <strong className="text-white">{selected9Mode.echoPreDelayMs} ms</strong></div>
              <div><span className="text-slate-400">Echo HPF·LPF:</span> <strong className="text-white">{selected9Mode.echoHpfLpf}</strong></div>
              <div><span className="text-slate-400">Reverb Lvl/Dir:</span> <strong className="text-white">{selected9Mode.reverbLevelDirect}</strong></div>
              <div><span className="text-slate-400">Reverb Time:</span> <strong className="text-white">{selected9Mode.reverbTimeSec.toFixed(2)}s · {selected9Mode.reverbPreDelayMs}ms</strong></div>
              <div><span className="text-slate-400">R CH Delay/Pre:</span> <strong className="text-white">{selected9Mode.rChDelayPre}</strong></div>
              <div><span className="text-slate-400">Reverb HPF·LPF:</span> <strong className="text-white">{selected9Mode.reverbHpfLpf}</strong></div>
            </div>
          </div>
        </div>
      ) : activeSlot === 'XTEC' || activePluginDef?.id === 'x32_dual_xtec_eq1' ? (
        /* Authentic Blue Pultec Dual Xtec EQ1 Faceplate */
        <div className="xtec-faceplate rounded-md p-2 flex flex-col gap-2 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-300/30 pb-1">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-extrabold tracking-wider text-white uppercase">
                DUAL XTEC EQ1 • VINTAGE TUBE PROGRAM EQUALIZER
              </span>
              <span className="text-[8px] font-mono-tech text-sky-100 bg-black/30 px-1.5 py-0.5 rounded">
                SIDE {xtec.activeSide}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onUpdateXtec((p) => ({ ...p, activeSide: 'A' }))}
                aria-pressed={xtec.activeSide === 'A'}
                className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold ${xtec.activeSide === 'A' ? 'active-blue' : ''}`}
              >
                SIDE A (MAIN)
              </button>
              <button
                type="button"
                onClick={() => onUpdateXtec((p) => ({ ...p, activeSide: 'B' }))}
                aria-pressed={xtec.activeSide === 'B'}
                className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold ${xtec.activeSide === 'B' ? 'active-blue' : ''}`}
              >
                SIDE B (BASS)
              </button>
              <button
                type="button"
                onClick={() => onUpdateXtec((p) => ({ ...p, transformer: !p.transformer }))}
                aria-pressed={xtec.transformer}
                className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold ${xtec.transformer ? 'active-yellow' : ''}`}
              >
                TRAFO
              </button>
              <button
                type="button"
                onClick={() => onUpdateXtec((p) => ({ ...p, active: !p.active }))}
                aria-pressed={xtec.active}
                className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold ${xtec.active ? 'active-green' : ''}`}
              >
                {xtec.active ? 'EQ IN' : 'BYPASS'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-9 gap-1.5 items-center">
            <div className="flex flex-col items-center">
              <RotaryKnob
                label="XTEC GAIN"
                variant="xtec"
                value={xSide.gain}
                min={-6}
                max={6}
                defVal={0}
                size="md"
                onChange={(v) => onUpdateXtecSide({ gain: v })}
              />
              <span className="text-[7px] font-extrabold text-white mt-0.5">GAIN</span>
              <span className="text-[7px] font-mono-tech text-sky-100">{xSide.gain.toFixed(1)}dB</span>
            </div>
            <div className="flex flex-col items-center">
              <RotaryKnob
                label="LO BOOST"
                variant="xtec"
                value={xSide.loBoost}
                min={0}
                max={10}
                defVal={4.5}
                size="md"
                onChange={(v) => onUpdateXtecSide({ loBoost: v })}
              />
              <span className="text-[7px] font-extrabold text-white mt-0.5">LO BOOST</span>
              <span className="text-[7px] font-mono-tech text-sky-100">{xSide.loBoost.toFixed(1)}</span>
            </div>
            <div className="flex flex-col items-center">
              <RotaryKnob
                label="LO ATT"
                variant="xtec"
                value={xSide.loAtt}
                min={0}
                max={10}
                defVal={3.3}
                size="md"
                onChange={(v) => onUpdateXtecSide({ loAtt: v })}
              />
              <span className="text-[7px] font-extrabold text-white mt-0.5">LO ATTEN</span>
              <span className="text-[7px] font-mono-tech text-sky-100">{xSide.loAtt.toFixed(1)}</span>
            </div>
            <div className="flex flex-col items-center">
              <RotaryKnob
                label="LO FREQ"
                variant="xtec"
                value={xSide.loFreqIdx}
                min={0}
                max={3}
                step={1}
                defVal={1}
                size="sm"
                onChange={(v) => onUpdateXtecSide({ loFreqIdx: Math.round(v) })}
              />
              <span className="text-[7px] font-extrabold text-white mt-0.5">LO CPS</span>
              <span className="text-[7px] font-mono-tech text-amber-200">
                {LO_FREQS[Math.round(xSide.loFreqIdx)] || 30}Hz
              </span>
            </div>
            <div className="flex flex-col items-center">
              <RotaryKnob
                label="HI BW"
                variant="xtec"
                value={xSide.hiBw}
                min={0}
                max={10}
                defVal={5}
                size="md"
                onChange={(v) => onUpdateXtecSide({ hiBw: v })}
              />
              <span className="text-[7px] font-extrabold text-white mt-0.5">BANDWIDTH</span>
              <span className="text-[7px] font-mono-tech text-sky-100">{xSide.hiBw.toFixed(1)}</span>
            </div>
            <div className="flex flex-col items-center">
              <RotaryKnob
                label="HI BOOST"
                variant="xtec"
                value={xSide.hiBoost}
                min={0}
                max={10}
                defVal={5}
                size="md"
                onChange={(v) => onUpdateXtecSide({ hiBoost: v })}
              />
              <span className="text-[7px] font-extrabold text-white mt-0.5">HI BOOST</span>
              <span className="text-[7px] font-mono-tech text-sky-100">{xSide.hiBoost.toFixed(1)}</span>
            </div>
            <div className="flex flex-col items-center">
              <RotaryKnob
                label="HI FREQ"
                variant="xtec"
                value={xSide.hiFreqIdx}
                min={0}
                max={6}
                step={1}
                defVal={3}
                size="sm"
                onChange={(v) => onUpdateXtecSide({ hiFreqIdx: Math.round(v) })}
              />
              <span className="text-[7px] font-extrabold text-white mt-0.5">HI KCS</span>
              <span className="text-[7px] font-mono-tech text-amber-200">
                {((HI_FREQS[Math.round(xSide.hiFreqIdx)] || 8000) / 1000).toFixed(0)}kHz
              </span>
            </div>
            <div className="flex flex-col items-center">
              <RotaryKnob
                label="HI ATT"
                variant="xtec"
                value={xSide.hiAtt}
                min={0}
                max={10}
                defVal={1.5}
                size="md"
                onChange={(v) => onUpdateXtecSide({ hiAtt: v })}
              />
              <span className="text-[7px] font-extrabold text-white mt-0.5">HI ATTEN</span>
              <span className="text-[7px] font-mono-tech text-sky-100">{xSide.hiAtt.toFixed(1)}</span>
            </div>
            <div className="flex flex-col items-center">
              <RotaryKnob
                label="ATT SEL"
                variant="xtec"
                value={xSide.attSel}
                min={0}
                max={2}
                step={1}
                defVal={1}
                size="sm"
                onChange={(v) => onUpdateXtecSide({ attSel: Math.round(v) })}
              />
              <span className="text-[7px] font-extrabold text-white mt-0.5">ATT SEL</span>
              <span className="text-[7px] font-mono-tech text-amber-200">
                {ATT_SELS[Math.round(xSide.attSel)] || '10k'}
              </span>
            </div>
          </div>
        </div>
      ) : (
        slotObj &&
        activePluginDef && (
          /* X32 COMPACT PLUGIN HARDWARE FACEPLATE & TELEMETRY */
          <div
            className={`rounded-md border p-2 flex flex-col gap-1.5 shrink-0 ${
              FACEPLATE_STYLE[activePluginDef.faceplateTheme].shell
            }`}
          >
            {/* Header Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-1">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[9.5px] font-extrabold tracking-wide ${
                      FACEPLATE_STYLE[activePluginDef.faceplateTheme].accent
                    }`}
                  >
                    FX{activeSlot} · {activePluginDef.name}
                  </span>
                  <span className="text-[7px] font-mono-tech text-slate-300">
                    {activePluginDef.hardwareModel} · {activePluginDef.category}
                  </span>
                </div>
                <div className="text-[7px] text-slate-300 truncate">{activePluginDef.summary}</div>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <select
                  aria-label={`Thuật toán FX${activeSlot}`}
                  value={slotObj.engine}
                  onChange={(e) => {
                    const eng = e.target.value;
                    const resolved = resolveX32PluginDef(X32_PLUGIN_CATALOG, eng);
                    onUpdateSlot(activeSlot, {
                      engine: eng,
                      pluginParams: getDefaultPluginParams(resolved),
                      title: `${eng.toUpperCase()} • FX${activeSlot}`,
                      sub: resolved.summary,
                    });
                  }}
                  className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[7.5px] font-bold text-sky-300"
                >
                  {categorizedSelectGroups.map((grp) => (
                    <optgroup key={grp.label} label={grp.label}>
                      {grp.items.map((item) => (
                        <option key={item.id} value={item.name}>
                          {item.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>

                <select
                  aria-label={`Kiểu định tuyến FX${activeSlot}`}
                  value={slotObj.routeMode || 'SEND_RETURN'}
                  onChange={(e) => {
                    const rm = e.target.value as FxRouteMode;
                    const insId =
                      rm === 'INSERT_CH' ? slotObj.insertTargetChId || MASTER_CH_ID : undefined;
                    onUpdateSlot(activeSlot, {
                      routeMode: rm,
                      insertTargetChId: insId,
                      route: formatFxRouteBadge(activeSlot, rm, insId),
                    });
                  }}
                  className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[7.5px] font-bold text-emerald-300"
                >
                  {FX_ROUTE_MODES.map((rm) => (
                    <option key={rm.id} value={rm.id}>
                      {rm.label}
                    </option>
                  ))}
                </select>

                {slotObj.routeMode === 'INSERT_CH' && (
                  <select
                    aria-label={`Kênh Insert FX${activeSlot}`}
                    value={slotObj.insertTargetChId ?? MASTER_CH_ID}
                    onChange={(e) => {
                      const chId = Number(e.target.value);
                      onUpdateSlot(activeSlot, {
                        insertTargetChId: chId,
                        route: formatFxRouteBadge(activeSlot, 'INSERT_CH', chId),
                      });
                    }}
                    className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[7.5px] font-bold text-amber-300"
                  >
                    <option value={MASTER_CH_ID}>MAIN L/R</option>
                    {targetOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} {c.name}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => setCopiedFxSlot(extractFxSlotClipboard(slotObj))}
                  title={`Copy cấu hình plugin FX${activeSlot}`}
                  className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-cyan-300"
                >
                  Copy
                </button>
                <button
                  type="button"
                  disabled={!copiedFxSlot}
                  onClick={() => {
                    if (!copiedFxSlot) return;
                    if (activeSlot >= 5 && !licenseActivated) {
                      onOpenLicenseModal();
                      return;
                    }
                    onUpdateSlot(activeSlot, {
                      engine: copiedFxSlot.engine,
                      procMode: copiedFxSlot.procMode,
                      ratio: copiedFxSlot.ratio,
                      p1: copiedFxSlot.p1,
                      p2: copiedFxSlot.p2,
                      p3: copiedFxSlot.p3,
                      pluginParams: copiedFxSlot.pluginParams
                        ? { ...copiedFxSlot.pluginParams }
                        : undefined,
                      echo: copiedFxSlot.echo ? { ...copiedFxSlot.echo } : undefined,
                      presetModeId: copiedFxSlot.presetModeId,
                      title: `${copiedFxSlot.engine.toUpperCase()} • FX${activeSlot}`,
                      sub: copiedFxSlot.sub,
                    });
                  }}
                  title={
                    copiedFxSlot
                      ? `Paste "${copiedFxSlot.engine}" vào FX${activeSlot}`
                      : 'Chưa copy FX slot nào'
                  }
                  className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-sky-300 ${
                    !copiedFxSlot ? 'opacity-40 cursor-not-allowed' : ''
                  }`}
                >
                  Paste
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSlot(activeSlot, {
                      pluginParams: getDefaultPluginParams(activePluginDef),
                    })
                  }
                  className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-emerald-300"
                >
                  Reset
                </button>
              </div>
            </div>

            {/* Processing Mode & 1176 Ratio Row */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-black/45 border border-white/10 rounded px-2 py-1">
              <div className="flex items-center gap-1">
                <span className="text-[7px] font-extrabold text-slate-400 mr-1">
                  Chế độ FX{activeSlot}:
                </span>
                {FX_PROC_MODES.map((m) => {
                  const isAct = (slotObj.procMode || 'INDEPENDENT') === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onUpdateSlot(activeSlot, { procMode: m.id })}
                      aria-pressed={isAct}
                      className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${
                        isAct ? 'active-blue' : ''
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>

              {(activePluginDef.id === 'x32_ultimo_comp' ||
                slotObj.engine.includes('Studio 76')) && (
                <div className="flex items-center gap-1">
                  <span className="text-[7px] font-bold text-slate-400">1176 RATIO:</span>
                  {(['4:1', '8:1', '12:1', 'ALL'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => onUpdateSlot(activeSlot, { ratio: r })}
                      aria-pressed={slotObj.ratio === r}
                      className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${
                        slotObj.ratio === r ? 'active-orange' : ''
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Live FX1-FX4 Send & Return Mixer Strip */}
            {typeof activeSlot === 'number' &&
              activeSlot <= 4 &&
              (() => {
                const sendBusIdx = activeSlot - 1;
                const fxRetCh = channels.find((c) => c.id === 32 + activeSlot);
                const selInputCh =
                  channels.find((c) => c.id === selectedChId && c.kind === 'input') ||
                  channels.find((c) => c.id === 8) ||
                  channels[0];
                const selSendPct = selInputCh?.sends?.[sendBusIdx] ?? selInputCh?.fxSend ?? 0;
                const isSofActive = sendsOnFaderIdx === sendBusIdx;
                const quickSendIds = Array.from(
                  new Set([selInputCh?.id ?? 8, 8, 9, 10, 11, 2].filter((id) => id >= 1 && id <= 32)),
                ).slice(0, 6);

                const activeSendCount = countActiveFxSendChannels(channels, sendBusIdx);
                const routeIssue = !slotObj.power
                  ? `FX${activeSlot} đang OFF`
                  : slotObj.routeMode === 'INSERT_CH'
                    ? `Đang ở chế độ INSERT (không nhận Send)`
                    : fxRetCh?.mute
                      ? `Return FX${activeSlot} đang MUTE`
                      : fxRetCh && fxRetCh.fader <= 0
                        ? `Return FX${activeSlot} ở 0%`
                        : selInputCh?.mute
                          ? `${selInputCh.code} đang MUTE`
                          : activeSendCount === 0
                            ? 'Chưa có kênh Send > 0%'
                            : null;

                return (
                  <div className="bg-[#060b14] border border-sky-500/35 rounded p-1.5 flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[7.5px] font-extrabold text-sky-300 uppercase">
                          Send → FX{activeSlot} → Return
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${
                            routeIssue
                              ? 'bg-amber-950/70 border border-amber-500/50 text-amber-300'
                              : 'bg-emerald-950/70 border border-emerald-500/50 text-emerald-300'
                          }`}
                        >
                          {routeIssue ?? `Đang nhận ${activeSendCount} kênh`}
                        </span>
                        {selInputCh && onUpdateChannelSend && (
                          <div className="flex items-center gap-1 bg-black/50 border border-slate-800 rounded px-1.5 py-0.5">
                            <span className="text-[7px] font-bold text-amber-300">
                              {selInputCh.code} ({selInputCh.name}):
                            </span>
                            <input
                              type="range"
                              aria-label={`Send ${selInputCh.code} sang FX${activeSlot}`}
                              min={0}
                              max={100}
                              step={1}
                              value={Math.round(selSendPct)}
                              onChange={(e) =>
                                onUpdateChannelSend(selInputCh.id, sendBusIdx, Number(e.target.value))
                              }
                              className="w-20 h-1.5 accent-purple-400 cursor-pointer"
                            />
                            <span className="text-[7px] font-mono-tech font-bold text-purple-300 w-7 text-right">
                              {Math.round(selSendPct)}%
                            </span>
                            {[0, 45, 80].map((presetPct) => (
                              <button
                                key={presetPct}
                                type="button"
                                onClick={() =>
                                  onUpdateChannelSend(selInputCh.id, sendBusIdx, presetPct)
                                }
                                className="hw-btn px-1 py-0.2 rounded text-[6.5px] font-bold text-slate-300"
                              >
                                {presetPct}%
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        {fxRetCh && onChangeFxReturnFader && (
                          <div className="flex items-center gap-1 bg-black/50 border border-slate-800 rounded px-1.5 py-0.5">
                            <span className="text-[7px] font-bold text-emerald-300">
                              RET FX{activeSlot}:
                            </span>
                            <input
                              type="range"
                              aria-label={`Return Fader FX${activeSlot}`}
                              min={0}
                              max={100}
                              step={1}
                              value={Math.round(fxRetCh.fader)}
                              onChange={(e) =>
                                onChangeFxReturnFader(fxRetCh.id, Number(e.target.value))
                              }
                              className="w-20 h-1.5 accent-emerald-400 cursor-pointer"
                            />
                            <span className="text-[7px] font-mono-tech font-bold text-emerald-300 w-7 text-right">
                              {Math.round(fxRetCh.fader)}%
                            </span>
                            {onToggleFxReturnMute && (
                              <button
                                type="button"
                                onClick={() => onToggleFxReturnMute(fxRetCh.id)}
                                aria-pressed={fxRetCh.mute}
                                className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${
                                  fxRetCh.mute ? 'active-red' : 'text-slate-300'
                                }`}
                              >
                                {fxRetCh.mute ? 'MUTED' : 'ON'}
                              </button>
                            )}
                          </div>
                        )}

                        {onToggleSof && (
                          <button
                            type="button"
                            onClick={() => onToggleSof(sendBusIdx)}
                            aria-pressed={isSofActive}
                            title="Biến 32 fader bên dưới thành cần gạt Send sang FX này"
                            className={`hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold ${
                              isSofActive ? 'active-orange' : 'text-sky-300'
                            }`}
                          >
                            {isSofActive ? `SOF FX${activeSlot} ON` : `SOF FX${activeSlot}`}
                          </button>
                        )}
                      </div>
                    </div>

                    {onUpdateChannelSend && (
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1">
                        {quickSendIds.map((chId) => {
                          const ch = channels.find((x) => x.id === chId);
                          if (!ch) return null;
                          const val = Math.round(ch.sends?.[sendBusIdx] ?? ch.fxSend ?? 0);
                          return (
                            <label
                              key={ch.id}
                              className={`rounded border px-1.5 py-0.5 flex flex-col gap-0.5 ${
                                ch.id === selectedChId
                                  ? 'bg-purple-950/35 border-purple-400/60'
                                  : 'bg-[#04070d] border-slate-800'
                              }`}
                            >
                              <div className="flex items-center justify-between text-[6.5px]">
                                <span className="font-bold text-slate-200 truncate">
                                  {ch.code} {ch.name}
                                </span>
                                <span className="font-mono-tech font-bold text-purple-300 ml-1">
                                  {val}%
                                </span>
                              </div>
                              <input
                                type="range"
                                aria-label={`Gửi ${ch.code} sang FX${activeSlot}`}
                                min={0}
                                max={100}
                                step={1}
                                value={val}
                                onChange={(e) =>
                                  onUpdateChannelSend(ch.id, sendBusIdx, Number(e.target.value))
                                }
                                className="w-full h-1 accent-purple-400 cursor-pointer"
                              />
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

            {/* Main Hardware Interior: SVG Visualizer + 6 Dedicated Plugin Rotary Knobs */}
            <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-2 items-center border-b border-white/10 pb-1.5">
              {/* Hardware Telemetry Graph */}
              <div className="bg-[#05080f] border border-slate-800 rounded p-1.5 flex flex-col gap-1">
                <div className="flex items-center justify-between text-[6.5px] font-mono-tech text-slate-400">
                  <span>{activePluginDef.category} RESPONSE</span>
                  <button
                    type="button"
                    aria-pressed={slotObj.power}
                    onClick={() => onToggleSlotPower(activeSlot)}
                    title={`Bật/tắt FX${activeSlot}`}
                    className={`px-1.5 py-0.5 rounded border text-[6.5px] font-extrabold cursor-pointer transition ${
                      slotObj.power
                        ? 'bg-emerald-950/70 border-emerald-500/60 text-emerald-300 hover:bg-emerald-900/70'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                    }`}
                  >
                    {slotObj.power ? 'ACTIVE' : 'BYPASS'}
                  </button>
                </div>
                <svg
                  viewBox="0 0 180 62"
                  className="w-full h-[58px] bg-[#04060b] rounded border border-slate-900"
                  aria-hidden="true"
                >
                  <line x1="0" y1="31" x2="180" y2="31" stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
                  <line x1="60" y1="0" x2="60" y2="62" stroke="rgba(148,163,184,0.1)" strokeWidth="1" />
                  <line x1="120" y1="0" x2="120" y2="62" stroke="rgba(148,163,184,0.1)" strokeWidth="1" />
                  {activePluginDef.category === 'DELAY' ? (
                    activeCurvePts.map((v, idx) => {
                      const x = 4 + (idx / activeCurvePts.length) * 172;
                      const h = Math.max(2, v * 52);
                      return (
                        <rect
                          key={idx}
                          x={x}
                          y={58 - h}
                          width="3"
                          height={h}
                          rx="1"
                          fill={FACEPLATE_STYLE[activePluginDef.faceplateTheme].stroke}
                          opacity={v > 0.08 ? 0.92 : 0.25}
                        />
                      );
                    })
                  ) : (
                    <>
                      <polygon
                        points={`0,60 ${activeCurvePts
                          .map((v, i) => `${(i / (activeCurvePts.length - 1)) * 180},${58 - v * 52}`)
                          .join(' ')} 180,60`}
                        fill={FACEPLATE_STYLE[activePluginDef.faceplateTheme].fill}
                      />
                      <polyline
                        fill="none"
                        stroke={FACEPLATE_STYLE[activePluginDef.faceplateTheme].stroke}
                        strokeWidth="1.8"
                        points={activeCurvePts
                          .map((v, i) => `${(i / (activeCurvePts.length - 1)) * 180},${58 - v * 52}`)
                          .join(' ')}
                      />
                    </>
                  )}
                </svg>
              </div>

              {/* 6 Dedicated Hardware Knobs */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 items-center">
                {activePluginDef.params.map((prm) => {
                  const curVal = activePluginParams[prm.key] ?? prm.defaultVal;
                  return (
                    <div key={prm.key} className="flex flex-col items-center">
                      <RotaryKnob
                        label={prm.label}
                        value={curVal}
                        min={prm.min}
                        max={prm.max}
                        step={prm.step}
                        defVal={prm.defaultVal}
                        size="md"
                        ringColor={prm.accent === 'orange' ? 'amber' : prm.accent === 'red' ? 'amber' : prm.accent || 'cyan'}
                        onChange={(v) => updatePluginParam(activeSlot, prm.key, v)}
                      />
                      <span className="text-[6.5px] font-extrabold text-slate-200 mt-0.5 whitespace-nowrap">
                        {prm.shortLabel}
                      </span>
                      <span
                        className={`text-[7px] font-mono-tech font-bold ${
                          FACEPLATE_STYLE[activePluginDef.faceplateTheme].accent
                        }`}
                      >
                        {formatParamValue(curVal, prm.unit, prm.step)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Full Echo Pro Parameter Deck when a Delay / Echo plugin is active */}
            {isDelayPluginEngine(slotObj.engine) &&
              (() => {
                const curMode =
                  effective9Modes.find((m) => m.id === slotObj.presetModeId) || effective9Modes[0];
                const echo = slotObj.echo || parseAutoFxEchoParams(curMode);
                const echoFields: {
                  key: keyof EchoParams;
                  label: string;
                  min: number;
                  max: number;
                  step: number;
                  val: number;
                  unit: string;
                  accent: string;
                }[] = [
                  { key: 'levelPct', label: 'Echo Level', min: 0, max: 100, step: 1, val: echo.levelPct, unit: '%', accent: 'text-orange-300' },
                  { key: 'directPct', label: 'Direct Level', min: 0, max: 100, step: 1, val: echo.directPct, unit: '%', accent: 'text-emerald-300' },
                  { key: 'delayMs', label: 'Echo Delay', min: 0, max: 1000, step: 1, val: echo.delayMs, unit: 'ms', accent: 'text-sky-300' },
                  { key: 'repeatPct', label: 'Repeat (FB)', min: 0, max: 92, step: 1, val: echo.repeatPct, unit: '%', accent: 'text-amber-300' },
                  { key: 'preDelayMs', label: 'Pre-Delay', min: 0, max: 120, step: 1, val: echo.preDelayMs, unit: 'ms', accent: 'text-cyan-300' },
                  { key: 'rChDelayOffsetPct', label: 'R CH Delay', min: -30, max: 50, step: 1, val: echo.rChDelayOffsetPct, unit: '%', accent: 'text-purple-300' },
                  { key: 'rChPreDelayPct', label: 'R CH Pre-Dly', min: 0, max: 50, step: 1, val: echo.rChPreDelayPct, unit: '%', accent: 'text-pink-300' },
                  { key: 'hpfHz', label: 'Echo HPF', min: 20, max: 800, step: 5, val: echo.hpfHz, unit: 'Hz', accent: 'text-lime-300' },
                  { key: 'lpfHz', label: 'Echo LPF', min: 1500, max: 20000, step: 100, val: echo.lpfHz, unit: 'Hz', accent: 'text-teal-300' },
                  { key: 'modDepthPct', label: 'Modulation', min: 0, max: 100, step: 1, val: echo.modDepthPct, unit: '%', accent: 'text-indigo-300' },
                ];
                return (
                  <div className="bg-[#0b1019] border border-orange-500/35 rounded p-1.5 flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-800 pb-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[7.5px] font-extrabold text-orange-300 uppercase">
                          Bộ Echo Pro · FX{activeSlot}
                        </span>
                        <span className="text-[7px] font-mono-tech text-slate-400">
                          {echo.delayMs}ms · {echo.repeatPct}% · {echo.hpfHz}Hz-{(echo.lpfHz / 1000).toFixed(1)}kHz
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {(['STEREO', 'PING_PONG', 'MOD_TAPE'] as const).map((md) => (
                          <button
                            key={md}
                            type="button"
                            onClick={() => updateSlotEcho(activeSlot, { mode: md })}
                            aria-pressed={echo.mode === md}
                            className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${
                              echo.mode === md ? 'active-orange' : ''
                            }`}
                          >
                            {md === 'PING_PONG' ? 'PING-PONG' : md === 'MOD_TAPE' ? 'MOD TAPE' : 'STEREO'}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            const nextSync = !echo.bpmSync;
                            const div = echo.bpmDivision ?? '1/8d';
                            const syncedMs = computeDelayMsFromBpm(bpm, div);
                            updateSlotEcho(
                              activeSlot,
                              nextSync ? { bpmSync: true, bpmDivision: div, delayMs: syncedMs } : { bpmSync: false },
                            );
                          }}
                          aria-pressed={echo.bpmSync}
                          className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${
                            echo.bpmSync ? 'active-blue' : ''
                          }`}
                        >
                          BPM SYNC
                        </button>
                        {(
                          [
                            ['1/4', '1/4'],
                            ['1/8d', '1/8D'],
                            ['1/8', '1/8'],
                            ['1/16', '1/16'],
                          ] as [EchoBpmDivision, string][]
                        ).map(([div, lbl]) => {
                          const isActiveDiv = echo.bpmSync && (echo.bpmDivision ?? '1/8d') === div;
                          return (
                            <button
                              key={div}
                              type="button"
                              onClick={() =>
                                updateSlotEcho(activeSlot, {
                                  bpmSync: true,
                                  bpmDivision: div,
                                  delayMs: computeDelayMsFromBpm(bpm, div),
                                })
                              }
                              aria-pressed={isActiveDiv}
                              className={`hw-btn px-1 py-0.5 rounded text-[6px] font-extrabold whitespace-nowrap ${
                                isActiveDiv ? 'active-blue' : 'text-slate-400'
                              }`}
                            >
                              {lbl}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => updateSlotEcho(activeSlot, parseAutoFxEchoParams(curMode))}
                          className="hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold text-emerald-300"
                        >
                          RESET M{curMode.id}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                      {echoFields.map((f) => (
                        <label
                          key={f.key}
                          className="bg-[#060910] border border-slate-800 rounded px-1.5 py-1 flex flex-col gap-0.5"
                        >
                          <div className="flex items-center justify-between text-[7px]">
                            <span className="font-bold text-slate-300">{f.label}</span>
                            <span className={`font-mono-tech font-extrabold ${f.accent}`}>
                              {f.key === 'lpfHz'
                                ? `${(f.val / 1000).toFixed(1)}kHz`
                                : f.key === 'rChDelayOffsetPct' && f.val > 0
                                  ? `+${f.val}%`
                                  : `${f.val}${f.unit}`}
                            </span>
                          </div>
                          <input
                            type="range"
                            aria-label={`${f.label} FX${activeSlot}`}
                            min={f.min}
                            max={f.max}
                            step={f.step}
                            value={f.val}
                            onChange={(e) =>
                              updateSlotEcho(activeSlot, { [f.key]: Number(e.target.value) })
                            }
                            className="w-full h-1.5 accent-orange-400 cursor-pointer"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })()}
          </div>
        )
      )}

      {/* 11-Stage Vocal Chain (shown when catalog/9-mode drawers are collapsed) */}
      {drawerMode === 'NONE' && (
        <div className="bg-[#080c14] border border-slate-800 rounded p-1.5 flex flex-col gap-1 flex-1 min-h-0">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5">
              <span className="text-[8.5px] font-extrabold text-emerald-300 uppercase">
                11-Stage Vocal Chain
              </span>
              {(['pop', 'bolero', 'live'] as const).map((pr) => (
                <button
                  key={pr}
                  type="button"
                  onClick={() => onSelectVocalPreset(pr)}
                  aria-pressed={fxRack.vocalPreset === pr}
                  className={`hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-extrabold uppercase ${
                    fxRack.vocalPreset === pr ? 'active-blue' : ''
                  }`}
                >
                  {pr}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <select
                aria-label="Target channel for Vocal Chain"
                value={vocalTarget}
                onChange={(e) => onSelectTargetCh(Number(e.target.value))}
                className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[7.5px] font-bold text-amber-300"
              >
                {targetOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} {c.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => onApplyVocalChain(vocalTarget)}
                className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold active-green"
              >
                APPLY 1-11
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-11 gap-1">
            {fxRack.vocalStages.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => onToggleVocalStage(st.id)}
                aria-pressed={st.on}
                title={st.detail}
                className={`rounded border p-1 text-left transition cursor-pointer ${
                  st.on
                    ? 'bg-slate-800/80 border-emerald-500/60'
                    : 'bg-black/60 border-slate-800 opacity-55'
                }`}
              >
                <div className="flex items-center justify-between text-[6.5px] font-mono-tech font-extrabold">
                  <span className="text-sky-300">#{st.id}</span>
                  <span className={st.on ? 'text-emerald-400' : 'text-slate-500'}>{st.tag}</span>
                </div>
                <div className="text-[7px] font-bold text-white truncate mt-0.5">{st.name}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
