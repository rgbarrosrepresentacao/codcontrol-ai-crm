/**
 * Lembrete de Pix/boleto não pago (número oficial): texto do modelo da Meta,
 * escolha do link de pagamento e prazos. Funções puras, para testar sem banco.
 */
import { companyForTemplate, firstName, oneLine } from '@/services/delivery/notice-text';
import { checkoutLinks, type Offer } from '@/services/whatsapp/product-sheet';

export const REMINDER_TEMPLATE = 'lembrete_pagamento_pendente';
export const REMINDER_LANGUAGE = 'pt_BR';

/** Quanto tempo depois de gerar o Pix o lembrete sai (minutos). */
export const DELAY_OPTIONS = [15, 30, 60, 180] as const;
export type ReminderDelay = (typeof DELAY_OPTIONS)[number];
export const DEFAULT_DELAY: ReminderDelay = 30;
export const DELAY_LABEL: Record<ReminderDelay, string> = {
    15: '15 minutos depois',
    30: '30 minutos depois',
    60: '1 hora depois',
    180: '3 horas depois',
};

/** Sem link conhecido, o texto aponta para o da própria compra. */
const NO_LINK_TEXT = 'o link da sua compra';

/** Dados de exemplo que a Meta pede para aprovar o modelo (e que a tela mostra). */
export const REMINDER_EXAMPLE = ['Maria', 'Curso de Confeitaria', 'R$ 97,00', 'https://pay.exemplo.com.br/curso'];

/** Texto do modelo, com {{1}}, {{2}}... no lugar dos dados. O nome da empresa vai fixo. */
export function reminderBody(company: string | null | undefined): string {
    return `Olá, {{1}}! Aqui é da ${companyForTemplate(company)}. 😊 Seu pedido de {{2}} ({{3}}) ainda está sem o pagamento confirmado. Para concluir, acesse {{4}} e finalize. Se o Pix ou boleto já venceu, é só gerar outro lá. Se você já pagou, pode desconsiderar. Qualquer dúvida, é só responder esta mensagem.`;
}

export interface ReminderData {
    nome: string | null;
    produto: string | null;
    /** Valor já escrito ("R$ 97,00"). */
    valor: string | null;
    link: string | null;
}

/** Dados na ordem dos {{n}} do modelo. Nunca vazios (a Meta recusa). */
export function reminderParams(d: ReminderData): string[] {
    return [
        oneLine(firstName(d.nome)) || 'cliente',
        oneLine(d.produto) || 'produto',
        oneLine(d.valor, 30) || 'valor da compra',
        oneLine(d.link, 500) || NO_LINK_TEXT,
    ];
}

export interface PayProduct {
    name: string | null;
    checkout_url?: string | null;
    offers?: Offer[] | null;
    regular_price?: number | string | null;
    promo_price?: number | string | null;
}

const fold = (s: string | null | undefined) =>
    String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const sameMoney = (a: unknown, b: number | null) => b !== null && a !== null && a !== undefined && Math.abs(Number(a) - b) < 0.005;

/**
 * Link de pagamento para o produto que a plataforma informou. Só devolve quando
 * dá para ter certeza: o nome bate com um produto, ou há um único produto com
 * link e o valor é o dele. Senão, null (melhor sem link do que o link errado).
 */
export function pickPayLink(products: PayProduct[], productName: string | null, amount: number | null): string | null {
    const withLink = products.filter(p => checkoutLinks(p as { checkout_url: string | null; offers: Offer[] | null }).length > 0);
    if (!withLink.length) return null;
    const target = fold(productName);
    let match: PayProduct | null = null;
    if (target) {
        const exact = withLink.filter(p => fold(p.name) === target);
        const close = withLink.filter(p => { const n = fold(p.name); return !!n && (n.includes(target) || target.includes(n)); });
        match = exact.length === 1 ? exact[0] : close.length === 1 ? close[0] : null;
    }
    if (!match && withLink.length === 1) {
        const only = withLink[0];
        const prices = [only.regular_price, only.promo_price, ...(only.offers || []).map(o => o?.price)];
        if (prices.some(v => sameMoney(v, amount))) match = only;
    }
    if (!match) return null;
    const offer = (match.offers || []).find(o => !!o?.link && sameMoney(o.price, amount));
    if (offer?.link) return offer.link.trim();
    return (match.checkout_url || '').trim() || checkoutLinks(match as { checkout_url: string | null; offers: Offer[] | null })[0] || null;
}

/** Número de teste das plataformas (999999999, 00000000, 12345678): não manda nada. */
export function looksFakePhone(phone: string | null | undefined): boolean {
    const d = String(phone || '').replace(/\D/g, '');
    if (d.length < 8) return false;
    const last = d.slice(-8);
    return /^(\d)\1{7}$/.test(last) || last === '12345678' || last === '87654321';
}
