/**
 * Páginas de venda sob encomenda — regras puras (sem banco, sem rede), testáveis com Vitest.
 * O cliente pede no CRM e paga com o saldo de créditos; o dono recebe o aviso; a página é
 * criada e publicada em compramix.online/<endereço>.
 */

/** Preço da página pronta, no ar. */
export const PAGE_PRICE_REAIS = 100;
/** Preço de cada ajuste pedido depois da entrega. */
export const ADJUST_PRICE_REAIS = 20;
/** Prazo de entrega informado ao cliente. */
export const DELIVERY_DAYS = 4;
/** Domínio onde as páginas dos clientes ficam no ar (separado do CRM). */
export const PAGES_DOMAIN = 'compramix.online';

export type PageOrderStatus = 'aguardando_pagamento' | 'na_fila' | 'em_producao' | 'pronta' | 'cancelado';
export type PageOrderKind = 'pagina' | 'ajuste';

export const STATUS_LABEL: Record<PageOrderStatus, string> = {
    aguardando_pagamento: 'Aguardando pagamento',
    na_fila: 'Na fila',
    em_producao: 'Em produção',
    pronta: 'Pronta e no ar',
    cancelado: 'Cancelado',
};

/** Endereços que não podem ser usados (rotas da própria página e palavras reservadas). */
const RESERVED_SLUGS = new Set(['api', 'admin', 'login', 'dashboard', 'p', 'www', 'whatsapp', 'comprar', 'static', 'assets', '_next']);

