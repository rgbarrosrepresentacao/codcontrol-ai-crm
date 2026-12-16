import { describe, expect, it } from 'vitest';
import { ASK_OWNER_CONTEXT, orderMissingText, ownerCallFrom, ownerCallText, priceTalked, recentlyAsked, saysWillAskTeam, saysWillCallPerson, thinksOrderPlaced } from './ask-owner';

const none = { alert: null, handoff: null };

describe('quando avisar o dono', () => {
    it('marcador de pergunta → perguntar', () => {
        expect(ownerCallFrom({ alert: 'se o macaquinho tira as alças', handoff: null }, 'Vou perguntar para a equipe 😊'))
            .toEqual({ kind: 'perguntar', reason: 'se o macaquinho tira as alças' });
    });

    it('marcador de chamar pessoa → chamar (vence perguntar)', () => {
        expect(ownerCallFrom({ alert: 'x', handoff: 'cliente irritada' }, 'Vou chamar uma pessoa')).toEqual({ kind: 'chamar', reason: 'cliente irritada' });
    });

    it('rede de segurança: a IA prometeu e esqueceu o marcador', () => {
        expect(ownerCallFrom(none, 'Entendo! Vou chamar uma pessoa da equipe para te ajudar.')?.kind).toBe('chamar');
        expect(ownerCallFrom(none, 'Boa pergunta! Vou confirmar com a equipe e eles te respondem aqui.')?.kind).toBe('perguntar');
        expect(ownerCallFrom(none, 'A equipe vai te responder por aqui rapidinho!')?.kind).toBe('perguntar');
    });

    it('a IA só ofereceu ajuda ou disse que não tem a informação → avisa o dono (casos reais de 12 e 15/12)', () => {
        for (const r of [
            'Como funciona a recarga eu não tenho aqui agora; posso chamar uma pessoa da equipe para explicar essa parte.',
            'Não tenho confirmação sobre a coleta de documentos; posso encaminhar essas dúvidas à equipe.',
            'Esse detalhe sobre o proprietário eu não tenho aqui agora.',
            'As alças são reguláveis, mas não tenho a informação de que sejam removíveis.',
        ]) {
            expect(ownerCallFrom(none, r), r).toEqual({ kind: 'perguntar', reason: 'a IA disse que não tem essa informação' });
        }
    });

    it('"não tenho" que não é falta de informação não avisa', () => {
        for (const r of ['Não tenho dúvida de que vai gostar 😊', 'Esse modelo não tem a cor verde, só preto e bege.', 'Posso te mandar a foto?']) {
            expect(ownerCallFrom(none, r), r).toBeNull();
        }
    });

    it('resposta normal não avisa ninguém', () => {
        for (const r of ['O kit com 2 sai por R$ 179,99 😊', 'Você paga só quando receber!', 'Pode me passar o CEP?', 'Quer ver as fotos? Vou te mandar agora']) {
            expect(ownerCallFrom(none, r), r).toBeNull();
        }
        expect(saysWillCallPerson('você pode chamar uma pessoa se quiser')).toBe(false);
        expect(saysWillAskTeam('nossa equipe é muito atenciosa')).toBe(false);
    });
});

describe('não avisar duas vezes', () => {
    it('pergunta: 1 aviso por cliente a cada 2 horas; chamar pessoa sempre avisa', () => {
        const t0 = Date.UTC(2026, 11, 15, 12);
        expect(recentlyAsked('c-1', 'perguntar', t0)).toBe(false);
        expect(recentlyAsked('c-1', 'perguntar', t0 + 30 * 60_000)).toBe(true);
        expect(recentlyAsked('c-2', 'perguntar', t0 + 30 * 60_000)).toBe(false);
        expect(recentlyAsked('c-1', 'perguntar', t0 + 3 * 3_600_000)).toBe(false);
        expect(recentlyAsked('c-1', 'chamar', t0)).toBe(false);
        expect(recentlyAsked('c-1', 'chamar', t0 + 1000)).toBe(false);
    });
});

describe('textos', () => {
    it('aviso da pergunta tem a dúvida, o link e a dica da ficha', () => {
        const t = ownerCallText({ kind: 'perguntar', reason: 'se tira as alças', name: 'Michele', phone: '5598900000000', question: 'Esse macaquinho tira as alças?', chatUrl: 'https://x/chat' });
        expect(t).toContain('A IA não soube responder');
        expect(t).toContain('"Esse macaquinho tira as alças?"');
        expect(t).toContain('Perguntas frequentes');
        expect(t).toContain('https://x/chat');
    });

    it('aviso de chamar pessoa diz que a IA parou', () => {
        const t = ownerCallText({ kind: 'chamar', reason: 'reclamação', name: null, phone: '55', question: '', chatUrl: null });
        expect(t).toContain('A IA parou de responder');
        expect(t).not.toContain('Ela disse');
    });

    it('a IA sabe que nunca deve inventar', () => {
        expect(ASK_OWNER_CONTEXT).toContain('[AVISAR_DONO:');
        expect(ASK_OWNER_CONTEXT).toContain('[CHAMAR_PESSOA:');
        expect(ASK_OWNER_CONTEXT).toContain('Nunca invente');
    });
});

describe('cliente acha que comprou (caso Michele)', () => {
    it('frases reais da Michele avisam', () => {
        for (const t of [
            'Esperando vocês levarem o macaquinho. Até agora, uai.',
            'Vocês vão mandar ou não? Fala aí.',
            'Vai trazer o macaquinho ou não?',
            'Já mandei meu endereço pra vocês, até agora.',
            'Tudo bem, tá tudo certo, então. Então tá, eu tô aguardando vocês, tá?',
            'Quando chega?',
            'Cadê meu pedido?',
        ]) expect(thinksOrderPlaced(t), t).toBe(true);
    });

    it('conversa normal de venda não avisa', () => {
        for (const t of ['Quanto custa?', 'Quero 2, um preto e um bege', 'Vocês entregam em Goianira?', 'Vou pensar e te falo', 'Pode mandar a foto?', 'Qual o prazo de entrega?']) {
            expect(thinksOrderPlaced(t), t).toBe(false);
        }
    });

    it('só conta se a IA já falou de preço', () => {
        expect(priceTalked([{ role: 'assistant', content: 'O kit sai por R$ 179,99' }])).toBe(true);
        expect(priceTalked([{ role: 'user', content: 'R$ 100' }, { role: 'assistant', content: 'Oi!' }])).toBe(false);
    });

    it('aviso diz que não há pedido e o que conferir', () => {
        const t = orderMissingText({ name: 'Michele', phone: '55', question: 'tô aguardando vocês', chatUrl: 'https://x/chat' });
        expect(t).toContain('o pedido não está registrado');
        expect(t).toContain('"tô aguardando vocês"');
        expect(t).toContain('nome completo');
    });

    it('1 aviso por cliente a cada 2 horas', () => {
        const t0 = Date.UTC(2026, 11, 16, 12);
        expect(recentlyAsked('m-1', 'pedido', t0)).toBe(false);
        expect(recentlyAsked('m-1', 'pedido', t0 + 60_000)).toBe(true);
        expect(recentlyAsked('m-1', 'perguntar', t0 + 60_000)).toBe(false);
    });
});
