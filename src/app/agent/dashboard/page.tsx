import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AgentDashboardClient } from '@/components/AgentDashboardClient';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getMergedCatalogBundles } from '@/lib/catalog';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Agent Store | Seller Dashboard | XpressDataGH',
  description:
    'Manage your Express DataGh agent store, wholesale products, result checkers, transactions, withdrawals, promo codes, SMS tools, and sub-agents.',
};

export default async function AgentDashboardPage() {
  if (isSupabaseConfigured()) {
    try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getUser();
      if (!data?.user) {
        redirect('/agent');
      }
    } catch {
      redirect('/agent');
    }
  }
  const initialBundles = await getMergedCatalogBundles({ includeInactive: false });
  return <AgentDashboardClient initialBundles={initialBundles} />;
}