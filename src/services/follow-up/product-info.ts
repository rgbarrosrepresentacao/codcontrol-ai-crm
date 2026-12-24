import { formatBRL, isPromoActive, isSheetActive, saleModeOf, type Product } from '@/services/whatsapp/product-sheet';

/**
 * O que o lembrete precisa saber do produto da conversa: preço, kits (com o valor de cada
 * peça), prazo, forma de pagamento e a condição especial (só quando a ficha tem uma).
 * Sem isso o lembrete só consegue repetir a última pergunta.
 */
export function followupProductInfo(p: Product | null | undefined, now: Date = new Date()): string {
    if (!p || !isSheetActive(p)) return '';
    const lines: string[] = [`Produto: ${p.name}`];

    const regular = formatBRL(p.regular_price);
    const promoOn = isPromoActive(p, now) ? formatBRL(p.promo_price) : null;
    const price = regular || promoOn;
    if (price) lines.push(`Preço de 1 unidade: ${price}`);

    for (const o of p.offers || []) {
        const label = (o?.label || '').trim();
        const total = Number(o?.price);
        if (!label || !Number.isFinite(total) || total <= 0) continue;
        const qty = Number(label.match(/\d+/)?.[0]);
        lines.push(`Oferta: ${label} — total ${formatBRL(total)}${qty > 1 ? kitEachNote(total, qty) : ''}`);
    }

    if (p.delivery_time?.trim()) lines.push(`Prazo de entrega: ${p.delivery_time.trim()}`);
    const mode = saleModeOf(p);
    lines.push(mode === 'link'
        ? 'Pagamento: pelo link de pagamento.'
        : mode === 'orcamento'
            ? 'Atendimento por orçamento: a equipe passa o preço certinho. Não fale de pagamento na entrega.'
            : mode === 'livre'
                ? ownWayNote(p.payment_terms)
                : 'Pagamento: só quando receber, direto ao entregador. Frete grátis.');

    if (regular && promoOn) {
        if (p.promo_rule === 'anunciada') {
            lines.push(`Promoção em vigor: ${promoOn} (de ${regular}). Pode lembrar dela.`);
        } else {
            lines.push(`Condição especial: ${promoOn} por 1 unidade. Ofereça SOMENTE se a cliente parou de responder depois de achar caro, pedir desconto ou dizer que não tem dinheiro; aí ofereça como condição especial da loja, sem inventar prazo. Nunca ofereça menos que ${promoOn}.`);
        }
    } else {
        lines.push('Desconto: não existe. Não ofereça desconto.');
    }
    return lines.join('\n');
}

/** "Do meu jeito": o lembrete não pode inventar "paga ao entregador" nem pedir CEP. */
export function ownWayNote(paymentTerms?: string | null): string {
    const payment = paymentTerms?.trim().replace(/[.!;]+$/, '');
    return `Esta loja vende do próprio jeito (entrega e pagamento como o dono escreveu${payment ? `: ${payment}` : ' no Prompt Base do Atendente'}). Não fale em pagar ao entregador nem em frete grátis se o dono não escreveu, e não peça CEP no lembrete.`;
}

/**
 * Valor de cada peça no kit, sempre junto do total: "menos de R$ 90 cada".
 * Sozinho, "R$ 90 cada" fez cliente achar que o kit custava R$ 90.
 */
export function kitEachNote(total: number, qty: number): string {
    const cents = Math.round(total * 100);
    const text = cents % (qty * 100) === 0
        ? `R$ ${cents / qty / 100} cada`
        : `menos de R$ ${Math.ceil(cents / qty / 100)} cada`;
    return ` (sai ${text}; diga sempre o total do kit antes, nunca só o valor de cada)`;
}
