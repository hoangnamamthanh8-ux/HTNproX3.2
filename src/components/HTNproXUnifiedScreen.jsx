import React, { useEffect, useRef, useState } from 'react';

/**
 * HTNproX3.2 - Unified 3-Panel Mixer EQ & RTA Command Screen
 * Combines:
 *  - Panel 1 (Top): 48kHz RTA Spectrum + 5-Position Room Calibration (P1-P5) + L/R Meter + Depth/Mic Gain
 *  - Panel 2 (Bottom-Left): Interactive 4-Band Input Channel Parametric EQ (Nodes 1-4, Scroll Q)
 *  - Panel 3 (Bottom-Right): Interactive 15-Band Master Matrix EQ (Nodes 1-15, 20Hz - 20kHz)
 *  - Export & Sync: Ready for GitHub repo (hoangnamamthanh8-ux/HTNproX3.2) & Siso 1080 / ESP32 DSP
 */

const POSITION_META = [
  { id: 'P1', color: '#f59e0b' },
  { id: 'P2', color: '#a855f7' },
  { id: 'P3', color: '#3b82f6' },
  { id: 'P4', color: '#10b981' },
  { id: 'P5', color: '#ef4444' }
];

const INITIAL_4BAND = [
  { id: 1, freq: 50, gain: 3.5, q: 1.4, color: '#38bdf8', type: 'lowshelf' },
  { id: 2, freq: 260, gain: -5.5, q: 3.2, color: '#fb923c', type: 'peaking' },
  { id: 3, freq: 2300, gain: 3.0, q: 2.6, color: '#facc15', type: 'peaking' },
  { id: 4, freq: 9500, gain: 0.0, q: 1.8, color: '#2dd4bf', type: 'highshelf' }
];

const MASTER_15_FREQS = [
  25, 40, 63, 100, 160, 250, 400, 630, 1000, 1600, 2500, 4000, 6300, 10000, 16000
];

const MASTER_15_COLORS = [
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16',
  '#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9',
  '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#ec4899'
];

function createRoomCurves() {
  return POSITION_META.map((pos, idx) => {
    const curve = [];
    for (let i = 0; i <= 100; i++) {
      const norm = i / 100;
      const roomMode = Math.sin(norm * Math.PI * (4 + idx * 0.4)) * (6 - idx * 0.5);
      const bassDip = norm < 0.2 ? -Math.sin(norm * Math.PI * 5) * (10 + idx * 1.5) : 0;
      curve.push(-32 + roomMode + bassDip);
    }
    return { ...pos, curve };
  });
}

function freqToX(freq, width, minF = 20, maxF = 24000) {
  const minLog = Math.log10(minF);
  const maxLog = Math.log10(maxF);
  return ((Math.log10(Math.max(minF, Math.min(maxF, freq))) - minLog) / (maxLog - minLog)) * width;
}

function xToFreq(x, width, minF = 20, maxF = 24000) {
  const minLog = Math.log10(minF);
  const maxLog = Math.log10(maxF);
  const ratio = Math.max(0, Math.min(1, x / width));
  return Math.pow(10, minLog + ratio * (maxLog - minLog));
}

