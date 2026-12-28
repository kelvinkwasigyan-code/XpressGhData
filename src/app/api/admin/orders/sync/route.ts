import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/admin-auth';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';
import { syncProcessingOrdersWithBundleServer } from '@/lib/order-sync';
import type { DataOrder } from '@/lib/store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireAdminApi(request);
  if (!auth.ok) return auth.response;

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json({ synced: 0 });
  }

  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from('orders')
      .select('id, reference, status, batch_id')
      .in('status', ['PROCESSING', 'ON HOLD', 'REFUNDED'])
      .order('created_at', { ascending: false })
      .limit(20);

    if (!data || data.length === 0) {
      return NextResponse.json({ synced: 0, updated: [] });
    }

    const before = new Map(data.map((r) => [String(r.reference), String(r.status)]));
    const items = data.map((r) => ({
      reference: String(r.reference),
      status: String(r.status) as DataOrder['status'],
      batchId: r.batch_id ? String(r.batch_id) : undefined,
    }));

    await syncProcessingOrdersWithBundleServer(items, 20);

    const updated = items.filter((i) => before.get(i.reference) !== i.status);
    return NextResponse.json({ synced: items.length, updated });
  } catch (err) {
    console.error('POST /api/admin/orders/sync error:', err);
    return NextResponse.json({ error: 'Failed to sync order statuses' }, { status: 500 });
  }
}
