import { NextResponse } from 'next/server';
import { bsFetchNetworkStatus, isBundleServerConfigured } from '@/lib/bundle-server';
import { getRecentOrders } from '@/lib/store';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

type NetworkParam = 'YELLO' | 'TELECEL' | 'AIRTELTIGO' | 'DIGITAL';

const PORTAL_META: Record<
  NetworkParam,
  { portalName: string; defaultFastDetail: string; defaultEta: string }
> = {
  YELLO: {
    portalName: 'MTN Direct Portal',
    defaultFastDetail: 'MTN non-expiry & 90-day fulfillment queue is clear.',
    defaultEta: 'Instant – 3 mins',
  },
  TELECEL: {
    portalName: 'Telecel Direct Gateway',
    defaultFastDetail: 'Telecel automated bundle dispatch is running smoothly.',
    defaultEta: 'Instant – 3 mins',
  },
  AIRTELTIGO: {
    portalName: 'AirtelTigo iShare Portal',
    defaultFastDetail: 'AirtelTigo instant delivery channel is operating normally.',
    defaultEta: 'Instant – 2 mins',
  },
  DIGITAL: {
    portalName: 'Digital & Services Gateway',
    defaultFastDetail: 'Airtime, Bulk SMS, WAEC/BECE & TV renewals deliver automatically.',
    defaultEta: 'Instant – 2 mins',
  },
};

function normalizeNetworkParam(raw: string | null): NetworkParam {
  const value = String(raw || '').toUpperCase();
  if (value === 'TELECEL' || value === 'AIRTELTIGO' || value === 'DIGITAL') {
    return value;
  }
  return 'YELLO';
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const network = normalizeNetworkParam(searchParams.get('network'));
  const meta = PORTAL_META[network];

  const checkedAt = new Date().toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Africa/Accra',
  });

  const liveConfigured = isBundleServerConfigured();
  const webhookActive = Boolean(process.env.BUNDLE_SERVER_WEBHOOK_SECRET);

  let apiOnline = false;
  let latencyMs: number | null = null;
  let providerPaused = false;
  let providerMessage = '';

  if (liveConfigured) {
    const started = Date.now();
    try {
      const ns = await bsFetchNetworkStatus();
      latencyMs = Date.now() - started;
      apiOnline = true;
      providerMessage = ns.maintenanceMessage || '';
      providerPaused =
        ns.allPaused ||
        (network !== 'DIGITAL' && ns.disabledNetworks.includes(network));
    } catch {
      latencyMs = Date.now() - started;
      apiOnline = false;
    }
  }

  let processingCount = 0;
  let deliveredCount = 0;
  let lastDeliveryAt: string | null = null;
  const recentCutoffMs = Date.now() - 30 * 60 * 1000;

  if (isSupabaseAdminConfigured()) {
    try {
      const admin = createAdminClient();
      let query = admin
        .from('orders')
        .select('status, network, created_at')
        .order('created_at', { ascending: false })
        .limit(40);

      if (network !== 'DIGITAL') {
        query = query.eq('network', network);
      }

      const { data } = await query;
      if (data) {
        for (const row of data) {
          const st = String(row.status || '').toUpperCase();
          const ts = row.created_at ? new Date(String(row.created_at)).getTime() : 0;
          // Only count active PROCESSING orders from the last 30 mins (ignore historical ON HOLD verification queues)
          if (st === 'PROCESSING' && ts >= recentCutoffMs) processingCount += 1;
          else if (st === 'DELIVERED') {
            deliveredCount += 1;
            if (!lastDeliveryAt && row.created_at) {
              lastDeliveryAt = String(row.created_at);
            }
          }
        }
      }
    } catch (err) {
      console.error('Delivery status Supabase query warning:', err);
    }
  } else {
    const localOrders = getRecentOrders(40).filter((o) =>
      network === 'DIGITAL' ? true : o.network === network
    );
    for (const order of localOrders) {
      const ts = order.createdAt ? new Date(order.createdAt).getTime() : 0;
      if (order.status === 'PROCESSING' && ts >= recentCutoffMs) processingCount += 1;
      else if (order.status === 'DELIVERED') {
        deliveredCount += 1;
        if (!lastDeliveryAt) lastDeliveryAt = order.createdAt;
      }
    }
  }

  let status: 'fast' | 'moderate' | 'delayed' = 'fast';
  let headline = 'Instant automated delivery is active on this network.';
  let detail = meta.defaultFastDetail;
  let avgDeliveryText = meta.defaultEta;

  if (providerPaused) {
    status = 'delayed';
    headline = providerMessage || 'Temporarily paused for quick restocking.';
    detail = `${meta.portalName} is temporarily paused by the provider.`;
    avgDeliveryText = 'Paused';
  } else if (liveConfigured && !apiOnline) {
    status = 'delayed';
    headline = 'Fulfillment gateway is reconnecting — orders are safely queued.';
    detail = `${meta.portalName} is experiencing a temporary upstream delay.`;
    avgDeliveryText = '10–25 mins';
  } else if (processingCount >= 12) {
    status = 'moderate';
    headline = 'High traffic on the portal — deliveries may take a few extra minutes.';
    detail = `${processingCount} active order${processingCount === 1 ? '' : 's'} currently in queue on ${meta.portalName}.`;
    avgDeliveryText = '5–12 mins';
  }

  return NextResponse.json({
    network,
    portalName: meta.portalName,
    status,
    mode: liveConfigured ? 'live' : 'standby',
    webhookActive,
    apiOnline: liveConfigured ? apiOnline : null,
    latencyMs,
    headline,
    detail,
    avgDeliveryText,
    processingCount,
    deliveredCount,
    lastDeliveryAt,
    checkedAt,
  });
}
