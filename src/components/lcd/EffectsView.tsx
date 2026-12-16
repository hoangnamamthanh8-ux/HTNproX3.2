import React, { useEffect, useRef, useState } from 'react';
import {
  ATT_SELS,
  AUTO_FX_9_MODES,
  FX_ENGINE_OPTIONS,
  FX_PROC_MODES,
  FX_ROUTE_MODES,
  HI_FREQS,
  LO_FREQS,
} from '../../data/consolePresets';
import {
  AutoFxModePreset,
  EchoParams,
  FxProcMode,
  FxRackState,
  FxRouteMode,
  FxSlotState,
  MixerChannel,
  XtecSideState,
  XtecState,
} from '../../types/mixer';
import { clampEchoParams, formatFxRouteBadge, parseAutoFxEchoParams } from '../../utils/dspMath';
import { RotaryKnob } from '../Knob';
import { LcdLockedOverlay } from '../LcdLockedOverlay';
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
  onSelectSlot: (slot: 1 | 2 | 3 | 4 | 5) => void;
  onToggleSlotPower: (slot: 1 | 2 | 3 | 4) => void;
  onUpdateSlot: (
    slot: 1 | 2 | 3 | 4,
    patch: Partial<FxSlotState> | ((prev: FxSlotState) => Partial<FxSlotState>),
  ) => void;
  onSelectVocalPreset: (preset: 'pop' | 'bolero' | 'live') => void;
  onToggleVocalStage: (id: number) => void;
  onApplyVocalChain: (chId: number) => void;
  onSelectTargetCh: (chId: number) => void;
  onUpdateXtec: (updater: (prev: XtecState) => XtecState) => void;
  onUpdateXtecSide: (patch: Partial<XtecSideState>) => void;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

