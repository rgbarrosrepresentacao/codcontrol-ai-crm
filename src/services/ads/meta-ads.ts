/**
 * Conversa com a Meta para o "Lucro por anúncio":
 *  - puxa o gasto de cada anúncio por dia (Marketing API, permissão ads_read);
 *  - testa se a chave enxerga as contas de anúncio;
 *  - avisa a Meta quando a IA fecha uma venda de cliente que veio de anúncio
 *    (Conversions API para mensagens, permissão whatsapp_business_manage_events).
 * A chave usada é a que o dono salvou nesta tela ou, se vazia, a da API Oficial
 * do WhatsApp. A chave vai no cabeçalho, nunca na URL, e nunca é registrada em log.
 */
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { decrypt } from '@/lib/crypto';
import { GRAPH_API_BASE } from '@/lib/meta-graph';
import { spDay } from './profit';
import { DEFAULT_PURCHASE_MOMENT, normalizePurchaseMoment, purchaseAllowed, type PurchaseMoment, type PurchaseTrigger } from './purchase-moment';

const db = () => getSupabaseAdmin();

export interface AdsSettings {
    user_id: string;
    ad_account_ids: string[];
    token_encrypted: string | null;
    cost_per_delivered: number;
    cost_per_frustrated: number;
    dataset_id: string | null;
    send_purchase: boolean;
    /** Pedido com pagamento na entrega: avisa a Meta no pedido ou só na entrega. */
    purchase_moment: PurchaseMoment;
    last_sync_at: string | null;
    last_sync_error: string | null;
}

export const DEFAULT_ADS_SETTINGS: Omit<AdsSettings, 'user_id'> = {
    ad_account_ids: [],
    token_encrypted: null,
    cost_per_delivered: 0,
    cost_per_frustrated: 0,
    dataset_id: null,
    send_purchase: false,
    purchase_moment: DEFAULT_PURCHASE_MOMENT,
    last_sync_at: null,
    last_sync_error: null,
};

export async function loadAdsSettings(userId: string): Promise<AdsSettings> {
    const { data } = await db().from('ad_profit_settings').select('*').eq('user_id', userId).maybeSingle();
    const row = (data || {}) as Partial<AdsSettings>;
    return {
        ...DEFAULT_ADS_SETTINGS,
        ...row,
        user_id: userId,
        ad_account_ids: row.ad_account_ids || [],
        cost_per_delivered: Number(row.cost_per_delivered) || 0,
        cost_per_frustrated: Number(row.cost_per_frustrated) || 0,
        purchase_moment: normalizePurchaseMoment(row.purchase_moment),
    };
}

export interface ResolvedToken { token: string; source: 'proprio' | 'whatsapp'; wabaId: string | null }

/** Chave para falar com a Meta: a desta tela ou a da API Oficial do WhatsApp. */
export async function resolveAdsToken(userId: string, settings?: AdsSettings): Promise<ResolvedToken | null> {
    const s = settings || await loadAdsSettings(userId);
    const { data: inst } = await db().from('whatsapp_instances')
        .select('meta_access_token_encrypted, meta_config')
        .eq('user_id', userId).eq('provider_type', 'META')
        .not('meta_access_token_encrypted', 'is', null)
        .limit(1).maybeSingle();
    const wabaId = ((inst?.meta_config as Record<string, unknown> | null)?.waba_id as string | undefined) || null;
    try {
        if (s.token_encrypted) return { token: decrypt(s.token_encrypted), source: 'proprio', wabaId };
        if (inst?.meta_access_token_encrypted) return { token: decrypt(inst.meta_access_token_encrypted), source: 'whatsapp', wabaId };
    } catch {
        return null;
    }
    return null;
}

/** Só os números da conta de anúncio ("act_123" ou "123" → "123"). */
export function normalizeAccountId(raw: string): string | null {
    const digits = String(raw || '').trim().replace(/^act_/i, '');
    return /^\d{5,25}$/.test(digits) ? digits : null;
}

