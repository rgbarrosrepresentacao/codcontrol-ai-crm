import { describe, it, expect } from 'vitest';
import { DEFAULT_TEXTS, addDays, firstName, formatDateBr, greeting, isSendHour, nextSendTime, renderNotice, spHour, spToday, weekdayPt } from './notice-text';

describe('textos dos avisos de entrega', () => {
    it('troca as palavras pelos dados do pedido', () => {
        const t = renderNotice(DEFAULT_TEXTS.agendado, {
            saudacao: 'Bom dia', nome: 'Ana', produto: 'Body Modelador', valor: 'R$ 197,00', dia: 'domingo', data: '13/12', empresa: 'RG Representações',
        });
        expect(t).toBe('Bom dia, Ana! Aqui é do suporte da RG Representações. 😊 Seu pedido de Body Modelador foi agendado para domingo, 13/12. O pagamento é na entrega: R$ 197,00. Vai ter alguém no endereço para receber?');
    });

    it('sem nome não fica "Bom dia, !"', () => {
        expect(renderNotice('{saudacao}, {nome}! Tudo bem?', { saudacao: 'Bom dia' })).toBe('Bom dia! Tudo bem?');
        expect(renderNotice(DEFAULT_TEXTS.nao_entregue, { saudacao: 'Boa tarde', produto: 'Body', empresa: 'RG' }))
            .toMatch(/^Boa tarde! Aqui é do suporte da RG\. O entregador não conseguiu entregar o seu Body\./);
    });

    it('sem valor, sem produto e sem empresa usa um texto neutro', () => {
        expect(renderNotice('{produto} · {valor} · {empresa}', {})).toBe('pedido · o valor combinado · loja');
    });

    it('primeiro nome, nunca o telefone no lugar do nome', () => {
        expect(firstName('maria DA silva')).toBe('Maria');
        expect(firstName('5511999998888')).toBe('');
        expect(firstName(null)).toBe('');
    });

    it('datas em português', () => {
        expect(formatDateBr('2026-12-13')).toBe('13/12');
        expect(weekdayPt('2026-12-13')).toBe('domingo');
        expect(formatDateBr('lixo')).toBe('');
        expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    });
});

describe('horário dos avisos (São Paulo)', () => {
    it('saudação pela hora', () => {
        expect(greeting(new Date('2026-12-10T11:00:00Z'))).toBe('Bom dia'); // 8h
        expect(greeting(new Date('2026-12-10T16:00:00Z'))).toBe('Boa tarde'); // 13h
        expect(greeting(new Date('2026-12-10T22:30:00Z'))).toBe('Boa noite'); // 19h30
    });

    it('só manda das 8h às 21h', () => {
        expect(spHour(new Date('2026-12-10T10:59:00Z'))).toBe(7);
        expect(isSendHour(new Date('2026-12-10T10:59:00Z'))).toBe(false); // 7h59
        expect(isSendHour(new Date('2026-12-10T11:00:00Z'))).toBe(true); // 8h
        expect(isSendHour(new Date('2026-12-10T23:59:00Z'))).toBe(true); // 20h59
        expect(isSendHour(new Date('2026-12-11T00:00:00Z'))).toBe(false); // 21h
    });

    it('fora do horário, espera as 8h', () => {
        const madrugada = new Date('2026-12-11T05:00:00Z'); // 2h do dia 11
        expect(spToday(madrugada)).toBe('2026-12-11');
        expect(nextSendTime(madrugada).toISOString()).toBe('2026-12-11T11:00:00.000Z');
        const noite = new Date('2026-12-11T01:00:00Z'); // 22h do dia 10
        expect(nextSendTime(noite).toISOString()).toBe('2026-12-11T11:00:00.000Z');
        const tarde = new Date('2026-12-10T17:00:00Z'); // 14h
        expect(nextSendTime(tarde)).toBe(tarde);
    });
});

describe('telefones do suporte e de vendas', () => {
    it('guarda só os números, com o 55 na frente', async () => {
        const { phoneDigits } = await import('./notice-text');
        expect(phoneDigits('(11) 91234-5678')).toBe('5511912345678');
        expect(phoneDigits('+55 11 91234-5678')).toBe('5511912345678');
        expect(phoneDigits('5511912345678@s.whatsapp.net')).toBe('5511912345678');
        expect(phoneDigits('551112345678')).toBe('551112345678');
        expect(phoneDigits('12345')).toBeNull();
        expect(phoneDigits('')).toBeNull();
        expect(phoneDigits(null)).toBeNull();
    });

    it('mostra no jeito brasileiro e põe o 9 no celular antigo', async () => {
        const { formatPhoneBr } = await import('./notice-text');
        expect(formatPhoneBr('5511912345678')).toBe('(11) 91234-5678');
        expect(formatPhoneBr('551191234567')).toBe('(11) 99123-4567');
        expect(formatPhoneBr('551132345678')).toBe('(11) 3234-5678');
        expect(formatPhoneBr(null)).toBe('');
    });
});
