/**
 * Qual jeito de vender vale nesta conversa (funções puras, testáveis).
 */
import { SALE_MODES, type SaleMode } from '@/services/whatsapp/product-sheet';

/**
 * 1) A ficha do produto da campanha, quando existe, manda.
 * 2) Sem ficha, vale a resposta da conta em "Como você vende?".
 * 3) Sem resposta, continua como sempre foi: paga na entrega.
 */
export function resolveSaleMode(
    sheet: { productId: string | null; saleMode: SaleMode },
    accountType: string | null | undefined,
): SaleMode {
    if (sheet.productId) return sheet.saleMode;
    return SALE_MODES.find(m => m === accountType) ?? 'entrega';
}

/** "Do meu jeito": o dono cita CEP no que escreveu? Só aí o sistema ajuda com o CEP. */
export function scriptAsksCep(...texts: (string | null | undefined)[]): boolean {
    return texts.some(t => /\bcep\b/i.test(t || ''));
}
