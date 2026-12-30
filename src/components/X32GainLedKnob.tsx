import React, { useEffect, useId, useRef, useState } from 'react';

export type X32LedPalette = 'gain' | 'amber' | 'cyan' | 'green' | 'purple';

interface X32GainLedKnobProps {
  label?: string;
  value: number;
  min?: number;
  max?: number;
  defVal?: number;
  step?: number;
  fineStep?: number;
  palette?: X32LedPalette;
  bipolar?: boolean;
  showStatusLeds?: boolean;
  phantomOn?: boolean;
  phaseOn?: boolean;
  signalMeterRef?: React.RefObject<HTMLDivElement | null>;
  channelKey?: number | string;
  sizeClass?: string;
  onChange: (val: number) => void;
  title?: string;
}

const LED_COUNT = 15;
const CENTER_LED_IDX = 7;
const START_ANGLE_DEG = -135;
const SWEEP_DEG = 270;
const CENTER = 32;
const LED_RADIUS = 25.5;
const INNER_ARC_RADIUS = 20.5;
const CAP_RADIUS = 16.5;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number) {
  const start = polarToCartesian(cx, cy, r, endDeg);
  const end = polarToCartesian(cx, cy, r, startDeg);
  const largeArc = Math.abs(endDeg - startDeg) <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function getLedPalette(
  idx: number,
  palette: X32LedPalette,
): { core: string; glow: string; rim: string } {
  if (palette === 'gain') {
    if (idx >= 12) return { core: '#ff4d4f', glow: '#ef4444', rim: '#fecaca' };
    if (idx >= 9) return { core: '#fb923c', glow: '#f97316', rim: '#fed7aa' };
    return { core: '#fbbf24', glow: '#f59e0b', rim: '#fef08a' };
  }
  if (palette === 'cyan') {
    if (idx >= 12) return { core: '#67e8f9', glow: '#06b6d4', rim: '#cffafe' };
    return { core: '#22d3ee', glow: '#0ea5e9', rim: '#bae6fd' };
  }
  if (palette === 'green') {
    if (idx >= 12) return { core: '#86efac', glow: '#22c55e', rim: '#dcfce7' };
    return { core: '#4ade80', glow: '#16a34a', rim: '#bbf7d0' };
  }
  if (palette === 'purple') {
    if (idx >= 12) return { core: '#d8b4fe', glow: '#a855f7', rim: '#f3e8ff' };
    return { core: '#c084fc', glow: '#9333ea', rim: '#e9d5ff' };
  }
  // amber
  if (idx >= 12) return { core: '#fde047', glow: '#f59e0b', rim: '#fef9c3' };
  return { core: '#fbbf24', glow: '#d97706', rim: '#fef08a' };
}

function getAccentColor(palette: X32LedPalette): { ptr: string; border: string; ring: string } {
  switch (palette) {
    case 'cyan':
      return { ptr: '#22d3ee', border: 'rgba(34,211,238,0.55)', ring: 'focus-visible:ring-cyan-400/80' };
    case 'green':
      return { ptr: '#4ade80', border: 'rgba(74,222,128,0.55)', ring: 'focus-visible:ring-emerald-400/80' };
    case 'purple':
      return { ptr: '#c084fc', border: 'rgba(192,132,252,0.55)', ring: 'focus-visible:ring-purple-400/80' };
    case 'gain':
    case 'amber':
    default:
      return { ptr: '#fbbf24', border: 'rgba(251,191,36,0.55)', ring: 'focus-visible:ring-amber-400/80' };
  }
}

export function resolveX32Palette(color?: string): X32LedPalette {
  if (!color) return 'amber';
  const c = color.toLowerCase();
  if (c === 'gain' || c === 'amber' || c === 'cyan' || c === 'green' || c === 'purple') {
    return c;
  }
  if (c.includes('ef4444') || c.includes('f97316') || c.includes('fb923c') || c.includes('ff4d4f')) {
    return 'gain';
  }
  if (c.includes('a855f7') || c.includes('c084fc') || c.includes('6366f1') || c.includes('818cf8')) {
    return 'purple';
  }
  if (c.includes('22c55e') || c.includes('34d399') || c.includes('4ade80') || c.includes('10b981')) {
    return 'green';
  }
  if (c.includes('38bdf8') || c.includes('22d3ee') || c.includes('60a5fa') || c.includes('0ea5e9') || c.includes('94a3b8') || c.includes('cbd5e1')) {
    return 'cyan';
  }
  return 'amber';
}

interface X32LedRingSvgProps {
  uid: string;
  norm: number; // 0..1
  palette: X32LedPalette;
  bipolar?: boolean;
  dragging?: boolean;
  sweepFlash?: boolean;
  showStatusLeds?: boolean;
  phantomOn?: boolean;
  phaseOn?: boolean;
  hidePointerLine?: boolean;
  dynamicTailNorm?: number; // optional Dynamic EQ gain-reduction tail arc
  signalMeterRef?: React.RefObject<HTMLDivElement | null>;
  sigArcRef?: React.RefObject<SVGPathElement | null>;
  clipGlowRef?: React.RefObject<SVGCircleElement | null>;
  clipLedRef?: React.RefObject<SVGCircleElement | null>;
}

export const X32LedRingSvg: React.FC<X32LedRingSvgProps> = ({
  uid,
  norm,
  palette,
  bipolar = false,
  dragging = false,
  sweepFlash = false,
  showStatusLeds = false,
  phantomOn = false,
  phaseOn = false,
  hidePointerLine = false,
  dynamicTailNorm = 0,
  signalMeterRef,
  sigArcRef,
  clipGlowRef,
  clipLedRef,
}) => {
  const clampedNorm = Math.max(0, Math.min(1, norm));
  const deg = clampedNorm * SWEEP_DEG + START_ANGLE_DEG;
  const litFloat = clampedNorm * (LED_COUNT - 1);
  const accent = getAccentColor(palette);
  const innerArcPath = describeArc(CENTER, CENTER, INNER_ARC_RADIUS, START_ANGLE_DEG, START_ANGLE_DEG + SWEEP_DEG);
  const knurlCount = 24;

  const computeLedBrightness = (idx: number): number => {
    if (!bipolar) {
      const diff = litFloat - idx;
      return diff >= 0 ? 1 : Math.max(0, 1 + diff);
    }
    if (idx === CENTER_LED_IDX) return 1;
    if (litFloat >= CENTER_LED_IDX) {
      if (idx < CENTER_LED_IDX) return 0;
      const diff = litFloat - idx;
      return diff >= 0 ? 1 : Math.max(0, 1 + diff);
    }
    if (idx > CENTER_LED_IDX) return 0;
    const diff = idx - litFloat;
    return diff >= 0 ? 1 : Math.max(0, 1 + diff);
  };

  let dynArcPath = '';
  if (Math.abs(dynamicTailNorm) > 0.01) {
    const startA = deg;
    const endA = Math.max(START_ANGLE_DEG, Math.min(START_ANGLE_DEG + SWEEP_DEG, deg + dynamicTailNorm * 65));
    if (Math.abs(endA - startA) > 0.5) {
      dynArcPath = describeArc(CENTER, CENTER, INNER_ARC_RADIUS, Math.min(startA, endA), Math.max(startA, endA));
    }
  }

  return (
    <svg viewBox="0 0 64 64" className="w-full h-full overflow-visible" aria-hidden="true">
      <defs>
        <radialGradient id={`x32-bezel-${uid}`} cx="50%" cy="40%" r="58%">
          <stop offset="0%" stopColor="#1b2230" />
          <stop offset="68%" stopColor="#0b0f17" />
          <stop offset="100%" stopColor="#05070b" />
        </radialGradient>
        <radialGradient id={`x32-cap-${uid}`} cx="38%" cy="30%" r="65%">
          <stop offset="0%" stopColor="#525d73" />
          <stop offset="38%" stopColor="#262e3d" />
          <stop offset="78%" stopColor="#12161f" />
          <stop offset="100%" stopColor="#07090e" />
        </radialGradient>
        <filter id={`x32-led-glow-${uid}`} x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur stdDeviation="1.6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id={`x32-ring-bloom-${uid}`} x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation="2.1" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Recessed dark metallic bezel collar */}
      <circle
        cx={CENTER}
        cy={CENTER}
        r={30.5}
        fill={`url(#x32-bezel-${uid})`}
        stroke={dragging || sweepFlash ? accent.border : 'rgba(100,116,139,0.28)'}
        strokeWidth={1}
      />

      {/* Subtle inner groove ring */}
      <circle
        cx={CENTER}
        cy={CENTER}
        r={INNER_ARC_RADIUS}
        fill="none"
        stroke="rgba(30,41,59,0.85)"
        strokeWidth={2.2}
        strokeLinecap="round"
      />

      <path
        d={innerArcPath}
        fill="none"
        stroke="rgba(15,23,42,0.9)"
        strokeWidth={1.8}
        strokeLinecap="round"
      />

      {/* Dynamic EQ reduction preview arc when present */}
      {dynArcPath && (
        <path
          d={dynArcPath}
          fill="none"
          stroke="#ef4444"
          strokeWidth={2.4}
          strokeLinecap="round"
          opacity={0.9}
        />
      )}

      {/* Real-time audio signal ring inside the LED collar (when connected to meter ref) */}
      {signalMeterRef && (
        <path
          ref={sigArcRef}
          d={innerArcPath}
          fill="none"
          stroke="#22c55e"
          strokeWidth={1.9}
          strokeLinecap="round"
          style={{
            strokeDasharray: '0 100',
            opacity: 0,
            transition: 'stroke-dasharray 75ms linear, stroke 90ms ease',
            filter: `url(#x32-ring-bloom-${uid})`,
          }}
        />
      )}

      {/* 15 Authentic Behringer X32 Discrete Radial LED Beads */}
      {Array.from({ length: LED_COUNT }, (_, idx) => {
        const angle = START_ANGLE_DEG + (idx / (LED_COUNT - 1)) * SWEEP_DEG;
        const pos = polarToCartesian(CENTER, CENTER, LED_RADIUS, angle);
        const pal = getLedPalette(idx, palette);
        const brightness = computeLedBrightness(idx);
        const isLit = brightness > 0.08;
        const isPeakLed = palette === 'gain' && idx >= 12;

        return (
          <g key={idx}>
            {isLit && (
              <circle
                cx={pos.x}
                cy={pos.y}
                r={isPeakLed ? 4.2 : 3.6}
                fill={pal.glow}
                opacity={(brightness * (dragging ? 0.58 : 0.4)).toFixed(2)}
                filter={`url(#x32-led-glow-${uid})`}
                style={{ transition: 'opacity 140ms ease' }}
              />
            )}
            <circle
              cx={pos.x}
              cy={pos.y}
              r={isLit ? 2.15 : 1.75}
              fill={isLit ? pal.core : '#161e2c'}
              stroke={isLit ? pal.rim : '#2b3648'}
              strokeWidth={isLit ? 0.45 : 0.55}
              opacity={isLit ? (0.45 + brightness * 0.55).toFixed(2) : '0.92'}
              style={{
                transition: sweepFlash
                  ? `opacity ${120 + idx * 14}ms ease, fill ${120 + idx * 14}ms ease`
                  : 'opacity 90ms ease, fill 90ms ease',
              }}
            />
            {isLit && brightness > 0.45 && (
              <circle
                cx={pos.x - 0.55}
                cy={pos.y - 0.55}
                r={0.55}
                fill="#ffffff"
                opacity={(brightness * 0.85).toFixed(2)}
              />
            )}
          </g>
        );
      })}

      {/* Optional preamp micro status LEDs (48V / SIG-CLIP / Phase Ø) */}
      {showStatusLeds && (
        <>
          <circle
            cx={17}
            cy={55.5}
            r={1.6}
            fill={phantomOn ? '#ef4444' : '#1b2433'}
            stroke={phantomOn ? '#fecaca' : '#334155'}
            strokeWidth={0.45}
            filter={phantomOn ? `url(#x32-led-glow-${uid})` : undefined}
          />
          <circle
            ref={clipGlowRef}
            cx={CENTER}
            cy={57.8}
            r={3.2}
            fill="#22c55e"
            opacity="0"
            filter={`url(#x32-led-glow-${uid})`}
          />
          <circle
            ref={clipLedRef}
            cx={CENTER}
            cy={57.8}
            r={1.65}
            fill="#1b2433"
            stroke="#334155"
            strokeWidth={0.45}
          />
          <circle
            cx={47}
            cy={55.5}
            r={1.6}
            fill={phaseOn ? '#38bdf8' : '#1b2433'}
            stroke={phaseOn ? '#bae6fd' : '#334155'}
            strokeWidth={0.45}
            filter={phaseOn ? `url(#x32-led-glow-${uid})` : undefined}
          />
        </>
      )}

      {/* Rotating Machined X32 Encoder Cap */}
      <g
        transform={`rotate(${deg.toFixed(1)} ${CENTER} ${CENTER})`}
        style={{
          transition: dragging ? 'none' : 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        <circle cx={CENTER} cy={CENTER + 1.2} r={CAP_RADIUS + 0.5} fill="rgba(0,0,0,0.72)" />
        <circle
          cx={CENTER}
          cy={CENTER}
          r={CAP_RADIUS}
          fill="#0b0e14"
          stroke="#3a4559"
          strokeWidth={0.6}
        />
        {Array.from({ length: knurlCount }, (_, i) => {
          const a = (i / knurlCount) * 360;
          const p1 = polarToCartesian(CENTER, CENTER, CAP_RADIUS - 0.3, a);
          const p2 = polarToCartesian(CENTER, CENTER, CAP_RADIUS - 1.9, a);
          return (
            <line
              key={i}
              x1={p1.x}
              y1={p1.y}
              x2={p2.x}
              y2={p2.y}
              stroke={i % 2 === 0 ? 'rgba(148,163,184,0.28)' : 'rgba(15,23,42,0.85)'}
              strokeWidth={0.8}
            />
          );
        })}
        <circle
          cx={CENTER}
          cy={CENTER}
          r={CAP_RADIUS - 2.2}
          fill={`url(#x32-cap-${uid})`}
          stroke="rgba(255,255,255,0.12)"
          strokeWidth={0.5}
        />
        <circle
          cx={CENTER}
          cy={CENTER}
          r={6.2}
          fill="none"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth={0.6}
        />
        <line
          x1={CENTER}
          y1={hidePointerLine ? CENTER - CAP_RADIUS + 4.4 : CENTER - 5.2}
          x2={CENTER}
          y2={CENTER - CAP_RADIUS + 2.4}
          stroke={palette === 'gain' && clampedNorm > 0.8 ? '#fb7185' : dragging ? '#ffffff' : accent.ptr}
          strokeWidth={hidePointerLine ? 2.1 : 2.2}
          strokeLinecap="round"
          filter={dragging ? `url(#x32-led-glow-${uid})` : undefined}
        />
      </g>
    </svg>
  );
};

export const X32GainLedKnob: React.FC<X32GainLedKnobProps> = ({
  label = 'GAIN',
  value,
  min = -12,
  max = 40,
  defVal = 12,
  step = 0.5,
  fineStep,
  palette = 'gain',
  bipolar = false,
  showStatusLeds = false,
  phantomOn = false,
  phaseOn = false,
  signalMeterRef,
  channelKey,
  sizeClass = 'w-[60px] h-[60px]',
  onChange,
  title,
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const dragRef = useRef<{ lastY: number; val: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const sigArcRef = useRef<SVGPathElement | null>(null);
  const clipLedRef = useRef<SVGCircleElement | null>(null);
  const clipGlowRef = useRef<SVGCircleElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [sweepFlash, setSweepFlash] = useState(false);

  const clamped = Math.max(min, Math.min(max, value));
  const norm = max === min ? 0.5 : (clamped - min) / (max - min);
  const accent = getAccentColor(palette);

  // Brief hardware-encoder recall glow when switching channels
  useEffect(() => {
    setSweepFlash(true);
    const t = window.setTimeout(() => setSweepFlash(false), 240);
    return () => window.clearTimeout(t);
  }, [channelKey]);

  // Mirror live preamp signal level from preampMeterRef without React re-renders
  useEffect(() => {
    const meterEl = signalMeterRef?.current;
    if (!meterEl) return;

    const fullArcLen = (SWEEP_DEG / 360) * 2 * Math.PI * INNER_ARC_RADIUS;

    const syncFromMeter = () => {
      const rawH = parseFloat(meterEl.style.height || '0');
      const sigPct = Number.isFinite(rawH) ? Math.max(0, Math.min(100, rawH)) : 0;
      const sigNorm = sigPct / 100;
      const isClip = sigPct >= 86;
      const isHot = sigPct >= 66;

      if (rootRef.current) {
        rootRef.current.style.setProperty('--x32-sig', sigNorm.toFixed(3));
        rootRef.current.dataset.clip = isClip ? '1' : '0';
      }
      if (sigArcRef.current) {
        const activeLen = sigPct <= 7 ? 0 : Math.min(fullArcLen, sigNorm * fullArcLen);
        sigArcRef.current.style.strokeDasharray = `${activeLen.toFixed(1)} ${fullArcLen.toFixed(1)}`;
        sigArcRef.current.style.stroke = isClip ? '#ff3b30' : isHot ? '#f59e0b' : '#22c55e';
        sigArcRef.current.style.opacity = sigPct <= 7 ? '0' : (0.55 + sigNorm * 0.45).toFixed(2);
      }
      if (clipLedRef.current && clipGlowRef.current) {
        clipLedRef.current.style.fill = isClip ? '#ff3b30' : isHot ? '#f59e0b' : sigPct > 10 ? '#22c55e' : '#1b2433';
        clipGlowRef.current.style.opacity = isClip ? '0.95' : isHot ? '0.45' : sigPct > 10 ? '0.28' : '0';
        clipGlowRef.current.style.fill = isClip ? '#ef4444' : isHot ? '#f59e0b' : '#22c55e';
      }
    };

    syncFromMeter();
    const mo = new MutationObserver(syncFromMeter);
    mo.observe(meterEl, { attributes: true, attributeFilter: ['style'] });
    return () => mo.disconnect();
  }, [signalMeterRef]);

  const effectiveStep = step || (max - min) / 40;
  const effectiveFineStep = fineStep ?? Math.max(0.05, effectiveStep * 0.25);

  const snap = (raw: number) => {
    const c = Math.max(min, Math.min(max, raw));
    if (step) return Number((Math.round(c / step) * step).toFixed(2));
    return Number(c.toFixed(2));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { lastY: e.clientY, val: clamped };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dy = dragRef.current.lastY - e.clientY;
    dragRef.current.lastY = e.clientY;
    const sens = e.shiftKey ? 0.22 : 1;
    dragRef.current.val = Math.max(min, Math.min(max, dragRef.current.val + (dy / 115) * (max - min) * sens));
    onChange(snap(dragRef.current.val));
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
    const s = e.shiftKey ? effectiveFineStep : effectiveStep;
    onChange(snap(clamped + (e.deltaY < 0 ? s : -s)));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const s = e.shiftKey ? effectiveFineStep : effectiveStep;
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

  return (
    <div
      ref={rootRef}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Number(clamped.toFixed(1))}
      title={
        title ||
        `${label}: ${clamped >= 0 && bipolar ? '+' : ''}${clamped.toFixed(1)} • Kéo/Cuộn (Shift tinh chỉnh) • Nhấp đúp reset`
      }
      data-clip="0"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      onDoubleClick={() => onChange(defVal)}
      onKeyDown={handleKeyDown}
      className={`relative ${sizeClass} shrink-0 rounded-full select-none cursor-ns-resize outline-none focus-visible:ring-1 ${accent.ring} transition-transform duration-150 ${
        dragging ? 'scale-[1.03]' : ''
      }`}
      style={{ '--x32-sig': '0.1' } as React.CSSProperties}
    >
      <X32LedRingSvg
        uid={uid}
        norm={norm}
        palette={palette}
        bipolar={bipolar}
        dragging={dragging}
        sweepFlash={sweepFlash}
        showStatusLeds={showStatusLeds}
        phantomOn={phantomOn}
        phaseOn={phaseOn}
        signalMeterRef={signalMeterRef}
        sigArcRef={sigArcRef}
        clipGlowRef={clipGlowRef}
        clipLedRef={clipLedRef}
      />
    </div>
  );
};