/** Erro da Meta em português simples. */
export function explainMetaError(err: { code?: number; error_subcode?: number; message?: string } | undefined, what: string): string {
    const code = err?.code;
    if (code === 190) return 'A chave de acesso da Meta venceu ou foi trocada. Gere uma nova e salve aqui.';
    if (code === 200 || code === 10 || code === 3 || code === 270) {
        return `A chave não tem permissão para ${what}. Ela precisa das permissões "ads_read" (gasto dos anúncios) e "whatsapp_business_manage_events" (avisar vendas), e a conta de anúncio precisa estar liberada para ela no Gerenciador de Negócios.`;
    }
    if (code === 100) return `A Meta não encontrou o que foi pedido (${what}). Confira o número da conta de anúncio ou do conjunto de dados.`;
    if (code === 4 || code === 17 || code === 613 || code === 80004) return 'A Meta pediu para esperar um pouco (muitas consultas). Tente de novo em alguns minutos.';
    return err?.message ? `A Meta respondeu: ${err.message.slice(0, 200)}` : `Não foi possível ${what}.`;
}

type GraphResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function graphGet<T>(token: string, path: string, params: Record<string, string>, what: string): Promise<GraphResult<T>> {
    const url = path.startsWith('http') ? path : `${GRAPH_API_BASE}/${path}?${new URLSearchParams(params)}`;
    try {
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || body?.error) return { ok: false, error: explainMetaError(body?.error, what) };
        return { ok: true, data: body as T };
    } catch {
        return { ok: false, error: `Sem conexão com a Meta para ${what}. Tente de novo.` };
    }
}

export interface AdAccountInfo { id: string; name: string; currency: string | null; status: number | null }

/** Contas de anúncio que a chave enxerga (para o dono escolher). */
export async function listAdAccounts(token: string): Promise<GraphResult<AdAccountInfo[]>> {
    const r = await graphGet<{ data: { account_id: string; name: string; currency?: string; account_status?: number }[] }>(
        token, 'me/adaccounts', { fields: 'account_id,name,currency,account_status', limit: '100' }, 'ver as contas de anúncio');
    if (!r.ok) return r;
    return { ok: true, data: (r.data.data || []).map(a => ({ id: a.account_id, name: a.name, currency: a.currency || null, status: a.account_status ?? null })) };
}

/** Permissões que o Lucro por anúncio precisa, e para quê. */
export const NEEDED_PERMISSIONS: { name: string; why: string }[] = [
    { name: 'ads_read', why: 'ver o gasto dos anúncios' },
    { name: 'whatsapp_business_manage_events', why: 'avisar as vendas à Meta' },
];

/** Permissões que a chave tem (para mostrar o que falta). null = a Meta não respondeu. */
export async function tokenPermissions(token: string): Promise<string[] | null> {
    const r = await graphGet<{ data: { permission: string; status: string }[] }>(token, 'me/permissions', {}, 'ver as permissões da chave');
    if (!r.ok) return null;
    return (r.data.data || []).filter(p => p.status === 'granted').map(p => p.permission);
}

interface InsightRow {
    ad_id: string; ad_name?: string; adset_name?: string; campaign_name?: string;
    spend?: string; impressions?: string; clicks?: string; date_start: string;
}

/** Gasto por anúncio e por dia de uma conta, entre dois dias (AAAA-MM-DD). */
export async function fetchAdInsights(token: string, accountId: string, since: string, until: string): Promise<GraphResult<InsightRow[]>> {
    const rows: InsightRow[] = [];
    let next: string | null = null;
    let first = true;
    for (let page = 0; page < 20 && (first || next); page++) {
        const r: GraphResult<{ data: InsightRow[]; paging?: { next?: string } }> = first
            ? await graphGet(token, `act_${accountId}/insights`, {
                level: 'ad',
                fields: 'ad_id,ad_name,adset_name,campaign_name,spend,impressions,clicks',
                time_increment: '1',
                time_range: JSON.stringify({ since, until }),
                limit: '500',
            }, `ler o gasto da conta ${accountId}`)
            : await graphGet(token, next as string, {}, `ler o gasto da conta ${accountId}`);
        if (!r.ok) return r;
        rows.push(...(r.data.data || []));
        next = r.data.paging?.next || null;
        first = false;
    }
    return { ok: true, data: rows };
}

/**
 * Atualiza o gasto dos últimos dias de todas as contas escolhidas.
 * A Meta ainda ajusta o gasto de ontem, por isso relê alguns dias.
 */
