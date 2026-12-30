/**
 * Números que o dono bloqueou no disparo: ver (GET), bloquear (POST) e desbloquear (DELETE).
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { blockNumbers, listBlocked, unblockNumber } from '@/services/broadcast/broadcast-blocked';
import { LIST_MAX_CHARS } from '@/services/broadcast/broadcast-text';
import { failure, ownerId } from '../_shared';

export const dynamic = 'force-dynamic';

export async function GET() {
    const userId = await ownerId();
    if (typeof userId !== 'string') return userId;
    try {
        return NextResponse.json({ blocked: await listBlocked(userId) });
    } catch (err) {
        return failure(err);
    }
}

export async function POST(req: NextRequest) {
    const userId = await ownerId();
    if (typeof userId !== 'string') return userId;
    const parsed = z.object({ list: z.string().min(1).max(LIST_MAX_CHARS, 'Lista grande demais.') }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Cole os números que quer bloquear.' }, { status: 400 });
    try {
        const r = await blockNumbers(userId, parsed.data.list);
        return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 400 });
    } catch (err) {
        return failure(err);
    }
}

export async function DELETE(req: NextRequest) {
    const userId = await ownerId();
    if (typeof userId !== 'string') return userId;
    const parsed = z.object({ key: z.string().regex(/^\d{8,15}$/) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
    try {
        await unblockNumber(userId, parsed.data.key);
        return NextResponse.json({ ok: true });
    } catch (err) {
        return failure(err);
    }
}
