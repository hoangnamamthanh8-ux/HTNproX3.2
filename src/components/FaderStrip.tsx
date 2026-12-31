import React, { useEffect, useRef } from 'react';
import { MixerChannel } from '../types/mixer';
import {
  faderToDbLabel,
  getContrastInkForHex,
  shadeHexColor,
} from '../utils/dspMath';
import { StripIconSvg, resolveChannelIconKey } from './StripIcons';

export interface StripMeterHandles {
  tel: HTMLDivElement | null;
  rail: HTMLDivElement | null;
  slot: HTMLDivElement | null;
}

export type StripToggleFlag = 'eqOn' | 'gateOn' | 'compOn' | 'phantom48v';

interface FaderStripProps {
  channel: MixerChannel;
  partner: MixerChannel | null;
  isSelected: boolean;
  sendsOnFaderIdx: number | null;
  onSelect: (chId: number) => void;
  onToggleMute: (chId: number) => void;
  onToggleSolo: (chId: number) => void;
  onToggleLink: (chId: number) => void;
  onToggleStripFlag?: (chId: number, flag: StripToggleFlag) => void;
  onFaderChange: (chId: number, pct: number) => void;
  onRegisterMeterRef: (chId: number, handles: StripMeterHandles | null) => void;
  onOpenPopup?: (chId: number) => void;
}

