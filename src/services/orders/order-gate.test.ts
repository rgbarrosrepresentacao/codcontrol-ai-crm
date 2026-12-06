import { describe, it, expect } from 'vitest';
import {
    hasRecentOrderSummary, claimsOrderConfirmed, addressMismatchWarning, formatOrderMismatchAlert,
    ORDER_SUMMARY_MARKER,
} from './order-data';
import { splitIntoBubbles } from '@/services/whatsapp/rules';
import { buildCepContext, type CepAddress } from '@/services/logistics/coverage';

// Conversa real do teste de 06/12 (02:03–02:04): o resumo saiu em um balão e a
// pergunta em outro; a trava só olhava o último balão e o pedido não foi gravado.
const historicoDoTeste = [
    { role: 'user', content: 'Centro enfrente a igreja' },
    { role: 'assistant', content: 'Ótimo, Rafael! Então, só para confirmar: você escolheu o Body Modelador DivaSlim, tamanho G, cor preto, e o endereço é:' },
    { role: 'assistant', content: '- Rua: N12 Avenida dos Olandeses\n- Bairro: Centro\n- Ponto de referência: Em frente à igreja' },
    { role: 'assistant', content: '📋 *Resumo do pedido*\n- Produto: Body Modelador DivaSlim (G, preto)\n- Valor: R$ 139,99' },
    { role: 'assistant', content: 'Está tudo certinho? Posso confirmar seu pedido?' },
    { role: 'user', content: 'Sim' },
];

describe('quando a trava do pedido roda', () => {
    it('acha o resumo mesmo quando ele não é o último balão da IA (bug do teste de 06/12)', () => {
        expect(hasRecentOrderSummary(historicoDoTeste)).toBe(true);
    });

    it('acha o resumo mesmo se a cliente perguntou algo antes de dizer sim', () => {
        const comPergunta = [
            ...historicoDoTeste.slice(0, 5),
            { role: 'user', content: 'Qual o prazo?' },
            { role: 'assistant', content: 'Chega em 1 a 2 dias! Posso confirmar?' },
            { role: 'user', content: 'Pode' },
        ];
        expect(hasRecentOrderSummary(comPergunta)).toBe(true);
    });

    it('sem resumo recente não roda (economiza chamada)', () => {
        expect(hasRecentOrderSummary([{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'Olá!' }])).toBe(false);
        const antigo = [{ role: 'assistant', content: '📋 *Resumo do pedido*' }, ...Array.from({ length: 25 }, () => ({ role: 'user', content: 'x' }))];
        expect(hasRecentOrderSummary(antigo)).toBe(false);
    });

    it('resumo escrito pela cliente não conta', () => {
        expect(hasRecentOrderSummary([{ role: 'user', content: 'cadê o resumo do pedido?' }])).toBe(false);
    });
});

describe('a IA disse que o pedido está confirmado?', () => {
    it('reconhece as formas comuns', () => {
        expect(claimsOrderConfirmed('Obrigada, Rafael! Seu pedido foi confirmado! 🎉')).toBe(true);
        expect(claimsOrderConfirmed('Pedido confirmado ✅')).toBe(true);
        expect(claimsOrderConfirmed('Prontinho, seu pedido está registrado.')).toBe(true);
        expect(claimsOrderConfirmed('Seu pedido já foi anotado!')).toBe(true);
    });
    it('não confunde com a pergunta do resumo', () => {
        expect(claimsOrderConfirmed('Está tudo certinho? Posso confirmar seu pedido?')).toBe(false);
        expect(claimsOrderConfirmed('Quer que eu confirme o pedido?')).toBe(false);
        expect(claimsOrderConfirmed(null)).toBe(false);
    });
});

describe('o resumo vai num balão só', () => {
    it('junta o resumo e a pergunta final', () => {
        const reply = 'Perfeito, Rafael!\n\n📋 *Resumo do pedido*\n• Produto: Body (G, preto)\n\nEstá tudo certinho? Posso confirmar seu pedido?';
        expect(splitIntoBubbles(reply, ORDER_SUMMARY_MARKER)).toEqual([
            'Perfeito, Rafael!',
            '📋 *Resumo do pedido*\n• Produto: Body (G, preto)\n\nEstá tudo certinho? Posso confirmar seu pedido?',
        ]);
    });
    it('sem resumo, continua um balão por parágrafo', () => {
        expect(splitIntoBubbles('Oi!\n\nTudo bem?\n\n', ORDER_SUMMARY_MARKER)).toEqual(['Oi!', 'Tudo bem?']);
    });
});

describe('rua informada x rua do CEP', () => {
    const cepAvBrasil: CepAddress = { cep: '65070-130', street: 'Avenida Brasil', neighborhood: 'Vila Vicente Fialho', city: 'São Luís', uf: 'MA' };

    it('avisa quando a rua não bate (caso do teste: Av. dos Holandeses com CEP da Av. Brasil)', () => {
        const aviso = addressMismatchWarning({ rua: 'N12 avenida dos olandeses', bairro: 'Centro' }, cepAvBrasil);
        expect(aviso).toContain('CONFERIR ENDEREÇO');
        expect(aviso).toContain('Avenida Brasil (Vila Vicente Fialho)');
        expect(aviso).toContain('"N12 avenida dos olandeses" (Centro)');
    });

    it('não avisa quando é a mesma rua escrita de outro jeito', () => {
        expect(addressMismatchWarning({ rua: 'Av. Brasil', bairro: null }, cepAvBrasil)).toBeNull();
        expect(addressMismatchWarning({ rua: 'avenida brasil n 12', bairro: 'Vila Vicente Fialho' }, cepAvBrasil)).toBeNull();
        expect(addressMismatchWarning(
            { rua: 'Rua 7 de Setembro', bairro: null },
            { ...cepAvBrasil, street: 'Rua Sete de Setembro' },
        )).toBeNull();
    });

    it('CEP geral da cidade (sem rua) não tem como comparar', () => {
        expect(addressMismatchWarning({ rua: 'Rua A', bairro: null }, { ...cepAvBrasil, street: null })).toBeNull();
    });

    it('a IA é orientada a confirmar a rua do CEP e pedir só o número', () => {
        const ctx = buildCepContext({ status: 'ok', address: cepAvBrasil }, true);
        expect(ctx).toContain('Este CEP é de uma rua só: Avenida Brasil, bairro Vila Vicente Fialho');
        expect(ctx).toContain('NÃO pergunte a rua nem o bairro');
        expect(ctx).toContain('peça para conferir o CEP');
    });
});

describe('alerta de pedido não registrado', () => {
    it('diz o motivo e leva para a conversa', () => {
        const txt = formatOrderMismatchAlert('5598999990000', 'Rafael Gomes Barros', 'faltou bairro', 'https://codcontrolpro.bond/dashboard/chat?contactId=abc');
        expect(txt).toContain('PEDIDO NÃO REGISTRADO');
        expect(txt).toContain('*Motivo:* faltou bairro');
        expect(txt).toContain('Rafael Gomes Barros');
        expect(txt).toContain('/dashboard/chat?contactId=abc');
    });
});
