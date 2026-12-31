import React, { useEffect } from 'react';
import { X32_PLUGIN_CATALOG } from '../data/consolePresets';
import { FxSlotId, FxSlotState, MixerChannel } from '../types/mixer';
import { faderToDbLabel, getDefaultPluginParams, mergePluginParams, resolveX32PluginDef } from '../utils/dspMath';

export interface FxSlotPopupProps {
  slotId: FxSlotId;
  slot: FxSlotState;
  fxChannel: MixerChannel;
  onClose: () => void;
  onUpdateSlot: (slotId: FxSlotId, patch: Partial<FxSlotState> | ((cur: FxSlotState) => Partial<FxSlotState>)) => void;
  onUpdateReturnFader: (chId: number, pct: number) => void;
  onToggleReturnMute: (chId: number) => void;
  onOpenFullRack: (slotId: FxSlotId) => void;
  onOpenChannelSettings?: () => void;
}

export const FxSlotPopup: React.FC<FxSlotPopupProps> = ({
  slotId,
  slot,
  fxChannel,
  onClose,
  onUpdateSlot,
  onUpdateReturnFader,
  onToggleReturnMute,
  onOpenFullRack,
  onOpenChannelSettings,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const pluginDef = resolveX32PluginDef(X32_PLUGIN_CATALOG, slot.engine);
  const mergedParams = mergePluginParams(pluginDef, slot.pluginParams);

  const handleSelectPlugin = (pluginName: string) => {
    const found = X32_PLUGIN_CATALOG.find((p) => p.name === pluginName) || pluginDef;
    onUpdateSlot(slotId, {
      power: true,
      engine: found.name,
      pluginParams: getDefaultPluginParams(found),
      title: `${found.name.toUpperCase()} • ${found.hardwareModel.toUpperCase()}`,
      sub: found.summary,
    });
  };

  const handleChangeParam = (key: string, val: number) => {
    onUpdateSlot(slotId, (cur) => {
      const def = resolveX32PluginDef(X32_PLUGIN_CATALOG, cur.engine);
      const nextParams = { ...mergePluginParams(def, cur.pluginParams), [key]: val };
      const first = def.params[0];
      const second = def.params[1];
      return {
        pluginParams: nextParams,
        p1: first ? Math.round(((nextParams[first.key] - first.min) / Math.max(0.001, first.max - first.min)) * 100) : cur.p1,
        p2: second ? Math.round(((nextParams[second.key] - second.min) / Math.max(0.001, second.max - second.min)) * 100) : cur.p2,
      };
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3"
      onClick={onClose}
    >
      <div
        className="app-popup-surface w-full max-w-md rounded-2xl border border-purple-500/45 bg-gradient-to-b from-[#161229] via-[#0d1020] to-[#080a14] shadow-[0_24px_70px_rgba(0,0,0,0.85)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-800/90">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-purple-600/30 border border-purple-400/70 shadow-[0_0_14px_rgba(168,85,247,0.45)] flex items-center justify-center text-xs font-extrabold text-purple-100 shrink-0">
              FX{slotId}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-white truncate">
                FX{slotId} — {slot.engine}
              </div>
              <div className="text-[10px] font-mono-tech text-purple-300/90 truncate">
                {pluginDef.hardwareModel} • {slot.routeMode === 'INSERT_CH' ? 'INSERT' : 'SEND / RETURN'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ FX"
            className="w-8 h-8 rounded-full bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="p-4 flex flex-col gap-3 max-h-[75vh] overflow-y-auto">
          {/* Power & Return Level Bar */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onUpdateSlot(slotId, { power: !slot.power })}
              className={`py-2 rounded-lg text-xs font-extrabold border cursor-pointer ${
                slot.power
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              {slot.power ? '● HIỆU ỨNG BẬT' : '○ ĐANG BYPASS'}
            </button>
            <button
              type="button"
              onClick={() => onToggleReturnMute(fxChannel.id)}
              className={`py-2 rounded-lg text-xs font-extrabold border cursor-pointer ${
                fxChannel.mute
                  ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                  : 'bg-sky-500/15 border-sky-400/60 text-sky-200'
              }`}
            >
              {fxChannel.mute ? '🔇 RETURN MUTED' : '🔊 RETURN LIVE'}
            </button>
          </div>

          {/* Installed Plugin Switcher */}
          <div className="rounded-xl bg-[#090d1a] border border-slate-800 p-2.5 flex flex-col gap-1.5">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Hiệu ứng đang cài trên FX{slotId}
            </label>
            <select
              value={slot.engine}
              onChange={(e) => handleSelectPlugin(e.target.value)}
              className="bg-slate-950 border border-purple-500/50 rounded-lg px-2.5 py-1.5 text-xs font-bold text-purple-200"
            >
              {X32_PLUGIN_CATALOG.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.name} — {p.hardwareModel}
                </option>
              ))}
            </select>
            <p className="text-[10px] text-slate-400 leading-snug">{pluginDef.summary}</p>
          </div>

          {/* Return Fader */}
          <div className="rounded-xl bg-[#090d1a] border border-slate-800 p-2.5 flex flex-col gap-1">
            <div className="flex items-center justify-between text-[10px] font-mono-tech">
              <span className="font-bold text-sky-300">MỨC TRẢ VỀ (RETURN)</span>
              <span className="font-extrabold text-white">{faderToDbLabel(fxChannel.fader)} dB</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={0.5}
              value={fxChannel.fader}
              onChange={(e) => onUpdateReturnFader(fxChannel.id, Number(e.target.value))}
              className="w-full h-1.5 accent-sky-400 cursor-pointer"
            />
          </div>

          {/* Plugin Real-Time Parameters */}
          <div className="rounded-xl bg-[#090d1a] border border-slate-800 p-2.5 flex flex-col gap-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-purple-300">
              Thông số chỉnh nhanh
            </div>
            {pluginDef.params.slice(0, 6).map((p) => {
              const curVal = mergedParams[p.key] ?? p.defaultVal;
              return (
                <div key={p.key} className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between text-[10px] font-mono-tech">
                    <span className="text-slate-300 font-bold">{p.label}</span>
                    <span className="text-amber-300 font-bold tabular-nums">
                      {curVal} {p.unit}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={p.min}
                    max={p.max}
                    step={p.step}
                    value={curVal}
                    onChange={(e) => handleChangeParam(p.key, Number(e.target.value))}
                    className="w-full h-1.5 accent-purple-400 cursor-pointer"
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-slate-800/90 bg-[#070912]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onOpenFullRack(slotId);
                onClose();
              }}
              className="hw-btn active-purple px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer"
            >
              Mở Full FX Rack
            </button>
            {onOpenChannelSettings && (
              <button
                type="button"
                onClick={() => {
                  onOpenChannelSettings();
                  onClose();
                }}
                className="px-2.5 py-1.5 rounded-lg border border-sky-400/60 bg-sky-500/20 hover:bg-sky-500/30 text-[10px] font-extrabold text-sky-100 cursor-pointer"
              >
                6-Band EQ
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="hw-btn active-blue px-4 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer"
          >
            Xong
          </button>
        </div>
      </div>
    </div>
  );
};
