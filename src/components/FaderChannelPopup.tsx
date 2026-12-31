import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CHANNEL_INPUT_SOURCES, STRIP_ICON_4D_META } from '../data/consolePresets';
import {
  MixerChannel,
  PreampModel,
  ScribbleColor,
  StripIconKey,
} from '../types/mixer';
import { getContrastInkForHex, normalizeHexColor } from '../utils/dspMath';
import { StripIconSvg, resolveChannelIconKey } from './StripIcons';
import { DynEqDeEsserStrip } from './lcd/DynEqDeEsserStrip';
import { DynamicEq6BandRack } from './DynamicEq6BandRack';

const RECENT_COLORS_KEY = 'htnprox_recent_strip_colors_v1';

const CHANNEL_COLOR_PALETTE: string[] = [
  '#f43f5e',
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#eab308',
  '#84cc16',
  '#22c55e',
  '#14b8a6',
  '#06b6d4',
  '#0ea5e9',
  '#3b82f6',
  '#6366f1',
  '#8b5cf6',
  '#a855f7',
  '#d946ef',
  '#ec4899',
  '#475569',
];

const DEFAULT_RECENT_COLORS = [
  '#f43f5e',
  '#f59e0b',
  '#8b5cf6',
  '#f97316',
  '#ec4899',
  '#3b82f6',
  '#0ea5e9',
  '#14b8a6',
];

const PREAMP_MODELS: { id: PreampModel; label: string; hint: string }[] = [
  { id: 'CLEAN', label: 'CLEAN', hint: 'Midas / X32 trung thực' },
  { id: 'TUBE', label: 'TUBE', hint: 'Bóng đèn 610 ấm dày' },
  { id: 'NEVE', label: 'NEVE', hint: '1073 đầy nội lực' },
  { id: 'SSL', label: 'SSL', hint: '4000 rõ nét, punch' },
  { id: 'API', label: 'API', hint: '312 gai góc, sáng' },
];

