/**
 * Recebe os avisos da Logzz (Integrações → Webhook). O link tem um segredo
 * no fim; sem ele, nada acontece. Responde rápido para a Logzz não insistir.
 */
import { NextRequest, NextResponse } from 'next/server';
import { findWebhookOwner, processLogzzEvent } from '@/services/logzz/webhook';
import { parseBody } from '@/services/logzz/webhook-parse';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const MAX_BODY = 256_000;

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const owner = await findWebhookOwner(token);
    if (!owner) return NextResponse.json({ ok: false }, { status: 404 });

    const raw = await req.text();
    if (raw.length > MAX_BODY) return NextResponse.json({ ok: false, error: 'Aviso grande demais' }, { status: 413 });
    try {
        const r = await processLogzzEvent(owner.userId, parseBody(raw), owner.autoUpdate);
        return NextResponse.json({ ok: true, applied: r.applied });
    } catch (err) {
        console.error('[LOGZZ_WEBHOOK] Falha ao processar aviso:', err instanceof Error ? err.message : err);
        return NextResponse.json({ ok: false }, { status: 500 });
    }
}

/** Algumas plataformas testam o link com GET antes de salvar. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    const owner = await findWebhookOwner(token);
    if (!owner) return NextResponse.json({ ok: false }, { status: 404 });
    return NextResponse.json({ ok: true, message: 'Link de avisos da Logzz do CodControl funcionando.' });
}
