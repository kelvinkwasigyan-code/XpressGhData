'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import {
  Check,
  Gift,
  ChevronDown,
  Zap,
  Smartphone,
  MessageSquare,
  GraduationCap,
  Tv,
  ArrowRight,
  CheckCircle2,
  Lock,
  ShieldCheck,
  Loader2,
  X,
} from 'lucide-react';
import {
  BUNDLES,
  formatGHS,
  getWalletBalance,
  type DataBundle,
  type NetworkId,
  type ProductCategory,
} from '@/lib/store';
import { TrackOrderModal } from '@/components/TrackOrderModal';
import { OrderDropUpSheet, type AgentStoreContext } from '@/components/OrderDropUpSheet';
import { LiveDeliveryTracker } from '@/components/LiveDeliveryTracker';
import { useLockBodyScroll } from '@/lib/useLockBodyScroll';
import { createClient } from '@/lib/supabase/client';

type DataNetwork = 'YELLO' | 'TELECEL' | 'AIRTELTIGO';
type StoreTab = 'DATA' | 'DIGITAL';

const DATA_NETWORKS: {
  key: DataNetwork;
  label: string;
  pillGradient: string;
  activeText: string;
}[] = [
  {
    key: 'YELLO',
    label: 'MTN Data Bundles',
    pillGradient:
      'bg-white/20 backdrop-blur-xl ring-2 ring-[#FFCC00]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_0_18px_rgba(255,204,0,0.45),0_8px_24px_rgba(255,204,0,0.35)]',
    activeText: 'text-[#071B3A]',
  },
  {
    key: 'TELECEL',
    label: 'Telecel Data Bundles',
    pillGradient:
      'bg-white/20 backdrop-blur-xl ring-2 ring-[#E11D48]/75 shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_0_18px_rgba(225,29,72,0.42),0_8px_24px_rgba(225,29,72,0.30)]',
    activeText: 'text-[#9F1239]',
  },
  {
    key: 'AIRTELTIGO',
    label: 'AirtelTigo Data Bundles',
    pillGradient:
      'bg-white/20 backdrop-blur-xl ring-2 ring-[#1677FF]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_0_18px_rgba(22,119,255,0.42),0_8px_24px_rgba(0,217,255,0.32)]',
    activeText: 'text-[#071B3A]',
  },
];

const DIGITAL_CATEGORIES: { key: 'ALL_DIGITAL' | ProductCategory; label: string }[] = [
  { key: 'ALL_DIGITAL', label: 'All' },
  { key: 'mashup', label: 'Mashup' },
  { key: 'airtime', label: 'Airtime' },
  { key: 'result_checker', label: 'WAEC / BECE' },
  { key: 'tv_subscription', label: 'TV' },
];

const NETWORK_CARD_THEME: Record<
  NetworkId,
  {
    card: string;
    label: string;
    subtext: string;
    price: string;
    divider: string;
  }
> = {
  YELLO: {
    card: 'bg-[#FFCC00] text-[#071B3A] border-[#E6B800] hover:bg-[#F5C400]',
    label: 'text-[#071B3A]/80',
    subtext: 'text-[#071B3A]/75',
    price: 'text-[#071B3A]',
    divider: 'border-[#071B3A]/15',
  },
  TELECEL: {
    card: 'bg-[#D91E2A] text-white border-[#B81620] hover:bg-[#C81924]',
    label: 'text-white/85',
    subtext: 'text-white/80',
    price: 'text-white',
    divider: 'border-white/20',
  },
  AIRTELTIGO: {
    card: 'bg-[#145DA0] text-white border-[#0F4980] hover:bg-[#11508B]',
    label: 'text-[#00D9FF]',
    subtext: 'text-white/80',
    price: 'text-white',
    divider: 'border-white/20',
  },
  OTHER: {
    card: 'bg-[#071B3A] text-white border-[#145DA0]/60 hover:bg-[#0B254D]',
    label: 'text-[#00D9FF]',
    subtext: 'text-slate-300',
    price: 'text-[#00D9FF]',
    divider: 'border-white/15',
  },
};

