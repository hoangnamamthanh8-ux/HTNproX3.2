import React, { useId, useRef, useState } from 'react';
import { X32GainLedKnob, X32LedRingSvg, resolveX32Palette } from './X32GainLedKnob';

interface RotaryKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  defVal: number;
  step?: number;
  size?: 'sm' | 'md' | 'lg';
  ringColor?: 'cyan' | 'amber' | 'green' | 'purple';
  variant?: 'led' | 'xtec';
  bipolar?: boolean;
  onChange: (val: number) => void;
  title?: string;
}

export const RotaryKnob: React.FC<RotaryKnobProps> = ({
  label,
  value,
  min,
  max,
  defVal,
  step,
  ringColor = 'cyan',
  bipolar = false,
  onChange,
  title,
}) => {
  return (
    <X32GainLedKnob
      label={label}
      value={value}
      min={min}
      max={max}
      defVal={defVal}
      step={step}
      palette={ringColor}
      bipolar={bipolar}
      sizeClass="w-[60px] h-[60px]"
      onChange={onChange}
      title={title}
    />
  );
};

interface HeaterRingKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  defVal: number;
  displayValue: string;
  ringColor?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  subLabel?: string;
  bipolar?: boolean;
  onChange: (val: number) => void;
  onStartEdit?: () => void;
}

export const HeaterRingKnob: React.FC<HeaterRingKnobProps> = ({
  label,
  value,
  min,
  max,
  defVal,
  displayValue,
  ringColor = '#38bdf8',
  size = 'md',
  subLabel,
  bipolar,
  onChange,
  onStartEdit,
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const dragRef = useRef<{ lastY: number; val: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const clamped = Math.max(min, Math.min(max, value));
  const norm = max === min ? 0.5 : (clamped - min) / (max - min);
  const isBipolar = bipolar ?? (min < 0 && max > 0);
  const palette = resolveX32Palette(ringColor);

  // Uniform balanced X32 encoder size inside the dense 5-column dynamics rack
  const dimCls =
    size === 'xs' ? 'w-[42px] h-[42px]' : 'w-[46px] h-[46px]';

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    onStartEdit?.();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { lastY: e.clientY, val: clamped };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.lastY - e.clientY;
    dragRef.current.lastY = e.clientY;
    const sens = e.shiftKey ? 0.25 : 1;
    dragRef.current.val = Math.max(min, Math.min(max, dragRef.current.val + (dy / 115) * (max - min) * sens));
    onChange(dragRef.current.val);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      dragRef.current = null;
      setDragging(false);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    onStartEdit?.();
    const s = ((max - min) / 36) * (e.shiftKey ? 0.25 : 1);
    onChange(Math.max(min, Math.min(max, clamped + (e.deltaY < 0 ? s : -s))));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const s = (max - min) / 30;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onStartEdit?.();
      onChange(Math.max(min, Math.min(max, clamped + s)));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onStartEdit?.();
      onChange(Math.max(min, Math.min(max, clamped - s)));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onStartEdit?.();
      onChange(defVal);
    }
  };

  return (
    <div className="flex flex-col items-center shrink-0">
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(clamped.toFixed(1))}
        title={`${label}: ${displayValue} • Kéo/Cuộn (Shift tinh chỉnh) • Nhấp đúp reset`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        onDoubleClick={() => {
          onStartEdit?.();
          onChange(defVal);
        }}
        onKeyDown={handleKeyDown}
        className={`relative ${dimCls} shrink-0 rounded-full select-none cursor-ns-resize outline-none focus-visible:ring-1 focus-visible:ring-amber-400/80 transition-transform duration-150 ${
          dragging ? 'scale-[1.04]' : ''
        }`}
      >
        <X32LedRingSvg
          uid={`hd-${uid}`}
          norm={norm}
          palette={palette}
          bipolar={isBipolar}
          dragging={dragging}
          hidePointerLine
        />
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="text-[7px] font-mono-tech font-extrabold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] tabular-nums">
            {displayValue}
          </span>
        </div>
      </div>
      <span className="text-[6.2px] font-bold text-slate-400 mt-0.5 leading-none tracking-wide uppercase">
        {subLabel || label}
      </span>
    </div>
  );
};