function getPresetHex(color: ScribbleColor): string {
  switch (color) {
    case 'red':
      return '#ef4444';
    case 'amber':
      return '#f59e0b';
    case 'green':
      return '#22c55e';
    case 'cyan':
      return '#06b6d4';
    case 'purple':
      return '#8b5cf6';
    case 'blue':
    default:
      return '#3b82f6';
  }
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const n = normalizeHexColor(hex, '#7e22ce').slice(1);
  const r = parseInt(n.slice(0, 2), 16) / 255;
  const g = parseInt(n.slice(2, 4), 16) / 255;
  const b = parseInt(n.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return { h: h * 360, s: max === 0 ? 0 : d / max, v: max };
}

function hsvToHex(h: number, s: number, v: number): string {
  const hh = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 60) [r, g, b] = [c, x, 0];
  else if (hh < 120) [r, g, b] = [x, c, 0];
  else if (hh < 180) [r, g, b] = [0, c, x];
  else if (hh < 240) [r, g, b] = [0, x, c];
  else if (hh < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (n: number) => Math.round((n + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function loadRecentColors(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_COLORS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const valid = parsed.filter((c): c is string => typeof c === 'string' && /^#[a-f\d]{6}$/i.test(c));
        if (valid.length > 0) return valid.slice(0, 8);
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_RECENT_COLORS;
}

interface EyeDropperResult {
  sRGBHex: string;
}
declare global {
  interface Window {
    EyeDropper?: new () => { open: () => Promise<EyeDropperResult> };
  }
}

export interface FaderChannelPopupProps {
  channel: MixerChannel;
  partner: MixerChannel | null;
  allChannels?: MixerChannel[];
  initialTab?: 'settings' | 'dyneq6';
  onSwitchChannel?: (chId: number) => void;
  onClose: () => void;
  onRename: (chId: number, name: string) => void;
  onSetCustomColor: (chId: number, hex: string | null) => void;
  onSetIcon: (chId: number, icon: StripIconKey | null) => void;
  onSetInputSource: (chId: number, src: string) => void;
  onToggleLink: (chId: number) => void;
  onUpdateChannel: (chId: number, patch: Partial<MixerChannel>) => void;
  onUpdatePreamp: (
    chId: number,
    patch: Partial<Pick<MixerChannel, 'gain' | 'phantom48v' | 'phase' | 'preampPad20' | 'preampModel' | 'preampDrive' | 'hpfOn' | 'hpfFreq' | 'pan'>>,
  ) => void;
  onResetFaderUnity: (chId: number) => void;
  onOpenEqRta: (chId: number) => void;
}

const LCF_CYCLE_HZ = [20, 40, 80, 100];

export const FaderChannelPopup: React.FC<FaderChannelPopupProps> = ({
  channel: ch,
  partner,
  allChannels,
  initialTab = 'settings',
  onSwitchChannel,
  onClose,
  onRename,
  onSetCustomColor,
  onSetIcon,
  onSetInputSource,
  onToggleLink,
  onUpdateChannel,
  onUpdatePreamp,
  onResetFaderUnity,
  onOpenEqRta,
}) => {
  const activeHex = useMemo(
    () => normalizeHexColor(ch.customColor || getPresetHex(ch.color), '#7e22ce').toUpperCase(),
    [ch.customColor, ch.color],
  );
  const [popupTab, setPopupTab] = useState<'settings' | 'dyneq6'>(initialTab);
  const [iconGroupFilter, setIconGroupFilter] = useState<'all' | 'inst' | 'spk'>('all');
  const [nameDraft, setNameDraft] = useState(ch.name);
  const [hexDraft, setHexDraft] = useState(activeHex);
  const [recentColors, setRecentColors] = useState<string[]>(loadRecentColors);
  const [hsv, setHsv] = useState(() => hexToHsv(activeHex));
  const [eyeDropperHint, setEyeDropperHint] = useState<string | null>(null);
  const wheelRef = useRef<HTMLCanvasElement | null>(null);
  const draggingWheelRef = useRef(false);

  useEffect(() => {
    setNameDraft(ch.name);
  }, [ch.id, ch.name]);

  useEffect(() => {
    setHexDraft(activeHex);
    setHsv(hexToHsv(activeHex));
  }, [activeHex]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const commitColor = (hex: string, recordRecent = true) => {
    const norm = normalizeHexColor(hex, activeHex).toUpperCase();
    setHexDraft(norm);
    setHsv(hexToHsv(norm));
    onSetCustomColor(ch.id, norm.toLowerCase());
    if (recordRecent) {
      setRecentColors((prev) => {
        const next = [norm, ...prev.filter((c) => c.toUpperCase() !== norm)].slice(0, 8);
        try {
          localStorage.setItem(RECENT_COLORS_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    }
  };

  // Draw HSV color wheel canvas
  useEffect(() => {
    const cvs = wheelRef.current;
    if (!cvs) return;
    const size = 108;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cvs.width = size * dpr;
    cvs.height = size * dpr;
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = size / 2;
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - r;
        const dy = y - r;
        const dist = Math.hypot(dx, dy);
        const idx = (y * size + x) * 4;
        if (dist <= r) {
          const sat = Math.min(1, dist / r);
          const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
          const c = hsv.v * sat;
          const xVal = c * (1 - Math.abs(((angle / 60) % 2) - 1));
          const m = hsv.v - c;
          let rr = 0;
          let gg = 0;
          let bb = 0;
          if (angle < 60) [rr, gg, bb] = [c, xVal, 0];
          else if (angle < 120) [rr, gg, bb] = [xVal, c, 0];
          else if (angle < 180) [rr, gg, bb] = [0, c, xVal];
          else if (angle < 240) [rr, gg, bb] = [0, xVal, c];
          else if (angle < 300) [rr, gg, bb] = [xVal, 0, c];
          else [rr, gg, bb] = [c, 0, xVal];
          data[idx] = Math.round((rr + m) * 255);
          data[idx + 1] = Math.round((gg + m) * 255);
          data[idx + 2] = Math.round((bb + m) * 255);
          data[idx + 3] = 255;
        } else {
          data[idx + 3] = 0;
        }
      }
    }
    const off = document.createElement('canvas');
    off.width = size;
    off.height = size;
    off.getContext('2d')?.putImageData(img, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(off, 0, 0);
  }, [hsv.v]);

  const handleWheelPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = wheelRef.current?.getBoundingClientRect();
    if (!rect) return;
    const r = rect.width / 2;
    const dx = e.clientX - rect.left - r;
    const dy = e.clientY - rect.top - r;
    const dist = Math.min(r, Math.hypot(dx, dy));
    const sat = dist / r;
    const hue = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    const nextHsv = { h: hue, s: sat, v: hsv.v };
    setHsv(nextHsv);
    commitColor(hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v), false);
  };

  const handleEyeDropper = async () => {
    if (typeof window !== 'undefined' && window.EyeDropper) {
      try {
        const res = await new window.EyeDropper().open();
        if (res?.sRGBHex) {
          commitColor(res.sRGBHex, true);
          setEyeDropperHint(null);
        }
      } catch {
        // user canceled
      }
    } else {
      setEyeDropperHint('Trình duyệt không hỗ trợ Ống hút — chọn trực tiếp trên vòng màu.');
      setTimeout(() => setEyeDropperHint(null), 2600);
    }
  };

  const dotAngleRad = (hsv.h * Math.PI) / 180;
  const dotRadius = hsv.s * 50;
  const dotX = 54 + Math.cos(dotAngleRad) * dotRadius;
  const dotY = 54 + Math.sin(dotAngleRad) * dotRadius;

  const panText =
    ch.pan === 0 ? 'C' : ch.pan < 0 ? `L${Math.abs(Math.round(ch.pan))}` : `R${Math.round(ch.pan)}`;
  const effectiveGainDb = ch.gain - (ch.preampPad20 ? 20 : 0);
  const currentPreampModel: PreampModel = ch.preampModel || 'CLEAN';
  const currentDrive = ch.preampDrive ?? Math.round((ch.heater?.satDrive ?? 0) * 4);
  const iconKey = resolveChannelIconKey(ch);
  const ink = getContrastInkForHex(activeHex);

  const sourceOptions = useMemo(() => {
    const list = new Set<string>([...CHANNEL_INPUT_SOURCES]);
    if (ch.inputSource) list.add(ch.inputSource);
    if (ch.kind === 'fx') list.add('FX RETURN');
    return Array.from(list);
  }, [ch.inputSource, ch.kind]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Tùy chỉnh kênh ${ch.code} ${ch.name}`}
      data-testid="fader-channel-popup"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-3"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${popupTab === 'dyneq6' ? 'max-w-5xl' : 'max-w-[440px]'} max-h-[92vh] overflow-y-auto rounded-2xl border border-sky-500/45 bg-gradient-to-b from-[#0f1a33] via-[#0a1226] to-[#060b17] shadow-[0_0_46px_rgba(56,189,248,0.22),0_22px_56px_rgba(0,0,0,0.88)] text-slate-100 p-3.5 flex flex-col gap-3 transition-[max-width] duration-200`}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-sky-900/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-9 h-9 rounded-full flex items-center justify-center border-2 border-white/75 shrink-0"
              style={{
                background: activeHex,
                color: ink,
                boxShadow: `0 0 18px ${activeHex}99`,
              }}
            >
              <StripIconSvg iconKey={iconKey} size={18} color={ink} />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="text-[13px] font-extrabold tracking-wide flex items-center gap-1 truncate">
                <span className="text-white">{ch.code}</span>
                <span className="text-slate-500">-</span>
                <span style={{ color: activeHex }} className="truncate">
                  {ch.name}
                </span>
              </div>
              <div className="text-[8.5px] text-slate-400">
                Cài đặt kênh &amp; Dynamic EQ 6-Band
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {allChannels && onSwitchChannel && allChannels.length > 0 && (
              <select
                aria-label="Chuyển kênh nhanh"
                value={ch.id}
                onChange={(e) => onSwitchChannel(Number(e.target.value))}
                className="h-7 rounded-md border border-sky-500/45 bg-[#070f20] px-1.5 text-[9px] font-mono-tech font-bold text-sky-200 max-w-[116px] cursor-pointer"
              >
                {allChannels.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.code} · {item.name}
                  </option>
                ))}
              </select>
            )}
            <div className="flex items-center bg-[#060c1a] border border-sky-900/70 rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setPopupTab('settings')}
                className={`px-2 py-1 rounded text-[9px] font-extrabold cursor-pointer transition ${
                  popupTab === 'settings'
                    ? 'bg-sky-500/25 border border-sky-400/70 text-sky-100'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                Cài đặt
              </button>
              <button
                type="button"
                onClick={() => setPopupTab('dyneq6')}
                className={`px-2 py-1 rounded text-[9px] font-extrabold cursor-pointer transition ${
                  popupTab === 'dyneq6'
                    ? 'bg-emerald-500/25 border border-emerald-400/70 text-emerald-100'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                6-Band EQ
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng cửa sổ"
              className="w-7 h-7 rounded-full border border-slate-600/80 bg-slate-800/80 hover:bg-slate-700 text-slate-200 flex items-center justify-center text-sm font-bold cursor-pointer"
            >
              ×
            </button>
          </div>
        </div>

        {popupTab === 'dyneq6' && (
          <DynamicEq6BandRack
            storageKey={`htnprox_ch_dyneq6_${ch.id}_v1`}
            bypassed={!ch.eqOn}
            rtaTint="blue"
            titleLabel={`${ch.code} (${ch.name}) — 6-Band Dynamic EQ`}
            onOpenChannelSettings={() => setPopupTab('settings')}
            onSyncProQBands={(bands) => {
              const lowB = bands[0];
              const lmB = bands[1];
              const hmB = bands[3];
              const hiB = bands[5];
              onUpdateChannel(ch.id, {
                eqOn: true,
                eqBands: {
                  low: { freq: lowB.freq, gain: Math.max(-15, Math.min(15, lowB.gain)) },
                  lomid: { freq: lmB.freq, gain: Math.max(-15, Math.min(15, lmB.gain)) },
                  himid: { freq: hmB.freq, gain: Math.max(-15, Math.min(15, hmB.gain)) },
                  high: { freq: hiB.freq, gain: Math.max(-15, Math.min(15, hiB.gain)) },
                },
              });
            }}
          />
        )}

        {popupTab === 'settings' && (
        <>

        {/* Rename Channel / Fader */}
        <div className="flex flex-col gap-1">
          <label
            htmlFor="popup-ch-name"
            className="text-[8.5px] font-extrabold tracking-[0.12em] text-slate-300 uppercase"
          >
            ĐỔI TÊN KÊNH / FADER
          </label>
          <div className="relative">
            <input
              id="popup-ch-name"
              type="text"
              value={nameDraft}
              maxLength={14}
              onChange={(e) => {
                setNameDraft(e.target.value);
                onRename(ch.id, e.target.value);
              }}
              placeholder="Nhập tên kênh..."
              className="w-full h-9 rounded-lg border border-slate-700/90 bg-[#080d18] pl-3 pr-8 text-[13px] font-extrabold text-white focus:outline-none focus:border-sky-400"
            />
            {nameDraft && (
              <button
                type="button"
                aria-label="Xóa tên kênh"
                onClick={() => {
                  setNameDraft('');
                  onRename(ch.id, ch.code);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-slate-700/80 hover:bg-slate-600 text-slate-200 text-xs flex items-center justify-center cursor-pointer"
              >
                ×
              </button>
            )}
          </div>
        </div>

        {/* Color Palette */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[8.5px] font-extrabold tracking-[0.12em] text-slate-300 uppercase">
              MÀU KÊNH
            </span>
            {ch.customColor && (
              <button
                type="button"
                onClick={() => onSetCustomColor(ch.id, null)}
                className="text-[8px] font-bold text-slate-400 hover:text-white underline cursor-pointer"
              >
                Mặc định
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {CHANNEL_COLOR_PALETTE.map((hex) => {
              const isActive = activeHex.toUpperCase() === hex.toUpperCase();
              return (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Chọn màu ${hex}`}
                  onClick={() => commitColor(hex, true)}
                  className={`w-6 h-6 rounded-full cursor-pointer transition-transform hover:scale-110 ${
                    isActive ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0e1425]' : 'border border-white/15'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
          </div>

          <span className="text-[8px] font-extrabold tracking-[0.12em] text-slate-400 uppercase mt-1">
            MÀU ĐÃ DÙNG GẦN ĐÂY
          </span>
          <div className="flex flex-wrap gap-1.5">
            {recentColors.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Màu gần đây ${hex}`}
                onClick={() => commitColor(hex, false)}
                className="w-5 h-5 rounded-full border border-white/20 cursor-pointer hover:scale-110 transition-transform"
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        </div>

        {/* Color Wheel + Luminance + Hex + EyeDropper */}
        <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[#090e1a] border border-slate-700/60">
          <div className="relative w-[108px] h-[108px] shrink-0">
            <canvas
              ref={wheelRef}
              className="w-[108px] h-[108px] rounded-full cursor-crosshair touch-none"
              onPointerDown={(e) => {
                draggingWheelRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                handleWheelPointer(e);
              }}
              onPointerMove={(e) => {
                if (!draggingWheelRef.current) return;
                handleWheelPointer(e);
              }}
              onPointerUp={() => {
                if (draggingWheelRef.current) {
                  draggingWheelRef.current = false;
                  commitColor(hsvToHex(hsv.h, hsv.s, hsv.v), true);
                }
              }}
            />
            <div
              className="pointer-events-none absolute w-3.5 h-3.5 rounded-full border-2 border-white shadow-[0_0_6px_rgba(0,0,0,0.9)] -translate-x-1/2 -translate-y-1/2"
              style={{ left: dotX, top: dotY, backgroundColor: activeHex }}
            />
          </div>

          {/* Vertical Brightness Slider */}
          <div className="flex flex-col items-center justify-center h-[108px] w-6 shrink-0">
            <div
              className="relative w-5 h-full rounded-full border border-slate-600/80 overflow-hidden cursor-ns-resize touch-none"
              style={{
                background: `linear-gradient(to bottom, ${hsvToHex(hsv.h, hsv.s, 1)} 0%, #000000 100%)`,
              }}
              onPointerDown={(e) => {
                const el = e.currentTarget;
                el.setPointerCapture(e.pointerId);
                const update = (clientY: number) => {
                  const rect = el.getBoundingClientRect();
                  const v = Math.max(0.12, Math.min(1, 1 - (clientY - rect.top) / rect.height));
                  const next = { ...hsv, v };
                  setHsv(next);
                  commitColor(hsvToHex(next.h, next.s, next.v), false);
                };
                update(e.clientY);
                const onMove = (ev: PointerEvent) => update(ev.clientY);
                const onUp = () => {
                  el.removeEventListener('pointermove', onMove);
                  el.removeEventListener('pointerup', onUp);
                  commitColor(hsvToHex(hsv.h, hsv.s, hsv.v), true);
                };
                el.addEventListener('pointermove', onMove);
                el.addEventListener('pointerup', onUp);
              }}
            >
              <div
                className="absolute left-0 right-0 h-1 bg-white rounded-full shadow-[0_0_4px_#000]"
                style={{ top: `${Math.max(4, Math.min(96, (1 - hsv.v) * 100))}%` }}
              />
            </div>
          </div>

          {/* Live Preview + Hex + EyeDropper */}
          <div className="flex-1 min-w-0 flex flex-col gap-1.5">
            <div
              className="h-7 w-full rounded-lg border border-white/25"
              style={{ backgroundColor: activeHex, boxShadow: `0 0 12px ${activeHex}55` }}
            />
            <span className="text-[7.5px] font-extrabold tracking-[0.12em] text-slate-400 uppercase">
              MÃ HEX
            </span>
            <input
              type="text"
              value={hexDraft}
              maxLength={7}
              onChange={(e) => {
                const val = e.target.value;
                setHexDraft(val);
                if (/^#?[a-f\d]{6}$/i.test(val.trim())) {
                  commitColor(val, true);
                }
              }}
              onBlur={() => setHexDraft(activeHex)}
              className="h-7 w-full rounded-md border border-slate-700 bg-[#060a14] px-2 text-[10px] font-mono-tech font-extrabold text-white uppercase"
            />
            <button
              type="button"
              onClick={() => void handleEyeDropper()}
              className="h-7 w-full rounded-md border border-blue-400/50 bg-blue-500/15 hover:bg-blue-500/25 text-blue-200 text-[9px] font-extrabold cursor-pointer flex items-center justify-center gap-1"
            >
              <span>💧</span>
              <span>Ống hút</span>
            </button>
          </div>
        </div>
        {eyeDropperHint && (
          <div className="text-[8px] text-amber-300 bg-amber-950/50 border border-amber-500/40 rounded px-2 py-1">
            {eyeDropperHint}
          </div>
        )}

        {/* 3 Compact Hardware Tiles: Input Source / +48V / Stereo Link */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-slate-700/75 bg-[#090e1a] p-2 flex flex-col gap-1">
            <span className="text-[7px] font-extrabold tracking-[0.1em] text-slate-400 uppercase">
              NGUỒN VÀO
            </span>
            <select
              aria-label="Chọn nguồn vào"
              value={ch.inputSource || 'MIC'}
              onChange={(e) => onSetInputSource(ch.id, e.target.value)}
              className="w-full h-7 rounded-md border border-slate-700 bg-[#121a2d] px-1.5 text-[8.5px] font-extrabold text-white cursor-pointer"
            >
              {sourceOptions.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-xl border border-slate-700/75 bg-[#090e1a] p-2 flex flex-col justify-between gap-1">
            <span className="text-[7px] font-extrabold tracking-[0.1em] text-slate-400 uppercase">
              +48V PHANTOM
            </span>
            <button
              type="button"
              aria-pressed={ch.phantom48v}
              onClick={() => onUpdatePreamp(ch.id, { phantom48v: !ch.phantom48v })}
              className="flex items-center gap-1.5 cursor-pointer"
            >
              <span
                className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center ${
                  ch.phantom48v ? 'bg-rose-500 justify-end' : 'bg-slate-700 justify-start'
                }`}
              >
                <span className="w-3 h-3 rounded-full bg-white shadow" />
              </span>
              <span
                className={`text-[8.5px] font-extrabold ${
                  ch.phantom48v ? 'text-rose-300' : 'text-slate-400'
                }`}
              >
                {ch.phantom48v ? 'BẬT' : 'TẮT'}
              </span>
            </button>
          </div>

          <div className="rounded-xl border border-slate-700/75 bg-[#090e1a] p-2 flex flex-col justify-between gap-1">
            <span className="text-[7px] font-extrabold tracking-[0.1em] text-slate-400 uppercase">
              LINK STEREO
            </span>
            {partner ? (
              <button
                type="button"
                aria-pressed={ch.linked}
                onClick={() => onToggleLink(ch.id)}
                className="flex items-center gap-1.5 cursor-pointer"
              >
                <span
                  className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center ${
                    ch.linked ? 'bg-sky-400 justify-end' : 'bg-slate-700 justify-start'
                  }`}
                >
                  <span className="w-3 h-3 rounded-full bg-white shadow" />
                </span>
                <span
                  className={`text-[8.5px] font-extrabold ${
                    ch.linked ? 'text-sky-300' : 'text-slate-400'
                  }`}
                >
                  {partner.code}
                </span>
              </button>
            ) : (
              <span className="text-[8px] font-bold text-slate-500">MONO</span>
            )}
          </div>
        </div>

        {/* Upgraded PREAMP CH Section */}
        <div className="rounded-xl border border-blue-500/35 bg-[#080d18] p-2.5 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[8.5px] font-extrabold tracking-[0.12em] text-sky-300 uppercase">
              BỘ PREAMP ({ch.code})
            </span>
            <span className="text-[8px] font-mono-tech text-slate-400">
              EFF: <strong className="text-emerald-300">{effectiveGainDb >= 0 ? '+' : ''}{effectiveGainDb.toFixed(1)} dB</strong>
            </span>
          </div>

          {/* Preamp Voicing Model Selector */}
          <div className="grid grid-cols-5 gap-1">
            {PREAMP_MODELS.map((pm) => {
              const active = currentPreampModel === pm.id;
              return (
                <button
                  key={pm.id}
                  type="button"
                  title={pm.hint}
                  aria-pressed={active}
                  onClick={() => onUpdatePreamp(ch.id, { preampModel: pm.id })}
                  className={`py-1 rounded-md border text-[7.5px] font-extrabold cursor-pointer transition-colors ${
                    active
                      ? 'bg-sky-500/25 border-sky-400 text-sky-200 shadow-[0_0_8px_rgba(56,189,248,0.28)]'
                      : 'bg-[#0e1526] border-slate-700/80 text-slate-400 hover:text-white'
                  }`}
                >
                  {pm.label}
                </button>
              );
            })}
          </div>

          {/* GAIN slider */}
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[8.5px]">
              <span className="font-extrabold text-slate-300 tracking-wider">GAIN</span>
              <span className="font-mono-tech font-extrabold" style={{ color: activeHex }}>
                {ch.gain >= 0 ? '+' : ''}{ch.gain.toFixed(1)} dB
              </span>
            </div>
            <input
              type="range"
              aria-label={`Preamp Gain ${ch.code}`}
              min={-12}
              max={60}
              step={0.5}
              value={ch.gain}
              onChange={(e) => onUpdatePreamp(ch.id, { gain: Number(e.target.value) })}
              className="w-full accent-sky-400 cursor-pointer"
            />
            <div className="flex justify-between text-[6.5px] font-mono-tech text-slate-500">
              <span>-12</span>
              <span>0</span>
              <span>+30</span>
              <span>+60 dB</span>
            </div>
          </div>

          {/* DRIVE saturation slider */}
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[8.5px]">
              <span className="font-extrabold text-amber-300 tracking-wider">WARMTH / DRIVE</span>
              <span className="font-mono-tech font-extrabold text-amber-300">{currentDrive}%</span>
            </div>
            <input
              type="range"
              aria-label={`Preamp Drive ${ch.code}`}
              min={0}
              max={100}
              step={1}
              value={currentDrive}
              onChange={(e) => onUpdatePreamp(ch.id, { preampDrive: Number(e.target.value) })}
              className="w-full accent-amber-400 cursor-pointer"
            />
          </div>

          {/* PAD -20dB, Phase 180°, HPF Cut row */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              aria-pressed={Boolean(ch.preampPad20)}
              onClick={() => onUpdatePreamp(ch.id, { preampPad20: !ch.preampPad20 })}
              className={`py-1 rounded-md border text-[8px] font-extrabold cursor-pointer ${
                ch.preampPad20
                  ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                  : 'bg-[#0e1526] border-slate-700 text-slate-300'
              }`}
            >
              PAD -20dB
            </button>
            <button
              type="button"
              aria-pressed={ch.phase}
              onClick={() => onUpdatePreamp(ch.id, { phase: !ch.phase })}
              className={`py-1 rounded-md border text-[8px] font-extrabold cursor-pointer ${
                ch.phase
                  ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                  : 'bg-[#0e1526] border-slate-700 text-slate-300'
              }`}
            >
              {ch.phase ? 'Ø 180° BẬT' : 'Ø 0° THUẬN'}
            </button>
            <button
              type="button"
              aria-pressed={ch.hpfOn}
              title="Bấm để đổi nhanh tần số LCF (20 / 40 / 80 / 100 Hz)"
              onClick={() => {
                const curHz = Math.round(ch.hpfFreq);
                const idx = LCF_CYCLE_HZ.indexOf(curHz);
                const nextHz = LCF_CYCLE_HZ[(idx + 1) % LCF_CYCLE_HZ.length];
                onUpdatePreamp(ch.id, { hpfOn: nextHz > 20, hpfFreq: nextHz });
              }}
              className={`py-1 rounded-md border text-[8px] font-extrabold cursor-pointer ${
                ch.hpfOn
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                  : 'bg-[#0e1526] border-slate-700 text-slate-300'
              }`}
            >
              LCF {Math.round(ch.hpfFreq)}Hz
            </button>
          </div>

          {ch.hpfOn && (
            <div className="flex items-center gap-2">
              <span className="text-[7px] font-bold text-slate-400 w-10">HPF</span>
              <input
                type="range"
                aria-label={`Tần số cắt thấp HPF ${ch.code}`}
                min={20}
                max={400}
                step={5}
                value={ch.hpfFreq}
                onChange={(e) => onUpdatePreamp(ch.id, { hpfFreq: Number(e.target.value) })}
                className="flex-1 accent-emerald-400 cursor-pointer"
              />
              <span className="text-[7.5px] font-mono-tech font-bold text-emerald-300 w-11 text-right">
                {Math.round(ch.hpfFreq)} Hz
              </span>
            </div>
          )}

          {/* PAN slider */}
          <div className="flex flex-col gap-0.5 pt-1 border-t border-slate-800">
            <div className="flex items-center justify-between text-[8.5px]">
              <span className="font-extrabold text-slate-300 tracking-wider">PAN</span>
              <span className="font-mono-tech font-extrabold text-cyan-300">{panText}</span>
            </div>
            <input
              type="range"
              aria-label={`Pan ${ch.code}`}
              min={-100}
              max={100}
              step={1}
              value={ch.pan}
              onChange={(e) => onUpdatePreamp(ch.id, { pan: Number(e.target.value) })}
              className="w-full accent-cyan-400 cursor-pointer"
            />
            <div className="flex justify-between text-[6.5px] font-mono-tech text-slate-500">
              <span>L</span>
              <span>C</span>
              <span>R</span>
            </div>
          </div>
        </div>

        {/* 26 4D Instrument & Speaker Icons Grid with Filter */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[8.5px] font-extrabold tracking-[0.12em] text-slate-300 uppercase">
              BIỂU TƯỢNG NHẠC CỤ &amp; LOA 4D
            </span>
            {ch.icon && ch.icon !== 'auto' && (
              <button
                type="button"
                onClick={() => onSetIcon(ch.id, null)}
                className="text-[7.5px] font-bold text-sky-300 hover:text-white underline cursor-pointer"
              >
                Auto
              </button>
            )}
          </div>
          <div
            className="flex overflow-hidden rounded-lg border border-sky-900/70 bg-[#070d1b]"
            role="group"
            aria-label="Lọc biểu tượng"
          >
            {([
              ['all', 'Tất cả'],
              ['inst', 'Nhạc cụ'],
              ['spk', 'Loa'],
            ] as const).map(([gid, label]) => (
              <button
                key={gid}
                type="button"
                onClick={() => setIconGroupFilter(gid)}
                className={`flex-1 py-1 text-[9px] font-extrabold cursor-pointer transition ${
                  iconGroupFilter === gid
                    ? 'bg-sky-500/30 text-sky-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {(['inst', 'spk'] as const)
            .filter((g) => iconGroupFilter === 'all' || iconGroupFilter === g)
            .map((grp) => (
              <div key={grp} className="flex flex-col gap-1">
                <span className="text-[7px] font-extrabold tracking-[0.12em] text-slate-400 uppercase">
                  {grp === 'inst' ? 'NHẠC CỤ' : 'LOA / ĐẦU RA'}
                </span>
                <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5">
                  {STRIP_ICON_4D_META.filter((ic) => ic.group === grp).map((ic) => {
                    const active = (ch.icon || resolveChannelIconKey(ch)) === ic.key;
                    return (
                      <button
                        key={ic.key}
                        type="button"
                        title={ic.label}
                        aria-label={`Icon ${ic.label}`}
                        aria-pressed={active}
                        onClick={() => onSetIcon(ch.id, ic.key)}
                        className="flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-xl border cursor-pointer transition-transform duration-150 hover:-translate-y-0.5 active:scale-95"
                        style={
                          active
                            ? {
                                borderColor: activeHex,
                                background: `linear-gradient(160deg, ${activeHex}40, ${activeHex}14 55%, #0e1424)`,
                                color: activeHex,
                                boxShadow: `0 0 14px ${activeHex}66, inset 0 1px 0 rgba(255,255,255,0.32)`,
                              }
                            : {
                                borderColor: 'rgba(51,65,85,0.7)',
                                background: 'linear-gradient(160deg, #162038, #0c1222 65%)',
                                color: '#94a3b8',
                              }
                        }
                      >
                        <StripIconSvg iconKey={ic.key} size={20} color={active ? activeHex : '#9aa6bb'} />
                        <span className="text-[7px] font-bold leading-tight text-center line-clamp-1">
                          {ic.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
        </div>

        {/* Unified Dynamic EQ & De-Esser Control */}
        <DynEqDeEsserStrip
          channel={ch}
          onUpdateChannel={onUpdateChannel}
          compact
        />
        </>
        )}

        {/* Quick Footer Actions */}
        <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-slate-700/60">
          <button
            type="button"
            onClick={() => {
              onResetFaderUnity(ch.id);
              onUpdateChannel(ch.id, { mute: false });
            }}
            className="h-8 rounded-lg border border-slate-600 bg-[#121a2d] hover:bg-slate-800 text-[9px] font-extrabold text-amber-300 cursor-pointer"
          >
            Fader 0 dB
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenEqRta(ch.id);
              onClose();
            }}
            className="h-8 rounded-lg border border-cyan-500/50 bg-cyan-950/50 hover:bg-cyan-900/60 text-[9px] font-extrabold text-cyan-200 cursor-pointer"
          >
            EQ/RTA & Hú
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-blue-400/70 bg-blue-600 hover:bg-blue-500 text-[9px] font-extrabold text-white cursor-pointer"
          >
            Xong
          </button>
        </div>
      </div>
    </div>
  );
};
