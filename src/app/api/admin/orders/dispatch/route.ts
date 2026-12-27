import { NextResponse } from 'next/server';
import { BUNDLES, createDataOrder, type DataOrder } from '@/lib/store';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';
import { bsFetchWalletBalance, bsPlaceCheckerOrder, bsPlaceDataOrder, isBundleServerConfigured } from '@/lib/bundle-server';
import { logAdminAudit, requireAdminApi } from '@/lib/admin-auth';
import { evaluateStockWalletBalance, notifyNewOrder } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireAdminApi(request);
  if (!auth.ok) return auth.response;

  try {
    const body = (await request.json()) as {
      phone?: string;
      bundleId?: string;
      customerName?: string;
      reason?: string;
    };

    const phone = String(body.phone || '').trim();
    const bundleId = String(body.bundleId || '').trim();
    const customerName = String(body.customerName || 'Admin Manual Dispatch').trim();

    const result = createDataOrder({
      customerName,
      phone,
      bundleId,
      method: 'wallet',
      tier: 'agent',
      useStockApiWallet: true,
    });

    if (result.error || !result.order) {
      return NextResponse.json({ error: result.error || 'Invalid dispatch details.' }, { status: 400 });
    }

    const order: DataOrder = result.order;
    const bundle = BUNDLES.find((b) => b.id === bundleId);

    if (isBundleServerConfigured() && bundle) {
      try {
        if (
          (bundle.category === 'non_expiry_data' || bundle.category === '90_day_data') &&
          (order.network === 'YELLO' || order.network === 'TELECEL' || order.network === 'AIRTELTIGO')
        ) {
          const res = await bsPlaceDataOrder({
            network: order.network,
            bundleCode: bundle.bundleCode,
            recipientPhone: order.phone,
            reference: order.reference,
          });
          if (!res.ok) {
            const msg = String(res.data?.message || res.data?.error || '').toLowerCase();
            order.status = msg.includes('already') || msg.includes('duplicate') ? 'PROCESSING' : 'ON HOLD';
          } else {
            const remoteStatus = String(res.data?.data?.status || res.data?.status || '').toUpperCase();
            if (remoteStatus === 'DELIVERED' || remoteStatus === 'COMPLETED') {
              order.status = 'DELIVERED';
            }
          }
        } else if (bundle.category === 'result_checker') {
          const checkerType = bundle.bundleCode === 'BECE' ? 'BECE' : 'WAEC';
          const res = await bsPlaceCheckerOrder({
            checkerType,
            recipientPhone: order.phone,
            reference: order.reference,
          });
          if (!res.ok) {
            const msg = String(res.data?.message || res.data?.error || '').toLowerCase();
            order.status = msg.includes('already') || msg.includes('duplicate') ? 'PROCESSING' : 'ON HOLD';
          } else {
            const remoteStatus = String(res.data?.data?.status || res.data?.status || '').toUpperCase();
            if (remoteStatus === 'DELIVERED' || remoteStatus === 'COMPLETED') {
              order.status = 'DELIVERED';
            }
          }
        }
      } catch {
        order.status = 'ON HOLD';
      }
    }

    if (isSupabaseAdminConfigured()) {
      try {
        const admin = createAdminClient();
        if (bundle) {
          await admin
            .from('products')
            .upsert(
              {
                id: bundle.id,
                network: bundle.network,
                network_label: bundle.networkLabel,
                category: bundle.category,
                volume_label: bundle.volumeLabel,
                title: bundle.title,
                validity: bundle.validity,
                retail_price: bundle.retailPrice,
                agent_price: bundle.agentPrice,
                promo_price: bundle.promoPrice,
                requires_smartcard: Boolean(bundle.requiresSmartcard),
                is_active: true,
              },
              { onConflict: 'id', ignoreDuplicates: true }
            )
            .then(() => null, () => null);
        }
        const dispatchRow = {
          reference: order.reference,
          phone: order.phone,
          network: order.network,
          bundle_id: order.bundleId,
          bundle_title: order.bundleTitle,
          volume_label: order.volumeLabel,
          tier: order.tier,
          unit_price: order.unitPrice,
          gateway_fee: order.gatewayFee,
          total_paid: order.totalPaid,
          method: order.method,
          status: order.status,
          batch_id: order.batchId,
          portal_id: order.portalId,
          position: order.position,
          portal: 'Admin Manual Dispatch',
        };
        const { error: insErr } = await admin.from('orders').insert(dispatchRow);
        if (insErr && insErr.code !== '23505') {
          await admin.from('orders').insert({ ...dispatchRow, bundle_id: null });
        }
      } catch (err) {
        console.error('Supabase manual dispatch insert warning:', err);
      }
    }

    await Promise.allSettled([
      logAdminAudit({
        actorId: auth.actorId,
        actorEmail: auth.actorEmail,
        action: 'MANUAL_DISPATCH',
        targetType: 'order',
        targetId: order.reference,
        reason: body.reason || `Dispatched ${order.bundleTitle} to ${order.phone}`,
        metadata: { bundleId, phone, status: order.status },
      }),
      notifyNewOrder({ order, agentName: 'Admin Manual Dispatch' }),
      (async () => {
        if (isBundleServerConfigured()) {
          const wRes = await bsFetchWalletBalance().catch(() => null);
          if (wRes?.ok && typeof wRes.balance === 'number') {
            await evaluateStockWalletBalance(wRes.balance);
            return;
          }
        }
        if (typeof result.walletBalance === 'number') {
          await evaluateStockWalletBalance(result.walletBalance);
        }
      })(),
    ]);

    return NextResponse.json({ ok: true, order });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Manual dispatch failed' },
      { status: 500 }
    );
  }
}
