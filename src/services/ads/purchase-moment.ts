/**
 * Quando o CRM avisa a Meta de uma venda (Etapa 2 do "Sócio do COD").
 * - 'entrega' (padrão): pedido com pagamento na entrega só avisa quando vira "Entregue".
 *   Assim a Meta aprende com quem recebe e paga, não com quem frustra.
 * - 'pedido': avisa na hora em que a IA fecha o pedido (o jeito antigo).
 * Venda por link (pago) e venda fechada à mão no chat avisam sempre na hora:
 * o dinheiro já entrou. Função pura, para testar.
 */
export type PurchaseMoment = 'pedido' | 'entrega';
/** De onde vem o aviso. */
export type PurchaseTrigger = 'pedido' | 'entrega' | 'pago' | 'manual';

export const DEFAULT_PURCHASE_MOMENT: PurchaseMoment = 'entrega';

export function normalizePurchaseMoment(v: unknown): PurchaseMoment {
    return v === 'pedido' ? 'pedido' : 'entrega';
}

export function purchaseAllowed(trigger: PurchaseTrigger, moment: PurchaseMoment): boolean {
    if (trigger === 'pago' || trigger === 'manual') return true;
    return trigger === moment;
}
