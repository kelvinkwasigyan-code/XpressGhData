'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { isAgentSubdomainHost } from '@/lib/domain';

export function SplashScreen() {
  const pathname = usePathname();
  const isAdminRoute = Boolean(pathname?.toLowerCase().startsWith('/dagodzoisxpressdataghadmin'));
  const isAgentStorePath = Boolean(pathname?.startsWith('/s/'));
  const [isAgentSubdomain, setIsAgentSubdomain] = useState(false);
  const [fading, setFading] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (isAgentSubdomainHost(window.location.hostname)) {
      setIsAgentSubdomain(true);
      setGone(true);
      return;
    }
    const fadeTimer = setTimeout(() => setFading(true), 1050);
    const removeTimer = setTimeout(() => setGone(true), 1450);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(removeTimer);
    };
  }, []);

  if (gone || isAgentStorePath || isAgentSubdomain) return null;

  if (isAdminRoute) {
    return (
      <div
        aria-hidden="true"
        className={`fixed inset-0 z-[100] flex items-center justify-center bg-[#07111F] text-white transition-opacity duration-400 ease-out ${
          fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        <div
          className={`flex flex-col items-center gap-4 transition-transform duration-400 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            fading ? 'scale-105' : 'scale-100'
          }`}
        >
          <div className="animate-splash-enter flex flex-col items-center gap-3">
            <div className="relative flex items-center justify-center">
              <span className="absolute inset-0 rounded-3xl border-2 border-[#00D9FF]/50 animate-splash-ring" />
              <div className="animate-splash-pulse rounded-3xl overflow-hidden border border-[#1677FF]/40 shadow-[0_14px_40px_rgba(0,217,255,0.22)]">
                <Image
                  src="/icon-admin.png"
                  alt="XpressDataGH Administrative Console"
                  width={84}
                  height={84}
                  className="w-20 h-20 object-cover"
                  priority
                />
              </div>
            </div>
            <p className="text-lg font-extrabold tracking-tight text-white">XpressDataGH</p>
            <span className="px-3.5 py-1 rounded-full bg-[#0F2744] border border-[#00D9FF]/30 text-[#00D9FF] text-[11px] font-extrabold tracking-wider uppercase">
              Administrative Console
            </span>
          </div>

          <div className="w-40 h-1 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full w-full rounded-full bg-[linear-gradient(90deg,#1677FF_0%,#00D9FF_60%,#38BDF8_100%)] animate-splash-progress" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-[#F3F6FA] transition-opacity duration-400 ease-out ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div
        className={`flex flex-col items-center gap-4 transition-transform duration-400 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          fading ? 'scale-105' : 'scale-100'
        }`}
      >
        <div className="animate-splash-enter flex flex-col items-center gap-3">
          <div className="relative flex items-center justify-center">
            <span className="absolute inset-0 rounded-2xl border-2 border-[#1677FF]/35 animate-splash-ring" />
            <div className="animate-splash-pulse rounded-2xl bg-white p-2 shadow-[0_12px_32px_rgba(7,27,58,0.12)] border border-slate-200/80">
              <Image
                src="/icon-store-192.png"
                alt="XpressDataGH"
                width={64}
                height={64}
                className="w-14 h-14 object-contain"
                priority
              />
            </div>
          </div>
          <Image
            src="/logo.png"
            alt="XpressDataGH"
            width={220}
            height={58}
            className="h-11 sm:h-12 w-auto object-contain"
            priority
          />
        </div>

        {/* Sleek Apple-style progress bar */}
        <div className="w-36 h-1 rounded-full bg-slate-200/90 overflow-hidden">
          <div className="h-full w-full rounded-full bg-[linear-gradient(90deg,#071B3A_0%,#1677FF_60%,#00D9FF_100%)] animate-splash-progress" />
        </div>
      </div>
    </div>
  );
}