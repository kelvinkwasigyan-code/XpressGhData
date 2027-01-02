import { NextResponse } from 'next/server';
import {
  bsPlaceDataOrder,
  isBundleServerConfigured,
  verifyBundleServerWebhookSignature,
} from '@/lib/bundle-server';
import { notifyWebhookOrderUpdate } from '@/lib/notifications';
import { BUNDLES, normalizeGhanaPhone } from '@/lib/store';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get('x-bundleserver-signature');

    if (
      process.env.BUNDLE_SERVER_WEBHOOK_SECRET &&
      !process.env.BUNDLE_SERVER_WEBHOOK_SECRET.includes('xxxxxxxx') &&
      !verifyBundleServerWebhookSignature(rawBody, signature)
    ) {
      return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
    }

    const payload = JSON.parse(rawBody || '{}');
    const event = String(payload?.event || '').toLowerCase();
    const rawDataStatus = String(payload?.data?.status || payload?.status || '').toLowerCase();
    const externalRef = String(
      payload?.data?.external_reference || payload?.external_reference || ''
    ).trim();
    const internalRef = String(
      payload?.data?.reference || payload?.reference || ''
    ).trim();
    const baseRef = (externalRef || internalRef).replace(/-R\d+$/i, '');
    const logRef = baseRef || externalRef || internalRef;

    // Handle Bundle Server number.ready event -> auto-retry ON HOLD orders for this phone
    if (event === 'number.ready' && isSupabaseAdminConfigured() && isBundleServerConfigured()) {
      const rawPhone = String(
        payload?.data?.recipient_phone ||
          payload?.data?.phone_number ||
          payload?.recipient_phone ||
          payload?.phone_number ||
          ''
      ).trim();
      const normalized = rawPhone ? normalizeGhanaPhone(rawPhone) : '';
      if (normalized) {
        const admin = createAdminClient();
        const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const { data: heldOrders } = await admin
          .from('orders')
          .select('id, reference, phone, network, bundle_id')
          .eq('phone', normalized)
          .eq('status', 'ON HOLD')
          .gte('created_at', sinceIso)
          .limit(3);

        if (Array.isArray(heldOrders) && heldOrders.length > 0) {
          for (const ord of heldOrders) {
            const bundle = BUNDLES.find((b) => b.id === String(ord.bundle_id || ''));
            if (!bundle || (ord.network !== 'YELLO' && ord.network !== 'TELECEL' && ord.network !== 'AIRTELTIGO')) {
              continue;
            }
            const retryRef = `${String(ord.reference)}-R${Date.now().toString().slice(-4)}`;
            const bsRes = await bsPlaceDataOrder({
              network: ord.network,
              bundleCode: bundle.bundleCode,
              recipientPhone: normalized,
              reference: retryRef,
            }).catch(() => null);
            if (bsRes?.ok) {
              await admin
                .from('orders')
                .update({
                  status: 'PROCESSING',
                  batch_id: retryRef,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', ord.id)
                .then(() => null, () => null);
            }
          }
        }
      }
      return NextResponse.json({ received: true, event });
    }

    if (!logRef) {
      return NextResponse.json({ received: true });
    }

    const mappedStatus =
      event === 'order.delivered' ||
      event === 'order.completed' ||
      event === 'order.success' ||
      rawDataStatus === 'delivered' ||
      rawDataStatus === 'completed' ||
      rawDataStatus === 'success'
        ? 'DELIVERED'
        : event === 'order.processing' ||
            rawDataStatus === 'processing' ||
            rawDataStatus === 'pending' ||
            rawDataStatus === 'queued'
          ? 'PROCESSING'
          : event === 'order.failed' ||
              event === 'order.refunded' ||
              rawDataStatus === 'failed' ||
              rawDataStatus === 'refunded' ||
              rawDataStatus === 'cancelled'
            ? 'ON HOLD'
            : null;

    let orderMeta: {
      customerName?: string;
      phone?: string;
      bundleTitle?: string;
      volumeLabel?: string;
      network?: string;
      totalPaid?: number;
      tier?: string;
    } = {
      phone: payload?.data?.recipient_phone ? String(payload.data.recipient_phone) : undefined,
      bundleTitle: payload?.data?.bundle_code ? String(payload.data.bundle_code) : undefined,
    };

    if (isSupabaseAdminConfigured()) {
      const admin = createAdminClient();
      await admin
        .from('webhook_logs')
        .insert({
          provider: 'bundle_server',
          event_type: event || 'unknown',
          reference: logRef,
          status: mappedStatus || 'received',
          payload,
        })
        .then(() => null, () => null);

      if (mappedStatus) {
        const matchFilter =
          externalRef && externalRef !== baseRef
            ? `reference.eq.${baseRef},batch_id.eq.${externalRef}`
            : `reference.eq.${baseRef}`;

        const { data: existingOrder } = await admin
          .from('orders')
          .select('*')
          .or(matchFilter)
          .maybeSingle();

        // Never downgrade a DELIVERED order to ON HOLD or PROCESSING
        const currentStatus = String(existingOrder?.status || '').toUpperCase();
        const shouldUpdate =
          Boolean(existingOrder) &&
          (mappedStatus === 'DELIVERED' ||
            (currentStatus !== 'DELIVERED' && currentStatus !== 'REFUNDED'));

        if (shouldUpdate && existingOrder) {
          const { data: updatedOrder } = await admin
            .from('orders')
            .update({
              status: mappedStatus,
              updated_at: new Date().toISOString(),
            })
            .eq('id', existingOrder.id)
            .select('*')
            .maybeSingle();

          const row = updatedOrder || existingOrder;
          orderMeta = {
            phone: String(row.phone || orderMeta.phone || '') || undefined,
            bundleTitle: String(row.bundle_title || orderMeta.bundleTitle || '') || undefined,
            volumeLabel: String(row.volume_label || '') || undefined,
            network: String(row.network || '') || undefined,
            totalPaid: typeof row.total_paid === 'number' ? row.total_paid : Number(row.total_paid || 0),
            tier: row.tier === 'agent' ? 'Agent Store' : 'Storefront',
          };
        }
      }
    }

    if (mappedStatus) {
      await notifyWebhookOrderUpdate({
        reference: logRef,
        event,
        status: mappedStatus,
        ...orderMeta,
      });
    }

    return NextResponse.json({ received: true, event, reference: logRef });
  } catch (err) {
    console.error('Bundle Server webhook error:', err);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}