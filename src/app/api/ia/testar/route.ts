import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { keyForFeature } from '@/services/ai-credits/wallet';
import { simulateReply, type SimMessage } from '@/services/whatsapp/simulator';
import { loadScenario } from '@/services/whatsapp/simulator-scenario';
import { testBookings } from '@/services/agenda/agenda-db';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const MAX_HISTORY = 49;

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

const isSimMessage = (m: unknown): m is SimMessage => {
    const msg = m as Partial<SimMessage> | null;
    return (msg?.from === 'cliente' || msg?.from === 'ia') && typeof msg.text === 'string';
};

/** "Testar minha IA": responde como no WhatsApp, sem enviar nem gravar nada. */
export async function POST(req: NextRequest) {
    try {
        const auth = await createSupabaseServerClient();
        const { data: { user }, error: authError } = await auth.auth.getUser();
        if (authError || !user) return fail('Entre na sua conta de novo.', 401);

        const body = await req.json().catch(() => null);
        const message = String(body?.message || '').trim().slice(0, 1500);
        if (!message) return fail('Escreva uma mensagem.');
        const history: SimMessage[] = (Array.isArray(body?.history) ? body.history as unknown[] : [])
            .filter(isSimMessage)
            .slice(-MAX_HISTORY)
            .map(m => ({ from: m.from, text: m.text.slice(0, 4000) }));

        const supabase = getSupabaseAdmin();
        const { data: profile } = await supabase.from('profiles').select('openai_api_key, business_type').eq('id', user.id).maybeSingle();
        // Mesma chave do atendimento (créditos de IA ou chave própria).
        const ai = await keyForFeature(supabase, { id: user.id, email: user.email, openai_api_key: profile?.openai_api_key });
        if (!ai.key) return fail(ai.error || 'Configure a IA primeiro em Créditos de IA.');

        const loaded = await loadScenario(supabase, {
            userId: user.id,
            instanceId: String(body?.instanceId || ''),
            campaign: String(body?.campaign || 'auto'),
            currentCampaignId: typeof body?.state?.campaignId === 'string' ? body.state.campaignId : null,
            message,
            aiKey: ai.key,
            businessType: profile?.business_type ?? null,
        });
        if ('error' in loaded) return fail(loaded.error);

        const result = await simulateReply(
            { ...loaded.scenario, aiKey: ai.key },
            history,
            message,
            { orderRegistered: body?.state?.orderRegistered === true, booked: testBookings(body?.state?.booked) },
        );

        return NextResponse.json({
            ...result,
            notes: [...loaded.notes, ...result.notes],
            state: { ...result.state, campaignId: loaded.nextCampaignId },
            teach: loaded.teach,
            campaignName: loaded.campaignName,
        });
    } catch (err) {
        const code = err instanceof Error ? err.message : String(err);
        console.error('[IA_TESTAR] Erro:', code);
        if (code === 'OPENAI_QUOTA_EXCEEDED') return fail('A sua chave da OpenAI está sem saldo.');
        if (code === 'OPENAI_INVALID_KEY') return fail('A chave da OpenAI não funciona. Confira em Créditos de IA.');
        if (code === 'OPENAI_TIMEOUT') return fail('A IA demorou demais. Tente de novo.');
        return fail('Não consegui testar agora. Tente de novo.', 500);
    }
}
