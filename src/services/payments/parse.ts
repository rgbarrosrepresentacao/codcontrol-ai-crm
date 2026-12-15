/**
 * Venda por link: leitura dos avisos (webhook) das plataformas de pagamento.
 * Funções puras (sem banco), para testar.
 *
 * Formatos conferidos nos manuais oficiais em 14/12/2026:
 *  - Kiwify  (docs.kiwify.com.br + um aviso real guardado no banco): webhook_event_type, order_status,
 *            Customer.mobile, Product.product_name, Commissions.charge_amount (centavos).
 *  - Hotmart (developers.hotmart.com, Webhook 2.0.0): event PURCHASE_*, data.buyer.checkout_phone(+_code),
 *            data.purchase.price.value (reais), data.purchase.transaction.
 *  - Cakto   (docs.cakto.com.br/conceitos/webhooks): event, data.customer.phone (55+DDD), data.amount (reais).
 *  - Eduzz   (developers.eduzz.com, MyEduzz fatura): event myeduzz.invoice_*, data.buyer, data.price.value (reais).
 *  - Ticto   (webhook.ticto.dev, versão 2.0): status, customer.phone{ddi,ddd,number}, order.paid_amount (centavos).
 * Outras plataformas: leitura tolerante (procura e-mail, telefone e situação pelos nomes comuns).
 */

export type PayPlatform = 'kiwify' | 'hotmart' | 'cakto' | 'eduzz' | 'ticto' | 'outra';

/**
 * O que o aviso quer dizer para o CRM:
 *  pago        → venda paga (conta no lucro, no resumo e avisa o dono)
 *  aguardando  → Pix/boleto gerado, ainda não pago
 *  cancelado   → reembolso ou estorno (chargeback) de uma venda paga
 *  recusado    → pagamento recusado / cancelado antes de pagar
 *  expirado    → Pix ou boleto venceu sem pagar
 *  carrinho    → abandonou o carrinho (só guardado)
 *  outro       → assinatura, afiliação etc. (só guardado)
 */
export type PayKind = 'pago' | 'aguardando' | 'cancelado' | 'recusado' | 'expirado' | 'carrinho' | 'outro';

export interface PaymentEvent {
    platform: PayPlatform;
    kind: PayKind;
    /** Nome do evento como a plataforma mandou. */
    rawEvent: string;
    /** Código da venda na plataforma (para não contar duas vezes). */
    ref: string | null;
    name: string | null;
    email: string | null;
    /** Só dígitos, com 55 quando for número do Brasil. */
    phone: string | null;
    product: string | null;
    productId: string | null;
    /** Valor da venda em reais. */
    amount: number | null;
    /** Taxa da plataforma em reais (quando vem no aviso). */
    fee: number | null;
    method: string | null;
}

export const PLATFORM_LABEL: Record<PayPlatform, string> = {
    kiwify: 'Kiwify', hotmart: 'Hotmart', cakto: 'Cakto', eduzz: 'Eduzz', ticto: 'Ticto', outra: 'Outra plataforma',
};

