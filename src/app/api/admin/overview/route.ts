import { NextResponse } from 'next/server';
import { getRecentOrders } from '@/lib/store';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';
import { logAdminAudit, requireAdminApi } from '@/lib/admin-auth';
import { bsFetchWalletBalance, isBundleServerConfigured } from '@/lib/bundle-server';
import { evaluateStockWalletBalance, getNotificationConfig } from '@/lib/notifications';
import { getMergedCatalogBundles } from '@/lib/catalog';
import { paystackFetchRecentXdgOrders } from '@/lib/paystack';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireAdminApi(request);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  if (searchParams.get('unlock') === '1') {
    await logAdminAudit({
      actorId: auth.actorId,
      actorEmail: auth.actorEmail,
      action: 'ADMIN_LOGIN',
      targetType: 'session',
      reason: 'Admin console unlocked',
    });
  }

  let orders = getRecentOrders(50);
  let profiles: Record<string, unknown>[] = [];
  let products: Record<string, unknown>[] = [];
  let withdrawals: Record<string, unknown>[] = [];
  let promoCodes: Record<string, unknown>[] = [];
  let auditLogs: Record<string, unknown>[] = [];
  let webhookLogs: Record<string, unknown>[] = [];
  let platformSettings: Record<string, unknown>[] = [];
  let notificationLogs: Record<string, unknown>[] = [];
  let agentDirectory: Record<string, unknown>[] = [];
  let stockWalletBalance: number | null = null;

  if (isBundleServerConfigured()) {
    try {
      const wRes = await bsFetchWalletBalance().catch(() => null);
      if (wRes?.ok && typeof wRes.balance === 'number') {
        stockWalletBalance = wRes.balance;
        await evaluateStockWalletBalance(wRes.balance, { detectDeposit: true });
      }
    } catch {
      // non-blocking
    }
  }

  const [notificationState, catalogBundles] = await Promise.all([
    getNotificationConfig(),
    getMergedCatalogBundles({ includeInactive: true }),
  ]);

  if (isSupabaseAdminConfigured()) {
    try {
      const admin = createAdminClient();
      const [ordersRes, profilesRes, productsRes, withdrawalsRes, promosRes, auditRes, webhooksRes, settingsRes, notifLogsRes, storesRes, authUsersRes] =
        await Promise.all([
          admin.from('orders').select('*').order('created_at', { ascending: false }).limit(500),
          admin.from('profiles').select('id, email, full_name, phone, role, wallet_balance, created_at').order('created_at', { ascending: false }).limit(200),
          admin.from('products').select('*').order('sort_order', { ascending: true }),
          admin.from('withdrawals').select('*').order('created_at', { ascending: false }).limit(100),
          admin.from('promo_codes').select('*').order('created_at', { ascending: false }).limit(50),
          admin.from('admin_audit_logs').select('*').order('created_at', { ascending: false }).limit(100),
          admin.from('webhook_logs').select('*').order('created_at', { ascending: false }).limit(50),
          admin.from('platform_settings').select('*'),
          admin.from('notification_logs').select('*').order('created_at', { ascending: false }).limit(50),
          admin.from('agent_stores').select('*').order('created_at', { ascending: false }).limit(200),
          admin.auth.admin.listUsers({ perPage: 200 }).catch(() => ({ data: { users: [] } })),
        ]);

      if (ordersRes.data) {
        const dbOrders = ordersRes.data.map((row) => ({
          id: String(row.id),
          reference: String(row.reference),
          phone: String(row.phone),
          network: row.network,
          bundleId: String(row.bundle_id || ''),
          bundleTitle: String(row.bundle_title || ''),
          volumeLabel: String(row.volume_label || ''),
          tier: row.tier === 'agent' ? ('agent' as const) : ('retail' as const),
          unitPrice: Number(row.unit_price || 0),
          gatewayFee: Number(row.gateway_fee || 0),
          totalPaid: Number(row.total_paid || 0),
          method: row.method === 'wallet' ? ('wallet' as const) : ('momo' as const),
          status: row.status,
          batchId: String(row.batch_id || ''),
          portalId: String(row.portal_id || ''),
          position: Number(row.position || 0),
          portal: String(row.portal || 'Bundle Server'),
          createdAt: String(row.created_at),
        }));
        const dbRefs = new Set(dbOrders.map((o) => o.reference.toUpperCase()));
        const memMissing = orders.filter((o) => !dbRefs.has(o.reference.toUpperCase()));
        orders = [...dbOrders, ...memMissing];
      }
      if (profilesRes.data) profiles = profilesRes.data;
      if (productsRes.data) products = productsRes.data;
      if (withdrawalsRes.data) withdrawals = withdrawalsRes.data;
      if (promosRes.data) promoCodes = promosRes.data;
      if (auditRes.data) auditLogs = auditRes.data;
      if (webhooksRes.data) webhookLogs = webhooksRes.data;
      if (settingsRes.data) platformSettings = settingsRes.data;
      if (notifLogsRes.data) notificationLogs = notifLogsRes.data;

      // Build unified Agent Details Directory from agent_stores + auth.users + profiles
      const authUsers = Array.isArray(authUsersRes?.data?.users) ? authUsersRes.data.users : [];
      const userById = new Map(authUsers.map((u) => [u.id, u]));
      const profileById = new Map((profilesRes.data || []).map((p) => [String(p.id), p]));
      const storeRows = Array.isArray(storesRes.data) ? storesRes.data : [];
      const seenAgentIds = new Set<string>();

      for (const st of storeRows) {
        const uid = String(st.agent_id || st.id || '');
        if (uid) seenAgentIds.add(uid);
        const u = userById.get(uid);
        const p = profileById.get(uid);
        const meta = (u?.user_metadata || {}) as Record<string, unknown>;
        const customPricesObj =
          st.custom_prices && typeof st.custom_prices === 'object'
            ? (st.custom_prices as Record<string, number>)
            : {};
        agentDirectory.push({
          agentId: uid,
          fullName: String(meta.full_name || p?.full_name || st.store_name || 'Agent'),
          email: String(st.agent_email || u?.email || p?.email || ''),
          storeName: String(st.store_name || meta.store_name || ''),
          storeSlug: String(st.store_slug || meta.store_slug || ''),
          phone: String(meta.phone || p?.phone || st.support_whatsapp || ''),
          supportWhatsapp: String(st.support_whatsapp || meta.support_whatsapp || ''),
          momoPayout: String(st.momo_payout || meta.momo_payout || ''),
          region: String(meta.region || ''),
          dailyOrdersTarget: String(meta.daily_orders_target || ''),
          customPricesCount: Object.keys(customPricesObj).length,
          isActive: st.is_active !== false,
          createdAt: String(st.created_at || u?.created_at || ''),
        });
      }

      for (const u of authUsers) {
        if (seenAgentIds.has(u.id)) continue;
        const meta = (u.user_metadata || {}) as Record<string, unknown>;
        const p = profileById.get(u.id);
        if (meta.role === 'agent' || p?.role === 'agent' || meta.store_name) {
          agentDirectory.push({
            agentId: u.id,
            fullName: String(meta.full_name || p?.full_name || 'Agent'),
            email: String(u.email || p?.email || ''),
            storeName: String(meta.store_name || ''),
            storeSlug: String(meta.store_slug || ''),
            phone: String(meta.phone || p?.phone || meta.support_whatsapp || ''),
            supportWhatsapp: String(meta.support_whatsapp || ''),
            momoPayout: String(meta.momo_payout || ''),
            region: String(meta.region || ''),
            dailyOrdersTarget: String(meta.daily_orders_target || ''),
            customPricesCount: 0,
            isActive: true,
            createdAt: String(u.created_at || ''),
          });
        }
      }
    } catch (err) {
      console.error('Admin overview query warning:', err);
    }
  }

  // Merge paid-but-unrecorded Paystack orders AFTER Supabase fetch so they are never overwritten
  try {
    const psOrders = await paystackFetchRecentXdgOrders(60);
    const known = new Set(orders.map((o) => o.reference.toUpperCase()));
    const missing = psOrders.filter((o) => !known.has(o.reference.toUpperCase()));
    if (missing.length > 0) {
      orders = [...orders, ...missing];
    }
  } catch {
    // non-blocking
  }

  orders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return NextResponse.json({
    orders,
    profiles,
    products,
    withdrawals,
    promoCodes,
    auditLogs,
    webhookLogs,
    platformSettings,
    notificationState,
    notificationLogs,
    stockWalletBalance,
    catalogBundles,
    agentDirectory,
  });
}
