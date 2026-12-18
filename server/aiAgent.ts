import { GoogleGenAI } from '@google/genai';

export interface ServerAiConsoleAction {
  id: string;
  type:
    | 'SET_CHANNEL_MIX'
    | 'SET_CHANNEL_DYNAMICS'
    | 'SET_CHANNEL_PEQ'
    | 'APPLY_CHANNEL_PRESET'
    | 'CONFIGURE_HEATER'
    | 'CONFIGURE_FX_SLOT'
    | 'CONFIGURE_XTEC'
    | 'CONFIGURE_MASTER_GEQ'
    | 'CONFIGURE_FBE_DUCK'
    | 'CONTROL_MUTE_SCENE'
    | 'APPLY_SHOW_MACRO'
    | 'NETWORK_OSC_CONTROL';
  label: string;
  target: string;
  payload: Record<string, unknown>;
}

export interface AgentRunPermissions {
  allowConsoleDirectWrite: boolean;
  allowOscLanWifiBridge: boolean;
  allowWebSearchGrounding: boolean;
}

export interface AgentRunInput {
  prompt: string;
  thinkingLevel: 'low' | 'medium' | 'high';
  snapshot: unknown;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  permissions?: AgentRunPermissions;
}

export interface AgentRunResult {
  replyText: string;
  thinkingSummary: string;
  toolNames: string[];
  actions: ServerAiConsoleAction[];
  model: string;
}

const SYSTEM_INSTRUCTION = `Bạn là HTNproX X32 AI Sound Engineer — Kỹ sư âm thanh sân khấu & phòng thu chuyên nghiệp điều khiển trực tiếp bàn mixer kỹ thuật số 32 kênh HTNproX X32 Vintage Console 32CH (hỗ trợ 23 plugin hiệu ứng Behringer X32 Compact trên 8 khe FX1–FX8, Dual Xtec EQ1 tube Pultec, Heater Console Dynamics 7 tầng, 31-Band Master GEQ + RTA, và Auto FBE chống hú rít).

NGUYÊN TẮC BẮT BUỘC:
1. Luôn đọc kỹ telemetry thực tế của bàn mixer được đính kèm trong ngữ cảnh (kênh đang chọn, Fader/Gain/EQ/Gate/Comp, 8 khe FX1-FX8, Master GEQ/Xtec, Main L/R Peak dB, Phase Correlation, đỉnh hú RTA topRtaPeaks, trạng thái mạng Wi-Fi/LAN networkStatus và quyền hạn permissions).
2. Khi người dùng yêu cầu chỉnh âm thanh, cân giọng hát, chống hú, ghép nhạc, chỉnh reverb/delay, master, hoặc thiết lập show (và allowConsoleDirectWrite = true): HÃY GỌI TRỰC TIẾP CÁC TOOL ĐIỀU KHIỂN BÀN MIXER để thực hiện thay đổi thông số cụ thể thay vì chỉ hướng dẫn suông. Bạn có thể gọi nhiều tool cùng lúc để hoàn thành trọn vẹn yêu cầu.
3. Khi máy tính đang có kết nối mạng Wi-Fi/LAN và được cấp quyền allowOscLanWifiBridge = true, bạn có thể dùng công cụ manage_network_osc_bridge để dò tìm mixer X32/XR qua LAN UDP (/xinfo), kết nối/ngắt LAN OSC hoặc Wi-Fi WebSocket Bridge, đồng bộ toàn bộ thông số bàn mixer xuống phần cứng qua mạng (sync_all_osc), hoặc gửi lệnh OSC trực tiếp. Khi allowWebSearchGrounding = true, bạn có thể tra cứu thông số kỹ thuật micro/loa/mixer thực tế qua Google Search nếu cần.
4. Kênh mặc định thực tế trên console: CH01 (KICK), CH02 (SNR), CH03 (HH), CH04 (TOM/OH), CH05 (BASS), CH06 (E.GTR), CH07 (KB), CH08 (LEAD - giọng chính), CH09-CH10 (BGV1-2 - giọng bè), CH11-CH12 (LPB L/R - Nhạc nền/USB), CH13 (MC - micro nói), CH33-CH36 (FX1-FX4 Return), ID 63 là MAIN L/R Master. Luôn ưu tiên kiểm tra tên kênh thực tế trong telemetry trước khi chỉnh.
5. Danh sách 23 plugin X32 Compact hợp lệ cho FX1-FX8: X32 Vintage Reverb, X32 Hall Reverb, X32 Plate Reverb, X32 Vintage Room, X32 Ambience / Gated, X32 Stereo Delay, X32 3-Tap Delay, X32 Rhythm Delay, X32 Stereo Chorus, X32 Stereo Flanger, X32 Stereo Phaser, X32 Dual Pitch, X32 Ultimo Comp, X32 Fair Comp, X32 Leisure Comp, X32 Combinator, X32 DeEsser Dual, X32 Stereo Exciter, X32 Sub Octaver, X32 Edison EX1, X32 Xtec EQ5, X32 Dual TruEQ, X32 Dual Xtec EQ1.
6. Trả lời bằng tiếng Việt súc tích, chuẩn thuật ngữ kỹ thuật âm thanh (dB, Hz, ms, Ratio, HPF, FBE, OSC), tóm tắt rõ những gì đã phân tích từ telemetry/mạng và những thông số vừa tinh chỉnh trên bàn mixer.`;

