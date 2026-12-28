/** Botão "Pedir avaliação no Google" na conversa: manda na hora, pelo número oficial. */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { resolveAccount } from '@/services/team/account';
import { sendReviewRequestNow } from '@/services/reviews/reviews';

export const dynamic = 'force-dynamic';

const schema = z.object({ contactId: z.string().uuid() });

export async function POST(req: NextRequest) {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error } = await supabase.auth.getUser();
    if (error || !user) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Conversa inválida.' }, { status: 400 });
    // Atendente pede em nome da conta do dono.
    const account = await resolveAccount(user.id);
    try {
        const r = await sendReviewRequestNow(account.accountId, parsed.data.contactId, account.member?.name);
        if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
        return NextResponse.json({ ok: true, via: r.via });
    } catch (err) {
        console.error('[AVALIACAO] Falha no pedido pela conversa:', err instanceof Error ? err.message : err);
        return NextResponse.json({ error: 'Não consegui enviar agora. Tente de novo.' }, { status: 500 });
    }
}
