import {
  AutoFxModePreset,
  BankLayerId,
  EchoParams,
  EqBandKey,
  EqBandParam,
  EqModel,
  FbeNotch,
  FxRouteMode,
  MixerChannel,
  MultiInputRoute,
  MultiOutputRoute,
  OutputBusTarget,
  ProQBand,
  SceneRecallScope,
} from '../types/mixer';

export function faderPctToLinearGain(pct: number): number {
  if (pct <= 0) return 0;
  const clamped = Math.max(0, Math.min(100, pct));
  const db = clamped >= 82 ? ((clamped - 82) / 18) * 10 : ((clamped - 82) / 82) * 60;
  return Math.pow(10, db / 20);
}

export function faderToDbLabel(pct: number): string {
  if (pct <= 0) return '-∞';
  const clamped = Math.max(0, Math.min(100, pct));
  const db = clamped >= 82 ? ((clamped - 82) / 18) * 10 : ((clamped - 82) / 82) * 60;
  return (db >= 0 ? '+' : '') + db.toFixed(1);
}

export function formatHzCompact(hz: number): string {
  return hz >= 1000
    ? `${(hz / 1000).toFixed(hz >= 10000 ? 0 : 1)}k`
    : `${Math.round(hz)}`;
}

export function evalProQBandDb(band: ProQBand, freq: number): number {
  if (band.type === 'hpf') {
    if (freq >= band.freq * 1.45) return 0;
    const oct = Math.max(0, Math.log2((band.freq * 1.45) / Math.max(15, freq)));
    return Math.max(-14, -oct * 13.5);
  }
  if (band.type === 'shelf') {
    const oct = Math.log2(freq / band.freq);
    return band.gain / (1 + Math.exp(-oct * 2.1));
  }
  const oct = Math.log2(freq / band.freq);
  return band.gain * Math.exp(-oct * oct * (band.q * 1.65));
}

export function evalPEQCurveDb(
  freq: number,
  options: {
    eqOn: boolean;
    eqModel: EqModel;
    eqBands: Record<EqBandKey, EqBandParam>;
    hpfOn: boolean;
    hpfFreq: number;
    lpfOn: boolean;
    lpfFreq: number;
    fbeNotches?: FbeNotch[];
    licenseActivated?: boolean;
  },
): number {
  let db = 0;
  const qWidth = options.eqModel === 'VINTAGE' ? 1.05 : 1.6;
  if (options.eqOn) {
    Object.values(options.eqBands).forEach((b) => {
      const octaves = Math.log2(freq / Math.max(15, b.freq));
      db += b.gain * Math.exp(-octaves * octaves * qWidth);
    });
  }
  if (options.hpfOn && freq < options.hpfFreq) {
    db -= Math.min(24, Math.log2(options.hpfFreq / Math.max(15, freq)) * 12);
  }
  if (options.lpfOn && freq > options.lpfFreq) {
    db -= Math.min(24, Math.log2(freq / Math.max(100, options.lpfFreq)) * 12);
  }
  if (options.licenseActivated !== false && Array.isArray(options.fbeNotches)) {
    options.fbeNotches
      .filter((n) => n.active)
      .forEach((n) => {
        const oct = Math.log2(freq / Math.max(20, n.freq));
        db += n.gain * Math.exp(-oct * oct * 36);
      });
  }
  return db;
}

export function makeSaturationCurve(
  driveDb = 0,
  mixPct = 60,
  clipThrDb = 0,
  satOn = true,
  clipperOn = false,
): Float32Array {
  const n = 256;
  const curve = new Float32Array(n);
  const drv = satOn ? 1 + (driveDb / 24) * 4.5 * (mixPct / 100) : 1;
  const ceiling = clipperOn ? Math.max(0.12, Math.pow(10, clipThrDb / 20)) : 1.0;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    let y = satOn ? Math.tanh(x * drv) / Math.tanh(drv) : x;
    if (clipperOn) y = Math.max(-ceiling, Math.min(ceiling, y));
    curve[i] = y;
  }
  return curve;
}

export function computeSubAlignCorrelation(delayMs: number, polInvert: boolean): number {
  const idealDelay = 2.8;
  return Math.max(
    42,
    Math.min(99, Math.round(98 - Math.abs(delayMs - idealDelay) * 8 - (polInvert ? 22 : 0))),
  );
}