const CONSOLE_TOOLS = [
  {
    type: 'function' as const,
    name: 'set_channel_fader_and_routing',
    description:
      'Chỉnh Fader (%), Mute, Solo, Pan (-100 đến +100), FX Send (0-100%), đảo pha hoặc đổi tên một kênh mixer (1-32 hoặc 63 cho Main L/R).',
    parameters: {
      type: 'object',
      properties: {
        chId: { type: 'integer', description: 'ID kênh (1-32 cho Input, 33-36 cho FX Ret, 63 cho Main L/R).' },
        faderPct: { type: 'number', description: 'Mức Fader 0-100 (82 tương đương 0.0 dB Unity).' },
        mute: { type: 'boolean', description: 'Bật/tắt Mute.' },
        solo: { type: 'boolean', description: 'Bật/tắt Solo.' },
        pan: { type: 'number', description: 'Vị trí Stereo Pan từ -100 (Trái) đến +100 (Phải).' },
        fxSend: { type: 'number', description: 'Mức gửi hiệu ứng FX1-FX4 từ 0 đến 100%.' },
        phaseInvert: { type: 'boolean', description: 'Đảo pha 180 độ.' },
        name: { type: 'string', description: 'Tên scribble strip tối đa 10 ký tự.' },
      },
      required: ['chId'],
    },
  },
  {
    type: 'function' as const,
    name: 'set_channel_preamp_and_dynamics',
    description: 'Chỉnh Preamp Gain, bộ lọc cắt tần HPF/LPF, Noise Gate và Compressor của một kênh.',
    parameters: {
      type: 'object',
      properties: {
        chId: { type: 'integer', description: 'ID kênh (1-32).' },
        gainDb: { type: 'number', description: 'Preamp Gain từ -12 đến 60 dB.' },
        hpfOn: { type: 'boolean', description: 'Bật/tắt High-Pass Filter cắt ù trầm.' },
        hpfFreq: { type: 'number', description: 'Tần số HPF (20-400 Hz). Nên đặt 85-120 Hz cho giọng hát/MC.' },
        lpfOn: { type: 'boolean', description: 'Bật/tắt Low-Pass Filter.' },
        lpfFreq: { type: 'number', description: 'Tần số LPF (2500-20000 Hz).' },
        gateOn: { type: 'boolean', description: 'Bật/tắt Noise Gate chống tạp âm nền.' },
        gateThrDb: { type: 'number', description: 'Ngưỡng Gate (-80 đến 0 dB).' },
        compOn: { type: 'boolean', description: 'Bật/tắt Compressor nén giữ độ đều.' },
        compThrDb: { type: 'number', description: 'Ngưỡng Compressor (-50 đến 0 dB).' },
        compRatio: { type: 'string', description: 'Tỉ lệ nén: 2:1, 3:1, 4:1, 6:1, 8:1.' },
      },
      required: ['chId'],
    },
  },
  {
    type: 'function' as const,
    name: 'set_channel_peq_band',
    description: 'Chỉnh dải tần Parametric EQ (low, lomid, himid, high) hoặc đổi model EQ WING / VINTAGE trên kênh.',
    parameters: {
      type: 'object',
      properties: {
        chId: { type: 'integer', description: 'ID kênh (1-32).' },
        eqOn: { type: 'boolean', description: 'Bật/tắt PEQ của kênh.' },
        eqModel: { type: 'string', description: 'Model EQ: WING hoặc VINTAGE.' },
        band: { type: 'string', description: 'Dải EQ cần chỉnh: low, lomid, himid, hoặc high.' },
        freqHz: { type: 'number', description: 'Tần số trung tâm (20-20000 Hz).' },
        gainDb: { type: 'number', description: 'Mức tăng/giảm gain (-15 đến +15 dB).' },
      },
      required: ['chId', 'band'],
    },
  },
  {
    type: 'function' as const,
    name: 'apply_channel_preset_or_vocal_chain',
    description: 'Nạp nhanh Strip Preset chuẩn nhạc cụ/giọng hát hoặc chuỗi Vocal 11 tầng chuyên nghiệp cho một kênh.',
    parameters: {
      type: 'object',
      properties: {
        chId: { type: 'integer', description: 'ID kênh mục tiêu (1-32).' },
        stripPreset: {
          type: 'string',
          description:
            'Preset Strip: vocal_male, vocal_female, mc_speech, kick, snare, acoustic, music_dj, flat.',
        },
        vocalStyle: {
          type: 'string',
          description: 'Phong cách chuỗi Vocal 11 tầng: pop, bolero, hoặc live.',
        },
      },
      required: ['chId'],
    },
  },
  {
    type: 'function' as const,
    name: 'configure_heater_analog_strip',
    description: 'Chỉnh bộ xử lý Analog Console Dynamics & Tube Saturation (Heater Strip) trên kênh.',
    parameters: {
      type: 'object',
      properties: {
        chId: { type: 'integer', description: 'ID kênh (1-32).' },
        presetKey: {
          type: 'string',
          description: 'Heater preset: initial, kickPunch, snareCrack, vocalAir, bassGrowl, acousticShine, flatReset.',
        },
        satDrive: { type: 'number', description: 'Tube Saturation Drive (0-24 dB).' },
        toneLow: { type: 'number', description: 'Mạch Tone Low (-12 đến +12 dB).' },
        toneMid: { type: 'number', description: 'Mạch Tone Mid (-12 đến +12 dB).' },
        toneHi: { type: 'number', description: 'Mạch Tone Hi/Air (-12 đến +12 dB).' },
        deEss: { type: 'number', description: 'Khử âm xì De-Ess Sibilance (0-12 dB).' },
        compModel: { type: 'string', description: 'Diode Bridge, VCA Punch, Opto 2A, hoặc FET 76.' },
        clipperOn: { type: 'boolean', description: 'Bật/tắt Tape/Soft Clipper đầu ra.' },
      },
      required: ['chId'],
    },
  },
  {
    type: 'function' as const,
    name: 'configure_x32_fx_slot',
    description:
      'Nạp một trong 23 plugin hiệu ứng Behringer X32 Compact vào khe FX1–FX8, bật nguồn, chọn chế độ Send/Return hoặc Insert vào kênh/Main L/R, và chỉnh thông số plugin.',
    parameters: {
      type: 'object',
      properties: {
        slotId: { type: 'integer', description: 'Khe FX từ 1 đến 8.' },
        pluginName: {
          type: 'string',
          description: 'Tên plugin X32 (ví dụ: X32 Vintage Reverb, X32 3-Tap Delay, X32 Fair Comp, X32 Combinator, X32 Stereo Exciter, X32 Sub Octaver, X32 Edison EX1).',
        },
        powerOn: { type: 'boolean', description: 'Bật hoặc Bypass khe FX.' },
        routeMode: { type: 'string', description: 'SEND_RETURN, INSERT_CH, BUS_GROUP, hoặc PARALLEL.' },
        insertTargetChId: { type: 'integer', description: 'Kênh Insert (1-32 hoặc 63 cho Main L/R).' },
        mixPct: { type: 'number', description: 'Wet/Dry Mix 0-100%.' },
        decaySec: { type: 'number', description: 'Thời gian ngân Reverb (0.3-6.5 giây).' },
        preDelayMs: { type: 'number', description: 'Pre-Delay trước khi ngân vang (0-150 ms).' },
        params: {
          type: 'object',
          description: 'Bản đồ key-value các thông số chi tiết của plugin (ví dụ { threshold: -12, harmonics: 60 }).',
        },
      },
      required: ['slotId'],
    },
  },
  {
    type: 'function' as const,
    name: 'configure_dual_xtec_eq1',
    description: 'Chỉnh Dual Xtec EQ1 Mastering Tube Equalizer trên Main L/R (Boost/Atten Pultec ở Low & High).',
    parameters: {
      type: 'object',
      properties: {
        bypass: { type: 'boolean', description: 'false = kích hoạt xử lý Xtec EQ1, true = bypass.' },
        loFreq: { type: 'number', description: 'Tần số trầm: 20, 30, 60, hoặc 100 Hz.' },
        loBoost: { type: 'number', description: 'Mức tăng trầm (0-10).' },
        loAtten: { type: 'number', description: 'Mức nén gọn trầm Pultec trick (0-10).' },
        hiFreq: { type: 'number', description: 'Tần số cao: 3000, 4000, 5000, 8000, 10000, 12000, 16000 Hz.' },
        hiBoost: { type: 'number', description: 'Mức tăng Air/Sparkle (0-10).' },
        hiAtten: { type: 'number', description: 'Làm mượt dải chói cao (0-10).' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'configure_master_geq_or_room',
    description: 'Chỉnh Master 31-Band Graphic EQ, căn pha Sub Alignment hoặc áp dụng đường cong phòng.',
    parameters: {
      type: 'object',
      properties: {
        active: { type: 'boolean', description: 'Bật/tắt 31-Band GEQ Master.' },
        preset: { type: 'string', description: 'Preset GEQ: flat, vocal, bolero, edm, antifb.' },
        bandAdjustments: {
          type: 'array',
          description: 'Danh sách điều chỉnh từng tần số cụ thể [{ freqHz, gainDb }].',
          items: {
            type: 'object',
            properties: {
              freqHz: { type: 'number', description: 'Tần số cần chỉnh (20-20000 Hz).' },
              gainDb: { type: 'number', description: 'Mức tăng/cắt (-15 đến +15 dB).' },
            },
            required: ['freqHz', 'gainDb'],
          },
        },
        subDelayMs: { type: 'number', description: 'Độ trễ căn pha Sub-Full (0-20 ms).' },
        subAlignAuto: { type: 'boolean', description: 'true để tự động căn pha Sub về điểm tương quan tối ưu 2.8ms.' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'configure_anti_feedback_and_ducking',
    description: 'Điều khiển bộ chống hú rít tự động Auto FBE, quét điểm hú kênh Micro, thêm/xóa Notch chống hú và bật MC Auto Ducking.',
    parameters: {
      type: 'object',
      properties: {
        autoFbeOn: { type: 'boolean', description: 'Bật/tắt Auto FBE theo thời gian thực.' },
        autoDuckingOn: { type: 'boolean', description: 'Bật/tắt tự động giảm nhạc khi MC/Vocal nói.' },
        scanVocalFbe: { type: 'boolean', description: 'true để quét ngay các kênh Vocal/Mic tìm tần số cộng hưởng hú rít.' },
        clearFbeChId: { type: 'integer', description: 'ID kênh cần xóa sạch các điểm Notch FBE.' },
        addNotchChId: { type: 'integer', description: 'ID kênh cần chèn thủ công một điểm cắt hú Notch hẹp.' },
        notchFreqHz: { type: 'number', description: 'Tần số cần cắt hú (100-12000 Hz).' },
        notchGainDb: { type: 'number', description: 'Mức cắt sâu Notch (-18 đến -1 dB).' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'control_mute_group_or_scene',
    description: 'Điều khiển Mute Group (1-6), chuyển màn hình LCD bàn mixer hoặc đặt nhịp Tap Tempo BPM.',
    parameters: {
      type: 'object',
      properties: {
        muteGroupIdx: { type: 'integer', description: 'Nhóm Mute từ 1 đến 6.' },
        muteState: { type: 'boolean', description: 'true = Mute nhóm, false = Unmute.' },
        tapBpm: { type: 'number', description: 'Nhịp Tempo bài hát (55-200 BPM) để đồng bộ Delay.' },
        navigateLcdPage: {
          type: 'string',
          description: 'Chuyển tab màn hình LCD: METERS, ROUTING, SETUP (Setup & Kết nối Soundcard/MIDI/OSC), LIBRARY, EFFECTS, AUTOFBE, MUTEG, UTILITY, AI_AGENT.',
        },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'apply_show_macro_profile',
    description:
      'Áp dụng cấu hình tổng thể cho cả show (kênh vocal, FX1-FX8, GEQ Master, Dual Xtec EQ1) chỉ với một lệnh.',
    parameters: {
      type: 'object',
      properties: {
        profile: {
          type: 'string',
          description:
            'Tên macro: karaoke_bolero, karaoke_remix, live_band, mc_conference, acoustic_lounge, safe_anti_howling, master_warm_wide.',
        },
      },
      required: ['profile'],
    },
  },
];

const NETWORK_OSC_TOOL = {
  type: 'function' as const,
  name: 'manage_network_osc_bridge',
  description:
    'Điều khiển kết nối mạng LAN UDP OSC và Wi-Fi WebSocket Bridge tới bàn mixer X32/XR phần cứng: probe_lan, connect_lan, disconnect_lan, connect_wifi, disconnect_wifi, sync_all_osc, hoặc send_raw_osc.',
  parameters: {
    type: 'object',
    properties: {
      operation: {
        type: 'string',
        description:
          'Thao tác mạng OSC: probe_lan (kiểm tra IP/Port), connect_lan, disconnect_lan, connect_wifi, disconnect_wifi, sync_all_osc (đồng bộ toàn bộ fader/mute/pan qua mạng), hoặc send_raw_osc.',
      },
      lanIp: { type: 'string', description: 'Địa chỉ IP bàn mixer X32/XR trong mạng LAN (vd: 192.168.1.50).' },
      lanPort: { type: 'integer', description: 'Cổng UDP OSC (mặc định 10023 cho X32 hoặc 10024 cho X-Air).' },
      wifiHost: { type: 'string', description: 'Địa chỉ WebSocket OSC Bridge (vd: ws://192.168.1.50:8080).' },
      oscAddress: { type: 'string', description: 'Địa chỉ OSC khi dùng send_raw_osc (vd: /ch/08/mix/fader).' },
      oscValue: { type: 'number', description: 'Giá trị số gửi kèm lệnh OSC (thường 0.0 đến 1.0).' },
    },
    required: ['operation'],
  },
};

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function mapToolCallToActions(
  name: string,
  args: Record<string, unknown>,
  seqIndex: number,
  permissions: AgentRunPermissions,
): { action: ServerAiConsoleAction | null; ack: Record<string, unknown> } {
  if (name === 'manage_network_osc_bridge') {
    if (!permissions.allowOscLanWifiBridge) {
      return {
        action: null,
        ack: { error: 'Quyền điều khiển LAN/Wi-Fi OSC của AI Agent đang bị khóa bởi người dùng.' },
      };
    }
    const op = String(args.operation || 'probe_lan');
    const targetDesc =
      op === 'connect_wifi' || op === 'disconnect_wifi'
        ? String(args.wifiHost || 'WIFI-OSC')
        : op === 'sync_all_osc'
          ? 'OSC-SYNC'
          : op === 'send_raw_osc'
            ? String(args.oscAddress || 'OSC-RAW')
            : `${String(args.lanIp || 'LAN')}:${String(args.lanPort || 10023)}`;
    return {
      action: {
        id: `act-${Date.now()}-${seqIndex}`,
        type: 'NETWORK_OSC_CONTROL',
        label: `MẠNG OSC · ${op.toUpperCase()} (${targetDesc})`,
        target: op.includes('wifi') ? 'WIFI' : 'LAN',
        payload: args,
      },
      ack: { status: 'ok', operation: op, target: targetDesc },
    };
  }

  if (!permissions.allowConsoleDirectWrite) {
    return {
      action: null,
      ack: { error: 'Quyền ghi trực tiếp lên bàn mixer đang tạm tắt (chế độ chỉ đọc).' },
    };
  }

  const id = `act-${Date.now()}-${seqIndex}`;
  const chLabel = typeof args.chId === 'number'
    ? (args.chId === 63 ? 'MAIN' : `CH${String(args.chId).padStart(2, '0')}`)
    : 'SYSTEM';

  switch (name) {
    case 'set_channel_fader_and_routing': {
      const parts: string[] = [];
      if (typeof args.faderPct === 'number') parts.push(`Fader ${Math.round(args.faderPct)}%`);
      if (typeof args.mute === 'boolean') parts.push(args.mute ? 'Mute ON' : 'Unmute');
      if (typeof args.fxSend === 'number') parts.push(`FX Send ${Math.round(args.fxSend)}%`);
      if (typeof args.pan === 'number') parts.push(`Pan ${Math.round(args.pan)}`);
      if (typeof args.name === 'string') parts.push(`Tên "${args.name}"`);
      return {
        action: {
          id,
          type: 'SET_CHANNEL_MIX',
          label: `${chLabel} · ${parts.join(', ') || 'Cập nhật định tuyến'}`,
          target: chLabel,
          payload: args,
        },
        ack: { status: 'ok', applied: parts },
      };
    }
    case 'set_channel_preamp_and_dynamics': {
      const parts: string[] = [];
      if (typeof args.gainDb === 'number') parts.push(`Gain ${args.gainDb}dB`);
      if (args.hpfOn !== undefined) parts.push(`HPF ${args.hpfOn ? `${args.hpfFreq ?? 95}Hz` : 'OFF'}`);
      if (args.gateOn !== undefined) parts.push(`Gate ${args.gateOn ? `${args.gateThrDb ?? -48}dB` : 'OFF'}`);
      if (args.compOn !== undefined) parts.push(`Comp ${args.compOn ? `${args.compThrDb ?? -18}dB (${args.compRatio ?? '3:1'})` : 'OFF'}`);
      return {
        action: {
          id,
          type: 'SET_CHANNEL_DYNAMICS',
          label: `${chLabel} · ${parts.join(', ') || 'Chỉnh Preamp/Dynamics'}`,
          target: chLabel,
          payload: args,
        },
        ack: { status: 'ok', applied: parts },
      };
    }
    case 'set_channel_peq_band': {
      const bandName = String(args.band || 'mid').toUpperCase();
      const gainStr = typeof args.gainDb === 'number' ? `${args.gainDb >= 0 ? '+' : ''}${args.gainDb}dB` : '';
      const freqStr = typeof args.freqHz === 'number' ? `@ ${args.freqHz}Hz` : '';
      return {
        action: {
          id,
          type: 'SET_CHANNEL_PEQ',
          label: `${chLabel} · PEQ ${bandName} ${gainStr} ${freqStr}`.trim(),
          target: chLabel,
          payload: args,
        },
        ack: { status: 'ok', band: bandName },
      };
    }
    case 'apply_channel_preset_or_vocal_chain': {
      const desc = [
        args.stripPreset ? `Strip ${String(args.stripPreset)}` : null,
        args.vocalStyle ? `Vocal 11-Stage (${String(args.vocalStyle)})` : null,
      ].filter(Boolean).join(' + ');
      return {
        action: {
          id,
          type: 'APPLY_CHANNEL_PRESET',
          label: `${chLabel} · ${desc || 'Preset'}`,
          target: chLabel,
          payload: args,
        },
        ack: { status: 'ok', applied: desc },
      };
    }
    case 'configure_heater_analog_strip': {
      return {
        action: {
          id,
          type: 'CONFIGURE_HEATER',
          label: `${chLabel} · Heater Analog (${String(args.presetKey || args.compModel || 'Custom Drive')})`,
          target: chLabel,
          payload: args,
        },
        ack: { status: 'ok' },
      };
    }
    case 'configure_x32_fx_slot': {
      const slot = `FX${args.slotId ?? 1}`;
      const desc = [
        args.pluginName ? String(args.pluginName) : null,
        typeof args.mixPct === 'number' ? `Mix ${args.mixPct}%` : null,
        typeof args.decaySec === 'number' ? `${args.decaySec}s` : null,
        args.routeMode ? String(args.routeMode) : null,
      ].filter(Boolean).join(' · ');
      return {
        action: {
          id,
          type: 'CONFIGURE_FX_SLOT',
          label: `${slot} · ${desc || 'Cập nhật plugin X32'}`,
          target: slot,
          payload: args,
        },
        ack: { status: 'ok', slot },
      };
    }
    case 'configure_dual_xtec_eq1': {
      return {
        action: {
          id,
          type: 'CONFIGURE_XTEC',
          label: `MAIN Xtec EQ1 · Lo ${args.loFreq ?? 60}Hz (+${args.loBoost ?? '-'}) / Hi ${args.hiFreq ?? 12000}Hz (+${args.hiBoost ?? '-'})`,
          target: 'XTEC',
          payload: args,
        },
        ack: { status: 'ok' },
      };
    }
    case 'configure_master_geq_or_room': {
      const parts: string[] = [];
      if (args.preset) parts.push(`Preset ${String(args.preset).toUpperCase()}`);
      if (Array.isArray(args.bandAdjustments)) parts.push(`${args.bandAdjustments.length} dải GEQ`);
      if (args.subAlignAuto) parts.push('Auto Align Sub 2.8ms');
      else if (typeof args.subDelayMs === 'number') parts.push(`Sub Delay ${args.subDelayMs}ms`);
      return {
        action: {
          id,
          type: 'CONFIGURE_MASTER_GEQ',
          label: `MASTER GEQ · ${parts.join(', ') || 'Cập nhật 31-Band EQ'}`,
          target: 'MAIN',
          payload: args,
        },
        ack: { status: 'ok', details: parts },
      };
    }
    case 'configure_anti_feedback_and_ducking': {
      const parts: string[] = [];
      if (typeof args.autoFbeOn === 'boolean') parts.push(`Auto FBE ${args.autoFbeOn ? 'ON' : 'OFF'}`);
      if (typeof args.autoDuckingOn === 'boolean') parts.push(`MC Duck ${args.autoDuckingOn ? 'ON' : 'OFF'}`);
      if (args.scanVocalFbe) parts.push('Quét chống hú Vocal');
      if (typeof args.notchFreqHz === 'number') parts.push(`Notch ${args.notchFreqHz}Hz (${args.notchGainDb ?? -8}dB)`);
      return {
        action: {
          id,
          type: 'CONFIGURE_FBE_DUCK',
          label: `FBE/DUCK · ${parts.join(', ') || 'Cập nhật chống hú'}`,
          target: 'FBE',
          payload: args,
        },
        ack: { status: 'ok', parts },
      };
    }
    case 'control_mute_group_or_scene': {
      const parts: string[] = [];
      if (typeof args.muteGroupIdx === 'number') parts.push(`Mute Grp M${args.muteGroupIdx} ${args.muteState ? 'ON' : 'OFF'}`);
      if (typeof args.tapBpm === 'number') parts.push(`Tempo ${args.tapBpm} BPM`);
      if (args.navigateLcdPage) parts.push(`LCD ${String(args.navigateLcdPage)}`);
      return {
        action: {
          id,
          type: 'CONTROL_MUTE_SCENE',
          label: `CONSOLE · ${parts.join(', ')}`,
          target: 'SYSTEM',
          payload: args,
        },
        ack: { status: 'ok' },
      };
    }
    case 'apply_show_macro_profile': {
      return {
        action: {
          id,
          type: 'APPLY_SHOW_MACRO',
          label: `SHOW MACRO · ${String(args.profile || 'live_band')}`,
          target: 'SHOW',
          payload: args,
        },
        ack: { status: 'ok', profile: args.profile },
      };
    }
    default:
      return { action: null, ack: { error: `Unknown tool: ${name}` } };
  }
}

export async function runMixerAiAgent(input: AgentRunInput): Promise<AgentRunResult> {
  const ai = getAiClient();
  if (!ai) {
    const err = new Error(
      'Chưa có GEMINI_API_KEY trên máy chủ. Hãy cấu hình khóa API trong Settings > Secrets để kích hoạt AI Agent.',
    ) as Error & { statusCode?: number; code?: string };
    err.statusCode = 503;
    err.code = 'MISSING_API_KEY';
    throw err;
  }

  const permissions: AgentRunPermissions = input.permissions || {
    allowConsoleDirectWrite: true,
    allowOscLanWifiBridge: true,
    allowWebSearchGrounding: true,
  };

  const functionTools = [
    ...(permissions.allowConsoleDirectWrite ? CONSOLE_TOOLS : []),
    ...(permissions.allowOscLanWifiBridge ? [NETWORK_OSC_TOOL] : []),
  ];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const activeTools: any[] = [
    ...(permissions.allowWebSearchGrounding ? [{ type: 'google_search' as const }] : []),
    ...functionTools,
  ];

  const model = 'gemini-4-hydrogen';
  const contextText = [
    `[GRANTED AI PERMISSIONS]: consoleDirectWrite=${permissions.allowConsoleDirectWrite}, oscLanWifiBridge=${permissions.allowOscLanWifiBridge}, webSearchGrounding=${permissions.allowWebSearchGrounding}`,
    '[LIVE CONSOLE & NETWORK TELEMETRY JSON]',
    JSON.stringify(input.snapshot),
    '',
    `[YÊU CẦU KỸ SƯ ÂM THANH]: ${input.prompt}`,
  ].join('\n');

  const priorHistorySteps = (input.history || []).slice(-6).map((h) => ({
    type: h.role === 'user' ? ('user_input' as const) : ('model_output' as const),
    content: [{ type: 'text' as const, text: h.text }],
  }));

  const currentUserStep = {
    type: 'user_input' as const,
    content: [{ type: 'text' as const, text: contextText }],
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const stepTimeline: any[] = [...priorHistorySteps, currentUserStep];
  const actions: ServerAiConsoleAction[] = [];
  const toolNames: string[] = [];
  const thoughtParts: string[] = [];
  let replyText = '';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let toolsForRound: any[] = activeTools;

  for (let round = 0; round < 3; round++) {
    let interaction;
    try {
      interaction = await ai.interactions.create({
        model,
        input: stepTimeline,
        system_instruction: SYSTEM_INSTRUCTION,
        ...(toolsForRound.length > 0 ? { tools: toolsForRound } : {}),
        generation_config: { thinking_level: input.thinkingLevel },
        store: false,
      });
    } catch (err) {
      // Fallback gracefully if google_search + custom function tools are rejected in the same call
      if (permissions.allowWebSearchGrounding && toolsForRound.some((t) => t?.type === 'google_search')) {
        toolsForRound = functionTools;
        interaction = await ai.interactions.create({
          model,
          input: stepTimeline,
          system_instruction: SYSTEM_INSTRUCTION,
          ...(toolsForRound.length > 0 ? { tools: toolsForRound } : {}),
          generation_config: { thinking_level: input.thinkingLevel },
          store: false,
        });
      } else {
        throw err;
      }
    }

    const steps = interaction.steps ?? [];
    for (const s of steps) {
      stepTimeline.push(s);
      if (s.type === 'google_search_call') {
        toolNames.push('google_search');
      }
      if (s.type === 'thought' && Array.isArray(s.summary)) {
        const txt = s.summary
          .filter((c): c is { type: 'text'; text: string } => c.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text)
          .join('');
        if (txt) thoughtParts.push(txt);
      }
    }

    const pendingCalls = steps.filter(
      (s): s is Extract<typeof s, { type: 'function_call' }> => s.type === 'function_call',
    );

    if (pendingCalls.length === 0) {
      const stepTexts = steps
        .filter((s) => s.type === 'model_output' && Array.isArray((s as { content?: unknown[] }).content))
        .flatMap((s) =>
          ((s as { content: Array<{ type?: string; text?: string }> }).content || [])
            .filter((c) => c.type === 'text' && typeof c.text === 'string')
            .map((c) => c.text || ''),
        )
        .join('')
        .trim();
      replyText = stepTexts || (interaction.output_text ?? '').trim();
      break;
    }

    const resultSteps = pendingCalls.map((call, idx) => {
      toolNames.push(call.name);
      const argsObj =
        call.arguments && typeof call.arguments === 'object'
          ? (call.arguments as Record<string, unknown>)
          : {};
      const mapped = mapToolCallToActions(call.name, argsObj, actions.length + idx + 1, permissions);
      if (mapped.action) actions.push(mapped.action);
      return {
        type: 'function_result' as const,
        call_id: call.id,
        name: call.name,
        result: JSON.stringify(mapped.ack),
      };
    });

    stepTimeline.push(...resultSteps);
  }

  if (!replyText && actions.length > 0) {
    replyText = `Đã thực thi ${actions.length} thao tác cân chỉnh trên bàn mixer theo yêu cầu của bạn.`;
  }

  return {
    replyText: replyText || 'AI Agent đã hoàn tất kiểm tra thông số bàn mixer.',
    thinkingSummary: thoughtParts.join('\n').trim(),
    toolNames: Array.from(new Set(toolNames)),
    actions,
    model,
  };
}
