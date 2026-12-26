import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, Smartphone, Wifi, WifiOff, RefreshCw, Monitor } from 'lucide-react';

export interface LocalNetInterface {
  name: string;
  address: string;
  subnetPrefix: string;
}

export type RemoteSyncRole = 'host' | 'remote';
export type RemoteSyncStatus = 'off' | 'connecting' | 'live' | 'error';

interface RemoteSyncModalProps {
  enabled: boolean;
  role: RemoteSyncRole;
  status: RemoteSyncStatus;
  clientCount: number;
  lastSyncAt: string | null;
  errorText: string | null;
  localInterfaces: LocalNetInterface[];
  onToggleEnabled: () => void;
  onChangeRole: (role: RemoteSyncRole) => void;
  onRefreshInfo: () => void;
  onOpenMobileView: () => void;
  onClose: () => void;
}

export const RemoteSyncModal: React.FC<RemoteSyncModalProps> = ({
  enabled,
  role,
  status,
  clientCount,
  lastSyncAt,
  errorText,
  localInterfaces,
  onToggleEnabled,
  onChangeRole,
  onRefreshInfo,
  onOpenMobileView,
  onClose,
}) => {
  const [selectedIp, setSelectedIp] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (localInterfaces.length > 0 && !localInterfaces.some((i) => i.address === selectedIp)) {
      setSelectedIp(localInterfaces[0].address);
    }
  }, [localInterfaces, selectedIp]);

  const remoteUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const loc = window.location;
    if (selectedIp) {
      const portPart = loc.port ? `:${loc.port}` : '';
      return `${loc.protocol}//${selectedIp}${portPart}/?remote=1`;
    }
    return `${loc.origin}/?remote=1`;
  }, [selectedIp]);

  useEffect(() => {
    let cancelled = false;
    if (!remoteUrl) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(remoteUrl, {
      width: 210,
      margin: 1,
      color: { dark: '#0b1220', light: '#f8fafc' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [remoteUrl]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(remoteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback: ignore if clipboard blocked
    }
  };

  const statusMeta =
    status === 'live'
      ? { label: 'ĐANG ĐỒNG BỘ', cls: 'border-emerald-500/70 bg-emerald-950/50 text-emerald-300', dot: 'bg-emerald-400' }
      : status === 'connecting'
        ? { label: 'ĐANG KẾT NỐI...', cls: 'border-amber-500/70 bg-amber-950/40 text-amber-300', dot: 'bg-amber-400 animate-pulse' }
        : status === 'error'
          ? { label: 'LỖI KẾT NỐI', cls: 'border-rose-500/70 bg-rose-950/50 text-rose-300', dot: 'bg-rose-400' }
          : { label: 'ĐANG TẮT', cls: 'border-slate-700 bg-slate-900/70 text-slate-400', dot: 'bg-slate-500' };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3"
      onClick={onClose}
    >
      <div
        className="app-popup-surface w-full max-w-xl rounded-2xl border border-sky-500/45 bg-gradient-to-b from-[#0f1626] via-[#090d16] to-[#05070c] shadow-[0_28px_80px_rgba(0,0,0,0.92)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-800/90">
          <div className="flex items-center gap-2.5">
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center border ${enabled ? 'bg-emerald-500/15 border-emerald-400/60 text-emerald-300' : 'bg-slate-900 border-slate-700 text-slate-400'}`}>
              {enabled ? <Wifi size={16} /> : <WifiOff size={16} />}
            </div>
            <div>
              <h2 className="text-sm font-extrabold tracking-wide text-slate-100">
                ĐIỀU KHIỂN TỪ XA WI-FI / LAN
              </h2>
              <p className="text-[10px] text-slate-400">
                Đồng bộ hai chiều fader, Mute, Drive 3-Way và Scene với iPad / Điện thoại cùng mạng Wi-Fi
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ điều khiển từ xa"
            className="w-7 h-7 rounded-full bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="p-4 flex flex-col sm:flex-row gap-4">
          {/* QR Code Panel */}
          <div className="flex flex-col items-center justify-center gap-2 shrink-0 bg-slate-950/70 border border-slate-800 rounded-xl p-3">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="Mã QR kết nối điều khiển từ xa HTNproX X32"
                className="w-[172px] h-[172px] rounded-lg border border-slate-700 bg-white"
              />
            ) : (
              <div className="w-[172px] h-[172px] rounded-lg border border-dashed border-slate-700 flex items-center justify-center text-[10px] text-slate-400">
                Đang tạo mã QR...
              </div>
            )}
            <span className="text-[9.5px] font-mono-tech text-slate-400 text-center">
              Quét bằng camera iPad / Điện thoại
            </span>
          </div>

          {/* Controls & Info */}
          <div className="flex-1 min-w-0 flex flex-col gap-3">
            {/* Enable Switch + Status */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={onToggleEnabled}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border cursor-pointer transition flex items-center gap-1.5 ${
                  enabled
                    ? 'bg-emerald-600/90 border-emerald-400 text-white shadow-[0_0_18px_rgba(16,185,129,0.35)]'
                    : 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {enabled ? <Wifi size={13} /> : <WifiOff size={13} />}
                {enabled ? 'ĐANG BẬT ĐỒNG BỘ' : 'BẬT ĐỒNG BỘ WI-FI'}
              </button>
              <span className={`px-2 py-1 rounded border text-[9px] font-mono-tech font-bold flex items-center gap-1.5 ${statusMeta.cls}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} />
                {statusMeta.label}
              </span>
            </div>

            {/* Role Toggle */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onChangeRole('host')}
                className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                  role === 'host'
                    ? 'bg-sky-600/30 border-sky-400 text-sky-200'
                    : 'bg-slate-900/70 border-slate-700 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Monitor size={12} />
                Máy chính (Host)
              </button>
              <button
                type="button"
                onClick={() => onChangeRole('remote')}
                className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition ${
                  role === 'remote'
                    ? 'bg-amber-600/25 border-amber-400 text-amber-200'
                    : 'bg-slate-900/70 border-slate-700 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Smartphone size={12} />
                Điều khiển (iPad)
              </button>
            </div>

            {/* Network Interface + URL */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[9.5px] font-bold text-slate-400 uppercase">Địa chỉ kết nối LAN</span>
                <button
                  type="button"
                  onClick={onRefreshInfo}
                  className="text-[9px] text-sky-300 hover:text-sky-200 flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw size={10} />
                  Làm mới IP
                </button>
              </div>
              {localInterfaces.length > 1 && (
                <select
                  aria-label="Chọn card mạng Wi-Fi / LAN"
                  value={selectedIp}
                  onChange={(e) => setSelectedIp(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-md px-2 py-1 text-[10px] font-mono-tech text-slate-200"
                >
                  {localInterfaces.map((ifc) => (
                    <option key={`${ifc.name}-${ifc.address}`} value={ifc.address}>
                      {ifc.name}: {ifc.address}
                    </option>
                  ))}
                </select>
              )}
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  readOnly
                  value={remoteUrl}
                  aria-label="Đường dẫn điều khiển từ xa"
                  className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded-md px-2 py-1.5 text-[10px] font-mono-tech text-sky-300 select-all"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="px-2.5 py-1.5 rounded-md bg-slate-800 border border-slate-600 text-slate-100 text-[10px] font-bold flex items-center gap-1 hover:bg-slate-700 cursor-pointer shrink-0"
                >
                  {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                  {copied ? 'Đã chép' : 'Copy'}
                </button>
              </div>
            </div>

            {/* Telemetry row */}
            <div className="flex items-center justify-between text-[9.5px] font-mono-tech bg-slate-950/70 border border-slate-800 rounded-lg px-2.5 py-1.5">
              <span className="text-slate-300">
                Thiết bị đang kết nối: <strong className="text-emerald-300">{clientCount}</strong>
              </span>
              <span className="text-slate-400">
                {lastSyncAt ? `Lần cuối: ${lastSyncAt}` : 'Chưa có gói đồng bộ'}
              </span>
            </div>

            {errorText && (
              <div className="text-[9.5px] text-rose-300 bg-rose-950/40 border border-rose-500/40 rounded-lg px-2.5 py-1.5">
                {errorText}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                if (!enabled) onToggleEnabled();
                onOpenMobileView();
                onClose();
              }}
              className="mt-auto px-3 py-2 rounded-lg bg-sky-600/25 border border-sky-400/70 text-sky-200 hover:bg-sky-600/35 text-[11px] font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Smartphone size={14} />
              Mở giao diện điều khiển cảm ứng (iPad / Điện thoại)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
