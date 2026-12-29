import { NextResponse } from 'next/server';
import type { DataOrder } from '@/lib/store';
import { createAdminClient, createClient, isSupabaseAdminConfigured, isSupabaseConfigured } from '@/lib/supabase/server';
import { notifyWithdrawalEvent } from '@/lib/notifications';
import { getMergedCatalogBundles } from '@/lib/catalog';
import { syncProcessingOrdersWithBundleServer } from '@/lib/order-sync';

export const dynamic = 'force-dynamic';

async function resolveAuthenticatedAgent(request: Request): Promise<{ id: string; email: string | null } | null> {
  if (isSupabaseConfigured()) {
    try {
      const sb = await createClient();
      const { data: authData } = await sb.auth.getUser();
      if (authData?.user?.id) {
        return { id: authData.user.id, email: authData.user.email || null };
      }
    } catch {
      // fall through to Bearer token check
    }
  }

  const authHeader = request.headers.get('authorization') || '';
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  if (bearer && isSupabaseAdminConfigured()) {
    try {
      const admin = createAdminClient();
      const { data } = await admin.auth.getUser(bearer);
      if (data?.user?.id) {
        return { id: data.user.id, email: data.user.email || null };
      }
    } catch {
      // ignore
    }
  }

  return null;
}

export async function GET(request: Request) {
  const agent = await resolveAuthenticatedAgent(request);
  if (!agent) {
    return NextResponse.json(
      {
        error: 'Unauthorized',
        totalSales: 0,
        netProfit: 0,
        minWithdrawal: 30,
        withdrawalFeePercent: 2,
        activeCustomers: 0,
        orders: [],
      },
      { status: 401 }
    );
  }

  let orders: DataOrder[] = [];
  const recordedProfits = new Map<string, number>();

  if (isSupabaseAdminConfigured()) {
    try {
      const admin = createAdminClient();
      const { data: rows, error } = await admin
        .from('orders')
        .select('*')
        .eq('agent_id', agent.id)
        .order('created_at', { ascending: false })
        .limit(100);

      if (!error && Array.isArray(rows)) {
        orders = rows.map((row) => {
          const id = String(row.id);
          if (row.agent_profit !== null && row.agent_profit !== undefined) {
            recordedProfits.set(id, Number(row.agent_profit || 0));
          }
          return {
            id,
            reference: String(row.reference),
            phone: String(row.phone),
            network: row.network,
            bundleId: String(row.bundle_id || ''),
            bundleTitle: String(row.bundle_title || ''),
            volumeLabel: String(row.volume_label || ''),
            tier: 'agent' as const,
            unitPrice: Number(row.unit_price || 0),
            gatewayFee: Number(row.gateway_fee || 0),
            totalPaid: Number(row.total_paid || 0),
            method: row.method === 'wallet' ? 'wallet' : 'momo',
            status: row.status,
            batchId: String(row.batch_id || ''),
            portalId: String(row.portal_id || ''),
            position: Number(row.position || 0),
            portal: String(row.portal || 'Bundle Server'),
            createdAt: String(row.created_at),
          };
        });
      }
    } catch (err) {
      console.error('Agent overview query warning:', err);
    }
  }

  await syncProcessingOrdersWithBundleServer(orders, 15).catch(() => null);

  const liveBundles = await getMergedCatalogBundles();
  const agentCostById = new Map<string, number>();
  for (const b of liveBundles) {
    agentCostById.set(b.id, Number(b.agentPrice || 0));
  }

  const getOrderProfit = (o: (typeof orders)[number]) => {
    if (String(o.status).toUpperCase() === 'REFUNDED') return 0;
    const locked = recordedProfits.get(o.id);
    if (typeof locked === 'number' && Number.isFinite(locked)) {
      return Math.max(0, locked);
    }
    const cost = agentCostById.get(o.bundleId);
    if (typeof cost !== 'number' || cost <= 0) return 0;
    return Math.max(0, o.unitPrice - cost);
  };

  const activeOrders = orders.filter((o) => String(o.status).toUpperCase() !== 'REFUNDED');
  const totalSales = activeOrders.reduce((sum, o) => sum + o.totalPaid, 0);
  const netProfit = activeOrders.reduce((sum, o) => sum + getOrderProfit(o), 0);
  const uniqueCustomers = new Set(activeOrders.map((o) => o.phone)).size;

  const enrichedOrders = orders.map((o) => ({
    ...o,
    agentProfit: Number(getOrderProfit(o).toFixed(2)),
  }));

  return NextResponse.json({
    totalSales,
    netProfit,
    minWithdrawal: 30,
    withdrawalFeePercent: 2,
    activeCustomers: uniqueCustomers,
    orders: enrichedOrders,
  });
}

const MIN_WITHDRAWAL_GHS = 30;
const WITHDRAWAL_FEE_RATE = 0.02;

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const amount = Number(body?.amount || 0);
  const phone = String(body?.phone || '').trim();
  if (!Number.isFinite(amount) || amount <= 0 || !phone) {
    return NextResponse.json({ error: 'Valid amount and MoMo number are required.' }, { status: 400 });
  }
  if (amount < MIN_WITHDRAWAL_GHS) {
    return NextResponse.json(
      { error: `Minimum withdrawal amount is GHS ${MIN_WITHDRAWAL_GHS.toFixed(2)}.` },
      { status: 400 }
    );
  }
  const withdrawalFee = Number((amount * WITHDRAWAL_FEE_RATE).toFixed(2));
  const netPayout = Number((amount - withdrawalFee).toFixed(2));
  const reference = `WD-${Date.now().toString().slice(-6)}`;
  const agent = await resolveAuthenticatedAgent(request);
  if (!agent) {
    return NextResponse.json({ error: 'Unauthorized. Please sign in again.' }, { status: 401 });
  }
  const agentEmail: string | null = String(body?.email || '').trim() || agent.email;
  const agentId: string = agent.id;

  if (isSupabaseAdminConfigured()) {
    try {
      const admin = createAdminClient();
      await admin.from('withdrawals').insert({
        agent_id: agentId,
        agent_email: agentEmail,
        momo_number: phone,
        amount: netPayout,
        status: 'PENDING',
        transfer_reference: reference,
      });
    } catch (err) {
      console.error('Withdrawal insert warning:', err);
    }
  }

  await notifyWithdrawalEvent({
    action: 'REQUESTED',
    momoNumber: phone,
    amount: netPayout,
    agentEmail,
    reference,
  });

  return NextResponse.json({
    success: true,
    reference,
    requestedAmount: amount,
    fee: withdrawalFee,
    netPayout,
    message: `Withdrawal ${reference} submitted. Requested: GHS ${amount.toFixed(2)} • 2% Fee: GHS ${withdrawalFee.toFixed(2)} • Net MoMo Payout: GHS ${netPayout.toFixed(2)} to ${phone}.`,
  });
}