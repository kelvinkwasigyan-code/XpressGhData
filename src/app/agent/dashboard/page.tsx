import type { Metadata } from 'next';
import { AgentDashboardClient } from '@/components/AgentDashboardClient';
import { getMergedCatalogBundles } from '@/lib/catalog';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Agent Store | Seller Dashboard | XpressDataGH',
  description:
    'Manage your Express DataGh agent store, wholesale products, result checkers, transactions, withdrawals, promo codes, SMS tools, and sub-agents.',
};

export default async function AgentDashboardPage() {
  const initialBundles = await getMergedCatalogBundles({ includeInactive: false });
  return <AgentDashboardClient initialBundles={initialBundles} />;
}