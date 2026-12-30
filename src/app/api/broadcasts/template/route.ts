/**
 * "Enviar para a Meta aprovar" a mensagem escrita na tela.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createBroadcastTemplate } from '@/services/broadcast/broadcast';
import { MAX_TEXT } from '@/services/broadcast/broadcast-text';
import { failure, instanceSchema, ownerId } from '../_shared';

export const dynamic = 'force-dynamic';

const schema = z.object({ text: z.string().max(MAX_TEXT * 2, 'Mensagem grande demais.'), instanceId: instanceSchema });

export async function POST(req: NextRequest) {
    const userId = await ownerId();
    if (typeof userId !== 'string') return userId;
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' }, { status: 400 });
    try {
        const r = await createBroadcastTemplate(userId, parsed.data.text, parsed.data.instanceId);
        return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 400 });
    } catch (err) {
        return failure(err);
    }
}
