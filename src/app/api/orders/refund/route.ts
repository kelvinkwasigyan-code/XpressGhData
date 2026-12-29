import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function POST() {
  return NextResponse.json(
    {
      error:
        'Customer self-refunds are disabled. If an order is On Hold, our team will retry delivery or issue your Mobile Money refund.',
    },
    { status: 403 }
  );
}
