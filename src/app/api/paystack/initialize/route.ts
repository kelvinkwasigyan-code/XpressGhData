import { NextResponse } from 'next/server';
import { isPaystackConfigured, paystackInitializeTransaction } from '@/lib/paystack';
import { resolveAuthoritativeCheckoutPrice } from '@/lib/checkout-pricing';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    if (!isPaystackConfigured()) {
      return NextResponse.json(
        { error: 'PAYSTACK_SECRET_KEY is not configured.' },
        { status: 503 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const reference = String(body?.reference || `XDG-${Date.now()}`).trim();
    const rawEmail = String(body?.email || '').trim().toLowerCase();
    const meta = (body?.metadata && typeof body.metadata === 'object' ? body.metadata : {}) as {
      phone?: string;
      bundleId?: string;
      tier?: string;
      agentId?: string;
      agentSlug?: string;
    };
    const metaPhone = String(meta.phone || '').replace(/[^0-9]/g, '');
    const email =
      rawEmail && rawEmail !== 'customer@xpressdatagh.com' && rawEmail.includes('@')
        ? rawEmail
        : `${metaPhone || reference.toLowerCase()}@customers.xpressdatagh.com`;
    let amountGhs = Number(body?.amountGhs || 0);
    const callbackUrl = body?.callbackUrl ? String(body.callbackUrl) : undefined;

    // Enforce server-side bundle price & stock availability when bundleId is provided
    let effectiveTier: 'retail' | 'agent' = 'retail';
    if (meta.tier === 'agent') {
      if (meta.agentId || meta.agentSlug) {
        effectiveTier = 'agent';
      } else if (isSupabaseConfigured()) {
        try {
          const sb = await createClient();
          const { data } = await sb.auth.getUser();
          if (data?.user) effectiveTier = 'agent';
        } catch {
          effectiveTier = 'retail';
        }
      }
    }

    if (meta.bundleId) {
      const authPrice = await resolveAuthoritativeCheckoutPrice({
        bundleId: String(meta.bundleId).trim(),
        tier: effectiveTier,
        agentId: meta.agentId ? String(meta.agentId).trim() : undefined,
        agentSlug: meta.agentSlug ? String(meta.agentSlug).trim() : undefined,
      });
      if (!authPrice) {
        return NextResponse.json({ error: 'Selected bundle was not found.' }, { status: 400 });
      }
      if (authPrice.bundle.outOfStock) {
        return NextResponse.json(
          { error: `${authPrice.bundle.title} is temporarily paused (${authPrice.bundle.restockLabel || 'Now Restocking...'}).` },
          { status: 400 }
        );
      }
      amountGhs = authPrice.totalPaid;
    }

    if (!Number.isFinite(amountGhs) || amountGhs <= 0) {
      return NextResponse.json({ error: 'Invalid payment amount.' }, { status: 400 });
    }

    const result = await paystackInitializeTransaction({
      email,
      amountGhs,
      reference,
      callbackUrl,
      metadata: body?.metadata && typeof body.metadata === 'object' ? body.metadata : undefined,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.data?.message || 'Could not initialize Paystack transaction.' },
        { status: result.status || 400 }
      );
    }

    return NextResponse.json({
      authorizationUrl: result.data?.data?.authorization_url,
      accessCode: result.data?.data?.access_code,
      reference: result.data?.data?.reference || reference,
    });
  } catch {
    return NextResponse.json(
      { error: 'Failed to initialize Paystack checkout.' },
      { status: 500 }
    );
  }
}