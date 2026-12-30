/**
 * Quantas pessoas o filtro pega (e quantas ficam de fora, e por quê). Não manda nada.
 */
import { NextRequest, NextResponse } from 'next/server';
import { computeAudience } from '@/services/broadcast/broadcast';
import { audienceSchema, failure, ownerId } from '../_shared';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
    const userId = await ownerId();
    if (typeof userId !== 'string') return userId;
    const parsed = audienceSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' }, { status: 400 });
    try {
        const r = await computeAudience(userId, parsed.data);
        if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
        return NextResponse.json({ total: r.targets.length, eligible: r.eligible, excluded: r.excluded });
    } catch (err) {
        return failure(err);
    }
}
