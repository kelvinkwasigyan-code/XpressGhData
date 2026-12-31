import { NextResponse } from 'next/server';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';
import { bsFetchNetworkStatus } from '@/lib/bundle-server';
import { getMergedCatalogBundles } from '@/lib/catalog';
import { formatGHS } from '@/lib/store';
import { syncProcessingOrdersWithBundleServer } from '@/lib/order-sync';

export const dynamic = 'force-dynamic';

type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

async function lookupLiveOrders(queryText: string) {
  if (!isSupabaseAdminConfigured()) return [];
  const refMatch = queryText.match(/XDG-[A-Z0-9-]+/i);
  const phoneMatch = queryText.replace(/\s+/g, '').match(/(?:0|\+?233)(2[03456789]|5[0345679])\d{7}/);

  if (!refMatch && !phoneMatch) return [];

  try {
    const admin = createAdminClient();
    let rows: Record<string, unknown>[] = [];

    if (refMatch) {
      const { data } = await admin
        .from('orders')
        .select('id, reference, phone, network, bundle_id, bundle_title, volume_label, tier, unit_price, gateway_fee, total_paid, method, status, batch_id, portal_id, position, portal, created_at')
        .ilike('reference', refMatch[0].trim())
        .limit(3);
      if (Array.isArray(data)) rows = data;
    } else if (phoneMatch) {
      let digits = phoneMatch[0].replace(/[^0-9]/g, '');
      if (digits.startsWith('233') && digits.length === 12) digits = '0' + digits.slice(3);
      const { data } = await admin
        .from('orders')
        .select('id, reference, phone, network, bundle_id, bundle_title, volume_label, tier, unit_price, gateway_fee, total_paid, method, status, batch_id, portal_id, position, portal, created_at')
        .eq('phone', digits)
        .order('created_at', { ascending: false })
        .limit(3);
      if (Array.isArray(data)) rows = data;
    }

    if (rows.length === 0) return [];

    const mapped = rows.map((row) => ({
      id: String(row.id),
      reference: String(row.reference),
      phone: String(row.phone),
      network: row.network as 'YELLO' | 'TELECEL' | 'AIRTELTIGO' | 'OTHER',
      bundleId: String(row.bundle_id || ''),
      bundleTitle: String(row.bundle_title || ''),
      volumeLabel: String(row.volume_label || ''),
      tier: row.tier === 'agent' ? ('agent' as const) : ('retail' as const),
      unitPrice: Number(row.unit_price || 0),
      gatewayFee: Number(row.gateway_fee || 0),
      totalPaid: Number(row.total_paid || 0),
      method: row.method === 'wallet' ? ('wallet' as const) : ('momo' as const),
      status: row.status as 'PROCESSING' | 'ON HOLD' | 'DELIVERED' | 'REFUNDED',
      batchId: String(row.batch_id || ''),
      portalId: String(row.portal_id || ''),
      position: Number(row.position || 0),
      portal: String(row.portal || 'Bundle Server'),
      createdAt: String(row.created_at),
    }));

    await syncProcessingOrdersWithBundleServer(mapped, 3).catch(() => null);
    return mapped;
  } catch {
    return [];
  }
}