function getServiceVisual(category: ProductCategory) {
  switch (category) {
    case 'mashup':
      return {
        icon: <Zap className="w-5 h-5" />,
        badge: 'bg-[#FFCC00]/25 text-[#071B3A]',
        tag: 'Data + Voice',
      };
    case 'airtime':
      return {
        icon: <Smartphone className="w-5 h-5" />,
        badge: 'bg-[#1677FF]/12 text-[#1677FF]',
        tag: 'All Networks',
      };
    case 'bulk_sms':
      return {
        icon: <MessageSquare className="w-5 h-5" />,
        badge: 'bg-[#16A34A]/12 text-[#16A34A]',
        tag: 'Agent Tool',
      };
    case 'result_checker':
      return {
        icon: <GraduationCap className="w-5 h-5" />,
        badge: 'bg-[#145DA0]/12 text-[#145DA0]',
        tag: 'Exam PIN',
      };
    case 'tv_subscription':
      return {
        icon: <Tv className="w-5 h-5" />,
        badge: 'bg-[#071B3A]/10 text-[#071B3A]',
        tag: 'DStv • GOtv',
      };
    default:
      return {
        icon: <Gift className="w-5 h-5" />,
        badge: 'bg-rose-500/12 text-rose-600',
        tag: 'Digital Code',
      };
  }
}

