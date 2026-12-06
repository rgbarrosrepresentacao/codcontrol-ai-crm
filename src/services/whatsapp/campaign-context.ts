/**
 * Decide qual produto (campanha) vale para a mensagem atual e se ele deve ficar
 * guardado no contato (contacts.active_campaign_id).
 *
 * Por quê: a detecção roda a cada mensagem. Quando a cliente escreve "tem
 * promoção?" ou "sim" (sem citar o produto), a detecção não acha nada; se o
 * produto não estiver guardado no contato, a IA perde a ficha no meio da
 * conversa (sem preço promocional, tamanhos, cores e cidades de entrega).
 */

/** A partir daqui a detecção é tratada como certeza e pode trocar o produto do contato. */
export const CONFIRMED_SCORE = 85;
/** A partir daqui é uma sugestão: vale para a mensagem e é guardada se o contato ainda não tiver produto. */
export const SUGGESTED_SCORE = 60;

export type CampaignDecisionReason =
    | 'confirmada'  // detecção com certeza alta
    | 'guardada'    // sugestão para um contato que ainda não tinha produto
    | 'temporaria'  // sugestão de OUTRO produto: vale só nesta mensagem
    | 'mantida'     // continua o produto que já estava no contato
    | 'unica'       // a loja só tem um produto ativo
    | 'nenhuma';

export interface CampaignDecision {
    campaignId: string | null;
    /** Gravar campaignId em contacts.active_campaign_id. */
    save: boolean;
    reason: CampaignDecisionReason;
}

export function chooseCampaign(input: {
    /** Produto já guardado no contato. */
    current: string | null;
    /** Produto que a detecção achou nesta mensagem. */
    detectedId: string | null;
    score: number;
    /** Id da única campanha ativa da loja (null se houver zero ou mais de uma). */
    singleActiveId: string | null;
}): CampaignDecision {
    const { current, detectedId, score, singleActiveId } = input;

    if (detectedId && score >= CONFIRMED_SCORE) {
        return { campaignId: detectedId, save: detectedId !== current, reason: 'confirmada' };
    }
    if (detectedId && score >= SUGGESTED_SCORE) {
        if (!current) return { campaignId: detectedId, save: true, reason: 'guardada' };
        if (detectedId === current) return { campaignId: current, save: false, reason: 'mantida' };
        return { campaignId: detectedId, save: false, reason: 'temporaria' };
    }
    if (current) return { campaignId: current, save: false, reason: 'mantida' };
    if (singleActiveId) return { campaignId: singleActiveId, save: true, reason: 'unica' };
    return { campaignId: null, save: false, reason: 'nenhuma' };
}
