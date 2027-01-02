import React, { useEffect, useMemo, useRef } from 'react';
import { BANK_LAYERS, DRIVE_WAY_IDS, SOF_LABELS } from '../data/consolePresets';
import { BankLayerId, DriveRackState, DriveWayId, DriveWayState, MixerChannel } from '../types/mixer';
import { faderToDbLabel, getActiveBankLayout, getLinkPartner } from '../utils/dspMath';
import { FaderStrip, StripMeterHandles, StripToggleFlag } from './FaderStrip';

export interface DriveMeterHandles {
  rail: HTMLDivElement | null;
  slot: HTMLDivElement | null;
}

interface DriveFaderStripProps {
  way: DriveWayState;
  index: number;
  onFaderChange: (wayId: DriveWayId, pct: number) => void;
  onToggleMute: (wayId: DriveWayId) => void;
  onToggleSolo: (wayId: DriveWayId) => void;
  onTogglePolarity: (wayId: DriveWayId) => void;
  onOpenDriveRack?: () => void;
  onOpenDrivePopup?: (wayId: DriveWayId) => void;
  onRegisterDriveMeterRef: (wayId: DriveWayId, handles: DriveMeterHandles | null) => void;
}

const DriveFaderStrip: React.FC<DriveFaderStripProps> = React.memo(({
  way,
  index,
  onFaderChange,
  onToggleMute,
  onToggleSolo,
  onTogglePolarity,
  onOpenDriveRack,
  onOpenDrivePopup,
  onRegisterDriveMeterRef,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const slotRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<{ lastY: number; val: number } | null>(null);

  useEffect(() => {
    onRegisterDriveMeterRef(way.id, {
      rail: railRef.current,
      slot: slotRef.current,
    });
    return () => {
      onRegisterDriveMeterRef(way.id, null);
    };
  }, [way.id, onRegisterDriveMeterRef]);

  const pctFromClientY = (clientY: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || !rect.height) return way.faderPct;
    const pct = 100 - ((clientY - rect.top) / rect.height) * 100;
    return Math.max(0, Math.min(100, pct));
  };

  const dbTextClass =
    way.id === 'sub'
      ? 'text-rose-300'
      : way.id === 'mid'
        ? 'text-emerald-300'
        : 'text-sky-300';

  return (
    <div
      id={`drive-strip-${way.id}`}
      data-testid={`drive-strip-${way.id}`}
      className={`drive-strip-card fd4d-strip is-${way.id}`}
      onDoubleClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('.strip-solo-key') || target.closest('.strip-mute-key') || target.closest('.drive-pol-btn')) {
          return;
        }
        onOpenDrivePopup?.(way.id);
      }}
    >
      <button
        type="button"
        onClick={() => (onOpenDrivePopup ? onOpenDrivePopup(way.id) : onOpenDriveRack?.())}
        title={`DRV${index + 1} ${way.label} (${way.shortRange}) — nhấn đúp chỉnh cắt tần số & AUX/MON`}
        className={`drive-strip-badge fd4d-header is-${way.id}`}
      >
        <div className="text-[5.5px] font-mono-tech font-extrabold opacity-85 leading-none">
          DRV{index + 1}{way.routeTarget && way.routeTarget !== 'MAIN' ? `→${way.routeTarget}` : ''}
        </div>
        <div className="text-[8.5px] font-extrabold tracking-tight leading-tight">
          {way.label}
        </div>
        <div className="text-[5.5px] font-mono-tech font-bold opacity-90 leading-none">
          {way.shortRange}
        </div>
      </button>

      <div className="w-full flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => onToggleSolo(way.id)}
          aria-pressed={way.solo}
          aria-label={`Solo Drive ${way.label}`}
          title={`Solo dải ${way.label}`}
          className={`strip-solo-key fd4d-btn ${way.solo ? 'is-active is-yellow' : ''}`}
        >
          S
        </button>
        <button
          type="button"
          onClick={() => onTogglePolarity(way.id)}
          aria-pressed={way.polarity}
          aria-label={`Đảo pha Drive ${way.label}`}
          title={way.polarity ? `Đảo pha 180° (${way.label})` : `Pha thuận 0° (${way.label})`}
          className={`drive-pol-btn fd4d-btn ${way.polarity ? 'is-active is-cyan' : ''}`}
        >
          Ø
        </button>
      </div>

      <button
        type="button"
        id={`btn-drive-mute-${way.id}`}
        onClick={() => onToggleMute(way.id)}
        aria-pressed={way.mute}
        aria-label={`Mute Drive ${way.label}`}
        className={`strip-mute-key fd4d-btn ${way.mute ? 'is-active is-red' : ''}`}
      >
        MUTE
      </button>

      <div className="fader-db-row fd4d-lcd-db px-1">
        <span className={dbTextClass}>{faderToDbLabel(way.faderPct)}</span>
      </div>

      <div className="fader-stage">
        <div className="flex items-center justify-center gap-1 h-full">
          <div
            ref={trackRef}
            role="slider"
            tabIndex={0}
            aria-label={`Fader Drive ${way.label}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(way.faderPct)}
            className="fader-track fd4d-groove"
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              const next = e.shiftKey ? way.faderPct : pctFromClientY(e.clientY);
              draggingRef.current = { lastY: e.clientY, val: next };
              if (!e.shiftKey) onFaderChange(way.id, next);
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current) return;
              if (e.shiftKey) {
                const rect = trackRef.current?.getBoundingClientRect();
                const h = rect?.height || 140;
                const dy = draggingRef.current.lastY - e.clientY;
                draggingRef.current.lastY = e.clientY;
                const next = Math.max(0, Math.min(100, draggingRef.current.val + (dy / h) * 25));
                draggingRef.current.val = next;
                onFaderChange(way.id, next);
              } else {
                const next = pctFromClientY(e.clientY);
                draggingRef.current.lastY = e.clientY;
                draggingRef.current.val = next;
                onFaderChange(way.id, next);
              }
            }}
            onPointerUp={(e) => {
              if (draggingRef.current) {
                draggingRef.current = null;
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
              }
            }}
            onWheel={(e) => {
              e.preventDefault();
              const step = e.shiftKey ? 0.5 : 2.5;
              onFaderChange(
                way.id,
                Math.max(0, Math.min(100, way.faderPct + (e.deltaY < 0 ? step : -step))),
              );
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (onOpenDrivePopup) onOpenDrivePopup(way.id);
              else onFaderChange(way.id, 82);
            }}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 0.5 : 2.5;
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                onFaderChange(way.id, Math.min(100, way.faderPct + step));
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                onFaderChange(way.id, Math.max(0, way.faderPct - step));
              } else if (e.key === 'Home') {
                e.preventDefault();
                onFaderChange(way.id, 82);
              }
            }}
          >
            <div ref={railRef} className="fader-rail-led" style={{ height: '4%' }} />
            <div className="fader-tick" style={{ bottom: '92%' }} />
            <div className="fader-tick" style={{ bottom: '87%' }} />
            <div className="fader-tick is-zero" style={{ bottom: '82%' }} />
            <div className="fader-tick" style={{ bottom: '66%' }} />
            <div className="fader-tick" style={{ bottom: '50%' }} />
            <div className="fader-tick" style={{ bottom: '32%' }} />
            <div className="fader-tick" style={{ bottom: '14%' }} />
            <div
              className={`fader-cap fd4d-cap drive-cap-${way.id}`}
              style={{ bottom: `${way.faderPct}%` }}
            />
          </div>
          <div className="fader-slot-meter" title={`Mức tín hiệu ${way.label}`}>
            <div ref={slotRef} className="fader-slot-meter-fill" style={{ height: '4%' }} />
          </div>
        </div>
      </div>
    </div>
  );
});
DriveFaderStrip.displayName = 'DriveFaderStrip';

interface MasterDockProps {
  channels: MixerChannel[];
  activeBankLayer: BankLayerId;
  selectedChId: number;
  sendsOnFaderIdx: number | null;
  currentSceneSlot: number;
  savedSceneSlots?: number[];
  sceneNames?: Record<number, string>;
  muteGroups: boolean[];
  driveRack: DriveRackState;
  onSelectBankLayer: (layer: BankLayerId) => void;
  onSelectChannel: (chId: number) => void;
  onToggleMute: (chId: number) => void;
  onUnmuteAll?: () => void;
  onToggleSolo: (chId: number) => void;
  onClearSolo?: () => void;
  onToggleLink: (chId: number) => void;
  onToggleStripFlag?: (chId: number, flag: StripToggleFlag) => void;
  onFaderChange: (chId: number, pct: number) => void;
  onDriveFaderChange: (wayId: DriveWayId, pct: number) => void;
  onDriveToggleMute: (wayId: DriveWayId) => void;
  onDriveToggleSolo: (wayId: DriveWayId) => void;
  onDriveTogglePolarity: (wayId: DriveWayId) => void;
  onOpenDriveRack?: () => void;
  onOpenDrivePopup?: (wayId: DriveWayId) => void;
  onRegisterDriveMeterRef: (wayId: DriveWayId, handles: DriveMeterHandles | null) => void;
  onToggleSof: (idx: number) => void;
  onExitSof: () => void;
  onSaveCurrentScene: () => void;
  onLoadScene: (slot: number) => void;
  onToggleMuteGroup: (idx: number) => void;
  onRegisterMeterRef: (chId: number, handles: StripMeterHandles | null) => void;
  onOpenChannelPopup?: (chId: number) => void;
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
  driveRack,
  onSelectBankLayer,
  onSelectChannel,
  onToggleMute,
  onUnmuteAll,
  onToggleSolo,
  onClearSolo,
  onToggleLink,
  onToggleStripFlag,
  onFaderChange,
  onDriveFaderChange,
  onDriveToggleMute,
  onDriveToggleSolo,
  onDriveTogglePolarity,
  onOpenDriveRack,
  onOpenDrivePopup,
  onRegisterDriveMeterRef,
  onToggleSof,
  onExitSof,
  onSaveCurrentScene,
  onLoadScene,
  onToggleMuteGroup,
  onRegisterMeterRef,
  onOpenChannelPopup,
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
  const is12Fx = activeBankLayer === '1-12fx' || activeBankLayer === '13-24';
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
      onToggleStripFlag={onToggleStripFlag}
      onFaderChange={onFaderChange}
      onRegisterMeterRef={onRegisterMeterRef}
      onOpenPopup={onOpenChannelPopup}
    />
  );

  return (
    <section className="flex-1 min-h-0 flex flex-col gap-1">
      {/* 4D Bank / Layer Selector Strip */}
      <div className="fd4d-panel flex items-center justify-between gap-2 px-1.5 py-1 shrink-0">
        <div
          className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5"
          role="tablist"
          aria-label="Fader bank layers"
        >
          {BANK_LAYERS.map((b) => {
            const isActive = b.id === activeBankLayer;
            const activeCls = isActive
              ? b.id === '1-12fx'
                ? 'is-green'
                : 'is-cyan'
              : '';
            const showDividerAfter = b.id === '1-12fx' || b.id === '25-32';
            return (
              <div key={b.id} className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onSelectBankLayer(b.id)}
                  className={`fd4d-btn px-2.5 py-0.5 text-[8.5px] font-extrabold shrink-0 whitespace-nowrap ${activeCls}`}
                >
                  {b.label}
                </button>
                {showDividerAfter && (
                  <span
                    aria-hidden="true"
                    className="h-4 w-px bg-slate-600/60 mx-0.5 shrink-0"
                  />
                )}
              </div>
            );
          })}
          <span className="ml-1 hidden sm:inline-flex items-center gap-1 text-[7px] font-mono-tech font-extrabold text-emerald-300 tracking-wider shrink-0">
            <span
              className="fd4d-led-dot bg-emerald-400"
              style={{ boxShadow: '0 0 8px #22c55e' }}
            />
            AUTO
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {mutedCount > 0 && onUnmuteAll && (
            <button
              type="button"
              data-testid="bank-unmute-all-btn"
              onClick={onUnmuteAll}
              title="Bỏ mute tất cả các kênh đầu vào đang tắt tiếng"
              className="fd4d-btn is-red px-2 py-0.5 text-[8px] font-extrabold whitespace-nowrap"
            >
              UNMUTE ({mutedCount})
            </button>
          )}
          {soloCount > 0 && onClearSolo && (
            <button
              type="button"
              onClick={onClearSolo}
              title="Tắt tất cả kênh đang SOLO"
              className="fd4d-btn is-yellow px-2 py-0.5 text-[8px] font-extrabold whitespace-nowrap"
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

      {/* Main Fader Chassis + Pinned Master / 3-Way Drive / Scenes / Mute Groups */}
      <div className="flex-1 min-h-[250px] flex gap-1.5 overflow-x-auto">
        <div className="fader-bay-unified flex-1 min-w-[824px] flex gap-0 items-stretch overflow-hidden">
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

        {/* Pinned Master + 3-Way Drive Faders + Assign SOF + Scenes + Mute Groups */}
        <div
          id="master-utility-dock"
          className="master-dock-unified w-[346px] shrink-0 flex items-stretch overflow-hidden"
        >
          <div id="cluster-master" className="w-[70px] shrink-0 flex">
            {renderStrip(masterChannel)}
          </div>

          <div
            id="cluster-drive-rack"
            className="drive-rack-dock fd4d-panel w-[164px] shrink-0 p-0.5 flex flex-col"
            aria-label="Drive 3-Way Faders"
          >
            <button
              type="button"
              onClick={onOpenDriveRack}
              onDoubleClick={() => onOpenDrivePopup?.('sub')}
              title="Mở trang Matrix / Drive DSP • Nhấn đúp mở Crossover 3-Way + 6-Band EQ"
              className="fd4d-drive-bracket w-full cursor-pointer hover:brightness-125 transition mb-0.5"
            >
              <span
                className="fd4d-drive-bracket-line"
                style={{ background: 'linear-gradient(90deg, transparent, #22d3ee)' }}
              />
              <span className="text-[6.6px] font-mono-tech font-extrabold text-cyan-200 tracking-wider whitespace-nowrap">
                DRIVE 3-WAY
              </span>
              <span
                className="fd4d-drive-bracket-line"
                style={{ background: 'linear-gradient(90deg, #22d3ee, transparent)' }}
              />
            </button>
            <div className="flex-1 min-h-0 flex gap-[2px] items-stretch">
              {DRIVE_WAY_IDS.map((wayId, idx) => (
                <DriveFaderStrip
                  key={wayId}
                  way={driveRack[wayId]}
                  index={idx}
                  onFaderChange={onDriveFaderChange}
                  onToggleMute={onDriveToggleMute}
                  onToggleSolo={onDriveToggleSolo}
                  onTogglePolarity={onDriveTogglePolarity}
                  onOpenDriveRack={onOpenDriveRack}
                  onOpenDrivePopup={onOpenDrivePopup}
                  onRegisterDriveMeterRef={onRegisterDriveMeterRef}
                />
              ))}
            </div>
          </div>

          <div className="master-dock-side flex-1 flex flex-col justify-between gap-1 pl-1">
            <div className="fd4d-panel p-1">
              <div className="flex items-center justify-between mb-0.5">
                <span className="text-[6.8px] font-extrabold text-amber-300 uppercase tracking-wider">
                  Assign SOF
                </span>
                <span
                  className={`fd4d-led-dot ${sendsOnFaderIdx !== null ? 'bg-cyan-300' : 'bg-slate-600'}`}
                  style={sendsOnFaderIdx !== null ? { boxShadow: '0 0 8px #22d3ee' } : undefined}
                />
              </div>
              <div className="grid grid-cols-2 gap-1">
                {SOF_LABELS.map((lbl, idx) => {
                  const active = sendsOnFaderIdx === idx;
                  return (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => onToggleSof(idx)}
                      aria-pressed={active}
                      className={`fd4d-btn py-0.5 text-[6.5px] font-extrabold flex items-center justify-center gap-0.5 ${active ? 'is-cyan' : ''}`}
                    >
                      <span>{lbl.split(':')[0]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="fd4d-panel p-1">
              <div className="flex items-center justify-between mb-0.5">
                <span className="text-[6.8px] font-extrabold text-sky-300 uppercase tracking-wider">
                  Scenes
                </span>
                <span className="text-[6px] font-mono-tech text-emerald-300 font-bold">
                  S{currentSceneSlot}
                </span>
              </div>
              <button
                type="button"
                onClick={onSaveCurrentScene}
                className="fd4d-btn is-green w-full py-0.5 text-[7px] font-extrabold mb-1"
              >
                SAVE SCN
              </button>
              <div className="grid grid-cols-4 gap-0.5">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((slot) => {
                  const hasSaved = savedSceneSlots.includes(slot);
                  const isActive = currentSceneSlot === slot;
                  const sTitle = sceneNames[slot] || `Scene ${slot}`;
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => onLoadScene(slot)}
                      aria-pressed={isActive}
                      title={
                        hasSaved
                          ? `SC0${slot}: ${sTitle} (Đã lưu • Alt+${slot})`
                          : `SC0${slot}: ${sTitle} (Trống • Alt+${slot})`
                      }
                      className={`fd4d-btn py-0.5 text-[6.4px] font-extrabold flex items-center justify-center gap-[2px] ${
                        isActive ? 'is-cyan' : hasSaved ? 'text-emerald-300' : 'text-slate-400'
                      }`}
                    >
                      {hasSaved && !isActive && (
                        <span
                          className="fd4d-led-dot bg-emerald-400 !w-[4px] !h-[4px]"
                          style={{ boxShadow: '0 0 5px #22c55e' }}
                        />
                      )}
                      <span>S{slot}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="fd4d-panel p-1">
              <div className="flex items-center justify-between mb-0.5">
                <span className="text-[6.8px] font-extrabold text-rose-400 uppercase tracking-wider">
                  Mute Grp
                </span>
                <span
                  className={`fd4d-led-dot ${muteGroups.some(Boolean) ? 'bg-rose-400' : 'bg-slate-600'}`}
                  style={muteGroups.some(Boolean) ? { boxShadow: '0 0 8px #ef4444' } : undefined}
                />
              </div>
              <div className="grid grid-cols-3 gap-0.5">
                {[0, 1, 2, 3, 4, 5].map((idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => onToggleMuteGroup(idx)}
                    aria-pressed={muteGroups[idx]}
                    className={`fd4d-btn py-0.5 text-[6.5px] font-extrabold ${muteGroups[idx] ? 'is-red' : ''}`}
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
