import { describe, it, expect } from 'vitest';
import {
    NOTICE_KINDS, TEMPLATE_EXAMPLE, addDays, companyForTemplate, fillTemplate, firstName, formatDateBr, isSendHour,
    nextSendTime, spHour, spToday, templateBody, templateParams, weekdayPt,
} from './notice-text';

describe('textos dos modelos da Meta', () => {
    it('pedido agendado com os dados do pedido', () => {
        const body = templateBody('agendado', 'RG Representações');
        const params = templateParams('agendado', { nome: 'ana souza', produto: 'Body Modelador', valor: 'R$ 197,00', dia: '2026-12-11' });
        expect(params).toEqual(['Ana', 'Body Modelador', 'sexta-feira, 11/12', 'R$ 197,00']);
        expect(fillTemplate(body, params)).toBe('Olá, Ana! Aqui é da RG Representações. 😊 Seu pedido de Body Modelador foi agendado para sexta-feira, 11/12. O pagamento é na entrega: R$ 197,00. Vai ter alguém no endereço para receber?');
    });

    it('dia da entrega e não conseguiu entregar', () => {
        const d = { nome: 'Ana', produto: 'Body Modelador', valor: 'R$ 197,00', dia: '2026-12-11' };
        expect(fillTemplate(templateBody('dia_entrega', 'RG Representações'), templateParams('dia_entrega', d)))
            .toBe('Olá, Ana! Aqui é da RG Representações. Hoje é o dia da entrega do seu Body Modelador. 📦 Deixe R$ 197,00 separado para pagar na entrega. Se tiver algum imprevisto, é só responder esta mensagem.');
        expect(fillTemplate(templateBody('nao_entregue', 'RG Representações'), templateParams('nao_entregue', d)))
            .toBe('Olá, Ana! Aqui é da RG Representações. O entregador não conseguiu entregar o seu Body Modelador. 😕 Você ainda quer receber? Responda com o melhor dia que a gente remarca para você.');
    });

    it('cada {{n}} do modelo tem um dado, e o exemplo também', () => {
        for (const kind of NOTICE_KINDS) {
            const count = (templateBody(kind, 'RG').match(/\{\{\d+\}\}/g) || []).length;
            expect(templateParams(kind, { nome: 'Ana', produto: 'X', valor: 'R$ 1,00', dia: '2026-12-11' })).toHaveLength(count);
            expect(TEMPLATE_EXAMPLE[kind]).toHaveLength(count);
        }
    });

    it('sem nome, produto, valor ou data usa um texto neutro (a Meta recusa dado vazio)', () => {
        expect(templateParams('agendado', { nome: '5511999998888', produto: '', valor: null, dia: null }))
            .toEqual(['cliente', 'pedido', 'o dia combinado', 'o valor combinado']);
    });

    it('dado com quebra de linha ou {{ }} vira uma linha só', () => {
        expect(templateParams('nao_entregue', { nome: 'Ana', produto: 'Body\nModelador  {{1}}', valor: null, dia: null })[1]).toBe('Body Modelador 1');
        expect(templateParams('dia_entrega', { nome: 'Ana', produto: 'Body', valor: 'R$ 197,00', dia: null })[2]).toBe('R$ 197,00');
    });

    it('nome da empresa vai fixo no texto', () => {
        expect(companyForTemplate('  RG   Representações ')).toBe('RG Representações');
        expect(companyForTemplate('')).toBe('nossa loja');
        expect(templateBody('nao_entregue', '')).toContain('Aqui é da nossa loja.');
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
