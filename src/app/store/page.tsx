import type { Metadata } from 'next';
import { BuyPageClient } from '@/components/BuyPageClient';
import { getMergedCatalogBundles } from '@/lib/catalog';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Buy Data & Digital Services | XpressDataGH',
  description:
    'Buy MTN, Telecel, and AirtelTigo data bundles, Mashup, Bulk SMS, Airtime, WAEC/BECE checkers, TV subscriptions, and gift cards 24/7.',
  openGraph: {
    title: 'Buy Data & Digital Services | XpressDataGH',
    description:
      'Buy MTN, Telecel, and AirtelTigo data bundles, Mashup, Bulk SMS, Airtime, WAEC/BECE checkers, TV subscriptions, and gift cards 24/7.',
    images: ['/logo.jpg'],
  },
};

export default async function BuyPage({
  searchParams,
}: {
  searchParams: Promise<{ tier?: string }>;
}) {
  const sp = await searchParams;
  let initialTier: 'retail' | 'agent' = 'retail';
  if (sp?.tier === 'agent' && isSupabaseConfigured()) {
    try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      if (data?.user) {
        initialTier = 'agent';
      }
    } catch {
      // stay retail on error
    }
  }
  const initialBundles = await getMergedCatalogBundles({ includeInactive: false });
  return <BuyPageClient initialBundles={initialBundles} initialTier={initialTier} />;
}