import { NextResponse } from 'next/server';
import { fulfillStoreOrder } from '@/lib/order-fulfillment';
import { isPaystackConfigured, paystackVerifyTransaction } from '@/lib/paystack';
import { resolveAuthoritativeCheckoutPrice, verifyPaystackPaidAmount } from '@/lib/checkout-pricing';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    if (body?.method === 'wallet') {
      return NextResponse.json(
        { error: 'Wallet checkout is disabled. All payments must go through Paystack.' },
        { status: 400 }
      );
    }

    const reference = body?.reference ? String(body.reference).trim() : '';
    const bundleId = String(body?.bundleId || '').trim();
    if (!reference) {
      return NextResponse.json(
        { error: 'Verified Paystack payment reference is required.' },
        { status: 400 }
      );
    }

    if (!isPaystackConfigured()) {
      return NextResponse.json(
        { error: 'Paystack verification is not configured.' },
        { status: 503 }
      );
    }

    const verify = await paystackVerifyTransaction(reference);
    if (!verify.ok) {
      return NextResponse.json(
        { error: 'Could not verify Paystack payment reference.' },
        { status: 402 }
      );
    }

    const tx = verify.data?.data || {};
    const txMeta = (tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {}) as {
      tier?: string;
      agentId?: string;
      agentSlug?: string;
      agentName?: string;
      bundleId?: string;
    };
    const effectiveBundleId = String(txMeta.bundleId || bundleId).trim();
    const effectiveTier = (txMeta.tier || body?.tier) === 'agent' ? 'agent' : 'retail';

    const authPrice = await resolveAuthoritativeCheckoutPrice({
      bundleId: effectiveBundleId,
      tier: effectiveTier,
      agentId: txMeta.agentId ? String(txMeta.agentId).trim() : undefined,
      agentSlug: txMeta.agentSlug ? String(txMeta.agentSlug).trim() : undefined,
    });
    if (!authPrice) {
      return NextResponse.json({ error: 'Selected bundle was not found.' }, { status: 400 });
    }

    const amountCheck = verifyPaystackPaidAmount(tx, authPrice.totalPaid);
    if (!amountCheck.ok) {
      return NextResponse.json(
        { error: amountCheck.reason || 'Paystack payment amount verification failed.' },
        { status: 402 }
      );
    }

    const res = await fulfillStoreOrder({
      customerName: String(body?.customerName || '').trim(),
      customerEmail: String(body?.customerEmail || '').trim(),
      agentName: String(txMeta.agentName || body?.agentName || '').trim(),
      agentId: txMeta.agentId ? String(txMeta.agentId).trim() : undefined,
      agentSlug: txMeta.agentSlug ? String(txMeta.agentSlug).trim() : undefined,
      customUnitPrice: authPrice.unitPrice,
      phone: String(body?.phone || '').trim(),
      bundleId: effectiveBundleId,
      method: 'momo',
      tier: effectiveTier,
      reference: String(tx.reference || reference).trim(),
      bypassKillswitchForPaidOrder: true,
    });

    if (!res.ok || !res.order) {
      return NextResponse.json(
        { error: res.error || 'Could not process your order.', walletBalance: res.walletBalance },
        { status: res.statusCode || 400 }
      );
    }

    return NextResponse.json({
      success: true,
      alreadyExists: Boolean(res.alreadyExists),
      order: res.order,
      walletBalance: res.walletBalance,
    });
  } catch {
    return NextResponse.json(
      { error: 'Could not process your order. Please try again.' },
      { status: 500 }
    );
  }
}
