import React from 'react';
import {
  FxActiveSlot,
  FxRackState,
  FxSlotId,
  FxSlotState,
  MixerChannel,
  XtecSideState,
  XtecState,
} from '../../types/mixer';
import { IqReverb3DView } from './IqReverb3DView';
import { MeterTickPayload } from './MetersHomeView';

interface EffectsViewProps {
  channels: MixerChannel[];
  selectedChId: number;
  bpm: number;
  fxRack: FxRackState;
  xtec: XtecState;
  licenseActivated: boolean;
  licenseSerial: string;
  onOpenLicenseModal: () => void;
  onSelectSlot: (slot: FxActiveSlot) => void;
  onToggleSlotPower: (slot: FxSlotId) => void;
  onUpdateSlot: (
    slot: FxSlotId,
    patch: Partial<FxSlotState> | ((prev: FxSlotState) => Partial<FxSlotState>),
  ) => void;
  sendsOnFaderIdx?: number | null;
  onToggleSof?: (idx: number) => void;
  onUpdateChannelSend?: (chId: number, slotIdx: number, pct: number) => void;
  onToggleFxReturnMute?: (fxChId: number) => void;
  onChangeFxReturnFader?: (fxChId: number, pct: number) => void;
  onRenameFxFader?: (fxChId: number, name: string) => void;
  onSelectVocalPreset: (preset: 'pop' | 'bolero' | 'live') => void;
  onToggleVocalStage: (id: number) => void;
  onApplyVocalChain: (chId: number) => void;
  onSelectTargetCh: (chId: number) => void;
  onUpdateXtec: (updater: (prev: XtecState) => XtecState) => void;
  onUpdateXtecSide: (patch: Partial<XtecSideState>) => void;
  onResetCapturedMode?: (modeId: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9) => void;
  onEnsureAudio?: () => void;
  registerTick: (cb: ((info: MeterTickPayload) => void) | null) => void;
}

export const EffectsView: React.FC<EffectsViewProps> = ({
  channels,
  selectedChId,
  bpm,
  fxRack,
  sendsOnFaderIdx = null,
  onSelectSlot,
  onUpdateSlot,
  onToggleSof,
  onUpdateChannelSend,
  onToggleFxReturnMute,
  onChangeFxReturnFader,
  onRenameFxFader,
  onEnsureAudio,
}) => {
  const activeSlot = fxRack.activeSlot;
  const revSlotId: FxSlotId = activeSlot !== 'XTEC' && activeSlot <= 4 ? activeSlot : 1;

  return (
    <IqReverb3DView
      channels={channels}
      selectedChId={selectedChId}
      fxRack={fxRack}
      activeSlotId={revSlotId}
      bpm={bpm}
      sendsOnFaderIdx={sendsOnFaderIdx}
      onSelectSlot={(sid) => onSelectSlot(sid)}
      onUpdateSlot={onUpdateSlot}
      onToggleSof={onToggleSof}
      onUpdateChannelSend={onUpdateChannelSend}
      onToggleFxReturnMute={onToggleFxReturnMute}
      onChangeFxReturnFader={onChangeFxReturnFader}
      onRenameFxFader={onRenameFxFader}
      onEnsureAudio={onEnsureAudio}
    />
  );
};
