import type { Metadata } from 'next';
import Link from 'next/link';
import { BuyPageClient } from '@/components/BuyPageClient';
import { getMergedCatalogBundles } from '@/lib/catalog';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ slug: string }>;
};

function slugifyStore(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

async function loadAgentStore(slug: string) {
  if (!isSupabaseAdminConfigured()) return null;
  let clean = '';
  try {
    clean = decodeURIComponent(slug).toLowerCase().trim();
  } catch {
    clean = slug.toLowerCase().trim();
  }
  if (!clean) return null;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('agent_stores')
      .select('agent_id, store_slug, store_name, store_logo, support_whatsapp, custom_prices, is_active')
      .in('store_slug', [clean, `/${clean}`])
      .maybeSingle();

    if (error) {
      const retry = await admin
        .from('agent_stores')
        .select('agent_id, store_slug, store_name, custom_prices, is_active')
        .in('store_slug', [clean, `/${clean}`])
        .maybeSingle();
      if (retry.data) {
        if (retry.data.is_active === false) return null;
        const { data: userRes } = await admin.auth.admin.getUserById(String(retry.data.agent_id)).catch(() => ({ data: null }));
        const meta = (userRes?.user?.user_metadata || {}) as Record<string, unknown>;
        return {
          ...retry.data,
          store_logo: typeof meta.store_logo === 'string' ? meta.store_logo : null,
          support_whatsapp: typeof meta.support_whatsapp === 'string' ? meta.support_whatsapp : null,
        };
      }
    }

    if (data) {
      if (data.is_active === false) return null;
      if ((!data.support_whatsapp || !data.store_logo) && data.agent_id) {
        const { data: userRes } = await admin.auth.admin.getUserById(String(data.agent_id)).catch(() => ({ data: null }));
        const meta = (userRes?.user?.user_metadata || {}) as Record<string, unknown>;
        return {
          ...data,
          store_logo: data.store_logo || (typeof meta.store_logo === 'string' ? meta.store_logo : null),
          support_whatsapp: data.support_whatsapp || (typeof meta.support_whatsapp === 'string' ? meta.support_whatsapp : null),
        };
      }
      return data;
    }

    // Fallback: check auth.users in case agent registered but hasn't opened dashboard yet to create agent_stores row
    for (let page = 1; page <= 5; page++) {
      let users: Array<{ id: string; user_metadata?: Record<string, unknown> | null }> = [];
      const { data: listRes } = await admin.auth.admin.listUsers({ page, perPage: 200 }).catch(() => ({ data: null }));
      if (Array.isArray(listRes?.users)) {
        users = listRes.users;
      }
      if (users.length === 0 && page === 1 && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=200`,
          {
            headers: {
              apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
              Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
            },
            cache: 'no-store',
          }
        ).catch(() => null);
        if (res?.ok) {
          const json = (await res.json().catch(() => ({}))) as { users?: typeof users };
          if (Array.isArray(json.users)) users = json.users;
        }
      }
      if (users.length === 0) break;
      for (const u of users) {
        const meta = (u.user_metadata || {}) as Record<string, unknown>;
        const metaSlug = typeof meta.store_slug === 'string' ? slugifyStore(meta.store_slug) : '';
        const metaName = typeof meta.store_name === 'string' ? meta.store_name.trim() : '';
        const derivedSlug = metaSlug || (metaName ? slugifyStore(metaName) : '');
        if (derivedSlug && derivedSlug === clean) {
          return {
            agent_id: u.id,
            store_slug: derivedSlug,
            store_name: metaName || derivedSlug,
            store_logo: typeof meta.store_logo === 'string' ? meta.store_logo : null,
            support_whatsapp: typeof meta.support_whatsapp === 'string' ? meta.support_whatsapp : null,
            custom_prices: {},
            is_active: true,
          };
        }
      }
      if (users.length < 200) break;
    }
    return null;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const store = await loadAgentStore(slug);
  if (!store) {
    return {
      title: 'Store Not Found',
      description: '',
      robots: { index: false, follow: false },
      openGraph: null,
      twitter: null,
    };
  }
  const logoUrl = `/api/agent/store/logo/${store.store_slug}`;
  return {
    title: store.store_name,
    description: `Buy MTN, Telecel, and AirtelTigo data bundles 24/7 from ${store.store_name}.`,
    robots: { index: false, follow: false },
    icons: {
      icon: logoUrl,
      shortcut: logoUrl,
      apple: logoUrl,
    },
    openGraph: null,
    twitter: null,
  };
}

export default async function AgentSubStorePage({ params }: Props) {
  const { slug } = await params;
  const store = await loadAgentStore(slug);

  if (!store || !store.agent_id) {
    return (
      <div className="min-h-[60svh] flex items-center justify-center px-4 py-16">
        <div className="max-w-md w-full rounded-[24px] bg-white border border-slate-200/80 p-8 text-center shadow-sm space-y-4">
          <h1 className="text-xl font-extrabold text-[#071B3A]">Agent Store Not Found</h1>
          <p className="text-sm text-slate-600">
            This store link is not active yet. Visit our main store to buy instant data bundles.
          </p>
          <Link
            href="/store"
            className="inline-flex items-center justify-center h-11 px-6 rounded-full bg-[#1677FF] text-white text-sm font-bold whitespace-nowrap"
          >
            Go to Main Store
          </Link>
        </div>
      </div>
    );
  }

  const baseBundles = await getMergedCatalogBundles({ includeInactive: false });
  const customPrices =
    store.custom_prices && typeof store.custom_prices === 'object'
      ? (store.custom_prices as Record<string, number>)
      : {};

  const agentBundles = baseBundles.map((b) => {
    const custom = Number(customPrices[b.id]);
    const safeRetail =
      Number.isFinite(custom) && custom > 0
        ? Number(Math.max(b.agentPrice, custom).toFixed(2))
        : b.retailPrice;
    return {
      ...b,
      retailPrice: safeRetail,
      promoPrice: null,
    };
  });

  return (
    <BuyPageClient
      initialBundles={agentBundles}
      agentStore={{
        agentId: String(store.agent_id),
        storeName: String(store.store_name),
        storeSlug: String(store.store_slug),
        storeLogo: store.store_logo ? String(store.store_logo) : null,
        supportWhatsapp: store.support_whatsapp ? String(store.support_whatsapp) : null,
      }}
    />
  );
}