const PROC_BADGE_MAP: Record<FxProcMode, string> = {
  INDEPENDENT: 'IND',
  STEREO: 'ST',
  DUAL_MONO: 'DUAL',
  PARALLEL: 'PAR',
};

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
  onSelectVocalPreset,
  onToggleVocalStage,
  onApplyVocalChain,
  onSelectTargetCh,
  onUpdateXtec,
  onUpdateXtecSide,
  registerTick,
}) => {
  const [show9Modes, setShow9Modes] = useState(false);
  const [targetFxFor9, setTargetFxFor9] = useState<1 | 2 | 3 | 4>(
    fxRack.activeSlot === 5 ? 1 : fxRack.activeSlot,
  );
  const meterRefs = useRef<Record<number, { inEl: HTMLDivElement | null; outEl: HTMLDivElement | null }>>({});
  const targetOptions = channels.filter((c) => c.kind === 'input' && c.id <= 16);
  const vocalTarget = targetOptions.some((c) => c.id === selectedChId) ? selectedChId : 8;
  const xSide = xtec[xtec.activeSide];

  useEffect(() => {
    registerTick((info) => {
      [1, 2, 3, 4].forEach((slotIdx) => {
        const chId = 32 + slotIdx;
        const lvl = info.chLevels.get(chId) ?? 12;
        const m = meterRefs.current[slotIdx];
        if (m?.inEl) m.inEl.style.height = `${Math.max(6, Math.round(lvl * 0.9))}%`;
        if (m?.outEl) m.outEl.style.height = `${Math.max(6, Math.round(lvl))}%`;
      });
    });
    return () => registerTick(null);
  }, [registerTick]);

  const activeSlot = fxRack.activeSlot;
  const slotObj = activeSlot !== 5 ? fxRack.slots[activeSlot] : null;

  const active9ModeId = fxRack.slots[targetFxFor9]?.presetModeId ?? 1;
  const selected9Mode =
    AUTO_FX_9_MODES.find((m) => m.id === active9ModeId) || AUTO_FX_9_MODES[0];

  const handleApply9ModeToSlot = (slotId: 1 | 2 | 3 | 4, mode: AutoFxModePreset) => {
    if (!licenseActivated) {
      onOpenLicenseModal();
      return;
    }
    onUpdateSlot(slotId, {
      power: true,
      presetModeId: mode.id,
      engine: mode.recommendedEngine,
      p1: mode.p1,
      p2: mode.p2,
      p3: mode.p3,
      echo: parseAutoFxEchoParams(mode),
      title: `MODE ${mode.id}: ${mode.name.toUpperCase()} • FX${slotId}`,
      sub: mode.desc,
    });
  };

  const updateSlotEcho = (slotId: 1 | 2 | 3 | 4, patch: Partial<EchoParams>) => {
    if (!licenseActivated) {
      onOpenLicenseModal();
      return;
    }
    onUpdateSlot(slotId, (curSlot) => {
      const modeDefault = parseAutoFxEchoParams(
        AUTO_FX_9_MODES.find((m) => m.id === curSlot.presetModeId) || AUTO_FX_9_MODES[0],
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

  return (
    <div className="relative flex-1 min-h-0 flex flex-col gap-1.5 overflow-y-auto pr-0.5">
      {!licenseActivated && (
        <LcdLockedOverlay
          title="Effects Rack FX1–FX4, Xtec EQ1 & 9 Mode Pro"
          subtitle="Kho hiệu ứng XR12 FX1–FX4, 9 chế độ Echo/Reverb Pro, Dual Xtec EQ1 và Chuỗi Vocal 11 tầng yêu cầu kích hoạt Key Offline."
          serial={licenseSerial}
          onUnlockClick={onOpenLicenseModal}
        />
      )}
      {/* Top 4 XR12 FX Cards + Rack 5 Xtec Card */}
      <div className="grid grid-cols-5 gap-1 shrink-0">
        {([1, 2, 3, 4] as const).map((slotId) => {
          const s = fxRack.slots[slotId];
          const isSel = activeSlot === slotId;
          const procMode = s.procMode || 'INDEPENDENT';
          const routeMode = s.routeMode || 'SEND_RETURN';
          const modeInfo = AUTO_FX_9_MODES.find((m) => m.id === s.presetModeId);
          return (
            <div
              key={slotId}
              className={`rounded border p-1 flex flex-col justify-between gap-1 ${isSel ? 'bg-slate-800/80 border-amber-400' : 'bg-[#080c14] border-slate-800'}`}
            >
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => {
                    onSelectSlot(slotId);
                    setTargetFxFor9(slotId);
                    setShow9Modes(false);
                  }}
                  aria-pressed={isSel}
                  className="text-left text-[8px] font-extrabold text-sky-300 truncate flex-1 cursor-pointer"
                >
                  FX{slotId} {modeInfo ? `M${modeInfo.id}:${modeInfo.name}` : s.engine.replace('XR12 ', '')}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleSlotPower(slotId)}
                  aria-pressed={s.power}
                  className={`px-1 rounded text-[6.5px] font-extrabold ${s.power ? 'bg-emerald-500 text-black' : 'bg-slate-800 text-slate-400'}`}
                >
                  {s.power ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="flex items-end justify-between gap-1 h-7">
                <div className="flex gap-0.5 h-full items-end">
                  <div className="w-1.5 h-full bg-black rounded-sm overflow-hidden flex flex-col justify-end">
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
                  <div className="w-1.5 h-full bg-black rounded-sm overflow-hidden flex flex-col justify-end">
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
                    setShow9Modes(false);
                  }}
                  className="text-[7px] font-mono-tech text-slate-300 hover:text-white truncate text-right cursor-pointer flex flex-col items-end"
                >
                  <span className="text-amber-300 font-bold">
                    {PROC_BADGE_MAP[procMode]} • {slotId === 1 ? s.ratio : `${Math.round(s.p1)}/${Math.round(s.p2)}%`}
                  </span>
                  <span className="truncate max-w-full text-slate-400">
                    {formatFxRouteBadge(slotId, routeMode)}
                  </span>
                </button>
              </div>
            </div>
          );
        })}

        {/* Rack 5: Dual Xtec EQ1 */}
        <button
          type="button"
          onClick={() => {
            onSelectSlot(5);
            setShow9Modes(false);
          }}
          aria-pressed={activeSlot === 5 && !show9Modes}
          className={`rounded border p-1 flex flex-col justify-between text-left ${activeSlot === 5 && !show9Modes ? 'bg-sky-900/50 border-sky-400' : 'bg-[#081526] border-sky-900'}`}
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-[8px] font-extrabold text-sky-300">RACK 5 • XTEC</span>
            <span
              className={`px-1 rounded text-[6.5px] font-extrabold ${xtec.active ? 'bg-emerald-500 text-black' : 'bg-slate-800 text-slate-400'}`}
            >
              {xtec.active ? 'IN' : 'BYP'}
            </span>
          </div>
          <div className="text-[8px] font-extrabold text-white">Dual Xtec EQ1</div>
          <div className="text-[6.5px] font-mono-tech text-sky-200">
            SIDE {xtec.activeSide} • {xtec.transformer ? 'TRAFO' : 'CLEAN'}
          </div>
        </button>
      </div>

      {/* Quick Bar: Toggle between Slot Inspector & 9-Mode Effect Selector (Ảnh 2) */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 bg-[#080c14] border border-slate-800 rounded px-2 py-1 shrink-0">
        <div className="flex items-center gap-1.5">
          <span className="text-[8px] font-extrabold text-amber-300 uppercase">
            9 Bộ Effects Tự Động (FX1–FX4):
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
                  setShow9Modes(true);
                }}
                aria-pressed={show9Modes && isTarget}
                className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${show9Modes && isTarget ? 'active-orange' : ''}`}
              >
                FX{sId}: M{mId}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setShow9Modes((v) => !v)}
          aria-pressed={show9Modes}
          className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold ${show9Modes ? 'active-blue' : 'text-emerald-300'}`}
        >
          {show9Modes ? '🎛 Đóng bảng 9 Mode' : '✨ Mở 9 Bộ Effects (Ảnh 2)'}
        </button>
      </div>

      {/* 9-Mode Auto Effect Matrix (Image 2) */}
      {show9Modes ? (
        <div className="bg-[#0b0e14] border border-slate-700 rounded-md p-2 flex flex-col gap-1.5 flex-1 min-h-0 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-800 pb-1">
            <div>
              <div className="text-[9.5px] font-extrabold text-white">
                Hiệu chỉnh Effect tự động — chọn 1 trong 9 mode cho{' '}
                <span className="text-amber-300">FX{targetFxFor9}</span>
              </div>
              <div className="text-[7px] text-slate-400">
                Bấm vào một mode để nạp ngay thông số Echo/Reverb cho FX{targetFxFor9}. Sau đó có thể chỉnh tinh từng FX1–FX4.
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShow9Modes(false)}
              className="hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold active-red"
            >
              Xong
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {AUTO_FX_9_MODES.map((m) => {
              const isSel = active9ModeId === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleApply9ModeToSlot(targetFxFor9, m)}
                  aria-pressed={isSel}
                  className={`rounded border text-left p-1.5 flex flex-col gap-1 transition cursor-pointer ${isSel ? 'bg-[#1f2633] ring-1 ring-amber-400 border-amber-400' : 'bg-[#161a22] border-slate-700/80 hover:border-slate-500'}`}
                  style={{ borderTopWidth: '3px', borderTopColor: m.accentColor }}
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-4 h-4 rounded-full flex items-center justify-center text-[8px] font-extrabold text-white shrink-0"
                      style={{ backgroundColor: m.accentColor }}
                    >
                      {m.id}
                    </span>
                    <span className="text-[8.5px] font-extrabold text-white truncate">
                      {m.name}
                    </span>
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

          {/* Selected Mode Detailed Parameters (Bottom panel of Image 2) */}
          <div
            className="bg-[#12161f] border border-slate-700 rounded p-2 text-[7.5px]"
            style={{ borderLeftWidth: '3px', borderLeftColor: selected9Mode.accentColor }}
          >
            <div className="font-extrabold text-white text-[8.5px]">
              Mode {selected9Mode.id}: {selected9Mode.name} (Đang gắn cho FX{targetFxFor9})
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
      ) : activeSlot === 5 ? (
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
        slotObj && (
          <div className="bg-[#080c14] border border-slate-800 rounded p-2 flex flex-col gap-1.5 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-1">
              <div>
                <div className="text-[9.5px] font-extrabold text-amber-300">
                  FX{activeSlot} • {slotObj.engine}
                </div>
                <div className="text-[7.5px] text-slate-400">{slotObj.sub}</div>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <select
                  aria-label={`Thuật toán FX${activeSlot}`}
                  value={slotObj.engine}
                  onChange={(e) => {
                    const eng = e.target.value;
                    onUpdateSlot(activeSlot, {
                      engine: eng,
                      title: `${eng.toUpperCase()} • FX${activeSlot}`,
                    });
                  }}
                  className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[7.5px] font-bold text-sky-300"
                >
                  {FX_ENGINE_OPTIONS.map((eng) => (
                    <option key={eng} value={eng}>
                      {eng}
                    </option>
                  ))}
                </select>

                <select
                  aria-label={`Kiểu định tuyến FX${activeSlot}`}
                  value={slotObj.routeMode || 'SEND_RETURN'}
                  onChange={(e) => {
                    const rm = e.target.value as FxRouteMode;
                    onUpdateSlot(activeSlot, {
                      routeMode: rm,
                      route: formatFxRouteBadge(activeSlot, rm),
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
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-950/70 border border-slate-800/80 rounded px-2 py-1">
              <div className="flex items-center gap-1">
                <span className="text-[7.5px] font-extrabold text-slate-400 uppercase mr-1">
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
                      className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold ${isAct ? 'active-blue' : ''}`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>

              {(activeSlot === 1 || slotObj.engine.includes('Studio 76')) && (
                <div className="flex items-center gap-1">
                  <span className="text-[7px] font-bold text-slate-400">RATIO:</span>
                  {(['4:1', '8:1', '12:1', 'ALL'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => onUpdateSlot(activeSlot, { ratio: r })}
                      aria-pressed={slotObj.ratio === r}
                      className={`hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-extrabold ${slotObj.ratio === r ? 'active-orange' : ''}`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Master FX Slot Knobs */}
            <div className="grid grid-cols-3 gap-2 items-center border-b border-slate-800/80 pb-1.5">
              <div className="flex flex-col items-center">
                <RotaryKnob
                  label="FX PARAM 1"
                  value={slotObj.p1}
                  min={0}
                  max={100}
                  defVal={60}
                  size="md"
                  ringColor="cyan"
                  onChange={(v) => onUpdateSlot(activeSlot, { p1: v })}
                />
                <span className="text-[7px] font-mono-tech text-sky-300 mt-0.5">
                  INPUT / TIME: {Math.round(slotObj.p1)}%
                </span>
              </div>
              <div className="flex flex-col items-center">
                <RotaryKnob
                  label="FX PARAM 2"
                  value={slotObj.p2}
                  min={0}
                  max={100}
                  defVal={50}
                  size="md"
                  ringColor="amber"
                  onChange={(v) => onUpdateSlot(activeSlot, { p2: v })}
                />
                <span className="text-[7px] font-mono-tech text-amber-300 mt-0.5">
                  DECAY / MIX: {Math.round(slotObj.p2)}%
                </span>
              </div>
              <div className="flex flex-col items-center">
                <RotaryKnob
                  label="FX PARAM 3"
                  value={slotObj.p3}
                  min={0}
                  max={100}
                  defVal={55}
                  size="md"
                  ringColor="purple"
                  onChange={(v) => onUpdateSlot(activeSlot, { p3: v })}
                />
                <span className="text-[7px] font-mono-tech text-purple-300 mt-0.5">
                  COLOR / OUT: {Math.round(slotObj.p3)}%
                </span>
              </div>
            </div>

            {/* Full Echo Parameter Deck */}
            {(() => {
              const curMode =
                AUTO_FX_9_MODES.find((m) => m.id === slotObj.presetModeId) || AUTO_FX_9_MODES[0];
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
                      <span className="text-[8px] font-extrabold text-orange-300 uppercase">
                        BỘ ECHO PRO • CHỈNH TOÀN BỘ THÔNG SỐ (FX{activeSlot})
                      </span>
                      <span className="text-[7px] font-mono-tech text-slate-400">
                        {echo.delayMs}ms • {echo.repeatPct}% • {echo.hpfHz}Hz-{(echo.lpfHz / 1000).toFixed(1)}kHz
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {(['STEREO', 'PING_PONG', 'MOD_TAPE'] as const).map((md) => (
                        <button
                          key={md}
                          type="button"
                          onClick={() => updateSlotEcho(activeSlot, { mode: md })}
                          aria-pressed={echo.mode === md}
                          className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${echo.mode === md ? 'active-orange' : ''}`}
                        >
                          {md === 'PING_PONG' ? 'PING-PONG' : md === 'MOD_TAPE' ? 'MOD TAPE' : 'STEREO'}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          const nextSync = !echo.bpmSync;
                          const syncedMs = Math.max(60, Math.min(1000, Math.round((60000 / bpm) * 0.75)));
                          updateSlotEcho(
                            activeSlot,
                            nextSync ? { bpmSync: true, delayMs: syncedMs } : { bpmSync: false },
                          );
                        }}
                        aria-pressed={echo.bpmSync}
                        className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${echo.bpmSync ? 'active-blue' : ''}`}
                      >
                        BPM SYNC
                      </button>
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

      {/* 11-Stage Vocal Chain (shown when 9-mode drawer is collapsed) */}
      {!show9Modes && (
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
                  className={`hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-extrabold uppercase ${fxRack.vocalPreset === pr ? 'active-blue' : ''}`}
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
                className={`rounded border p-1 text-left transition ${st.on ? 'bg-slate-800/80 border-emerald-500/60' : 'bg-black/60 border-slate-800 opacity-55'}`}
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
