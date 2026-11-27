import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        <span>{compact ? 'Install' : 'Install App'}</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-2 text-xs font-medium text-slate-200 hover:border-indigo-500/60 hover:text-white transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer"
      >
        <Smartphone className="w-3.5 h-3.5 text-indigo-400" />
        <span>{compact ? 'App' : isIOS ? 'Install iOS' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Install HUMAN VOICE AI STUDIO"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#111524] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-white font-display">
                  Install HUMAN VOICE AI STUDIO
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  Run as a standalone app on Android or iOS
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm text-slate-300 leading-relaxed">
              {isIOS ? (
                <>
                  <p>1. Open this studio in <strong className="text-white">Safari</strong>.</p>
                  <p>2. Tap the <strong className="text-white">Share</strong> icon in the browser toolbar.</p>
                  <p>3. Scroll down and select <strong className="text-white">Add to Home Screen</strong>.</p>
                </>
              ) : (
                <>
                  <p>1. Open this studio in <strong className="text-white">Chrome for Android</strong> or desktop Edge/Chrome.</p>
                  <p>2. Open the browser menu (<strong className="text-white">⋮</strong>) and tap <strong className="text-white">Install app</strong> or <strong className="text-white">Add to Home screen</strong>.</p>
                  <p className="text-xs text-slate-400">
                    Note: If viewing inside an embedded preview frame, open the shared app URL in a standalone browser tab for the native Android install prompt to appear.
                  </p>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-500 transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 md:bottom-4 left-4 z-40 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-950/95 px-3.5 py-2 text-xs font-medium text-amber-200 shadow-lg backdrop-blur-md">
      <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <span>Offline — Edge Neural TTS requires internet. Browser Speech Preview & local History remain available.</span>
    </div>
  );
};
