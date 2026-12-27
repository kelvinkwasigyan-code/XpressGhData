import type { DataOrder } from '@/lib/store';
import { bsPollOrderStatus, isBundleServerConfigured } from '@/lib/bundle-server';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';

/**
 * Polls Bundle Server for any PROCESSING orders (up to maxToPoll) and persists
 * DELIVERED / REFUNDED status updates back into Supabase so Admin, Agent, and
 * Customer Track views never show stale PROCESSING statuses.
 */
export async function syncProcessingOrdersWithBundleServer<
  T extends Pick<DataOrder, 'reference' | 'status'>,
>(orders: T[], maxToPoll = 15): Promise<T[]> {
  if (!isBundleServerConfigured() || orders.length === 0) {
    return orders;
  }

  const processing = orders
    .filter((o) => String(o.status).toUpperCase() === 'PROCESSING' && o.reference)
    .slice(0, maxToPoll);

  if (processing.length === 0) return orders;

  const admin = isSupabaseAdminConfigured() ? createAdminClient() : null;

  await Promise.all(
    processing.map(async (order) => {
      try {
        const res = await bsPollOrderStatus(order.reference);
        if (!res.ok || !res.data) return;

        const remoteStatus = String(
          res.data?.data?.status || res.data?.status || ''
        ).toUpperCase();

        let nextStatus: DataOrder['status'] | null = null;
        if (remoteStatus === 'DELIVERED' || remoteStatus === 'COMPLETED' || remoteStatus === 'SUCCESS') {
          nextStatus = 'DELIVERED';
        } else if (remoteStatus === 'FAILED' || remoteStatus === 'REFUNDED' || remoteStatus === 'CANCELLED') {
          nextStatus = 'REFUNDED';
        }

        if (nextStatus) {
          order.status = nextStatus;
          if (admin) {
            await admin
              .from('orders')
              .update({ status: nextStatus, updated_at: new Date().toISOString() })
              .eq('reference', order.reference)
              .then(() => null, () => null);
          }
        }
      } catch (err) {
        console.error('Bundle Server order status poll warning:', err);
      }
    })
  );

  return orders;
}
