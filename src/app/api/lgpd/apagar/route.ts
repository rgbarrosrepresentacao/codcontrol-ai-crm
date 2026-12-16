import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { eraseCustomer, eraseSummaryText } from '@/services/lgpd/erase';

/** Apagar dados da cliente (LGPD). Só o dono da conta, só os contatos dele. */
export async function POST(req: NextRequest) {
    const auth = await createSupabaseServerClient();
    const { data: { user } } = await auth.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Faça login de novo.' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const contactId = typeof body?.contactId === 'string' ? body.contactId : '';
    if (!/^[0-9a-f-]{36}$/i.test(contactId)) return NextResponse.json({ error: 'Contato inválido.' }, { status: 400 });

    const result = await eraseCustomer(getSupabaseAdmin(), { userId: user.id, contactId, requestedBy: user.id });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.error === 'Contato não encontrado.' ? 404 : 500 });
    return NextResponse.json({ ok: true, summary: result.summary, message: eraseSummaryText(result.summary) });
}
