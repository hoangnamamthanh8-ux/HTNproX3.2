import { MidiBinding } from '../types/mixer';
import { parseMidiCcMessage } from '../utils/dspMath';

export interface MidiScanResult {
  supported: boolean;
  inputs: { id: string; name: string }[];
  outputs: { id: string; name: string }[];
}

type MidiCcCallback = (info: {
  deviceName: string;
  midiChannel: number;
  cc: number;
  value: number;
  pct: number;
}) => void;

type MidiStateChangeCallback = (devices: MidiScanResult) => void;

class WebMidiController {
  private access: MIDIAccess | null = null;
  private onCcCallback: MidiCcCallback | null = null;
  private onStateChangeCallback: MidiStateChangeCallback | null = null;

  async connect(onCc: MidiCcCallback, onStateChange?: MidiStateChangeCallback): Promise<MidiScanResult> {
    this.onCcCallback = onCc;
    if (onStateChange) this.onStateChangeCallback = onStateChange;
    if (typeof navigator === 'undefined' || !('requestMIDIAccess' in navigator)) {
      return { supported: false, inputs: [], outputs: [] };
    }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.bindInputs();
      this.access.onstatechange = () => {
        this.bindInputs();
        this.onStateChangeCallback?.(this.getDevices());
      };
      return this.getDevices();
    } catch {
      return { supported: false, inputs: [], outputs: [] };
    }
  }

  getDevices(): MidiScanResult {
    if (!this.access) {
      const supported = typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
      return { supported, inputs: [], outputs: [] };
    }
    const inputs: { id: string; name: string }[] = [];
    const outputs: { id: string; name: string }[] = [];
    this.access.inputs.forEach((inp) => {
      inputs.push({ id: inp.id, name: inp.name || inp.manufacturer || 'MIDI In' });
    });
    this.access.outputs.forEach((out) => {
      outputs.push({ id: out.id, name: out.name || out.manufacturer || 'MIDI Out' });
    });
    return { supported: true, inputs, outputs };
  }

  private bindInputs() {
    if (!this.access) return;
    this.access.inputs.forEach((inp) => {
      inp.onmidimessage = (ev: MIDIMessageEvent) => {
        if (!ev.data || !this.onCcCallback) return;
        const parsed = parseMidiCcMessage(ev.data);
        if (!parsed) return;
        this.onCcCallback({
          deviceName: inp.name || 'MIDI In',
          ...parsed,
        });
      };
    });
  }

  sendCcFeedback(binding: MidiBinding, pct: number) {
    if (!this.access) return;
    const status = 0xb0 | ((binding.midiChannel - 1) & 0x0f);
    const val = Math.max(0, Math.min(127, Math.round((pct / 100) * 127)));
    this.access.outputs.forEach((out) => {
      try {
        out.send([status, binding.cc & 0x7f, val]);
      } catch {
        // Ignore disconnected output
      }
    });
  }
}

export const midiController = new WebMidiController();
