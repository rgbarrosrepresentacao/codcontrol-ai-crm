/** "Testar no meu número": manda um aviso de exemplo para o WhatsApp de avisos do próprio dono. */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { sendTestNotice } from '@/services/delivery/notices';
import { MAX_NOTICE_TEXT } from '@/services/delivery/notice-text';

export const dynamic = 'force-dynamic';

const schema = z.object({
    kind: z.enum(['agendado', 'dia_entrega', 'nao_entregue']),
    text: z.string().max(MAX_NOTICE_TEXT, `Texto muito grande (máximo ${MAX_NOTICE_TEXT} letras).`),
    companyName: z.string().trim().max(60),
    instanceId: z.string().regex(/^[0-9a-f-]{36}$/i, 'Escolha o número de suporte.'),
});

export async function POST(req: NextRequest) {
    let userId: string;
    try {
        userId = (await getAuthenticatedUser()).user.id;
    } catch {
        return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' }, { status: 400 });
    const r = await sendTestNotice(userId, parsed.data);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    console.log(`[DELIVERY_NOTICES] Teste "${parsed.data.kind}" enviado ao dono ${userId}.`);
    return NextResponse.json({ ok: true });
}
