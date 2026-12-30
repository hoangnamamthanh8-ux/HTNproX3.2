import React, { useMemo, useState } from 'react';
import { Lock, Monitor, Unlock, Wifi, Volume2, VolumeX } from 'lucide-react';
import { DriveRackState, DriveWayId, MixerChannel } from '../types/mixer';
import { faderToDbLabel } from '../utils/dspMath';
import { RemoteSyncStatus } from './RemoteSyncModal';

interface MobileRemoteViewProps {
  channels: MixerChannel[];
  driveRack: DriveRackState;
  activeScene: number;
  syncStatus: RemoteSyncStatus;
  clientCount: number;
  onFaderChange: (chId: number, val: number) => void;
  onToggleMute: (chId: number) => void;
  onToggleSolo: (chId: number) => void;
  onDriveFaderChange: (wayId: DriveWayId, val: number) => void;
  onDriveToggleMute: (wayId: DriveWayId) => void;
  onDriveTogglePolarity: (wayId: DriveWayId) => void;
  onLoadScene: (slot: number) => void;
  onOpenFullConsole: () => void;
}

type RemoteBank = 'CH1' | 'CH9' | 'CH17' | 'CH25' | 'FX' | 'DRIVE';

const BANKS: { id: RemoteBank; label: string }[] = [
  { id: 'CH1', label: 'CH 1–8' },
  { id: 'CH9', label: 'CH 9–16' },
  { id: 'CH17', label: 'CH 17–24' },
  { id: 'CH25', label: 'CH 25–32' },
  { id: 'FX', label: 'FX 1–4' },
  { id: 'DRIVE', label: 'DRV 3-WAY' },
];

