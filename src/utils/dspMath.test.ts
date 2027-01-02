import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStereoLinkMirrorPatch, buildChannelSignalSummary } from './consoleLink';
import {
  faderPctToLinearGain,
  faderToDbLabel,
  formatHzCompact,
  evalProQBandDb,
  evalPEQCurveDb,
  makeSaturationCurve,
  computeSubAlignCorrelation,
  computeMachineFingerprint,
  generateSerialFromDevice,
  normalizeSerialInput,
  computeExpectedCodeForSerial,
  verifyOfflineLicenseKey,
  getLinkPartner,
  getActiveBankLayout,
  getMuteGroupChannelIds,
  scoreAudioInputDevice,
  isVirtualOrLoopbackAudioLabel,
  isConnectedHardwareSoundcard,
  shadeHexColor,
  getContrastInkForHex,
  encodeStereoWavBuffer,
  DEFAULT_RECALL_SCOPE,
  applySceneWithScope,
  parseMidiCcMessage,
  encodeOscMessage,
  decodeOscMessage,
  computeLogRtaSpectrum,
  computeWaveformPeakRms,
  evaluateGateEnvelope,
  computeDelayMsFromBpm,
  getBpmDivisionMultiplier,
  resolveFxSlotCategory,
  computeDelaySlotDspParams,
  computeModulationSlotDspParams,
  resolveInsertSlotsForTarget,
  extractMasterProQFilterSpecs,
  computeSpeedOfSound,
  delayMsToDistance,
  evalMatrixBusCurveDb,
  hydrateMatrixMr32State,
  applyMatrixMr32Preset,
  formatMatrixSourceLabel,
  syncChannelFxSendPatch,
  computeChannelFxSendGain,
  countActiveFxSendChannels,
  computeChannelPreampLinearGain,
} from './dspMath';
import {
  createInitialChannels,
  createInitialMatrixMr32State,
  createInitialProQBands,
} from '../data/consolePresets';

test('fader calibration maps 0%, 82% (0dB unity), and 100% (+10dB) cleanly', () => {
  assert.equal(faderPctToLinearGain(0), 0);
  assert.equal(faderToDbLabel(0), '-∞');
  assert.ok(Math.abs(faderPctToLinearGain(82) - 1) < 1e-6);
  assert.equal(faderToDbLabel(82), '+0.0');
  assert.equal(faderToDbLabel(100), '+10.0');
  assert.ok(faderPctToLinearGain(100) > 3.1);
});

test('formatHzCompact renders Hz and kHz consistently', () => {
  assert.equal(formatHzCompact(85), '85');
  assert.equal(formatHzCompact(1500), '1.5k');
  assert.equal(formatHzCompact(16000), '16k');
});

test('evalProQBandDb and evalPEQCurveDb calculate HPF, bell, shelf, and FBE notches accurately', () => {
  const bell = { type: 'bell' as const, freq: 1000, gain: 6, q: 1.5, color: '#fff', fill: '#fff', halo: false };
  assert.ok(Math.abs(evalProQBandDb(bell, 1000) - 6) < 1e-6);
  assert.ok(evalProQBandDb(bell, 200) < 0.2);

  const ch = createInitialChannels()[0];
  const centerGain = evalPEQCurveDb(2500, {
    eqOn: true,
    eqModel: 'WING',
    eqBands: ch.eqBands,
    hpfOn: false,
    hpfFreq: 35,
    lpfOn: false,
    lpfFreq: 16500,
    fbeNotches: [{ freq: 2500, q: 12, gain: -9, active: true }],
    licenseActivated: true,
  });
  assert.ok(centerGain < -5, 'Active FBE notch must attenuate peak gain');
});

test('makeSaturationCurve bounds output symmetrically when clipper is enabled', () => {
  const curve = makeSaturationCurve(12, 80, -6, true, true);
  assert.equal(curve.length, 256);
  const ceiling = Math.pow(10, -6 / 20);
  for (let i = 0; i < curve.length; i++) {
    assert.ok(curve[i] <= ceiling + 1e-5 && curve[i] >= -ceiling - 1e-5);
  }
});

test('computeSubAlignCorrelation peaks near 2.8ms uninverted phase', () => {
  assert.equal(computeSubAlignCorrelation(2.8, false), 98);
  assert.ok(computeSubAlignCorrelation(2.8, true) < 80);
  assert.ok(computeSubAlignCorrelation(12.0, false) < 50);
});

test('KeyGen fingerprint and license verification algorithms stay deterministic', () => {
  const fp = computeMachineFingerprint('MacIntel|vi|8|1440x900');
  assert.match(fp, /^DEV-[0-9A-F]{4}-[0-9A-F]{4}$/);
  const serial = generateSerialFromDevice('MacIntel|vi|8|1440x900');
  assert.match(serial, /^HTNPRO-2026-[0-9A-F]{4}$/);
  assert.equal(normalizeSerialInput(fp), serial);
  const code = computeExpectedCodeForSerial(serial);
  assert.match(code, /^HTN12-2026-\d{4}-\d{4}$/);
  assert.equal(code, computeExpectedCodeForSerial(serial));

  assert.equal(verifyOfflineLicenseKey(serial, '').valid, false);
  assert.equal(verifyOfflineLicenseKey(serial, 'HTN12-2026-0000-0000').valid, false);
  assert.equal(verifyOfflineLicenseKey(serial, code.toLowerCase()).valid, true);
});

test('bank layers, stereo link partners, and mute groups resolve properly across 63 channels', () => {
  const channels = createInitialChannels();
  assert.equal(channels.length, 63);

  const bank12Fx = getActiveBankLayout(channels, '1-12fx');
  assert.equal(bank12Fx.left.length, 6);
  assert.equal(bank12Fx.mid.length, 6);

  const bank1324 = getActiveBankLayout(channels, '13-24');
  assert.equal(bank1324.left.length, 6);
  assert.equal(bank1324.mid.length, 6);
  assert.equal(bank1324.left[0].id, 13);
  assert.equal(bank1324.mid[5].id, 24);

  const bankDca = getActiveBankLayout(channels, 'DCA');
  assert.equal(bankDca.left.length, 4);
  assert.equal(bankDca.mid.length, 4);
  assert.equal(bankDca.left[0].kind, 'dca');

  const ch1 = channels[0];
  const partner = getLinkPartner(channels, ch1);
  assert.equal(partner?.id, 2);

  const master = channels.find((c) => c.isMaster);
  assert.equal(getLinkPartner(channels, master), null);

  assert.deepEqual(getMuteGroupChannelIds(1), [5, 6, 7, 11, 12]);
  assert.deepEqual(getMuteGroupChannelIds(3), [33, 34, 35, 36]);
});

test('soundcard detection accepts only real connected hardware cards and excludes Loopback, BlackHole, ASIO virtual, built-in, Bluetooth, and aliases', () => {
  const builtIn = scoreAudioInputDevice({ label: 'MacBook Pro Microphone', deviceId: 'built1' }, { isMac: true });
  const usb = scoreAudioInputDevice({ label: 'Behringer X-USB 32CH (1397:0508)', deviceId: 'usb1' }, { isMac: true });
  const blackhole = scoreAudioInputDevice({ label: 'BlackHole 2ch', deviceId: 'bh1' }, { isMac: true });
  assert.ok(usb.score > builtIn.score);
  assert.equal(usb.driverKind, 'USB');
  assert.equal(blackhole.isVirtual, true);
  assert.equal(blackhole.isUsbOrInterface, false);
  assert.ok(blackhole.score < builtIn.score);

  const winRealtek = scoreAudioInputDevice({ label: 'Microphone Array (Realtek(R) Audio)', deviceId: 'win-rtk' }, { isWin: true });
  const winBluetooth = scoreAudioInputDevice({ label: 'Headset (Hands-Free AG Audio)', deviceId: 'win-bt' }, { isWin: true });
  const winScarlett = scoreAudioInputDevice({ label: 'Analogue 1 + 2 (Focusrite Scarlett 2i2 USB) (1235:8210)', deviceId: 'win-sc' }, { isWin: true });
  assert.equal(winScarlett.usbVidPid, '1235:8210');
  assert.equal(winScarlett.driverKind, 'USB');
  assert.ok(winScarlett.score > winRealtek.score);
  assert.ok(winRealtek.score > winBluetooth.score);

  // Virtual/loopback/ASIO-virtual detection
  assert.equal(isVirtualOrLoopbackAudioLabel('BlackHole 2ch'), true);
  assert.equal(isVirtualOrLoopbackAudioLabel('Loopback Audio'), true);
  assert.equal(isVirtualOrLoopbackAudioLabel('Soundflower (2ch)'), true);
  assert.equal(isVirtualOrLoopbackAudioLabel('VB-Cable Input (VB-Audio Virtual Cable)'), true);
  assert.equal(isVirtualOrLoopbackAudioLabel('Voicemeeter Out B1'), true);
  assert.equal(isVirtualOrLoopbackAudioLabel('ASIO4ALL v2'), true);
  assert.equal(isVirtualOrLoopbackAudioLabel('FlexASIO'), true);
  assert.equal(isVirtualOrLoopbackAudioLabel('Stereo Mix (Realtek)'), true);
  assert.equal(isVirtualOrLoopbackAudioLabel('Aggregate Device'), true);
  assert.equal(isVirtualOrLoopbackAudioLabel('Focusrite Scarlett 2i2 USB (1235:8210)'), false);

  // Connected real hardware soundcard gate
  assert.equal(isConnectedHardwareSoundcard({ label: 'Focusrite Scarlett 2i2 USB (1235:8210)', deviceId: 'dev-1' }), true);
  assert.equal(isConnectedHardwareSoundcard({ label: 'Behringer UMC404HD 192k', deviceId: 'dev-2' }), true);
  assert.equal(isConnectedHardwareSoundcard({ label: 'YAMAHA AG03MK2', deviceId: 'dev-3' }), true);
  assert.equal(isConnectedHardwareSoundcard({ label: 'Generic Audio Codec (0d8c:0014)', deviceId: 'dev-4' }), true);
  assert.equal(isConnectedHardwareSoundcard({ label: 'BlackHole 2ch', deviceId: 'dev-bh' }), false);
  assert.equal(isConnectedHardwareSoundcard({ label: 'Loopback Audio', deviceId: 'dev-lpb' }), false);
  assert.equal(isConnectedHardwareSoundcard({ label: 'ASIO4ALL v2', deviceId: 'dev-asio' }), false);
  assert.equal(isConnectedHardwareSoundcard({ label: 'VB-Audio Virtual Cable', deviceId: 'dev-vb' }), false);
  assert.equal(isConnectedHardwareSoundcard({ label: 'MacBook Pro Microphone', deviceId: 'dev-mac' }), false);
  assert.equal(isConnectedHardwareSoundcard({ label: 'Microphone Array (Realtek(R) Audio)', deviceId: 'dev-rtk' }), false);
  assert.equal(isConnectedHardwareSoundcard({ label: 'AirPods Pro', deviceId: 'dev-bt' }), false);
  assert.equal(isConnectedHardwareSoundcard({ label: '', deviceId: 'dev-empty' }), false);
  assert.equal(isConnectedHardwareSoundcard({ label: 'Focusrite Scarlett 2i2 USB (1235:8210)', deviceId: 'default' }), false);
  assert.equal(isConnectedHardwareSoundcard({ label: 'Focusrite Scarlett 2i2 USB (1235:8210)', deviceId: 'communications' }), false);
});

