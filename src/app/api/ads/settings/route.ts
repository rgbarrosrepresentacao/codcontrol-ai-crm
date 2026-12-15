/**
 * Configuração do "Lucro por anúncio": contas de anúncio, custos da entrega,
 * chave da Meta (opcional) e aviso de venda à Meta.
 * A chave nunca volta para a tela: só se existe e de onde vem.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { encrypt } from '@/lib/crypto';
import { listAdAccounts, loadAdsSettings, normalizeAccountId, resolveAdsToken, syncAdSpend, tokenPermissions, NEEDED_PERMISSIONS } from '@/services/ads/meta-ads';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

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
    const settings = await loadAdsSettings(userId);
    const tok = await resolveAdsToken(userId, settings);
    const [accounts, granted] = tok ? await Promise.all([listAdAccounts(tok.token), tokenPermissions(tok.token)]) : [null, null];
    return NextResponse.json({
        settings: {
            ad_account_ids: settings.ad_account_ids,
            cost_per_delivered: settings.cost_per_delivered,
            cost_per_frustrated: settings.cost_per_frustrated,
            dataset_id: settings.dataset_id,
            send_purchase: settings.send_purchase,
            purchase_moment: settings.purchase_moment,
            last_sync_at: settings.last_sync_at,
            last_sync_error: settings.last_sync_error,
        },
        token: tok ? {
            source: tok.source,
            hasWaba: !!tok.wabaId,
            permissions: granted === null ? null : NEEDED_PERMISSIONS.map(p => ({ ...p, ok: granted.includes(p.name) })),
        } : null,
        accounts: accounts?.ok ? accounts.data : [],
        accountsError: accounts && !accounts.ok ? accounts.error : null,
    });
}

const money = z.number().min(0).max(10000);
const schema = z.object({
    ad_account_ids: z.array(z.string()).max(20).optional(),
    cost_per_delivered: money.optional(),
    cost_per_frustrated: money.optional(),
    dataset_id: z.string().trim().regex(/^\d{5,25}$/, 'Número do conjunto de dados inválido').or(z.literal('')).optional(),
    send_purchase: z.boolean().optional(),
    purchase_moment: z.enum(['pedido', 'entrega']).optional(),
    /** Chave própria da Meta. "" apaga e volta a usar a da API Oficial. */
    token: z.string().trim().max(1000)
        .refine(t => t === '' || /^[A-Za-z0-9_|-]{60,}$/.test(t), 'Isso não parece uma chave da Meta. A chave é um texto bem comprido (mais de 100 letras), que começa normalmente com "EAA". Não é o número da conta nem do Pixel.')
        .optional(),
}).strict();

export async function POST(req: NextRequest) {
    const userId = await currentUserId();
    if (!userId) return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    const parsed = schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Dados inválidos' }, { status: 400 });
    const input = parsed.data;

    const current = await loadAdsSettings(userId);
    let accountIds = current.ad_account_ids;
    if (input.ad_account_ids) {
        const ids = input.ad_account_ids.map(normalizeAccountId);
        if (ids.some(x => !x)) return NextResponse.json({ error: 'Número de conta de anúncio inválido.' }, { status: 400 });
        accountIds = [...new Set(ids as string[])];
    }
    const datasetId = input.dataset_id === undefined ? current.dataset_id : (input.dataset_id || null);
    const sendPurchase = input.send_purchase ?? current.send_purchase;
    if (sendPurchase && !datasetId) {
        return NextResponse.json({ error: 'Para avisar as vendas à Meta, escolha o conjunto de dados (Pixel).' }, { status: 400 });
    }

    const row: Record<string, unknown> = {
        user_id: userId,
        ad_account_ids: accountIds,
        cost_per_delivered: input.cost_per_delivered ?? current.cost_per_delivered,
        cost_per_frustrated: input.cost_per_frustrated ?? current.cost_per_frustrated,
        dataset_id: datasetId,
        send_purchase: sendPurchase,
        purchase_moment: input.purchase_moment ?? current.purchase_moment,
        updated_at: new Date().toISOString(),
    };
    if (input.token !== undefined) row.token_encrypted = input.token ? encrypt(input.token) : null;
    else row.token_encrypted = current.token_encrypted;

    const { error } = await getSupabaseAdmin().from('ad_profit_settings').upsert(row, { onConflict: 'user_id' });
    if (error) {
        console.error('[ADS_SETTINGS] Falha ao salvar:', error.message);
        return NextResponse.json({ error: 'Não foi possível salvar.' }, { status: 500 });
    }

    // Contas novas: puxa logo o último mês para a tela já aparecer cheia.
    const newAccounts = accountIds.filter(a => !current.ad_account_ids.includes(a));
    const tokenChanged = input.token !== undefined;
    const sync = accountIds.length && (newAccounts.length || tokenChanged)
        ? await syncAdSpend(userId, 30)
        : null;
    return NextResponse.json({ ok: true, sync });
}
