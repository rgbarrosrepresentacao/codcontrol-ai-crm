/** "Testar no meu número": manda a mensagem, com dados de exemplo, para o WhatsApp de avisos do próprio dono, pelo número oficial. */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { sendTestNotice } from '@/services/delivery/notices';

export const dynamic = 'force-dynamic';

const schema = z.object({
    kind: z.enum(['agendado', 'dia_entrega', 'nao_entregue']),
});

export async function POST(req: NextRequest) {
    let userId: string;
    try {
        userId = (await getAuthenticatedUser()).user.id;
    } catch {
        return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Escolha qual mensagem testar.' }, { status: 400 });
    const r = await sendTestNotice(userId, parsed.data.kind);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    console.log(`[DELIVERY_NOTICES] Teste "${parsed.data.kind}" enviado ao dono ${userId} (${r.via === 'gratis' ? 'grátis' : 'modelo pago'}).`);
    return NextResponse.json({ ok: true, via: r.via });
}