test('color contrast and stereo PCM WAV encoding produce valid output', () => {
  assert.equal(getContrastInkForHex('#facc15'), '#06090f');
  assert.equal(getContrastInkForHex('#1e1b4b'), '#f8fafc');
  assert.match(shadeHexColor('#38bdf8', 0.5), /^#[0-9a-f]{6}$/);

  const wav = encodeStereoWavBuffer([new Float32Array([0, 0.5, -0.5])], [new Float32Array([0, -0.5, 0.5])], 48000);
  assert.ok(wav !== null);
  assert.equal(wav.byteLength, 44 + 3 * 2 * 2);
  const dv = new DataView(wav);
  assert.equal(String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)), 'RIFF');
  assert.equal(dv.getUint32(24, true), 48000);
});

import {
  upsertMultiInputRoute,
  upsertMultiOutputRoute,
  formatFxRouteBadge,
  parseAutoFxEchoParams,
  clampEchoParams,
  evalIso226ThresholdDb,
  findLogRtaPeak,
  computeRoomTargetDb,
  computeAutoRoomGeqBands,
} from './dspMath';
import { AUTO_FX_9_MODES, GEQ_31_FREQS } from '../data/consolePresets';

test('multi-device input and output route upserts allow simultaneous independent assignments', () => {
  let inputs = upsertMultiInputRoute([], 'usb-mic-1', { label: 'Scarlett 2i2', chId: 8, enabled: true });
  inputs = upsertMultiInputRoute(inputs, 'usb-card-2', { label: 'Behringer UMC404HD', chId: 11, enabled: true });
  inputs = upsertMultiInputRoute(inputs, 'usb-mic-1', { chId: 9 });
  assert.equal(inputs.length, 2);
  assert.equal(inputs[0].chId, 9);
  assert.equal(inputs[1].chId, 11);

  let outputs = upsertMultiOutputRoute([], 'out-main', { label: 'Main PA', bus: 'MAIN_LR', enabled: true, sinkSupported: true });
  outputs = upsertMultiOutputRoute(outputs, 'out-iem', { label: 'IEM Wireless', bus: 'IEM1', enabled: true, sinkSupported: true });
  assert.equal(outputs.length, 2);
  assert.equal(outputs[1].bus, 'IEM1');

  assert.equal(formatFxRouteBadge(2, 'PARALLEL'), 'Parallel FX2');
  assert.equal(formatFxRouteBadge(3, 'INSERT_CH'), 'Insert FX3');
});

test('parseAutoFxEchoParams and clampEchoParams parse all 9 FX modes and clamp bounds safely', () => {
  assert.equal(AUTO_FX_9_MODES.length, 9);
  const mode1Echo = parseAutoFxEchoParams(AUTO_FX_9_MODES[0]);
  assert.equal(mode1Echo.levelPct, 100);
  assert.equal(mode1Echo.directPct, 100);
  assert.equal(mode1Echo.delayMs, 230);
  assert.equal(mode1Echo.repeatPct, 60);
  assert.equal(mode1Echo.preDelayMs, 10);
  assert.equal(mode1Echo.rChDelayOffsetPct, 10);
  assert.equal(mode1Echo.rChPreDelayPct, 20);
  assert.equal(mode1Echo.hpfHz, 80);
  assert.equal(mode1Echo.lpfHz, 12000);

  const clamped = clampEchoParams({ delayMs: 2500, repeatPct: 150, hpfHz: 5, lpfHz: 99000 });
  assert.equal(clamped.delayMs, 1000);
  assert.equal(clamped.repeatPct, 92);
  assert.equal(clamped.hpfHz, 20);
  assert.equal(clamped.lpfHz, 20000);
});

test('applySceneWithScope preserves recallSafe channels and respects partial scope flags', () => {
  const base = createInitialChannels();
  const current = base.map((c) => {
    if (c.id === 1) return { ...c, fader: 91, name: 'MC_LOCK', recallSafe: true };
    if (c.id === 2) return { ...c, fader: 77, eqOn: false, name: 'KEEP_NM' };
    return c;
  });
  const recalled = base.map((c) => {
    if (c.id === 1) return { ...c, fader: 12, name: 'OVERWR' };
    if (c.id === 2) return { ...c, fader: 35, eqOn: true, name: 'NEW_NM', gain: 24 };
    return c;
  });
  const merged = applySceneWithScope(current, recalled, {
    ...DEFAULT_RECALL_SCOPE,
    faders: false,
    preampNames: false,
  });
  const ch1 = merged.find((c) => c.id === 1)!;
  const ch2 = merged.find((c) => c.id === 2)!;
  assert.equal(ch1.fader, 91);
  assert.equal(ch1.name, 'MC_LOCK');
  assert.equal(ch2.fader, 77); // faders unchecked -> preserved
  assert.equal(ch2.name, 'KEEP_NM'); // preampNames unchecked -> preserved
  assert.equal(ch2.eqOn, true); // eq checked -> updated from scene
});

test('parseMidiCcMessage decodes CC channel, controller, value, and normalized percentage', () => {
  assert.equal(parseMidiCcMessage([0x90, 60, 127]), null); // Note On ignored
  const cc = parseMidiCcMessage(new Uint8Array([0xb2, 7, 127]));
  assert.deepEqual(cc, { midiChannel: 3, cc: 7, value: 127, pct: 100 });
  const ccZero = parseMidiCcMessage([0xb0, 10, 0]);
  assert.deepEqual(ccZero, { midiChannel: 1, cc: 10, value: 0, pct: 0 });
});

test('encodeOscMessage formats 4-byte aligned OSC address, type tag, and IEEE754 float32', () => {
  const pkt = encodeOscMessage('/ch/01/mix/fader', 0.5);
  assert.equal(pkt.length, 28);
  assert.equal(pkt.length % 4, 0);
  const text = new TextDecoder().decode(pkt.slice(0, pkt.length - 4));
  assert.ok(text.startsWith('/ch/01/mix/fader'));
  assert.ok(text.includes(',f'));
  const view = new DataView(pkt.buffer, pkt.byteOffset, pkt.byteLength);
  assert.equal(view.getFloat32(pkt.length - 4, false), 0.5);
  const decoded = decodeOscMessage(pkt);
  assert.ok(decoded);
  assert.equal(decoded!.address, '/ch/01/mix/fader');
  assert.equal(decoded!.typeTag, ',f');
  assert.equal(decoded!.args[0], 0.5);
});

test('computeLogRtaSpectrum pools 4096-pt FFT bins into log-spaced 20Hz-20kHz bands accurately', () => {
  const fftSize = 4096;
  const sr = 48000;
  const freqDb = new Float32Array(fftSize / 2).fill(-90);
  // Inject a strong 1kHz peak (~bin 85)
  const bin1k = Math.round((1000 / sr) * fftSize);
  freqDb[bin1k] = -10;
  const spectrum = computeLogRtaSpectrum(freqDb, sr, fftSize, 64);
  assert.equal(spectrum.length, 64);
  const idx1k = Math.floor((Math.log10(1000 / 20) / Math.log10(20000 / 20)) * 64);
  assert.ok(spectrum[idx1k] > 0.75, `Expected 1kHz band > 0.75, got ${spectrum[idx1k]}`);
  assert.ok(spectrum[2] < 0.05, 'Low silent band stays near 0');

  const reuseBuf = new Array<number>(64).fill(0);
  const ret = computeLogRtaSpectrum(freqDb, sr, fftSize, 64, 20, 20000, -88, -6, reuseBuf);
  assert.equal(ret, reuseBuf);
  assert.ok(Math.abs(reuseBuf[idx1k] - spectrum[idx1k]) < 1e-6);
});

