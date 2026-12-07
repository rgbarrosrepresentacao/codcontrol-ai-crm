import { describe, it, expect } from 'vitest';
import { messagePush, handoffPush, salePush, chatPath } from './push-content';

describe('textos dos avisos no celular', () => {
    it('mensagem de texto usa o nome e abre a conversa', () => {
        const p = messagePush('abc', 'Maria', '5511999990000', 'Oi, quanto custa?', 'text');
        expect(p.title).toBe('💬 Maria');
        expect(p.body).toBe('Oi, quanto custa?');
        expect(p.url).toBe(chatPath('abc'));
        expect(p.tag).toBe('chat-abc');
    });

    it('sem nome usa o telefone; áudio vira texto amigável', () => {
        const p = messagePush('abc', null, '5511999990000', '', 'audio');
        expect(p.title).toBe('💬 5511999990000');
        expect(p.body).toBe('🎤 Mandou um áudio');
    });

    it('texto longo é cortado', () => {
        const p = messagePush('abc', 'Ana', '1', 'a'.repeat(300), 'text');
        expect(p.body.length).toBeLessThanOrEqual(140);
        expect(p.body.endsWith('…')).toBe(true);
    });

    it('pedido de atendente avisa que a IA pausou', () => {
        const p = handoffPush('abc', 'João', '1', 'Cliente pediu para falar com uma pessoa');
        expect(p.title).toContain('Cliente pediu');
        expect(p.body).toContain('João');
    });

    it('venda junta cliente, produto e valor e abre Pedidos', () => {
        const p = salePush('o1', 'Carla', 'Body Modelador', 'R$ 140,00');
        expect(p.title).toBe('🎉 Nova venda!');
        expect(p.body).toBe('Carla · Body Modelador · R$ 140,00');
        expect(p.url).toBe('/dashboard/pedidos');
        expect(p.tag).toBe('sale-o1');
    });
});
