'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { ExternalLink, Send, X } from 'lucide-react';
import { BRAND_INFO } from '@/lib/store';
import { isAgentSubdomainHost } from '@/lib/domain';
import { useLockBodyScroll } from '@/lib/useLockBodyScroll';

type Msg = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
};

const QUICK_PROMPTS = [
  'Track my order',
  'Why is a network locked?',
  'Delivery time',
  'Become an agent',
];

export function SupportBotWidget() {
  const pathname = usePathname();
  const isAdmin = Boolean(pathname?.toLowerCase().startsWith('/dagodzoisxpressdataghadmin'));
  const isAgentDashboard = Boolean(pathname?.startsWith('/agent/dashboard'));
  const isAgentStorePath = Boolean(pathname?.startsWith('/s/'));

  const [open, setOpen] = useState(false);
  const [brandLabel, setBrandLabel] = useState('XpressDataGH');
  const [isAgentSite, setIsAgentSite] = useState(isAgentStorePath);
  const [channelBubbleOpen, setChannelBubbleOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hi! I am SMART, your 24/7 AI Support Assistant. Send your order reference (XDG-...) or phone number to track an order, or ask me anything.',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [vvStyle, setVvStyle] = useState<{ height: number; top: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useLockBodyScroll(open);

  useEffect(() => {
    if (!open || typeof window === 'undefined' || !window.visualViewport) {
      setVvStyle(null);
      return;
    }
    const vv = window.visualViewport;
    const syncViewport = () => {
      if (window.innerWidth >= 640) {
        setVvStyle(null);
        return;
      }
      setVvStyle({
        height: Math.round(vv.height),
        top: Math.round(vv.offsetTop),
      });
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, [open]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onAgentHost = isAgentSubdomainHost(window.location.hostname) || isAgentStorePath;
    setIsAgentSite(onAgentHost);
    if (onAgentHost) {
      const cleanTitle = (document.title || '').split('|')[0].trim();
      setBrandLabel(cleanTitle || 'Store Support');
      setChannelBubbleOpen(false);
      return;
    }
    setBrandLabel('XpressDataGH');
    if (pathname === '/' || pathname === '/store') {
      try {
        const dismissed = window.localStorage.getItem('xdg_channel_bubble_dismissed_v1') === '1';
        if (!dismissed) {
          const t = setTimeout(() => setChannelBubbleOpen(true), 900);
          return () => clearTimeout(t);
        }
      } catch {
        setChannelBubbleOpen(true);
      }
    } else {
      setChannelBubbleOpen(false);
    }
  }, [pathname, isAgentStorePath]);

  function dismissChannelBubble() {
    setChannelBubbleOpen(false);
    try {
      window.localStorage.setItem('xdg_channel_bubble_dismissed_v1', '1');
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open, sending]);

  if (isAdmin) return null;

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const userMsg: Msg = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);

    try {
      const res = await fetch('/api/support/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storeName: brandLabel,
          messages: nextHistory
            .filter((m) => m.id !== 'welcome')
            .map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { reply?: string };
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content:
            data.reply ||
            'Sorry, I could not process that right now. Please try again in a moment.',
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: 'Network error. Please check your connection and try again.',
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      {!open && (
        <div
          className={`fixed z-40 flex items-end gap-2.5 ${
            isAgentSite
              ? 'left-4 bottom-4'
              : isAgentDashboard
                ? 'right-4 bottom-20 md:bottom-4'
                : 'right-4 bottom-4'
          }`}
        >
          {channelBubbleOpen && !isAgentSite && (
            <div
              role="region"
              aria-label="WhatsApp Group Channel Invitation"
              className="relative max-w-[230px] rounded-2xl bg-white/95 backdrop-blur-xl border border-slate-200/90 shadow-[0_12px_32px_rgba(7,27,58,0.16)] px-3.5 py-2.5 pr-7 animate-tab-enter"
            >
              <button
                type="button"
                onClick={dismissChannelBubble}
                aria-label="Dismiss"
                className="absolute top-2 right-2 p-0.5 rounded-full text-slate-400 hover:text-[#071B3A] hover:bg-slate-100 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>

              <a
                href={BRAND_INFO.whatsappChannelUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={dismissChannelBubble}
                className="block space-y-0.5 group"
              >
                <p className="text-xs font-extrabold text-[#071B3A] group-hover:text-[#1677FF] transition-colors">
                  Join our group channel
                </p>
                <p className="text-[11px] font-medium text-slate-600 leading-snug">
                  Tap for updates &amp; promo drops
                </p>
              </a>

              <span
                aria-hidden="true"
                className="absolute -right-1.5 bottom-3.5 w-3 h-3 rotate-45 bg-white border-r border-t border-slate-200/90"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              if (channelBubbleOpen) dismissChannelBubble();
              setOpen(true);
            }}
            aria-label="Open SMART AI Support"
            className="inline-flex items-center gap-2 h-11 px-3.5 rounded-full bg-[#071B3A] hover:bg-[#145DA0] text-white text-xs font-bold shadow-[0_12px_28px_rgba(7,27,58,0.28)] ring-1 ring-white/15 transition-transform hover:scale-[1.03] active:scale-[0.97] whitespace-nowrap shrink-0"
          >
            <Image
              src="/smart-bot.svg"
              alt="SMART Bot"
              width={28}
              height={28}
              className="w-7 h-7 rounded-full shrink-0"
            />
            <span>SMART</span>
          </button>
        </div>
      )}

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="SMART AI Support"
          style={
            vvStyle
              ? { top: `${vvStyle.top}px`, height: `${vvStyle.height}px`, bottom: 'auto' }
              : undefined
          }
          className={`fixed inset-x-0 top-0 bottom-0 z-50 flex items-end sm:p-4 bg-[#071B3A]/45 backdrop-blur-xs overflow-hidden ${
            isAgentSite ? 'justify-start' : 'justify-end'
          }`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="w-full sm:max-w-[380px] h-[min(90%,600px)] sm:h-[520px] max-h-full rounded-t-[24px] sm:rounded-[26px] bg-white border border-slate-200/90 shadow-[0_24px_64px_rgba(7,27,58,0.28)] flex flex-col overflow-hidden animate-[sheetSlideUp_0.28s_cubic-bezier(0.22,1,0.36,1)_both]">
            {/* Header */}
            <div className="shrink-0 px-4 py-3.5 bg-[#071B3A] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Image
                  src="/smart-bot.svg"
                  alt="SMART Bot"
                  width={36}
                  height={36}
                  className="w-9 h-9 rounded-full shrink-0 ring-2 ring-white/20"
                />
                <div className="min-w-0">
                  <p className="text-sm font-extrabold truncate">SMART</p>
                  <p className="text-[11px] text-[#00D9FF] font-semibold flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
                    {sending ? 'typing...' : '24/7 Instant Support'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!isAgentSite && (
                  <a
                    href={BRAND_INFO.whatsappChannelUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white text-[11px] font-bold whitespace-nowrap transition-colors"
                  >
                    <span>Join Channel</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close AI Support"
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Messages */}
            <div
              ref={scrollRef}
              className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3 bg-[#F3F6FA]"
            >
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words slashed-zero ${
                      m.role === 'user'
                        ? 'bg-[#1677FF] text-white rounded-br-sm font-medium'
                        : 'bg-white text-[#071B3A] border border-slate-200/80 rounded-bl-sm shadow-2xs'
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))}

              {sending && (
                <div className="flex justify-start" aria-live="polite" aria-label="SMART is typing">
                  <div className="rounded-2xl rounded-bl-sm bg-white border border-slate-200/80 px-3.5 py-2.5 shadow-2xs inline-flex items-center gap-2">
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#1677FF] animate-bounce [animation-delay:-0.3s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#1677FF] animate-bounce [animation-delay:-0.15s]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#1677FF] animate-bounce" />
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500">typing...</span>
                  </div>
                </div>
              )}
            </div>

            {/* Quick Prompts */}
            <div className="shrink-0 px-3 py-2 bg-white border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={sending}
                  onClick={() => void sendMessage(q)}
                  className="px-2.5 py-1 rounded-full bg-[#F3F6FA] hover:bg-slate-200/80 text-[#071B3A] text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>

            {/* Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(input);
              }}
              className="shrink-0 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white border-t border-slate-200/80 flex items-center gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onFocus={() => {
                  setTimeout(() => {
                    if (scrollRef.current) {
                      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
                    }
                  }, 150);
                }}
                placeholder="Ask a question or paste XDG-... ref"
                className="flex-1 min-w-0 h-10 px-3.5 rounded-full bg-[#F3F6FA] border border-slate-200 text-base sm:text-xs text-[#071B3A] placeholder:text-slate-400 slashed-zero"
              />
              <button
                type="submit"
                disabled={!input.trim() || sending}
                aria-label="Send message"
                className="w-10 h-10 rounded-full bg-[#1677FF] hover:bg-[#145DA0] disabled:opacity-45 text-white flex items-center justify-center shrink-0 transition-colors"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