test('computeWaveformPeakRms and evaluateGateEnvelope compute dBFS and gate hysteresis cleanly', () => {
  const wave = new Float32Array(256).fill(0);
  wave[10] = 0.5;
  const stats = computeWaveformPeakRms(wave);
  assert.ok(Math.abs(stats.peakDb - -6.02) < 0.2);
  assert.ok(stats.rmsDb < stats.peakDb);

  const openRes = evaluateGateEnvelope(-30, -40, true, 0, 1000, 140);
  assert.equal(openRes.closed, false);
  const holdRes = evaluateGateEnvelope(-60, -40, false, openRes.nextHoldUntilMs, 1080, 140);
  assert.equal(holdRes.closed, false); // still in 140ms hold window
  const closeRes = evaluateGateEnvelope(-60, -40, false, openRes.nextHoldUntilMs, 1200, 140);
  assert.equal(closeRes.closed, true);
});

test('ISO 226 contour, log RTA peak finder, and auto room calibration produce physically coherent values', () => {
  const iso100 = evalIso226ThresholdDb(100);
  const iso3k = evalIso226ThresholdDb(3200);
  assert.ok(iso100 > iso3k, 'ISO 226 should require higher SPL at 100Hz than ear-sensitive 3.2kHz');

  const bands = new Array(64).fill(0.1);
  bands[16] = 0.85;
  const peak = findLogRtaPeak(bands, 20, 20000, -88, -6);
  assert.equal(peak.idx, 16);
  assert.ok(peak.freqHz > 90 && peak.freqHz < 140);
  assert.ok(peak.db > -25);

  const liveSub = computeRoomTargetDb(34, 'live');
  const liveMid = computeRoomTargetDb(1000, 'live');
  assert.ok(liveSub < liveMid, 'Live room curve attenuates sub-rumble notch relative to mids');

  const measured = new Array(31).fill(0.65);
  measured[7] = 0.92; // 100Hz room mode resonance
  const eq = computeAutoRoomGeqBands(measured, GEQ_31_FREQS, 'live', 60);
  assert.equal(eq.length, 31);
  assert.ok(eq[7] < 0, `100Hz room mode should be cut, got ${eq[7]}`);
});

import { buildChannelStripPresetPatch, buildVocalChainPatch, isMusicDuckTargetChannel } from './dspMath';

test('channel strip presets and auto-ducking target classification work accurately', () => {
  const vox = buildChannelStripPresetPatch('vocal_male');
  assert.equal(vox.hpfOn, true);
  assert.ok((vox.hpfFreq || 0) >= 85);
  assert.equal(vox.compOn, true);

  const flat = buildChannelStripPresetPatch('flat');
  assert.equal(flat.hpfOn, false);
  assert.equal(flat.compOn, false);
  assert.equal(flat.eq15Gains?.every((g) => g === 0), true);

  assert.equal(isMusicDuckTargetChannel({ id: 1, kind: 'input', name: 'VOX 1', inputSource: 'MIC' }), false);
  assert.equal(isMusicDuckTargetChannel({ id: 11, kind: 'input', name: 'PC LPB', inputSource: 'USB' }), true);
  assert.equal(isMusicDuckTargetChannel({ id: 5, kind: 'input', name: 'MUSIC', inputSource: 'LINE' }), true);
});

test('buildVocalChainPatch syncs fxSend with sends[] and honors individual vocal stages', () => {
  const baseCh = createInitialChannels()[0];
  const stages = [
    { id: 1, name: 'HPF & Gate', detail: '', on: true, tag: 'DYN' },
    { id: 2, name: 'De-Esser', detail: '', on: false, tag: 'CLN' },
    { id: 3, name: 'Subtractive PEQ', detail: '', on: true, tag: 'EQ' },
    { id: 4, name: 'Comp', detail: '', on: true, tag: 'CMP' },
    { id: 6, name: 'Xtec EQ1', detail: '', on: true, tag: 'AIR' },
    { id: 7, name: 'Tube Sat', detail: '', on: true, tag: 'SAT' },
    { id: 9, name: 'Reverb', detail: '', on: true, tag: 'REV' },
    { id: 11, name: 'Delay', detail: '', on: true, tag: 'DLY' },
  ];
  const patch = buildVocalChainPatch(baseCh, 'bolero', stages);
  assert.equal(patch.fxSend, 54);
  assert.equal(patch.sends?.[0], 54);
  assert.equal(patch.sends?.[1], 46);
  assert.equal(patch.heater?.deEss, 0);
  assert.equal(patch.heater?.stages.cleaner, false);
  assert.equal(patch.heater?.stages.sat, true);
  assert.ok((patch.heater?.satDrive || 0) > 5);
});

import {
  computeReverbIrParams,
  computeStereoPeakRmsAndCorrelation,
  linearGainToMeterPct,
} from './dspMath';

test('stereo telemetry computes L/R peaks, phase correlation (+1 in-phase, -1 inverted), and reverb IR params', () => {
  const n = 256;
  const sigL = new Float32Array(n);
  const sigR = new Float32Array(n);
  const sigInv = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = 0.5 * Math.sin((2 * Math.PI * i) / 32);
    sigL[i] = s;
    sigR[i] = s * 0.5;
    sigInv[i] = -s;
  }

  const monoStats = computeStereoPeakRmsAndCorrelation(sigL, sigR);
  assert.ok(monoStats.correlation > 0.98);
  assert.ok(monoStats.peakLDb > monoStats.peakRDb);
  assert.ok(monoStats.leftPct > monoStats.rightPct);

  const invStats = computeStereoPeakRmsAndCorrelation(sigL, sigInv);
  assert.ok(invStats.correlation < -0.98);

  assert.equal(linearGainToMeterPct(0), 4);
  assert.equal(linearGainToMeterPct(1), 100);

  const hall = computeReverbIrParams(80, 75, false);
  const plate = computeReverbIrParams(40, 50, true);
  assert.ok(hall.seconds > plate.seconds);
  assert.ok(hall.lpfHz > plate.lpfHz);
});

import {
  resolveX32PluginDef,
  getDefaultPluginParams,
  mergePluginParams,
  isDelayPluginEngine,
  computeX32PluginCurve,
} from './dspMath';
import { X32_PLUGIN_CATALOG, createInitialFxRackState } from '../data/consolePresets';

test('X32 Compact FX suite catalog, 8-slot rack, parameter clamping, and legacy aliases work properly', () => {
  assert.equal(X32_PLUGIN_CATALOG.length, 23);
  const ids = new Set(X32_PLUGIN_CATALOG.map((p) => p.id));
  assert.equal(ids.size, 23);
  for (const plugin of X32_PLUGIN_CATALOG) {
    assert.equal(plugin.params.length, 6, `${plugin.name} should expose 6 rotary parameters`);
  }

  const rack = createInitialFxRackState();
  assert.equal(rack.activeSlot, 1);
  assert.deepEqual(Object.keys(rack.slots).sort(), ['1', '2', '3', '4', '5', '6', '7', '8']);
  assert.equal(rack.slots[5].engine, 'X32 Fair Comp');
  assert.equal(rack.slots[8].engine, 'X32 Edison EX1');

  const legacyUltimo = resolveX32PluginDef(X32_PLUGIN_CATALOG, 'XR12 Ultimo / Studio 76');
  assert.equal(legacyUltimo.id, 'x32_ultimo_comp');
  const vintageRev = resolveX32PluginDef(X32_PLUGIN_CATALOG, 'X32 Vintage Reverb');
  assert.equal(vintageRev.category, 'REVERB');

  const merged = mergePluginParams(vintageRev, { decay: 99, preDelay: -10 });
  assert.equal(merged.decay, 8.0);
  assert.equal(merged.preDelay, 0);
  assert.equal(merged.hiCut, getDefaultPluginParams(vintageRev).hiCut);

  assert.equal(isDelayPluginEngine('X32 3-Tap Delay'), true);
  assert.equal(isDelayPluginEngine('X32 Fair Comp'), false);

  for (const catSample of [
    vintageRev,
    resolveX32PluginDef(X32_PLUGIN_CATALOG, 'X32 Stereo Delay'),
    resolveX32PluginDef(X32_PLUGIN_CATALOG, 'X32 Stereo Chorus'),
    resolveX32PluginDef(X32_PLUGIN_CATALOG, 'X32 Combinator'),
    resolveX32PluginDef(X32_PLUGIN_CATALOG, 'X32 Stereo Exciter'),
  ]) {
    const curve = computeX32PluginCurve(catSample, getDefaultPluginParams(catSample), 24);
    assert.equal(curve.length, 24);
    assert.ok(curve.every((v) => Number.isFinite(v) && v >= 0 && v <= 1));
  }

  assert.equal(formatFxRouteBadge(5, 'INSERT_CH', 8), 'Insert CH08');
  assert.equal(formatFxRouteBadge(8, 'INSERT_CH', 63), 'Insert MAIN');
  assert.equal(formatFxRouteBadge(6, 'BUS_GROUP'), 'Bus FX6');
});

import {
  findNearest15BandIndex,
  computeFeedbackCutDb,
  applyFeedbackCutToChannel,
  toggleChannelFbeNotch,
  clearChannelFbeAndRestoreEq15,
} from './dspMath';
import { CH_15_EQ_FREQS } from '../data/consolePresets';