/** "Body Modelador Diva!" → "body-modelador-diva". */
export function slugify(text: string): string {
    return (text || '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60)
        .replace(/-+$/g, '');
}

export function validSlug(slug: string): boolean {
    return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length >= 3 && slug.length <= 60 && !RESERVED_SLUGS.has(slug);
}

/** Só dígitos; aceita número com ou sem 55. Devolve null se não parece celular do Brasil. */
export function normalizeWhatsapp(input: string | null | undefined): string | null {
    let d = (input || '').replace(/\D/g, '');
    if (d.length === 10 || d.length === 11) d = '55' + d;
    if (!/^55\d{10,11}$/.test(d)) return null;
    return d;
}

function cleanText(v: unknown, max: number): string {
    return typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '';
}

function validHttpsUrl(v: string): boolean {
    try {
        const u = new URL(v);
        return u.protocol === 'https:';
    } catch {
        return false;
    }
}

export interface PageOrderInput {
    productId?: string | null;
    productName?: unknown;
    description?: unknown;
    highlights?: unknown;
    style?: unknown;
    ctaType?: unknown;
    whatsapp?: unknown;
    checkoutUrl?: unknown;
    desiredSlug?: unknown;
    photos?: unknown;
}

export interface CleanPageOrder {
    product_id: string | null;
    product_name: string;
    description: string;
    highlights: string;
    style: string;
    cta_type: 'whatsapp' | 'link';
    whatsapp: string | null;
    checkout_url: string | null;
    desired_slug: string;
    photos: string[];
}

/** Fotos aceitas: só as que o próprio cliente subiu para a pasta dele em page-assets. */
export function ownPhotoUrls(photos: unknown, userId: string, max = 12): string[] {
    if (!Array.isArray(photos)) return [];
    const marker = `/storage/v1/object/public/page-assets/${userId}/`;
    return photos.filter((p): p is string => typeof p === 'string' && validHttpsUrl(p) && p.includes(marker)).slice(0, max);
}

/** Confere o pedido de página. Devolve os dados limpos ou a lista de problemas (em português simples). */
export function validatePageOrder(input: PageOrderInput, userId: string): { ok: true; order: CleanPageOrder } | { ok: false; errors: string[] } {
    const errors: string[] = [];
    const product_name = cleanText(input.productName, 120);
    const description = cleanText(input.description, 4000);
    const highlights = cleanText(input.highlights, 3000);
    const style = cleanText(input.style, 1500);
    const cta_type = input.ctaType === 'link' ? 'link' : 'whatsapp';
    const whatsapp = cta_type === 'whatsapp' ? normalizeWhatsapp(cleanText(input.whatsapp, 30)) : null;
    const checkoutRaw = cleanText(input.checkoutUrl, 500);
    const checkout_url = cta_type === 'link' && validHttpsUrl(checkoutRaw) ? checkoutRaw : null;
    const desired_slug = slugify(cleanText(input.desiredSlug, 80) || product_name);
    const productId = typeof input.productId === 'string' && /^[0-9a-f-]{36}$/i.test(input.productId) ? input.productId : null;

    if (product_name.length < 2) errors.push('Escreva o nome do produto.');
    if (description.length < 20) errors.push('Conte um pouco mais sobre o produto (pelo menos uma frase).');
    if (cta_type === 'whatsapp' && !whatsapp) errors.push('Coloque o número de WhatsApp com DDD.');
    if (cta_type === 'link' && !checkout_url) errors.push('Coloque o link de pagamento (começando com https://).');
    if (!validSlug(desired_slug)) errors.push('Escolha outro endereço para a página (só letras, números e traço).');

    if (errors.length) return { ok: false, errors };
    return {
        ok: true,
        order: { product_id: productId, product_name, description, highlights, style, cta_type, whatsapp, checkout_url, desired_slug, photos: ownPhotoUrls(input.photos, userId) },
    };
}

export function pageUrl(slug: string): string {
    return `https://${PAGES_DOMAIN}/${slug}`;
}

/** Mensagem pronta do botão de WhatsApp: a IA vendedora reconhece o produto por ela. */
export function defaultWhatsappMessage(productName: string): string {
    return `Olá! Quero saber mais sobre ${productName}`;
}

export function whatsappLink(number: string, message?: string | null): string {
    const base = `https://wa.me/${number.replace(/\D/g, '')}`;
    return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

/** O pedido chegou pelo domínio das páginas? (o CRM nunca abre nesse domínio) */
export function isPagesHost(host: string | null | undefined): boolean {
    const h = (host || '').toLowerCase().split(':')[0];
    return h === PAGES_DOMAIN || h === `www.${PAGES_DOMAIN}`;
}

const brl = (reais: number) => `R$ ${reais.toFixed(2).replace('.', ',')}`;

/** Aviso no WhatsApp do dono quando um pedido é pago. */
export function adminPaidMessage(o: { kind: PageOrderKind; product_name: string; desired_slug: string | null; price_micros: number; highlights: string | null }, customer: { name: string | null; email: string | null }): string {
    const title = o.kind === 'ajuste' ? '🛠️ *Ajuste de página pago*' : '🧾 *Pedido de página de venda pago*';
    return [
        title, '',
        `👤 ${customer.name || 'Cliente'}${customer.email ? ` (${customer.email})` : ''}`,
        `📦 ${o.product_name}`,
        o.desired_slug ? `🔗 ${PAGES_DOMAIN}/${o.desired_slug}` : null,
        `💰 ${brl(o.price_micros / 1_000_000)}`,
        o.kind === 'ajuste' && o.highlights ? `✏️ ${o.highlights.slice(0, 300)}` : null,
        '',
        o.kind === 'ajuste' ? 'Abra o Painel Admin › Páginas de venda para ver o pedido.' : `Prazo combinado com o cliente: até ${DELIVERY_DAYS} dias. Veja em Painel Admin › Páginas de venda.`,
    ].filter(l => l !== null).join('\n');
}

/** Mudanças de situação que o administrador pode fazer. */
export function canMoveStatus(from: PageOrderStatus, to: PageOrderStatus): boolean {
    const allowed: Record<PageOrderStatus, PageOrderStatus[]> = {
        aguardando_pagamento: ['cancelado'],
        na_fila: ['em_producao', 'pronta', 'cancelado'],
        em_producao: ['na_fila', 'pronta', 'cancelado'],
        pronta: ['em_producao'],
        cancelado: [],
    };
    return allowed[from]?.includes(to) ?? false;
}
