/** Tela Pedidos → "Ligar à plataforma de pagamento": o link secreto e os últimos avisos. */
import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { createPaymentWebhook, paymentOverview } from '@/services/payments/webhook';

export const dynamic = 'force-dynamic';

async function currentUserId(): Promise<string | null> {
    try {
        return (await getAuthenticatedUser()).user.id;
    } catch {
        return null;
    }
}

export async function GET() {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    return NextResponse.json(await paymentOverview(userId));
}

/** Cria o link ou troca por um novo (o antigo para de funcionar). */
export async function POST() {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    try {
        const url = await createPaymentWebhook(userId);
        console.log(`[PAGAMENTOS] Link novo criado para a conta ${userId.slice(0, 8)}.`);
        return NextResponse.json({ url });
    } catch (err) {
        console.error('[PAGAMENTOS] Falha ao criar o link:', err instanceof Error ? err.message : err);
        return NextResponse.json({ error: 'Não foi possível criar o link.' }, { status: 500 });
    }
}