test('Auto FBE and Vocal Assistant map feedback peaks directly to 15-band channel EQ/RTA and restore cleanly', () => {
  assert.equal(CH_15_EQ_FREQS.length, 15);
  const idx2500 = findNearest15BandIndex(2480, CH_15_EQ_FREQS);
  assert.equal(CH_15_EQ_FREQS[idx2500], 2500);

  const fbeSevere = computeFeedbackCutDb(-6, 2500, 'mid', 'fbe');
  const vocalSevere = computeFeedbackCutDb(-6, 2500, 'mid', 'vocal');
  assert.equal(fbeSevere, -12);
  assert.equal(vocalSevere, -10.5);
  assert.ok(computeFeedbackCutDb(-18, 1200, 'high', 'fbe') < computeFeedbackCutDb(-18, 1200, 'low', 'fbe'));

  const chBase = {
    ...createInitialChannels()[0],
    eqOn: false,
    hpfOn: false,
    hpfFreq: 40,
    eq15Gains: new Array(15).fill(0),
    fbeNotches: [],
  };
  chBase.eq15Gains[2] = 3.0; // unrelated user boost on 63Hz band

  // 1) Apply FBE feedback cut at 2520Hz -> builds directly into CH eq15Gains & enables eqOn
  const fbePatch = applyFeedbackCutToChannel(chBase, 2520, -9.0, CH_15_EQ_FREQS, {
    peakDb: -16,
    source: 'fbe',
  });
  assert.equal(fbePatch.eqOn, true);
  assert.equal(fbePatch.eq15Gains?.[idx2500], -9.0);
  assert.equal(fbePatch.eq15Gains?.[2], 3.0);
  assert.equal(fbePatch.fbeNotches?.length, 1);
  assert.equal(fbePatch.fbeNotches?.[0].band15Idx, idx2500);
  assert.equal(fbePatch.fbeNotches?.[0].band15Delta, -9.0);
  assert.equal(fbePatch.fbeNotches?.[0].source, 'fbe');

  // 2) Deepening an existing howling peak at ~2500Hz must NOT create a duplicate notch
  const chAfterFbe = { ...chBase, ...fbePatch };
  const fbeDeepen = applyFeedbackCutToChannel(chAfterFbe, 2505, -12.0, CH_15_EQ_FREQS, {
    peakDb: -8,
    source: 'fbe',
  });
  assert.equal(fbeDeepen.fbeNotches?.length, 1);
  assert.ok((fbeDeepen.eq15Gains?.[idx2500] ?? 0) < -9.0);
  assert.equal(fbeDeepen.fbeNotches?.[0].band15Delta, fbeDeepen.eq15Gains?.[idx2500]);

  // 3) Vocal Assistant cut at 4000Hz activates vocal HPF (>= 85Hz) and writes cut to EQ/RTA
  const idx4k = findNearest15BandIndex(4000, CH_15_EQ_FREQS);
  const chAfterDeepen = { ...chAfterFbe, ...fbeDeepen };
  const vocalPatch = applyFeedbackCutToChannel(chAfterDeepen, 4050, -6.5, CH_15_EQ_FREQS, {
    peakDb: -22,
    source: 'vocal',
  });
  assert.equal(vocalPatch.hpfOn, true);
  assert.ok((vocalPatch.hpfFreq ?? 0) >= 85);
  assert.equal(vocalPatch.eq15Gains?.[idx4k], -6.5);
  assert.equal(vocalPatch.fbeNotches?.length, 2);
  assert.equal(vocalPatch.fbeNotches?.[1].source, 'vocal');

  // 4) Toggling notch 0 off restores its 15-band cut; toggling back on re-applies it
  const chBoth = { ...chAfterDeepen, ...vocalPatch };
  const toggledOff = toggleChannelFbeNotch(chBoth, 0);
  assert.equal(toggledOff.fbeNotches?.[0].active, false);
  assert.equal(toggledOff.eq15Gains?.[idx2500], 0);
  assert.equal(toggledOff.eq15Gains?.[idx4k], -6.5);

  const toggledOn = toggleChannelFbeNotch({ ...chBoth, ...toggledOff }, 0);
  assert.equal(toggledOn.fbeNotches?.[0].active, true);
  assert.equal(toggledOn.eq15Gains?.[idx2500], chBoth.eq15Gains[idx2500]);

  // 5) Clearing only 'vocal' notches restores 4k band while preserving 'fbe' notch and unrelated 63Hz boost
  const clearedVocal = clearChannelFbeAndRestoreEq15(chBoth, 'vocal');
  assert.equal(clearedVocal.fbeNotches?.length, 1);
  assert.equal(clearedVocal.fbeNotches?.[0].source, 'fbe');
  assert.equal(clearedVocal.eq15Gains?.[idx4k], 0);
  assert.equal(clearedVocal.eq15Gains?.[idx2500], chBoth.eq15Gains[idx2500]);
  assert.equal(clearedVocal.eq15Gains?.[2], 3.0);

  // 6) Clearing all notches restores all FBE/Vocal cuts while leaving user 63Hz boost intact
  const clearedAll = clearChannelFbeAndRestoreEq15(chBoth);
  assert.equal(clearedAll.fbeNotches?.length, 0);
  assert.equal(clearedAll.eq15Gains?.[idx2500], 0);
  assert.equal(clearedAll.eq15Gains?.[idx4k], 0);
  assert.equal(clearedAll.eq15Gains?.[2], 3.0);
});

import {
  evalEq15CurveDb,
  evalCombinedChannelEqDb,
  normalizeSceneName,
} from './dspMath';

test('evalCombinedChannelEqDb sums 4-band PEQ, 15-band EQ/RTA, HPF, and FBE notches accurately', () => {
  const ch = {
    ...createInitialChannels()[0],
    eqOn: true,
    hpfOn: true,
    hpfFreq: 90,
    lpfOn: false,
    lpfFreq: 16500,
    eq15Gains: new Array(15).fill(0),
    fbeNotches: [{ freq: 2500, q: 12, gain: -6.0, active: true }],
  };
  ch.eqBands = {
    low: { freq: 80, gain: 0 },
    lomid: { freq: 500, gain: 4.0 },
    himid: { freq: 2500, gain: 0 },
    high: { freq: 10000, gain: 0 },
  };
  const idx1k = findNearest15BandIndex(1000, CH_15_EQ_FREQS);
  ch.eq15Gains[idx1k] = 5.0;

  assert.equal(evalEq15CurveDb(1000, false, ch.eq15Gains, CH_15_EQ_FREQS), 0);
  assert.ok(Math.abs(evalEq15CurveDb(1000, true, ch.eq15Gains, CH_15_EQ_FREQS) - 5.0) < 0.2);

  const at1k = evalCombinedChannelEqDb(1000, {
    eqOn: ch.eqOn,
    eqModel: ch.eqModel,
    eqBands: ch.eqBands,
    eq15Gains: ch.eq15Gains,
    freqs15: CH_15_EQ_FREQS,
    hpfOn: ch.hpfOn,
    hpfFreq: ch.hpfFreq,
    lpfOn: ch.lpfOn,
    lpfFreq: ch.lpfFreq,
    fbeNotches: ch.fbeNotches,
    licenseActivated: true,
  });
  assert.ok(at1k.eq15Db > 4.5);
  assert.ok(at1k.totalDb > at1k.peqDb);

  const at2500 = evalCombinedChannelEqDb(2500, {
    eqOn: ch.eqOn,
    eqModel: ch.eqModel,
    eqBands: ch.eqBands,
    eq15Gains: ch.eq15Gains,
    freqs15: CH_15_EQ_FREQS,
    hpfOn: ch.hpfOn,
    hpfFreq: ch.hpfFreq,
    lpfOn: ch.lpfOn,
    lpfFreq: ch.lpfFreq,
    fbeNotches: ch.fbeNotches,
    licenseActivated: true,
  });
  assert.ok(at2500.peqDb < -4.5);

  const at40 = evalCombinedChannelEqDb(40, {
    eqOn: ch.eqOn,
    eqModel: ch.eqModel,
    eqBands: ch.eqBands,
    eq15Gains: ch.eq15Gains,
    freqs15: CH_15_EQ_FREQS,
    hpfOn: ch.hpfOn,
    hpfFreq: ch.hpfFreq,
    lpfOn: ch.lpfOn,
    lpfFreq: ch.lpfFreq,
    fbeNotches: ch.fbeNotches,
    licenseActivated: true,
  });
  assert.ok(at40.totalDb < -10);
});

import {
  validateOscHost,
  validateOscPort,
  parseOscParamUpdate,
  buildOscBridgeScript,
} from './dspMath';

test('normalizeSceneName trims whitespace, caps at 16 chars, and falls back to Scene N', () => {
  assert.equal(normalizeSceneName('   ', 3), 'Scene 3');
  assert.equal(normalizeSceneName('  Bolero   Live  ', 1), 'Bolero Live');
  assert.equal(normalizeSceneName('12345678901234567890', 2), '1234567890123456');
});

test('OSC validators, incoming parameter parser, and bridge generator work accurately', () => {
  assert.equal(validateOscHost('192.168.1.50'), true);
  assert.equal(validateOscHost('x32.local'), true);
  assert.equal(validateOscHost(''), false);
  assert.equal(validateOscHost('999.999.1.1'), false);
  assert.equal(validateOscPort(10023), true);
  assert.equal(validateOscPort(0), false);
  assert.equal(validateOscPort(70000), false);

  assert.deepEqual(
    parseOscParamUpdate({ address: '/ch/03/mix/fader', args: [0.82] }),
    { kind: 'ch_fader', chId: 3, faderPct: 82 },
  );
  assert.deepEqual(
    parseOscParamUpdate({ address: '/ch/05/mix/on', args: [0] }),
    { kind: 'ch_mute', chId: 5, muted: true },
  );
  assert.deepEqual(
    parseOscParamUpdate({ address: '/ch/01/mix/pan', args: [0.75] }),
    { kind: 'ch_pan', chId: 1, pan: 50 },
  );
  assert.deepEqual(
    parseOscParamUpdate({ address: '/main/st/mix/fader', args: [0.5] }),
    { kind: 'master_fader', faderPct: 50 },
  );
  assert.equal(parseOscParamUpdate({ address: '/unknown', args: [1] }), null);

  const script = buildOscBridgeScript('192.168.1.88', 10024, 8090);
  assert.ok(script.includes('192.168.1.88'));
  assert.ok(script.includes('10024'));
  assert.ok(script.includes('8090'));
  assert.ok(script.includes("require('dgram')"));
});