export const FaderStrip: React.FC<FaderStripProps> = React.memo(
  ({
    channel: ch,
    partner,
    isSelected,
    sendsOnFaderIdx,
    onSelect,
    onToggleMute,
    onToggleSolo,
    onToggleLink,
    onToggleStripFlag,
    onFaderChange,
    onRegisterMeterRef,
    onOpenPopup,
  }) => {
    const trackRef = useRef<HTMLDivElement | null>(null);
    const telRef = useRef<HTMLDivElement | null>(null);
    const railRef = useRef<HTMLDivElement | null>(null);
    const slotRef = useRef<HTMLDivElement | null>(null);
    const draggingRef = useRef<{ lastY: number; val: number } | null>(null);
    const lastTapMsRef = useRef<number>(0);

    useEffect(() => {
      onRegisterMeterRef(ch.id, {
        tel: telRef.current,
        rail: railRef.current,
        slot: slotRef.current,
      });
      return () => {
        onRegisterMeterRef(ch.id, null);
      };
    }, [ch.id, onRegisterMeterRef]);

    const isSof = sendsOnFaderIdx !== null && ch.kind === 'input';
    const valPct = isSof
      ? ch.sends
        ? ch.sends[sendsOnFaderIdx!]
        : ch.fxSend
      : ch.fader;
    const activeNotches = Array.isArray(ch.fbeNotches)
      ? ch.fbeNotches.filter((n) => n.active).length
      : 0;
    const pLo = partner ? Math.min(ch.id, partner.id) : 0;
    const pHi = partner ? Math.max(ch.id, partner.id) : 0;
    const capClass = ch.isMaster
      ? ' master-cap'
      : isSof
        ? ' sof-cap'
        : ch.kind === 'fx'
          ? ' fx-cap'
          : '';
    const stripCls = `ch-strip-card fd4d-strip${isSelected ? ' is-selected' : ''}${ch.isMaster ? ' is-master' : ''}${ch.linked ? ' is-linked' : ''}`;

    const routeTag =
      ch.kind === 'input'
        ? [
            ch.dcaIdx >= 0 && ch.dcaIdx <= 7 ? `D${ch.dcaIdx + 1}` : '',
            ch.grpIdx >= 0 && ch.grpIdx <= 7 ? `B${ch.grpIdx + 1}` : '',
          ]
            .filter(Boolean)
            .join('·')
        : '';

    const srcTag = ch.inputSource &&
      (ch.inputSource.startsWith('USB ') ||
        ch.inputSource.startsWith('LPB') ||
        ch.inputSource.startsWith('ASIO') ||
        ch.inputSource === 'MIC' ||
        ch.inputSource === 'FILE')
      ? ch.inputSource
      : ch.recallSafe
        ? 'SAFE'
        : activeNotches > 0
          ? `FBE:${activeNotches}`
          : ch.vocalAssistActive
            ? 'VOX'
            : ch.fbeActive
              ? 'FBE ON'
              : ch.xtecInsert
                ? 'XTEC'
                : routeTag
                  ? routeTag
                  : ch.kind === 'fx'
                    ? 'RET'
                    : 'MAIN LR';

    const panTag =
      ch.pan === 0
        ? 'C'
        : ch.pan < 0
          ? `L${Math.abs(Math.round(ch.pan))}`
          : `R${Math.round(ch.pan)}`;
    const topSlotLabel = partner
      ? ch.linked
        ? `LINK ${pLo}-${pHi}`
        : `ST ${pLo}-${pHi}`
      : ch.isMaster
        ? 'MAIN LR'
        : 'FX BUS';

    const isGreenishCustom = (() => {
      if (!ch.customColor) return false;
      const m = /^#?([0-9a-f]{6})$/i.exec(ch.customColor.trim());
      if (!m) return false;
      const r = parseInt(m[1].slice(0, 2), 16);
      const g = parseInt(m[1].slice(2, 4), 16);
      const b = parseInt(m[1].slice(4, 6), 16);
      return g > r + 28 && g > b + 20;
    })();
    const useAltCyanSelected = ch.color === 'green' || isGreenishCustom;

    const customLcdStyle: React.CSSProperties | undefined =
      !isSelected && ch.customColor
        ? {
            background: `linear-gradient(180deg, ${ch.customColor} 0%, ${shadeHexColor(ch.customColor, 0.74)} 100%)`,
            color: getContrastInkForHex(ch.customColor),
            borderColor: shadeHexColor(ch.customColor, 0.55),
          }
        : undefined;

    const isInputCh = ch.kind === 'input';

    const pctFromClientY = (clientY: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || !rect.height) return valPct;
      const pct = 100 - ((clientY - rect.top) / rect.height) * 100;
      return Math.max(0, Math.min(100, pct));
    };

    return (
      <div
        id={`fader-strip-${ch.id}`}
        data-testid={`fader-strip-${ch.id}`}
        className={stripCls}
        onDoubleClick={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest('button[id^="btn-mute-"], button[id^="btn-solo-"], button[id^="btn-link-"], .strip-ch-flag-btn')) {
            return;
          }
          onSelect(ch.id);
          onOpenPopup?.(ch.id);
        }}
        onPointerUp={(e) => {
          if (e.pointerType !== 'touch') return;
          const target = e.target as HTMLElement;
          if (target.closest('button, .fader-track')) return;
          const now = Date.now();
          if (now - lastTapMsRef.current < 320) {
            lastTapMsRef.current = 0;
            onSelect(ch.id);
            onOpenPopup?.(ch.id);
          } else {
            lastTapMsRef.current = now;
          }
        }}
      >
        {/* Unified Top CH Tile (replaces SELECT button + separate EQ/DY/CP bar + lower LCD) */}
        <div
          role="button"
          tabIndex={0}
          aria-pressed={isSelected}
          aria-label={`Select ${ch.code} ${ch.name}`}
          onClick={() => onSelect(ch.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelect(ch.id);
            }
          }}
          style={customLcdStyle}
          className={`strip-ch-tile fd4d-header ${
            !isSelected && !ch.customColor ? `scribble-${ch.color}` : ''
          } ${isSelected ? `is-selected-ch is-angled${useAltCyanSelected ? ' is-alt-cyan' : ''}` : ''}`}
          title={`Chọn ${ch.code} ${ch.name} • Nhấn đúp mở chi tiết kênh`}
        >
          <span className="strip-ch-sel-led" aria-hidden="true" />
          <div className="text-[6.5px] font-mono-tech font-extrabold leading-tight flex items-center justify-between whitespace-nowrap opacity-95">
            <span>{ch.code}</span>
            <StripIconSvg iconKey={resolveChannelIconKey(ch)} size={9} />
          </div>
          <div className="text-[8.5px] font-extrabold leading-tight truncate text-left">
            {ch.name}
          </div>
          <div className="strip-ch-flags" aria-label={`Trạng thái ${ch.code}`}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleStripFlag?.(ch.id, 'eqOn');
              }}
              aria-pressed={ch.eqOn}
              title={`Bật/Tắt EQ (${ch.code})`}
              className={`strip-ch-flag-btn ${ch.eqOn ? 'on-eq' : ''}`}
            >
              EQ
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleStripFlag?.(ch.id, 'gateOn');
              }}
              aria-pressed={ch.gateOn}
              title={`Bật/Tắt Gate/Dyn (${ch.code})`}
              className={`strip-ch-flag-btn ${ch.gateOn ? 'on-dy' : ''}`}
            >
              DY
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleStripFlag?.(ch.id, 'compOn');
              }}
              aria-pressed={ch.compOn}
              title={`Bật/Tắt Comp (${ch.code})`}
              className={`strip-ch-flag-btn ${ch.compOn ? 'on-cp' : ''}`}
            >
              CP
            </button>
            <button
              type="button"
              disabled={!isInputCh}
              onClick={(e) => {
                e.stopPropagation();
                if (isInputCh) onToggleStripFlag?.(ch.id, 'phantom48v');
              }}
              aria-pressed={Boolean(ch.phantom48v)}
              title={
                isInputCh
                  ? `Bật/Tắt nguồn Phantom 48V (${ch.code})`
                  : 'Nguồn 48V chỉ áp dụng cho kênh Input'
              }
              className={`strip-ch-flag-btn ${ch.phantom48v ? 'on-48v' : ''}`}
            >
              48V
            </button>
          </div>
        </div>

        <div className="strip-tel-row">
          <div className="strip-tel-meter" title="Mức tín hiệu kênh">
            <div
              ref={telRef}
              className="w-full bg-gradient-to-t from-emerald-500 via-yellow-400 to-red-500"
              style={{ height: '6%' }}
            />
          </div>
          <div className="strip-tel-bars">
            {partner ? (
              <button
                type="button"
                id={`btn-link-${ch.id}`}
                onClick={() => onToggleLink(ch.id)}
                aria-pressed={ch.linked}
                title={`Link 2 kênh ${pLo}-${pHi}`}
                className={`strip-tel-top ${ch.linked ? 'is-linked' : ''}`}
              >
                <span>{topSlotLabel}</span>
                <span className="strip-tel-dot" />
              </button>
            ) : (
              <div className="strip-tel-top">
                <span>{topSlotLabel}</span>
                <span className="strip-tel-dot" />
              </div>
            )}
            <div className={`strip-tel-bot ${ch.kind === 'fx' ? 'is-fx' : ''}`}>
              {srcTag}
            </div>
          </div>
        </div>

        <button
          type="button"
          id={`btn-solo-${ch.id}`}
          onClick={() => onToggleSolo(ch.id)}
          aria-pressed={ch.solo}
          aria-label={`Solo ${ch.code} ${ch.name}`}
          className={`strip-solo-key fd4d-btn ${ch.solo ? 'is-active is-yellow' : ''}`}
        >
          SOLO
        </button>

        <button
          type="button"
          id={`btn-mute-${ch.id}`}
          onClick={() => onToggleMute(ch.id)}
          aria-pressed={ch.mute}
          aria-label={`Mute ${ch.code} ${ch.name}`}
          className={`strip-mute-key fd4d-btn ${ch.mute ? 'is-active is-red' : ''}`}
        >
          MUTE
        </button>

        <div className="fader-db-row fd4d-lcd-db px-1">
          <span
            className={
              isSof
                ? 'text-sky-300'
                : ch.isMaster
                  ? 'text-rose-300'
                  : 'text-sky-200'
            }
          >
            {isSof ? `${Math.round(valPct)}%` : faderToDbLabel(valPct)}
          </span>
          <span>{panTag}</span>
        </div>

        <div className="fader-stage">
          <div className="fader-scale-nums" aria-hidden="true">
            <span>+10</span>
            <span>+5</span>
            <span>0</span>
            <span>-10</span>
            <span>-20</span>
            <span>-30</span>
            <span>-40</span>
          </div>

          <div className="flex items-center justify-center gap-1 ml-2.5 h-full">
            <div
              ref={trackRef}
              role="slider"
              tabIndex={0}
              aria-label={`Fader ${ch.code} ${ch.name}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(valPct)}
              className="fader-track fd4d-groove"
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                const next = e.shiftKey ? valPct : pctFromClientY(e.clientY);
                draggingRef.current = { lastY: e.clientY, val: next };
                if (!e.shiftKey) onFaderChange(ch.id, next);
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
                  onFaderChange(ch.id, next);
                } else {
                  const next = pctFromClientY(e.clientY);
                  draggingRef.current.lastY = e.clientY;
                  draggingRef.current.val = next;
                  onFaderChange(ch.id, next);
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
                  ch.id,
                  Math.max(0, Math.min(100, valPct + (e.deltaY < 0 ? step : -step))),
                );
              }}
              onDoubleClick={(e) => {
                if (onOpenPopup) {
                  e.stopPropagation();
                  onSelect(ch.id);
                  onOpenPopup(ch.id);
                } else {
                  onFaderChange(ch.id, isSof ? 0 : 82);
                }
              }}
              onKeyDown={(e) => {
                const step = e.shiftKey ? 0.5 : 2.5;
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  onFaderChange(ch.id, Math.min(100, valPct + step));
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  onFaderChange(ch.id, Math.max(0, valPct - step));
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  onFaderChange(ch.id, isSof ? 0 : 82);
                }
              }}
            >
              <div
                ref={railRef}
                className="fader-rail-led"
                style={{ height: '6%' }}
              />
              <div className="fader-tick" style={{ bottom: '92%' }} />
              <div className="fader-tick" style={{ bottom: '87%' }} />
              <div className="fader-tick is-zero" style={{ bottom: '82%' }} />
              <div className="fader-tick" style={{ bottom: '66%' }} />
              <div className="fader-tick" style={{ bottom: '50%' }} />
              <div className="fader-tick" style={{ bottom: '32%' }} />
              <div className="fader-tick" style={{ bottom: '14%' }} />
              <div
                className={`fader-cap fd4d-cap${capClass}`}
                style={{ bottom: `${valPct}%` }}
              />
            </div>
            <div className="fader-slot-meter" title="Dải đèn tín hiệu kênh">
              <div
                ref={slotRef}
                className="fader-slot-meter-fill"
                style={{ height: '6%' }}
              />
            </div>
          </div>
        </div>
      </div>
    );
  },
);
FaderStrip.displayName = 'FaderStrip';