export function computeMachineFingerprint(seedInput?: string): string {
  const seed =
    seedInput ??
    (typeof navigator !== 'undefined'
      ? `${navigator.platform || 'DESK'}|${navigator.language || 'vi'}|${navigator.hardwareConcurrency || 4}|${typeof screen !== 'undefined' ? `${screen.width}x${screen.height}` : '1280x800'}`
      : 'DESK|vi|4|1440x900');
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const hex = (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return `DEV-${hex.slice(0, 4)}-${hex.slice(4, 8)}`;
}

export function generateSerialFromDevice(seedInput?: string): string {
  const fp = computeMachineFingerprint(seedInput);
  return `HTNPRO-2026-${fp.replace('DEV-', '').replace('-', '').slice(0, 4) || '0387'}`;
}

export function normalizeSerialInput(raw: string): string {
  const clean = (raw || '').trim().toUpperCase().replace(/\s+/g, '');
  const m = clean.match(/^DEV-([A-Z0-9]{4})-[A-Z0-9]{4}$/);
  if (m) return `HTNPRO-2026-${m[1]}`;
  if (/^[A-Z0-9]{4}$/.test(clean)) return `HTNPRO-2026-${clean}`;
  return clean;
}

export function computeExpectedCodeForSerial(serial: string): string {
  const clean = normalizeSerialInput(serial) || 'HTNPRO-2026-0387';
  let h1 = 2166136261;
  let h2 = 2654435769;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 = Math.imul(h2 ^ (ch + i * 13), 2246822519);
  }
  return `HTN12-2026-${(Math.abs(h1) % 9000) + 1000}-${(Math.abs(h2) % 9000) + 1000}`;
}

export function getLinkPartner(channels: MixerChannel[], ch: MixerChannel | undefined): MixerChannel | null {
  if (!ch || ch.isMaster || ch.id < 1 || ch.id > 62) return null;
  const partnerId = ch.id % 2 === 1 ? ch.id + 1 : ch.id - 1;
  const partner = channels.find((c) => c.id === partnerId);
  if (!partner || partner.kind !== ch.kind) return null;
  return partner;
}

export function getActiveBankLayout(
  channels: MixerChannel[],
  layer: BankLayerId,
): { left: MixerChannel[]; mid: MixerChannel[] } {
  if (layer === '1-12fx') {
    return {
      left: channels.filter((c) => c.id >= 1 && c.id <= 6),
      mid: channels.filter((c) => c.id >= 7 && c.id <= 12),
    };
  }
  let list: MixerChannel[] = [];
  if (layer === '1-8') list = channels.filter((c) => c.id >= 1 && c.id <= 8);
  else if (layer === '9-16') list = channels.filter((c) => c.id >= 9 && c.id <= 16);
  else if (layer === '17-24') list = channels.filter((c) => c.id >= 17 && c.id <= 24);
  else if (layer === '25-32') list = channels.filter((c) => c.id >= 25 && c.id <= 32);
  else if (layer === 'FX') list = channels.filter((c) => (c.id >= 33 && c.id <= 36) || (c.id >= 1 && c.id <= 4));
  else if (layer === 'GRP') list = channels.filter((c) => c.id >= 37 && c.id <= 44);
  else if (layer === 'AUX') list = channels.filter((c) => (c.id >= 45 && c.id <= 50) || c.id === 51 || c.id === 52);
  else if (layer === 'DCA') list = channels.filter((c) => c.id >= 51 && c.id <= 58);
  else if (layer === 'MATRIX') list = channels.filter((c) => (c.id >= 59 && c.id <= 62) || (c.id >= 45 && c.id <= 48));
  else list = channels.filter((c) => c.id >= 1 && c.id <= 8);
  return { left: list.slice(0, 4), mid: list.slice(4, 8) };
}

export function getMuteGroupChannelIds(idx: number): number[] {
  if (idx === 0) return [1, 2, 3, 4];
  if (idx === 1) return [5, 6, 7, 11, 12];
  if (idx === 2) return [8, 9, 10];
  if (idx === 3) return [33, 34, 35, 36];
  if (idx === 4) return [17, 18, 19, 20, 21, 22, 23, 24];
  return [25, 26, 27, 28, 29, 30, 31, 32];
}

