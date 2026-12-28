/** "Testar no meu número": manda o pedido de avaliação, com dados de exemplo, para o WhatsApp de avisos do próprio dono. */
import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { sendTestReview } from '@/services/reviews/reviews';

export const dynamic = 'force-dynamic';

export async function POST() {
    let userId: string;
    try {
        userId = (await getAuthenticatedUser()).user.id;
    } catch {
        return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }
    const r = await sendTestReview(userId);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    console.log(`[AVALIACAO] Teste enviado ao dono ${userId} (${r.via === 'gratis' ? 'grátis' : 'modelo pago'}).`);
    return NextResponse.json({ ok: true, via: r.via });
}
