import { NextResponse } from 'next/server';
import { PROMO_UNTIL } from '@/lib/store';
import { getMergedCatalogBundles } from '@/lib/catalog';

export const dynamic = 'force-dynamic';

export async function GET() {
  const liveBundles = await getMergedCatalogBundles({ includeInactive: false });

  return NextResponse.json({
    promoUntil: PROMO_UNTIL,
    bundles: liveBundles,
  });
}
