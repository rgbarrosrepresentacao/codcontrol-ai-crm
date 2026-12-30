/**
 * Tela "Disparo para clientes": situação (GET) e novo disparo (POST).
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { broadcastOverview, createBroadcast } from '@/services/broadcast/broadcast';
import { audienceSchema, failure, instanceSchema, ownerId, templateRefSchema } from './_shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
    const userId = await ownerId();
    if (typeof userId !== 'string') return userId;
    try {
        return NextResponse.json(await broadcastOverview(userId, req.nextUrl.searchParams.get('numero')));
    } catch (err) {
        return failure(err);
    }
}

const schema = templateRefSchema.extend({ audience: audienceSchema, confirmed: z.boolean(), instanceId: instanceSchema });

export async function POST(req: NextRequest) {
    const userId = await ownerId();
    if (typeof userId !== 'string') return userId;
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' }, { status: 400 });
    try {
        const r = await createBroadcast(userId, parsed.data);
        return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 400 });
    } catch (err) {
        return failure(err);
    }
}
