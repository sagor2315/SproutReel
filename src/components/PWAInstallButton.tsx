import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

const BANNER_DISMISSED_KEY = 'sproutreel_install_banner_dismissed';

const InstallGuideDialog: React.FC<{ isIOS: boolean; onClose: () => void }> = ({
  isIOS,
  onClose,
}) => (
  <div
    className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
    role="dialog"
    aria-modal="true"
    aria-label="Install SproutReel on your phone"
  >
    <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900">Install SproutReel</h3>
            <p className="text-xs text-slate-500">Full-screen app on your home screen</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close install guide"
          className="min-h-[36px] min-w-[36px] rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {isIOS ? (
        <ol className="text-sm text-slate-700 space-y-2 list-decimal list-inside leading-relaxed">
          <li>
            Tap the <strong>Share</strong> button in Safari.
          </li>
          <li>
            Scroll down and choose <strong>Add to Home Screen</strong>.
          </li>
          <li>
            Tap <strong>Add</strong> to launch SproutReel fullscreen.
          </li>
        </ol>
      ) : (
        <ol className="text-sm text-slate-700 space-y-2 list-decimal list-inside leading-relaxed">
          <li>
            Make sure this link is opened in <strong>Google Chrome</strong> (not WhatsApp, Messenger, or another in-app browser).
          </li>
          <li>
            Tap Chrome&apos;s <strong>⋮ Menu</strong> button in the top-right corner.
          </li>
          <li>
            Tap <strong>Install app</strong> (or <strong>Add to Home screen</strong>).
          </li>
          <li>
            SproutReel will install with its own icon and open fullscreen without a browser bar.
          </li>
        </ol>
      )}

      <button
        type="button"
        onClick={onClose}
        className="w-full min-h-[44px] rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition-colors"
      >
        Got it
      </button>
    </div>
  </div>
);

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={
          compact
            ? 'min-h-[40px] px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0'
            : 'w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-xs font-bold flex items-center justify-center gap-2 transition-colors whitespace-nowrap'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{isInstallable ? 'Install Android App' : 'Install on Phone'}</span>
      </button>

      {showGuide && (
        <InstallGuideDialog isIOS={isIOS} onClose={() => setShowGuide(false)} />
      )}
    </>
  );
};

export const PWAInstallBanner: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (isInstalled || dismissed) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(BANNER_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage restrictions
    }
  };

  const handleInstall = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <div className="lg:hidden shrink-0 z-30 bg-sky-600 text-white px-3 py-2 flex items-center justify-between gap-2.5 shadow-sm">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="/pwa-192x192.png"
            alt=""
            className="w-7 h-7 rounded-lg bg-white/10 shrink-0"
          />
          <p className="text-xs font-bold truncate">
            Install SproutReel App
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleInstall}
            className="min-h-[34px] px-3 py-1 rounded-lg bg-white text-sky-700 hover:bg-sky-50 text-xs font-extrabold flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>Install</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Hide install bar"
            className="min-h-[34px] min-w-[30px] rounded-lg text-white/85 hover:bg-white/15 flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {showGuide && (
        <InstallGuideDialog isIOS={isIOS} onClose={() => setShowGuide(false)} />
      )}
    </>
  );
};
