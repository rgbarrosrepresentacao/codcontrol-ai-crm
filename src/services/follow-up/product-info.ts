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
        const each = qty > 1 ? ` (fica ${formatBRL(Math.round((total / qty) * 100) / 100)} cada)` : '';
        lines.push(`Oferta: ${label} — ${formatBRL(total)}${each}`);
    }

    if (p.delivery_time?.trim()) lines.push(`Prazo de entrega: ${p.delivery_time.trim()}`);
    lines.push(saleModeOf(p) === 'link'
        ? 'Pagamento: pelo link de pagamento.'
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