export function BuyPageClient({
  initialBundles,
  agentStore,
  initialTier = 'retail',
}: {
  initialBundles?: DataBundle[];
  agentStore?: AgentStoreContext;
  initialTier?: 'retail' | 'agent';
} = {}) {
  const [tier, setTier] = useState<'retail' | 'agent'>(agentStore ? 'retail' : initialTier);
  const [activeTab, setActiveTab] = useState<StoreTab>('DATA');
  const [selectedNetwork, setSelectedNetwork] = useState<DataNetwork>('YELLO');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [digitalFilter, setDigitalFilter] = useState<'ALL_DIGITAL' | ProductCategory>('ALL_DIGITAL');
  const dropdownRef = useRef<HTMLDivElement>(null);

  const [bundles, setBundles] = useState<DataBundle[]>(
    initialBundles && initialBundles.length > 0 ? initialBundles : BUNDLES
  );
  const [sheetBundle, setSheetBundle] = useState<DataBundle | null>(null);
  const [walletBalance, setWalletBalance] = useState(() => getWalletBalance());
  const [trackOpen, setTrackOpen] = useState(false);
  const [trackRef, setTrackRef] = useState('');
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyPhone, setVerifyPhone] = useState('');
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    eligible: boolean;
    status?: 'verified' | 'checking' | 'ineligible';
    normalized?: string;
    network?: string | null;
    accountName?: string;
    headline: string;
    message: string;
    tip?: string;
  } | null>(null);
  const [paymentSuccessOrder, setPaymentSuccessOrder] = useState<{
    reference: string;
    bundleTitle: string;
    phone: string;
    amount: string;
  } | null>(null);
  useLockBodyScroll(Boolean(paymentSuccessOrder) || verifyOpen);

  async function handleRunNumberCheck(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const cleaned = verifyPhone.trim();
    if (!cleaned || verifyLoading) return;
    setVerifyLoading(true);
    try {
      const res = await fetch('/api/verify-number', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleaned }),
      });
      const data = await res.json().catch(() => null);
      if (data && typeof data.headline === 'string') {
        setVerifyResult(data);
      } else {
        setVerifyResult({
          eligible: false,
          status: 'ineligible',
          headline: 'Could not check number',
          message: data?.error || 'Please enter a valid 10-digit Ghana mobile number and try again.',
        });
      }
    } catch {
      setVerifyResult({
        eligible: false,
        status: 'ineligible',
        headline: 'Network error',
        message: 'Could not reach verification server. Please try again.',
      });
    } finally {
      setVerifyLoading(false);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!agentStore && params.get('tier') === 'agent') {
      try {
        const supabase = createClient();
        supabase.auth
          .getUser()
          .then(({ data }) => {
            setTier(data?.user ? 'agent' : 'retail');
          })
          .catch(() => setTier('retail'));
      } catch {
        // ignore
      }
    } else if (!agentStore) {
      queueMicrotask(() => setTier('retail'));
    }
    const net = params.get('network')?.toUpperCase();
    if (net === 'YELLO' || net === 'TELECEL' || net === 'AIRTELTIGO') {
      queueMicrotask(() => {
        setActiveTab('DATA');
        setSelectedNetwork(net);
      });
    } else if (params.get('tab') === 'digital') {
      const filterParam = params.get('filter');
      queueMicrotask(() => {
        setActiveTab('DIGITAL');
        if (
          filterParam === 'mashup' ||
          filterParam === 'result_checker' ||
          filterParam === 'tv_subscription' ||
          filterParam === 'airtime' ||
          filterParam === 'bulk_sms'
        ) {
          setDigitalFilter(filterParam);
        }
      });
    }
    if (params.get('track') === '1') {
      queueMicrotask(() => setTrackOpen(true));
    }

    const psRef = params.get('reference') || params.get('trxref');
    if (psRef) {
      try {
        const rawPending = window.sessionStorage.getItem('xdg_pending_paystack_order');
        const pending = rawPending ? JSON.parse(rawPending) : null;
        fetch(`/api/paystack/verify?reference=${encodeURIComponent(psRef)}`, {
          cache: 'no-store',
        })
          .then((r) => (r.ok ? r.json() : null))
          .then(async (v) => {
            if (!v?.paid) return;
            window.sessionStorage.removeItem('xdg_pending_paystack_order');
            window.history.replaceState({}, '', window.location.pathname);

            if (v.order?.reference) {
              setTrackRef(v.order.reference);
              setPaymentSuccessOrder({
                reference: v.order.reference,
                bundleTitle: v.order.bundleTitle || 'Data Bundle',
                phone: v.order.phone || pending?.phone || '',
                amount: formatGHS(Number(v.order.totalPaid || v.amountGhs || 0)),
              });
              return;
            }

            if (pending) {
              const ordRes = await fetch('/api/orders', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  customerName: pending.customerName,
                  phone: pending.phone,
                  bundleId: pending.bundleId,
                  method: 'momo',
                  tier: pending.tier,
                  reference: psRef,
                }),
              });
              const ordData = await ordRes.json().catch(() => ({}));
              if (ordRes.ok && ordData.order?.reference) {
                setTrackRef(ordData.order.reference);
                setPaymentSuccessOrder({
                  reference: ordData.order.reference,
                  bundleTitle: ordData.order.bundleTitle || 'Data Bundle',
                  phone: ordData.order.phone || pending.phone || '',
                  amount: formatGHS(Number(ordData.order.totalPaid || v.amountGhs || 0)),
                });
                return;
              }
            }
            setTrackRef(psRef);
            setPaymentSuccessOrder({
              reference: psRef,
              bundleTitle: 'Data Bundle Order',
              phone: '',
              amount: v.amountGhs ? formatGHS(Number(v.amountGhs)) : 'Paid',
            });
          })
          .catch(() => {
            // ignore transient verify error
          });
      } catch {
        // ignore sessionStorage errors
      }
    }

    if (agentStore) return;
    let active = true;
    fetch('/api/pricing', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (typeof data.walletBalance === 'number') {
          setWalletBalance(data.walletBalance);
        }
        if (Array.isArray(data.bundles) && data.bundles.length > 0) {
          setBundles(data.bundles);
        }
      })
      .catch(() => {
        // Keep static BUNDLES fallback on network error
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const visibleBundles = useMemo(() => {
    if (activeTab === 'DIGITAL') {
      return bundles.filter((b) => {
        const isDigital = b.category !== 'non_expiry_data' && b.category !== '90_day_data';
        if (!isDigital) return false;
        if (digitalFilter === 'ALL_DIGITAL') return true;
        return b.category === digitalFilter;
      });
    }
    return bundles.filter(
      (b) =>
        b.network === selectedNetwork &&
        (b.category === 'non_expiry_data' || b.category === '90_day_data')
    );
  }, [activeTab, selectedNetwork, digitalFilter, bundles]);

  function getPrice(b: DataBundle): number {
    return tier === 'agent'
      ? Math.min(b.agentPrice, b.promoPrice ?? b.agentPrice)
      : (b.promoPrice ?? b.retailPrice);
  }

  function handleSelectNetwork(next: DataNetwork) {
    setActiveTab('DATA');
    setSelectedNetwork(next);
    setDropdownOpen(false);
  }

  function handleSelectDigital() {
    setActiveTab('DIGITAL');
    setDropdownOpen(false);
  }

  return (
    <div className="min-h-svh bg-[#F3F6FA] text-[#071B3A] overflow-x-hidden">
      {agentStore && (
        <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-xl border-b border-slate-200/80">
          <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {agentStore.storeLogo ? (
                <Image
                  src={agentStore.storeLogo}
                  alt={agentStore.storeName}
                  width={40}
                  height={40}
                  unoptimized
                  className="w-10 h-10 rounded-xl object-cover border border-slate-200/80 shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-xl bg-[#071B3A] text-white flex items-center justify-center font-extrabold text-sm shrink-0">
                  {agentStore.storeName.trim().slice(0, 2).toUpperCase() || 'ST'}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-extrabold text-[#071B3A] truncate">
                  {agentStore.storeName}
                </p>
                <p className="text-[11px] font-medium text-slate-500 truncate">
                  Instant Data &amp; Digital Store
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTrackOpen(true)}
              className="px-3.5 py-2 rounded-full bg-[#F3F6FA] hover:bg-slate-200/70 text-[#071B3A] text-xs font-bold whitespace-nowrap transition-colors"
            >
              Track Order
            </button>
          </div>
        </header>
      )}
      <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
        {/* Top Header */}
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#071B3A]">
            {agentStore ? 'Buy Data' : 'Buy Data & Digital Services'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Tap any package below to enter your recipient number and checkout.
          </p>
        </div>

        {/* Stylish Floating Glass Pill Dock (Centered) */}
        {tier === 'agent' && !agentStore && (
          <div className="flex justify-center">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1677FF]/10 border border-[#1677FF]/25 text-[#145DA0] text-[11px] font-extrabold">
              <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
              Agent Rates Active
            </span>
          </div>
        )}
        <div ref={dropdownRef} className="sticky top-20 z-30 w-full max-w-lg mx-auto">
          <div className="rounded-full bg-white/15 backdrop-blur-2xl border border-white/50 shadow-[0_12px_36px_rgba(7,27,58,0.08)] ring-1 ring-white/30 p-1.5">
            <div className="relative grid grid-cols-2">
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-y-0 left-0 w-1/2 rounded-full transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  activeTab === 'DATA'
                    ? DATA_NETWORKS.find((n) => n.key === selectedNetwork)?.pillGradient ||
                      DATA_NETWORKS[0].pillGradient
                    : 'bg-white/20 backdrop-blur-xl ring-2 ring-[#00D9FF]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.7),0_0_18px_rgba(0,217,255,0.45),0_8px_24px_rgba(22,119,255,0.32)]'
                }`}
                style={{
                  transform: `translateX(${activeTab === 'DATA' ? '0%' : '100%'})`,
                }}
              />

              <button
                type="button"
                aria-expanded={dropdownOpen}
                onClick={() => {
                  if (activeTab !== 'DATA') {
                    handleSelectNetwork(selectedNetwork);
                  } else {
                    setDropdownOpen((prev) => !prev);
                  }
                }}
                className={`relative z-10 min-w-0 flex items-center justify-center gap-1 sm:gap-2 py-2.5 px-2 sm:px-3 rounded-full text-[11px] sm:text-sm font-bold transition-all duration-200 whitespace-nowrap active:scale-[0.98] ${
                  activeTab === 'DATA'
                    ? DATA_NETWORKS.find((n) => n.key === selectedNetwork)?.activeText ||
                      'text-[#071B3A]'
                    : 'text-[#071B3A]/75 hover:text-[#071B3A]'
                }`}
              >
                <span className="truncate">
                  {DATA_NETWORKS.find((n) => n.key === selectedNetwork)?.label || 'MTN Data Bundles'}
                </span>
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center transition-colors ${
                    activeTab === 'DATA' ? 'bg-[#071B3A]/10' : 'bg-slate-200/70'
                  }`}
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      dropdownOpen ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>

              <button
                type="button"
                onClick={handleSelectDigital}
                className={`relative z-10 flex items-center justify-center gap-2 py-2.5 px-3 rounded-full text-xs sm:text-sm font-bold transition-all duration-200 whitespace-nowrap active:scale-[0.98] ${
                  activeTab === 'DIGITAL'
                    ? 'text-[#071B3A]'
                    : 'text-[#071B3A]/75 hover:text-[#071B3A]'
                }`}
              >
                <Gift
                  className={`w-4 h-4 shrink-0 ${
                    activeTab === 'DIGITAL' ? 'text-[#0284C7]' : 'text-[#145DA0]'
                  }`}
                />
                <span>More Offers</span>
              </button>
            </div>
          </div>

          {dropdownOpen && (
            <div className="mt-2.5 mx-auto w-full sm:w-64 rounded-[22px] bg-white/95 backdrop-blur-2xl border border-slate-200/80 ring-1 ring-black/5 shadow-[0_20px_48px_rgba(7,27,58,0.16)] p-1.5 animate-tab-enter">
              <p className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Choose Network
              </p>
              {DATA_NETWORKS.map((net) => {
                const isCurrent = activeTab === 'DATA' && selectedNetwork === net.key;
                const netBundles = bundles.filter(
                  (b) =>
                    b.network === net.key &&
                    (b.category === 'non_expiry_data' || b.category === '90_day_data')
                );
                const netLocked = netBundles.length > 0 && netBundles.every((b) => b.outOfStock);
                return (
                  <button
                    key={net.key}
                    type="button"
                    onClick={() => handleSelectNetwork(net.key)}
                    className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl text-sm font-semibold transition-all whitespace-nowrap ${
                      isCurrent
                        ? `${net.pillGradient} ${net.activeText}`
                        : 'text-[#071B3A] hover:bg-slate-100/80'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span>{net.label}</span>
                      {netLocked && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 text-[10px] font-bold">
                          <Lock className="w-2.5 h-2.5" />
                          Locked
                        </span>
                      )}
                    </span>
                    {isCurrent && <Check className={`w-4 h-4 ${net.activeText}`} />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Live Delivery Tracker synced with Bundle Server API & Webhooks */}
        <LiveDeliveryTracker
          networkKey={activeTab === 'DIGITAL' ? 'DIGITAL' : selectedNetwork}
        />

        {/* Quick New Number Eligibility Check Bar */}
        {activeTab === 'DATA' && (
          <div className="rounded-2xl bg-white/95 border border-slate-200/80 shadow-2xs px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[#1677FF]/10 text-[#1677FF] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[#071B3A] truncate">
                  New or first-time number?
                </p>
                <p className="text-[11px] font-medium text-slate-500 truncate">
                  Check if your number is verified for instant delivery
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setVerifyResult(null);
                setVerifyOpen(true);
              }}
              className="px-3.5 py-1.5 rounded-full bg-[#071B3A] hover:bg-[#145DA0] text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors"
            >
              Verify Number
            </button>
          </div>
        )}

        {activeTab === 'DIGITAL' && (
          <div className="flex flex-wrap justify-center gap-2 animate-tab-enter">
            {DIGITAL_CATEGORIES.map((cat) => (
              <button
                key={cat.key}
                type="button"
                onClick={() => setDigitalFilter(cat.key)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition-all duration-200 active:scale-[0.98] ${
                  digitalFilter === cat.key
                    ? 'bg-[#071B3A] text-white border-[#071B3A] shadow-sm'
                    : 'bg-white/90 text-slate-600 border-slate-200/80 hover:bg-white hover:text-[#071B3A]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        )}

        {/* Full-Width Bundle / Offer Grid */}
        {activeTab === 'DIGITAL' ? (
          <div
            key={`digital-${digitalFilter}`}
            className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 animate-tab-enter"
          >
            {visibleBundles.map((bundle) => {
              const price = getPrice(bundle);
              const visual = getServiceVisual(bundle.category);
              return (
                <button
                  key={bundle.id}
                  type="button"
                  disabled={bundle.outOfStock}
                  onClick={() => {
                    if (!bundle.outOfStock) setSheetBundle(bundle);
                  }}
                  className={`group overflow-hidden p-3.5 sm:p-5 rounded-[20px] sm:rounded-[24px] bg-white/95 backdrop-blur-xl border border-slate-200/80 text-left shadow-[0_6px_24px_rgba(7,27,58,0.05)] transition-all duration-200 ease-out flex flex-col justify-between gap-3 sm:gap-4 min-w-0 ${
                    bundle.outOfStock
                      ? 'opacity-65 cursor-not-allowed'
                      : 'hover:shadow-[0_14px_34px_rgba(7,27,58,0.10)] hover:border-[#1677FF]/40 hover:-translate-y-0.5 active:scale-[0.98]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    {bundle.image ? (
                      <div className="w-full sm:w-auto h-24 sm:h-20 px-3 rounded-2xl bg-white border border-slate-200/80 shadow-2xs flex items-center justify-center shrink-0">
                        <Image
                          src={bundle.image}
                          alt={bundle.networkLabel}
                          width={180}
                          height={80}
                          className="h-20 sm:h-14 w-auto max-w-full object-contain"
                        />
                      </div>
                    ) : (
                      <div className={`w-16 h-16 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center shrink-0 ${visual.badge}`}>
                        {visual.icon}
                      </div>
                    )}
                    <span
                      className={`self-start px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full text-[10px] sm:text-[11px] font-semibold whitespace-nowrap ${
                        bundle.outOfStock
                          ? 'bg-amber-500/15 text-amber-700'
                          : 'bg-[#F3F6FA] text-slate-600'
                      }`}
                    >
                      {bundle.outOfStock ? (bundle.restockLabel || 'Now Restocking...') : bundle.validity}
                    </span>
                  </div>

                  <div className="space-y-0.5 sm:space-y-1">
                    <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      {bundle.image ? bundle.networkLabel : visual.tag}
                    </p>
                    <h3 className="text-xs sm:text-base font-extrabold text-[#071B3A] leading-snug">
                      {bundle.title}
                    </h3>
                  </div>

                  <div className="pt-2.5 sm:pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1.5 min-w-0">
                    <span className="text-sm sm:text-lg font-extrabold text-[#071B3A] tabular-nums slashed-zero whitespace-nowrap">
                      {formatGHS(price)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-full text-[11px] sm:text-xs font-bold whitespace-nowrap transition-colors ${
                        bundle.outOfStock
                          ? 'bg-amber-50 text-amber-700 border border-amber-200'
                          : 'bg-[#F3F6FA] group-hover:bg-[#1677FF] text-[#071B3A] group-hover:text-white'
                      }`}
                    >
                      {bundle.outOfStock ? 'Paused' : 'Select'}
                      {!bundle.outOfStock && (
                        <ArrowRight className="hidden sm:inline w-3.5 h-3.5" />
                      )}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div key={`${activeTab}-${selectedNetwork}`} className="space-y-3 animate-tab-enter">
            {visibleBundles.length > 0 && visibleBundles.every((b) => b.outOfStock) && (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3.5 flex items-start justify-between gap-3 text-amber-950 shadow-2xs">
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-700 flex items-center justify-center shrink-0 mt-0.5">
                    <Lock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-extrabold text-amber-950">
                      {DATA_NETWORKS.find((n) => n.key === selectedNetwork)?.label} &mdash; Temporarily Unavailable
                    </p>
                    <p className="text-xs font-medium text-amber-800 mt-0.5">
                      {visibleBundles[0]?.lockReason ||
                        visibleBundles[0]?.restockLabel ||
                        'Temporarily paused for quick restocking. Orders will resume shortly.'}
                    </p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-amber-200/80 text-amber-900 text-[10px] font-extrabold uppercase tracking-wide whitespace-nowrap shrink-0">
                  Locked
                </span>
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
              {visibleBundles.map((bundle) => {
                const price = getPrice(bundle);
                const theme = NETWORK_CARD_THEME[bundle.network];
                return (
                  <button
                    key={bundle.id}
                    type="button"
                    disabled={bundle.outOfStock}
                    onClick={() => {
                      if (!bundle.outOfStock) setSheetBundle(bundle);
                    }}
                    className={`relative overflow-hidden min-w-0 p-4 rounded-[20px] border text-left transition-all duration-200 ease-out flex flex-col justify-between gap-3 ${theme.card} ${
                      bundle.outOfStock
                        ? 'opacity-70 cursor-not-allowed'
                        : 'hover:-translate-y-0.5 active:scale-[0.98]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className={`text-[11px] font-extrabold uppercase tracking-wide shrink-0 ${theme.label}`}>
                        {bundle.networkLabel}
                      </span>
                      <span className={`text-[11px] font-semibold truncate whitespace-nowrap ${theme.subtext}`}>
                        {bundle.outOfStock ? 'Paused' : bundle.validity}
                      </span>
                    </div>

                    <div>
                      <p className="text-xl sm:text-2xl font-extrabold tabular-nums slashed-zero">
                        {bundle.volumeLabel}
                      </p>
                    </div>

                    <div className={`pt-2 border-t flex items-center justify-between gap-2 ${theme.divider}`}>
                      <span className={`text-sm sm:text-base font-extrabold tabular-nums slashed-zero ${theme.price}`}>
                        {formatGHS(price)}
                      </span>
                      {bundle.outOfStock && (
                        <span className="px-2 py-0.5 rounded-full bg-black/20 text-[10px] font-bold whitespace-nowrap shrink-0">
                          Paused
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Drop-Up Checkout Sheet */}
      {sheetBundle && (
        <OrderDropUpSheet
          key={`${sheetBundle.id}-${tier}`}
          bundle={sheetBundle}
          tier={tier}
          walletBalance={walletBalance}
          agentStore={agentStore}
          onClose={() => setSheetBundle(null)}
          onWalletUpdate={(bal) => setWalletBalance(bal)}
          onTrackOrder={(ref) => {
            setTrackRef(ref);
            setTrackOpen(true);
          }}
        />
      )}

      <TrackOrderModal
        key={trackRef || 'default'}
        open={trackOpen}
        onClose={() => setTrackOpen(false)}
        initialReference={trackRef}
      />

      {verifyOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="verify-number-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071B3A]/55 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setVerifyOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-[26px] bg-white border border-slate-200/90 shadow-2xl overflow-hidden animate-[successPop_0.25s_cubic-bezier(0.22,1,0.36,1)_both]">
            <div className="px-5 py-4 bg-[#071B3A] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#1677FF] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <h2 id="verify-number-title" className="text-sm font-extrabold truncate">
                    Check Number Eligibility
                  </h2>
                  <p className="text-[11px] text-[#00D9FF] font-semibold truncate">
                    Live carrier &amp; SIM verification
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVerifyOpen(false)}
                aria-label="Close verification dialog"
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <form onSubmit={(e) => void handleRunNumberCheck(e)} className="flex items-center gap-2">
                <input
                  type="tel"
                  inputMode="numeric"
                  value={verifyPhone}
                  onChange={(e) => setVerifyPhone(e.target.value)}
                  placeholder="Enter number (e.g. 0241234567)"
                  className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[#F3F6FA] border border-slate-200 text-base sm:text-sm font-mono text-[#071B3A] placeholder:text-slate-400 slashed-zero"
                  required
                />
                <button
                  type="submit"
                  disabled={verifyLoading || !verifyPhone.trim()}
                  className="h-11 px-4 rounded-xl bg-[#1677FF] hover:bg-[#145DA0] disabled:opacity-55 text-white text-xs font-bold whitespace-nowrap inline-flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  {verifyLoading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Checking...
                    </>
                  ) : (
                    'Check'
                  )}
                </button>
              </form>

              {verifyResult && (
                <div
                  className={`rounded-2xl border p-4 space-y-1.5 ${
                    verifyResult.eligible
                      ? 'bg-[#16A34A]/8 border-[#16A34A]/30 text-[#071B3A]'
                      : verifyResult.status === 'checking'
                        ? 'bg-amber-50 border-amber-200 text-amber-950'
                        : 'bg-rose-50 border-rose-200 text-rose-950'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-extrabold">{verifyResult.headline}</p>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase whitespace-nowrap ${
                        verifyResult.eligible
                          ? 'bg-[#16A34A]/15 text-[#16A34A]'
                          : verifyResult.status === 'checking'
                            ? 'bg-amber-200/80 text-amber-900'
                            : 'bg-rose-200/80 text-rose-800'
                      }`}
                    >
                      {verifyResult.eligible
                        ? 'Eligible'
                        : verifyResult.status === 'checking'
                          ? 'Checking'
                          : 'Not Verified'}
                    </span>
                  </div>
                  <p className="text-xs font-medium opacity-90 leading-relaxed">
                    {verifyResult.message}
                  </p>
                  {verifyResult.tip && (
                    <p className="text-[11px] font-normal opacity-75 pt-1">{verifyResult.tip}</p>
                  )}
                </div>
              )}

              <p className="text-[11px] font-medium text-slate-500 leading-relaxed">
                Checking a new number triggers carrier verification right away so your future orders
                deliver faster.
              </p>
            </div>
          </div>
        </div>
      )}

      {paymentSuccessOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="payment-success-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#071B3A]/60 backdrop-blur-sm overflow-hidden animate-[tabFadeUp_0.25s_ease-out_both]"
        >
          {/* Confetti Particles */}
          <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
            {Array.from({ length: 24 }).map((_, idx) => {
              const colors = ['#1677FF', '#00D9FF', '#16A34A', '#FFCC00', '#F43F5E'];
              const left = `${(idx * 4.2) % 100}%`;
              const delay = `${(idx % 6) * 0.12}s`;
              const duration = `${2.2 + (idx % 4) * 0.35}s`;
              return (
                <span
                  key={idx}
                  style={{
                    left,
                    backgroundColor: colors[idx % colors.length],
                    animation: `xdgConfetti ${duration} ease-out ${delay} infinite`,
                  }}
                  className="absolute -top-4 w-2.5 h-4 rounded-xs opacity-90"
                />
              );
            })}
          </div>
          <style>{`
            @keyframes xdgConfetti {
              0% { transform: translate3d(0, 0, 0) rotate(0deg); opacity: 1; }
              100% { transform: translate3d(0, 100vh, 0) rotate(540deg); opacity: 0; }
            }
            @keyframes xdgDataBeam {
              0% { transform: translateX(-100%); }
              100% { transform: translateX(220%); }
            }
          `}</style>

          <div className="relative z-10 w-full max-w-md rounded-[28px] bg-white border border-slate-200/80 shadow-[0_24px_60px_rgba(7,27,58,0.28)] p-6 text-center space-y-4 animate-[successPop_0.45s_cubic-bezier(0.22,1,0.36,1)_both]">
            <div className="relative mx-auto w-16 h-16 flex items-center justify-center">
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full bg-[#16A34A]/20 animate-[successRing_1.8s_ease-out_infinite]"
              />
              <div className="relative w-16 h-16 rounded-full bg-[#16A34A]/12 text-[#16A34A] flex items-center justify-center border border-[#16A34A]/25">
                <CheckCircle2 className="w-9 h-9" />
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1677FF]/10 text-[#1677FF] text-[11px] font-bold">
                <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A] animate-pulse" />
                Dispatching Instant Bundle
              </span>
              <h2 id="payment-success-title" className="text-xl font-extrabold text-[#071B3A]">
                Payment Successful!
              </h2>
              <p className="text-sm font-semibold text-slate-600">
                Thank you for purchasing! Your data is on the way.
              </p>
            </div>

            {/* Animated Delivery Progress Bar */}
            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden" aria-hidden="true">
              <div
                className="h-full w-2/5 rounded-full bg-[linear-gradient(90deg,#1677FF,#00D9FF,#16A34A)]"
                style={{ animation: 'xdgDataBeam 1.6s ease-in-out infinite' }}
              />
            </div>

            <div className="rounded-2xl bg-[#F3F6FA] border border-slate-200/80 p-4 text-left text-xs space-y-2">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Reference</span>
                <span className="font-mono font-bold text-[#071B3A] slashed-zero">{paymentSuccessOrder.reference}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Bundle</span>
                <span className="font-bold text-[#071B3A] text-right">{paymentSuccessOrder.bundleTitle}</span>
              </div>
              {paymentSuccessOrder.phone && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Recipient</span>
                  <span className="font-mono font-bold text-[#071B3A] slashed-zero">{paymentSuccessOrder.phone}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Amount Paid</span>
                <span className="font-bold text-[#16A34A] slashed-zero">{paymentSuccessOrder.amount}</span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPaymentSuccessOrder(null);
                  setTrackOpen(true);
                }}
                className="flex-1 h-11 px-4 rounded-full bg-[#1677FF] hover:bg-[#145DA0] text-white text-xs font-bold whitespace-nowrap shadow-[0_8px_20px_rgba(22,119,255,0.28)] transition-colors"
              >
                Track Order
              </button>
              <button
                type="button"
                onClick={() => setPaymentSuccessOrder(null)}
                className="h-11 px-5 rounded-full bg-[#F3F6FA] hover:bg-slate-200 text-[#071B3A] text-xs font-bold whitespace-nowrap transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
      {agentStore && (() => {
        const rawWa = (agentStore.supportWhatsapp || '').replace(/[^0-9]/g, '');
        const waDigits = rawWa.startsWith('0')
          ? `233${rawWa.slice(1)}`
          : rawWa.startsWith('233')
            ? rawWa
            : rawWa;
        const waHref = waDigits.length >= 9 ? `https://wa.me/${waDigits}` : null;

        return (
          <>
            <footer className="max-w-5xl mx-auto px-4 pt-6 pb-10">
              <div className="rounded-[24px] bg-[#071B3A] text-white p-6 sm:p-7 shadow-[0_14px_38px_rgba(7,27,58,0.14)] border border-[#145DA0]/40 space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 text-xs">
                  <div className="space-y-2">
                    <p className="text-sm font-extrabold text-white">{agentStore.storeName}</p>
                    <p className="text-slate-300 leading-relaxed">
                      Instant automated data bundles &amp; digital services with 24/7 delivery.
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#FFCC00] text-[#071B3A] text-[10px] font-extrabold">
                        MTN
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#D91E2A] text-white text-[10px] font-extrabold">
                        Telecel
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[#1677FF] text-white text-[10px] font-extrabold">
                        AirtelTigo
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Services
                    </p>
                    <ul className="space-y-1 text-slate-300 font-medium">
                      <li>90-Day &amp; Non-Expiry Data</li>
                      <li>MTN Mashup &amp; Airtime</li>
                      <li>WAEC / BECE Checkers</li>
                      <li>Bulk SMS Packages</li>
                    </ul>
                  </div>

                  <div className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Customer Support
                    </p>
                    {waHref ? (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#16A34A] hover:bg-green-700 text-white font-bold whitespace-nowrap transition-colors"
                      >
                        <Image
                          src="/whatsapp.png"
                          alt="WhatsApp"
                          width={16}
                          height={16}
                          className="w-4 h-4 object-contain shrink-0"
                        />
                        WhatsApp {agentStore.supportWhatsapp}
                      </a>
                    ) : (
                      <p className="text-slate-300">24/7 Automated Order Fulfillment</p>
                    )}
                  </div>
                </div>
                <div className="pt-3 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span>&copy; 2026 {agentStore.storeName}. All rights reserved.</span>
                  <span>24/7 Automated Delivery &bull; Ghana</span>
                </div>
              </div>
            </footer>

            {waHref && (
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Chat on WhatsApp"
                title={`WhatsApp Support (${agentStore.supportWhatsapp})`}
                className="fixed bottom-5 right-5 z-50 w-14 h-14 rounded-full bg-[#16A34A] hover:bg-green-700 shadow-[0_10px_28px_rgba(22,163,74,0.38)] flex items-center justify-center transition-transform hover:scale-105 active:scale-95"
              >
                <Image
                  src="/whatsapp.png"
                  alt="WhatsApp Support"
                  width={28}
                  height={28}
                  className="w-7 h-7 object-contain"
                />
              </a>
            )}
          </>
        );
      })()}
    </div>
  );
}