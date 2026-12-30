/**
 * Pausar, retomar ou cancelar um disparo.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { changeBroadcast } from '@/services/broadcast/broadcast';
import { failure, ownerId } from '../_shared';

export const dynamic = 'force-dynamic';

const schema = z.object({ action: z.enum(['pausar', 'retomar', 'cancelar']) });

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
    const userId = await ownerId();
    if (typeof userId !== 'string') return userId;
    const { id } = await context.params;
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!z.string().uuid().safeParse(id).success || !parsed.success) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
    try {
        const r = await changeBroadcast(userId, id, parsed.data.action);
        return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 400 });
    } catch (err) {
        return failure(err);
    }
}