export function scoreAudioInputDevice(
  dev: { label?: string; deviceId?: string },
  platform: { isMac?: boolean; isWin?: boolean } = {},
) {
  const lbl = (dev.label || '').toLowerCase();
  const id = (dev.deviceId || '').toLowerCase();
  if (!lbl) {
    return {
      score: 1,
      isUsbOrInterface: false,
      isMacLoopback: false,
      isWinAsio: false,
      isBuiltIn: false,
      driverKind: 'AUDIO' as const,
      shortLabel: 'Microphone / Audio Input',
    };
  }
  const macLoopKeywords = ['blackhole', 'loopback', 'soundflower', 'existential', 'groundcontrol', 'jack', 'aggregate', 'multi-output'];
  const winAsioKeywords = ['asio', 'asio4all', 'voicemeeter', 'vb-audio', 'vb-cable', 'cable output', 'flexasio', 'stereo mix', 'what u hear', 'wasapi', 'steinberg', 'focusrite', 'scarlett', 'behringer', 'x-usb', 'umc', 'motu', 'presonus', 'rme', 'audient'];
  const usbKeywords = ['usb', 'scarlett', 'focusrite', 'behringer', 'x-usb', 'x32', 'xr12', 'xr18', 'umc', 'yamaha', 'steinberg', 'audient', 'motu', 'presonus', 'roland', 'm-audio', 'soundcard', 'sound card', 'interface', 'audio codec', 'podcast', 'condenser', 'shure', 'rode', 'blue yeti', 'hyperx', 'fifine', 'maono', 'creative', 'asio', 'blackhole', 'loopback', 'voicemeeter', 'vb-cable'];
  const builtInKeywords = ['built-in', 'internal', 'macbook', 'imac', 'realtek', 'high definition audio', 'array'];
  const isBuiltIn = builtInKeywords.some((k) => lbl.includes(k));
  const isDefaultAlias = id === 'default' || id === 'communications';
  const isMacLoopback = macLoopKeywords.some((k) => lbl.includes(k));
  const isWinAsio = winAsioKeywords.some((k) => lbl.includes(k));
  const isUsbOrInterface = usbKeywords.some((k) => lbl.includes(k));
  let score = 10;
  if (isUsbOrInterface) score += 50;
  if (platform.isMac && isMacLoopback) score += 40;
  if (platform.isWin && isWinAsio) score += 40;
  if (!isBuiltIn && !isDefaultAlias) score += 15;
  if (isBuiltIn) score -= 20;
  if (isDefaultAlias) score -= 25;
  const cleanName = (dev.label || '').replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*/gi, '').trim();
  const driverKind = isMacLoopback
    ? ('MAC_LPB' as const)
    : isWinAsio
      ? ('WIN_ASIO' as const)
      : isUsbOrInterface
        ? ('USB' as const)
        : ('MIC' as const);
  return {
    score,
    isUsbOrInterface,
    isMacLoopback,
    isWinAsio,
    isBuiltIn,
    driverKind,
    shortLabel: cleanName || dev.label || 'Audio Input',
  };
}

export function shadeHexColor(hex: string, factor = 0.72): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
  if (!m) return '#1e293b';
  const r = Math.max(0, Math.min(255, Math.round(parseInt(m[1], 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(m[2], 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(m[3], 16) * factor)));
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

export function getContrastInkForHex(hex: string): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
  if (!m) return '#06090f';
  const lum = (0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16)) / 255;
  return lum > 0.44 ? '#06090f' : '#f8fafc';
}

