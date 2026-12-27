import { NextResponse } from 'next/server';
import { createAdminClient, createClient, isSupabaseAdminConfigured, isSupabaseConfigured } from '@/lib/supabase/server';
import { isPaystackConfigured, paystackInitializeTransaction, paystackVerifyTransaction } from '@/lib/paystack';
import { escapeTelegramHtml, sendTelegramAlert } from '@/lib/notifications';

export const dynamic = 'force-dynamic';

const ACTIVATION_FEE_GHS = 50;
const ACTIVATION_FEE_PESEWAS = 5000;

async function markAgentActivated(agentId: string, agentEmail: string | null, reference: string) {
  if (!isSupabaseAdminConfigured()) return;
  const admin = createAdminClient();
  const nowIso = new Date().toISOString();

  await admin
    .from('agent_stores')
    .update({
      is_activated: true,
      activation_reference: reference,
      activated_at: nowIso,
      updated_at: nowIso,
    })
    .eq('agent_id', agentId)
    .then(() => null, () => null);

  const { data: userRes } = await admin.auth.admin.getUserById(agentId).catch(() => ({ data: null }));
  await admin.auth.admin
    .updateUserById(agentId, {
      user_metadata: {
        ...(userRes?.user?.user_metadata || {}),
        agent_activated: true,
        activation_reference: reference,
        activated_at: nowIso,
      },
    })
    .catch(() => null);

  void sendTelegramAlert(
    [
      '<b>New Agent Activated (GHS 50.00)</b>',
      `Agent: ${escapeTelegramHtml(agentEmail || agentId)}`,
      `Reference: <code>${escapeTelegramHtml(reference)}</code>`,
    ].join('\n')
  ).catch(() => null);
}

export async function GET(request: Request) {
  if (!isSupabaseConfigured() || !isSupabaseAdminConfigured()) {
    return NextResponse.json({ activated: false, feeGhs: ACTIVATION_FEE_GHS });
  }

  try {
    const sb = await createClient();
    const { data: authData } = await sb.auth.getUser();
    const user = authData?.user;
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized', activated: false }, { status: 401 });
    }

    const admin = createAdminClient();
    const { searchParams } = new URL(request.url);
    const refParam = searchParams.get('reference')?.trim();

    // Check if returning from Paystack checkout
    if (refParam && isPaystackConfigured()) {
      const verify = await paystackVerifyTransaction(refParam);
      if (verify.ok) {
        const tx = verify.data?.data || {};
        const meta = (tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {}) as {
          purpose?: string;
          agentId?: string;
        };
        if (
          tx.status === 'success' &&
          Number(tx.amount || 0) >= ACTIVATION_FEE_PESEWAS &&
          meta.purpose === 'agent_activation' &&
          (!meta.agentId || meta.agentId === user.id)
        ) {
          const verifiedRef = String(tx.reference || refParam).trim();
          await markAgentActivated(user.id, user.email || null, verifiedRef);
          return NextResponse.json({
            activated: true,
            verifiedNow: true,
            reference: verifiedRef,
            feeGhs: ACTIVATION_FEE_GHS,
          });
        }
      }
    }

    // Check DB column first, fall back to auth metadata
    const { data: storeRow, error: storeErr } = await admin
      .from('agent_stores')
      .select('is_activated, activation_reference')
      .eq('agent_id', user.id)
      .maybeSingle();

    const metaActivated = user.user_metadata?.agent_activated === true;
    const activated = storeErr
      ? metaActivated
      : Boolean(storeRow?.is_activated || metaActivated);

    return NextResponse.json({
      activated,
      reference: storeRow?.activation_reference || user.user_metadata?.activation_reference || null,
      feeGhs: ACTIVATION_FEE_GHS,
    });
  } catch (err) {
    console.error('GET /api/agent/activation error:', err);
    return NextResponse.json({ error: 'Failed to check activation status' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
  }
  if (!isPaystackConfigured()) {
    return NextResponse.json({ error: 'Paystack is not configured.' }, { status: 503 });
  }

  try {
    const sb = await createClient();
    const { data: authData } = await sb.auth.getUser();
    const user = authData?.user;
    if (!user) {
      return NextResponse.json({ error: 'Please sign in first to activate your agent account.' }, { status: 401 });
    }

    const origin = new URL(request.url).origin;
    const now = new Date();
    const ymd = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}`;
    const reference = `XDG-ACT-${ymd}-${Math.floor(1000 + Math.random() * 9000)}`;

    const initRes = await paystackInitializeTransaction({
      email: user.email || 'agent@xpressdatagh.com',
      amountGhs: ACTIVATION_FEE_GHS,
      reference,
      callbackUrl: `${origin}/agent/dashboard`,
      metadata: {
        purpose: 'agent_activation',
        agentId: user.id,
        agentEmail: user.email || '',
        storeName: String(user.user_metadata?.store_name || ''),
      },
    });

    if (!initRes.ok || !initRes.data?.data?.authorization_url) {
      return NextResponse.json(
        { error: initRes.data?.message || 'Could not start GHS 50.00 activation payment.' },
        { status: initRes.status || 400 }
      );
    }

    return NextResponse.json({
      authorizationUrl: initRes.data.data.authorization_url,
      reference: initRes.data.data.reference || reference,
      feeGhs: ACTIVATION_FEE_GHS,
    });
  } catch (err) {
    console.error('POST /api/agent/activation error:', err);
    return NextResponse.json({ error: 'Failed to initialize activation payment.' }, { status: 500 });
  }
}
