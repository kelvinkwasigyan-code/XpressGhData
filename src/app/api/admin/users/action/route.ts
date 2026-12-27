import { NextResponse } from 'next/server';
import { createAdminClient, isSupabaseAdminConfigured } from '@/lib/supabase/server';
import { logAdminAudit, requireAdminApi } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireAdminApi(request);
  if (!auth.ok) return auth.response;

  if (!isSupabaseAdminConfigured()) {
    return NextResponse.json({ error: 'Supabase admin not configured.' }, { status: 500 });
  }

  try {
    const body = (await request.json()) as {
      userId?: string;
      action?: 'set_role' | 'wallet_adjust' | 'delete_agent';
      role?: 'customer' | 'agent' | 'admin';
      amount?: number;
      reason?: string;
      email?: string;
    };

    if (!body.userId || !body.action) {
      return NextResponse.json({ error: 'userId and action are required.' }, { status: 400 });
    }

    const admin = createAdminClient();

    if (body.action === 'delete_agent') {
      const { data: existingProfile } = await admin
        .from('profiles')
        .select('id, email, role')
        .eq('id', body.userId)
        .maybeSingle();

      if (existingProfile?.role === 'admin') {
        return NextResponse.json({ error: 'Cannot delete an admin account.' }, { status: 403 });
      }

      await admin.from('agent_stores').delete().eq('agent_id', body.userId).then(() => null, () => null);
      await admin.from('profiles').delete().eq('id', body.userId).then(() => null, () => null);

      const { error: authDelErr } = await admin.auth.admin.deleteUser(body.userId);
      if (authDelErr && !/not found/i.test(authDelErr.message)) {
        return NextResponse.json({ error: authDelErr.message }, { status: 500 });
      }

      await logAdminAudit({
        actorId: auth.actorId,
        actorEmail: auth.actorEmail,
        action: 'AGENT_DELETED',
        targetType: 'agent',
        targetId: existingProfile?.email || body.email || body.userId,
        reason: body.reason || 'Deleted agent account from Admin Console',
      });

      return NextResponse.json({ ok: true, deletedUserId: body.userId });
    }

    const { data: profile, error: fetchErr } = await admin
      .from('profiles')
      .select('id, email, role, wallet_balance')
      .eq('id', body.userId)
      .single();

    if (fetchErr || !profile) {
      return NextResponse.json({ error: 'User profile not found.' }, { status: 404 });
    }

    if (body.action === 'set_role' && body.role) {
      const { error } = await admin
        .from('profiles')
        .update({ role: body.role, updated_at: new Date().toISOString() })
        .eq('id', body.userId);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });

      await logAdminAudit({
        actorId: auth.actorId,
        actorEmail: auth.actorEmail,
        action: 'USER_ROLE_CHANGED',
        targetType: 'profile',
        targetId: profile.email || body.userId,
        reason: body.reason || `Role changed from ${profile.role} to ${body.role}`,
      });

      return NextResponse.json({ ok: true, role: body.role });
    }

    if (body.action === 'wallet_adjust' && typeof body.amount === 'number') {
      if (!body.reason?.trim()) {
        return NextResponse.json({ error: 'A reason note is required for wallet adjustments.' }, { status: 400 });
      }
      const nextBal = Number((Number(profile.wallet_balance || 0) + body.amount).toFixed(2));
      const { error } = await admin
        .from('profiles')
        .update({ wallet_balance: nextBal, updated_at: new Date().toISOString() })
        .eq('id', body.userId);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });

      await logAdminAudit({
        actorId: auth.actorId,
        actorEmail: auth.actorEmail,
        action: 'WALLET_ADJUSTED',
        targetType: 'profile',
        targetId: profile.email || body.userId,
        reason: body.reason.trim(),
        metadata: { delta: body.amount, newBalance: nextBal },
      });

      return NextResponse.json({ ok: true, walletBalance: nextBal });
    }

    return NextResponse.json({ error: 'Invalid user action.' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'User action failed' },
      { status: 500 }
    );
  }
}