test('computeDelayMsFromBpm handles musical divisions and clamps within [40, 1000] ms', () => {
  assert.equal(getBpmDivisionMultiplier('1/4'), 1.0);
  assert.equal(getBpmDivisionMultiplier('1/8d'), 0.75);
  assert.equal(getBpmDivisionMultiplier('1/8'), 0.5);
  assert.equal(getBpmDivisionMultiplier('1/16'), 0.25);

  assert.equal(computeDelayMsFromBpm(120, '1/4'), 500);
  assert.equal(computeDelayMsFromBpm(120, '1/8d'), 375);
  assert.equal(computeDelayMsFromBpm(120, '1/8'), 250);
  assert.equal(computeDelayMsFromBpm(120, '1/16'), 125);
  assert.equal(computeDelayMsFromBpm(40, '1/4'), 1000);
  assert.equal(computeDelayMsFromBpm(300, '1/16'), 50);

  const clamped = clampEchoParams({ bpmSync: true, bpmDivision: '1/8', delayMs: 250 });
  assert.equal(clamped.bpmDivision, '1/8');
  assert.equal(clamped.bpmSync, true);
  assert.equal(clamped.delayMs, 250);
});

test('resolveFxSlotCategory maps X32 plugins and legacy names accurately', () => {
  assert.equal(resolveFxSlotCategory(X32_PLUGIN_CATALOG, 'X32 Hall Reverb'), 'REVERB');
  assert.equal(resolveFxSlotCategory(X32_PLUGIN_CATALOG, 'X32 Stereo Delay'), 'DELAY');
  assert.equal(resolveFxSlotCategory(X32_PLUGIN_CATALOG, 'X32 Stereo Chorus'), 'MODULATION');
  assert.equal(resolveFxSlotCategory(X32_PLUGIN_CATALOG, 'X32 Ultimo Comp'), 'DYNAMICS');
  assert.equal(resolveFxSlotCategory(X32_PLUGIN_CATALOG, 'X32 Stereo Exciter'), 'EQ_ENHANCER');
  assert.equal(resolveFxSlotCategory(X32_PLUGIN_CATALOG, 'XR12 Stereo Tape Echo'), 'DELAY');
});

test('computeDelaySlotDspParams and computeModulationSlotDspParams derive real stereo Web Audio parameters', () => {
  const rack = createInitialFxRackState();
  const dly = computeDelaySlotDspParams(rack.slots[2], 120);
  assert.ok(dly.delayLSec >= 0.2 && dly.delayLSec <= 0.3);
  assert.ok(dly.delayRSec > dly.delayLSec * 0.9);
  assert.ok(dly.feedbackL > 0.3 && dly.wetGain > 0.3);

  const mod = computeModulationSlotDspParams({ ...rack.slots[3], power: true });
  assert.ok(mod.rateHz > 0.1 && mod.baseDelaySec > 0.005);
  assert.ok(mod.depthSec > 0 && mod.wetGain > 0.4);
  assert.ok(mod.lfoInvertGain < 0); // default 120 deg phase gives opposite stereo polarity

  const bypassedMod = computeModulationSlotDspParams({ ...rack.slots[3], power: false });
  assert.equal(bypassedMod.wetGain, 0);
  assert.equal(bypassedMod.depthSec, 0);
});

test('resolveInsertSlotsForTarget separates CH08 INSERT_CH slots from MASTER L/R inserts', () => {
  const rack = createInitialFxRackState();
  // Default rack has FX6 = X32 Ultimo Comp inserted on CH08, FX5/7/8 inserted on Master 63
  const ch8Inserts = resolveInsertSlotsForTarget(rack, 8, X32_PLUGIN_CATALOG);
  const masterInserts = resolveInsertSlotsForTarget(rack, 63, X32_PLUGIN_CATALOG);
  const ch1Inserts = resolveInsertSlotsForTarget(rack, 1, X32_PLUGIN_CATALOG);

  assert.equal(ch8Inserts.length, 1);
  assert.equal(ch8Inserts[0].slot.insertTargetChId, 8);
  assert.equal(ch8Inserts[0].pluginDef.name, 'X32 Ultimo Comp');

  assert.ok(masterInserts.some((x) => x.slot.engine === 'X32 Fair Comp'));
  assert.ok(!masterInserts.some((x) => x.slot.engine === 'X32 Ultimo Comp'));
  assert.equal(ch1Inserts.length, 0);
});

test('extractMasterProQFilterSpecs maps 6 bands safely when bypassed or active', () => {
  const bands = createInitialProQBands();
  const bypassed = extractMasterProQFilterSpecs(bands, false);
  assert.equal(bypassed.length, 6);
  assert.ok(bypassed.every((f) => f.gain === 0));

  const active = extractMasterProQFilterSpecs(bands, true);
  assert.equal(active[0].type, 'highpass');
  assert.equal(active[1].type, 'peaking');
  assert.equal(active[5].type, 'highshelf');
  assert.ok(Math.abs(active[3].gain) > 5);
});

test('Matrix MR32 acoustic delay distance, EQ/crossover curve, presets, hydration, and source labels work accurately', () => {
  const c20 = computeSpeedOfSound(20);
  assert.ok(c20 > 343 && c20 < 344);
  const dist100ms = delayMsToDistance(100, 20);
  assert.ok(Math.abs(dist100ms.meters - 34.32) < 0.2);
  assert.ok(Math.abs(dist100ms.feet - dist100ms.meters * 3.28084) < 0.05);

  const init = createInitialMatrixMr32State();
  assert.equal(Object.keys(init.buses).length, 6);
  assert.equal(init.buses[1].name, 'FOH L');
  assert.equal(init.buses[3].lpfOn, true);

  // Sub bus has HPF at 32Hz and LPF at 105Hz -> 60Hz should be near 0dB, 2000Hz heavily attenuated
  const sub60 = evalMatrixBusCurveDb(60, init.buses[3]);
  const sub2k = evalMatrixBusCurveDb(2000, init.buses[3]);
  assert.ok(sub60 > -4);
  assert.ok(sub2k < -24);

  // Broadcast preset routes vocals & FX cleanly to MTX 6
  const bcast = applyMatrixMr32Preset(init, 'broadcast_mix');
  assert.equal(bcast.selectedMatrixId, 6);
  assert.equal(bcast.buses[6].name, 'STREAM MIX');
  assert.equal(bcast.buses[6].crosspoints.CH08?.on, true);
  assert.equal(bcast.buses[6].crosspoints.FX1?.on, true);

  // Flat reset clears delays & EQ and leaves default MAIN_LR on MTX 1-2
  const flat = applyMatrixMr32Preset(bcast, 'flat_reset');
  assert.equal(flat.buses[3].delayMs, 0);
  assert.equal(flat.buses[3].lpfOn, false);
  assert.equal(flat.buses[1].crosspoints.MAIN_LR?.on, true);

  // Hydration clamps invalid delay/EQ/fader values safely
  const hydrated = hydrateMatrixMr32State(
    {
      selectedMatrixId: 99 as unknown as 1,
      tempCelsius: 85,
      buses: {
        4: {
          ...init.buses[4],
          faderPct: 180,
          delayMs: 420,
          hpfFreq: 4,
        },
      } as unknown as typeof init.buses,
    },
    init,
  );
  assert.equal(hydrated.selectedMatrixId, 1);
  assert.equal(hydrated.tempCelsius, 50);
  assert.equal(hydrated.buses[4].faderPct, 100);
  assert.equal(hydrated.buses[4].delayMs, 150);
  assert.equal(hydrated.buses[4].hpfFreq, 18);

  const channels = createInitialChannels();
  assert.equal(formatMatrixSourceLabel('MAIN_LR', channels).code, 'MAIN L/R');
  assert.equal(formatMatrixSourceLabel('CH08', channels).code, channels[7].code);
});

import { LCD_THEME_PRESETS, normalizeLcdThemeId } from '../data/consolePresets';

test('syncChannelFxSendPatch keeps fxSend and sends[0..3] synchronized without clobbering other sends', () => {
  const ch = createInitialChannels()[7]; // CH08 LEAD
  const p1 = syncChannelFxSendPatch(ch, 64, 0);
  assert.equal(p1.fxSend, 64);
  assert.equal(p1.sends?.[0], 64);
  assert.equal(p1.sends?.[2], ch.sends[2]);

  const chUpdated = { ...ch, ...p1 };
  const p3 = syncChannelFxSendPatch(chUpdated, 52, 2);
  assert.equal(p3.fxSend, undefined);
  assert.equal(p3.sends?.[0], 64);
  assert.equal(p3.sends?.[2], 52);
});

test('computeChannelPreampLinearGain runs FX returns at unity 0 dB while preserving input headroom offset', () => {
  const channels = createInitialChannels();
  const fx1 = channels.find((c) => c.id === 33)!;
  const ch1 = channels.find((c) => c.id === 1)!;

  assert.ok(Math.abs(computeChannelPreampLinearGain(fx1) - 1.0) < 1e-6);
  const inputWithGain10 = { ...ch1, gain: 10, phase: false, heater: { ...ch1.heater, inputTrimDb: 0 } };
  assert.ok(Math.abs(computeChannelPreampLinearGain(inputWithGain10) - 1.0) < 1e-6);
});