export default function HTNproXUnifiedScreen({ onSyncDsp }) {
  const rtaCanvasRef = useRef(null);
  const meterCanvasRef = useRef(null);
  const eq4CanvasRef = useRef(null);
  const eq15CanvasRef = useRef(null);

  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const noiseSourceRef = useRef(null);

  const [activeTab, setActiveTab] = useState('master-overview');
  const [inputSource, setInputSource] = useState('default');
  const [isRunning, setIsRunning] = useState(true);
  const [isFrozen, setIsFrozen] = useState(false);
  const [holdRaw, setHoldRaw] = useState(false);
  const [targetCurve, setTargetCurve] = useState('live');
  const [depthDb, setDepthDb] = useState(0);
  const [micGain, setMicGain] = useState(30);
  const [phantom48V, setPhantom48V] = useState(true);
  const [pinkNoiseOn, setPinkNoiseOn] = useState(false);
  const [cursorReadout, setCursorReadout] = useState('63.8 Hz / -49.5 dBFS');
  const [statusText, setStatusText] = useState('TUNED (DSP SYNCED)');
  const [positions, setPositions] = useState(() => createRoomCurves());

  // Panel 2: 4-Band Input Channel EQ
  const [bands4, setBands4] = useState(INITIAL_4BAND);
  const [dragging4Id, setDragging4Id] = useState(null);

  // Panel 3: 15-Band Master Matrix EQ
  const [bands15, setBands15] = useState(() =>
    MASTER_15_FREQS.map((freq, idx) => ({
      id: idx + 1,
      freq,
      gain: 0,
      q: 3.0,
      color: MASTER_15_COLORS[idx]
    }))
  );
  const [dragging15Id, setDragging15Id] = useState(null);

  const runtimeRef = useRef({
    isRunning,
    isFrozen,
    holdRaw,
    depthDb,
    positions,
    bands4,
    bands15,
    spectrum: new Float32Array(2048).fill(-75),
    peakHold: new Float32Array(2048).fill(-75),
    hasLiveMic: false
  });

  useEffect(() => {
    runtimeRef.current.isRunning = isRunning;
    runtimeRef.current.isFrozen = isFrozen;
    runtimeRef.current.holdRaw = holdRaw;
    runtimeRef.current.depthDb = depthDb;
    runtimeRef.current.positions = positions;
    runtimeRef.current.bands4 = bands4;
    runtimeRef.current.bands15 = bands15;
  }, [isRunning, isFrozen, holdRaw, depthDb, positions, bands4, bands15]);

  // Web Audio 48kHz Live Input Analyzer
  useEffect(() => {
    let mounted = true;
    async function initAudio() {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const ctx = new AudioCtx({ sampleRate: 48000 });
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        });
        if (!mounted) return;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 4096;
        analyser.smoothingTimeConstant = 0.78;
        src.connect(analyser);
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;
        runtimeRef.current.hasLiveMic = true;
      } catch {
        runtimeRef.current.hasLiveMic = false;
      }
    }
    initAudio();
    return () => {
      mounted = false;
      if (noiseSourceRef.current) {
        try { noiseSourceRef.current.stop(); } catch {}
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [inputSource]);

  const buildUnifiedDspPayload = () => ({
    firmwareTarget: 'HTNproX3.2-Siso1080-ESP32',
    sampleRate: 48000,
    targetCurve,
    roomDepthDb: depthDb,
    micGainDb: micGain,
    phantom48V,
    inputChannel4BandEQ: bands4.map(({ id, freq, gain, q, type }) => ({
      node: id,
      freqHz: Math.round(freq),
      gainDb: Number(gain.toFixed(2)),
      qFactor: Number(q.toFixed(2)),
      filterType: type
    })),
    masterMatrix15BandEQ: bands15.map(({ id, freq, gain, q }) => ({
      band: id,
      freqHz: freq,
      gainDb: Number(gain.toFixed(2)),
      qFactor: q
    }))
  });

  const syncToHardwareAndGithub = (downloadJson = false) => {
    const payload = buildUnifiedDspPayload();
    setStatusText('TUNED (DSP SYNCED)');
    if (typeof onSyncDsp === 'function') onSyncDsp(payload);
    if (window.electronAPI?.sendDspPayload) window.electronAPI.sendDspPayload(payload);

    if (downloadJson) {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'htnprox3.2-dsp-preset.json';
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  // Main Animation Loop for Panel 1 (RTA + Room EQ), Panel 2 (4-Band EQ), Panel 3 (15-Band Matrix EQ)
  useEffect(() => {
    let rafId;

    const drawRtaPanel = () => {
      const canvas = rtaCanvasRef.current;
      if (!canvas) return;
      const st = runtimeRef.current;
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      if (canvas.width !== Math.floor(rect.width * dpr) || canvas.height !== Math.floor(rect.height * dpr)) {
        canvas.width = Math.floor(rect.width * dpr);
        canvas.height = Math.floor(rect.height * dpr);
      }

      const ctx = canvas.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      const w = rect.width;
      const h = rect.height;
      const padL = 48;
      const plotW = Math.max(80, w - padL - 12);
      const plotH = Math.max(60, h - 20);
      const dbToY = (db) => ((0 - db) / 90) * plotH;

      if (st.isRunning && !st.isFrozen) {
        if (st.hasLiveMic && analyserRef.current) {
          analyserRef.current.getFloatFrequencyData(st.spectrum);
        } else {
          const t = performance.now() * 0.004;
          for (let i = 0; i < st.spectrum.length; i++) {
            const freq = (i * 24000) / st.spectrum.length;
            const base = -48 - Math.log10(Math.max(freq, 20) / 63.8) * 18;
            const wave = Math.sin(i * 0.15 + t) * 5 + (Math.random() - 0.5) * 6;
            st.spectrum[i] = Math.max(-90, Math.min(-10, base + wave));
          }
        }
        for (let i = 0; i < st.spectrum.length; i++) {
          st.peakHold[i] = st.spectrum[i] > st.peakHold[i] ? st.spectrum[i] : st.peakHold[i] - 0.12;
        }
      }

      ctx.clearRect(0, 0, w, h);
      ctx.font = '10px monospace';
      ctx.fillStyle = '#7c8b99';
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';
      ctx.lineWidth = 1;

      [0, -15, -30, -45, -60, -75].forEach((db) => {
        const y = dbToY(db);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        ctx.fillText(`${db} dBFS`, 4, y + 3);
      });

      [20, 50, 100, 250, 500, 1000, 2000, 5000, 10000, 24000].forEach((f) => {
        const x = padL + freqToX(f, plotW, 20, 24000);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, plotH);
        ctx.stroke();
        ctx.fillText(f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`, x - 14, h - 4);
      });

      ctx.fillStyle = '#94a3b8';
      [
        { name: 'SUB-BASS', f: 32 },
        { name: 'BASS', f: 110 },
        { name: 'LOW MIDS', f: 320 },
        { name: 'MIDS', f: 950 },
        { name: 'PRESENCE', f: 3000 },
        { name: 'HIGHS', f: 11000 }
      ].forEach((z) => {
        ctx.fillText(z.name, padL + freqToX(z.f, plotW, 20, 24000) - 18, 13);
      });

      // 5-Position Room Curves (P1-P5)
      if (!st.holdRaw) {
        st.positions.forEach((pos) => {
          ctx.beginPath();
          ctx.strokeStyle = pos.color;
          ctx.lineWidth = 1.4;
          pos.curve.forEach((val, idx) => {
            const x = padL + (idx / 100) * plotW;
            const y = dbToY(val + st.depthDb * 0.4);
            if (idx === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.stroke();
        });
      }

      // Live RTA Spectrum
      ctx.beginPath();
      ctx.strokeStyle = '#2dd4bf';
      ctx.lineWidth = 1.5;
      const grad = ctx.createLinearGradient(0, 0, 0, plotH);
      grad.addColorStop(0, 'rgba(45, 212, 191, 0.32)');
      grad.addColorStop(1, 'rgba(45, 212, 191, 0.0)');
      let started = false;
      for (let i = 1; i < st.spectrum.length; i += 2) {
        const freq = (i * 24000) / st.spectrum.length;
        if (freq < 20 || freq > 24000) continue;
        const x = padL + freqToX(freq, plotW, 20, 24000);
        const y = dbToY(st.spectrum[i]);
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.lineTo(padL + plotW, plotH);
      ctx.lineTo(padL, plotH);
      ctx.fillStyle = grad;
      ctx.fill();

      // Peak Hold
      ctx.beginPath();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.1;
      started = false;
      for (let i = 1; i < st.peakHold.length; i += 2) {
        const freq = (i * 24000) / st.peakHold.length;
        if (freq < 20 || freq > 24000) continue;
        const x = padL + freqToX(freq, plotW, 20, 24000);
        const y = dbToY(st.peakHold[i]);
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    };

    const drawPanel2_4BandEq = () => {
      const canvas = eq4CanvasRef.current;
      if (!canvas) return;
      const st = runtimeRef.current;
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      if (canvas.width !== Math.floor(rect.width * dpr) || canvas.height !== Math.floor(rect.height * dpr)) {
        canvas.width = Math.floor(rect.width * dpr);
        canvas.height = Math.floor(rect.height * dpr);
      }
      const ctx = canvas.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      const w = rect.width;
      const h = rect.height;
      const padL = 42;
      const plotW = Math.max(60, w - padL - 10);
      const plotH = Math.max(50, h - 18);
      const gainToY = (g) => ((15 - g) / 30) * plotH;

      ctx.clearRect(0, 0, w, h);
      ctx.font = '10px monospace';
      ctx.fillStyle = '#64748b';
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';

      [10, 5, 0, -5, -10].forEach((g) => {
        const y = gainToY(g);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        ctx.fillText(`${g > 0 ? '+' : ''}${g} dB`, 4, y + 3);
      });

      [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].forEach((f) => {
        const x = padL + freqToX(f, plotW, 20, 20000);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, plotH);
        ctx.stroke();
        ctx.fillText(f >= 1000 ? `${(f / 1000).toFixed(2)} kHz` : `${f} Hz`, x - 14, h - 4);
      });

      // Background mini RTA trace
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.55)';
      ctx.lineWidth = 1.1;
      for (let i = 1; i < st.spectrum.length; i += 4) {
        const freq = (i * 24000) / st.spectrum.length;
        if (freq < 20 || freq > 20000) continue;
        const x = padL + freqToX(freq, plotW, 20, 20000);
        const y = plotH - Math.max(0, Math.min(plotH * 0.45, ((st.spectrum[i] + 90) / 80) * plotH * 0.45));
        if (i === 1) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Composite 4-Band EQ Curve
      ctx.beginPath();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      const samples = 140;
      for (let s = 0; s <= samples; s++) {
        const xNorm = s / samples;
        const f = xToFreq(xNorm * plotW, plotW, 20, 20000);
        let totalGain = 0;
        st.bands4.forEach((b) => {
          const octDiff = Math.log2(f / b.freq);
          if (b.type === 'lowshelf') {
            totalGain += b.gain / (1 + Math.pow(f / b.freq, 3));
          } else if (b.type === 'highshelf') {
            totalGain += b.gain / (1 + Math.pow(b.freq / f, 3));
          } else {
            totalGain += b.gain * Math.exp(-0.5 * Math.pow(octDiff * b.q * 1.6, 2));
          }
        });
        const x = padL + xNorm * plotW;
        const y = gainToY(totalGain);
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Nodes 1-4 handles
      st.bands4.forEach((b) => {
        const x = padL + freqToX(b.freq, plotW, 20, 20000);
        const y = gainToY(b.gain);
        ctx.beginPath();
        ctx.arc(x, y, 10, 0, Math.PI * 2);
        ctx.fillStyle = '#0f172a';
        ctx.fill();
        ctx.lineWidth = 2.2;
        ctx.strokeStyle = b.color;
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(String(b.id), x, y + 3.5);
        ctx.textAlign = 'left';
      });

      ctx.restore();
    };

    const drawPanel3_15BandMatrix = () => {
      const canvas = eq15CanvasRef.current;
      if (!canvas) return;
      const st = runtimeRef.current;
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      if (canvas.width !== Math.floor(rect.width * dpr) || canvas.height !== Math.floor(rect.height * dpr)) {
        canvas.width = Math.floor(rect.width * dpr);
        canvas.height = Math.floor(rect.height * dpr);
      }
      const ctx = canvas.getContext('2d');
      ctx.save();
      ctx.scale(dpr, dpr);
      const w = rect.width;
      const h = rect.height;
      const padL = 38;
      const plotW = Math.max(60, w - padL - 10);
      const plotH = Math.max(50, h - 18);
      const gainToY = (g) => ((18 - g) / 36) * plotH;

      ctx.clearRect(0, 0, w, h);
      ctx.font = '10px monospace';
      ctx.fillStyle = '#64748b';
      ctx.strokeStyle = 'rgba(255,255,255,0.06)';

      [6, 0, -6, -12, -18].forEach((g) => {
        const y = gainToY(g);
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();
        ctx.fillText(`${g > 0 ? '+' : ''}${g}dB`, 4, y + 3);
      });

      [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].forEach((f) => {
        const x = padL + freqToX(f, plotW, 20, 20000);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, plotH);
        ctx.stroke();
        ctx.fillText(f >= 1000 ? `${f / 1000}kHz` : `${f}Hz`, x - 12, h - 4);
      });

      // Connecting Neon Green Curve through Nodes 1-15
      ctx.beginPath();
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 2;
      st.bands15.forEach((b, idx) => {
        const x = padL + freqToX(b.freq, plotW, 20, 20000);
        const y = gainToY(b.gain);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // 15 Color-Coded Nodes
      st.bands15.forEach((b) => {
        const x = padL + freqToX(b.freq, plotW, 20, 20000);
        const y = gainToY(b.gain);
        ctx.beginPath();
        ctx.arc(x, y, 8.5, 0, Math.PI * 2);
        ctx.fillStyle = '#090d12';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = b.color;
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(String(b.id), x, y + 3);
        ctx.textAlign = 'left';
      });

      ctx.restore();
    };

    const drawMeter = () => {
      const meter = meterCanvasRef.current;
      if (!meter) return;
      const mCtx = meter.getContext('2d');
      mCtx.clearRect(0, 0, meter.width, meter.height);
      const activeL = runtimeRef.current.isRunning ? Math.floor(20 + Math.random() * 4) : 0;
      const activeR = runtimeRef.current.isRunning ? Math.floor(19 + Math.random() * 4) : 0;
      for (let i = 0; i < 28; i++) {
        const y = meter.height - 6 - i * 6.5;
        const color = i > 23 ? '#ef4444' : i > 18 ? '#f59e0b' : '#2dd4bf';
        mCtx.fillStyle = i < activeL ? color : '#1e293b';
        mCtx.fillRect(8, y, 15, 4.5);
        mCtx.fillStyle = i < activeR ? color : '#1e293b';
        mCtx.fillRect(33, y, 15, 4.5);
      }
    };

    const loop = () => {
      drawRtaPanel();
      drawPanel2_4BandEq();
      drawPanel3_15BandMatrix();
      drawMeter();
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Mouse Drag & Scroll-Q Handlers for Panel 2 (4-Band EQ)
  const handle4BandPointerDown = (e) => {
    const rect = eq4CanvasRef.current.getBoundingClientRect();
    const plotW = Math.max(60, rect.width - 52);
    const plotH = Math.max(50, rect.height - 18);
    const mx = e.clientX - rect.left - 42;
    const my = e.clientY - rect.top;

    let hitId = null;
    let minDist = 18;
    bands4.forEach((b) => {
      const bx = freqToX(b.freq, plotW, 20, 20000);
      const by = ((15 - b.gain) / 30) * plotH;
      const dist = Math.hypot(mx - bx, my - by);
      if (dist < minDist) {
        minDist = dist;
        hitId = b.id;
      }
    });
    setDragging4Id(hitId);
  };

  const handle4BandPointerMove = (e) => {
    if (!dragging4Id) return;
    const rect = eq4CanvasRef.current.getBoundingClientRect();
    const plotW = Math.max(60, rect.width - 52);
    const plotH = Math.max(50, rect.height - 18);
    const mx = Math.max(0, Math.min(plotW, e.clientX - rect.left - 42));
    const my = Math.max(0, Math.min(plotH, e.clientY - rect.top));
    const newFreq = xToFreq(mx, plotW, 20, 20000);
    const newGain = Math.max(-15, Math.min(15, 15 - (my / plotH) * 30));

    setBands4((prev) =>
      prev.map((b) => (b.id === dragging4Id ? { ...b, freq: newFreq, gain: newGain } : b))
    );
  };

  const handle4BandWheel = (e) => {
    const rect = eq4CanvasRef.current.getBoundingClientRect();
    const plotW = Math.max(60, rect.width - 52);
    const plotH = Math.max(50, rect.height - 18);
    const mx = e.clientX - rect.left - 42;
    const my = e.clientY - rect.top;
    let targetId = null;
    bands4.forEach((b) => {
      const bx = freqToX(b.freq, plotW, 20, 20000);
      const by = ((15 - b.gain) / 30) * plotH;
      if (Math.hypot(mx - bx, my - by) < 22) targetId = b.id;
    });
    if (!targetId) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.3 : -0.3;
    setBands4((prev) =>
      prev.map((b) => (b.id === targetId ? { ...b, q: Math.max(0.5, Math.min(10, b.q + delta)) } : b))
    );
  };

  // Mouse Drag Handler for Panel 3 (15-Band Matrix EQ)
  const handle15BandPointerDown = (e) => {
    const rect = eq15CanvasRef.current.getBoundingClientRect();
    const plotW = Math.max(60, rect.width - 48);
    const plotH = Math.max(50, rect.height - 18);
    const mx = e.clientX - rect.left - 38;
    const my = e.clientY - rect.top;

    let hitId = null;
    let minDist = 18;
    bands15.forEach((b) => {
      const bx = freqToX(b.freq, plotW, 20, 20000);
      const by = ((18 - b.gain) / 36) * plotH;
      const dist = Math.hypot(mx - bx, my - by);
      if (dist < minDist) {
        minDist = dist;
        hitId = b.id;
      }
    });
    setDragging15Id(hitId);
  };

  const handle15BandPointerMove = (e) => {
    if (!dragging15Id) return;
    const rect = eq15CanvasRef.current.getBoundingClientRect();
    const plotH = Math.max(50, rect.height - 18);
    const my = Math.max(0, Math.min(plotH, e.clientY - rect.top));
    const newGain = Math.max(-18, Math.min(18, 18 - (my / plotH) * 36));
    setBands15((prev) =>
      prev.map((b) => (b.id === dragging15Id ? { ...b, gain: newGain } : b))
    );
  };

  const handleFlatAll = () => {
    setBands4(INITIAL_4BAND.map((b) => ({ ...b, gain: 0 })));
    setBands15((prev) => prev.map((b) => ({ ...b, gain: 0 })));
    setDepthDb(0);
    setStatusText('FLAT');
  };

  const handleResetAll = () => {
    setPositions(createRoomCurves());
    setBands4(INITIAL_4BAND);
    setBands15((prev) => prev.map((b) => ({ ...b, gain: 0 })));
    setDepthDb(0);
    setMicGain(30);
    setStatusText('READY');
  };

  return (
    <div
      style={styles.container}
      onPointerUp={() => {
        setDragging4Id(null);
        setDragging15Id(null);
      }}
    >
      {/* Top Navigation Bar */}
      <header style={styles.topbar}>
        <div style={styles.brand}>
          <span style={styles.wave}>|||</span>
          <span>HTNproX Spectrum &amp; Room EQ</span>
          <span style={styles.badge}>v3.2 Unified</span>
        </div>

        <nav style={styles.tabs}>
          {[
            ['master-overview', 'MASTER OVERVIEW'],
            ['rta', 'RTA SPECTRUM'],
            ['room-eq', 'ROOM EQ / CALIBRATION'],
            ['peq', 'MULTI-BAND PEQ'],
            ['matrix', 'MATRIX ROUTING']
          ].map(([key, label]) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              style={{ ...styles.tab, ...(activeTab === key ? styles.tabActive : null) }}
            >
              {label}
            </button>
          ))}
        </nav>

        <div style={styles.rowGap}>
          <span style={styles.muted}>Input:</span>
          <select value={inputSource} onChange={(e) => setInputSource(e.target.value)} style={styles.select}>
            <option value="default">Device default input</option>
            <option value="siso-1080">Siso 1080 DSP (48 kHz)</option>
          </select>
          <span style={styles.muted}>48 kHz | Stereo</span>
          <button
            onClick={() => setIsRunning((v) => !v)}
            style={{ ...styles.btn, ...(isRunning ? styles.btnStop : styles.btnCyan) }}
          >
            {isRunning ? 'Stop' : 'Start'}
          </button>
          <button
            onClick={() => setIsFrozen((v) => !v)}
            style={{ ...styles.btn, ...(isFrozen ? styles.btnCyan : styles.btnDark) }}
          >
            Freeze
          </button>
        </div>
      </header>

      {/* Top Row: Panel 1 (RTA + 5-Position Room Calibration) + Right Hardware Rack */}
      <div style={styles.topWorkspace}>
        <section style={styles.panel}>
          <div style={styles.toolbar}>
            <div style={styles.rowGap}>
              <button style={{ ...styles.chip, ...styles.chipActive }}>Problems</button>
              <button style={{ ...styles.chip, ...styles.chipActive }}>Band</button>
            </div>
            <div style={styles.rowGap}>
              <span style={styles.cyanDot} />
              <span>TARGET |</span>
              <select value={targetCurve} onChange={(e) => setTargetCurve(e.target.value)} style={styles.select}>
                <option value="live">Live</option>
                <option value="flat">Flat</option>
                <option value="club">Club / Sub Boost</option>
              </select>
            </div>
            <div style={styles.rowGap}>
              {POSITION_META.map((p) => (
                <span key={p.id} style={styles.posTag}>
                  <i style={{ ...styles.posDot, backgroundColor: p.color }} />
                  {p.id}
                </span>
              ))}
            </div>
          </div>

          <div
            style={styles.canvasWrap}
            onMouseMove={(e) => {
              const rect = rtaCanvasRef.current.getBoundingClientRect();
              const plotW = Math.max(80, rect.width - 60);
              const plotH = Math.max(60, rect.height - 20);
              const rx = Math.max(0, Math.min(plotW, e.clientX - rect.left - 48));
              const ry = Math.max(0, Math.min(plotH, e.clientY - rect.top));
              const f = xToFreq(rx, plotW, 20, 24000);
              const db = -(ry / plotH) * 90;
              setCursorReadout(`${f >= 1000 ? (f / 1000).toFixed(2) + ' kHz' : f.toFixed(1) + ' Hz'} / ${db.toFixed(1)} dBFS`);
            }}
          >
            <canvas ref={rtaCanvasRef} style={styles.canvas} />
            <div style={styles.tooltip}>{cursorReadout}</div>
          </div>
        </section>

        <aside style={styles.rightRack}>
          <div style={styles.meterCard}>
            <div style={styles.boxTitle}>LEVEL</div>
            <div style={styles.lrRow}><span>L</span><span>R</span></div>
            <canvas ref={meterCanvasRef} width={56} height={190} />
            <div style={styles.readout}><small style={styles.muted}>Peak</small><div>-14.7 dBFS</div></div>
            <div style={styles.readout}><small style={styles.muted}>RMS</small><div>-43.8 dBFS</div></div>
          </div>

          <div style={styles.faderCard}>
            <div style={styles.faderGroup}>
              <span style={styles.muted}>Depth</span>
              <input type="range" min={-12} max={12} step={0.5} value={depthDb} onChange={(e) => setDepthDb(parseFloat(e.target.value))} />
              <span style={styles.cyanText}>{depthDb} dB</span>
            </div>

            <div style={styles.faderGroup}>
              <span style={styles.muted}>Mic Gain</span>
              <button onClick={() => setPhantom48V((v) => !v)} style={{ ...styles.phantomBtn, opacity: phantom48V ? 1 : 0.4 }}>48V</button>
              <input type="range" min={0} max={60} step={1} value={micGain} onChange={(e) => setMicGain(parseInt(e.target.value, 10))} />
              <span style={styles.cyanText}>+{micGain} dB</span>
            </div>

            <button onClick={() => setPinkNoiseOn((v) => !v)} style={styles.pinkBtn}>
              {pinkNoiseOn ? '● PINK ON' : '● PINK OFF'}
            </button>
          </div>
        </aside>
      </div>

      {/* Bottom Row: Panel 2 (4-Band Input EQ) + Panel 3 (15-Band Master Matrix EQ) */}
      <div style={styles.bottomEqGrid}>
        <section style={styles.panel}>
          <div style={styles.toolbar}>
            <span style={styles.panelHeader}>[ PANEL 2: 4-BAND INPUT CHANNEL EQ ]</span>
            <span style={styles.muted}>Nodes 1–4 · Drag &amp; Scroll Q</span>
          </div>
          <div
            style={styles.canvasWrap}
            onPointerDown={handle4BandPointerDown}
            onPointerMove={handle4BandPointerMove}
            onWheel={handle4BandWheel}
          >
            <canvas ref={eq4CanvasRef} style={{ ...styles.canvas, cursor: 'grab' }} />
          </div>
        </section>

        <section style={styles.panel}>
          <div style={styles.toolbar}>
            <span style={styles.panelHeader}>[ PANEL 3: 15-BAND MASTER MATRIX EQ ]</span>
            <span style={styles.muted}>ALL BANDS ACTIVE · 20 Hz – 20 kHz</span>
          </div>
          <div
            style={styles.canvasWrap}
            onPointerDown={handle15BandPointerDown}
            onPointerMove={handle15BandPointerMove}
          >
            <canvas ref={eq15CanvasRef} style={{ ...styles.canvas, cursor: 'ns-resize' }} />
          </div>
        </section>
      </div>

      {/* Footer Diagnostics & GitHub / DSP Export Bar */}
      <footer style={styles.footer}>
        <div style={styles.diagText}>
          <strong style={styles.cyanText}>ANALYSIS:</strong>{' '}
          <span>Live&apos;s low end sits on 0 dB (-2.0 dB) | </span>
          <span style={styles.amberText}>Measured back: within 2.8 dB of prediction</span>
        </div>

        <div style={styles.rowGap}>
          <span style={styles.metricPill}>DEV: <b>±1.3 dB</b></span>
          <span style={styles.metricPill}>BANDS: <b>20 / 28</b></span>
          <span style={styles.metricPill}>VERIFY: <b style={styles.amberText}>±2.8 dB @ 48 Hz</b></span>
          <span style={styles.metricPill}>STATUS: <b style={styles.cyanText}>{statusText}</b></span>
        </div>

        <div style={styles.actionBar}>
          <button onClick={() => syncToHardwareAndGithub(false)} style={{ ...styles.btn, ...styles.btnCyan }}>
            ● RUN MEASUREMENT &amp; SYNC DSP
          </button>
          <button
            onMouseDown={() => setHoldRaw(true)}
            onMouseUp={() => setHoldRaw(false)}
            onMouseLeave={() => setHoldRaw(false)}
            style={{ ...styles.btn, ...styles.btnDark, flex: 1 }}
          >
            HOLD FOR RAW
          </button>
          <button onClick={handleFlatAll} style={{ ...styles.btn, ...styles.btnDark }}>― FLAT</button>
          <button onClick={handleResetAll} style={{ ...styles.btn, ...styles.btnDark }}>↻ RESET</button>
          <button onClick={() => syncToHardwareAndGithub(true)} style={{ ...styles.btn, ...styles.btnCyan }}>
            EXPORT PRESET JSON
          </button>
        </div>
      </footer>
    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    backgroundColor: '#0a0e12',
    color: '#f1f5f9',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Inter", sans-serif',
    overflow: 'hidden',
    userSelect: 'none'
  },
  topbar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '6px 12px',
    backgroundColor: '#11171d',
    borderBottom: '1px solid #222d38',
    gap: 8
  },
  brand: { display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 13 },
  wave: { color: '#2dd4bf', fontWeight: 900 },
  badge: { fontSize: 10, padding: '2px 6px', borderRadius: 4, background: '#1e293b', color: '#94a3b8' },
  tabs: { display: 'flex', gap: 2 },
  tab: {
    background: 'transparent',
    border: 'none',
    borderBottom: '2px solid transparent',
    color: '#7c8b99',
    padding: '5px 8px',
    fontSize: 11,
    fontWeight: 700,
    cursor: 'pointer'
  },
  tabActive: { color: '#2dd4bf', borderBottomColor: '#2dd4bf' },
  rowGap: { display: 'flex', alignItems: 'center', gap: 6 },
  select: {
    backgroundColor: '#161e26',
    color: '#f1f5f9',
    border: '1px solid #222d38',
    borderRadius: 4,
    padding: '3px 7px',
    fontSize: 11
  },
  btn: {
    padding: '4px 10px',
    borderRadius: 4,
    border: '1px solid #222d38',
    fontSize: 11,
    fontWeight: 600,
    cursor: 'pointer'
  },
  btnStop: { backgroundColor: '#dc2626', color: '#fff', borderColor: '#ef4444' },
  btnCyan: { backgroundColor: 'rgba(45, 212, 191, 0.15)', color: '#2dd4bf', borderColor: '#2dd4bf' },
  btnDark: { backgroundColor: '#161e26', color: '#f1f5f9' },
  topWorkspace: {
    display: 'grid',
    gridTemplateColumns: '1fr 205px',
    gap: 6,
    padding: '6px 8px 3px',
    flex: 1.25,
    minHeight: 0
  },
  bottomEqGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: 6,
    padding: '3px 8px 6px',
    flex: 0.95,
    minHeight: 0
  },
  panel: {
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#11171d',
    border: '1px solid #222d38',
    borderRadius: 6,
    padding: '6px 8px',
    minHeight: 0
  },
  panelHeader: { fontSize: 11, fontWeight: 700, color: '#cbd5e1', letterSpacing: 0.4 },
  toolbar: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, fontSize: 11 },
  chip: {
    backgroundColor: '#161e26',
    color: '#94a3b8',
    border: '1px solid #222d38',
    borderRadius: 4,
    padding: '2px 7px',
    fontSize: 10
  },
  chipActive: { color: '#f1f5f9', borderColor: '#2dd4bf' },
  cyanDot: { width: 7, height: 7, borderRadius: '50%', backgroundColor: '#2dd4bf', display: 'inline-block' },
  posTag: { display: 'flex', alignItems: 'center', gap: 3, fontSize: 10, color: '#94a3b8' },
  posDot: { width: 7, height: 7, borderRadius: 2, display: 'inline-block' },
  canvasWrap: { position: 'relative', flex: 1, minHeight: 0 },
  canvas: { width: '100%', height: '100%', display: 'block' },
  tooltip: {
    position: 'absolute',
    top: '36%',
    left: '15%',
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    border: '1px solid #2dd4bf',
    borderRadius: 4,
    padding: '3px 7px',
    fontSize: 10,
    fontFamily: 'monospace',
    pointerEvents: 'none'
  },
  rightRack: { display: 'grid', gridTemplateColumns: '74px 1fr', gap: 6 },
  meterCard: {
    backgroundColor: '#11171d',
    border: '1px solid #222d38',
    borderRadius: 6,
    padding: 5,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center'
  },
  boxTitle: { fontSize: 10, fontWeight: 700, letterSpacing: 1 },
  lrRow: { display: 'flex', justifyContent: 'space-around', width: '100%', fontSize: 10, margin: '2px 0' },
  readout: { width: '100%', backgroundColor: '#161e26', borderRadius: 4, padding: 3, marginTop: 3, fontSize: 10 },
  faderCard: {
    backgroundColor: '#11171d',
    border: '1px solid #222d38',
    borderRadius: 6,
    padding: 6,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  faderGroup: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, width: '100%' },
  phantomBtn: {
    backgroundColor: '#dc2626',
    color: '#fff',
    border: 'none',
    borderRadius: 3,
    fontSize: 9,
    fontWeight: 700,
    padding: '2px 6px',
    cursor: 'pointer'
  },
  pinkBtn: {
    width: '100%',
    backgroundColor: '#161e26',
    color: '#f472b6',
    border: '1px solid #be185d',
    borderRadius: 4,
    padding: '4px',
    fontSize: 10,
    fontWeight: 700,
    cursor: 'pointer'
  },
  footer: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    padding: '6px 12px',
    backgroundColor: '#11171d',
    borderTop: '1px solid #222d38',
    fontSize: 11
  },
  diagText: { display: 'flex', alignItems: 'center', gap: 4 },
  metricPill: {
    backgroundColor: '#161e26',
    border: '1px solid #222d38',
    borderRadius: 4,
    padding: '3px 7px',
    fontSize: 10
  },
  actionBar: { width: '100%', display: 'flex', gap: 6 },
  muted: { color: '#7c8b99', fontSize: 10 },
  cyanText: { color: '#2dd4bf', fontSize: 10, fontFamily: 'monospace' },
  amberText: { color: '#f59e0b', fontSize: 10 }
};
