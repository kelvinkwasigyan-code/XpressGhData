import { NextResponse } from 'next/server';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const PRODUCTION_ORIGIN = 'https://xpressdatagh.com';

export async function POST(request: Request) {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.RESEND_FROM_EMAIL?.trim() || 'XpressDataGH <onboarding@resend.dev>';

  if (!isSupabaseAdminConfigured() || !resendKey) {
    return NextResponse.json({ ok: false, fallbackToSupabase: true });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const metadata = (body?.metadata && typeof body.metadata === 'object' ? body.metadata : {}) as Record<
      string,
      unknown
    >;

    if (!email || !password || password.length < 6) {
      return NextResponse.json({ error: 'Valid email and password (min 6 chars) required.' }, { status: 400 });
    }

    const reqOrigin = new URL(request.url).origin;
    const siteOrigin = reqOrigin.includes('localhost') ? PRODUCTION_ORIGIN : reqOrigin;
    const redirectTo = `${siteOrigin}/auth/callback?next=/agent/dashboard`;

    const admin = createAdminClient();
    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: 'signup',
      email,
      password,
      options: {
        data: metadata,
        redirectTo,
      },
    });

    if (linkErr || !linkData?.properties?.hashed_token) {
      return NextResponse.json(
        { error: linkErr?.message || 'Could not create agent account.' },
        { status: 400 }
      );
    }

    const verifyUrl = `${siteOrigin}/auth/callback?token_hash=${encodeURIComponent(
      linkData.properties.hashed_token
    )}&type=signup&next=/agent/dashboard`;

    const storeName = String(metadata.store_name || 'Your Agent Store');
    const html = `
      <div style="font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;max-width:540px;margin:0 auto;background:#f3f6fa;padding:20px;border-radius:20px;color:#071b3a;">
        <div style="background:linear-gradient(135deg,#071b3a 0%,#145da0 55%,#1677ff 100%);color:#ffffff;padding:24px;border-radius:16px 16px 0 0;">
          <table role="presentation" style="border-collapse:collapse;margin-bottom:10px;">
            <tr>
              <td style="vertical-align:middle;width:42px;">
                <img src="https://xpressdatagh.com/icon-store-192.png" alt="XpressDataGH" width="38" height="38" style="display:block;width:38px;height:38px;border-radius:10px;background:#ffffff;padding:2px;border:0;" />
              </td>
              <td style="vertical-align:middle;padding-left:10px;font-size:12px;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;color:#bae6fd;">
                XpressDataGH Agent Portal
              </td>
            </tr>
          </table>
          <h2 style="margin:6px 0 4px;font-size:20px;font-weight:800;color:#ffffff;">Verify Your Agent Account</h2>
          <p style="margin:0;font-size:13px;color:#bae6fd;">${storeName}</p>
        </div>
        <div style="background:#ffffff;padding:24px;border:1px solid #e2e8f0;border-radius:0 0 16px 16px;">
          <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
            Welcome to XpressDataGH! Tap the button below to verify your email and open your Agent Dashboard:
          </p>
          <p style="margin:0 0 20px;">
            <a href="${verifyUrl}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#1677ff;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">
              Verify &amp; Open Agent Portal
            </a>
          </p>
          <p style="margin:0;font-size:11px;color:#64748b;word-break:break-all;">
            Or copy this link: ${verifyUrl}
          </p>
        </div>
      </div>
    `;

    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [email],
        subject: 'Verify your XpressDataGH Agent Account',
        html,
      }),
    });

    if (!resendRes.ok) {
      // Remove unconfirmed user so client fallback supabase.auth.signUp can send cleanly
      if (linkData.user?.id) {
        await admin.auth.admin.deleteUser(linkData.user.id).catch(() => null);
      }
      return NextResponse.json({ ok: false, fallbackToSupabase: true });
    }

    return NextResponse.json({ ok: true, sentVia: 'resend' });
  } catch (err) {
    console.error('POST /api/agent/register error:', err);
    return NextResponse.json({ ok: false, fallbackToSupabase: true });
  }
}
