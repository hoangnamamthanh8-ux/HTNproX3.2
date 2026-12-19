import React, { useMemo } from 'react';
import { BANK_LAYERS, SOF_LABELS } from '../data/consolePresets';
import { BankLayerId, MixerChannel } from '../types/mixer';
import { getActiveBankLayout, getLinkPartner } from '../utils/dspMath';
import { FaderStrip, StripMeterHandles } from './FaderStrip';

interface MasterDockProps {
  channels: MixerChannel[];
  activeBankLayer: BankLayerId;
  selectedChId: number;
  sendsOnFaderIdx: number | null;
  currentSceneSlot: number;
  savedSceneSlots?: number[];
  sceneNames?: Record<number, string>;
  muteGroups: boolean[];
  onSelectBankLayer: (layer: BankLayerId) => void;
  onSelectChannel: (chId: number) => void;
  onToggleMute: (chId: number) => void;
  onUnmuteAll?: () => void;
  onToggleSolo: (chId: number) => void;
  onClearSolo?: () => void;
  onToggleLink: (chId: number) => void;
  onFaderChange: (chId: number, pct: number) => void;
  onToggleSof: (idx: number) => void;
  onExitSof: () => void;
  onSaveCurrentScene: () => void;
  onLoadScene: (slot: number) => void;
  onToggleMuteGroup: (idx: number) => void;
  onRegisterMeterRef: (chId: number, handles: StripMeterHandles | null) => void;
}

