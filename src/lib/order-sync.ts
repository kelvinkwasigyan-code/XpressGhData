import type { DataOrder } from '@/lib/store';
import { bsPollOrderStatus, isBundleServerConfigured } from '@/lib/bundle-server';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';

/**
 * Polls Bundle Server for non-delivered orders (PROCESSING, ON HOLD, or wrongly REFUNDED)
 * and persists real status updates back into Supabase so Admin, Agent, and Customer Track
 * views always match Bundle Server.
 */
export async function syncProcessingOrdersWithBundleServer<
  T extends Pick<DataOrder, 'reference' | 'status'> & { batchId?: string },
>(orders: T[], maxToPoll = 20): Promise<T[]> {
  if (!isBundleServerConfigured() || orders.length === 0) {
    return orders;
  }

  const candidates = orders
    .filter((o) => {
      const st = String(o.status).toUpperCase();
      return (st === 'PROCESSING' || st === 'ON HOLD' || st === 'REFUNDED') && o.reference;
    })
    .slice(0, maxToPoll);

  if (candidates.length === 0) return orders;

  const admin = isSupabaseAdminConfigured() ? createAdminClient() : null;

  await Promise.all(
    candidates.map(async (order) => {
      try {
        const pollRef =
          order.batchId && /-R\d+$/i.test(order.batchId) ? order.batchId : order.reference;
        let res = await bsPollOrderStatus(pollRef);
        let remoteStatus = String(
          res.data?.data?.status || res.data?.status || ''
        ).toUpperCase();

        // If retry ref wasn't delivered, also check base order.reference in case original dispatch succeeded
        if (
          pollRef !== order.reference &&
          remoteStatus !== 'DELIVERED' &&
          remoteStatus !== 'COMPLETED' &&
          remoteStatus !== 'SUCCESS'
        ) {
          const baseRes = await bsPollOrderStatus(order.reference);
          const baseStatus = String(
            baseRes.data?.data?.status || baseRes.data?.status || ''
          ).toUpperCase();
          if (baseStatus === 'DELIVERED' || baseStatus === 'COMPLETED' || baseStatus === 'SUCCESS') {
            res = baseRes;
            remoteStatus = baseStatus;
          }
        }

        if (!res.ok || !res.data) return;

        let nextStatus: DataOrder['status'] | null = null;
        if (remoteStatus === 'DELIVERED' || remoteStatus === 'COMPLETED' || remoteStatus === 'SUCCESS') {
          nextStatus = 'DELIVERED';
        } else if (remoteStatus === 'PROCESSING' || remoteStatus === 'PENDING' || remoteStatus === 'QUEUED') {
          if (String(order.status).toUpperCase() !== 'PROCESSING') {
            nextStatus = 'PROCESSING';
          }
        } else if (remoteStatus === 'FAILED' || remoteStatus === 'REFUNDED' || remoteStatus === 'CANCELLED') {
          // Provider refunded admin's stock wallet, NOT the customer — hold for admin retry or manual customer refund
          if (String(order.status).toUpperCase() !== 'DELIVERED' && String(order.status).toUpperCase() !== 'REFUNDED') {
            nextStatus = 'ON HOLD';
          }
        }

        if (nextStatus && nextStatus !== order.status) {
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