export async function syncAdSpend(userId: string, days = 3): Promise<{ ok: boolean; rows: number; error?: string }> {
    const settings = await loadAdsSettings(userId);
    if (!settings.ad_account_ids.length) return { ok: false, rows: 0, error: 'Nenhuma conta de anúncio escolhida.' };
    const tok = await resolveAdsToken(userId, settings);
    if (!tok) {
        const error = 'Falta a chave de acesso da Meta (nem a desta tela, nem a da API Oficial).';
        await db().from('ad_profit_settings').update({ last_sync_error: error, updated_at: new Date().toISOString() }).eq('user_id', userId);
        return { ok: false, rows: 0, error };
    }
    const now = new Date();
    const until = spDay(now);
    const since = spDay(new Date(now.getTime() - (Math.max(1, days) - 1) * 86_400_000));
    let total = 0;
    const errors: string[] = [];
    for (const account of settings.ad_account_ids) {
        const r = await fetchAdInsights(tok.token, account, since, until);
        if (!r.ok) { errors.push(r.error); continue; }
        const rows = r.data.map(x => ({
            user_id: userId,
            ad_account_id: account,
            day: x.date_start,
            ad_id: String(x.ad_id),
            ad_name: x.ad_name || null,
            adset_name: x.adset_name || null,
            campaign_name: x.campaign_name || null,
            spend: Number(x.spend) || 0,
            impressions: Number(x.impressions) || 0,
            clicks: Number(x.clicks) || 0,
            updated_at: new Date().toISOString(),
        }));
        if (rows.length) {
            const { error } = await db().from('ad_spend_daily').upsert(rows, { onConflict: 'user_id,ad_id,day' });
            if (error) { errors.push(`Erro ao salvar o gasto: ${error.message}`); continue; }
        }
        total += rows.length;
    }
    const error = errors.length ? [...new Set(errors)].join(' ') : null;
    await db().from('ad_profit_settings').update({
        last_sync_at: new Date().toISOString(),
        last_sync_error: error,
        updated_at: new Date().toISOString(),
    }).eq('user_id', userId);
    return { ok: !error, rows: total, ...(error && { error }) };
}

/** Todas as contas com gasto a atualizar (cron). */
export async function syncAllAdSpend(): Promise<{ users: number; rows: number; errors: number }> {
    const { data } = await db().from('ad_profit_settings').select('user_id').neq('ad_account_ids', '{}');
    let rows = 0, errors = 0;
    for (const { user_id } of (data || []) as { user_id: string }[]) {
        const r = await syncAdSpend(user_id).catch(() => ({ ok: false, rows: 0 }));
        rows += r.rows;
        if (!r.ok) errors += 1;
    }
    return { users: (data || []).length, rows, errors };
}

/**
 * Avisa a Meta que uma cliente vinda de anúncio comprou (Conversions API para
 * mensagens). Só manda quando o dono ligou o aviso, tem conjunto de dados e a
 * cliente chegou com o código do clique (ctwa_clid). Nunca derruba a venda:
 * qualquer erro fica só registrado.
 */