test('LCD_THEME_PRESETS exposes 6 distinct readability palettes and normalizes unknown values safely', () => {
  assert.equal(LCD_THEME_PRESETS.length, 6);
  const ids = new Set(LCD_THEME_PRESETS.map((t) => t.id));
  assert.equal(ids.size, 6);
  assert.equal(LCD_THEME_PRESETS.find((t) => t.id === 'daylight')?.isLight, true);
  assert.equal(normalizeLcdThemeId('navy'), 'navy');
  assert.equal(normalizeLcdThemeId('daylight'), 'daylight');
  assert.equal(normalizeLcdThemeId('custom'), 'custom');
  assert.equal(normalizeLcdThemeId('unknown-theme'), 'obsidian');
  assert.equal(normalizeLcdThemeId(null), 'obsidian');
});

import { computeLcdCustomPalette, normalizeHexColor } from './dspMath';

test('computeLcdCustomPalette normalizes hex colors and picks readable contrast ink automatically', () => {
  assert.equal(normalizeHexColor('#abc'), '#aabbcc');
  assert.equal(normalizeHexColor('123456'), '#123456');
  assert.equal(normalizeHexColor('invalid', '#102033'), '#102033');

  const darkPal = computeLcdCustomPalette('#0b1628');
  assert.equal(darkPal.isLight, false);
  assert.equal(darkPal.ink, '#f8fafc');
  assert.equal(darkPal.bg, '#0b1628');

  const lightPal = computeLcdCustomPalette('#eef2f7');
  assert.equal(lightPal.isLight, true);
  assert.equal(lightPal.ink, '#0f172a');
  assert.equal(lightPal.bg, '#eef2f7');
});

import {
  parseInOutPatchState,
  pushCustomSwatchColor,
  serializeInOutPatchState,
} from './dspMath';

test('IN/OUT patch persistence helpers validate port IDs and preserve viewMode cleanly', () => {
  const defaults = {
    activeInputs: ['in-1', 'pb-l'],
    activeOutputs: ['out-1', 'out-2'],
    viewMode: 'patchbay' as const,
  };
  const serialized = serializeInOutPatchState({
    activeInputs: ['in-1', 'in-1', 'in-13', 'pb-r'],
    activeOutputs: ['out-1', 'out-6'],
    viewMode: 'ports',
  });
  const parsed = parseInOutPatchState(serialized, defaults);
  assert.deepEqual(parsed.activeInputs, ['in-1', 'in-13', 'pb-r']);
  assert.deepEqual(parsed.activeOutputs, ['out-1', 'out-6']);
  assert.equal(parsed.viewMode, 'ports');

  assert.deepEqual(parseInOutPatchState('bad-json', defaults), defaults);
  const filtered = parseInOutPatchState(
    JSON.stringify({ activeInputs: ['in-2', 'bad-id'], activeOutputs: ['out-3', 'oops'], viewMode: 'other' }),
    defaults,
  );
  assert.deepEqual(filtered.activeInputs, ['in-2']);
  assert.deepEqual(filtered.activeOutputs, ['out-3']);
  assert.equal(filtered.viewMode, 'patchbay');
});

test('pushCustomSwatchColor prepends normalized unique hex values and enforces max length', () => {
  const res = pushCustomSwatchColor(['#0b1628', '#1d1430', '#132a20'], '#1D1430', 3);
  assert.deepEqual(res, ['#1d1430', '#0b1628', '#132a20']);
  const capped = pushCustomSwatchColor(['#111111', '#222222', '#333333'], '#abc', 3);
  assert.deepEqual(capped, ['#aabbcc', '#111111', '#222222']);
});

import {
  cloneHeaterState,
  extractFxSlotClipboard,
  sanitizeDisplayPrefs,
} from './dspMath';

test('sanitizeDisplayPrefs validates theme, contrast, and custom hex color safely', () => {
  assert.equal(sanitizeDisplayPrefs(null, normalizeLcdThemeId), null);
  assert.deepEqual(
    sanitizeDisplayPrefs(
      { lcdTheme: 'custom', lcdContrast: 'bright', lcdCustomBg: '#234' },
      normalizeLcdThemeId,
    ),
    { lcdTheme: 'custom', lcdContrast: 'bright', lcdCustomBg: '#223344' },
  );
  assert.deepEqual(
    sanitizeDisplayPrefs(
      { lcdTheme: 'invalid', lcdContrast: 'weird', lcdCustomBg: 'not-hex' },
      normalizeLcdThemeId,
    ),
    { lcdTheme: 'obsidian', lcdContrast: 'normal', lcdCustomBg: '#102033' },
  );
});

test('cloneHeaterState and extractFxSlotClipboard produce isolated deep copies', () => {
  const ch = createInitialChannels()[0];
  const cloned = cloneHeaterState(ch.heater);
  assert.deepEqual(cloned, ch.heater);
  cloned.stages.sat = !ch.heater.stages.sat;
  assert.notEqual(cloned.stages.sat, ch.heater.stages.sat);

  const rack = createInitialFxRackState();
  const clip = extractFxSlotClipboard(rack.slots[3]);
  assert.equal(clip.engine, rack.slots[3].engine);
  assert.ok(!('routeMode' in clip));
  assert.ok(!('insertTargetChId' in clip));
  if (clip.echo && rack.slots[3].echo) {
    clip.echo.delayMs = 777;
    assert.notEqual(rack.slots[3].echo.delayMs, 777);
  }
});

import {
  buildMatrixBusFlatDspPatch,
  extractMatrixBusDspClipboard,
  findNextEmptySceneSlot,
} from './dspMath';

test('Matrix DSP clipboard isolates EQ bands and flat DSP resets delay, filters, polarity, and EQ', () => {
  const init = createInitialMatrixMr32State();
  const subBus = init.buses[3];
  const clip = extractMatrixBusDspClipboard(subBus);
  assert.equal(clip.lpfOn, true);
  assert.ok(!('name' in clip));
  assert.ok(!('crosspoints' in clip));
  clip.eqBands.low.gain = 9;
  assert.notEqual(subBus.eqBands.low.gain, 9);

  const flat = buildMatrixBusFlatDspPatch();
  assert.equal(flat.polarity, false);
  assert.equal(flat.delayMs, 0);
  assert.equal(flat.hpfOn, false);
  assert.equal(flat.lpfOn, false);
  assert.equal(flat.eqBands?.mid.gain, 0);
  assert.equal(flat.limiterOn, false);
});

test('findNextEmptySceneSlot picks the lowest free slot or null when all 8 are filled', () => {
  assert.equal(findNextEmptySceneSlot([], 8), 1);
  assert.equal(findNextEmptySceneSlot([1, 2, 4], 8), 3);
  assert.equal(findNextEmptySceneSlot([1, 2, 3, 4, 5, 6, 7, 8], 8), null);
});

test('computeChannelFxSendGain and countActiveFxSendChannels ensure live FX1-FX4 send routing and clean FX return defaults', () => {
  const sendGainNormal = computeChannelFxSendGain(50, {
    power: true,
    procMode: 'STEREO',
    routeMode: 'SEND_RETURN',
  });
  const sendGainParallel = computeChannelFxSendGain(50, {
    power: true,
    procMode: 'PARALLEL',
    routeMode: 'PARALLEL',
  });
  const sendGainOff = computeChannelFxSendGain(50, {
    power: false,
    procMode: 'STEREO',
    routeMode: 'SEND_RETURN',
  });
  const sendGainInsert = computeChannelFxSendGain(50, {
    power: true,
    procMode: 'STEREO',
    routeMode: 'INSERT_CH',
  });

  assert.ok(sendGainNormal > 0.4 && sendGainNormal < 0.55);
  assert.ok(sendGainParallel > sendGainNormal);
  assert.equal(sendGainOff, 0);
  assert.equal(sendGainInsert, 0);
  assert.equal(computeChannelFxSendGain(0, { power: true, procMode: 'STEREO', routeMode: 'SEND_RETURN' }), 0);

  const channels = createInitialChannels();
  assert.ok(countActiveFxSendChannels(channels, 0) > 0);
  assert.ok(countActiveFxSendChannels(channels, 1) > 0);
  assert.equal(countActiveFxSendChannels(channels, 2), 0);
  assert.equal(countActiveFxSendChannels(channels, 3), 0);

  const fxReturns = channels.filter((c) => c.kind === 'fx');
  assert.equal(fxReturns.length, 4);
  fxReturns.forEach((fx) => {
    assert.equal(fx.grpIdx, -1);
    assert.equal(fx.dcaIdx, -1);
    assert.equal(fx.compOn, false);
  });

  const mutedOnly = [
    { kind: 'input' as const, mute: true, fader: 82, fxSend: 50, sends: [50, 0, 0, 0, 0, 0, 0, 0] },
    { kind: 'input' as const, mute: false, fader: 0, fxSend: 50, sends: [50, 0, 0, 0, 0, 0, 0, 0] },
    { kind: 'input' as const, mute: false, fader: 80, fxSend: 0, sends: [0, 35, 0, 0, 0, 0, 0, 0] },
  ];
  assert.equal(countActiveFxSendChannels(mutedOnly, 0), 0);
  assert.equal(countActiveFxSendChannels(mutedOnly, 1), 1);
});

import { analyzeRoomFxCapture, buildCapturedAutoFxMode } from './dspMath';