export const KIND_LABEL: Record<PayKind, string> = {
    pago: 'Venda paga', aguardando: 'Aguardando pagamento', cancelado: 'Reembolso/estorno', recusado: 'Pagamento recusado',
    expirado: 'Pix/boleto vencido', carrinho: 'Carrinho abandonado', outro: 'Outro aviso',
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const obj = (v: unknown): Obj => (isObj(v) ? v : {});
const str = (v: unknown): string | null => {
    if (v === null || v === undefined) return null;
    const s = String(v).trim();
    return s && s.toLowerCase() !== 'null' && s !== 'Não Informado' ? s : null;
};
const num = (v: unknown): number | null => {
    if (v === null || v === undefined || v === '') return null;
    const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
};
const cents = (v: unknown): number | null => {
    const n = num(v);
    return n === null ? null : Math.round(n) / 100;
};
const round2 = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
const lower = (v: unknown) => String(v ?? '').trim().toLowerCase();

/** Telefone em só dígitos; número brasileiro sem DDI ganha o 55. */
export function normalizePhone(...parts: unknown[]): string | null {
    const d = parts.map(p => String(p ?? '').replace(/\D/g, '')).join('');
    if (d.length < 8) return null;
    if (d.length === 10 || d.length === 11) return `55${d}`;
    return d;
}

function empty(platform: PayPlatform, rawEvent: string, kind: PayKind): PaymentEvent {
    return { platform, kind, rawEvent, ref: null, name: null, email: null, phone: null, product: null, productId: null, amount: null, fee: null, method: null };
}

/* ─── Kiwify ─────────────────────────────────────────────────────────────── */

function kiwifyKind(event: string, status: string): PayKind {
    const e = `${event}|${status}`;
    if (/order_approved|subscription_renewed|\|paid$|\|approved$/.test(e)) return 'pago';
    if (/pix_created|billet_created|waiting_payment/.test(e)) return 'aguardando';
    if (/refund|chargeback/.test(e)) return 'cancelado';
    if (/rejected|refused/.test(e)) return 'recusado';
    if (/abandon/.test(e)) return 'carrinho';
    return 'outro';
}

function parseKiwify(b: Obj): PaymentEvent {
    const event = lower(b.webhook_event_type) || lower(b.order_status) || (str(b.checkout_link) ? 'carrinho_abandonado' : '');
    const ev = empty('kiwify', event || 'desconhecido', kiwifyKind(event, lower(b.order_status)));
    const c = obj(b.Customer ?? b.customer);
    const p = obj(b.Product ?? b.product);
    const com = obj(b.Commissions);
    ev.ref = str(b.order_id) || str(b.order_ref);
    ev.name = str(c.full_name) || str(c.name) || str(b.name);
    ev.email = str(c.email) || str(b.email);
    ev.phone = normalizePhone(c.mobile ?? c.phone ?? b.phone);
    ev.product = str(p.product_name) || str(p.name) || str(b.product_name);
    ev.productId = str(p.product_id) || str(p.id) || str(b.product_id);
    ev.amount = cents(com.charge_amount ?? com.product_base_price);
    ev.fee = cents(com.kiwify_fee);
    ev.method = str(b.payment_method);
    return ev;
}

/* ─── Hotmart ────────────────────────────────────────────────────────────── */

function hotmartKind(event: string): PayKind {
    switch (event) {
        case 'PURCHASE_APPROVED':
        case 'PURCHASE_COMPLETE':
            return 'pago';
        case 'PURCHASE_BILLET_PRINTED':
            return 'aguardando';
        case 'PURCHASE_REFUNDED':
        case 'PURCHASE_CHARGEBACK':
            return 'cancelado';
        case 'PURCHASE_CANCELED':
            return 'recusado';
        case 'PURCHASE_EXPIRED':
            return 'expirado';
        case 'PURCHASE_OUT_OF_SHOPPING_CART':
            return 'carrinho';
        default:
            return 'outro';
    }
}

function parseHotmart(b: Obj): PaymentEvent {
    const event = String(b.event ?? '').trim().toUpperCase();
    const ev = empty('hotmart', event || 'desconhecido', hotmartKind(event));
    const d = obj(b.data);
    const buyer = obj(d.buyer);
    const purchase = obj(d.purchase);
    const product = obj(d.product);
    ev.ref = str(purchase.transaction);
    ev.name = str(buyer.name);
    ev.email = str(buyer.email);
    const code = str(buyer.checkout_phone_code);
    ev.phone = code ? normalizePhone('55', code, buyer.checkout_phone) : normalizePhone(buyer.checkout_phone ?? buyer.phone);
    ev.product = str(product.name);
    ev.productId = str(product.ucode) || str(product.id);
    ev.amount = num(obj(purchase.price).value) ?? num(obj(purchase.full_price).value);
    const commissions = Array.isArray(d.commissions) ? (d.commissions as Obj[]) : [];
    const market = commissions.find(c => lower(c?.source) === 'marketplace' && lower(c?.currency_value || 'brl') === 'brl');
    ev.fee = market ? num(market.value) : null;
    ev.method = str(obj(purchase.payment).type);
    return ev;
}

/* ─── Cakto ──────────────────────────────────────────────────────────────── */

function caktoKind(event: string): PayKind {
    if (event === 'purchase_approved' || event === 'subscription_renewed') return 'pago';
    if (/_gerado$/.test(event)) return 'aguardando';
    if (event === 'refund' || event === 'chargeback') return 'cancelado';
    if (event === 'purchase_refused') return 'recusado';
    if (/_expirado$/.test(event)) return 'expirado';
    if (event === 'checkout_abandonment') return 'carrinho';
    return 'outro';
}

function parseCaktoOne(event: string, d: Obj): PaymentEvent {
    const ev = empty('cakto', event || 'desconhecido', caktoKind(event));
    const c = obj(d.customer);
    const p = obj(d.product);
    ev.ref = str(d.id) || str(d.refId);
    ev.name = str(c.name) || str(d.customerName);
    ev.email = str(c.email) || str(d.customerEmail);
    ev.phone = normalizePhone(c.phone ?? d.customerCellphone);
    ev.product = str(p.name);
    ev.productId = str(p.id);
    ev.amount = num(d.amount);
    ev.fee = num(d.fees);
    ev.method = str(d.paymentMethod);
    return ev;
}

/* ─── Eduzz ──────────────────────────────────────────────────────────────── */

function eduzzKind(event: string): PayKind {
    const e = event.replace(/^myeduzz\./, '');
    if (e === 'invoice_paid') return 'pago';
    if (/invoice_(opened|waiting_payment|scheduled)/.test(e)) return 'aguardando';
    if (/invoice_(refunded|chargeback)/.test(e)) return 'cancelado';
    if (/invoice_(canceled|cancelled)/.test(e)) return 'recusado';
    if (/invoice_expired/.test(e)) return 'expirado';
    if (/cart|abandon/.test(e)) return 'carrinho';
    return 'outro';
}

function parseEduzz(b: Obj): PaymentEvent {
    const event = lower(b.event);
    const ev = empty('eduzz', event || 'desconhecido', eduzzKind(event));
    const d = obj(b.data);
    const buyer = obj(d.buyer);
    const items = Array.isArray(d.items) ? (d.items as Obj[]) : [];
    const main = items.find(i => i && i.isBump !== true) || items[0] || {};
    ev.ref = str(d.id) || str(obj(d.transaction).id);
    ev.name = str(buyer.name);
    ev.email = str(buyer.email);
    ev.phone = normalizePhone(buyer.cellphone ?? buyer.phone ?? buyer.phone2);
    ev.product = str(main.name);
    ev.productId = str(main.productId);
    ev.amount = num(obj(d.paid).value) ?? num(obj(d.price).value);
    ev.method = str(d.paymentMethod) || str(obj(d.payment).method);
    return ev;
}

/* ─── Ticto ──────────────────────────────────────────────────────────────── */

function tictoKind(status: string): PayKind {
    switch (status) {
        case 'authorized':
            return 'pago';
        case 'pix_created':
        case 'bank_slip_created':
        case 'waiting_payment':
            return 'aguardando';
        case 'refunded':
        case 'chargeback':
            return 'cancelado';
        case 'refused':
            return 'recusado';
        case 'pix_expired':
            return 'expirado';
        case 'abandoned_cart':
            return 'carrinho';
        default:
            return 'outro';
    }
}

function parseTicto(b: Obj): PaymentEvent {
    const status = lower(b.status);
    const ev = empty('ticto', status || 'desconhecido', tictoKind(status));
    const c = obj(b.customer);
    const phone = obj(c.phone);
    const order = obj(b.order);
    const item = obj(b.item);
    ev.ref = str(order.hash) || str(obj(b.transaction).hash) || str(order.id);
    ev.name = str(c.name);
    ev.email = str(c.email);
    ev.phone = phone.number
        ? normalizePhone(phone.ddi ?? '55', phone.ddd, phone.number)
        : normalizePhone(b.phone_local_code_customer ? `${b.phone_local_code_customer}${b.phone_number_customer ?? ''}` : b.telefone);
    ev.product = str(item.product_name) || str(item.offer_name);
    ev.productId = str(item.product_id);
    ev.amount = cents(order.paid_amount ?? item.amount);
    ev.fee = cents(b.marketplace_commission);
    ev.method = str(b.payment_method);
    return ev;
}

/* ─── Outra plataforma (tolerante) ───────────────────────────────────────── */

const FIELD = {
    email: /^(e-?mail|buyer_?email|customer_?email|client_?email)$/i,
    phone: /^(phone|mobile|cellphone|celular|telefone|whatsapp|buyer_?phone|customer_?phone|client_?phone|checkout_phone)$/i,
    name: /^(name|full_?name|nome|buyer_?name|customer_?name|client_?name)$/i,
    status: /^(status|event|event_?type|type|order_?status|trans_?status|situacao)$/i,
    ref: /^(transaction|transaction_?id|trans_?code|order_?id|order_?code|sale_?id|code|id)$/i,
    product: /^(product_?name|produto|offer_?name)$/i,
    amount: /^(amount|value|price|valor|total|trans_?value|paid_?amount)$/i,
};

function findField(v: unknown, re: RegExp, depth = 0): unknown {
    if (depth > 4 || !isObj(v)) return undefined;
    for (const [k, val] of Object.entries(v)) if (re.test(k) && (typeof val === 'string' || typeof val === 'number')) return val;
    for (const val of Object.values(v)) {
        const found = findField(val, re, depth + 1);
        if (found !== undefined) return found;
    }
    return undefined;
}

export function genericKind(raw: string): PayKind {
    const s = raw.toLowerCase();
    if (/refund|reembols|estorn|chargeback|devolvid/.test(s)) return 'cancelado';
    if (/abandon|carrinho|cart/.test(s)) return 'carrinho';
    if (/expir|vencid/.test(s)) return 'expirado';
    if (/recus|refus|reject|negad|cancel/.test(s)) return 'recusado';
    if (/aguard|waiting|pending|pendente|gerad|created|printed|impress|billet|boleto|pix/.test(s)) return 'aguardando';
    if (/approv|aprovad|\bpaid\b|\bpago\b|complete|conclu|authoriz|finaliz/.test(s)) return 'pago';
    return 'outro';
}

function parseGeneric(b: Obj): PaymentEvent {
    const raw = String(findField(b, FIELD.status) ?? '');
    const ev = empty('outra', raw || 'desconhecido', genericKind(raw));
    ev.ref = str(findField(b, FIELD.ref));
    ev.name = str(findField(b, FIELD.name));
    ev.email = str(findField(b, FIELD.email));
    ev.phone = normalizePhone(findField(b, FIELD.phone));
    ev.product = str(findField(b, FIELD.product));
    const amount = num(findField(b, FIELD.amount));
    ev.amount = amount;
    return ev;
}

/* ─── Entrada ────────────────────────────────────────────────────────────── */

/** Qual plataforma mandou este aviso (pelo formato e pelos cabeçalhos). */
export function detectPlatform(b: Obj, headers: Record<string, string | null | undefined> = {}): PayPlatform {
    if (headers['x-hotmart-hottok'] || (str(b.version) === '2.0.0' && isObj(b.data) && /^PURCHASE_/i.test(String(b.event ?? '')))) return 'hotmart';
    if (/^myeduzz\./i.test(String(b.event ?? ''))) return 'eduzz';
    if (headers['x-cakto-signature'] || (typeof b.event === 'string' && 'secret' in b && (isObj(b.data) || Array.isArray(b.data)))) return 'cakto';
    if (str(b.version) === '2.0' && (isObj(b.order) || isObj(b.item)) && typeof b.status === 'string') return 'ticto';
    if ('webhook_event_type' in b || ('order_status' in b && isObj(b.Customer)) || isObj(b.Commissions)) return 'kiwify';
    return 'outra';
}

/** Lê o aviso. Uma lista porque a Cakto (Webhook V2) pode mandar várias vendas juntas. */
export function parsePaymentWebhook(body: unknown, headers: Record<string, string | null | undefined> = {}): PaymentEvent[] {
    const b = obj(body);
    const platform = detectPlatform(b, headers);
    const finish = (e: PaymentEvent): PaymentEvent => ({ ...e, amount: round2(e.amount), fee: round2(e.fee), email: e.email?.toLowerCase() || null });
    switch (platform) {
        case 'kiwify':
            return [finish(parseKiwify(b))];
        case 'hotmart':
            return [finish(parseHotmart(b))];
        case 'eduzz':
            return [finish(parseEduzz(b))];
        case 'ticto':
            return [finish(parseTicto(b))];
        case 'cakto': {
            const event = lower(b.event);
            const list = Array.isArray(b.data) ? (b.data as unknown[]) : [b.data];
            return list.map(d => finish(parseCaktoOne(event, obj(d))));
        }
        default:
            return [finish(parseGeneric(b))];
    }
}

/** Lê o corpo cru (JSON ou formulário, como algumas plataformas mandam). */
export function parseRawBody(raw: string, contentType: string | null | undefined): unknown {
    const text = raw.trim();
    if (!text) return {};
    if (/json/i.test(contentType || '') || text.startsWith('{') || text.startsWith('[')) {
        try {
            return JSON.parse(text);
        } catch {
            /* cai para formulário */
        }
    }
    const out: Obj = {};
    for (const [k, v] of new URLSearchParams(text)) out[k] = v;
    return out;
}

const SENSITIVE = /^(cpf|cnpj|document|card|cards|card_last4digits|first_digits|last_digits|holder|holderName|ip|secret|token|hottok|originSecret|pix_code|pix_qr_code|qrCode|billet_barcode|barcode|bank_slip_code)$/i;

/** Cópia do aviso sem documento, cartão, IP e senhas, para guardar e mostrar. */
export function redactPayload(v: unknown, depth = 0): unknown {
    if (depth > 8) return null;
    if (Array.isArray(v)) return v.slice(0, 20).map(x => redactPayload(x, depth + 1));
    if (!isObj(v)) return v;
    const out: Obj = {};
    for (const [k, val] of Object.entries(v)) out[k] = SENSITIVE.test(k) ? '•••' : redactPayload(val, depth + 1);
    return out;
}

/**
 * Situação do pedido no CRM depois do aviso. null = o aviso não muda o pedido.
 * Uma venda paga nunca volta para "aguardando" (os avisos podem chegar fora de ordem).
 */
export function nextOrderStatus(current: string | null, kind: PayKind): 'pago' | 'aguardando_pagamento' | 'cancelado' | null {
    if (kind === 'pago') return current === 'pago' ? null : current === 'cancelado' ? null : 'pago';
    if (kind === 'aguardando') return current ? null : 'aguardando_pagamento';
    if (kind === 'cancelado') return current && current !== 'cancelado' ? 'cancelado' : null;
    if (kind === 'recusado' || kind === 'expirado') return current === 'aguardando_pagamento' ? 'cancelado' : null;
    return null;
}
