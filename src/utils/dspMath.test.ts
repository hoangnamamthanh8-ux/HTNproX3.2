import test from 'node:test';
import assert from 'node:assert/strict';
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
  getLinkPartner,
  getActiveBankLayout,
  getMuteGroupChannelIds,
  scoreAudioInputDevice,
  shadeHexColor,
  getContrastInkForHex,
  encodeStereoWavBuffer,
  DEFAULT_RECALL_SCOPE,
  applySceneWithScope,
  parseMidiCcMessage,
  encodeOscMessage,
} from './dspMath';
import { createInitialChannels } from '../data/consolePresets';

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
});

test('bank layers, stereo link partners, and mute groups resolve properly across 63 channels', () => {
  const channels = createInitialChannels();
  assert.equal(channels.length, 63);

  const bank12Fx = getActiveBankLayout(channels, '1-12fx');
  assert.equal(bank12Fx.left.length, 6);
  assert.equal(bank12Fx.mid.length, 6);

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

test('scoreAudioInputDevice ranks USB interfaces and OS loopbacks above built-in mics', () => {
  const builtIn = scoreAudioInputDevice({ label: 'MacBook Pro Microphone', deviceId: 'built1' }, { isMac: true });
  const usb = scoreAudioInputDevice({ label: 'Behringer X-USB 32CH (1397:0508)', deviceId: 'usb1' }, { isMac: true });
  const lpb = scoreAudioInputDevice({ label: 'BlackHole 2ch', deviceId: 'bh1' }, { isMac: true });
  assert.ok(usb.score > builtIn.score);
  assert.ok(lpb.isMacLoopback && lpb.score > builtIn.score);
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
} from './dspMath';
import { AUTO_FX_9_MODES } from '../data/consolePresets';

test('multi-device input and output route upserts allow simultaneous independent assignments', () => {
  let inputs = upsertMultiInputRoute([], 'usb-mic-1', { label: 'Scarlett 2i2', chId: 8, enabled: true });
  inputs = upsertMultiInputRoute(inputs, 'lpb-1', { label: 'BlackHole 2ch', chId: 11, enabled: true });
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
});

