'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { Download, Share, X } from 'lucide-react';
import { isAgentSubdomainHost } from '@/lib/domain';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'xdg_pwa_dismissed';

export function InstallAppPrompt() {
  const pathname = usePathname();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIos, setIsIos] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isAgentSubdomainHost(window.location.hostname)) return;

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (isStandalone) return;

    try {
      if (window.localStorage.getItem(DISMISS_KEY) === '1') return;
    } catch {
      // ignore storage errors
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => null);
    }

    const ua = window.navigator.userAgent.toLowerCase();
    const iosDevice = /iphone|ipad|ipod/.test(ua) && !('MSStream' in window);
    const isSafari = /safari/.test(ua) && !/crios|fxios|edgios/.test(ua);

    if (iosDevice && isSafari) {
      setIsIos(true);
      const timer = setTimeout(() => setVisible(true), 2500);
      return () => clearTimeout(timer);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setVisible(true);
    };

    const onInstalled = () => {
      setVisible(false);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (
    !visible ||
    (pathname !== '/' && pathname !== '/store')
  ) {
    return null;
  }

  function dismiss() {
    setVisible(false);
    setShowIosGuide(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore
    }
  }

  async function handleInstallClick() {
    if (isIos) {
      setShowIosGuide((prev) => !prev);
      return;
    }
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice.catch(() => ({ outcome: 'dismissed' as const }));
    if (choice.outcome === 'accepted') {
      setVisible(false);
    }
    setDeferredPrompt(null);
  }

  return (
    <div className="fixed bottom-4 left-4 z-40 max-w-[290px] sm:max-w-xs animate-tab-enter">
      <div className="rounded-2xl bg-white/95 backdrop-blur-xl border border-slate-200/90 shadow-[0_14px_36px_rgba(7,27,58,0.16)] p-3 space-y-2.5">
        <div className="flex items-center gap-2.5">
          <Image
            src="/icon-store-192.png"
            alt="XpressDataGH App"
            width={40}
            height={40}
            className="w-10 h-10 rounded-xl border border-slate-200/80 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-extrabold text-[#071B3A] truncate">
              Install XpressDataGH
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              1-tap access from home screen
            </p>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss install prompt"
            className="p-1 rounded-full text-slate-400 hover:text-[#071B3A] hover:bg-slate-100 transition-colors shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {showIosGuide && isIos && (
          <div className="rounded-xl bg-[#F3F6FA] border border-slate-200/80 px-3 py-2 text-[11px] text-[#071B3A] space-y-1">
            <p className="font-semibold flex items-center gap-1.5">
              1. Tap <Share className="w-3.5 h-3.5 text-[#1677FF] inline" /> <strong>Share</strong> below
            </p>
            <p className="font-semibold">2. Tap &ldquo;Add to Home Screen&rdquo;</p>
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleInstallClick()}
          className="w-full py-2 px-3.5 rounded-full bg-[#071B3A] hover:bg-[#145DA0] text-white text-xs font-bold whitespace-nowrap flex items-center justify-center gap-1.5 transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
          {isIos ? (showIosGuide ? 'Hide Steps' : 'How to Install') : 'Install App'}
        </button>
      </div>
    </div>
  );
}