export const MobileRemoteView: React.FC<MobileRemoteViewProps> = ({
  channels,
  driveRack,
  activeScene,
  syncStatus,
  clientCount,
  onFaderChange,
  onToggleMute,
  onToggleSolo,
  onDriveFaderChange,
  onDriveToggleMute,
  onDriveTogglePolarity,
  onLoadScene,
  onOpenFullConsole,
}) => {
  const [bank, setBank] = useState<RemoteBank>('CH1');
  const [safeLock, setSafeLock] = useState<boolean>(false);

  const masterCh = useMemo(() => channels.find((c) => c.isMaster), [channels]);

  const bankChannels = useMemo(() => {
    if (bank === 'CH1') return channels.filter((c) => c.kind === 'input' && c.id >= 1 && c.id <= 8);
    if (bank === 'CH9') return channels.filter((c) => c.kind === 'input' && c.id >= 9 && c.id <= 16);
    if (bank === 'CH17') return channels.filter((c) => c.kind === 'input' && c.id >= 17 && c.id <= 24);
    if (bank === 'CH25') return channels.filter((c) => c.kind === 'input' && c.id >= 25 && c.id <= 32);
    if (bank === 'FX') return channels.filter((c) => c.kind === 'fx' && c.id >= 33 && c.id <= 36);
    return [];
  }, [bank, channels]);

  return (
    <div className="fixed inset-0 z-50 bg-[#05070d] text-slate-100 flex flex-col overflow-hidden select-none">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#0b101d] border-b border-slate-800">
        <div className="flex items-center gap-2">
          <span className="text-sm font-extrabold tracking-wide text-amber-400">HTNproX REMOTE</span>
          <span
            className={`px-2 py-0.5 rounded-full text-[9px] font-mono-tech font-bold border flex items-center gap-1 ${
              syncStatus === 'live'
                ? 'border-emerald-500/70 bg-emerald-950/50 text-emerald-300'
                : 'border-amber-500/70 bg-amber-950/40 text-amber-300'
            }`}
          >
            <Wifi size={10} />
            {syncStatus === 'live' ? `LIVE · ${clientCount}` : 'SYNC...'}
          </span>
        </div>

        {/* Scene Quick Recall */}
        <div className="flex items-center gap-1 overflow-x-auto">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((slot) => (
            <button
              key={slot}
              type="button"
              disabled={safeLock}
              onClick={() => { if (!safeLock) onLoadScene(slot); }}
              className={`w-7 h-7 rounded-md text-[10px] font-mono-tech font-extrabold border shrink-0 ${
                safeLock ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              } ${
                activeScene === slot
                  ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              S{slot}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSafeLock((v) => !v)}
            aria-pressed={safeLock}
            title={safeLock ? 'Mở khóa điều khiển cảm ứng' : 'Khóa chống chạm nhầm khi đang diễn'}
            className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-extrabold flex items-center gap-1 cursor-pointer ${
              safeLock
                ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                : 'bg-slate-800 border-slate-600 text-slate-200'
            }`}
          >
            {safeLock ? <Lock size={12} /> : <Unlock size={12} />}
            {safeLock ? 'ĐÃ KHÓA' : 'KHÓA CHẠM'}
          </button>
          <button
            type="button"
            onClick={onOpenFullConsole}
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-[10px] font-bold text-slate-100 flex items-center gap-1 cursor-pointer"
          >
            <Monitor size={12} />
            Bàn đầy đủ
          </button>
        </div>
      </div>

      {/* Bank Tabs */}
      <div className="flex items-center gap-1.5 px-3 py-2 bg-[#080c16] border-b border-slate-800/80 overflow-x-auto">
        {BANKS.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => setBank(b.id)}
            className={`px-3 py-1.5 rounded-lg text-[10.5px] font-extrabold border whitespace-nowrap cursor-pointer ${
              bank === b.id
                ? 'bg-sky-600/30 border-sky-400 text-sky-200'
                : 'bg-slate-900/80 border-slate-700 text-slate-400'
            }`}
          >
            {b.label}
          </button>
        ))}
      </div>

      {/* Fader Surface */}
      <div className="flex-1 min-h-0 flex overflow-x-auto p-3 gap-2">
        <div className="flex-1 flex gap-2 min-w-0">
          {bank === 'DRIVE'
            ? (['sub', 'mid', 'high'] as DriveWayId[]).map((wayId, idx) => {
                const w = driveRack[wayId];
                return (
                  <div
                    key={wayId}
                    className="flex-1 min-w-[92px] max-w-[160px] rounded-xl border border-amber-500/40 bg-[#0d1220] p-2.5 flex flex-col items-center gap-2"
                  >
                    <div className="text-[11px] font-extrabold text-amber-300 truncate w-full text-center">
                      DRV{idx + 1} {w.label}
                    </div>
                    <div className="text-[10px] font-mono-tech text-slate-300">
                      {faderToDbLabel(w.faderPct)} dB
                    </div>
                    <div className="flex gap-1 w-full">
                      <button
                        type="button"
                        disabled={safeLock}
                        onClick={() => { if (!safeLock) onDriveToggleMute(wayId); }}
                        className={`flex-1 py-2 rounded-lg text-[10px] font-extrabold border ${
                          safeLock ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                        } ${
                          w.mute ? 'bg-rose-600 border-rose-400 text-white' : 'bg-slate-900 border-slate-700 text-slate-300'
                        }`}
                      >
                        {w.mute ? 'MUTE' : 'ON'}
                      </button>
                      <button
                        type="button"
                        disabled={safeLock}
                        onClick={() => { if (!safeLock) onDriveTogglePolarity(wayId); }}
                        className={`px-2 py-2 rounded-lg text-[9px] font-mono-tech font-bold border ${
                          safeLock ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                        } ${
                          w.polarity ? 'bg-amber-500/30 border-amber-400 text-amber-200' : 'bg-slate-900 border-slate-700 text-slate-400'
                        }`}
                      >
                        {w.polarity ? 'Ø180' : 'Ø0'}
                      </button>
                    </div>
                    <div className="flex-1 w-full flex items-center justify-center py-2">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        disabled={safeLock}
                        value={w.faderPct}
                        aria-label={`Fader ${w.label}`}
                        onChange={(e) => { if (!safeLock) onDriveFaderChange(wayId, Number(e.target.value)); }}
                        className={`w-[210px] h-7 -rotate-90 origin-center accent-amber-400 touch-none ${safeLock ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                      />
                    </div>
                    <div className="text-[9px] font-mono-tech text-slate-400">
                      DLY {(w.delayMs ?? 0).toFixed(1)}ms
                    </div>
                  </div>
                );
              })
            : bankChannels.map((ch) => (
                <div
                  key={ch.id}
                  className="flex-1 min-w-[78px] max-w-[130px] rounded-xl border border-slate-800 bg-[#0d1220] p-2 flex flex-col items-center gap-1.5"
                >
                  <div className="text-[10px] font-mono-tech font-extrabold text-sky-300">{ch.code}</div>
                  <div className="text-[9.5px] font-bold text-slate-200 truncate w-full text-center">
                    {ch.name}
                  </div>
                  <div className="text-[9.5px] font-mono-tech text-slate-400">
                    {faderToDbLabel(ch.fader)} dB
                  </div>
                  <div className="flex gap-1 w-full">
                    <button
                      type="button"
                      disabled={safeLock}
                      onClick={() => { if (!safeLock) onToggleMute(ch.id); }}
                      className={`flex-1 py-2 rounded-lg text-[9.5px] font-extrabold border ${
                        safeLock ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                      } ${
                        ch.mute ? 'bg-rose-600 border-rose-400 text-white' : 'bg-slate-900 border-slate-700 text-slate-300'
                      }`}
                    >
                      M
                    </button>
                    <button
                      type="button"
                      disabled={safeLock}
                      onClick={() => { if (!safeLock) onToggleSolo(ch.id); }}
                      className={`flex-1 py-2 rounded-lg text-[9.5px] font-extrabold border ${
                        safeLock ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                      } ${
                        ch.solo ? 'bg-amber-500 border-amber-300 text-black' : 'bg-slate-900 border-slate-700 text-slate-300'
                      }`}
                    >
                      S
                    </button>
                  </div>
                  <div className="flex-1 w-full flex items-center justify-center py-2">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      disabled={safeLock}
                      value={ch.fader}
                      aria-label={`Fader ${ch.code} ${ch.name}`}
                      onChange={(e) => { if (!safeLock) onFaderChange(ch.id, Number(e.target.value)); }}
                      className={`w-[210px] h-7 -rotate-90 origin-center accent-sky-400 touch-none ${safeLock ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                    />
                  </div>
                </div>
              ))}
        </div>

        {/* Pinned Master Fader */}
        {masterCh && (
          <div className="w-[88px] shrink-0 rounded-xl border border-rose-500/60 bg-gradient-to-b from-[#1a0f16] to-[#0b0d16] p-2 flex flex-col items-center gap-1.5">
            <div className="text-[10.5px] font-extrabold text-rose-300">MASTER</div>
            <div className="text-[10px] font-mono-tech font-bold text-slate-200">
              {faderToDbLabel(masterCh.fader)} dB
            </div>
            <button
              type="button"
              disabled={safeLock}
              onClick={() => { if (!safeLock) onToggleMute(masterCh.id); }}
              className={`w-full py-2 rounded-lg text-[10px] font-extrabold border flex items-center justify-center gap-1 ${
                safeLock ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
              } ${
                masterCh.mute ? 'bg-rose-600 border-rose-400 text-white' : 'bg-emerald-700/80 border-emerald-400 text-white'
              }`}
            >
              {masterCh.mute ? <VolumeX size={13} /> : <Volume2 size={13} />}
              {masterCh.mute ? 'MUTED' : 'LIVE'}
            </button>
            <div className="flex-1 w-full flex items-center justify-center py-2">
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                disabled={safeLock}
                value={masterCh.fader}
                aria-label="Master Fader"
                onChange={(e) => { if (!safeLock) onFaderChange(masterCh.id, Number(e.target.value)); }}
                className={`w-[210px] h-7 -rotate-90 origin-center accent-rose-400 touch-none ${safeLock ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