export const MasterDock: React.FC<MasterDockProps> = React.memo(({
  channels,
  activeBankLayer,
  selectedChId,
  sendsOnFaderIdx,
  currentSceneSlot,
  savedSceneSlots = [],
  sceneNames = {},
  muteGroups,
  onSelectBankLayer,
  onSelectChannel,
  onToggleMute,
  onUnmuteAll,
  onToggleSolo,
  onClearSolo,
  onToggleLink,
  onFaderChange,
  onToggleSof,
  onExitSof,
  onSaveCurrentScene,
  onLoadScene,
  onToggleMuteGroup,
  onRegisterMeterRef,
}) => {
  const bank = useMemo(
    () => getActiveBankLayout(channels, activeBankLayer),
    [channels, activeBankLayer],
  );
  const rightChannels = useMemo(
    () => channels.filter((c) => c.id >= 33 && c.id <= 36),
    [channels],
  );
  const masterChannel = useMemo(
    () => channels.find((c) => c.isMaster) || channels[channels.length - 1],
    [channels],
  );
  const is12Fx = activeBankLayer === '1-12fx';
  const soloCount = useMemo(
    () => channels.reduce((cnt, c) => (c.solo ? cnt + 1 : cnt), 0),
    [channels],
  );
  const mutedCount = useMemo(
    () => channels.reduce((cnt, c) => (c.kind === 'input' && c.mute ? cnt + 1 : cnt), 0),
    [channels],
  );

  const renderStrip = (ch: MixerChannel) => (
    <FaderStrip
      key={ch.id}
      channel={ch}
      partner={getLinkPartner(channels, ch)}
      isSelected={ch.id === selectedChId}
      sendsOnFaderIdx={sendsOnFaderIdx}
      onSelect={onSelectChannel}
      onToggleMute={onToggleMute}
      onToggleSolo={onToggleSolo}
      onToggleLink={onToggleLink}
      onFaderChange={onFaderChange}
      onRegisterMeterRef={onRegisterMeterRef}
    />
  );

  return (
    <section className="flex-1 min-h-0 flex flex-col gap-1">
      {/* Bank / Layer Selector Strip */}
      <div className="flex items-center justify-between gap-2 px-1 shrink-0">
        <div
          className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5"
          role="tablist"
          aria-label="Fader bank layers"
        >
          {BANK_LAYERS.map((b) => {
            const isActive = b.id === activeBankLayer;
            const activeCls = isActive
              ? b.id === '1-12fx'
                ? 'active-green'
                : 'active-blue'
              : '';
            return (
              <button
                key={b.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onSelectBankLayer(b.id)}
                className={`hw-btn px-2 py-0.5 rounded text-[8.5px] font-extrabold shrink-0 whitespace-nowrap ${activeCls}`}
              >
                {b.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {mutedCount > 0 && onUnmuteAll && (
            <button
              type="button"
              data-testid="bank-unmute-all-btn"
              onClick={onUnmuteAll}
              title="Bỏ mute tất cả các kênh đầu vào đang tắt tiếng"
              className="hw-btn px-2 py-0.5 rounded text-[8px] font-extrabold active-red whitespace-nowrap"
            >
              UNMUTE ({mutedCount})
            </button>
          )}
          {soloCount > 0 && onClearSolo && (
            <button
              type="button"
              onClick={onClearSolo}
              title="Tắt tất cả kênh đang SOLO"
              className="hw-btn px-2 py-0.5 rounded text-[8px] font-extrabold active-yellow whitespace-nowrap"
            >
              CLR SOLO ({soloCount})
            </button>
          )}
          {sendsOnFaderIdx !== null && (
            <div className="flex items-center gap-2 bg-amber-500/20 border border-amber-400 rounded px-2 py-0.5 text-[8.5px] font-bold text-amber-200 shrink-0">
              <span>
                SENDS ON FADERS ACTIVE — ĐANG CHỈNH {SOF_LABELS[sendsOnFaderIdx]}
              </span>
              <button
                type="button"
                onClick={onExitSof}
                className="underline font-extrabold text-white whitespace-nowrap"
              >
                Thoát SOF
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Fader Chassis + Pinned Master / Scenes / Mute Groups */}
      <div className="flex-1 min-h-[250px] flex gap-1.5 overflow-x-auto">
        <div className="fader-bay-unified flex-1 min-w-[960px] flex gap-0 items-stretch overflow-hidden">
          <div
            className={`flex gap-0 overflow-hidden ${is12Fx ? 'flex-[6]' : 'flex-[4]'}`}
          >
            {bank.left.map(renderStrip)}
          </div>
          <div
            className={`flex gap-0 overflow-hidden ${is12Fx ? 'flex-[6]' : 'flex-[4]'}`}
          >
            {bank.mid.map(renderStrip)}
          </div>
          <div className="flex gap-0 flex-[4] overflow-hidden">
            {rightChannels.map(renderStrip)}
          </div>
        </div>

        {/* Pinned Master + Assign SOF + Scenes + Mute Groups */}
        <div
          id="master-utility-dock"
          className="master-dock-unified w-[184px] shrink-0 flex items-stretch overflow-hidden"
        >
          <div id="cluster-master" className="w-[72px] shrink-0 flex">
            {renderStrip(masterChannel)}
          </div>

          <div className="master-dock-side flex-1 flex flex-col justify-between gap-1">
            <div>
              <div className="text-[7px] font-extrabold text-amber-300 uppercase tracking-wider mb-0.5">
                Assign SOF
              </div>
              <div className="grid grid-cols-2 gap-0.5">
                {SOF_LABELS.map((lbl, idx) => (
                  <button
                    key={lbl}
                    type="button"
                    onClick={() => onToggleSof(idx)}
                    aria-pressed={sendsOnFaderIdx === idx}
                    className={`hw-btn py-0.5 rounded text-[6.5px] font-extrabold ${sendsOnFaderIdx === idx ? 'active-blue' : ''}`}
                  >
                    {lbl.split(':')[0]}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[7px] font-extrabold text-sky-300 uppercase tracking-wider mb-0.5">
                Scenes
              </div>
              <button
                type="button"
                onClick={onSaveCurrentScene}
                className="hw-btn w-full py-0.5 rounded text-[7px] font-extrabold mb-0.5 text-emerald-300"
              >
                SAVE SCN
              </button>
              <div className="grid grid-cols-4 gap-0.5">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((slot) => {
                  const hasSaved = savedSceneSlots.includes(slot);
                  const sTitle = sceneNames[slot] || `Scene ${slot}`;
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => onLoadScene(slot)}
                      aria-pressed={currentSceneSlot === slot}
                      title={
                        hasSaved
                          ? `SC0${slot}: ${sTitle} (Đã lưu • Alt+${slot})`
                          : `SC0${slot}: ${sTitle} (Trống • Alt+${slot})`
                      }
                      className={`hw-btn py-0.5 rounded text-[6.5px] font-extrabold flex items-center justify-center ${
                        currentSceneSlot === slot
                          ? 'active-blue'
                          : hasSaved
                            ? 'text-emerald-300 border-b-2 border-b-emerald-400'
                            : 'text-slate-400'
                      }`}
                    >
                      S{slot}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="text-[7px] font-extrabold text-rose-400 uppercase tracking-wider mb-0.5">
                Mute Grp
              </div>
              <div className="grid grid-cols-3 gap-0.5">
                {[0, 1, 2, 3, 4, 5].map((idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onToggleMuteGroup(idx)}
                    aria-pressed={muteGroups[idx]}
                    className={`hw-btn py-0.5 rounded text-[6.5px] font-extrabold ${muteGroups[idx] ? 'active-red' : ''}`}
                  >
                    M{idx + 1}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
});
