import { NextResponse } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

function getPublicOrigin(request: Request, fallbackOrigin: string): string {
  const fwdHost = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '')
    .split(',')[0]
    .trim();
  const fwdProto = (request.headers.get('x-forwarded-proto') || 'https').split(',')[0].trim();
  if (fwdHost && !/^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(fwdHost)) {
    return `${fwdProto}://${fwdHost}`;
  }
  if (fallbackOrigin && !/localhost|127\.0\.0\.1|0\.0\.0\.0/i.test(fallbackOrigin)) {
    return fallbackOrigin;
  }
  return 'https://xpressdatagh.com';
}

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const publicOrigin = getPublicOrigin(request, origin);
  const code = searchParams.get('code');
  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type') as EmailOtpType | null;
  const next = searchParams.get('next') ?? '/agent/dashboard';
  const safeNext = next.startsWith('/') ? next : '/agent/dashboard';

  if (code) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        return NextResponse.redirect(`${publicOrigin}${safeNext}`);
      }
    } catch {
      // Fall through
    }
  }

  if (tokenHash && type) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type,
      });
      if (!error) {
        return NextResponse.redirect(`${publicOrigin}${safeNext}`);
      }
    } catch {
      // Fall through
    }
  }

  return NextResponse.redirect(`${publicOrigin}/agent?error=verification_failed`);
}