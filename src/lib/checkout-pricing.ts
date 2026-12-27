import { getMergedCatalogBundles } from '@/lib/catalog';
import { calculateCustomerFeeCheckout, type DataBundle } from '@/lib/store';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';

export interface AuthoritativeCheckoutPrice {
  bundle: DataBundle & { isActive: boolean };
  unitPrice: number;
  gatewayFee: number;
  totalPaid: number;
}

/**
 * Computes authoritative server-side checkout pricing for a bundle,
 * respecting active catalog overrides and verified agent store custom prices.
 */
export async function resolveAuthoritativeCheckoutPrice(params: {
  bundleId: string;
  tier: 'retail' | 'agent';
  agentId?: string;
  agentSlug?: string;
}): Promise<AuthoritativeCheckoutPrice | null> {
  const liveCatalog = await getMergedCatalogBundles({ includeInactive: true });
  const bundle = liveCatalog.find((b) => b.id === params.bundleId);
  if (!bundle) return null;

  let unitPrice =
    params.tier === 'agent'
      ? Math.min(bundle.agentPrice, bundle.promoPrice ?? bundle.agentPrice)
      : (bundle.promoPrice ?? bundle.retailPrice);

  // If purchasing via an agent store, load that agent's custom retail price floored at agentPrice
  if (params.tier === 'agent' && (params.agentId || params.agentSlug) && isSupabaseAdminConfigured()) {
    try {
      const admin = createAdminClient();
      let query = admin.from('agent_stores').select('custom_prices, is_active').eq('is_active', true);
      if (params.agentId) {
        query = query.eq('agent_id', params.agentId);
      } else if (params.agentSlug) {
        query = query.eq('store_slug', params.agentSlug.toLowerCase().trim());
      }
      const { data: storeRow } = await query.maybeSingle();
      const customPrices =
        storeRow?.custom_prices && typeof storeRow.custom_prices === 'object'
          ? (storeRow.custom_prices as Record<string, number>)
          : null;
      const custom = customPrices ? Number(customPrices[bundle.id]) : NaN;
      if (Number.isFinite(custom) && custom > 0) {
        unitPrice = Number(Math.max(bundle.agentPrice, custom).toFixed(2));
      } else {
        unitPrice = bundle.retailPrice;
      }
    } catch {
      unitPrice = bundle.retailPrice;
    }
  }

  const fee = calculateCustomerFeeCheckout(unitPrice);
  return {
    bundle,
    unitPrice: fee.unitPrice,
    gatewayFee: fee.gatewayFee,
    totalPaid: fee.totalPaid,
  };
}

/**
 * Verifies a Paystack transaction payload matches currency GHS and >= expected amount (within 5 pesewas).
 */
export function verifyPaystackPaidAmount(
  tx: { status?: unknown; currency?: unknown; amount?: unknown },
  expectedTotalGhs: number
): { ok: boolean; reason?: string } {
  if (String(tx?.status || '').toLowerCase() !== 'success') {
    return { ok: false, reason: 'Transaction status is not success.' };
  }
  const currency = String(tx?.currency || 'GHS').toUpperCase();
  if (currency !== 'GHS') {
    return { ok: false, reason: `Invalid currency: ${currency}` };
  }
  const paidPesewas = Number(tx?.amount || 0);
  const expectedPesewas = Math.round(expectedTotalGhs * 100);
  if (!Number.isFinite(paidPesewas) || paidPesewas < expectedPesewas - 5) {
    return {
      ok: false,
      reason: `Underpaid transaction: paid ${paidPesewas} pesewas, expected ${expectedPesewas} pesewas.`,
    };
  }
  return { ok: true };
}
