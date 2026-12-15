import { describe, expect, it } from 'vitest';
import { audioContext, audioPreferenceFrom, extractLinks, replyMode, sentCheckoutLink, stripLinks, unknownLinks, willReplyWithAudio } from './reply-mode';

describe('pedido de áudio ou texto', () => {
    it('entende quando a cliente pede áudio (falas reais transcritas)', () => {
        for (const t of [
            'Fala em áudio, moça. Não tô entendendo. Fala em áudio.',
            '2. Fala aí, responde no áudio.',
            'Responde no áudio e eu vou pegar meu endereço',
            'manda um áudio pra mim',
            'pode falar por áudio',
            'eu não sei ler',
            'Não sei escrever, eu mandei o talão',
            'me responde por voz',
            'só por áudio',
        ]) expect(audioPreferenceFrom(t), t).toBe('audio');
    });

    it('entende quando a cliente pede texto', () => {
        for (const t of ['manda escrito por favor', 'não posso ouvir agora', 'prefiro por escrito', 'sem áudio', 'não manda áudio']) {
            expect(audioPreferenceFrom(t), t).toBe('texto');
        }
    });

    it('não confunde conversa comum', () => {
        for (const t of ['quanto custa?', 'quero o preto', 'o áudio não abriu', 'ouvi seu áudio, gostei', '', null]) {
            expect(audioPreferenceFrom(t as string), String(t)).toBeNull();
        }
    });
});

describe('como a resposta sai', () => {
    const base = { audioEnabled: true, customerSentAudio: false, preference: null, isOrderSummary: false, orderJustRegistered: false, hasLink: false } as const;

    it('mandou áudio agora ou pediu áudio antes → áudio', () => {
        expect(replyMode({ ...base, customerSentAudio: true })).toBe('audio');
        expect(replyMode({ ...base, preference: 'audio' })).toBe('audio');
    });

    it('texto quando o áudio está desligado, quando ela pediu texto ou quando ela escreve', () => {
        expect(replyMode({ ...base, audioEnabled: false, preference: 'audio' })).toBe('texto');
        expect(replyMode({ ...base, customerSentAudio: true, preference: 'texto' })).toBe('texto');
        expect(replyMode(base)).toBe('texto');
    });

    it('resumo, pedido confirmado e link: por escrito e também em áudio para quem fala por áudio', () => {
        expect(replyMode({ ...base, preference: 'audio', isOrderSummary: true })).toBe('texto_e_audio');
        expect(replyMode({ ...base, customerSentAudio: true, orderJustRegistered: true })).toBe('texto_e_audio');
        expect(replyMode({ ...base, customerSentAudio: true, hasLink: true })).toBe('texto_e_audio');
        expect(replyMode({ ...base, isOrderSummary: true })).toBe('texto');
    });

    it('a IA é avisada quando a resposta vai em áudio', () => {
        const willBeAudio = willReplyWithAudio({ audioEnabled: true, customerSentAudio: false, preference: 'audio' });
        expect(willBeAudio).toBe(true);
        const ctx = audioContext({ audioEnabled: true, willBeAudio, preference: 'audio', askedNow: null });
        expect(ctx).toContain('VAI EM ÁUDIO');
        expect(ctx).toContain('nunca diga que não consegue mandar áudio');
        expect(audioContext({ audioEnabled: false, willBeAudio: false, preference: null, askedNow: 'audio' })).toContain('ÁUDIO DESLIGADO');
        expect(audioContext({ audioEnabled: true, willBeAudio: false, preference: null, askedNow: null })).toBe('');
    });
});

describe('links', () => {
    const ficha = '- Link de pagamento: https://pay.kiwify.com.br/AbC123\n  • Kit 2 — R$ 179,99 — link: https://pay.kiwify.com.br/Kit2';

    it('acha links e tira a pontuação do fim', () => {
        expect(extractLinks('Paga aqui: https://pay.kiwify.com.br/AbC123. Qualquer dúvida me chama!')).toEqual(['https://pay.kiwify.com.br/AbC123']);
    });

    it('link cadastrado passa; inventado é pego', () => {
        expect(unknownLinks('Segue: https://pay.kiwify.com.br/Kit2', [ficha])).toEqual([]);
        expect(unknownLinks('Segue: https://pay.kiwify.com.br/kit2/', [ficha])).toEqual([]);
        expect(unknownLinks('Segue: https://pay.kiwify.com.br/Kit3', [ficha])).toEqual(['https://pay.kiwify.com.br/Kit3']);
        expect(unknownLinks('Sem link nenhum', [ficha])).toEqual([]);
    });

    it('tira link inventado da resposta', () => {
        expect(stripLinks('Paga aqui: https://x.com/abc\nQualquer coisa me chama', ['https://x.com/abc'])).toBe('Paga aqui\nQualquer coisa me chama');
    });

    it('sabe quando o link de pagamento foi mandado', () => {
        expect(sentCheckoutLink('Pode pagar por aqui: https://pay.kiwify.com.br/Kit2 😊', ['https://pay.kiwify.com.br/AbC123', 'https://pay.kiwify.com.br/Kit2'])).toBe(true);
        expect(sentCheckoutLink('Quer o kit?', ['https://pay.kiwify.com.br/Kit2'])).toBe(false);
    });
});
