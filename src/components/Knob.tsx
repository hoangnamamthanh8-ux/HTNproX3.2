import React, { useRef } from 'react';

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
  size = 'md',
  ringColor = 'cyan',
  variant = 'led',
  onChange,
  title,
}) => {
  const dragRef = useRef<{ lastY: number; val: number } | null>(null);
  const clamped = Math.max(min, Math.min(max, value));
  const pct = max === min ? 50 : ((clamped - min) / (max - min)) * 100;
  const deg = (pct / 100) * 270 - 135;

  const snap = (raw: number) => {
    const c = Math.max(min, Math.min(max, raw));
    if (step) return Math.round(c / step) * step;
    return Number(c.toFixed(2));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { lastY: e.clientY, val: clamped };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.lastY - e.clientY;
    dragRef.current.lastY = e.clientY;
    const sens = e.shiftKey ? 0.25 : 1;
    const delta = (dy / 115) * (max - min) * sens;
    dragRef.current.val = Math.max(min, Math.min(max, dragRef.current.val + delta));
    onChange(snap(dragRef.current.val));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current) {
      dragRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const baseStep = step || (max - min) / 36;
    const s = e.shiftKey ? baseStep * 0.25 : baseStep;
    onChange(snap(clamped + (e.deltaY < 0 ? s : -s)));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const s = step || (max - min) / 30;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(snap(clamped + s));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(snap(clamped - s));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(defVal);
    }
  };

  const wrapDim =
    size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-11 h-11' : 'w-8 h-8';
  const capDim =
    size === 'sm' ? 'w-5 h-5' : size === 'lg' ? 'w-9 h-9' : 'w-6 h-6';

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Number(clamped.toFixed(1))}
      title={title || `${label}: ${clamped.toFixed(1)} (Double-click reset)`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onWheel={handleWheel}
      onDoubleClick={() => onChange(defVal)}
      onKeyDown={handleKeyDown}
      className={
        variant === 'xtec'
          ? `knob-wrapper ${wrapDim}`
          : `knob-wrapper led-ring ring-${ringColor} ${wrapDim}`
      }
      style={{ '--knob-pct': `${pct.toFixed(1)}%` } as React.CSSProperties}
    >
      <div
        className={
          variant === 'xtec' ? `xtec-knob-cap ${capDim}` : `knob-cap ${capDim}`
        }
        style={{ transform: `rotate(${deg.toFixed(1)}deg)` }}
      >
        <div
          className={variant === 'xtec' ? 'xtec-knob-pointer' : 'knob-indicator'}
        />
      </div>
    </div>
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
  onChange,
  onStartEdit,
}) => {
  const dragRef = useRef<{ lastY: number; val: number } | null>(null);
  const clamped = Math.max(min, Math.min(max, value));
  const pct = max === min ? 50 : ((clamped - min) / (max - min)) * 100;
  const deg = (pct / 100) * 270 - 135;

  const dimCls =
    size === 'lg'
      ? 'w-12 h-12'
      : size === 'sm'
        ? 'w-9 h-9'
        : size === 'xs'
          ? 'w-7 h-7'
          : 'w-10 h-10';

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    onStartEdit?.();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { lastY: e.clientY, val: clamped };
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
    <div className="flex flex-col items-center">
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(clamped.toFixed(1))}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        onDoubleClick={() => {
          onStartEdit?.();
          onChange(defVal);
        }}
        onKeyDown={handleKeyDown}
        className={`hd-ring-knob ${dimCls}`}
        style={
          {
            '--hd-pct': `${pct.toFixed(1)}%`,
            '--hd-ring-color': ringColor,
          } as React.CSSProperties
        }
      >
        <div
          className="hd-knob-ptr"
          style={{ transform: `rotate(${deg.toFixed(1)}deg)` }}
        />
        <span
          className={`${
            size === 'xs'
              ? 'text-[7px] leading-none'
              : size === 'sm'
                ? 'text-[7.5px] leading-none'
                : 'text-[8.5px] leading-tight'
          } font-mono-tech font-extrabold text-white relative z-10`}
        >
          {displayValue}
        </span>
        {subLabel && size !== 'xs' && (
          <span
            className={`${
              size === 'sm' ? 'text-[5.5px] leading-none mt-0.5' : 'text-[6px] leading-none'
            } text-slate-400 relative z-10`}
          >
            {subLabel}
          </span>
        )}
      </div>
      {!subLabel && (
        <span className="text-[6.5px] font-bold text-slate-400 mt-0.5">{label}</span>
      )}
    </div>
  );
};
