import React, { useEffect, useRef, useState } from 'react';
import { AUTO_FX_9_MODES, CH_15_EQ_FREQS } from '../../data/consolePresets';
import {
  AutoFxModePreset,
  MixerChannel,
  RoomCaptureFrame,
  RoomFxCaptureResult,
} from '../../types/mixer';
import {
  analyzeRoomFxCapture,
  buildCapturedAutoFxMode,
  computeLogRtaSpectrum,
  evalIso226ThresholdDb,
  findLogRtaPeak,
  formatHzCompact,
} from '../../utils/dspMath';
import { audioEngine } from '../../audio/audioEngine';
import { MeterTickPayload } from './MetersHomeView';

interface AutoFbeViewProps {
  channel: MixerChannel;
  channels?: MixerChannel[];
  autoFbeActive: boolean;
  vocalActivityDetected: boolean;
  usbActiveLabel?: string;
  licenseActivated: boolean;
  licenseSerial: string;
  fbeSensitivity?: 'low' | 'mid' | 'high';
  fbeScanMode?: 'auto' | 'manual' | 'live';
  fbeSubTab?: 'antifb' | 'vocal';
  lastFbeEvent?: string | null;
  onChangeFbeSensitivity?: (s: 'low' | 'mid' | 'high') => void;
  onChangeFbeScanMode?: (m: 'auto' | 'manual' | 'live') => void;
  onChangeFbeSubTab?: (t: 'antifb' | 'vocal') => void;
  onSelectChannel?: (chId: number) => void;
  onOpenLicenseModal: () => void;
  onToggleAutoFbe: () => void;
  onToggleChannelFbe?: (chId: number) => void;
  onToggleChannelVocalAssist?: (chId: number) => void;
  onScanChannel: (chId: number, source?: 'fbe' | 'vocal') => void;
  onScanVocalBank: () => void;
  onClearNotches: (chId: number) => void;
  onToggleNotch: (chId: number, idx: number) => void;
  onToggleLockNotch?: (chId: number, idx: number) => void;
  onUndoNotch?: (chId: number) => void;
  onOpenEqRtaForChannel?: (chId: number) => void;
  onUpdateChannel?: (chId: number, patch: Partial<MixerChannel>) => void;
  onApplyVocalEqPreset?: (chId: number, preset: 'clean' | 'warm' | 'bright' | 'antimud') => void;
  fxModes?: AutoFxModePreset[];
  onApplyRoomFxAndEq?: (payload: {
    modeId: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
    modePreset: AutoFxModePreset;
    saveEqChId: number;
    eq15Gains: number[];
    suggestedHpfHz: number;
    summary: string;
  }) => void;
  onOpenEffects?: () => void;
  onEnsureAudio?: () => void;
  autoDucking?: boolean;
  duckingActive?: boolean;
  onToggleAutoDucking?: () => void;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

const DB_MARKS = [-20, -40, -60, -80, -100];
const FREQ_TICKS = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export const AutoFbeView: React.FC<AutoFbeViewProps> = ({
  channel: ch,
  channels = [],
  autoFbeActive,
  vocalActivityDetected,
  usbActiveLabel,
  licenseActivated,
  licenseSerial,
  fbeSensitivity,
  fbeScanMode,
  fbeSubTab,
  lastFbeEvent,
  onChangeFbeSensitivity,
  onChangeFbeScanMode,
  onChangeFbeSubTab,
  onSelectChannel,
  onOpenLicenseModal,
  onToggleAutoFbe,
  onToggleChannelFbe,
  onToggleChannelVocalAssist,
  onScanChannel,
  onScanVocalBank,
  onClearNotches,
  onToggleNotch,
  onToggleLockNotch,
  onUndoNotch,
  onOpenEqRtaForChannel,
  onUpdateChannel,
  onApplyVocalEqPreset,
  fxModes,
  onApplyRoomFxAndEq,
  onOpenEffects,
  onEnsureAudio,
  autoDucking,
  duckingActive,
  onToggleAutoDucking,
  registerTick,
}) => {
  const [localScanMode, setLocalScanMode] = useState<'auto' | 'manual' | 'live'>('auto');
  const [localSubTab, setLocalSubTab] = useState<'antifb' | 'vocal'>('antifb');
  const [localSensitivity, setLocalSensitivity] = useState<'low' | 'mid' | 'high'>('mid');
  const [showIso226, setShowIso226] = useState<boolean>(false);
  const [feedbackAlert, setFeedbackAlert] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState<boolean>(false);

  // Room Mic FX (Reverb + Echo) & EQ Capture Analyzer state
  const availableModes = fxModes && fxModes.length === 9 ? fxModes : AUTO_FX_9_MODES;
  const [captureChId, setCaptureChId] = useState<number>(ch.kind === 'input' ? ch.id : 1);
  const targetModeId: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 = 1;
  const [saveEqChId, setSaveEqChId] = useState<number>(ch.kind === 'input' ? ch.id : 1);
  const [captureDurationSec, setCaptureDurationSec] = useState<3 | 5 | 8>(5);
  const [autoApplyCapture, setAutoApplyCapture] = useState<boolean>(true);

  // Dugan-style Gain Sharing Auto-Mix state (persisted in localStorage)
  const [duganOpen, setDuganOpen] = useState<boolean>(false);
  const [duganEnabled, setDuganEnabled] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem('htnprox_dugan_automix_v1');
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p.enabled === 'boolean') return p.enabled;
      }
    } catch {
      // ignore storage errors
    }
    return false;
  });
  const [duganStrengthPct, setDuganStrengthPct] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('htnprox_dugan_automix_v1');
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p.strengthPct === 'number') return Math.max(0, Math.min(100, p.strengthPct));
      }
    } catch {
      // ignore storage errors
    }
    return 85;
  });
  const [duganMaxAttenDb, setDuganMaxAttenDb] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('htnprox_dugan_automix_v1');
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p.maxAttenDb === 'number') return Math.max(-24, Math.min(-3, p.maxAttenDb));
      }
    } catch {
      // ignore storage errors
    }
    return -12;
  });
  const [duganChannelIds, setDuganChannelIds] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem('htnprox_dugan_automix_v1');
      if (raw) {
        const p = JSON.parse(raw);
        if (Array.isArray(p.channelIds)) {
          return p.channelIds.filter((n: unknown) => typeof n === 'number' && n >= 1 && n <= 12);
        }
      }
    } catch {
      // ignore storage errors
    }
    return [1, 2, 3, 4, 5, 6, 7, 8];
  });
  const [duganGainMap, setDuganGainMap] = useState<Record<number, number>>({});

  useEffect(() => {
    audioEngine.setDuganConfig({
      enabled: duganEnabled,
      strengthPct: duganStrengthPct,
      maxAttenDb: duganMaxAttenDb,
      channelIds: duganChannelIds,
    });
    try {
      localStorage.setItem(
        'htnprox_dugan_automix_v1',
        JSON.stringify({
          enabled: duganEnabled,
          strengthPct: duganStrengthPct,
          maxAttenDb: duganMaxAttenDb,
          channelIds: duganChannelIds,
        }),
      );
    } catch {
      // ignore storage errors
    }
  }, [duganEnabled, duganStrengthPct, duganMaxAttenDb, duganChannelIds]);

  useEffect(() => {
    if (!duganEnabled && !duganOpen) return;
    const id = window.setInterval(() => {
      const t = audioEngine.getDuganTelemetry();
      setDuganGainMap(t.gainMap);
    }, 100);
    return () => window.clearInterval(id);
  }, [duganEnabled, duganOpen]);

  const toggleDuganChannel = (chId: number) => {
    setDuganChannelIds((prev) =>
      prev.includes(chId) ? prev.filter((x) => x !== chId) : [...prev, chId].sort((a, b) => a - b),
    );
  };
  const [isCapturingRoom, setIsCapturingRoom] = useState<boolean>(false);
  const [captureElapsedSec, setCaptureElapsedSec] = useState<number>(0);
  const [captureLiveDb, setCaptureLiveDb] = useState<number>(-96);
  const [capturePeakDb, setCapturePeakDb] = useState<number>(-96);
  const [roomResult, setRoomResult] = useState<RoomFxCaptureResult | null>(null);
  const [appliedInfo, setAppliedInfo] = useState<string | null>(null);

  const captureTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const captureFramesRef = useRef<RoomCaptureFrame[]>([]);
  const captureStartMsRef = useRef<number>(0);
  const capturePeakRef = useRef<number>(-96);

  const scanMode = fbeScanMode ?? localScanMode;
  const subTab = fbeSubTab ?? localSubTab;
  const sensitivity = fbeSensitivity ?? localSensitivity;

  const setScanMode = (m: 'auto' | 'manual' | 'live') => {
    setLocalScanMode(m);
    onChangeFbeScanMode?.(m);
  };
  const setSubTab = (t: 'antifb' | 'vocal') => {
    setLocalSubTab(t);
    onChangeFbeSubTab?.(t);
  };
  const setSensitivity = (s: 'low' | 'mid' | 'high') => {
    setLocalSensitivity(s);
    onChangeFbeSensitivity?.(s);
  };

  const isChFbeRunning = Boolean(
    ch.fbeActive || (autoFbeActive && !channels.some((c) => Boolean(c.fbeActive))),
  );
  const isChVocalRunning = Boolean(ch.vocalAssistActive);
  const activeChannelsList = channels.filter(
    (c) => (c.kind === 'input' || c.kind === 'fx') && (c.fbeActive || c.vocalAssistActive),
  );
  const selectableChannels = channels.filter((c) => c.kind === 'input' || c.kind === 'fx');
  const inputOnlyChannels = channels.filter((c) => c.kind === 'input');
  const totalNotchCount = channels.reduce((sum, c) => sum + (c.fbeNotches?.length || 0), 0);

  const applyAnalyzedRoomResult = (res: RoomFxCaptureResult) => {
    if (!res.valid) return;
    const baseMode = availableModes.find((m) => m.id === targetModeId) || availableModes[0];
    const modePreset = buildCapturedAutoFxMode(baseMode, res);
    const saveCh = inputOnlyChannels.find((c) => c.id === saveEqChId);
    const saveLabel = saveCh ? `${saveCh.code} ${saveCh.name}` : `CH${String(saveEqChId).padStart(2, '0')}`;
    const summary = `Đã nạp Mode ${targetModeId} (${modePreset.name}): Echo ${res.echoDetected ? `${res.echoDelayMs}ms/${res.echoRepeatPct}%` : 'nhẹ'} · Reverb ${res.reverbTimeSec.toFixed(2)}s/${res.reverbPreDelayMs}ms · Lưu EQ ${saveLabel}`;
    if (onApplyRoomFxAndEq) {
      onApplyRoomFxAndEq({
        modeId: targetModeId,
        modePreset,
        saveEqChId,
        eq15Gains: res.eq15Gains,
        suggestedHpfHz: res.suggestedHpfHz,
        summary,
      });
    } else if (onUpdateChannel) {
      onUpdateChannel(saveEqChId, {
        eqOn: true,
        eq15Gains: res.eq15Gains,
        hpfOn: true,
        hpfFreq: res.suggestedHpfHz,
      });
    }
    setAppliedInfo(`Đã nạp M${targetModeId} & lưu EQ ${saveLabel} (${res.capturedAt})`);
  };

  const stopAndAnalyzeRoomCapture = () => {
    if (captureTimerRef.current) {
      clearInterval(captureTimerRef.current);
      captureTimerRef.current = null;
    }
    setIsCapturingRoom(false);
    const baseMode = availableModes.find((m) => m.id === targetModeId) || availableModes[0];
    const frames = captureFramesRef.current;
    const analyzed = analyzeRoomFxCapture(frames, baseMode, {
      captureChId,
      targetModeId,
      saveEqChId,
    });
    setRoomResult(analyzed);
    if (analyzed.valid && autoApplyCapture) {
      applyAnalyzedRoomResult(analyzed);
    } else if (!analyzed.valid) {
      setAppliedInfo(null);
    }
  };

  const startRoomCapture = () => {
    if (onEnsureAudio) onEnsureAudio();
    if (captureTimerRef.current) {
      clearInterval(captureTimerRef.current);
      captureTimerRef.current = null;
    }
    captureFramesRef.current = [];
    capturePeakRef.current = -96;
    captureStartMsRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
    setCaptureElapsedSec(0);
    setCapturePeakDb(-96);
    setAppliedInfo(null);
    setIsCapturingRoom(true);

    captureTimerRef.current = setInterval(() => {
      const frame = audioEngine.sampleChannelRoomFrame(captureChId, CH_15_EQ_FREQS);
      captureFramesRef.current.push(frame);
      if (frame.peakDb > capturePeakRef.current) {
        capturePeakRef.current = frame.peakDb;
        setCapturePeakDb(Math.round(frame.peakDb));
      }
      setCaptureLiveDb(Math.round(frame.rmsDb));
      const elapsed = (frame.timeMs - captureStartMsRef.current) / 1000;
      setCaptureElapsedSec(Math.min(captureDurationSec, Number(elapsed.toFixed(1))));
      if (elapsed >= captureDurationSec) {
        stopAndAnalyzeRoomCapture();
      }
    }, 40);
  };

  useEffect(() => {
    return () => {
      if (captureTimerRef.current) {
        clearInterval(captureTimerRef.current);
        captureTimerRef.current = null;
      }
    };
  }, []);

  // Poll live dB meter of selected Capture CH when Vocal tab is open and idle
  useEffect(() => {
    if (subTab !== 'vocal' || isCapturingRoom) return;
    const id = setInterval(() => {
      setCaptureLiveDb(Math.round(audioEngine.getChannelSignalDb(captureChId)));
    }, 180);
    return () => clearInterval(id);
  }, [subTab, captureChId, isCapturingRoom]);

  const cvsRef = useRef<HTMLCanvasElement | null>(null);
  const inputMeterRef = useRef<HTMLDivElement | null>(null);
  const chRef = useRef(ch);
  chRef.current = ch;
  const smoothRtaRef = useRef<number[]>(new Array(128).fill(0.08));
  const preRtaRef = useRef<number[]>(new Array(128).fill(0.08));
  const ghostPeakRef = useRef<number[]>(new Array(128).fill(0.12));
  const spec128BufRef = useRef<number[]>(new Array(128).fill(0));
  const pre128BufRef = useRef<number[]>(new Array(128).fill(0));
  const cvsSizeMapRef = useRef<WeakMap<HTMLCanvasElement, { w: number; h: number }>>(new WeakMap());
  const idleSettledRef = useRef(false);
  const stateRef = useRef({ sensitivity, showIso226, subTab, autoFbeActive });
  stateRef.current = { sensitivity, showIso226, subTab, autoFbeActive };

  const sensThresholdDb = sensitivity === 'low' ? -32 : sensitivity === 'high' ? -48 : -40;

  const getCvsDims = (cvs: HTMLCanvasElement) => {
    const cached = cvsSizeMapRef.current.get(cvs);
    if (cached && cached.w >= 10 && cached.h >= 10) return cached;
    const rect = cvs.getBoundingClientRect();
    const dims = { w: rect.width, h: rect.height };
    if (dims.w >= 10 && dims.h >= 10) cvsSizeMapRef.current.set(cvs, dims);
    return dims;
  };

  const drawFbe = () => {
    const cvs = cvsRef.current;
    if (!cvs) return;
    const { w: cw, h: chH } = getCvsDims(cvs);
    if (cw < 10 || chH < 10) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.floor(cw * dpr);
    const h = Math.floor(chH * dpr);
    if (cvs.width !== w || cvs.height !== h) {
      cvs.width = w;
      cvs.height = h;
    }
    const ctx = cvs.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#090b0f';
    ctx.fillRect(0, 0, cw, chH);

    const curCh = chRef.current;
    const padL = 24;
    const padR = 8;
    const padT = 8;
    const padB = 14;
    const plotW = cw - padL - padR;
    const plotH = chH - padT - padB;

    const minDb = -108;
    const maxDb = -2;
    const xFromFreq = (f: number) =>
      padL + ((Math.log10(Math.max(20, Math.min(20000, f))) - Math.log10(20)) / 3) * plotW;
    const yFromDb = (db: number) =>
      padT + ((maxDb - Math.max(minDb, Math.min(maxDb, db))) / (maxDb - minDb)) * plotH;

    // Grid lines (dB horizontal & Log Hz vertical)
    ctx.lineWidth = 1;
    DB_MARKS.forEach((db) => {
      const y = yFromDb(db);
      ctx.strokeStyle = 'rgba(148,163,184,0.12)';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(cw - padR, y);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 7.5px monospace';
      ctx.fillText(String(db), 2, y + 2.5);
    });

    FREQ_TICKS.forEach((f) => {
      const x = xFromFreq(f);
      ctx.strokeStyle = 'rgba(148,163,184,0.09)';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, chH - padB);
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 7.5px monospace';
      const lbl = f >= 1000 ? `${f / 1000}k` : String(f);
      ctx.fillText(lbl, x - lbl.length * 2.2, chH - 3);
    });

    // 4 Threshold Dashed Rules
    const rules: { db: number; maxHz?: number; color: string; label: string; alignRight?: boolean }[] = [
      { db: -10, color: '#ef4444', label: '≥ -10 dB ⇒ -12 dB', alignRight: true },
      { db: -20, color: '#f97316', label: '≥ -20 dB ⇒ -9 dB', alignRight: true },
      { db: -40, color: '#eab308', label: '≥ -40 dB ⇒ -5.5 dB', alignRight: true },
      { db: -55, maxHz: 800, color: '#a855f7', label: '≤ 800 Hz · ≥ -55 dB ⇒ -4.5 dB', alignRight: false },
    ];

    rules.forEach((r) => {
      const y = yFromDb(r.db);
      const endX = r.maxHz ? xFromFreq(r.maxHz) : cw - padR;
      ctx.save();
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = 0.72;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(endX, y);
      ctx.stroke();
      if (r.maxHz) {
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(endX, y - 4);
        ctx.lineTo(endX, y + 4);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = r.color;
      ctx.font = '700 7.5px monospace';
      if (r.alignRight) {
        const tw = ctx.measureText(r.label).width;
        ctx.fillText(r.label, cw - padR - tw - 2, y + 8.5);
      } else {
        const tw = ctx.measureText(r.label).width;
        ctx.fillText(r.label, Math.max(padL + 6, endX - tw - 4), y - 3);
      }
      ctx.restore();
    });

    // Optional ISO 226 Equal-Loudness Contour
    if (stateRef.current.showIso226) {
      ctx.save();
      ctx.beginPath();
      for (let px = 0; px <= plotW; px += 4) {
        const f = 20 * Math.pow(10, (px / plotW) * 3);
        const y = yFromDb(evalIso226ThresholdDb(f, -48));
        if (px === 0) ctx.moveTo(padL + px, y);
        else ctx.lineTo(padL + px, y);
      }
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 3]);
      ctx.stroke();
      ctx.restore();
    }

    // Live 128-Band Log FFT Analysis (Post-EQ/FBE main trace + Pre-EQ reference ghost)
    const N = 128;
    const chain = audioEngine.chains.get(curCh.id);
    const isRunning = Boolean(chain && audioEngine.isAudioRunning);
    const usePostLive = Boolean(isRunning && chain && !curCh.mute && curCh.fader > 5);

    if (chain && isRunning) {
      chain.preAnalyser.getFloatFrequencyData(chain.preFftData);
      const preSpec = computeLogRtaSpectrum(
        chain.preFftData,
        audioEngine.sampleRate,
        chain.preAnalyser.fftSize,
        N,
        20,
        20000,
        minDb,
        maxDb,
        pre128BufRef.current,
      );
      let mainSpec = preSpec;
      if (usePostLive) {
        chain.analyser.getFloatFrequencyData(chain.postFloatFft);
        mainSpec = computeLogRtaSpectrum(
          chain.postFloatFft,
          audioEngine.sampleRate,
          chain.analyser.fftSize,
          N,
          20,
          20000,
          minDb,
          maxDb,
          spec128BufRef.current,
        );
      }
      for (let i = 0; i < N; i++) {
        const tPre = preSpec[i] || 0;
        const pPre = preRtaRef.current[i] || 0;
        preRtaRef.current[i] = tPre > pPre ? pPre + (tPre - pPre) * 0.56 : pPre * 0.86;

        const t = mainSpec[i] || 0;
        const p = smoothRtaRef.current[i] || 0;
        const sm = t > p ? p + (t - p) * 0.62 : p * 0.84;
        smoothRtaRef.current[i] = sm;
        ghostPeakRef.current[i] = Math.max(sm, (ghostPeakRef.current[i] || 0) * 0.994);
      }
    } else {
      for (let i = 0; i < N; i++) {
        const idleFloor = 0.08 + 0.16 * Math.exp(-Math.pow((i - 30) / 14, 2));
        smoothRtaRef.current[i] = idleFloor;
        preRtaRef.current[i] = idleFloor;
        ghostPeakRef.current[i] = Math.max(idleFloor + 0.04, ghostPeakRef.current[i] * 0.99);
      }
    }

    // Faint Pre-EQ Ghost Trace (shows raw before FBE/EQ cuts when Post-EQ is active)
    if (usePostLive) {
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const x0 = padL + (i / N) * plotW;
        const x1 = padL + ((i + 1) / N) * plotW;
        const y = padT + (1 - preRtaRef.current[i]) * plotH;
        if (i === 0) ctx.moveTo(x0, y);
        else ctx.lineTo(x0, y);
        ctx.lineTo(x1, y);
      }
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    // Faint Peak Ghost Envelope Trace
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const x0 = padL + (i / N) * plotW;
      const x1 = padL + ((i + 1) / N) * plotW;
      const y = padT + (1 - ghostPeakRef.current[i]) * plotH;
      if (i === 0) ctx.moveTo(x0, y);
      else ctx.lineTo(x0, y);
      ctx.lineTo(x1, y);
    }
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Warm Amber (or Emerald in Vocal Assist) Filled Stepped Real-Time Spectrum Trace
    const isVocalTab = stateRef.current.subTab === 'vocal';
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(padL, chH - padB);
    for (let i = 0; i < N; i++) {
      const x0 = padL + (i / N) * plotW;
      const x1 = padL + ((i + 1) / N) * plotW;
      const y = padT + (1 - smoothRtaRef.current[i]) * plotH;
      ctx.lineTo(x0, y);
      ctx.lineTo(x1, y);
    }
    ctx.lineTo(padL + plotW, chH - padB);
    ctx.closePath();
    const fillGrad = ctx.createLinearGradient(0, padT, 0, chH - padB);
    fillGrad.addColorStop(0, isVocalTab ? 'rgba(52, 211, 153, 0.36)' : 'rgba(245, 158, 11, 0.42)');
    fillGrad.addColorStop(0.6, isVocalTab ? 'rgba(16, 185, 129, 0.14)' : 'rgba(217, 119, 6, 0.16)');
    fillGrad.addColorStop(1, 'rgba(18, 14, 10, 0.04)');
    ctx.fillStyle = fillGrad;
    ctx.fill();

    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const x0 = padL + (i / N) * plotW;
      const x1 = padL + ((i + 1) / N) * plotW;
      const y = padT + (1 - smoothRtaRef.current[i]) * plotH;
      if (i === 0) ctx.moveTo(x0, y);
      else ctx.lineTo(x0, y);
      ctx.lineTo(x1, y);
    }
    ctx.strokeStyle = isVocalTab ? '#34d399' : '#fbbf24';
    ctx.lineWidth = 1.45;
    ctx.stroke();
    ctx.restore();

    // Synced Channel 15-Band EQ/RTA Attenuation Overlay (shows actual cuts built into EQ/RTA)
    const eq15 =
      Array.isArray(curCh.eq15Gains) && curCh.eq15Gains.length === 15
        ? curCh.eq15Gains
        : null;
    if (eq15 && curCh.eqOn && eq15.some((g) => Math.abs(g) >= 0.5)) {
      ctx.save();
      ctx.beginPath();
      CH_15_EQ_FREQS.forEach((f, idx) => {
        const x = xFromFreq(f);
        const refDb = -46 + (eq15[idx] || 0) * 1.4;
        const y = yFromDb(refDb);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 2]);
      ctx.stroke();
      ctx.restore();
    }

    // Vocal EQ Assistant Target Overlay when on Trợ lý EQ giọng hát tab
    if (isVocalTab) {
      ctx.save();
      ctx.beginPath();
      for (let px = 0; px <= plotW; px += 4) {
        const f = 20 * Math.pow(10, (px / plotW) * 3);
        const vocalDb = f < 100 ? -70 : f < 400 ? -48 : f < 5000 ? -42 : -46;
        const y = yFromDb(vocalDb);
        if (px === 0) ctx.moveTo(padL + px, y);
        else ctx.lineTo(padL + px, y);
      }
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 2]);
      ctx.stroke();
      ctx.restore();
    }

    // Active FBE / Vocal Assistant Notch Markers
    curCh.fbeNotches.forEach((n, idx) => {
      if (!n.active) return;
      const nx = xFromFreq(n.freq);
      const isVox = n.source === 'vocal';
      ctx.save();
      ctx.strokeStyle = isVox ? 'rgba(52, 211, 153, 0.85)' : 'rgba(244, 63, 94, 0.82)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(nx, padT);
      ctx.lineTo(nx, chH - padB);
      ctx.stroke();
      ctx.fillStyle = isVox ? '#6ee7b7' : '#fb7185';
      ctx.font = '800 7px monospace';
      ctx.fillText(`${isVox ? 'V' : 'N'}${idx + 1} ${formatHzCompact(n.freq)}`, nx + 2, padT + 9 + (idx % 2) * 8);
      ctx.restore();
    });

    // Live Hovering Peak Frequency Readout Tag
    const pk = findLogRtaPeak(smoothRtaRef.current, 20, 20000, minDb, maxDb);
    const pkX = Math.max(padL + 42, Math.min(cw - padR - 44, xFromFreq(pk.freqHz)));
    const pkY = padT + (1 - (smoothRtaRef.current[pk.idx] || 0)) * plotH;
    const tagText = `${formatHzCompact(pk.freqHz)} Hz · ${Math.round(pk.db)} dB`;
    ctx.save();
    ctx.font = '800 8px monospace';
    const boxW = ctx.measureText(tagText).width + 12;
    const boxH = 14;
    const boxX = Math.max(padL + 2, Math.min(cw - padR - boxW, pkX - boxW / 2));
    const boxY = Math.max(padT + 2, pkY - boxH - 6);
    ctx.fillStyle = '#0f131a';
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(tagText, boxX + 6, boxY + 9.5);
    ctx.beginPath();
    ctx.moveTo(pkX - 3.5, boxY + boxH);
    ctx.lineTo(pkX + 3.5, boxY + boxH);
    ctx.lineTo(pkX, boxY + boxH + 4);
    ctx.closePath();
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.restore();
  };

  useEffect(() => {
    const cvs = cvsRef.current;
    if (!cvs || typeof ResizeObserver === 'undefined') return;
    let resizeRaf = 0;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        cvsSizeMapRef.current.set(cvs, { w: entry.contentRect.width, h: entry.contentRect.height });
      }
      idleSettledRef.current = false;
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        drawFbe();
      });
    });
    ro.observe(cvs);
    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      ro.disconnect();
    };
  }, []);

  useEffect(() => {
    idleSettledRef.current = false;
    drawFbe();
  }, [
    ch.id,
    ch.fbeNotches,
    ch.eq15Gains,
    ch.eqOn,
    ch.fbeActive,
    ch.vocalAssistActive,
    ch.hpfFreq,
    ch.hpfOn,
    ch.lpfFreq,
    ch.lpfOn,
    autoFbeActive,
    sensitivity,
    showIso226,
    subTab,
  ]);

  useEffect(() => {
    let lastPct = -1;
    let lastScanMs = 0;
    let lastAlert: string | null = null;

    registerTick((info) => {
      const pct = Math.max(4, Math.min(100, Math.round(info.selectedInPct || info.masterLevelPct)));
      if (inputMeterRef.current && pct !== lastPct) {
        lastPct = pct;
        inputMeterRef.current.style.width = `${pct}%`;
      }
      if (audioEngine.isAudioRunning) {
        const now = performance.now();
        if (now - lastScanMs >= 180) {
          lastScanMs = now;
          const peak = audioEngine.detectFeedbackPeak(chRef.current.id, {
            sensitivity: stateRef.current.sensitivity,
            vocalProtect: stateRef.current.subTab === 'vocal',
            preferPostEq: true,
          });
          const nextAlert = peak
            ? `Phát hiện hú ${formatHzCompact(peak.freqHz)} Hz (${Math.round(peak.db)} dB) → Đề xuất hạ EQ/RTA ${peak.recommendedCutDb.toFixed(1)} dB`
            : null;
          if (nextAlert !== lastAlert) {
            lastAlert = nextAlert;
            setFeedbackAlert(nextAlert);
          }
        }
        idleSettledRef.current = false;
        drawFbe();
      } else {
        if (lastAlert !== null) {
          lastAlert = null;
          setFeedbackAlert(null);
        }
        if (!idleSettledRef.current) {
          idleSettledRef.current = true;
          drawFbe();
        }
      }
    });
    return () => registerTick(null);
  }, [registerTick, sensThresholdDb]);

  const activeNotches = ch.fbeNotches.filter((n) => n.active);
  const eq15CutBands = CH_15_EQ_FREQS.map((freq, idx) => ({
    idx,
    freq,
    gain: ch.eq15Gains?.[idx] ?? 0,
    isFbeSynced: activeNotches.some((n) => n.band15Idx === idx),
  })).filter((b) => b.gain < -0.4 || b.isFbeSynced);

  const lpfK = ch.lpfFreq >= 1000 ? `${Math.round(ch.lpfFreq / 1000)} kHz` : `${Math.round(ch.lpfFreq)} Hz`;
  const isCurrentTabRunning = subTab === 'vocal' ? isChVocalRunning : isChFbeRunning;

  const handleTogglePrimaryRun = () => {
    if (subTab === 'vocal') {
      if (onToggleChannelVocalAssist) onToggleChannelVocalAssist(ch.id);
      else onToggleAutoFbe();
    } else {
      if (onToggleChannelFbe) onToggleChannelFbe(ch.id);
      else onToggleAutoFbe();
    }
  };

  return (
    <div className="relative flex-1 min-h-0 flex flex-col gap-1 bg-[#14171c] rounded p-1.5 border border-slate-800/90 overflow-hidden">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          {selectableChannels.length > 0 && onSelectChannel && (
            <select
              aria-label="Chọn kênh chạy Auto FBE"
              value={ch.id}
              onChange={(e) => onSelectChannel(Number(e.target.value))}
              className="bg-[#0e1520] border border-amber-500/50 rounded px-1.5 py-0.5 text-[8px] font-mono-tech font-extrabold text-amber-300"
            >
              {selectableChannels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} {c.name}
                  {c.fbeActive ? ' [FBE]' : ''}
                  {c.vocalAssistActive ? ' [VOX]' : ''}
                </option>
              ))}
            </select>
          )}

          <select
            aria-label="Chế độ Auto FBE"
            value={scanMode}
            onChange={(e) => setScanMode(e.target.value as 'auto' | 'manual' | 'live')}
            className="bg-[#1b2029] border border-slate-700/80 rounded px-1.5 py-0.5 text-[8px] font-bold text-slate-100"
          >
            <option value="auto">Tự động → EQ/RTA</option>
            <option value="manual">Thủ công (Notch)</option>
            <option value="live">Sân khấu Live</option>
          </select>

          <div className="flex items-center gap-1 text-[7.5px] text-slate-300 font-medium">
            <span
              className={`w-2 h-2 rounded-[2px] ${audioEngine.isAudioRunning ? 'bg-emerald-400' : 'bg-slate-600'}`}
            />
            <span className="truncate max-w-[175px]">
              {audioEngine.isAudioRunning ? 'Đang nghe...' : 'Sẵn sàng'} ·{' '}
              {usbActiveLabel ? usbActiveLabel : `${ch.code} (${ch.inputSource})`}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0 flex-wrap">
          <div className="flex items-center gap-1 text-[7px] text-slate-400 font-mono-tech mr-0.5">
            <span>Vào</span>
            <div className="w-12 h-1.5 bg-[#090b0f] rounded-full overflow-hidden border border-slate-800">
              <div
                ref={inputMeterRef}
                className="h-full bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500 transition-[width] duration-75"
                style={{ width: '18%' }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => onScanChannel(ch.id, subTab === 'vocal' ? 'vocal' : 'fbe')}
            className="hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-extrabold text-amber-300 whitespace-nowrap"
          >
            Quét 1 Kênh
          </button>
          <button
            type="button"
            onClick={onScanVocalBank}
            className="hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-extrabold text-sky-300 whitespace-nowrap"
          >
            Quét CH1–8
          </button>
          {onUndoNotch && ch.fbeNotches.length > 0 && (
            <button
              type="button"
              onClick={() => onUndoNotch(ch.id)}
              title="Hoàn tác điểm cắt chống hú mới nhất của kênh này"
              className="hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-bold text-cyan-300 whitespace-nowrap"
            >
              ↶ Gỡ mới
            </button>
          )}
          <button
            type="button"
            onClick={() => onClearNotches(ch.id)}
            className="hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-bold text-rose-300 whitespace-nowrap"
          >
            Xả Notch ({ch.fbeNotches.length})
          </button>
          {totalNotchCount > 0 && channels.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (!confirmClearAll) {
                  setConfirmClearAll(true);
                  setTimeout(() => setConfirmClearAll(false), 3200);
                  return;
                }
                setConfirmClearAll(false);
                channels.forEach((c) => {
                  if (c.fbeNotches && c.fbeNotches.length > 0) {
                    onClearNotches(c.id);
                  }
                });
              }}
              title="Xả toàn bộ điểm cắt chống hú trên tất cả các kênh"
              className={`hw-btn px-1.5 py-0.5 rounded text-[7.5px] font-extrabold whitespace-nowrap ${
                confirmClearAll ? 'active-red' : 'text-amber-300'
              }`}
            >
              {confirmClearAll ? 'XÁC NHẬN?' : `Xả hết (${totalNotchCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={handleTogglePrimaryRun}
            aria-pressed={isCurrentTabRunning}
            className={`px-2.5 py-0.5 rounded text-[8px] font-extrabold tracking-wide border transition-colors whitespace-nowrap ${
              isCurrentTabRunning
                ? subTab === 'vocal'
                  ? 'bg-[#0f2922] border-emerald-400 text-emerald-300 shadow-[0_0_8px_rgba(52,211,153,0.28)]'
                  : 'bg-[#2a2211] border-amber-400 text-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.28)]'
                : 'bg-[#1f242d] border-slate-600 text-slate-200 hover:border-amber-400'
            }`}
          >
            {subTab === 'vocal'
              ? isChVocalRunning
                ? `DỪNG TRỢ LÝ (${ch.code})`
                : `CHẠY TRỢ LÝ (${ch.code})`
              : isChFbeRunning
                ? `DỪNG FBE (${ch.code})`
                : `CHẠY FBE (${ch.code})`}
          </button>
        </div>
      </div>

      {/* Sub-Mode Segmented Bar + Active Channel Badges */}
      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        <div className="flex-1 min-w-[210px] grid grid-cols-2 gap-1 bg-[#0b0e14] p-0.5 rounded border border-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('antifb')}
            aria-pressed={subTab === 'antifb'}
            className={`py-0.5 rounded text-[8.5px] font-extrabold transition-colors flex items-center justify-center gap-1 ${
              subTab === 'antifb'
                ? 'bg-[#1f242e] text-amber-400 border border-slate-700/80'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span>Chống hú</span>
            {isChFbeRunning && (
              <span className="px-1 rounded bg-amber-500/20 text-amber-300 text-[6.5px] font-mono-tech font-extrabold">
                ON
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('vocal')}
            aria-pressed={subTab === 'vocal'}
            className={`py-0.5 rounded text-[8.5px] font-extrabold transition-colors flex items-center justify-center gap-1 ${
              subTab === 'vocal'
                ? 'bg-[#1f242e] text-emerald-300 border border-slate-700/80'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <span>Trợ lý EQ giọng hát</span>
            {isChVocalRunning && (
              <span className="px-1 rounded bg-emerald-500/20 text-emerald-300 text-[6.5px] font-mono-tech font-extrabold">
                ON
              </span>
            )}
          </button>
        </div>

        {activeChannelsList.length > 0 && onSelectChannel && (
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar text-[6.8px] font-mono-tech">
            <span className="text-slate-400">Đang chạy:</span>
            {activeChannelsList.map((ac) => (
              <button
                key={ac.id}
                type="button"
                onClick={() => onSelectChannel(ac.id)}
                className={`px-1.5 py-0.5 rounded border font-extrabold whitespace-nowrap ${
                  ac.id === ch.id
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-[#0e131b] border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                {ac.code}
                {ac.fbeActive ? '·FBE' : ''}
                {ac.vocalAssistActive ? '·VOX' : ''}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Room Mic Reverb / Echo Capture -> 9 FX Modes & Save EQ Panel (Vocal Tab) */}
      {subTab === 'vocal' && inputOnlyChannels.length > 0 && (
        <div
          data-testid="room-fx-capture-panel"
          className="bg-[#0d141d] border border-cyan-500/45 rounded p-1.5 flex flex-col gap-1 shrink-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-1.5 py-0.5 rounded bg-cyan-600/90 text-white text-[7px] font-extrabold uppercase tracking-wide">
                Thu Phòng → FX &amp; EQ
              </span>
              <label className="flex items-center gap-1 text-[7px] text-slate-300">
                <span className="font-bold text-cyan-300">Mic thu:</span>
                <select
                  aria-label="Chọn kênh Micro thu âm phòng"
                  value={captureChId}
                  disabled={isCapturingRoom}
                  onChange={(e) => setCaptureChId(Number(e.target.value))}
                  className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-mono-tech font-bold text-amber-300"
                >
                  {inputOnlyChannels.map((ic) => (
                    <option key={ic.id} value={ic.id}>
                      {ic.code} {ic.name}
                    </option>
                  ))}
                </select>
              </label>
              <span
                className={`px-1 py-0.5 rounded font-mono-tech text-[6.5px] font-bold border ${
                  captureLiveDb > -48
                    ? 'bg-emerald-950/70 border-emerald-500/50 text-emerald-300'
                    : 'bg-slate-950 border-slate-700 text-slate-400'
                }`}
                title="Mức tín hiệu đầu vào thực tế của kênh Micro thu phòng"
              >
                {captureLiveDb <= -90 ? '— dB' : `${captureLiveDb} dB`}
              </span>

              <label className="flex items-center gap-1 text-[7px] text-slate-300">
                <span className="font-bold text-emerald-300">Lưu EQ:</span>
                <select
                  aria-label="Chọn kênh lưu thông số EQ"
                  value={saveEqChId}
                  onChange={(e) => setSaveEqChId(Number(e.target.value))}
                  className="bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-[7px] font-mono-tech font-bold text-emerald-300"
                >
                  {inputOnlyChannels.map((ic) => (
                    <option key={ic.id} value={ic.id}>
                      {ic.code} {ic.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex items-center gap-1 shrink-0 flex-wrap">
              <div className="inline-flex bg-slate-950 border border-slate-700 rounded p-0.5 gap-0.5">
                {([3, 5, 8] as const).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    disabled={isCapturingRoom}
                    onClick={() => setCaptureDurationSec(sec)}
                    className={`px-1 py-0 rounded text-[6.5px] font-mono-tech font-extrabold ${
                      captureDurationSec === sec
                        ? 'bg-cyan-500 text-black'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
              <label className="inline-flex items-center gap-0.5 text-[6.5px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoApplyCapture}
                  onChange={(e) => setAutoApplyCapture(e.target.checked)}
                  className="accent-cyan-400 w-2.5 h-2.5"
                />
                <span>Tự nạp</span>
              </label>
              <button
                type="button"
                onClick={isCapturingRoom ? stopAndAnalyzeRoomCapture : startRoomCapture}
                className={`hw-btn px-2 py-0.5 rounded text-[7.5px] font-extrabold whitespace-nowrap ${
                  isCapturingRoom ? 'active-red' : 'active-green'
                }`}
              >
                {isCapturingRoom
                  ? `⏹ Dừng & Phân tích (${captureElapsedSec.toFixed(1)}s)`
                  : `🎙 Thu & Phân tích (${captureDurationSec}s)`}
              </button>
            </div>
          </div>

          {isCapturingRoom && (
            <div className="flex items-center gap-2 text-[6.8px] font-mono-tech text-cyan-200">
              <div className="flex-1 h-1.5 bg-slate-950 rounded-full overflow-hidden border border-cyan-500/40">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 via-emerald-400 to-amber-300 transition-[width] duration-75"
                  style={{
                    width: `${Math.min(100, (captureElapsedSec / captureDurationSec) * 100)}%`,
                  }}
                />
              </div>
              <span className="shrink-0">
                Đang nghe CH{String(captureChId).padStart(2, '0')} · Peak {capturePeakDb <= -90 ? '—' : `${capturePeakDb}dB`}
              </span>
            </div>
          )}

          {roomResult && (
            <div
              className={`rounded border px-1.5 py-1 flex flex-wrap items-center justify-between gap-1.5 text-[6.8px] ${
                roomResult.valid
                  ? 'bg-[#08121a] border-cyan-500/40 text-slate-200'
                  : 'bg-[#1c1013] border-rose-500/50 text-rose-200'
              }`}
            >
              {!roomResult.valid ? (
                <span className="font-semibold">{roomResult.reason}</span>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-1.5 font-mono-tech">
                    <span className="px-1 py-0.2 rounded bg-orange-500/15 border border-orange-400/40 text-orange-200">
                      Echo:{' '}
                      {roomResult.echoDetected
                        ? `${roomResult.echoDelayMs}ms · Rep ${roomResult.echoRepeatPct}% · Lvl ${roomResult.echoLevelPct}%`
                        : `Nhẹ (${roomResult.echoLevelPct}%)`}
                    </span>
                    <span className="px-1 py-0.2 rounded bg-purple-500/15 border border-purple-400/40 text-purple-200">
                      Reverb: {roomResult.reverbTimeSec.toFixed(2)}s · Pre {roomResult.reverbPreDelayMs}ms · Lvl{' '}
                      {roomResult.reverbLevelPct}% · LPF {(roomResult.reverbLpfHz / 1000).toFixed(1)}k
                    </span>
                    <span className="px-1 py-0.2 rounded bg-emerald-500/15 border border-emerald-400/40 text-emerald-200">
                      HPF {roomResult.suggestedHpfHz}Hz
                    </span>
                    {/* Mini 15-band EQ preview */}
                    <div
                      className="flex items-end gap-[1.5px] h-4 px-1 bg-black/50 rounded border border-slate-700/80"
                      title={`EQ 15-band phân tích từ phòng: ${roomResult.eq15Gains.map((g, idx) => `${formatHzCompact(CH_15_EQ_FREQS[idx])}:${g >= 0 ? '+' : ''}${g}`).join(', ')}`}
                    >
                      {roomResult.eq15Gains.map((g, idx) => {
                        const pct = Math.max(12, Math.min(100, Math.round(((g + 9) / 15) * 100)));
                        const color = g > 0.5 ? 'bg-emerald-400' : g < -0.5 ? 'bg-amber-400' : 'bg-sky-400';
                        return (
                          <span
                            key={idx}
                            className={`w-[2.5px] rounded-t ${color}`}
                            style={{ height: `${pct}%` }}
                          />
                        );
                      })}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 flex-wrap">
                    {appliedInfo && (
                      <span className="text-emerald-300 font-bold text-[6.5px]">✓ {appliedInfo}</span>
                    )}
                    <button
                      type="button"
                      onClick={() => applyAnalyzedRoomResult(roomResult)}
                      className="hw-btn px-1.5 py-0.5 rounded text-[6.8px] font-extrabold active-blue"
                    >
                      Áp dụng → FX &amp; EQ CH{String(saveEqChId).padStart(2, '0')}
                    </button>
                    {onOpenEffects && (
                      <button
                        type="button"
                        onClick={onOpenEffects}
                        className="hw-btn px-1.5 py-0.5 rounded text-[6.8px] font-extrabold text-orange-300"
                      >
                        Mở Effects →
                      </button>
                    )}
                    {onOpenEqRtaForChannel && (
                      <button
                        type="button"
                        onClick={() => onOpenEqRtaForChannel(saveEqChId)}
                        className="hw-btn px-1.5 py-0.5 rounded text-[6.8px] font-extrabold text-teal-300"
                      >
                        EQ CH{String(saveEqChId).padStart(2, '0')} →
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Main High-Resolution RTA Spectrum Canvas */}
      <canvas
        ref={cvsRef}
        data-testid="autofbe-canvas"
        className="w-full flex-1 min-h-[100px] rounded border border-slate-800/90"
      />

      {/* Sensitivity, HPF/LPF, ISO 226 & Feedback Status Strip */}
      <div className="flex flex-col gap-0.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[7.5px]">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-slate-400 font-semibold">Độ nhạy</span>
            <div className="inline-flex bg-[#0d1016] border border-slate-800 rounded p-0.5 gap-0.5">
              {(
                [
                  ['low', 'Thấp'],
                  ['mid', 'Vừa'],
                  ['high', 'Cao'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSensitivity(k)}
                  className={`px-2 py-0.5 rounded text-[7.5px] font-extrabold transition-colors ${
                    sensitivity === k ? 'bg-amber-400 text-black' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                onUpdateChannel &&
                onUpdateChannel(ch.id, {
                  hpfOn: !ch.hpfOn,
                  hpfFreq: ch.hpfFreq === 99 ? 85 : 99,
                })
              }
              className="font-mono-tech text-[7.5px] font-bold px-1.5 py-0.5 rounded bg-[#0d1016] border border-slate-800 hover:border-rose-400"
            >
              <span className="text-slate-400">HPF </span>
              <span className={ch.hpfOn ? 'text-rose-400' : 'text-slate-500'}>
                {Math.round(ch.hpfFreq)} Hz
              </span>
            </button>

            <div className="flex items-center gap-1">
              <span className="text-slate-400 font-semibold">LPF</span>
              <div className="inline-flex bg-[#0d1016] border border-slate-800 rounded p-0.5 gap-0.5">
                {[12000, 13000, 14000].map((hz) => {
                  const isSel = Math.round(ch.lpfFreq / 1000) === hz / 1000 && ch.lpfOn;
                  return (
                    <button
                      key={hz}
                      type="button"
                      onClick={() =>
                        onUpdateChannel && onUpdateChannel(ch.id, { lpfOn: true, lpfFreq: hz })
                      }
                      className={`px-1.5 py-0.5 rounded text-[7.5px] font-extrabold ${
                        isSel ? 'bg-amber-400 text-black' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {hz / 1000}k
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="inline-flex items-center gap-1 cursor-pointer text-slate-300 font-medium">
              <input
                type="checkbox"
                checked={showIso226}
                onChange={(e) => setShowIso226(e.target.checked)}
                className="accent-sky-400 w-3 h-3"
              />
              <span>ISO 226</span>
            </label>
          </div>

          {subTab === 'vocal' && onApplyVocalEqPreset && (
            <div className="flex items-center gap-1">
              {(
                [
                  ['antimud', 'Cắt ù 220Hz'],
                  ['clean', 'Sạch giọng'],
                  ['warm', 'Ấm Bolero'],
                  ['bright', 'Sáng Air'],
                ] as const
              ).map(([pk, lbl]) => (
                <button
                  key={pk}
                  type="button"
                  onClick={() => onApplyVocalEqPreset(ch.id, pk)}
                  className="hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold text-emerald-300"
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="text-[7.5px] font-medium text-slate-400 flex items-center justify-between gap-2">
          <span className={feedbackAlert || lastFbeEvent ? 'text-amber-300 font-bold truncate' : 'truncate'}>
            {feedbackAlert ||
              lastFbeEvent ||
              `Sẵn sàng cắt hú → Build thẳng vào EQ/RTA ${ch.code} khi tần số vượt ${sensThresholdDb} dB.`}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {onToggleAutoDucking && (
              <button
                type="button"
                onClick={onToggleAutoDucking}
                aria-pressed={Boolean(autoDucking)}
                className={`hw-btn px-1.5 py-0.5 rounded text-[6.5px] font-extrabold ${
                  duckingActive
                    ? 'active-yellow'
                    : autoDucking
                      ? 'active-green'
                      : 'text-cyan-300'
                }`}
              >
                {duckingActive ? 'DUCKING MUSIC' : autoDucking ? 'AUTO DUCK ON' : 'MC AUTO DUCK'}
              </button>
            )}
            <span className={vocalActivityDetected ? 'text-emerald-300 font-bold' : 'text-slate-500'}>
              {vocalActivityDetected ? 'VOCAL SAFE HOLD' : 'MONITOR READY'}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom: MIC EQ + Live Sync to Channel 15-Band EQ/RTA */}
      <div className="bg-[#181b21] border border-slate-800 rounded p-1.5 flex flex-col gap-1 shrink-0">
        <div className="flex items-center justify-between gap-2 text-[7.5px] flex-wrap">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="px-1.5 py-0.5 rounded bg-sky-600 text-white font-extrabold tracking-wide">
              EQ/RTA SYNC
            </span>
            <span className="text-slate-200 font-semibold truncate">
              {ch.code} {ch.name} · HPF {Math.round(ch.hpfFreq)}Hz · {activeNotches.length} Cắt · LPF {lpfK}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {eq15CutBands.slice(0, 4).map((b) => (
              <span
                key={b.idx}
                className={`px-1 py-0.2 rounded font-mono-tech text-[6.5px] font-bold border ${
                  b.isFbeSynced
                    ? 'bg-rose-950/70 border-rose-500/60 text-rose-200'
                    : 'bg-slate-900 border-slate-700 text-sky-300'
                }`}
              >
                {formatHzCompact(b.freq)}:{b.gain.toFixed(1)}dB
              </span>
            ))}
            {onUpdateChannel && (
              <button
                type="button"
                onClick={() => {
                  const hottest =
                    ch.fbeNotches.find((n) => n.active) || ch.fbeNotches[0];
                  const targetHz = hottest ? Math.max(200, Math.min(8000, Math.round(hottest.freq))) : 2800;
                  onUpdateChannel(ch.id, {
                    dynEqOn: true,
                    dynEqFreq: targetHz,
                    dynEqQ: 3.0,
                    dynEqThreshDb: -24,
                    dynEqMaxCutDb: -9,
                  });
                  setFeedbackAlert(`Đã chuyển ${formatHzCompact(targetHz)}Hz → Dynamic EQ (${ch.code})`);
                  window.setTimeout(() => setFeedbackAlert(null), 2600);
                }}
                className="hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold text-fuchsia-300 border-fuchsia-500/50 cursor-pointer"
              >
                → Đưa sang Dyn EQ
              </button>
            )}
            {onOpenEqRtaForChannel && (
              <button
                type="button"
                onClick={() => onOpenEqRtaForChannel(ch.id)}
                className="hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold text-teal-300 border-teal-500/50"
              >
                Mở EQ/RTA ({ch.code}) →
              </button>
            )}
          </div>
        </div>

        <div className="flex items-stretch gap-1 overflow-x-auto no-scrollbar pb-0.5">
          {/* HPF Filter Card */}
          <button
            type="button"
            onClick={() => onUpdateChannel && onUpdateChannel(ch.id, { hpfOn: !ch.hpfOn })}
            className={`w-[58px] shrink-0 rounded border p-1 flex flex-col items-center gap-0.5 text-center transition-opacity ${
              ch.hpfOn ? 'bg-[#101318] border-rose-500/60' : 'bg-[#0b0d11] border-slate-800 opacity-55'
            }`}
          >
            <span className="text-[7.5px] font-extrabold text-rose-400">HPF</span>
            <svg width="36" height="20" viewBox="0 0 36 20" aria-hidden="true">
              <path
                d="M 2 18 Q 10 17 13 7 Q 15 3 34 3"
                fill="none"
                stroke="#fb7185"
                strokeWidth="1.8"
              />
            </svg>
            <span className="text-[6px] text-slate-400 leading-none">12 dB/oct</span>
            <span className="px-1.5 rounded bg-rose-500 text-white text-[6.5px] font-extrabold">
              L
            </span>
            <div className="w-full text-[6.5px] font-mono-tech text-slate-300 bg-black/50 rounded px-0.5">
              {ch.hpfFreq.toFixed(1)}
            </div>
            <div className="w-full text-[6px] font-mono-tech text-slate-500">Q 0.71</div>
          </button>

          {/* LPF Filter Card */}
          <button
            type="button"
            onClick={() => onUpdateChannel && onUpdateChannel(ch.id, { lpfOn: !ch.lpfOn })}
            className={`w-[58px] shrink-0 rounded border p-1 flex flex-col items-center gap-0.5 text-center transition-opacity ${
              ch.lpfOn ? 'bg-[#101318] border-sky-500/60' : 'bg-[#0b0d11] border-slate-800 opacity-55'
            }`}
          >
            <span className="text-[7.5px] font-extrabold text-sky-400">LPF</span>
            <svg width="36" height="20" viewBox="0 0 36 20" aria-hidden="true">
              <path
                d="M 2 3 Q 21 3 23 7 Q 26 17 34 18"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="1.8"
              />
            </svg>
            <span className="text-[6px] text-slate-400 leading-none">12 dB/oct</span>
            <span className="px-1.5 rounded bg-sky-500 text-black text-[6.5px] font-extrabold">
              H
            </span>
            <div className="w-full text-[6.5px] font-mono-tech text-slate-300 bg-black/50 rounded px-0.5">
              {Math.round(ch.lpfFreq)}
            </div>
            <div className="w-full text-[6px] font-mono-tech text-slate-500">Q 0.71</div>
          </button>

          {/* Notch Cut Filter Cards with Per-Notch Lock */}
          {Array.from({ length: 8 }, (_, idx) => {
            const n = ch.fbeNotches[idx];
            const isVox = n?.source === 'vocal';
            const isLocked = Boolean(n?.locked);
            const bandHz =
              n?.band15Idx !== undefined && CH_15_EQ_FREQS[n.band15Idx]
                ? formatHzCompact(CH_15_EQ_FREQS[n.band15Idx])
                : null;
            return (
              <div
                key={idx}
                className={`relative flex-1 min-w-[54px] rounded border p-1 flex flex-col items-center gap-0.5 text-center ${
                  n
                    ? n.active
                      ? isLocked
                        ? 'bg-[#1a180d] border-amber-400 ring-1 ring-amber-400/50'
                        : isVox
                          ? 'bg-[#0e1b18] border-emerald-500/70'
                          : 'bg-[#171216] border-amber-500/70'
                      : 'bg-[#101318] border-slate-700 opacity-55'
                    : 'bg-[#0d1015] border-slate-800/70 opacity-40'
                }`}
              >
                {n && onToggleLockNotch && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleLockNotch(ch.id, idx);
                    }}
                    title={isLocked ? 'Mở khóa điểm cắt này' : 'Khóa điểm cắt (giữ lại khi xả Notch)'}
                    className={`absolute top-0.5 right-0.5 text-[7px] px-0.5 rounded leading-none cursor-pointer ${
                      isLocked ? 'text-amber-300 bg-amber-950/80' : 'text-slate-500 hover:text-slate-200'
                    }`}
                  >
                    {isLocked ? '🔒' : '🔓'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={!n}
                  onClick={() => n && onToggleNotch(ch.id, idx)}
                  className="w-full flex flex-col items-center gap-0.5 cursor-pointer disabled:cursor-default"
                >
                  <span className={`text-[7px] font-extrabold ${isVox ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {n ? (isVox ? `VOX ${idx + 1}` : `CUT ${idx + 1}`) : `CUT ${idx + 1}`}
                  </span>
                  <svg width="36" height="20" viewBox="0 0 36 20" aria-hidden="true">
                    <path
                      d={n ? 'M 2 5 L 13 5 Q 18 19 23 5 L 34 5' : 'M 2 10 L 34 10'}
                      fill="none"
                      stroke={n?.active ? (isVox ? '#34d399' : '#f59e0b') : '#475569'}
                      strokeWidth="1.6"
                    />
                  </svg>
                  <span className="text-[6px] font-mono-tech text-amber-200 leading-none">
                    {n ? `${n.gain.toFixed(1)} dB` : 'EMPTY'}
                  </span>
                  <div className="w-full text-[6.5px] font-mono-tech font-bold text-white bg-black/50 rounded px-0.5">
                    {n ? `${formatHzCompact(n.freq)}Hz` : '—'}
                  </div>
                  <div className="w-full text-[6px] font-mono-tech text-sky-300">
                    {n ? (bandHz ? `EQ ${bandHz}` : `Q ${n.q.toFixed(1)}`) : '—'}
                  </div>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Dugan-Style Auto-Mix (Gain Sharing for Multiple Mics) */}
      <div className="bg-[#121720] border border-cyan-500/35 rounded p-1.5 flex flex-col gap-1.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[7.5px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="px-1.5 py-0.5 rounded bg-cyan-600 text-black font-extrabold tracking-wide">
              DUGAN AUTO-MIX
            </span>
            <button
              type="button"
              onClick={() => setDuganEnabled((v) => !v)}
              aria-pressed={duganEnabled}
              className={`hw-btn px-1.5 py-0.5 rounded text-[7px] font-extrabold cursor-pointer ${
                duganEnabled ? 'active-green' : 'text-slate-300'
              }`}
            >
              {duganEnabled ? 'AUTO-MIX ON' : 'OFF'}
            </button>
            <span className="text-slate-300 font-mono-tech text-[7px] truncate">
              {duganChannelIds.length} Micro · Ưu tiên {duganStrengthPct}% · Hạ nền {duganMaxAttenDb} dB
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDuganOpen((v) => !v)}
            className="hw-btn px-2 py-0.5 rounded text-[7px] font-extrabold text-cyan-300 cursor-pointer"
          >
            {duganOpen ? 'Thu gọn ▴' : 'Cấu hình & Đồng hồ ▾'}
          </button>
        </div>

        {duganOpen && (
          <div className="flex flex-col gap-1.5 pt-1 border-t border-slate-800">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="rounded bg-black/40 border border-slate-800 px-2 py-1 flex flex-col gap-0.5">
                <div className="flex justify-between text-[7px] font-mono-tech">
                  <span className="text-cyan-300 font-bold">ĐỘ ƯU TIÊN (STRENGTH)</span>
                  <span className="text-white font-extrabold tabular-nums">{duganStrengthPct}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={duganStrengthPct}
                  onChange={(e) => setDuganStrengthPct(Number(e.target.value))}
                  className="w-full h-1.5 cursor-pointer accent-cyan-400"
                />
              </div>
              <div className="rounded bg-black/40 border border-slate-800 px-2 py-1 flex flex-col gap-0.5">
                <div className="flex justify-between text-[7px] font-mono-tech">
                  <span className="text-amber-300 font-bold">MỨC HẠ NỀN TỐI ĐA</span>
                  <span className="text-white font-extrabold tabular-nums">{duganMaxAttenDb} dB</span>
                </div>
                <input
                  type="range"
                  min={-24}
                  max={-3}
                  step={1}
                  value={duganMaxAttenDb}
                  onChange={(e) => setDuganMaxAttenDb(Number(e.target.value))}
                  className="w-full h-1.5 cursor-pointer accent-amber-400"
                />
              </div>
            </div>

            <div className="grid grid-cols-6 sm:grid-cols-12 gap-1">
              {Array.from({ length: 12 }, (_, idx) => {
                const chId = idx + 1;
                const active = duganChannelIds.includes(chId);
                const chObj = channels.find((c) => c.id === chId);
                const gainVal = active ? (duganGainMap[chId] ?? 1) : 1;
                const dbAtten = gainVal > 0.001 ? Math.min(0, 20 * Math.log10(gainVal)) : -24;
                const barPct = Math.max(0, Math.min(100, (Math.abs(dbAtten) / 24) * 100));
                return (
                  <button
                    key={chId}
                    type="button"
                    onClick={() => toggleDuganChannel(chId)}
                    title={`${chObj?.name ?? `CH${chId}`} — nhấn để thêm/bỏ khỏi nhóm Dugan`}
                    className={`rounded border px-1 py-1 flex flex-col items-center gap-0.5 cursor-pointer transition-colors ${
                      active
                        ? 'bg-cyan-950/50 border-cyan-500/70 text-cyan-100'
                        : 'bg-[#0b0e14] border-slate-800 text-slate-500 opacity-60 hover:opacity-90'
                    }`}
                  >
                    <span className="text-[6.5px] font-mono-tech font-extrabold">
                      CH{String(chId).padStart(2, '0')}
                    </span>
                    <div className="w-full h-4 rounded-sm bg-black/70 border border-slate-800 flex items-end overflow-hidden">
                      <div
                        className={`w-full transition-[height] duration-75 ${
                          active && duganEnabled
                            ? dbAtten < -6
                              ? 'bg-amber-400'
                              : 'bg-emerald-400'
                            : 'bg-slate-700'
                        }`}
                        style={{ height: `${active && duganEnabled ? Math.max(10, 100 - barPct) : 0}%` }}
                      />
                    </div>
                    <span className="text-[6px] font-mono-tech tabular-nums leading-none">
                      {active && duganEnabled ? `${dbAtten.toFixed(0)}dB` : active ? 'WAIT' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
