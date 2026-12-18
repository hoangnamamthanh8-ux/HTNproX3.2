import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Globe,
  Mic,
  MicOff,
  Network,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Sliders,
  Trash2,
  Wand2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  AiChatMessage,
  AiConsoleAction,
  AiConsoleSnapshot,
  AiNetworkPermissions,
  AiNetworkTelemetry,
  AiThinkingLevel,
  FxRackState,
  GeqState,
  MixerChannel,
} from '../../types/mixer';
import { SHOW_MACRO_PRESETS } from '../../utils/aiConsoleAgent';
import { MeterTickPayload } from './MetersHomeView';

interface AiAgentViewProps {
  selectedChannel: MixerChannel;
  channels: MixerChannel[];
  fxRack: FxRackState;
  geq: GeqState;
  bpm: number;
  autoFbeActive: boolean;
  autoDucking: boolean;
  usbAudioActive: boolean;
  messages: AiChatMessage[];
  isRunning: boolean;
  thinkingLevel: AiThinkingLevel;
  autoApply: boolean;
  canUndoAi: boolean;
  aiPermissions: AiNetworkPermissions;
  networkStatus: AiNetworkTelemetry;
  onChangeThinkingLevel: (level: AiThinkingLevel) => void;
  onChangeAutoApply: (val: boolean) => void;
  onToggleAiPermission: (key: keyof AiNetworkPermissions) => void;
  onGrantAllAiNetworkPerms: () => void;
  onRefreshNetwork: () => void;
  onSyncAllOsc: () => void;
  onSendPrompt: (prompt: string) => void;
  onApplyLocalMacro: (profile: string) => void;
  onApplyActions: (msgId: string, actions: AiConsoleAction[]) => void;
  onInspectTarget: (target: string) => void;
  onUndoAiMix: () => void;
  onClearMessages: () => void;
  getLiveTelemetry: () => AiConsoleSnapshot;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

interface QuickMission {
  id: string;
  title: string;
  subtitle: string;
  prompt: string;
}

const QUICK_MISSIONS: QuickMission[] = [
  {
    id: 'bolero',
    title: 'Cân Karaoke Bolero mượt ấm',
    subtitle: 'Vocal 11-Stage · Vintage Reverb · Rhythm Delay',
    prompt:
      'Hãy kiểm tra telemetry hiện tại và cân chỉnh toàn diện cấu hình Karaoke Bolero mượt ấm cho CH08 (LEAD giọng chính), bật X32 Vintage Reverb trên FX1, X32 Rhythm Delay 260ms trên FX3, Dual Xtec EQ1 ấm mượt và Master GEQ Bolero.',
  },
  {
    id: 'antifb',
    title: 'Chống hú rít FBE & Dọn ù RTA',
    subtitle: 'Phân tích đỉnh cộng hưởng · HPF · Notch hẹp',
    prompt:
      'Phân tích ngay đỉnh tần số RTA trong telemetry và cấu hình các kênh Vocal/Mic (CH08 LEAD, CH09 BGV1, CH13 MC): bật HPF cắt ù trầm, dọn vùng 250-400Hz bị ù nền, bật Auto FBE quét điểm hú và cắt các đỉnh dễ hú trên Master GEQ.',
  },
  {
    id: 'remix',
    title: 'Setup Sân khấu Remix / Live Band',
    subtitle: 'Plate Reverb · 3-Tap Delay · Exciter Punch',
    prompt:
      'Thiết lập bàn mixer cho Sân khấu Remix / Live sôi động: chỉnh CH08 LEAD nổi khối sáng rõ qua Plate Reverb + 3-Tap Delay, kích X32 Stereo Exciter & Big Bottom Punch trên FX7, cân pha Sub Align và nâng lực Kick CH01 / Nhạc CH11-12.',
  },
  {
    id: 'mc',
    title: 'Hội nghị / MC phát biểu rõ nét',
    subtitle: 'Speech Clarity · Tight Gate · MC Auto Duck',
    prompt:
      'Tối ưu cho MC phát biểu hội nghị: chỉnh kênh CH13 MC nói cực rõ dải 2.6kHz, giảm vang FX Send xuống thấp tránh dội âm phòng, bật Noise Gate và kích hoạt MC Auto Ducking tự giảm nhạc nền CH11-12 khi có tiếng nói.',
  },
  {
    id: 'master',
    title: 'Master Ấm dày & Mở rộng Stereo',
    subtitle: 'Fair Comp · Exciter · Edison EX1 · Xtec EQ1',
    prompt:
      'Tinh chỉnh chuỗi Mastering Insert trên Main L/R với bộ plugin X32 Compact: nạp X32 Fair Comp vào FX5 nén mượt bus, X32 Stereo Exciter vào FX7 tăng hài âm tinh tế, X32 Edison EX1 vào FX8 mở rộng trường âm stereo và kích hoạt Dual Xtec EQ1.',
  },
  {
    id: 'audit',
    title: 'Kiểm tra lỗi Gain Stage & Routing',
    subtitle: 'Rà soát toàn bộ 32 kênh · FX1–FX8 · Clipping',
    prompt:
      'Hãy audit toàn bộ trạng thái các kênh đang hoạt động, Gain Stage, Mute/Solo bất thường, HPF bị bỏ quên, cân bằng 8 khe FX1–FX8 và các đỉnh hú RTA hiện tại. Nếu phát hiện điểm chưa tối ưu hãy sửa trực tiếp giúp tôi.',
  },
  {
    id: 'lan_sync',
    title: 'Dò LAN/Wi-Fi & Đồng bộ Mixer OSC',
    subtitle: 'Kiểm tra mạng máy tính · Probe X32 · Sync 32CH',
    prompt:
      'Hãy kiểm tra trạng thái kết nối mạng Wi-Fi/LAN của máy tính trong networkStatus, dò tìm kết nối OSC tới bàn mixer X32/XR qua địa chỉ IP LAN hiện tại và đồng bộ toàn bộ mức Fader/Mute/Pan từ console lên phần cứng.',
  },
];

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export const AiAgentView: React.FC<AiAgentViewProps> = ({
  selectedChannel,
  fxRack,
  geq,
  bpm,
  autoFbeActive,
  autoDucking,
  messages,
  isRunning,
  thinkingLevel,
  autoApply,
  canUndoAi,
  aiPermissions,
  networkStatus,
  onChangeThinkingLevel,
  onChangeAutoApply,
  onToggleAiPermission,
  onGrantAllAiNetworkPerms,
  onRefreshNetwork,
  onSyncAllOsc,
  onSendPrompt,
  onApplyLocalMacro,
  onApplyActions,
  onInspectTarget,
  onUndoAiMix,
  onClearMessages,
  getLiveTelemetry,
  registerTick,
}) => {
  const [inputText, setInputText] = useState('');
  const [expandedThoughts, setExpandedThoughts] = useState<Record<string, boolean>>({});
  const [listeningVoice, setListeningVoice] = useState(false);
  const [aiServerState, setAiServerState] = useState<'checking' | 'ready' | 'missing_key' | 'offline'>('checking');
  const [liveMeterView, setLiveMeterView] = useState<{
    peakLDb: number;
    peakRDb: number;
    corr: number;
    topPeakHz: number | null;
    topPeakDb: number | null;
  }>({
    peakLDb: -24,
    peakRDb: -24,
    corr: 0.98,
    topPeakHz: null,
    topPeakDb: null,
  });

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const recRef = useRef<SpeechRecLike | null>(null);
  const lastMeterUpdateRef = useRef<number>(0);

  const SpeechRecCtor =
    typeof window !== 'undefined'
      ? (
          window as unknown as {
            SpeechRecognition?: new () => SpeechRecLike;
            webkitSpeechRecognition?: new () => SpeechRecLike;
          }
        ).SpeechRecognition ||
        (
          window as unknown as {
            webkitSpeechRecognition?: new () => SpeechRecLike;
          }
        ).webkitSpeechRecognition
      : undefined;

  useEffect(() => {
    registerTick((info) => {
      const now = performance.now();
      if (now - lastMeterUpdateRef.current < 160) return;
      lastMeterUpdateRef.current = now;
      const snap = getLiveTelemetry();
      const top = snap.topRtaPeaks[0];
      setLiveMeterView({
        peakLDb: snap.mainPeakLDb,
        peakRDb: snap.mainPeakRDb,
        corr: info.phaseCorr ?? snap.phaseCorrelation,
        topPeakHz: top ? top.freqHz : null,
        topPeakDb: top ? top.db : null,
      });
    });
    return () => registerTick(null);
  }, [registerTick, getLiveTelemetry]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages, isRunning]);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
      setAiServerState('offline');
      return;
    }
    let cancelled = false;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('offline'))))
      .then((data: { ok?: boolean; hasGeminiKey?: boolean }) => {
        if (cancelled) return;
        setAiServerState(data?.hasGeminiKey ? 'ready' : 'missing_key');
      })
      .catch(() => {
        if (!cancelled) setAiServerState('offline');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      try {
        recRef.current?.stop();
      } catch {
        // ignore cleanup error
      }
    };
  }, []);

  const activeFxCount = ([1, 2, 3, 4, 5, 6, 7, 8] as const).filter(
    (id) => fxRack.slots[id]?.power,
  ).length;

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || isRunning) return;
    setInputText('');
    onSendPrompt(trimmed);
  };

  const handleToggleVoice = () => {
    if (!SpeechRecCtor) return;
    if (listeningVoice) {
      recRef.current?.stop();
      setListeningVoice(false);
      return;
    }
    const rec = new SpeechRecCtor();
    rec.lang = 'vi-VN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setInputText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListeningVoice(false);
    rec.onend = () => setListeningVoice(false);
    recRef.current = rec;
    setListeningVoice(true);
    rec.start();
  };

  return (
    <div className="flex-1 min-h-0 flex gap-2 overflow-hidden text-slate-100">
      {/* LEFT TELEMETRY & QUICK MISSIONS SIDEBAR */}
      <aside className="w-[290px] xl:w-[320px] shrink-0 flex flex-col gap-2 min-h-0 overflow-y-auto pr-0.5">
        {/* Live Telemetry Summary */}
        <section className="bg-[#0b111e] border border-slate-800 rounded p-2.5 flex flex-col gap-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-bold tracking-tight text-slate-100 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
              <span>Telemetry Bàn Mixer</span>
            </h3>
            <span className="text-[9.5px] font-mono-tech text-slate-400 tabular-nums">
              {bpm} BPM · FX {activeFxCount}/8
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono-tech">
            <div className="bg-[#060911] border border-slate-800/80 rounded px-2 py-1.5">
              <div className="text-[9px] text-slate-400">Main L/R Peak</div>
              <div className="text-emerald-300 font-bold tabular-nums">
                {liveMeterView.peakLDb.toFixed(1)} / {liveMeterView.peakRDb.toFixed(1)} dB
              </div>
            </div>
            <div className="bg-[#060911] border border-slate-800/80 rounded px-2 py-1.5">
              <div className="text-[9px] text-slate-400">Phase · GEQ</div>
              <div className="text-sky-300 font-bold tabular-nums">
                {liveMeterView.corr >= 0 ? '+' : ''}
                {liveMeterView.corr.toFixed(2)} · {geq.active ? 'ON' : 'OFF'}
              </div>
            </div>
            <div className="bg-[#060911] border border-slate-800/80 rounded px-2 py-1.5">
              <div className="text-[9px] text-slate-400">Đang chọn</div>
              <div className="text-amber-300 font-bold truncate tabular-nums">
                {selectedChannel.code} {selectedChannel.name} ({Math.round(selectedChannel.fader)}%)
              </div>
            </div>
            <div className="bg-[#060911] border border-slate-800/80 rounded px-2 py-1.5">
              <div className="text-[9px] text-slate-400">Đỉnh RTA · FBE</div>
              <div className="text-rose-300 font-bold truncate tabular-nums">
                {liveMeterView.topPeakHz
                  ? `${Math.round(liveMeterView.topPeakHz)}Hz (${liveMeterView.topPeakDb}dB)`
                  : 'Ổn định'}{' '}
                · {autoFbeActive ? 'FBE ON' : 'FBE OFF'}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[9.5px] text-slate-400 border-t border-slate-800/80 pt-1.5">
            <span>
              HPF: {selectedChannel.hpfOn ? `${selectedChannel.hpfFreq}Hz` : 'OFF'} · Comp:{' '}
              {selectedChannel.compOn ? `${selectedChannel.compThr}dB` : 'OFF'} · Duck:{' '}
              {autoDucking ? 'ON' : 'OFF'}
            </span>
          </div>
        </section>

        {/* Network Connectivity & Direct AI Permissions Panel */}
        <section className="bg-[#0b111e] border border-slate-800 rounded p-2.5 flex flex-col gap-2 shrink-0">
          <div className="flex items-center justify-between gap-1.5">
            <h3 className="text-[11px] font-bold text-slate-100 flex items-center gap-1.5">
              {networkStatus.browserOnline ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-rose-400" aria-hidden="true" />
              )}
              <span>Quyền AI qua Wi-Fi / LAN</span>
            </h3>
            <button
              type="button"
              onClick={onRefreshNetwork}
              title="Làm mới trạng thái mạng Wi-Fi / LAN & máy chủ AI"
              className="px-1.5 py-0.5 rounded bg-[#060911] border border-slate-700 hover:border-cyan-500 text-[9px] font-bold text-sky-300 flex items-center gap-1"
            >
              <RefreshCw className="w-2.5 h-2.5" aria-hidden="true" />
              <span>Quét</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 text-[9px] font-mono-tech">
            <div className="bg-[#060911] border border-slate-800/80 rounded px-2 py-1">
              <div className="text-slate-400">Mạng máy tính</div>
              <div className={`font-bold truncate ${networkStatus.browserOnline ? 'text-emerald-300' : 'text-rose-300'}`}>
                {networkStatus.browserOnline
                  ? `ONLINE (${networkStatus.connectionKind.toUpperCase()})`
                  : 'OFFLINE'}
              </div>
            </div>
            <div className="bg-[#060911] border border-slate-800/80 rounded px-2 py-1">
              <div className="text-slate-400">Mixer OSC Link</div>
              <div
                className={`font-bold truncate ${
                  networkStatus.lanOscConnected || networkStatus.wifiOscConnected
                    ? 'text-cyan-300'
                    : 'text-slate-400'
                }`}
              >
                {networkStatus.lanOscConnected
                  ? `LAN ${networkStatus.lanIp}`
                  : networkStatus.wifiOscConnected
                    ? 'WI-FI WS ON'
                    : 'Chưa nối OSC'}
              </div>
            </div>
          </div>

          {networkStatus.localInterfaces.length > 0 && (
            <div className="text-[9px] font-mono-tech text-slate-400 bg-[#060911] border border-slate-800/70 rounded px-2 py-1 truncate">
              Card mạng: {networkStatus.localInterfaces.map((i) => `${i.name}:${i.address}`).join(' · ')}
            </div>
          )}

          <div className="flex flex-col gap-1 text-[9.5px]">
            {(
              [
                ['autoDirectOnOnline', 'Tự cấp quyền trực tiếp khi có Wi-Fi/LAN'],
                ['allowConsoleDirectWrite', 'Ghi thẳng lệnh DSP / 32CH / FX'],
                ['allowOscLanWifiBridge', 'Điều khiển & Đồng bộ OSC qua LAN/Wi-Fi'],
                ['allowWebSearchGrounding', 'Tra cứu thông số thiết bị qua Web'],
              ] as [keyof AiNetworkPermissions, string][]
            ).map(([permKey, label]) => {
              const enabled = aiPermissions[permKey];
              return (
                <button
                  key={permKey}
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() => onToggleAiPermission(permKey)}
                  className={`w-full px-2 py-1 rounded border flex items-center justify-between gap-2 text-left transition-colors ${
                    enabled
                      ? 'bg-[#0c1a2a] border-emerald-500/45 text-slate-100'
                      : 'bg-[#060911] border-slate-800 text-slate-400'
                  }`}
                >
                  <span className="truncate font-medium">{label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded text-[8.5px] font-extrabold shrink-0 ${
                      enabled ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {enabled ? 'CẤP QUYỀN' : 'KHÓA'}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex gap-1.5">
            {(!aiPermissions.allowConsoleDirectWrite ||
              !aiPermissions.allowOscLanWifiBridge ||
              !aiPermissions.allowWebSearchGrounding ||
              !autoApply) && (
              <button
                type="button"
                onClick={onGrantAllAiNetworkPerms}
                className="flex-1 py-1.5 px-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[9.5px] font-extrabold flex items-center justify-center gap-1"
              >
                <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                <span>Cấp toàn quyền</span>
              </button>
            )}
            <button
              type="button"
              onClick={onSyncAllOsc}
              disabled={!aiPermissions.allowOscLanWifiBridge}
              title="Đẩy toàn bộ trạng thái Fader/Mute/Pan xuống mixer qua LAN/Wi-Fi OSC"
              className="flex-1 py-1.5 px-2 rounded border border-sky-500/50 bg-[#0d1d2f] hover:bg-[#132942] disabled:opacity-40 text-sky-200 text-[9.5px] font-bold flex items-center justify-center gap-1"
            >
              <Network className="w-3 h-3" aria-hidden="true" />
              <span>Đồng bộ OSC</span>
            </button>
          </div>
        </section>

        {/* Agent Execution Controls */}
        <section className="bg-[#0b111e] border border-slate-800 rounded p-2.5 flex flex-col gap-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-bold text-slate-200">Mức suy luận</span>
            <div className="flex items-center gap-0.5 bg-[#060911] border border-slate-800 rounded p-0.5">
              {(['low', 'medium', 'high'] as AiThinkingLevel[]).map((lvl) => {
                const act = thinkingLevel === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => onChangeThinkingLevel(lvl)}
                    className={`px-2 py-0.5 rounded text-[9px] font-bold whitespace-nowrap transition-colors ${
                      act
                        ? 'bg-cyan-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {lvl === 'low' ? 'Nhanh' : lvl === 'medium' ? 'Chuẩn' : 'Sâu'}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-bold text-slate-200">Chế độ thực thi</span>
            <div className="flex items-center gap-0.5 bg-[#060911] border border-slate-800 rounded p-0.5">
              <button
                type="button"
                onClick={() => onChangeAutoApply(true)}
                className={`px-2 py-0.5 rounded text-[9px] font-bold whitespace-nowrap transition-colors ${
                  autoApply
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Tự động chỉnh
              </button>
              <button
                type="button"
                onClick={() => onChangeAutoApply(false)}
                className={`px-2 py-0.5 rounded text-[9px] font-bold whitespace-nowrap transition-colors ${
                  !autoApply
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Duyệt trước
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={!canUndoAi || isRunning}
            onClick={onUndoAiMix}
            className={`w-full py-1.5 px-3 rounded border text-[10px] font-bold flex items-center justify-center gap-1.5 transition-colors ${
              canUndoAi && !isRunning
                ? 'bg-[#131c2e] border-amber-500/50 text-amber-200 hover:bg-[#19253c]'
                : 'bg-[#080c15] border-slate-800 text-slate-500 cursor-not-allowed'
            }`}
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Hoàn tác lần chỉnh AI gần nhất</span>
          </button>
        </section>

        {/* Quick 1-Click Sound Engineer Missions */}
        <section className="bg-[#0b111e] border border-slate-800 rounded p-2.5 flex flex-col gap-1.5 flex-1 min-h-0">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-bold text-slate-100 flex items-center gap-1.5">
              <Wand2 className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              <span>Tác vụ Soundcheck AI</span>
            </h3>
          </div>
          <div className="flex flex-col gap-1.5 overflow-y-auto pr-0.5">
            {QUICK_MISSIONS.map((m) => (
              <button
                key={m.id}
                type="button"
                disabled={isRunning}
                onClick={() => onSendPrompt(m.prompt)}
                className="text-left bg-[#060911] hover:bg-[#11192b] border border-slate-800 hover:border-cyan-500/50 rounded px-2.5 py-2 transition-colors disabled:opacity-50"
              >
                <div className="text-[10.5px] font-bold text-slate-100 leading-tight">
                  {m.title}
                </div>
                <div className="text-[9px] text-slate-400 mt-0.5 truncate">
                  {m.subtitle}
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Local Offline DSP Console Macros */}
        <section className="bg-[#0b111e] border border-slate-800 rounded p-2.5 flex flex-col gap-1.5 shrink-0">
          <h3 className="text-[10.5px] font-bold text-slate-200 flex items-center justify-between gap-2">
            <span>Cấu hình nhanh cục bộ (Offline DSP)</span>
          </h3>
          <div className="grid grid-cols-2 gap-1">
            {Object.entries(SHOW_MACRO_PRESETS).map(([key, item]) => (
              <button
                key={key}
                type="button"
                disabled={isRunning}
                onClick={() => onApplyLocalMacro(key)}
                title={item.title}
                className="text-left bg-[#060911] hover:bg-[#131f35] border border-slate-800 hover:border-emerald-500/50 rounded px-2 py-1.5 text-[9.5px] font-semibold text-slate-200 truncate transition-colors disabled:opacity-50"
              >
                {item.title}
              </button>
            ))}
          </div>
        </section>
      </aside>

      {/* RIGHT CONVERSATIONAL AI SOUND ENGINEER WORKSPACE */}
      <div className="flex-1 min-w-0 bg-[#0b111e] border border-slate-800 rounded flex flex-col overflow-hidden">
        {/* Top Workspace Bar */}
        <header className="px-3 py-2 border-b border-slate-800 bg-[#080d18] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Bot className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
            <h2 className="text-[12px] font-bold text-slate-100 truncate">
              Trợ lý Kỹ sư Âm thanh AI
            </h2>
            <span
              className={`px-1.5 py-0.5 rounded border text-[9px] font-extrabold whitespace-nowrap flex items-center gap-1 ${
                networkStatus.browserOnline
                  ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-300'
                  : 'bg-rose-950/60 border-rose-500/50 text-rose-300'
              }`}
            >
              <Globe className="w-2.5 h-2.5" aria-hidden="true" />
              <span>
                {networkStatus.browserOnline
                  ? autoApply && aiPermissions.allowConsoleDirectWrite
                    ? 'WI-FI / LAN · TRỰC TIẾP'
                    : 'WI-FI / LAN ONLINE'
                  : 'OFFLINE'}
              </span>
            </span>
          </div>
          <button
            type="button"
            disabled={messages.length === 0 || isRunning}
            onClick={onClearMessages}
            className="px-2.5 py-1 rounded border border-slate-700 text-[10px] font-semibold text-slate-300 hover:text-white hover:border-slate-500 disabled:opacity-40 flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            <span>Xóa hội thoại</span>
          </button>
        </header>

        {/* Scrollable Message Stream */}
        <div
          ref={chatScrollRef}
          className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-3"
        >
          {messages.length === 0 && !isRunning ? (
            <div className="m-auto max-w-xl w-full border border-slate-800 bg-[#060911] rounded p-5 flex flex-col gap-3">
              <div className="flex items-center gap-2 text-cyan-300">
                <Bot className="w-5 h-5" aria-hidden="true" />
                <h3 className="text-sm font-bold text-slate-100">
                  Kỹ sư Âm thanh AI sẵn sàng điều khiển bàn mixer
                </h3>
              </div>
              <p className="text-[11.5px] text-slate-300 leading-relaxed">
                Mô tả tình huống phòng hát, sân khấu hoặc sự cố âm thanh bằng tiếng Việt tự nhiên. AI Agent sẽ đọc đồng thời thông số RTA, mức Gain/Fader của 32 kênh, 8 khe X32 Compact FX và trực tiếp thực thi thao tác cân chỉnh lên bàn mixer.
              </p>
              {aiServerState === 'missing_key' && (
                <div className="border border-amber-500/40 bg-amber-950/25 rounded px-3 py-2 text-[10.5px] text-amber-200">
                  Máy chủ AI chưa có khóa GEMINI_API_KEY trong phần Settings &gt; Secrets. Bạn vẫn có thể sử dụng ngay nhóm Cấu hình nhanh cục bộ (Offline DSP) ở cột bên trái.
                </div>
              )}
              {aiServerState === 'offline' && (
                <div className="border border-slate-700 bg-[#0b111e] rounded px-3 py-2 text-[10.5px] text-slate-300">
                  Đang chạy ở chế độ cục bộ không kết nối máy chủ AI. Hãy dùng nhóm Cấu hình nhanh cục bộ (Offline DSP) bên trái để áp dụng preset 1 chạm.
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onSendPrompt(
                      'Giọng hát CH01 hơi bị đục dải trầm và thiếu độ bay. Hãy cắt bớt ù quanh 300Hz, nâng nhẹ Air và nạp X32 Vintage Reverb 2.6s vào FX1.',
                    )
                  }
                  className="text-left p-2.5 rounded border border-slate-800 bg-[#0b111e] hover:border-cyan-500/60 text-[10.5px] text-slate-200 transition-colors"
                >
                  “Giọng CH01 hơi đục trầm và thiếu độ bay, hãy dọn EQ & tăng Reverb FX1”
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSendPrompt(
                      'Bật chuỗi Mastering X32 Compact cho Main L/R: Fair Comp ở FX5, Stereo Exciter ở FX7 và mở rộng Stereo bằng Edison EX1 ở FX8.',
                    )
                  }
                  className="text-left p-2.5 rounded border border-slate-800 bg-[#0b111e] hover:border-cyan-500/60 text-[10.5px] text-slate-200 transition-colors"
                >
                  “Bật Fair Comp + Exciter + Edison EX1 Mastering cho Main L/R”
                </button>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[82%] bg-[#132238] border border-cyan-500/30 rounded px-3 py-2">
                      <div className="text-[9.5px] text-cyan-300/80 mb-0.5 font-mono-tech tabular-nums">
                        Bạn · {msg.ts}
                      </div>
                      <div className="text-[11.5px] text-slate-100 whitespace-pre-wrap leading-relaxed">
                        {msg.text}
                      </div>
                    </div>
                  </div>
                );
              }

              if (msg.role === 'error') {
                return (
                  <div
                    key={msg.id}
                    className="bg-rose-950/40 border border-rose-500/50 rounded px-3 py-2.5 text-[11px] text-rose-200"
                  >
                    <div className="font-bold text-rose-300 mb-0.5">
                      Không thể kết nối AI Agent · {msg.ts}
                    </div>
                    <div>{msg.text}</div>
                  </div>
                );
              }

              const hasActions = Boolean(msg.actions && msg.actions.length > 0);
              const showThought = Boolean(expandedThoughts[msg.id]);

              return (
                <div
                  key={msg.id}
                  className="bg-[#060911] border border-slate-800 rounded px-3 py-2.5 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2 text-[9.5px] text-slate-400 font-mono-tech tabular-nums">
                    <span className="font-bold text-cyan-300">
                      AI Sound Engineer · {msg.ts}
                      {msg.toolNames && msg.toolNames.length > 0
                        ? ` · ${msg.toolNames.length} công cụ`
                        : ''}
                    </span>
                    {msg.thinkingSummary && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedThoughts((prev) => ({
                            ...prev,
                            [msg.id]: !prev[msg.id],
                          }))
                        }
                        className="text-sky-400 hover:underline font-sans font-semibold"
                      >
                        {showThought ? 'Ẩn suy luận' : 'Xem suy luận kỹ thuật'}
                      </button>
                    )}
                  </div>

                  {showThought && msg.thinkingSummary && (
                    <div className="bg-[#0b111e] border border-slate-800 rounded p-2 text-[10px] text-slate-400 whitespace-pre-wrap leading-relaxed font-mono-tech">
                      {msg.thinkingSummary}
                    </div>
                  )}

                  <div className="text-[11.5px] text-slate-100 whitespace-pre-wrap leading-relaxed">
                    {msg.text}
                  </div>

                  {hasActions && msg.actions && (
                    <div className="border-t border-slate-800 pt-2 flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-bold text-amber-300">
                          Lệnh điều khiển bàn mixer ({msg.actions.length})
                        </span>
                        {msg.applied ? (
                          <span className="text-[10px] font-bold text-emerald-400 flex items-center gap-1">
                            <Check className="w-3 h-3" aria-hidden="true" />
                            <span>Đã áp dụng lên bàn mixer</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onApplyActions(msg.id, msg.actions!)}
                            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold flex items-center gap-1"
                          >
                            <Play className="w-3 h-3" aria-hidden="true" />
                            <span>Áp dụng toàn bộ</span>
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                        {msg.actions.map((act) => (
                          <div
                            key={act.id}
                            className="bg-[#0b111e] border border-slate-800/90 rounded px-2.5 py-1.5 text-[10px] flex items-center justify-between gap-2"
                          >
                            <span className="text-slate-200 truncate font-medium">
                              {act.label}
                            </span>
                            <button
                              type="button"
                              onClick={() => onInspectTarget(act.target)}
                              title={`Chuyển tới kiểm tra ${act.target}`}
                              className="text-[9px] font-mono-tech text-cyan-400 hover:text-cyan-200 hover:underline shrink-0 tabular-nums cursor-pointer"
                            >
                              {act.target}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {isRunning && (
            <div className="bg-[#060911] border border-cyan-500/40 rounded px-3 py-3 flex flex-col gap-2">
              <div className="text-[10.5px] font-bold text-cyan-300">
                AI Agent đang phân tích telemetry bàn mixer & thực thi công cụ DSP...
              </div>
              <div className="h-2.5 w-3/4 bg-slate-800 rounded animate-pulse" />
              <div className="h-2.5 w-1/2 bg-slate-800 rounded animate-pulse" />
            </div>
          )}
        </div>

        {/* Bottom Prompt Composer */}
        <form
          onSubmit={handleSubmit}
          className="p-2.5 border-t border-slate-800 bg-[#080d18] flex items-end gap-2 shrink-0"
        >
          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            rows={2}
            disabled={isRunning}
            placeholder="Nhập yêu cầu cho Kỹ sư AI (ví dụ: Cắt ù CH01, nâng Reverb Bolero 2.8s, hoặc chống hú dải 3kHz)..."
            className="flex-1 min-w-0 bg-[#05080f] border border-slate-700 focus:border-cyan-500 focus:outline-none rounded px-2.5 py-1.5 text-[11.5px] text-slate-100 placeholder:text-slate-500 resize-none"
          />
          {SpeechRecCtor && (
            <button
              type="button"
              onClick={handleToggleVoice}
              disabled={isRunning}
              title={listeningVoice ? 'Dừng nhận diện giọng nói' : 'Ra lệnh bằng giọng nói'}
              aria-label={listeningVoice ? 'Dừng micro' : 'Ra lệnh giọng nói'}
              className={`px-3 py-2 rounded border text-[11px] font-bold flex items-center gap-1 shrink-0 transition-colors ${
                listeningVoice
                  ? 'bg-rose-600 border-rose-400 text-white'
                  : 'bg-[#101827] border-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              {listeningVoice ? (
                <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Mic className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{listeningVoice ? 'Đang nghe' : 'Mic'}</span>
            </button>
          )}
          <button
            type="submit"
            disabled={!inputText.trim() || isRunning}
            className="px-4 py-2 rounded bg-cyan-600 hover:bg-cyan-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Gửi lệnh AI</span>
          </button>
        </form>
      </div>
    </div>
  );
};