export function encodeStereoWavBuffer(
  leftChunks: Float32Array[],
  rightChunks: Float32Array[],
  sampleRate: number,
): ArrayBuffer | null {
  const length = leftChunks.reduce((acc, b) => acc + b.length, 0);
  if (length === 0) return null;
  const interleaved = new Float32Array(length * 2);
  let offset = 0;
  for (let i = 0; i < leftChunks.length; i++) {
    const l = leftChunks[i];
    const r = rightChunks[i] || l;
    for (let j = 0; j < l.length; j++) {
      interleaved[offset++] = l[j];
      interleaved[offset++] = r[j];
    }
  }
  const buffer = new ArrayBuffer(44 + interleaved.length * 2);
  const view = new DataView(buffer);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + interleaved.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, interleaved.length * 2, true);
  let idx = 44;
  for (let i = 0; i < interleaved.length; i++, idx += 2) {
    const s = Math.max(-1, Math.min(1, interleaved[i]));
    view.setInt16(idx, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

export function upsertMultiInputRoute(
  routes: MultiInputRoute[],
  deviceId: string,
  patch: Partial<MultiInputRoute> & { label?: string },
): MultiInputRoute[] {
  const idx = routes.findIndex((r) => r.deviceId === deviceId);
  if (idx === -1) {
    return [
      ...routes,
      {
        deviceId,
        label: patch.label || 'Audio Input',
        chId: patch.chId ?? 1,
        enabled: patch.enabled ?? true,
      },
    ];
  }
  return routes.map((r, i) => (i === idx ? { ...r, ...patch } : r));
}

export function upsertMultiOutputRoute(
  routes: MultiOutputRoute[],
  deviceId: string,
  patch: Partial<MultiOutputRoute> & { label?: string; bus?: OutputBusTarget },
): MultiOutputRoute[] {
  const idx = routes.findIndex((r) => r.deviceId === deviceId);
  if (idx === -1) {
    return [
      ...routes,
      {
        deviceId,
        label: patch.label || 'Audio Output',
        bus: patch.bus ?? 'MAIN_LR',
        enabled: patch.enabled ?? true,
        sinkSupported: patch.sinkSupported ?? false,
      },
    ];
  }
  return routes.map((r, i) => (i === idx ? { ...r, ...patch } : r));
}

export function formatFxRouteBadge(slotId: 1 | 2 | 3 | 4, routeMode: FxRouteMode): string {
  if (routeMode === 'INSERT_CH') return `Insert FX${slotId}`;
  if (routeMode === 'BUS_GROUP') return `Bus FX${slotId}`;
  if (routeMode === 'PARALLEL') return `Parallel FX${slotId}`;
  return `Send/Return FX${slotId}`;
}

export function clampEchoParams(raw: Partial<EchoParams>, fallback?: EchoParams): EchoParams {
  const base: EchoParams = fallback ?? {
    levelPct: 100,
    directPct: 100,
    delayMs: 230,
    repeatPct: 60,
    preDelayMs: 10,
    rChDelayOffsetPct: 10,
    rChPreDelayPct: 20,
    hpfHz: 80,
    lpfHz: 12000,
    mode: 'STEREO',
    bpmSync: false,
    modDepthPct: 25,
  };
  const num = (v: number | undefined, d: number, min: number, max: number) =>
    Number.isFinite(v) ? Math.max(min, Math.min(max, v!)) : d;
  return {
    levelPct: Math.round(num(raw.levelPct, base.levelPct, 0, 100)),
    directPct: Math.round(num(raw.directPct, base.directPct, 0, 100)),
    delayMs: Math.round(num(raw.delayMs, base.delayMs, 0, 1000)),
    repeatPct: Math.round(num(raw.repeatPct, base.repeatPct, 0, 92)),
    preDelayMs: Math.round(num(raw.preDelayMs, base.preDelayMs, 0, 120)),
    rChDelayOffsetPct: Math.round(num(raw.rChDelayOffsetPct, base.rChDelayOffsetPct, -30, 50)),
    rChPreDelayPct: Math.round(num(raw.rChPreDelayPct, base.rChPreDelayPct, 0, 50)),
    hpfHz: Math.round(num(raw.hpfHz, base.hpfHz, 20, 800)),
    lpfHz: Math.round(num(raw.lpfHz, base.lpfHz, 1500, 20000)),
    mode: raw.mode === 'PING_PONG' || raw.mode === 'MOD_TAPE' || raw.mode === 'STEREO' ? raw.mode : base.mode,
    bpmSync: raw.bpmSync ?? base.bpmSync,
    modDepthPct: Math.round(num(raw.modDepthPct, base.modDepthPct, 0, 100)),
  };
}

export function parseAutoFxEchoParams(mode: AutoFxModePreset): EchoParams {
  const lvlMatch = mode.echoLevelDirect.match(/(\d+)\s*%\s*\/\s*(\d+)\s*%/);
  const rMatch = mode.rChDelayPre.match(/([+-]?\d+)\s*%\s*\/\s*(\d+)\s*%/);
  const filtMatch = mode.echoHpfLpf.match(/(\d+(?:\.\d+)?)\s*Hz.*?(\d+(?:\.\d+)?)\s*kHz/i);
  const levelPct = lvlMatch ? Number(lvlMatch[1]) : mode.echoPct;
  const directPct = lvlMatch ? Number(lvlMatch[2]) : 100;
  const rChDelayOffsetPct = rMatch ? Number(rMatch[1]) : 10;
  const rChPreDelayPct = rMatch ? Number(rMatch[2]) : 20;
  const hpfHz = filtMatch ? Number(filtMatch[1]) : 80;
  const lpfHz = filtMatch ? Math.round(Number(filtMatch[2]) * 1000) : 12000;
  return clampEchoParams({
    levelPct,
    directPct,
    delayMs: mode.echoDelayMs,
    repeatPct: mode.echoRepeatPct,
    preDelayMs: mode.echoPreDelayMs,
    rChDelayOffsetPct,
    rChPreDelayPct,
    hpfHz,
    lpfHz,
    mode: mode.id === 9 ? 'MOD_TAPE' : mode.id === 3 || mode.id === 6 ? 'PING_PONG' : 'STEREO',
    bpmSync: false,
    modDepthPct: mode.id === 9 ? 65 : mode.id === 5 ? 35 : 22,
  });
}

export const DEFAULT_RECALL_SCOPE: SceneRecallScope = {
  faders: true,
  eq: true,
  dynamics: true,
  fxRouting: true,
  preampNames: true,
};

export function applySceneWithScope(
  currentChannels: MixerChannel[],
  recalledChannels: MixerChannel[],
  scope: SceneRecallScope,
): MixerChannel[] {
  const recalledById = new Map(recalledChannels.map((c) => [c.id, c]));
  return currentChannels.map((cur) => {
    if (cur.recallSafe) return cur;
    const next = recalledById.get(cur.id);
    if (!next) return cur;
    return {
      ...cur,
      ...(scope.faders
        ? {
            fader: next.fader,
            mute: next.mute,
            solo: next.solo,
            pan: next.pan,
            dcaIdx: next.dcaIdx,
            grpIdx: next.grpIdx,
            linked: next.linked,
          }
        : {}),
      ...(scope.eq
        ? {
            eqOn: next.eqOn,
            eqModel: next.eqModel,
            eqBands: next.eqBands,
            eq15Gains: next.eq15Gains,
            hpfOn: next.hpfOn,
            hpfFreq: next.hpfFreq,
            lpfOn: next.lpfOn,
            lpfFreq: next.lpfFreq,
          }
        : {}),
      ...(scope.dynamics
        ? {
            gateOn: next.gateOn,
            gateThr: next.gateThr,
            compOn: next.compOn,
            compThr: next.compThr,
            heater: next.heater,
          }
        : {}),
      ...(scope.fxRouting
        ? {
            fxSend: next.fxSend,
            sends: next.sends,
            xtecInsert: next.xtecInsert,
            fbeNotches: next.fbeNotches,
            inputSource: next.inputSource,
          }
        : {}),
      ...(scope.preampNames
        ? {
            name: next.name,
            gain: next.gain,
            phantom48v: next.phantom48v,
            phase: next.phase,
            color: next.color,
            customColor: next.customColor,
            icon: next.icon,
          }
        : {}),
    };
  });
}

export function parseMidiCcMessage(
  data: Uint8Array | number[],
): { midiChannel: number; cc: number; value: number; pct: number } | null {
  if (!data || data.length < 3) return null;
  const status = data[0] & 0xf0;
  if (status !== 0xb0) return null;
  const midiChannel = (data[0] & 0x0f) + 1;
  const cc = data[1] & 0x7f;
  const value = data[2] & 0x7f;
  const pct = Math.round((value / 127) * 100);
  return { midiChannel, cc, value, pct };
}

function padOscString(str: string): Uint8Array {
  const encoder = new TextEncoder();
  const raw = encoder.encode(str);
  const totalLen = Math.ceil((raw.length + 1) / 4) * 4;
  const out = new Uint8Array(totalLen);
  out.set(raw);
  return out;
}

export function encodeOscMessage(address: string, floatArg?: number): Uint8Array {
  const addrBytes = padOscString(address.startsWith('/') ? address : `/${address}`);
  if (floatArg === undefined) {
    const tagBytes = padOscString(',');
    const out = new Uint8Array(addrBytes.length + tagBytes.length);
    out.set(addrBytes, 0);
    out.set(tagBytes, addrBytes.length);
    return out;
  }
  const tagBytes = padOscString(',f');
  const valBuf = new ArrayBuffer(4);
  new DataView(valBuf).setFloat32(0, floatArg, false);
  const out = new Uint8Array(addrBytes.length + tagBytes.length + 4);
  out.set(addrBytes, 0);
  out.set(tagBytes, addrBytes.length);
  out.set(new Uint8Array(valBuf), addrBytes.length + tagBytes.length);
  return out;
}



