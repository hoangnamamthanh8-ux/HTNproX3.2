import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Cài HTNproX X32 thành ứng dụng trên điện thoại / máy tính bảng"
        className={`io4d-btn3d io4d-btn-dark px-2.5 py-1 text-[7.3px] text-emerald-200 border border-emerald-400/55 whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${className}`}
      >
        <Download className="w-3 h-3" />
        Cài App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Hướng dẫn cài HTNproX X32 ra màn hình chính iPhone / iPad"
          className={`io4d-btn3d io4d-btn-dark px-2.5 py-1 text-[7.3px] text-sky-200 border border-sky-400/50 whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${className}`}
        >
          <Download className="w-3 h-3" />
          Cài iPhone/iPad
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-xl bg-[#0e1522] border border-sky-400/40 p-5 shadow-2xl text-slate-100">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-extrabold tracking-wide text-sky-300">
                  Cài App trên iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 rounded hover:bg-slate-800 text-slate-400"
                  aria-label="Đóng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-xs space-y-2.5 text-slate-200 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="shrink-0 w-5 h-5 rounded-full bg-sky-500/20 text-sky-300 font-bold flex items-center justify-center text-[11px]">
                    1
                  </span>
                  <span>
                    Mở trang này bằng <strong>Safari</strong>, sau đó bấm nút{' '}
                    <strong className="inline-flex items-center gap-1 text-sky-300">
                      <Share className="w-3 h-3" /> Chia sẻ
                    </strong>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="shrink-0 w-5 h-5 rounded-full bg-sky-500/20 text-sky-300 font-bold flex items-center justify-center text-[11px]">
                    2
                  </span>
                  <span>
                    Cuộn xuống và chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="shrink-0 w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold flex items-center justify-center text-[11px]">
                    3
                  </span>
                  <span>
                    Mở icon <strong>HTNproX X32</strong> từ màn hình chính, vào{' '}
                    <strong>Setup → Mic máy</strong> để test micro trực tiếp.
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