async function callConfiguredAiProvider(systemPrompt: string, messages: ChatMessage[]): Promise<string | null> {
  const geminiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || '').trim();
  const openaiKey = (process.env.OPENAI_API_KEY || '').trim();
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  const anthropicKey = (process.env.ANTHROPIC_API_KEY || '').trim();
  const customKey = (process.env.AI_API_KEY || '').trim();

  if (geminiKey) {
    const preferred = (process.env.GEMINI_MODEL || '').trim();
    const models = Array.from(
      new Set([preferred, 'gemini-3.5-flash-lite', 'gemini-3.8-flash'].filter(Boolean))
    );
    for (const model of models) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: messages.map((m) => ({
              role: m.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: m.content }],
            })),
            generationConfig: { temperature: 0.4, maxOutputTokens: 450 },
          }),
        }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) return text;
      }
    }
  }

  if (openaiKey || groqKey || customKey) {
    const isGroq = !openaiKey && Boolean(groqKey);
    const key = openaiKey || groqKey || customKey;
    const baseUrl = (
      process.env.AI_BASE_URL ||
      (isGroq ? 'https://api.groq.com/openai/v1' : 'https://api.openai.com/v1')
    ).replace(/\/+$/, '');
    const model = (
      process.env.AI_MODEL ||
      (isGroq ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini')
    ).trim();

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        max_tokens: 450,
        messages: [{ role: 'system', content: systemPrompt }, ...messages],
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = json?.choices?.[0]?.message?.content?.trim();
      if (text) return text;
    }
  }

  if (anthropicKey) {
    const model = (process.env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest').trim();
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': anthropicKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 450,
        system: systemPrompt,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
      };
      const text = json?.content?.find((c) => c.type === 'text')?.text?.trim();
      if (text) return text;
    }
  }

  return null;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      messages?: ChatMessage[];
      storeName?: string;
    };

    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const messages: ChatMessage[] = rawMessages
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-10)
      .map((m) => ({
        role: m.role,
        content: m.content.trim().slice(0, 1000),
      }))
      .filter((m) => m.content.length > 0);

    const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
    if (!lastUser) {
      return NextResponse.json({ error: 'Please enter a message.' }, { status: 400 });
    }

    const brand = String(body.storeName || '').trim() || 'XpressDataGH';
    const [networkStatus, bundles, matchedOrders] = await Promise.all([
      bsFetchNetworkStatus().catch(() => ({
        allPaused: false,
        disabledNetworks: [] as string[],
        maintenanceMessage: '',
        networks: {},
      })),
      getMergedCatalogBundles({ includeInactive: false }).catch(() => []),
      lookupLiveOrders(lastUser),
    ]);

    const networkSummary = [
      `MTN (YELLO): ${networkStatus.allPaused || networkStatus.disabledNetworks.includes('YELLO') ? 'LOCKED/PAUSED' : 'ACTIVE'}`,
      `Telecel: ${networkStatus.allPaused || networkStatus.disabledNetworks.includes('TELECEL') ? 'LOCKED/PAUSED' : 'ACTIVE'}`,
      `AirtelTigo: ${networkStatus.allPaused || networkStatus.disabledNetworks.includes('AIRTELTIGO') ? 'LOCKED/PAUSED' : 'ACTIVE'}`,
      networkStatus.maintenanceMessage ? `Provider notice: ${networkStatus.maintenanceMessage}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    const samplePrices = bundles
      .filter((b) => b.category === 'non_expiry_data' || b.category === '90_day_data')
      .slice(0, 15)
      .map((b) => `${b.networkLabel} ${b.volumeLabel}: ${formatGHS(b.retailPrice)}${b.outOfStock ? ' (Paused)' : ''}`)
      .join(', ');

    const orderContext =
      matchedOrders.length > 0
        ? matchedOrders
            .map(
              (o) =>
                `Ref: ${o.reference}, Recipient: ${o.phone}, Bundle: ${o.bundleTitle || o.volumeLabel}, Amount: ${formatGHS(o.totalPaid)}, Status: ${o.status}, Created: ${o.createdAt}`
            )
            .join('\n')
        : 'No matching order found for that message.';

    const systemPrompt = `You are SMART, the friendly, concise 24/7 customer support assistant for "${brand}", an automated Ghanaian data bundle and digital services store (MTN, Telecel, AirtelTigo, Mashup, WAEC/BECE Result Checkers).
Rules:
- Keep answers short, warm, accurate, and easy to read on mobile (2-4 sentences or short bullet points).
- Never invent order statuses or prices. Only use the live context below.
- Never reveal internal admin secrets, wholesale costs, or API keys.
- Delivery times: MTN & Telecel typically deliver in 5-15 mins (up to 30 mins during peak hours); AirtelTigo delivers in 1-5 mins; WAEC/BECE Result Checkers are instant.
- Paystack Mobile Money & Card checkout is supported. If a customer says their order is ON HOLD, explain that it is awaiting manual review/refund if the provider could not fulfill it.
- To track an order, ask for their order reference (e.g. XDG-...) or recipient phone number (e.g. 024...).

LIVE NETWORK STATUS:
${networkSummary}

SAMPLE LIVE STOREFRONT PRICES:
${samplePrices || 'Check the store catalog for live prices.'}

LIVE ORDER LOOKUP RESULT:
${orderContext}`;

    const aiReply = await callConfiguredAiProvider(systemPrompt, messages);
    if (aiReply) {
      return NextResponse.json({ reply: aiReply, matchedOrdersCount: matchedOrders.length });
    }

    // Smart deterministic fallback when no AI API key env var is configured yet
    if (matchedOrders.length > 0) {
      const o = matchedOrders[0];
      return NextResponse.json({
        reply: `Here is the latest status for your order **${o.reference}** (${o.bundleTitle || o.volumeLabel} for ${o.phone}): **${o.status}**. Amount paid: ${formatGHS(o.totalPaid)}.`,
        matchedOrdersCount: matchedOrders.length,
      });
    }

    const lower = lastUser.toLowerCase();
    if (lower.includes('lock') || lower.includes('mtn') || lower.includes('paused') || lower.includes('unavailable')) {
      return NextResponse.json({
        reply: `Live network status: ${networkSummary}. Any paused network will automatically unlock as soon as the provider resumes service.`,
      });
    }

    if (lower.includes('track') || lower.includes('order') || lower.includes('status') || lower.includes('deliver')) {
      return NextResponse.json({
        reply:
          'Please share your order reference (e.g. `XDG-2026...`) or the recipient phone number (e.g. `024...`) and I will check its live delivery status right away.',
      });
    }

    if (lower.includes('agent') || lower.includes('resell')) {
      return NextResponse.json({
        reply: `You can register as an Agent on the Agent Portal (/agent) to get discounted agent rates, your own custom subdomain store, and withdraw profits (minimum GHS 30, 2% withdrawal fee).`,
      });
    }

    return NextResponse.json({
      reply: `Hi! I am SMART, ${brand}'s 24/7 Support Assistant. I can help you track an order (send your XDG-... reference or phone number), check network availability, or answer questions about MTN, Telecel, AirtelTigo bundles and Result Checkers.`,
    });
  } catch {
    return NextResponse.json(
      { reply: 'Sorry, I had trouble checking that right now. Please try again in a moment.' },
      { status: 500 }
    );
  }
}
