import React, { useState } from 'react';
import { ZoomIn, Crosshair, RotateCcw, SlidersHorizontal, Activity } from 'lucide-react';

interface MainDisplayScreenProps {
  selectedChannelName?: string;
  selectedChannelId?: number;
}

export const MainDisplayScreen: React.FC<MainDisplayScreenProps> = ({
  selectedChannelName = 'KICK',
  selectedChannelId = 1,
}) => {
  const [targetMode, setTargetMode] = useState<'Live' | 'Studio' | 'Warm'>('Live');
  const [activePreset, setActivePreset] = useState<number>(1);
  const [activeNode, setActiveNode] = useState<number>(1);
  const [activeMatrixBand, setActiveMatrixBand] = useState<number>(6);
  const [rtaGain, setRtaGain] = useState<number>(72);
  const [micTrim, setMicTrim] = useState<number>(64);
  const [phantom48V, setPhantom48V] = useState<boolean>(true);
  const [showProblems, setShowProblems] = useState<boolean>(false);

  // 10-band Pre/Post RTA Meter Data matching screenshot
  const rtaBars = [
    { freq: '31', pre: 86, post: 78 },
    { freq: '63', pre: 94, post: 88 },
    { freq: '125', pre: 72, post: 68 },
    { freq: '250', pre: 64, post: 56 },
    { freq: '500', pre: 58, post: 52 },
    { freq: '1k', pre: 66, post: 62 },
    { freq: '2k', pre: 74, post: 68 },
    { freq: '4k', pre: 54, post: 48 },
    { freq: '8k', pre: 46, post: 42 },
    { freq: '16k', pre: 38, post: 34 },
  ];

  // 15-Band Master Matrix Frequencies
  const matrixBands = [
    { id: 1, freq: '25', gain: 0 },
    { id: 2, freq: '40', gain: 1.5 },
    { id: 3, freq: '63', gain: 2.0 },
    { id: 4, freq: '100', gain: 0.5 },
    { id: 5, freq: '160', gain: -1.0 },
    { id: 6, freq: '250', gain: -2.5 },
    { id: 7, freq: '400', gain: -1.0 },
    { id: 8, freq: '630', gain: 0 },
    { id: 9, freq: '1k', gain: 1.0 },
    { id: 10, freq: '1.6k', gain: 1.5 },
    { id: 11, freq: '2.5k', gain: 2.0 },
    { id: 12, freq: '4k', gain: 1.0 },
    { id: 13, freq: '6.3k', gain: 0.5 },
    { id: 14, freq: '10k', gain: 1.5 },
    { id: 15, freq: '16k', gain: 2.0 },
  ];

  // 4-Band Input EQ Nodes
  const eqNodes = [
    { id: 1, x: 75, y: 34, freq: '64 Hz', gain: '+4.2 dB', color: '#38bdf8' },
    { id: 2, x: 175, y: 68, freq: '240 Hz', gain: '-5.5 dB', color: '#38bdf8' },
    { id: 3, x: 280, y: 40, freq: '1.8 kHz', gain: '+2.4 dB', color: '#38bdf8' },
    { id: 4, x: 385, y: 48, freq: '8.5 kHz', gain: '+1.2 dB', color: '#38bdf8' },
  ];

  return (
    <div className="w-full h-full bg-[#090c10] border border-slate-800/90 rounded-md p-2 flex flex-col gap-2 text-slate-200 select-none overflow-hidden font-sans">
      {/* ==================== TOP PANEL: MAIN SPECTRUM + MULTI-BAND METER + LEVEL ==================== */}
      <div className="flex-1 bg-[#0d1117] border border-slate-800 rounded flex min-h-0 overflow-hidden">
        {/* 1. LEFT: DUAL-LAYER RTA BAR METER */}
        <div className="w-52 border-r border-slate-800/90 p-2 flex flex-col justify-between bg-[#0b0e13] shrink-0">
          <div className="flex items-center justify-between text-[9px] font-bold tracking-tight border-b border-slate-800/80 pb-1">
            <span className="flex items-center gap-1 text-amber-400">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              METER UNG/C
            </span>
            <span className="flex items-center gap-1 text-cyan-400">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
              POST-EQ
            </span>
          </div>

          <div className="flex-1 flex items-end justify-between gap-1.5 pt-2 pb-1 px-0.5 relative">
            {/* Horizontal dB grid lines */}
            <div className="absolute inset-x-0 inset-y-2 flex flex-col justify-between pointer-events-none opacity-20">
              <div className="border-b border-slate-500" />
              <div className="border-b border-slate-500" />
              <div className="border-b border-slate-500" />
              <div className="border-b border-slate-500" />
            </div>

            {rtaBars.map((bar, idx) => (
              <div key={idx} className="flex-1 h-full flex items-end gap-[1px] z-10">
                {/* Pre-EQ Bar (Warm Orange/Red/Cyan Gradient) */}
                <div className="flex-1 h-full bg-[#131822] rounded-t-[1px] flex flex-col justify-end p-[0.5px]">
                  <div
                    style={{ height: `${bar.pre}%` }}
                    className="w-full rounded-t-[1px] bg-gradient-to-t from-cyan-500 via-amber-400 to-red-500 transition-all duration-150"
                  />
                </div>
                {/* Post-EQ Bar (Cyan/Emerald) */}
                <div className="flex-1 h-full bg-[#131822] rounded-t-[1px] flex flex-col justify-end p-[0.5px]">
                  <div
                    style={{ height: `${bar.post}%` }}
                    className="w-full rounded-t-[1px] bg-gradient-to-t from-sky-600 via-cyan-400 to-emerald-300 transition-all duration-150"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-between text-[8px] font-mono text-slate-400 pt-0.5 border-t border-slate-800/70">
            <span>31</span>
            <span>63</span>
            <span>125</span>
            <span>250</span>
            <span>500</span>
            <span>1k</span>
            <span>2k</span>
            <span>4k</span>
            <span>8k</span>
            <span>16k</span>
          </div>
        </div>

        {/* 2. CENTER: REAL-TIME FREQUENCY ANALYZER & TARGET CURVE */}
        <div className="flex-1 flex flex-col justify-between p-2 min-w-0 relative bg-[#090d12]">
          {/* Analyzer Top Toolbar */}
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-800/70 text-[10px]">
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setShowProblems(!showProblems)}
                className={`px-2 py-0.5 rounded text-[9px] font-bold border transition ${
                  showProblems
                    ? 'bg-red-500/20 border-red-500 text-red-300'
                    : 'bg-[#141923] border-slate-700/80 text-slate-300 hover:border-slate-500'
                }`}
              >
                Problems
              </button>
              <button className="px-2 py-0.5 rounded text-[9px] font-bold bg-[#141923] border border-slate-700/80 text-slate-300">
                Band
              </button>
            </div>

            {/* Center Target Selector */}
            <div className="flex items-center gap-1 bg-[#121720] px-2 py-0.5 rounded border border-cyan-500/30">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
              <span className="text-[9px] font-bold text-slate-400">TARGET:</span>
              <button
                onClick={() =>
                  setTargetMode(targetMode === 'Live' ? 'Studio' : targetMode === 'Studio' ? 'Warm' : 'Live')
                }
                className="text-[9px] font-bold text-cyan-300 hover:text-white"
              >
                {targetMode} ▾
              </button>
            </div>

            {/* Right Preset Dots P1 - P5 */}
            <div className="flex items-center gap-1.5">
              <span className="flex items-center gap-1 text-[9px] text-slate-400 bg-[#141923] px-1.5 py-0.5 rounded border border-slate-800">
                <ZoomIn className="w-2.5 h-2.5 text-cyan-400" /> Zoom
              </span>
              <span className="flex items-center gap-1 text-[9px] text-slate-400 bg-[#141923] px-1.5 py-0.5 rounded border border-slate-800">
                <Crosshair className="w-2.5 h-2.5 text-amber-400" /> Spot
              </span>
              <div className="flex items-center gap-1 ml-1">
                {[
                  { id: 1, color: 'bg-amber-400' },
                  { id: 2, color: 'bg-cyan-400' },
                  { id: 3, color: 'bg-pink-400' },
                  { id: 4, color: 'bg-emerald-400' },
                  { id: 5, color: 'bg-purple-400' },
                ].map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setActivePreset(p.id)}
                    className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-mono border ${
                      activePreset === p.id
                        ? 'bg-slate-800 border-white/60 text-white font-bold'
                        : 'bg-[#12161f] border-slate-800 text-slate-400'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-sm ${p.color}`} />
                    P{p.id}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Spectrum Band Labels */}
          <div className="grid grid-cols-6 text-center text-[8px] font-bold tracking-wider text-slate-400/90 pt-1">
            <span>SUB-BASS</span>
            <span>BASS</span>
            <span>LOW MIDS</span>
            <span>MIDS</span>
            <span>PRESENCE</span>
            <span>HIGHS</span>
          </div>

          {/* Main SVG Frequency Graph */}
          <div className="flex-1 relative my-1 bg-[#070a0e] rounded border border-slate-800/80 overflow-hidden">
            {/* Background Vertical & Horizontal Grid */}
            <svg viewBox="0 0 800 200" preserveAspectRatio="none" className="w-full h-full">
              <defs>
                <linearGradient id="fftFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.28" />
                  <stop offset="60%" stopColor="#0284c7" stopOpacity="0.08" />
                  <stop offset="100%" stopColor="#090d12" stopOpacity="0.0" />
                </linearGradient>
                <linearGradient id="targetBand" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#94a3b8" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="#94a3b8" stopOpacity="0.04" />
                </linearGradient>
              </defs>

              {/* Horizontal dBFS lines */}
              {[30, 65, 100, 135, 170].map((y, i) => (
                <line key={i} x1="0" y1={y} x2="800" y2={y} stroke="#1e293b" strokeWidth="1" />
              ))}

              {/* Vertical frequency divider lines */}
              {[90, 180, 310, 440, 580, 700].map((x, i) => (
                <line
                  key={i}
                  x1={x}
                  y1="0"
                  x2={x}
                  y2="200"
                  stroke={i === 1 ? '#475569' : '#1e293b'}
                  strokeWidth={i === 1 ? '1.2' : '1'}
                />
              ))}

              {/* Shaded Room Avg / Target Corridor */}
              <path
                d="M 0 115 Q 65 145, 135 80 Q 190 65, 260 95 Q 350 75, 450 85 Q 580 70, 800 95 L 800 120 Q 580 95, 450 110 Q 350 100, 260 120 Q 190 90, 135 105 Q 65 170, 0 140 Z"
                fill="url(#targetBand)"
              />

              {/* Cyan Upper Target Line */}
              <path
                d="M 0 115 Q 65 145, 135 80 Q 190 65, 260 95 Q 350 75, 450 85 Q 580 70, 800 95"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2"
              />

              {/* Pink/Magenta Secondary Reference Curve */}
              <path
                d="M 0 125 Q 65 155, 135 92 Q 190 78, 260 106 Q 350 88, 450 96 Q 580 82, 800 108"
                fill="none"
                stroke="#e879f9"
                strokeWidth="1.5"
                opacity="0.85"
              />

              {/* Live FFT Spectrum Area Fill */}
              <path
                d="M 0 165 L 25 142 L 50 158 L 75 135 L 105 145 L 135 112 L 160 138 L 185 125 L 210 144 L 240 132 L 265 146 L 295 128 L 325 140 L 355 122 L 385 136 L 415 108 L 445 130 L 475 115 L 505 138 L 535 128 L 565 148 L 600 138 L 635 155 L 675 162 L 720 175 L 800 185 L 800 200 L 0 200 Z"
                fill="url(#fftFill)"
              />

              {/* Live FFT Jagged Signal Line (Warm Gold/Cyan) */}
              <path
                d="M 0 165 L 25 142 L 50 158 L 75 135 L 105 145 L 135 112 L 160 138 L 185 125 L 210 144 L 240 132 L 265 146 L 295 128 L 325 140 L 355 122 L 385 136 L 415 108 L 445 130 L 475 115 L 505 138 L 535 128 L 565 148 L 600 138 L 635 155 L 675 162 L 720 175 L 800 185"
                fill="none"
                stroke="#fbbf24"
                strokeWidth="1.6"
              />

              {/* Highlighted Peak Point & Crosshair */}
              <circle cx="135" cy="112" r="4.5" fill="#22d3ee" stroke="#ffffff" strokeWidth="1.5" />
            </svg>

            {/* Left dBFS Scale Overlay */}
            <div className="absolute left-1.5 inset-y-1.5 flex flex-col justify-between text-[8px] font-mono text-slate-400 pointer-events-none">
              <span>0 dBFS</span>
              <span>-15 dBFS</span>
              <span>-30 dBFS</span>
              <span>-45 dBFS</span>
              <span>-60 dBFS</span>
              <span>-75 dBFS</span>
            </div>

            {/* Room Avg Label */}
            <div className="absolute left-12 top-[43%] text-[8px] font-mono text-slate-300/90 pointer-events-none">
              ROOM AVG / TARGET
            </div>

            {/* Floating Measurement Readout Box */}
            <div className="absolute left-[18%] top-[52%] bg-[#0b131e]/95 border border-cyan-500/60 px-2 py-0.5 rounded shadow-lg text-[9px] font-mono text-cyan-300 pointer-events-none">
              63.8 Hz / -49.5 dBFS
            </div>
          </div>

          {/* Bottom Frequency Axis */}
          <div className="flex justify-between text-[8px] font-mono text-slate-400 px-1">
            <span>20 Hz</span>
            <span>50 Hz</span>
            <span>100 Hz</span>
            <span>250 Hz</span>
            <span>500 Hz</span>
            <span>1 kHz</span>
            <span>2 kHz</span>
            <span>5 kHz</span>
            <span>10 kHz</span>
            <span>24 kHz</span>
          </div>
        </div>

        {/* 3. RIGHT: LEVEL METER & DEPTH / MIC GAIN SLIDERS */}
        <div className="w-40 border-l border-slate-800/90 p-2 bg-[#0b0e13] flex gap-2 shrink-0">
          {/* L/R Level Column */}
          <div className="flex-1 flex flex-col justify-between border-r border-slate-800/80 pr-2">
            <div className="text-center">
              <div className="text-[10px] font-black tracking-wider text-slate-200">LEVEL</div>
              <div className="flex justify-around text-[8px] font-mono text-slate-400 mt-0.5">
                <span>L</span>
                <span>R</span>
              </div>
            </div>

            <div className="flex-1 flex justify-center gap-2 py-1.5">
              <div className="w-3.5 h-full bg-[#131822] rounded-sm p-[1px] flex flex-col justify-end border border-slate-800">
                <div className="h-[80%] w-full rounded-sm bg-gradient-to-t from-emerald-500 via-cyan-400 to-amber-400" />
              </div>
              <div className="w-3.5 h-full bg-[#131822] rounded-sm p-[1px] flex flex-col justify-end border border-slate-800">
                <div className="h-[76%] w-full rounded-sm bg-gradient-to-t from-emerald-500 via-cyan-400 to-amber-400" />
              </div>
            </div>

            <div className="bg-[#12161f] border border-slate-800 rounded p-1 text-center font-mono">
              <div className="text-[8px] text-slate-400">Peak</div>
              <div className="text-[9px] text-cyan-300 font-bold">-14.7 dBFS</div>
              <div className="text-[8px] text-slate-400 mt-0.5">RMS</div>
              <div className="text-[9px] text-slate-200">-43.8 dBFS</div>
            </div>
          </div>

          {/* Depth & Mic Gain Vertical Faders */}
          <div className="w-16 flex flex-col justify-between">
            <div className="flex justify-between text-[8px] font-bold text-slate-400 text-center">
              <span className="flex-1">Depth</span>
              <span className="flex-1">Mic</span>
            </div>

            <div className="flex-1 flex justify-around items-center py-2">
              {/* Depth Slider */}
              <div className="relative h-full w-4 flex justify-center">
                <div className="w-1 h-full bg-slate-800 rounded-full" />
                <div
                  style={{ height: `${rtaGain}%` }}
                  className="w-1 bg-cyan-400 rounded-full absolute bottom-0"
                />
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={rtaGain}
                  onChange={(e) => setRtaGain(Number(e.target.value))}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                  style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                />
                <div
                  style={{ bottom: `calc(${rtaGain}% - 5px)` }}
                  className="w-2.5 h-2.5 rounded-full bg-white border-2 border-cyan-400 shadow pointer-events-none absolute"
                />
              </div>

              {/* Mic Gain Slider */}
              <div className="relative h-full w-4 flex justify-center">
                <div className="w-1 h-full bg-slate-800 rounded-full" />
                <div
                  style={{ height: `${micTrim}%` }}
                  className="w-1 bg-cyan-400 rounded-full absolute bottom-0"
                />
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={micTrim}
                  onChange={(e) => setMicTrim(Number(e.target.value))}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                  style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                />
                <div
                  style={{ bottom: `calc(${micTrim}% - 5px)` }}
                  className="w-2.5 h-2.5 rounded-full bg-white border-2 border-cyan-400 shadow pointer-events-none absolute"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <button
                onClick={() => setPhantom48V(!phantom48V)}
                className={`w-full py-0.5 rounded text-[8px] font-bold border ${
                  phantom48V
                    ? 'bg-red-500/20 border-red-500 text-red-400'
                    : 'bg-slate-900 border-slate-700 text-slate-500'
                }`}
              >
                48V
              </button>
              <div className="text-[8px] font-mono text-center bg-slate-900 border border-slate-800 rounded py-0.5 text-cyan-400">
                CH {String(selectedChannelId).padStart(2, '0')}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ==================== BOTTOM PANELS: PANEL 2 & PANEL 3 ==================== */}
      <div className="h-36 grid grid-cols-2 gap-2 shrink-0">
        {/* PANEL 2: 4-BAND INPUT CHANNEL EQ */}
        <div className="bg-[#0d1117] border border-slate-800 rounded p-2 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[10px]">
            <span className="font-bold text-slate-200 tracking-wide">
              [ PANEL 2: 4-BAND INPUT CHANNEL EQ ]
            </span>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-cyan-950 border border-cyan-500/40 text-cyan-300 font-mono text-[9px]">
                Nodes 1-4
              </span>
              <span className="text-[9px] text-slate-400 font-mono">Bandwidth Q</span>
            </div>
          </div>

          {/* Interactive 4-Band EQ SVG */}
          <div className="flex-1 my-1 bg-[#080b10] rounded border border-slate-800/80 relative overflow-hidden">
            <svg viewBox="0 0 460 100" preserveAspectRatio="none" className="w-full h-full">
              <defs>
                <linearGradient id="eqCurveFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.25" />
                  <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Grid */}
              {[25, 50, 75].map((y, i) => (
                <line
                  key={i}
                  x1="0"
                  y1={y}
                  x2="460"
                  y2={y}
                  stroke={y === 50 ? '#334155' : '#1e293b'}
                  strokeDasharray={y === 50 ? '3 3' : undefined}
                />
              ))}
              {[75, 175, 280, 385].map((x, i) => (
                <line key={i} x1={x} y1="0" x2={x} y2="100" stroke="#1e293b" />
              ))}

              {/* Subtle Background RTA Trace */}
              <path
                d="M 0 85 L 40 72 L 80 78 L 120 65 L 160 80 L 200 74 L 240 68 L 280 76 L 320 70 L 360 82 L 410 88 L 460 92"
                fill="none"
                stroke="#0284c7"
                strokeWidth="1"
                opacity="0.45"
              />

              {/* EQ Curve Area & Stroke */}
              <path
                d="M 0 50 C 35 50, 50 34, 75 34 C 110 34, 140 68, 175 68 C 215 68, 245 40, 280 40 C 320 40, 355 48, 385 48 C 415 48, 440 50, 460 50 L 460 100 L 0 100 Z"
                fill="url(#eqCurveFill)"
              />
              <path
                d="M 0 50 C 35 50, 50 34, 75 34 C 110 34, 140 68, 175 68 C 215 68, 245 40, 280 40 C 320 40, 355 48, 385 48 C 415 48, 440 50, 460 50"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2.2"
              />

              {/* 4 Interactive EQ Nodes */}
              {eqNodes.map((node) => (
                <g
                  key={node.id}
                  onClick={() => setActiveNode(node.id)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r={activeNode === node.id ? '7' : '5.5'}
                    fill={activeNode === node.id ? '#0ea5e9' : '#0f172a'}
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                  <text
                    x={node.x}
                    y={node.y + 2.5}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="7"
                    fontWeight="bold"
                  >
                    {node.id}
                  </text>
                </g>
              ))}
            </svg>

            {/* Left dB labels */}
            <div className="absolute left-1 inset-y-1 flex flex-col justify-between text-[7px] font-mono text-slate-500 pointer-events-none">
              <span>+15dB</span>
              <span>0dB</span>
              <span>-15dB</span>
            </div>
          </div>

          <div className="flex justify-between text-[8px] font-mono text-slate-400 px-2">
            <span>50 Hz</span>
            <span>100 Hz</span>
            <span>250 Hz</span>
            <span>500 Hz</span>
            <span>1 kHz</span>
            <span>2.5 kHz</span>
            <span>5 kHz</span>
            <span>16 kHz</span>
          </div>
        </div>

        {/* PANEL 3: 15-BAND MASTER MATRIX EQ */}
        <div className="bg-[#0d1117] border border-slate-800 rounded p-2 flex flex-col justify-between">
          <div className="flex items-center justify-between text-[10px]">
            <span className="font-bold text-slate-200 tracking-wide">
              [ PANEL 3: 15-BAND MASTER MATRIX EQ ]
            </span>
            <div className="flex items-center gap-2 text-[9px] font-mono">
              <span className="text-emerald-400 font-bold">ALL BANDS ACTIVE</span>
              <span className="text-slate-600">|</span>
              <span className="text-slate-400">FLAT REFERENCE</span>
            </div>
          </div>

          {/* 15-Band Horizontal Node Matrix */}
          <div className="flex-1 my-1 bg-[#080b10] rounded border border-slate-800/80 px-3 flex items-center justify-between relative">
            {/* Reference Lines */}
            <div className="absolute inset-x-3 top-1/4 border-b border-slate-800/60 pointer-events-none" />
            <div className="absolute inset-x-3 top-1/2 border-b border-slate-600/80 pointer-events-none" />
            <div className="absolute inset-x-3 top-3/4 border-b border-slate-800/60 pointer-events-none" />

            <div className="absolute left-1 inset-y-1 flex flex-col justify-between text-[7px] font-mono text-slate-500 pointer-events-none">
              <span>+12dB</span>
              <span>0dB</span>
              <span>-12dB</span>
            </div>

            {matrixBands.map((band) => {
              const isSelected = activeMatrixBand === band.id;
              return (
                <button
                  key={band.id}
                  onClick={() => setActiveMatrixBand(band.id)}
                  style={{ transform: `translateY(${-band.gain * 3}px)` }}
                  className={`relative z-10 w-4 h-4 rounded-full border flex items-center justify-center text-[7px] font-bold transition-all ${
                    isSelected
                      ? 'bg-emerald-500 border-white text-black scale-125 shadow-[0_0_8px_#10b981]'
                      : 'bg-[#111827] border-cyan-500/80 text-cyan-300 hover:border-amber-400 hover:scale-110'
                  }`}
                  title={`${band.freq} Hz (${band.gain > 0 ? '+' : ''}${band.gain} dB)`}
                >
                  {band.id}
                </button>
              );
            })}
          </div>

          <div className="flex justify-between text-[8px] font-mono text-slate-400 px-2">
            <span>25</span>
            <span>40</span>
            <span>63</span>
            <span>100</span>
            <span>160</span>
            <span>250</span>
            <span>400</span>
            <span>630</span>
            <span>1k</span>
            <span>1.6k</span>
            <span>2.5k</span>
            <span>4k</span>
            <span>6.3k</span>
            <span>10k</span>
            <span>16k</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MainDisplayScreen;
