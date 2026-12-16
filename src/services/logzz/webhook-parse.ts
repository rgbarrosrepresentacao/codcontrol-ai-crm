/**
 * Leitura dos avisos (webhook) da Logzz. A Logzz não publica o formato do
 * aviso, então aqui tudo é tolerante: procura a situação, o telefone e o
 * número do pedido pelos nomes de campo mais comuns, em qualquer nível.
 * Funções puras, para testar sem banco.
 */

export type OrderStatus = 'lancar' | 'lancado' | 'entregue' | 'frustrado' | 'cancelado';

export const STATUS_LABEL: Record<OrderStatus, string> = {
    lancar: 'Lançar na Logzz',
    lancado: 'Lançado',
    entregue: 'Entregue',
    frustrado: 'Frustrado',
    cancelado: 'Cancelado',
};

/** Minúsculo, sem acento, sem espaço sobrando. */
export function norm(s: unknown): string {
    return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Situação escrita pela Logzz → situação do CRM. null = ainda não conhecida
 * (o aviso fica guardado e nada muda). A ordem importa: "não entregue"
 * precisa virar frustrado antes de "entregue" ser testado.
 */
export function mapLogzzStatus(raw: unknown): OrderStatus | null {
    const s = norm(raw);
    if (!s) return null;
    if (/\bnao entreg|frustr|devolv|recusad|ausente|retornad|retorno|insucesso|extravi|\bfailed\b|\breturned\b|undeliver/.test(s)) return 'frustrado';
    if (/cancel|reembols|estorn|chargeback|refund/.test(s)) return 'cancelado';
    // "Completo" é como a Logzz chama o pedido entregue e pago.
    if (/\bentregue\b|\bentregado\b|entrega (realizada|efetuada|concluida|feita)|\bdelivered\b|\bconcluid|\bfinalizad|\bcomplet(o|a|e|ed)?\b/.test(s)) return 'entregue';
    // Em andamento: "Em aberto", "A enviar", "Enviando", "Enviado", "A reagendar", "Em rota"...
    if (/agendad|reagend|atrasad|\baberto\b|envi(ar|and|ad)|em rota|a caminho|saiu|separa|confirmad|aprovad|colet|despach|transito|transit|expedid|postad|scheduled|shipped|approved|confirmed|delayed/.test(s)) return 'lancado';
    return null;
}

/** Situações que pedem atenção do dono mas não mudam o pedido no CRM. */
export function attentionNote(raw: unknown): string | null {
    if (/estoque insuficiente|sem estoque/.test(norm(raw))) {
        return 'A Logzz avisou que falta estoque para este pedido. Nada mudou no CRM; confira na Logzz.';
    }
    return null;
}

type Json = unknown;

const STATUS_KEYS = ['status', 'situacao', 'status name', 'statusname', 'order status', 'delivery status', 'status entrega', 'status pedido', 'event', 'evento', 'event name'];
const PHONE_KEYS = ['phone', 'telefone', 'celular', 'whatsapp', 'client phone', 'customer phone', 'phone number', 'fone', 'tel', 'mobile', 'cellphone'];
const ORDER_ID_KEYS = ['order id', 'pedido id', 'id pedido', 'order code', 'codigo pedido', 'order number', 'numero pedido', 'sale id', 'venda id', 'id venda', 'codigo', 'code', 'hash'];
const ORDER_PARENTS = ['order', 'pedido', 'sale', 'venda', 'data'];
const CUSTOMER_PARENTS = ['client', 'cliente', 'customer', 'comprador', 'buyer', 'destinatario', 'recipient', 'consumer', 'lead'];

/** Último pedaço do nome do campo ("client[phone]" → "phone", "customer.phone" → "phone"). */
function keyName(k: string): string {
    const parts = k.split(/[[\].]+/).filter(Boolean);
    // "clientPhone" → "client phone"
    return norm((parts[parts.length - 1] || k).replace(/([a-z0-9])([A-Z])/g, '$1 $2'));
}

interface Found { key: string; parent: string; value: Json; depth: number }

function walk(node: Json, parent: string, depth: number, out: Found[]) {
    if (depth > 5 || node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
        node.slice(0, 20).forEach(item => walk(item, parent, depth + 1, out));
        return;
    }
    for (const [k, v] of Object.entries(node as Record<string, Json>)) {
        const name = keyName(k);
        out.push({ key: name, parent, value: v, depth });
        if (v && typeof v === 'object') walk(v, name, depth + 1, out);
    }
}

/** Texto de um valor simples, ou do nome/rótulo de um objeto ({ name: 'Entregue' }). */
function asText(v: Json): string | null {
    if (typeof v === 'string') return v.trim() || null;
    if (typeof v === 'number') return String(v);
    if (v && typeof v === 'object' && !Array.isArray(v)) {
        const o = v as Record<string, Json>;
        for (const k of ['name', 'label', 'nome', 'descricao', 'description', 'title', 'status']) {
            if (typeof o[k] === 'string' && (o[k] as string).trim()) return (o[k] as string).trim();
        }
    }
    return null;
}

function pick(found: Found[], keys: string[], accept: (v: Json) => string | null, parents?: string[]): string | null {
    for (const key of keys) {
        const hits = found
            .filter(f => f.key === key && (!parents || f.depth === 0 || parents.includes(f.parent)))
            .sort((a, b) => a.depth - b.depth);
        for (const h of hits) {
            const v = accept(h.value);
            if (v) return v;
        }
    }
    return null;
}

export interface LogzzFields { statusRaw: string | null; phone: string | null; logzzOrderId: string | null }

export function extractLogzzFields(payload: Json): LogzzFields {
    const found: Found[] = [];
    walk(payload, '', 0, found);
    // Situação escrita por extenso vale mais que um código numérico.
    const statusRaw = pick(found, STATUS_KEYS, v => {
        const t = asText(v);
        return t && !/^\d+$/.test(t) ? t : null;
    }) || pick(found, STATUS_KEYS, asText);
    const phoneText = (v: Json) => {
        const t = asText(v);
        return t && t.replace(/\D/g, '').length >= 10 ? t : null;
    };
    // Telefone da cliente primeiro (não o do produtor ou do afiliado).
    const phone = pick(found, PHONE_KEYS, phoneText, CUSTOMER_PARENTS) || pick(found, PHONE_KEYS, phoneText);
    const idText = (v: Json) => {
        const t = asText(v);
        return t && t.length <= 80 ? t : null;
    };
    const logzzOrderId = pick(found, ORDER_ID_KEYS, idText) || pick(found, ['id'], idText, ORDER_PARENTS);
    return { statusRaw: statusRaw ? statusRaw.slice(0, 120) : null, phone, logzzOrderId };
}

/**
 * Chave para comparar telefones: DDD + 8 últimos dígitos. Assim
 * "+55 (11) 99999-8888", "11999998888" e "551199998888" (sem o 9) batem.
 */
export function phoneKey(raw: string | null | undefined): string | null {
    let d = String(raw || '').replace(/\D/g, '').replace(/^0+/, '');
    if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
    if (d.length < 10) return null;
    return d.slice(0, 2) + d.slice(-8);
}

/** DDD + 4 últimos dígitos, para o dono conferir sem expor o número todo. */
export function phoneTail(raw: string | null | undefined): string | null {
    const k = phoneKey(raw);
    return k ? `(${k.slice(0, 2)}) ****-${k.slice(-4)}` : null;
}

const FINAL: OrderStatus[] = ['entregue', 'frustrado', 'cancelado'];

/** Nova tentativa de entrega (agendado, reagendado, reenviado): traz um frustrado de volta. */
export function isRetry(raw: unknown): boolean {
    return /agendad|reenvi/.test(norm(raw));
}

/**
 * Pode trocar a situação? A Logzz manda a palavra final; avisos atrasados
 * não desfazem uma entrega. "Lançado" só entra a partir de "a lançar" ou de
 * um frustrado que foi reagendado (um "Atrasado" não tira o frustrado).
 */
export function shouldApply(current: string, next: OrderStatus | null, raw?: unknown): boolean {
    if (!next || current === next) return false;
    if (FINAL.includes(next)) return true;
    if (next === 'lancado') return current === 'lancar' || (current === 'frustrado' && isRetry(raw));
    return false;
}

/**
 * Pedido secundário da Logzz (ligado a um pedido principal)? Devolve o número
 * do principal, '?' se a Logzz não mandar o número, ou null se for principal.
 */
export function secondaryOf(payload: Json): string | null {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    const o = payload as Record<string, Json>;
    const main = asText(o.main_order_number);
    if (main) return main;
    const flag = o.second_order;
    return flag === true || flag === 1 || /^(true|1|sim)$/i.test(String(flag ?? '')) ? '?' : null;
}

export interface OrderLite { id: string; status: string; customer_phone: string | null; created_at: string; logzz_order_id: string | null }

/**
 * Acha o pedido do CRM: primeiro pelo número do pedido da Logzz (se já foi
 * ligado antes), depois pelo telefone. Entre vários da mesma cliente, prefere
 * o que ainda está em andamento e o mais novo; nunca pega um pedido que já
 * está ligado a outro pedido da Logzz.
 */
export function pickOrder(orders: OrderLite[], fields: Pick<LogzzFields, 'phone' | 'logzzOrderId'>): OrderLite | null {
    if (fields.logzzOrderId) {
        const byId = orders.find(o => o.logzz_order_id === fields.logzzOrderId);
        if (byId) return byId;
    }
    const key = phoneKey(fields.phone);
    if (!key) return null;
    const open = (s: string) => (s === 'lancar' || s === 'lancado' ? 0 : 1);
    const candidates = orders
        .filter(o => phoneKey(o.customer_phone) === key)
        .filter(o => !o.logzz_order_id || !fields.logzzOrderId || o.logzz_order_id === fields.logzzOrderId)
        .sort((a, b) => open(a.status) - open(b.status) || b.created_at.localeCompare(a.created_at));
    return candidates[0] || null;
}

/** Corpo do aviso: JSON, formulário (a=b&c=d) ou texto puro. */
export function parseBody(raw: string): Json {
    const text = raw.trim();
    if (!text) return {};
    try {
        return JSON.parse(text);
    } catch { /* não é JSON */ }
    if (/^[^=&\s]+=[^&]*(&[^=&\s]+=[^&]*)*$/.test(text)) {
        return Object.fromEntries(new URLSearchParams(text));
    }
    return { texto: text.slice(0, 5000) };
}

/** "2026-12-13 23:00:45", "2026-12-13" ou "13/12/2026" → "2026-12-13". Data impossível → null. */
export function toIsoDay(v: unknown): string | null {
    if (typeof v !== 'string') return null;
    const s = v.trim();
    let y: string, m: string, d: string;
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    // Dia/mês/ano com barra, ponto ou traço (a Logzz manda "16.12.2026").
    const br = s.match(/^(\d{2})[/.-](\d{2})[/.-](\d{4})/);
    if (iso) [, y, m, d] = iso;
    else if (br) [, d, m, y] = br;
    else return null;
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    if (Number(y) < 2020 || Number(y) > 2100 || date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) return null;
    return `${y}-${m}-${d}`;
}

/** Data da entrega no aviso da Logzz (campo date_delivery, já no horário de Brasília). */
export function parseDeliveryDate(payload: Json): string | null {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    const p = payload as Record<string, unknown>;
    for (const key of ['date_delivery', 'delivery_date', 'dateDelivery', 'deliveryDate', 'date_delivery_day', 'data_entrega']) {
        const day = toIsoDay(p[key]);
        if (day) return day;
    }
    return null;
}

/** "179,99", "1.234,50", "179.99" ou 179.99 → número. Vazio ou inválido → null. */
export function brMoney(v: unknown): number | null {
    if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
    if (typeof v !== 'string') return null;
    let s = v.replace(/[^\d.,]/g, '');
    if (!s) return null;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

export interface LogzzOrderInfo {
    customerName: string | null;
    productName: string | null;
    variation: string | null;
    quantity: number;
    totalPrice: number | null;
}

const text = (v: unknown, max = 200): string | null => {
    if (typeof v !== 'string' && typeof v !== 'number') return null;
    const t = String(v).replace(/\s+/g, ' ').trim();
    return t ? t.slice(0, max) : null;
};

/**
 * Dados do pedido no aviso da Logzz, para criar no CRM o pedido que foi lançado
 * direto lá (sem passar pela IA). Ex.: produto "Macaquinho Modelador DivaSlim",
 * variações "G-Preto, G-Bege", quantidade 2, valor 179,99.
 */
export function extractLogzzOrderInfo(payload: Json): LogzzOrderInfo {
    const p = (payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}) as Record<string, unknown>;
    const products = (p.products && typeof p.products === 'object' ? p.products : {}) as Record<string, unknown>;
    const main = (products.main && typeof products.main === 'object' ? products.main : {}) as Record<string, unknown>;
    const productName = text(main.product_name) || text(p.product_name) || text(p.produto);
    const variations = Array.isArray(main.variations) ? (main.variations as Record<string, unknown>[]) : [];
    const variation = variations
        .map(v => {
            let name = text(v?.product_name, 120);
            if (!name) return null;
            if (productName && name.toLowerCase().startsWith(productName.toLowerCase())) name = name.slice(productName.length).replace(/^[\s\-–—:]+/, '');
            const q = Number(v?.quantity) || 1;
            return name ? `${q > 1 ? `${q}x ` : ''}${name}` : null;
        })
        .filter(Boolean)
        .join(', ') || null;
    const quantity = Math.max(1, Math.min(999, Math.round(Number(p.order_quantity ?? main.quantity) || 1)));
    return {
        customerName: text(p.client_name, 120),
        productName,
        variation: variation ? variation.slice(0, 200) : null,
        quantity,
        totalPrice: brMoney(p.order_final_price) ?? brMoney(main.sale_price),
    };
}

export interface LogzzMoney {
    /** Quanto o dono da conta recebe por este pedido (campo "commission" da Logzz). */
    commission: number | null;
    /** Entrega + manuseio. */
    logisticFee: number | null;
    /** Antifraude + transação. */
    financialFee: number | null;
}

/** Valores do pedido no aviso da Logzz: comissão (o que você recebe) e taxas. */
export function extractLogzzMoney(payload: Json): LogzzMoney {
    const p = (payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}) as Record<string, unknown>;
    const total = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? brMoney((v as Record<string, unknown>).total) : brMoney(v));
    return {
        commission: brMoney(p.commission),
        logisticFee: total(p.logistic_fees),
        financialFee: total(p.financial_fees),
    };
}