test('analyzeRoomFxCapture detects echo delayMs, reverb decay time, and 15-band EQ from room mic frames and maps to Effects mode', () => {
  // 1) Quiet signal must be rejected cleanly
  const quietFrames = Array.from({ length: 30 }, (_, i) => ({
    timeMs: i * 40,
    rmsDb: -76,
    peakDb: -70,
    bandDb15: new Array(15).fill(-78),
    highBandDb: -80,
    lowBandDb: -75,
  }));
  const quietRes = analyzeRoomFxCapture(quietFrames, AUTO_FX_9_MODES[0], {
    captureChId: 2,
    targetModeId: 3,
    saveEqChId: 1,
    capturedAt: '12:00:00',
  });
  assert.equal(quietRes.valid, false);
  assert.ok(quietRes.reason && quietRes.reason.length > 0);

  // 2) Synthetic room signal with periodic echo pulses every 240 ms + exponential reverb tail
  const frames = Array.from({ length: 100 }, (_, i) => {
    const tMs = i * 40;
    const mod = tMs % 720;
    const p0 = Math.exp(-mod / 140) * 0.9;
    const p1 = mod >= 240 ? Math.exp(-(mod - 240) / 140) * 0.55 : 0;
    const p2 = mod >= 480 ? Math.exp(-(mod - 480) / 140) * 0.3 : 0;
    const amp = Math.max(0.005, p0 + p1 + p2);
    const rmsDb = Math.max(-65, 20 * Math.log10(amp));
    // Muddy low-mid bump at 250Hz (index 5) so analyzer should cut it
    const bandDb15 = new Array(15).fill(rmsDb - 8);
    bandDb15[5] = rmsDb - 1;
    bandDb15[10] = rmsDb - 12;
    return {
      timeMs: tMs,
      rmsDb,
      peakDb: Math.min(-1, rmsDb + 4),
      bandDb15,
      highBandDb: rmsDb - 12,
      lowBandDb: rmsDb - 2,
    };
  });

  const res = analyzeRoomFxCapture(frames, AUTO_FX_9_MODES[0], {
    captureChId: 2,
    targetModeId: 5,
    saveEqChId: 1,
    capturedAt: '12:05:10',
  });
  assert.equal(res.valid, true);
  assert.equal(res.echoDetected, true);
  assert.ok(res.echoDelayMs >= 210 && res.echoDelayMs <= 270, `expected echo ~240ms, got ${res.echoDelayMs}`);
  assert.ok(res.reverbTimeSec >= 0.55 && res.reverbTimeSec <= 5.2);
  assert.equal(res.eq15Gains.length, 15);
  assert.ok(res.eq15Gains.every((g) => g >= -9 && g <= 6));

  const modePreset = buildCapturedAutoFxMode(AUTO_FX_9_MODES[4], res);
  assert.equal(modePreset.id, 5);
  assert.equal(modePreset.roomCaptured, true);
  assert.equal(modePreset.echoDelayMs, res.echoDelayMs);
  assert.equal(modePreset.reverbTimeSec, res.reverbTimeSec);
  assert.equal(modePreset.capturedAt, '12:05:10');
});

test('consoleLink mirrors full stereo-link DSP/routing safely and summarizes signal chain accurately', () => {
  const mirror = buildStereoLinkMirrorPatch({
    fader: 76,
    pan: -80,
    eqOn: true,
    dynEqOn: true,
    dynEqFreq: 320,
    deEsserOn: true,
    deEsserFreq: 6800,
    phase: true,
    phantom48v: true,
    grpIdx: 2,
    dcaIdx: 1,
    recallSafe: true,
    sends: [40, 25, 0, 0, 50, 50, 50],
  });
  assert.equal(mirror.fader, 76);
  assert.equal(mirror.pan, 80);
  assert.equal(mirror.dynEqOn, true);
  assert.equal(mirror.dynEqFreq, 320);
  assert.equal(mirror.deEsserOn, true);
  assert.equal(mirror.deEsserFreq, 6800);
  assert.equal(mirror.phase, true);
  assert.equal(mirror.phantom48v, true);
  assert.equal(mirror.grpIdx, 2);
  assert.equal(mirror.dcaIdx, 1);
  assert.equal(mirror.recallSafe, true);
  assert.deepEqual(mirror.sends, [40, 25, 0, 0, 50, 50, 50]);

  const channels = createInitialChannels();
  const ch1 = {
    ...channels[0],
    eqOn: true,
    hpfOn: true,
    hpfFreq: 95,
    dynEqOn: true,
    deEsserOn: true,
    gateOn: true,
    compOn: true,
    grpIdx: 0,
    dcaIdx: 1,
    sends: [55, 30, 0, 0, 45, 45, 50],
    fbeNotches: [{ freq: 2400, q: 12, gain: -6, active: true }],
  };
  const summary = buildChannelSignalSummary(ch1, channels, {
    inputRouteLabel: 'USB IN',
    autoFbeActive: true,
  });
  assert.equal(summary.inputLabel, 'USB IN');
  assert.equal(summary.eqLabel, 'EQ 95');
  assert.equal(summary.dynLabel, 'DYN+DS');
  assert.equal(summary.fbeNotchCount, 1);
  assert.equal(summary.gateCompLabel, 'G+C');
  assert.equal(summary.fxSendCount, 2);
  assert.equal(summary.busLabel, 'G1·D2');
});

import {
  buildMidiPresetBindings,
  clampFineFaderStep,
  computeDuckTargetLinear,
  copyActiveAbSlotToInactive,
  isSidechainTriggerChannel,
  MIDI_CONTROLLER_PRESETS,
  swapChannelAbSlot,
  validateShowFilePayload,
} from './consoleUpgrades';

test('swapChannelAbSlot preserves independent A and B EQ/Dyn snapshots and switches live patch', () => {
  const chA = { ...createInitialChannels()[0], eqOn: true, compThr: -18, eq15Gains: Array(15).fill(2) };
  const swap1 = swapChannelAbSlot(undefined, chA);
  assert.equal(swap1.targetSlot, 'B');
  assert.equal(swap1.nextState.A.eq15Gains[0], 2);

  const chB = { ...chA, eqOn: false, compThr: -30, eq15Gains: Array(15).fill(-3) };
  const swap2 = swapChannelAbSlot(swap1.nextState, chB);
  assert.equal(swap2.targetSlot, 'A');
  assert.equal(swap2.patch.eqOn, true);
  assert.equal(swap2.patch.compThr, -18);
  assert.equal(swap2.patch.eq15Gains?.[0], 2);
  assert.equal(swap2.nextState.B.eq15Gains[0], -3);
});

test('copyActiveAbSlotToInactive clones current live EQ/Dyn baseline into both A and B slots', () => {
  const ch = { ...createInitialChannels()[1], hpfOn: true, hpfFreq: 110, eq15Gains: Array(15).fill(1.5) };
  const res = copyActiveAbSlotToInactive(undefined, ch);
  assert.equal(res.copiedTo, 'B');
  assert.equal(res.nextState.A.hpfFreq, 110);
  assert.equal(res.nextState.B.hpfFreq, 110);
  assert.notEqual(res.nextState.A.eq15Gains, res.nextState.B.eq15Gains);
});

test('buildMidiPresetBindings generates valid unique mappings for X-Touch, nanoKONTROL2, and Launchpad', () => {
  assert.equal(MIDI_CONTROLLER_PRESETS.length, 3);
  const xtouch = buildMidiPresetBindings('xtouch_compact');
  assert.equal(xtouch.length, 25); // 8*3 + master
  assert.ok(xtouch.some((b) => b.chId === 49 && b.target === 'fader' && b.cc === 9));

  const nano = buildMidiPresetBindings('nanokontrol2');
  assert.equal(nano.length, 24);
  assert.ok(nano.every((b) => b.cc >= 0 && b.cc <= 127));

  const lp = buildMidiPresetBindings('launchpad_mute');
  assert.equal(lp.length, 16);
  assert.ok(lp.every((b) => b.target === 'mute'));
});

test('isSidechainTriggerChannel respects explicit key channel and falls back cleanly to auto vocal', () => {
  const channels = createInitialChannels();
  const ch1 = channels[0];
  const ch12 = { ...channels[11], mute: false, inputSource: 'LINE' };
  const ch12Muted = { ...ch12, mute: true };

  // Explicit key channel CH12
  assert.equal(isSidechainTriggerChannel(ch12, 12, true), true);
  assert.equal(isSidechainTriggerChannel(ch1, 12, false), false);
  assert.equal(isSidechainTriggerChannel(ch12Muted, 12, false), false);

  // Auto vocal mode (null key)
  assert.equal(isSidechainTriggerChannel({ ...ch1, mute: false }, null, false), true);
  assert.equal(isSidechainTriggerChannel(ch12, null, true), false);
});

test('computeDuckTargetLinear clamps duck depth safely and returns unity when inactive', () => {
  assert.equal(computeDuckTargetLinear(false, 12), 1.0);
  assert.ok(Math.abs(computeDuckTargetLinear(true, 6) - Math.pow(10, -6 / 20)) < 1e-6);
  assert.ok(Math.abs(computeDuckTargetLinear(true, 40, 0, 24) - Math.pow(10, -24 / 20)) < 1e-6);
});

test('clampFineFaderStep and validateShowFilePayload enforce safe bounds and payload shape', () => {
  assert.equal(clampFineFaderStep(50, 2.5, true), 50.5);
  assert.equal(clampFineFaderStep(99.8, 2.5, false), 100);
  assert.equal(clampFineFaderStep(0.2, -2.5, false), 0);

  assert.equal(validateShowFilePayload(null).ok, false);
  assert.equal(validateShowFilePayload({ version: '1.0' }).ok, false);
  const okRes = validateShowFilePayload({ version: '2.1', channels: [{ id: 1 }] });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.channelCount, 1);
  assert.equal(okRes.version, '2.1');
});

import {
  buildMixerOscAddress,
  detectSoundcardSpec,
  getLatencyHealth,
  getRecommendedLowLatencyProfile,
  inferMixerProfileFromPort,
  MIXER_OSC_PROFILES,
  resolveAudioLatencyConfig,
} from './hardwareProfiles';

