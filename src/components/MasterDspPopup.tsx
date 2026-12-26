import React, { useEffect, useRef } from 'react';
import { MixerChannel } from '../types/mixer';
import { CompGateTransferView } from './lcd/CompGateTransferView';
import { MeterTickPayload } from './lcd/MetersHomeView';

export interface MasterDspPopupProps {
  masterChannel: MixerChannel;
  channels: MixerChannel[];
  roomEqActive: boolean;
  onToggleRoomEq: () => void;
  onUpdateMaster: (patch: Partial<MixerChannel>) => void;
  onResetMasterEqFlat: () => void;
  onClose: () => void;
  onRegisterLiveTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

export const MasterDspPopup: React.FC<MasterDspPopupProps> = ({
  masterChannel: m,
  channels,
  roomEqActive,
  onToggleRoomEq,
  onUpdateMaster,
  onResetMasterEqFlat,
  onClose,
  onRegisterLiveTick,
}) => {
  const compGateTickRef = useRef<((info: MeterTickPayload) => void) | null>(null);

  useEffect(() => {
    onRegisterLiveTick((info) => compGateTickRef.current?.(info));
    return () => onRegisterLiveTick(null);
  }, [onRegisterLiveTick]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const updateBand = (key: 'low' | 'lomid' | 'himid' | 'high', gain: number) => {
    onUpdateMaster({
      eqOn: true,
      eqBands: {
        ...m.eqBands,
        [key]: { ...m.eqBands[key], gain },
      },
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="app-popup-surface w-full max-w-2xl max-h-[90vh] rounded-2xl border border-sky-500/45 bg-gradient-to-b from-[#101829] via-[#0a0f1c] to-[#060911] shadow-[0_28px_80px_rgba(0,0,0,0.9)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-800/90 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="px-2.5 py-1 rounded-lg bg-sky-600/30 border border-sky-400/70 text-xs font-extrabold text-sky-100">
              MASTER L/R
            </div>
            <div>
              <div className="text-sm font-extrabold text-white leading-tight">
                Master DSP — EQ · COMP · GATE · LIMITER
              </div>
              <div className="text-[10px] font-mono-tech text-slate-400">
                Chỉnh trực tiếp tổng âm thanh đầu ra hệ thống
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng Master DSP"
            className="w-8 h-8 rounded-full bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="p-3 flex flex-col gap-2.5 overflow-y-auto flex-1 min-h-0">
          {/* Master 4-Band EQ Card */}
          <div className="rounded-xl border border-sky-500/35 bg-[#0a1120] p-2.5 flex flex-col gap-2 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold text-sky-300">MASTER EQ</span>
                <button
                  type="button"
                  onClick={() => onUpdateMaster({ eqOn: !m.eqOn })}
                  className={`px-2 py-0.5 rounded text-[9px] font-extrabold border cursor-pointer ${
                    m.eqOn
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                >
                  {m.eqOn ? 'EQ ON' : 'BYPASS'}
                </button>
                <button
                  type="button"
                  onClick={onToggleRoomEq}
                  className={`px-2 py-0.5 rounded text-[9px] font-extrabold border cursor-pointer ${
                    roomEqActive
                      ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                      : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                >
                  {roomEqActive ? 'ROOM EQ ON' : 'ROOM EQ OFF'}
                </button>
              </div>
              <button
                type="button"
                onClick={onResetMasterEqFlat}
                className="hw-btn px-2 py-0.5 rounded text-[9px] font-extrabold text-rose-300 cursor-pointer"
              >
                FLAT EQ
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {([
                ['low', 'LOW (BASS)', 'text-rose-300', 'accent-rose-400'],
                ['lomid', 'LOW-MID', 'text-amber-300', 'accent-amber-400'],
                ['himid', 'HIGH-MID', 'text-emerald-300', 'accent-emerald-400'],
                ['high', 'HIGH (TREBLE)', 'text-sky-300', 'accent-sky-400'],
              ] as const).map(([bandKey, label, colorCls, accentCls]) => {
                const gain = m.eqBands[bandKey]?.gain ?? 0;
                return (
                  <div key={bandKey} className="rounded-lg bg-slate-950/70 border border-slate-800 px-2 py-1.5 flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[9px] font-mono-tech">
                      <span className={`font-bold ${colorCls}`}>{label}</span>
                      <span className="font-extrabold text-white tabular-nums">
                        {gain >= 0 ? `+${gain.toFixed(1)}` : gain.toFixed(1)} dB
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-15}
                      max={15}
                      step={0.5}
                      value={gain}
                      onChange={(e) => updateBand(bandKey, Number(e.target.value))}
                      className={`w-full h-1.5 cursor-pointer ${accentCls}`}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live COMP / GATE / LIMITER Transfer Curve + Controls */}
          <div className="min-h-[260px] flex flex-col">
            <CompGateTransferView
              channels={channels}
              selectedChannel={m}
              onUpdateChannel={(_id, patch) => onUpdateMaster(patch)}
              registerTick={(cb) => {
                compGateTickRef.current = cb;
              }}
            />
          </div>
        </div>

        <div className="flex items-center justify-end px-4 py-2.5 border-t border-slate-800/90 bg-[#070a12] shrink-0">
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
