import { NextResponse } from 'next/server';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const cleanSlug = slug.toLowerCase().trim();

  let storeName = cleanSlug || 'Store';
  let dataUrl: string | null = null;

  if (isSupabaseAdminConfigured() && cleanSlug) {
    try {
      const admin = createAdminClient();
      const { data } = await admin
        .from('agent_stores')
        .select('agent_id, store_name, store_logo')
        .eq('store_slug', cleanSlug)
        .maybeSingle();

      if (data) {
        if (data.store_name) storeName = String(data.store_name);
        if (data.store_logo) {
          dataUrl = String(data.store_logo);
        } else if (data.agent_id) {
          const { data: userRes } = await admin.auth.admin
            .getUserById(String(data.agent_id))
            .catch(() => ({ data: null }));
          const metaLogo = userRes?.user?.user_metadata?.store_logo;
          if (typeof metaLogo === 'string' && metaLogo.startsWith('data:image/')) {
            dataUrl = metaLogo;
          }
        }
      }
    } catch {
      // fall through to monogram SVG
    }
  }

  if (dataUrl && dataUrl.startsWith('data:image/')) {
    const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (match) {
      const mime = match[1];
      const binStr = atob(match[2]);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) {
        bytes[i] = binStr.charCodeAt(i);
      }
      return new NextResponse(bytes, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Cache-Control': 'public, max-age=300',
        },
      });
    }
  }

  const initials = storeName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'ST';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#071B3A"/>
      <stop offset="100%" stop-color="#1677FF"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="96" fill="url(#g)"/>
  <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#FFFFFF" font-family="Arial,sans-serif" font-size="190" font-weight="800">${initials}</text>
</svg>`;

  return new NextResponse(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=300',
    },
  });
}