export async function sendPurchaseToMeta(p: {
    userId: string;
    orderId: string;
    contactId: string;
    conversationId: string | null;
    value: number | null;
    productName: string | null;
    /** Venda fechada à mão no chat (crm_sales). */
    saleId?: string | null;
    eventId?: string;
    /** De onde vem o aviso: pedido fechado pela IA, pedido entregue, venda paga por link ou venda fechada à mão. */
    trigger: PurchaseTrigger;
}): Promise<'sent' | 'skipped' | 'failed'> {
    try {
        const settings = await loadAdsSettings(p.userId);
        if (!settings.send_purchase || !settings.dataset_id) return 'skipped';
        if (!purchaseAllowed(p.trigger, settings.purchase_moment)) return 'skipped';
        const { data: contact } = await db().from('contacts').select('origin_ad').eq('id', p.contactId).eq('user_id', p.userId).maybeSingle();
        const clid = (contact?.origin_ad as { ctwaClid?: string } | null)?.ctwaClid;
        if (!clid) return 'skipped';
        const tok = await resolveAdsToken(p.userId, settings);
        if (!tok || !tok.wabaId) return 'skipped';

        const eventId = p.eventId || `order_${p.orderId}`;
        const { data: already } = await db().from('conversion_events').select('id')
            .eq('user_id', p.userId).eq('event_id', eventId).eq('status', 'sent').limit(1);
        if (already && already.length) return 'skipped';
        // A mesma cliente não conta duas compras no mesmo dia (a IA fechou e a pessoa marcou de novo no chat).
        const { data: sameDay } = await db().from('conversion_events').select('id')
            .eq('user_id', p.userId).eq('contact_id', p.contactId).eq('event_name', 'Purchase').eq('status', 'sent')
            .gte('created_at', new Date(Date.now() - 24 * 3_600_000).toISOString()).limit(1);
        if (sameDay && sameDay.length) return 'skipped';

        const payload = {
            data: [{
                event_name: 'Purchase',
                event_time: Math.floor(Date.now() / 1000),
                event_id: eventId,
                action_source: 'business_messaging',
                messaging_channel: 'whatsapp',
                user_data: { whatsapp_business_account_id: tok.wabaId, ctwa_clid: clid },
                custom_data: {
                    currency: 'BRL',
                    value: Number(p.value) || 0,
                    ...(p.productName && { content_name: p.productName }),
                },
            }],
        };
        let status: 'sent' | 'failed' = 'failed';
        let response: unknown = null;
        let errorMessage: string | null = null;
        try {
            const res = await fetch(`${GRAPH_API_BASE}/${settings.dataset_id}/events`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${tok.token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            response = await res.json().catch(() => null);
            const body = response as { events_received?: number; error?: { code?: number; message?: string } } | null;
            if (res.ok && (body?.events_received || 0) > 0) status = 'sent';
            else errorMessage = explainMetaError(body?.error, 'avisar a venda à Meta');
        } catch {
            errorMessage = 'Sem conexão com a Meta para avisar a venda.';
        }
        await db().from('conversion_events').insert({
            user_id: p.userId,
            sale_id: p.saleId || null,
            contact_id: p.contactId,
            conversation_id: p.conversationId,
            event_name: 'Purchase',
            pixel_id: settings.dataset_id,
            event_id: eventId,
            status,
            error_message: errorMessage,
            payload,
            response,
            sent_at: status === 'sent' ? new Date().toISOString() : null,
        });
        console.log(`[ADS_PURCHASE] Pedido ${p.orderId} (${p.trigger}): aviso de venda à Meta ${status}${errorMessage ? ` (${errorMessage})` : ''}.`);
        return status;
    } catch (err) {
        console.error('[ADS_PURCHASE] Falha ao avisar a venda:', err instanceof Error ? err.message : err);
        return 'failed';
    }
}

/**
 * O pedido virou "Entregue" (aviso da Logzz, tela Pedidos ou Conectar Claude):
 * se o dono escolheu avisar na entrega, avisa a Meta agora. Confere no banco
 * que o pedido é da conta e está mesmo entregue. Cada pedido avisa uma vez só
 * (mesmo código do aviso no pedido). Nunca lança erro.
 */
export async function sendDeliveredPurchase(userId: string, orderId: string): Promise<'sent' | 'skipped' | 'failed'> {
    try {
        const { data: order } = await db().from('orders')
            .select('id, status, contact_id, conversation_id, total_price, product_name, sale_type')
            .eq('id', orderId).eq('user_id', userId).maybeSingle();
        if (!order || order.status !== 'entregue' || !order.contact_id || order.sale_type === 'link') return 'skipped';
        return await sendPurchaseToMeta({
            userId,
            orderId: order.id,
            contactId: order.contact_id,
            conversationId: order.conversation_id || null,
            value: order.total_price === null ? null : Number(order.total_price),
            productName: order.product_name || null,
            trigger: 'entrega',
        });
    } catch (err) {
        console.error('[ADS_PURCHASE] Falha ao avisar a entrega:', err instanceof Error ? err.message : err);
        return 'failed';
    }
}

export interface PurchaseCheck {
    ready: boolean;
    steps: { label: string; ok: boolean; detail?: string }[];
    /** Conjuntos de dados ligados ao WhatsApp oficial (onde a Meta aceita o aviso de venda). */
    linkedDatasets: string[];
}

/** Ids de conjunto de dados que a Meta devolve (lista ou um só). */
export function datasetIdsFrom(body: unknown): string[] {
    const b = body as { id?: string; data?: { id?: string; dataset_id?: string }[] } | null;
    if (!b) return [];
    if (Array.isArray(b.data)) return b.data.map(d => String(d.id || d.dataset_id || '')).filter(Boolean);
    return b.id ? [String(b.id)] : [];
}

/**
 * Confere, sem mandar venda nenhuma, se o aviso de compra vai ser aceito:
 * chave com a permissão certa, WhatsApp oficial conectado e o conjunto de
 * dados escolhido ligado a esse WhatsApp.
 */
export async function checkPurchaseSetup(userId: string): Promise<PurchaseCheck> {
    const settings = await loadAdsSettings(userId);
    const steps: PurchaseCheck['steps'] = [];
    const tok = await resolveAdsToken(userId, settings);
    steps.push({ label: 'Chave da Meta', ok: !!tok, ...(tok ? {} : { detail: 'Falta a chave da Meta (item 4).' }) });
    if (!tok) return { ready: false, steps, linkedDatasets: [] };

    const granted = await tokenPermissions(tok.token);
    const hasEvents = !!granted?.includes('whatsapp_business_manage_events');
    steps.push({ label: 'Permissão para avisar vendas', ok: hasEvents, ...(hasEvents ? {} : { detail: 'A chave precisa da permissão "whatsapp_business_manage_events".' }) });

    steps.push({ label: 'WhatsApp oficial conectado', ok: !!tok.wabaId, ...(tok.wabaId ? {} : { detail: 'O aviso só funciona com a API Oficial do WhatsApp.' }) });
    if (!tok.wabaId) return { ready: false, steps, linkedDatasets: [] };

    const r = await graphGet<unknown>(tok.token, `${tok.wabaId}/dataset`, {}, 'ver o conjunto de dados do WhatsApp');
    const linked = r.ok ? datasetIdsFrom(r.data) : [];
    if (!r.ok) steps.push({ label: 'Conjunto de dados ligado ao WhatsApp', ok: false, detail: r.error });
    else if (!linked.length) steps.push({ label: 'Conjunto de dados ligado ao WhatsApp', ok: false, detail: 'O seu WhatsApp ainda não tem um conjunto de dados ligado. Use o botão "Ligar agora".' });
    else if (!settings.dataset_id || !linked.includes(settings.dataset_id)) {
        steps.push({ label: 'Conjunto de dados ligado ao WhatsApp', ok: false, detail: `O WhatsApp está ligado ao conjunto ${linked.join(', ')}, e não ao escolhido aqui. Use o botão "Usar o do WhatsApp".` });
    } else steps.push({ label: 'Conjunto de dados ligado ao WhatsApp', ok: true });

    steps.push({ label: 'Aviso de vendas ligado', ok: settings.send_purchase, ...(settings.send_purchase ? {} : { detail: 'Marque "Avisar as vendas" e salve.' }) });
    return { ready: steps.every(s => s.ok), steps, linkedDatasets: linked };
}

/**
 * Liga o WhatsApp oficial a um conjunto de dados (a Meta devolve o que já
 * existe ou cria um) e passa a usar esse conjunto no aviso de vendas.
 */
export async function linkWhatsappDataset(userId: string): Promise<{ ok: boolean; datasetId?: string; error?: string }> {
    const tok = await resolveAdsToken(userId);
    if (!tok?.wabaId) return { ok: false, error: 'Precisa da API Oficial do WhatsApp conectada e da chave da Meta.' };
    let datasetId: string | undefined;
    const existing = await graphGet<unknown>(tok.token, `${tok.wabaId}/dataset`, {}, 'ver o conjunto de dados do WhatsApp');
    if (existing.ok) datasetId = datasetIdsFrom(existing.data)[0];
    if (!datasetId) {
        try {
            const res = await fetch(`${GRAPH_API_BASE}/${tok.wabaId}/dataset`, { method: 'POST', headers: { Authorization: `Bearer ${tok.token}` } });
            const body = await res.json().catch(() => null);
            if (!res.ok || body?.error) return { ok: false, error: explainMetaError(body?.error, 'ligar o WhatsApp a um conjunto de dados') };
            datasetId = datasetIdsFrom(body)[0];
        } catch {
            return { ok: false, error: 'Sem conexão com a Meta. Tente de novo.' };
        }
    }
    if (!datasetId) return { ok: false, error: 'A Meta não devolveu o conjunto de dados.' };
    const { error } = await db().from('ad_profit_settings').upsert(
        { user_id: userId, dataset_id: datasetId, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) return { ok: false, error: 'Não foi possível salvar.' };
    console.log(`[ADS_PURCHASE] Usuário ${userId}: aviso de vendas usando o conjunto do WhatsApp ${datasetId}.`);
    return { ok: true, datasetId };
}
