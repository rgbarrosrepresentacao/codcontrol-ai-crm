import { describe, it, expect } from 'vitest';
import { chooseCampaign } from './campaign-context';

const A = 'campanha-a';
const B = 'campanha-b';

describe('qual produto vale na mensagem', () => {
    it('primeira mensagem com sugestão (80%) fica guardada no contato', () => {
        expect(chooseCampaign({ current: null, detectedId: A, score: 80, singleActiveId: null }))
            .toEqual({ campaignId: A, save: true, reason: 'guardada' });
    });

    it('"tem promoção?" sem citar o produto mantém o produto guardado (bug do teste de 06/12)', () => {
        expect(chooseCampaign({ current: A, detectedId: null, score: 0, singleActiveId: null }))
            .toEqual({ campaignId: A, save: false, reason: 'mantida' });
    });

    it('certeza alta troca de produto e guarda', () => {
        expect(chooseCampaign({ current: A, detectedId: B, score: 95, singleActiveId: null }))
            .toEqual({ campaignId: B, save: true, reason: 'confirmada' });
    });

    it('certeza alta do mesmo produto não regrava', () => {
        expect(chooseCampaign({ current: A, detectedId: A, score: 100, singleActiveId: null }).save).toBe(false);
    });

    it('sugestão de outro produto vale só nesta mensagem (não mistura produtos)', () => {
        expect(chooseCampaign({ current: A, detectedId: B, score: 70, singleActiveId: null }))
            .toEqual({ campaignId: B, save: false, reason: 'temporaria' });
    });

    it('loja com um produto só: usa e guarda mesmo sem a cliente citar', () => {
        expect(chooseCampaign({ current: null, detectedId: null, score: 10, singleActiveId: A }))
            .toEqual({ campaignId: A, save: true, reason: 'unica' });
    });

    it('detecção fraca não vale nada', () => {
        expect(chooseCampaign({ current: null, detectedId: B, score: 40, singleActiveId: null }))
            .toEqual({ campaignId: null, save: false, reason: 'nenhuma' });
    });
});
