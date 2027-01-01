import React from 'react';
import { buildChannelSignalSummary } from '../../utils/consoleLink';
import {
  LcdPageId,
  MatrixMr32State,
  MixerChannel,
  MultiInputRoute,
  MultiOutputRoute,
  SetupSubTab,
} from '../../types/mixer';

interface ConsoleStripLinkBarProps {
  channel: MixerChannel;
  channels: MixerChannel[];
  activeLcdPage: LcdPageId;
  matrixMr32?: MatrixMr32State;
  multiInputRoutes: MultiInputRoute[];
  multiOutputRoutes: MultiOutputRoute[];
  sendsOnFaderIdx?: number | null;
  autoFbeActive: boolean;
  roomEqActive?: boolean;
  geqActive: boolean;
  duganEnabled?: boolean;
  speakerLimiterOn?: boolean;
  autoDucking?: boolean;
  duckingActive?: boolean;
  bpm: number;
  onNavigatePage: (page: LcdPageId, setupSub?: SetupSubTab) => void;
  onTapTempo: () => void;
}

export const ConsoleStripLinkBar: React.FC<ConsoleStripLinkBarProps> = ({
  channel: ch,
  channels,
  activeLcdPage,
  matrixMr32,
  multiInputRoutes,
  multiOutputRoutes,
  sendsOnFaderIdx = null,
  autoFbeActive,
  roomEqActive,
  geqActive,
  duganEnabled = false,
  speakerLimiterOn = true,
  autoDucking = false,
  duckingActive = false,
  bpm,
  onNavigatePage,
  onTapTempo,
}) => {
  const inputRoute = multiInputRoutes.find((r) => r.enabled && r.chId === ch.id);
  const activeOutCount = multiOutputRoutes.filter((r) => r.enabled).length;

  const s = buildChannelSignalSummary(ch, channels, {
    matrixMr32,
    inputRouteLabel: inputRoute ? 'USB IN' : null,
    autoFbeActive,
    roomEqActive,
    geqActive,
  });

  const nodeCls = (isCurrent: boolean, isActive: boolean, accent: 'sky' | 'amber' | 'fuchsia' | 'cyan' | 'emerald' | 'orange' | 'purple' | 'rose') => {
    const base =
      'px-1.5 py-0.5 rounded border text-[6.8px] font-mono-tech font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition-colors flex items-center gap-1';
    if (isCurrent) {
      return `${base} border-amber-400 bg-amber-500/20 text-amber-200`;
    }
    if (!isActive) {
      return `${base} border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-600 hover:text-slate-200`;
    }
    const palette: Record<typeof accent, string> = {
      sky: 'border-sky-500/50 bg-sky-950/50 text-sky-200 hover:border-sky-300',
      amber: 'border-amber-500/50 bg-amber-950/45 text-amber-200 hover:border-amber-300',
      fuchsia: 'border-fuchsia-500/50 bg-fuchsia-950/45 text-fuchsia-200 hover:border-fuchsia-300',
      cyan: 'border-cyan-500/50 bg-cyan-950/45 text-cyan-200 hover:border-cyan-300',
      emerald: 'border-emerald-500/50 bg-emerald-950/45 text-emerald-200 hover:border-emerald-300',
      orange: 'border-orange-500/50 bg-orange-950/45 text-orange-200 hover:border-orange-300',
      purple: 'border-purple-500/50 bg-purple-950/45 text-purple-200 hover:border-purple-300',
      rose: 'border-rose-500/60 bg-rose-950/55 text-rose-200 hover:border-rose-300',
    };
    return `${base} ${palette[accent]}`;
  };

  const eqTargetPage: LcdPageId = activeLcdPage === 'HOME' ? 'METERS' : 'HOME';

  return (
    <div
      className="flex items-center justify-between gap-1.5 px-1.5 py-0.5 mb-1 rounded border border-slate-800/90 bg-[#060b14]/90 shrink-0 overflow-x-auto"
      aria-label="Chuỗi liên kết tín hiệu trực tiếp của kênh đang chọn"
    >
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={() => onNavigatePage('SETUP', 'connect')}
          title={`Nguồn vào của ${ch.code}: ${s.inputLabel} (Nhấp để mở Setup Kết nối)`}
          className={nodeCls(activeLcdPage === 'SETUP' || activeLcdPage === 'CONNECT', s.inputLive, 'sky')}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${inputRoute ? 'bg-emerald-400' : s.inputLive ? 'bg-sky-400' : 'bg-slate-600'}`} />
          <span>{ch.code}:{s.inputLabel}</span>
        </button>

        <span className="text-slate-600 text-[7px]">›</span>

        <button
          type="button"
          onClick={() => onNavigatePage('LIBRARY')}
          title="Gate / Compressor (sau Preamp+HPF, trước EQ để giảm nghẹt tiếng)"
          className={nodeCls(activeLcdPage === 'LIBRARY', s.gateCompActive, 'emerald')}
        >
          <span>{s.gateCompLabel}</span>
        </button>

        <span className="text-slate-600 text-[7px]">›</span>

        <button
          type="button"
          onClick={() => onNavigatePage('HOME')}
          title="De-Esser & Dynamic EQ của kênh đang chọn"
          className={nodeCls(false, s.dynActive, 'fuchsia')}
        >
          <span>{s.dynLabel}</span>
        </button>

        <span className="text-slate-600 text-[7px]">›</span>

        <button
          type="button"
          onClick={() => onNavigatePage(eqTargetPage)}
          title={activeLcdPage === 'HOME' ? 'Chuyển sang màn hình EQ Pro-Q 4' : 'Mở EQ 4-Band của kênh'}
          className={nodeCls(activeLcdPage === 'HOME' || activeLcdPage === 'METERS', s.eqActive, 'amber')}
        >
          <span>{s.eqLabel}</span>
        </button>

        <span className="text-slate-600 text-[7px]">›</span>

        <button
          type="button"
          onClick={() => onNavigatePage('AUTOFBE')}
          title="Chống hú FBE & Auto-Mix Dugan"
          className={nodeCls(activeLcdPage === 'AUTOFBE', s.fbeActive || duganEnabled, 'cyan')}
        >
          <span>
            FBE{s.fbeNotchCount > 0 ? `:${s.fbeNotchCount}` : ''}
            {duganEnabled ? '·DG' : ''}
          </span>
        </button>

        {ch.kind === 'input' && (
          <>
            <span className="text-slate-600 text-[7px]">›</span>
            <button
              type="button"
              onClick={() => onNavigatePage('EFFECTS')}
              title="FX1–FX4 Send / Return & Reverb 3D"
              className={nodeCls(
                activeLcdPage === 'EFFECTS',
                s.fxSendCount > 0 || sendsOnFaderIdx !== null,
                'orange',
              )}
            >
              <span>{sendsOnFaderIdx !== null ? `SOF FX${sendsOnFaderIdx + 1}` : `FX ${s.fxSendCount}/4`}</span>
            </button>
          </>
        )}

        <span className="text-slate-600 text-[7px]">›</span>

        <button
          type="button"
          onClick={() => onNavigatePage('MATRIX')}
          title="Matrix & Sơ đồ luồng tín hiệu"
          className={nodeCls(
            activeLcdPage === 'MATRIX' || activeLcdPage === 'MUTEG',
            s.busLabel !== 'MAIN',
            s.busMuted ? 'rose' : 'purple',
          )}
        >
          <span>{s.busLabel}{s.busMuted ? ' M' : ''}</span>
        </button>

        <span className="text-slate-600 text-[7px]">›</span>

        <button
          type="button"
          onClick={() => onNavigatePage('MATRIX')}
          title="Matrix MR32 & Căn pha loa ALIGN / PHA"
          className={nodeCls(activeLcdPage === 'MATRIX', s.mtxRoutedCount > 0 || s.mtxActiveCount > 0, 'emerald')}
        >
          <span>{s.mtxRoutedCount > 0 ? `MTX ${s.mtxRoutedCount}Z` : `MTX (${s.mtxActiveCount})`}</span>
        </button>

        <span className="text-slate-600 text-[7px]">›</span>

        <button
          type="button"
          onClick={() => onNavigatePage('SETUP', 'connect')}
          title="Master Limiter & Soundcard Output"
          className={nodeCls(false, activeOutCount > 0 || speakerLimiterOn, speakerLimiterOn ? 'emerald' : 'rose')}
        >
          <span>{speakerLimiterOn ? 'LIM' : 'NO-LIM'}→OUT{activeOutCount > 0 ? `(${activeOutCount})` : ''}</span>
        </button>
      </div>

      {/* Right Status Pills & Synced Tap Tempo */}
      <div className="flex items-center gap-1 shrink-0">
        {ch.linked && (
          <span className="px-1 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 text-[6.5px] font-mono-tech font-extrabold text-sky-300">
            LINK
          </span>
        )}
        {ch.recallSafe && (
          <span className="px-1 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-[6.5px] font-mono-tech font-extrabold text-amber-300">
            SAFE
          </span>
        )}
        {autoDucking && (
          <span
            className={`px-1 py-0.5 rounded border text-[6.5px] font-mono-tech font-extrabold ${
              duckingActive
                ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                : 'bg-slate-900 border-slate-700 text-slate-400'
            }`}
          >
            DUCK
          </span>
        )}
        {ch.mute && (
          <span className="px-1 py-0.5 rounded bg-rose-600/30 border border-rose-400/60 text-[6.5px] font-mono-tech font-extrabold text-rose-200">
            MUTE
          </span>
        )}
        <button
          type="button"
          onClick={onTapTempo}
          title="Nhấp theo nhịp để đồng bộ BPM cho Delay/FX"
          className="px-1.5 py-0.5 rounded border border-slate-700 bg-slate-900/90 hover:border-amber-400/60 text-[6.8px] font-mono-tech font-extrabold text-amber-300 whitespace-nowrap cursor-pointer"
        >
          {bpm} BPM
        </button>
      </div>
    </div>
  );
};
