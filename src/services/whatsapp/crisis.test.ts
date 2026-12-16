import { describe, it, expect } from 'vitest';
import { detectCrisis, crisisAlertText, crisisContext, crisisAlertedRecently } from './crisis';

const semPedido = { hasOrder: false };
const comPedido = { hasOrder: true };

describe('detector de crise', () => {
    it('ameaça de reclamação ou processo: sempre é crise', () => {
        expect(detectCrisis('Vou reclamar no PROCON', semPedido)?.reason).toBe('falou em Procon');
        expect(detectCrisis('vou colocar vcs no reclame aqui', semPedido)?.reason).toBe('falou em Reclame Aqui');
        expect(detectCrisis('Vou no Reclameaqui', semPedido)?.reason).toBe('falou em Reclame Aqui');
        expect(detectCrisis('meu advogado vai entrar em contato', semPedido)?.reason).toBe('falou em advogado');
        expect(detectCrisis('vou processar vocês', semPedido)?.reason).toBe('falou em processo ou justiça');
        expect(detectCrisis('vou na delegacia fazer um BO', semPedido)?.strong).toBe(true);
        expect(detectCrisis('Vou denunciar essa loja', semPedido)?.reason).toBe('falou em denunciar');
        expect(detectCrisis('vou expor vocês no instagram', semPedido)?.reason).toBe('ameaçou expor a loja nas redes');
    });

    it('"é golpe?" antes da compra é dúvida normal, não crise', () => {
        expect(detectCrisis('Isso não é golpe né?', semPedido)).toBeNull();
        expect(detectCrisis('tenho medo de ser fraude', semPedido)).toBeNull();
        expect(detectCrisis('quero meu dinheiro de volta', semPedido)).toBeNull();
    });

    it('depois da compra: golpe, enganada, dinheiro de volta e irritação viram crise', () => {
        expect(detectCrisis('Isso é um golpe, o produto não chegou', comPedido)).toEqual({ reason: 'chamou de golpe', strong: false });
        expect(detectCrisis('me senti enganada', comPedido)?.reason).toBe('diz que foi enganada');
        expect(detectCrisis('Quero meu dinheiro de volta', comPedido)?.reason).toBe('quer o dinheiro de volta');
        expect(detectCrisis('que palhaçada é essa', comPedido)?.reason).toBe('está muito irritada');
    });

    it('conversa normal não dispara', () => {
        for (const t of ['Quero o kit com 2', 'Qual o valor?', 'chega amanhã?', 'Processo de entrega como funciona']) {
            expect(detectCrisis(t, comPedido)).toBeNull();
        }
        expect(detectCrisis('', comPedido)).toBeNull();
    });

    it('aviso ao dono e instrução para a IA', () => {
        const hit = { reason: 'falou em Procon', strong: true };
        const msg = crisisAlertText({ hit, name: 'Ana', phone: '5511999999999', message: 'vou no procon', hasOrder: true, aiWillAnswer: true, chatUrl: 'https://x/chat' });
        expect(msg).toContain('🚨 *Alerta de crise*');
        expect(msg).toContain('⚠️ *Motivo:* falou em Procon');
        expect(msg).toContain('📦 *Tem pedido:* sim');
        expect(msg).toContain('parar nesta conversa');
        expect(crisisContext(hit)).toContain('[CHAMAR_PESSOA: crise]');
        expect(crisisContext(hit)).toContain('não venda');
    });

    it('um aviso por cliente a cada 6 horas', () => {
        const t0 = 1_000_000_000_000;
        expect(crisisAlertedRecently('c1', t0)).toBe(false);
        expect(crisisAlertedRecently('c1', t0 + 60_000)).toBe(true);
        expect(crisisAlertedRecently('c1', t0 + 7 * 3_600_000)).toBe(false);
    });
});
