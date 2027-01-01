import { NextResponse } from 'next/server';
import { BUNDLES, getRecentOrders } from '@/lib/store';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';
import { logAdminAudit, requireAdminApi } from '@/lib/admin-auth';
import { bsFetchBundles, bsFetchWalletBalance, isBundleServerConfigured } from '@/lib/bundle-server';
import { evaluateStockWalletBalance, getNotificationConfig } from '@/lib/notifications';
import { getMergedCatalogBundles } from '@/lib/catalog';
import { paystackFetchRecentXdgOrders } from '@/lib/paystack';

export const dynamic = 'force-dynamic';

type AuthUserLike = {
  id: string;
  email?: string | null;
  created_at?: string | null;
  email_confirmed_at?: string | null;
  user_metadata?: Record<string, unknown> | null;
  app_metadata?: Record<string, unknown> | null;
};

async function fetchAllAuthUsers(admin: ReturnType<typeof createAdminClient>): Promise<AuthUserLike[]> {
  const collected: AuthUserLike[] = [];
  const perPage = 200;

  for (let page = 1; page <= 10; page++) {
    let pageUsers: AuthUserLike[] = [];
    try {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
      if (!error && Array.isArray(data?.users)) {
        pageUsers = data.users as AuthUserLike[];
      }
    } catch {
      // fall through to direct REST fallback
    }

    // Fallback to direct GoTrue admin REST endpoint if SDK call returned empty on page 1
    if (pageUsers.length === 0 && page === 1 && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const res = await fetch(
          `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=${perPage}`,
          {
            headers: {
              apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
              Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
            },
            cache: 'no-store',
          }
        );
        if (res.ok) {
          const json = (await res.json()) as { users?: AuthUserLike[] };
          if (Array.isArray(json.users)) pageUsers = json.users;
        }
      } catch {
        // non-blocking
      }
    }

    if (pageUsers.length === 0) break;
    collected.push(...pageUsers);
    if (pageUsers.length < perPage) break;
  }

  return collected;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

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
  let wholesaleBundles: unknown = null;
  const wholesaleCosts: Record<string, number> = {};

  if (isBundleServerConfigured()) {
    try {
      const [wRes, bRes] = await Promise.all([
        withTimeout(bsFetchWalletBalance().catch(() => null), 4500, null),
        withTimeout(bsFetchBundles().catch(() => null), 4500, null),
      ]);
      if (wRes?.ok && typeof wRes.balance === 'number') {
        stockWalletBalance = wRes.balance;
        await evaluateStockWalletBalance(wRes.balance, { detectDeposit: true });
      }
      if (bRes) {
        wholesaleBundles = bRes;
        const wsList = Array.isArray((bRes as { data?: unknown })?.data)
          ? ((bRes as { data: unknown[] }).data as Record<string, unknown>[])
          : Array.isArray(bRes)
            ? (bRes as Record<string, unknown>[])
            : [];
        for (const item of wsList) {
          const rawCode = String(item.bundle_code || '').toUpperCase();
          const altCode = rawCode.startsWith('TELECEL-')
            ? rawCode.replace(/^TELECEL-/, 'TEL-')
            : rawCode;
          const cost = Number(item.wholesale_price_ghs ?? item.price ?? 0);
          if (!rawCode || !Number.isFinite(cost) || cost <= 0) continue;
          const match = BUNDLES.find(
            (b) =>
              b.bundleCode.toUpperCase() === rawCode ||
              b.bundleCode.toUpperCase() === altCode
          );
          if (match) wholesaleCosts[match.id] = cost;
        }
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
          admin.from('agent_stores').select('*').order('created_at', { ascending: false }).limit(500),
          fetchAllAuthUsers(admin),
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
      if (settingsRes.data) {
        platformSettings = settingsRes.data;
        const cachedWsRow = settingsRes.data.find((s) => s.key === 'wholesale_costs_cache');
        const cachedWs =
          cachedWsRow?.value && typeof cachedWsRow.value === 'object'
            ? (cachedWsRow.value as Record<string, unknown>)
            : null;
        const mergedWs: Record<string, number> = {};
        if (cachedWs) {
          for (const [k, v] of Object.entries(cachedWs)) {
            const num = Number(v);
            if (Number.isFinite(num) && num > 0) mergedWs[k] = num;
          }
        }
        const liveKeys = Object.keys(wholesaleCosts);
        if (liveKeys.length > 0) {
          for (const k of liveKeys) {
            mergedWs[k] = wholesaleCosts[k];
          }
          // Persist merged wholesale costs so paused networks retain last-known wholesale cost
          void admin
            .from('platform_settings')
            .upsert({
              key: 'wholesale_costs_cache',
              value: mergedWs,
              updated_at: new Date().toISOString(),
            })
            .then(() => null, () => null);
        }
        for (const [k, v] of Object.entries(mergedWs)) {
          wholesaleCosts[k] = v;
        }
      }
      if (notifLogsRes.data) notificationLogs = notifLogsRes.data;

      // Build unified Agent Details Directory from agent_stores + auth.users + profiles
      const authUsers = Array.isArray(authUsersRes) ? authUsersRes : [];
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
          fullName: String(meta.full_name || meta.name || p?.full_name || st.store_name || 'Agent'),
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
        const role = String(meta.role || p?.role || '').toLowerCase();
        if (role === 'admin' || role === 'customer') continue;
        seenAgentIds.add(u.id);
        agentDirectory.push({
          agentId: u.id,
          fullName: String(meta.full_name || meta.name || p?.full_name || u.email?.split('@')[0] || 'Agent'),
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

      for (const p of profilesRes.data || []) {
        const uid = String(p.id || '');
        if (!uid || seenAgentIds.has(uid)) continue;
        if (String(p.role || '').toLowerCase() !== 'agent') continue;
        seenAgentIds.add(uid);
        agentDirectory.push({
          agentId: uid,
          fullName: String(p.full_name || 'Agent'),
          email: String(p.email || ''),
          storeName: '',
          storeSlug: '',
          phone: String(p.phone || ''),
          supportWhatsapp: '',
          momoPayout: '',
          region: '',
          dailyOrdersTarget: '',
          customPricesCount: 0,
          isActive: true,
          createdAt: String(p.created_at || ''),
        });
      }

      agentDirectory.sort(
        (a, b) => new Date(String(b.createdAt || 0)).getTime() - new Date(String(a.createdAt || 0)).getTime()
      );
    } catch (err) {
      console.error('Admin overview query warning:', err);
    }
  }

  // Merge paid-but-unrecorded Paystack orders AFTER Supabase fetch so they are never overwritten
  try {
    const psOrders = await withTimeout(paystackFetchRecentXdgOrders(60), 4500, []);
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
    wholesaleBundles,
    wholesaleCosts,
    catalogBundles,
    agentDirectory,
  });
}
