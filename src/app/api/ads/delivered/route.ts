/**
 * A tela Pedidos marcou um pedido como "Entregue": se o dono escolheu avisar a
 * Meta na entrega, avisa agora. O servidor confere no banco que o pedido é da
 * conta e está mesmo entregue; cada pedido avisa uma vez só.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { sendDeliveredPurchase } from '@/services/ads/meta-ads';

export const dynamic = 'force-dynamic';

const schema = z.object({ orderId: z.string().uuid() }).strict();

export async function POST(req: NextRequest) {
    let userId: string;
    try {
        userId = (await getAuthenticatedUser()).user.id;
    } catch {
        return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
    const result = await sendDeliveredPurchase(userId, parsed.data.orderId);
    return NextResponse.json({ result });
}
