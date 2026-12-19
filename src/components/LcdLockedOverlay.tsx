import React from 'react';
import { APP_LOGO_URL } from '../data/consolePresets';

interface LcdLockedOverlayProps {
  title: string;
  subtitle: string;
  serial: string;
  onUnlockClick: () => void;
}

export const LcdLockedOverlay: React.FC<LcdLockedOverlayProps> = ({
  title,
  subtitle,
  serial,
  onUnlockClick,
}) => {
  return (
    <div
      data-testid="lcd-license-lock"
      className="absolute inset-0 z-20 flex items-center justify-center bg-[#04070d]/82 backdrop-blur-[2px] p-4 rounded"
    >
      <div className="max-w-md w-full bg-[#0b101b] border border-amber-400/70 rounded-lg p-4 shadow-2xl flex flex-col items-center text-center gap-2.5">
        <img
          src={APP_LOGO_URL}
          alt="HTNpro"
          className="w-16 h-16 object-contain drop-shadow-[0_0_16px_rgba(56,189,248,0.45)]"
        />
        <div className="px-2.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/50 text-amber-300 text-[9px] font-extrabold tracking-wider uppercase">
          🔒 CHỨC NĂNG BỊ KHÓA — CẦN KEY OFFLINE
        </div>
        <h3 className="text-sm font-extrabold text-white tracking-tight">{title}</h3>
        <p className="text-[11px] text-slate-300 leading-relaxed">{subtitle}</p>
        <div className="w-full bg-[#060910] border border-slate-800 rounded px-2.5 py-1.5 flex items-center justify-between text-[10px] font-mono-tech">
          <span className="text-slate-400">Serial thiết bị:</span>
          <span className="text-sky-300 font-bold">{serial}</span>
        </div>
        <button
          type="button"
          onClick={onUnlockClick}
          className="hw-btn active-orange px-4 py-1.5 rounded text-xs font-extrabold tracking-wide cursor-pointer"
        >
          🔑 Nhập Key Kích Hoạt Offline
        </button>
      </div>
    </div>
  );
};
