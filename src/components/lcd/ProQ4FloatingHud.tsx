import React, { useRef } from 'react';

interface ProQRotaryKnobProps {
  label: string;
  valueText: string;
  norm: number; // 0..1
  size?: number;
  arcColor: string;
  bipolar?: boolean;
  dynamicTailNorm?: number; // optional red/amber dynamic range preview arc
  onDelta: (deltaNorm: number) => void;
  onReset: () => void;
  title?: string;
}

export const ProQRotaryKnob: React.FC<ProQRotaryKnobProps> = ({
  label,
  valueText,
  norm,
  size = 38,
  arcColor,
  bipolar = false,
  dynamicTailNorm = 0,
  onDelta,
  onReset,
  title,
}) => {
  const dragYRef = useRef<number | null>(null);
  const clamped = Math.max(0, Math.min(1, norm));
  const r = (size - 6) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const startDeg = 135;
  const sweepDeg = 270;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const pt = (deg: number) => ({
    x: cx + r * Math.cos(toRad(deg)),
    y: cy + r * Math.sin(toRad(deg)),
  });

  const describeArc = (a0: number, a1: number) => {
    const s = pt(a0);
    const e = pt(a1);
    const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
    const sweepFlag = a1 >= a0 ? 1 : 0;
    return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${large} ${sweepFlag} ${e.x.toFixed(2)} ${e.y.toFixed(2)}`;
  };

  const trackPath = describeArc(startDeg, startDeg + sweepDeg);
  const valDeg = startDeg + clamped * sweepDeg;
  const midDeg = startDeg + 0.5 * sweepDeg;
  const activePath = bipolar
    ? Math.abs(clamped - 0.5) > 0.005
      ? describeArc(Math.min(midDeg, valDeg), Math.max(midDeg, valDeg))
      : ''
    : clamped > 0.005
      ? describeArc(startDeg, valDeg)
      : '';

  const dynEndDeg = Math.max(startDeg, Math.min(startDeg + sweepDeg, valDeg + dynamicTailNorm * 65));
  const dynPath =
    Math.abs(dynamicTailNorm) > 0.01 ? describeArc(Math.min(valDeg, dynEndDeg), Math.max(valDeg, dynEndDeg)) : '';

  const dotPt = pt(valDeg);

  return (
    <div
      className="flex flex-col items-center select-none shrink-0"
      title={title || `${label}: kéo lên/xuống hoặc cuộn chuột • nhấp đúp để đặt lại`}
    >
      <div
        role="slider"
        aria-label={label}
        aria-valuenow={Math.round(clamped * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        tabIndex={0}
        className="relative cursor-ns-resize touch-none flex items-center justify-center rounded-full"
        style={{ width: size, height: size }}
        onPointerDown={(e) => {
          dragYRef.current = e.clientY;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (dragYRef.current === null) return;
          const dy = dragYRef.current - e.clientY;
          if (Math.abs(dy) >= 1) {
            dragYRef.current = e.clientY;
            onDelta((dy / 140) * (e.shiftKey ? 0.35 : 1));
          }
        }}
        onPointerUp={() => {
          dragYRef.current = null;
        }}
        onPointerCancel={() => {
          dragYRef.current = null;
        }}
        onWheel={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onDelta((e.deltaY < 0 ? 0.035 : -0.035) * (e.shiftKey ? 0.3 : 1));
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onReset();
        }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="overflow-visible">
          <defs>
            <radialGradient id={`pqk-${label}-${size}`} cx="38%" cy="32%" r="70%">
              <stop offset="0%" stopColor="#353438" />
              <stop offset="55%" stopColor="#1d1c20" />
              <stop offset="100%" stopColor="#111014" />
            </radialGradient>
          </defs>
          {/* Matte Dark Knob Body */}
          <circle
            cx={cx}
            cy={cy}
            r={Math.max(6, r - 3.5)}
            fill={`url(#pqk-${label}-${size})`}
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="0.9"
          />
          {/* Base track */}
          <path d={trackPath} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="2.1" strokeLinecap="round" />
          {/* Active arc */}
          {activePath && (
            <path d={activePath} fill="none" stroke={arcColor} strokeWidth="2.3" strokeLinecap="round" />
          )}
          {/* Dynamic range preview arc */}
          {dynPath && (
            <path d={dynPath} fill="none" stroke="#ef4444" strokeWidth="3.0" strokeLinecap="round" opacity="0.88" />
          )}
          {/* Indicator notch line */}
          <line
            x1={cx + (r - 10) * Math.cos(toRad(valDeg))}
            y1={cy + (r - 10) * Math.sin(toRad(valDeg))}
            x2={cx + (r - 4.2) * Math.cos(toRad(valDeg))}
            y2={cy + (r - 4.2) * Math.sin(toRad(valDeg))}
            stroke="#fef9c3"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          {/* Active arc end dot */}
          <circle cx={dotPt.x} cy={dotPt.y} r="1.8" fill="#ffffff" />
        </svg>
      </div>
      <div className="flex flex-col items-center leading-none -mt-0.5">
        <span className="text-[6px] font-bold tracking-[0.09em] text-neutral-400 uppercase">{label}</span>
        <span className="text-[6.5px] font-mono-tech font-bold text-neutral-200 tabular-nums">{valueText}</span>
      </div>
    </div>
  );
};

export interface ProQ4FloatingHudProps {
  eqOn: boolean;
  onToggleEqOn: () => void;
  bandIndex: number;
  bandCount: number;
  onStepBand: (delta: -1 | 1) => void;
  bandLabel: string;
  shapeLabel: string;
  onCycleShape: () => void;
  freqHz: number;
  gainDb: number;
  qVal: number;
  rangeDb: number;
  dynEqOn: boolean;
  dynGrDb: number;
  fbeActive: boolean;
  activeNotchCount: number;
  noteLabel: string;
  onChangeFreqNorm: (deltaNorm: number) => void;
  onResetFreq: () => void;
  onChangeGainDb: (gainDb: number) => void;
  onChangeQ: (q: number) => void;
  onToggleDynEq: () => void;
  onToggleFbe: () => void;
  onScanFbe: () => void;
  onClearNotches: () => void;
  onResetFlat: () => void;
  onClose?: () => void;
}

export const ProQ4FloatingHud: React.FC<ProQ4FloatingHudProps> = ({
  eqOn,
  onToggleEqOn,
  bandIndex,
  bandCount,
  onStepBand,
  bandLabel,
  shapeLabel,
  onCycleShape,
  freqHz,
  gainDb,
  qVal,
  rangeDb,
  dynEqOn,
  dynGrDb,
  fbeActive,
  activeNotchCount,
  noteLabel,
  onChangeFreqNorm,
  onResetFreq,
  onChangeGainDb,
  onChangeQ,
  onToggleDynEq,
  onToggleFbe,
  onScanFbe,
  onClearNotches,
  onResetFlat,
}) => {
  const freqNorm =
    (Math.log10(Math.max(20, Math.min(20000, freqHz))) - Math.log10(20)) / (Math.log10(20000) - Math.log10(20));
  const gainNorm = (Math.max(-rangeDb, Math.min(rangeDb, gainDb)) + rangeDb) / (rangeDb * 2);
  const qNorm = (Math.max(0.4, Math.min(8.0, qVal)) - 0.4) / 7.6;
  const freqTxt = freqHz >= 1000 ? `${(freqHz / 1000).toFixed(freqHz >= 10000 ? 1 : 2)}k` : `${Math.round(freqHz)}`;
  const gainTxt = `${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)}`;

  return (
    <div
      className="relative pointer-events-auto select-none flex flex-col items-center px-3 pt-1.5 pb-1 rounded-2xl border border-[#444248]/90 shadow-[0_14px_34px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,255,255,0.12)]"
      style={{
        background:
          'linear-gradient(180deg, rgba(42,40,46,0.95) 0%, rgba(28,27,31,0.96) 52%, rgba(20,19,23,0.97) 100%)',
        backdropFilter: 'blur(10px)',
      }}
    >
      {/* Subtle Top Arch Micro Action Bar matching Pro-Q 4 */}
      <div className="w-full flex items-center justify-between gap-2 pb-0.5 text-[7px] font-mono-tech">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleEqOn}
            aria-pressed={eqOn}
            title="Bật/Tắt EQ kênh đang chọn"
            className={`w-4 h-4 rounded-full flex items-center justify-center border text-[8px] cursor-pointer transition ${
              eqOn
                ? 'border-amber-300/80 bg-amber-500/25 text-amber-200'
                : 'border-neutral-600 bg-neutral-900 text-neutral-500'
            }`}
          >
            ⏻
          </button>
          <button
            type="button"
            onClick={onResetFlat}
            title="Đưa toàn bộ EQ 15-Band về phẳng 0 dB"
            className="text-neutral-400 hover:text-rose-300 px-1 cursor-pointer font-bold"
          >
            ✕ FLAT
          </button>
        </div>

        <div className="flex items-center gap-1 text-neutral-300">
          <span className="text-amber-300/90 font-bold" title="Nốt nhạc tương ứng tần số Band">
            {noteLabel}
          </span>
          <span className="text-neutral-600">•</span>
          <button
            type="button"
            onClick={onScanFbe}
            title="Quét đỉnh cộng hưởng lớn nhất & cắt Notch ngay"
            className="px-1 py-0.2 rounded border border-cyan-500/40 bg-cyan-950/40 text-cyan-200 hover:border-cyan-300 cursor-pointer font-bold text-[6.2px]"
          >
            ◿ QUÉT
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onStepBand(-1)}
            className="text-neutral-400 hover:text-white px-0.5 cursor-pointer font-bold"
            aria-label="Band trước"
          >
            ‹
          </button>
          <span className="text-neutral-200 font-bold tabular-nums min-w-[32px] text-center">
            {bandIndex + 1}/{bandCount}
          </span>
          <button
            type="button"
            onClick={() => onStepBand(1)}
            className="text-neutral-400 hover:text-white px-0.5 cursor-pointer font-bold"
            aria-label="Band tiếp"
          >
            ›
          </button>
        </div>
      </div>

      {/* Main Curved Body: Shape Pill | FREQ · GAIN · Q Knobs | Stereo/Dyn/Cut */}
      <div className="flex items-center gap-2.5 sm:gap-3.5">
        {/* Left: Filter Shape Selector */}
        <div className="flex flex-col items-center gap-0.5 min-w-[68px]">
          <button
            type="button"
            onClick={onCycleShape}
            title="Đổi kiểu lọc (Bell / Low Cut / Low Shelf / High Shelf / High Cut)"
            className="w-full px-2 py-1 rounded-lg border border-neutral-600/80 bg-[#17161a]/90 hover:border-amber-300/70 flex items-center justify-center gap-1 text-[7.5px] font-semibold text-neutral-100 cursor-pointer transition"
          >
            <svg width="14" height="10" viewBox="0 0 14 10" aria-hidden="true">
              <path
                d={
                  shapeLabel === 'Low Cut'
                    ? 'M 1 9 Q 5 9 6 4 Q 7 2 13 2'
                    : shapeLabel === 'High Cut'
                      ? 'M 1 2 Q 7 2 8 4 Q 9 9 13 9'
                      : shapeLabel === 'Low Shelf'
                        ? 'M 1 3 L 4 3 Q 7 3 8 7 L 13 7'
                        : shapeLabel === 'High Shelf'
                          ? 'M 1 7 L 6 7 Q 7 3 10 3 L 13 3'
                          : 'M 1 7 Q 4 7 5.5 3.5 Q 7 1 8.5 3.5 Q 10 7 13 7'
                }
                fill="none"
                stroke="#fde047"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
            </svg>
            <span className="truncate">{shapeLabel}</span>
          </button>
          <span className="text-[6.2px] font-mono-tech text-neutral-400 truncate max-w-[74px]">
            {bandLabel}
          </span>
        </div>

        {/* Center: 3 Pro-Q 4 Rotary Knobs (FREQ, Hero GAIN, Q) */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          <ProQRotaryKnob
            label="FREQ"
            valueText={`${freqTxt}Hz`}
            norm={freqNorm}
            size={36}
            arcColor="#eab308"
            onDelta={onChangeFreqNorm}
            onReset={onResetFreq}
          />
          <ProQRotaryKnob
            label="GAIN"
            valueText={`${gainTxt}dB`}
            norm={gainNorm}
            size={46}
            arcColor="#facc15"
            bipolar
            dynamicTailNorm={dynEqOn ? Math.max(-0.5, Math.min(0.5, dynGrDb / Math.max(6, rangeDb))) : 0}
            onDelta={(dn) => {
              const next = Math.max(-15, Math.min(15, gainDb + dn * rangeDb * 2));
              onChangeGainDb(Math.round(next * 2) / 2);
            }}
            onReset={() => onChangeGainDb(0)}
          />
          <ProQRotaryKnob
            label="Q"
            valueText={qVal.toFixed(2)}
            norm={qNorm}
            size={36}
            arcColor="#cbd5e1"
            onDelta={(dn) => {
              const next = Math.max(0.4, Math.min(8.0, qVal + dn * 7.6));
              onChangeQ(Math.round(next * 20) / 20);
            }}
            onReset={() => onChangeQ(1.0)}
          />
        </div>

        {/* Right: Stereo / Dyn Toggle + Auto-FBE Scissors Cut */}
        <div className="flex flex-col items-center gap-0.5 min-w-[72px]">
          <button
            type="button"
            onClick={onToggleDynEq}
            aria-pressed={dynEqOn}
            title="Bật/Tắt Dynamic EQ nén động trực tiếp trên kênh"
            className={`w-full px-2 py-1 rounded-lg border flex items-center justify-center gap-1 text-[7px] font-bold cursor-pointer transition ${
              dynEqOn
                ? 'border-fuchsia-400/80 bg-fuchsia-950/55 text-fuchsia-200 shadow-[0_0_8px_rgba(192,132,252,0.3)]'
                : 'border-neutral-600/80 bg-[#17161a]/90 text-neutral-200 hover:border-neutral-400'
            }`}
          >
            <span className="text-[7px] text-amber-300">{dynEqOn ? '◈' : '◎'}</span>
            <span>{dynEqOn ? 'Dyn ON' : 'Stereo'}</span>
          </button>
          <div className="flex items-center gap-1 w-full justify-center">
            <button
              type="button"
              onClick={onToggleFbe}
              aria-pressed={fbeActive}
              title="Bật/Tắt tự động bắt hú & cắt Notch trên kênh đang chọn"
              className={`px-1.5 py-0.2 rounded text-[6.2px] font-extrabold border cursor-pointer transition ${
                fbeActive
                  ? 'border-amber-300 bg-amber-600/40 text-amber-100'
                  : 'border-neutral-700 bg-neutral-900/80 text-neutral-400 hover:text-amber-300'
              }`}
            >
              ✂ {fbeActive ? 'BẮT HÚ' : 'CUT'}
            </button>
            {activeNotchCount > 0 && (
              <button
                type="button"
                onClick={onClearNotches}
                title="Xóa toàn bộ điểm cắt hú"
                className="px-1 py-0.2 rounded text-[6px] font-extrabold border border-rose-500/60 bg-rose-950/60 text-rose-200 cursor-pointer"
              >
                ×{activeNotchCount}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
