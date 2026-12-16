import { describe, it, expect } from 'vitest';
import { isOwnerPhone, isOkReply, isCancelReply, isHelp, trimHistory, pendingValid, toOpenAiTool, whatsappText } from './rules';

describe('isOwnerPhone', () => {
    it('reconhece o número de avisos com ou sem o 9 a mais', () => {
        expect(isOwnerPhone('(31) 99999-6010', '5531999996010@s.whatsapp.net')).toBe(true);
        expect(isOwnerPhone('31 99999-6010', '553199996010@s.whatsapp.net')).toBe(true);
        expect(isOwnerPhone('+55 31 99999-6010', '553199996010@s.whatsapp.net')).toBe(true);
    });
    it('não confunde com outro número, grupo ou cadastro vazio', () => {
        expect(isOwnerPhone('31999996010', '5531999996011@s.whatsapp.net')).toBe(false);
        expect(isOwnerPhone('31999996010', '5521999996010@s.whatsapp.net')).toBe(false);
        expect(isOwnerPhone('31999996010', '5531999996010-123@g.us')).toBe(false);
        expect(isOwnerPhone(null, '5531999996010@s.whatsapp.net')).toBe(false);
        expect(isOwnerPhone('', '5531999996010@s.whatsapp.net')).toBe(false);
    });
});

describe('isOkReply', () => {
    it('aceita os jeitos comuns de dizer ok (também do áudio transcrito)', () => {
        for (const t of ['OK', 'ok!', 'Ok.', 'okk', 'pode', 'Pode sim', 'sim', 'Sim, pode', 'manda', 'Pode mandar', 'confirmo', 'beleza', '👍']) {
            expect(isOkReply(t), t).toBe(true);
        }
    });
    it('não trata pedido novo ou recusa como ok', () => {
        for (const t of ['ok, mas muda o texto para amanhã', 'não', 'pode mandar a mensagem para a Ana também', 'quanto vendi hoje?', '']) {
            expect(isOkReply(t), t).toBe(false);
        }
    });
});

describe('isCancelReply', () => {
    it('reconhece desistência', () => {
        for (const t of ['não', 'Nao', 'cancela', 'deixa pra lá', 'esquece', 'não precisa']) expect(isCancelReply(t), t).toBe(true);
    });
    it('não pega frases maiores', () => {
        expect(isCancelReply('não, manda para a Maria em vez da Ana')).toBe(false);
        expect(isCancelReply('ok')).toBe(false);
    });
});

describe('isHelp', () => {
    it('ajuda e menu', () => {
        expect(isHelp('Ajuda')).toBe(true);
        expect(isHelp('menu')).toBe(true);
        expect(isHelp('o que você faz?')).toBe(true);
        expect(isHelp('ajuda a Maria')).toBe(false);
    });
});

describe('trimHistory / pendingValid', () => {
    it('guarda só as últimas falas válidas', () => {
        const items = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: String(i) } as const));
        const out = trimHistory([...items, { role: 'tool', content: 'x' } as never]);
        expect(out).toHaveLength(16);
        expect(out[15].content).toBe('29');
    });
    it('OK vale só até expirar', () => {
        const now = new Date('2026-12-16T12:00:00Z');
        expect(pendingValid('2026-12-16T12:05:00Z', now)).toBe(true);
        expect(pendingValid('2026-12-16T11:59:00Z', now)).toBe(false);
        expect(pendingValid(null, now)).toBe(false);
    });
});

describe('toOpenAiTool', () => {
    it('tira o "confirmado" (quem confirma é o OK do dono)', () => {
        const t = toOpenAiTool({
            name: 'enviar_mensagem', description: 'x',
            inputSchema: { type: 'object', properties: { contact_id: { type: 'string' }, texto: { type: 'string' }, confirmado: { type: 'boolean' } }, required: ['contact_id', 'texto'] },
        }) as { function: { name: string; parameters: { properties: Record<string, unknown>; required: string[] } } };
        expect(t.function.name).toBe('enviar_mensagem');
        expect(Object.keys(t.function.parameters.properties)).toEqual(['contact_id', 'texto']);
    });
});

describe('whatsappText', () => {
    it('troca a formatação de site pela do WhatsApp', () => {
        expect(whatsappText('**Vendas** hoje\n### Pedidos')).toBe('*Vendas* hoje\n*Pedidos*');
    });
});