test('MIXER_OSC_PROFILES configures accurate ports and channel limits for X32/M32, XR12/MR12, and XR18/MR18', () => {
  assert.equal(MIXER_OSC_PROFILES.length, 3);
  assert.equal(inferMixerProfileFromPort(10023), 'x32_m32');
  assert.equal(inferMixerProfileFromPort(10024), 'xr12_mr12');

  assert.equal(buildMixerOscAddress('x32_m32', 24, 'fader'), '/ch/24/mix/fader');
  assert.equal(buildMixerOscAddress('xr12_mr12', 24, 'fader'), '/ch/12/mix/fader');
  assert.equal(buildMixerOscAddress('xr18_mr18', 18, 'mute'), '/ch/18/mix/on');
  assert.equal(buildMixerOscAddress('xr12_mr12', 0, 'gain'), '/headamp/01/gain');
});

test('detectSoundcardSpec identifies major USB soundcards and digital mixers accurately', () => {
  assert.equal(detectSoundcardSpec('Midas M32R DN32-Live').recommendedSplit, 'MULTI_CH');
  assert.equal(detectSoundcardSpec('Behringer XR18 USB Audio').recommendedProfile, 'LOW_LATENCY');
  assert.equal(detectSoundcardSpec('Midas MR12').brand, 'XR12/MR12');
  assert.equal(detectSoundcardSpec('Focusrite Scarlett 2i2 4th Gen').recommendedSplit, 'STEREO_SPLIT');
  assert.equal(detectSoundcardSpec('Focusrite Scarlett 18i20').recommendedSplit, 'MULTI_CH');
  assert.equal(detectSoundcardSpec('Icon Upod Nano').brand, 'LIVE USB');
  assert.equal(detectSoundcardSpec('Alctron U16K MK3').brand, 'LIVE USB');
  assert.equal(detectSoundcardSpec('Steinberg UR22C').brand, 'STUDIO USB');
  assert.equal(detectSoundcardSpec('EDIROL UA-25EX').brand, 'EDIROL/UA');
  assert.equal(detectSoundcardSpec('EDIROL UA-25EX').recommendedProfile, 'WASAPI_44K');
  assert.equal(detectSoundcardSpec('EDIROL UA-25EX').recommendedSplit, 'STEREO_SPLIT');
  assert.equal(detectSoundcardSpec('EDIROL UA-25EX').isLegacyUsb, true);
  assert.equal(detectSoundcardSpec('Roland UA25EX USB Audio').brand, 'EDIROL/UA');
  assert.equal(detectSoundcardSpec('Unknown USB Audio Device').brand, 'GENERIC');
});

import { createInitialDriveRackState, createInitialGeqState } from '../data/consolePresets';

test('default signal flow prevents comb-filtering, muffled static notches, and over-compressed FX/vocals', () => {
  const drive = createInitialDriveRackState();
  assert.equal(drive.sub.delayMs, 0);
  assert.equal(drive.mid.delayMs, 0);
  assert.equal(drive.high.delayMs, 0);

  const geq = createInitialGeqState();
  assert.equal(geq.subAlign.delayMs, 0);

  const channels = createInitialChannels();
  const lead = channels.find((c) => c.id === 8)!;
  assert.equal(lead.heater.stages.cleaner, false);
  assert.equal(lead.heater.stages.sat, false);
  assert.equal(lead.gateOn, false);
  assert.equal(lead.compOn, false);
  assert.equal(lead.xtecInsert, false);
  assert.ok(lead.compThr >= -12);
  assert.ok(lead.gateThr <= -60);

  const fxReturns = channels.filter((c) => c.kind === 'fx');
  assert.equal(fxReturns.length, 4);
  for (const fx of fxReturns) {
    assert.equal(fx.eqOn, false);
    assert.equal(fx.heater.stages.sat, false);
    assert.equal(fx.heater.stages.comp, false);
    assert.equal(fx.heater.stages.cleaner, false);
  }

  const rack = createInitialFxRackState();
  assert.equal(rack.slots[6].ratio, '4:1');
  assert.equal(rack.slots[1].power, true);
  assert.equal(rack.slots[2].power, true);
  assert.equal(rack.slots[3].power, false);
  assert.equal(rack.slots[4].power, false);
});

import {
  buildRawMicCleanPatch,
  isChannelRawMicClean,
  sanitizeLegacyAudioAutosave,
} from './dspMath';

test('buildRawMicCleanPatch and sanitizeLegacyAudioAutosave guarantee crystal-clear raw mic path', () => {
  const dirty = createInitialChannels().find((c) => c.id === 8)!;
  dirty.hpfOn = true;
  dirty.lpfOn = true;
  dirty.gateOn = true;
  dirty.compOn = true;
  dirty.eqOn = true;
  dirty.deEsserOn = true;
  dirty.dynEqOn = true;
  dirty.xtecInsert = true;
  dirty.fxSend = 42;
  dirty.sends = [42, 30, 10, 5, 20, 20, 0, 0];
  dirty.fbeNotches = [{ freq: 1200, q: 12, gain: -8, active: true, source: 'fbe' }];
  dirty.heater.stages = {
    sat: true,
    tone: true,
    eq: true,
    cleaner: true,
    transients: true,
    comp: true,
    clipper: true,
  };

  assert.equal(isChannelRawMicClean(dirty), false);
  const patched = { ...dirty, ...buildRawMicCleanPatch(dirty) };
  assert.equal(isChannelRawMicClean(patched), true);
  assert.equal(patched.fxSend, 0);
  assert.equal(patched.sends[0], 0);
  assert.equal(patched.sends[4], 20); // preserves monitor send
  assert.equal(patched.fbeNotches?.length, 0);

  const sanitized = sanitizeLegacyAudioAutosave({
    channels: [dirty],
    fxRackState: createInitialFxRackState(),
    roomEqActive: true,
    autoDucking: true,
    usbAudioPrefs: { splitMode: 'STEREO_SPLIT' } as never,
  });
  assert.ok(sanitized);
  assert.equal(sanitized.roomEqActive, false);
  assert.equal(sanitized.autoDucking, false);
  assert.equal(sanitized.usbAudioPrefs?.splitMode, 'MONO');
  assert.equal(sanitized.channels?.[0].gateOn, false);
  assert.equal(sanitized.channels?.[0].compOn, false);
  assert.equal(sanitized.channels?.[0].eqOn, false);
  assert.equal(sanitized.channels?.[0].hpfOn, false);
  assert.equal(sanitized.channels?.[0].deEsserOn, false);
  assert.equal(sanitized.channels?.[0].fxSend, 0);
  assert.equal(sanitized.channels?.[0].sends?.[0], 0);
  assert.equal(sanitized.channels?.[0].heater?.stages?.transients, false);
  assert.equal(sanitized.fxRackState?.slots[5].pluginParams?.mix, 0);
  assert.equal(sanitized.fxRackState?.slots[7].pluginParams?.bigBottom, 0);
});

test('resolveAudioLatencyConfig, getLatencyHealth, and getRecommendedLowLatencyProfile optimize safely per soundcard', () => {
  const ultra = resolveAudioLatencyConfig('ULTRA_LOW_LATENCY', 0);
  assert.equal(ultra.sampleRate, 48000);
  assert.equal(ultra.latencyHint, 'interactive');
  assert.equal(ultra.idealInputLatencySec, 0);
  assert.ok(ultra.targetMs <= 3);

  const explicit32 = resolveAudioLatencyConfig('ULTRA_LOW_LATENCY', 32);
  assert.equal(explicit32.effectiveBufferSamples, 32);
  assert.equal(explicit32.targetMs, 0.7);

  const explicit128 = resolveAudioLatencyConfig('WASAPI_48K', 128);
  assert.equal(explicit128.sampleRate, 48000);
  assert.equal(explicit128.effectiveBufferSamples, 128);
  assert.equal(explicit128.targetMs, 2.7);
  assert.equal(explicit128.latencyHint, Number((128 / 48000).toFixed(5)));

  const custom15 = resolveAudioLatencyConfig('WASAPI_48K', 0, 1.5);
  assert.equal(custom15.targetMs, 1.5);
  assert.equal(custom15.effectiveBufferSamples, 72);
  assert.equal(custom15.latencyHint, 0.0015);

  const customClampLow = resolveAudioLatencyConfig('WASAPI_48K', 0, 0.1);
  assert.equal(customClampLow.targetMs, 0.5);

  const customClampHigh = resolveAudioLatencyConfig('WASAPI_48K', 0, 99);
  assert.equal(customClampHigh.targetMs, 40.0);

  const usb11Auto = resolveAudioLatencyConfig('WASAPI_44K', 0);
  assert.equal(usb11Auto.sampleRate, 44100);
  assert.equal(usb11Auto.latencyHint, 'balanced');

  const usb11Buf256 = resolveAudioLatencyConfig('WASAPI_44K', 256);
  assert.equal(usb11Buf256.sampleRate, 44100);
  assert.equal(usb11Buf256.effectiveBufferSamples, 256);
  assert.equal(usb11Buf256.targetMs, 5.8);

  assert.equal(getLatencyHealth(5.2).tier, 'ultra');
  assert.equal(getLatencyHealth(10.6).tier, 'low');
  assert.equal(getLatencyHealth(18.0).tier, 'mid');
  assert.equal(getLatencyHealth(32.0).tier, 'high');

  const recModern = getRecommendedLowLatencyProfile('Focusrite Scarlett 2i2 4th Gen');
  assert.equal(recModern.profile, 'ULTRA_LOW_LATENCY');
  assert.equal(recModern.bufferSamples, 128);
  assert.equal(recModern.isLegacyUsb, false);

  const recLegacy = getRecommendedLowLatencyProfile('EDIROL UA-25EX');
  assert.equal(recLegacy.profile, 'WASAPI_44K');
  assert.equal(recLegacy.bufferSamples, 256);
  assert.equal(recLegacy.isLegacyUsb, true);
});
