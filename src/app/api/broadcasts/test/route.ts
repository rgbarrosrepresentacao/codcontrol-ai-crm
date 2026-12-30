/**
 * "Testar no meu número": a mensagem aprovada vai só para o WhatsApp de avisos do dono.
 */
import { NextRequest, NextResponse } from 'next/server';
import { sendBroadcastTest } from '@/services/broadcast/broadcast';
import { failure, instanceSchema, ownerId, templateRefSchema } from '../_shared';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
    const userId = await ownerId();
    if (typeof userId !== 'string') return userId;
    const parsed = templateRefSchema.extend({ instanceId: instanceSchema }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Escolha a mensagem.' }, { status: 400 });
    try {
        const r = await sendBroadcastTest(userId, parsed.data.templateName, parsed.data.templateLanguage, parsed.data.instanceId);
        return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 400 });
    } catch (err) {
        return failure(err);
    }
}
