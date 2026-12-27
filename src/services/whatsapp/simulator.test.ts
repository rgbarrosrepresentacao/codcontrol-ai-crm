import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => ({}) }));
vi.mock('@/services/whatsapp/messages', () => ({ MessageService: {} }));
vi.mock('@/lib/evolution', () => ({ evolutionApi: {} }));
const cepMock = vi.hoisted(() => ({ lookupCep: vi.fn(), searchCepByAddress: vi.fn() }));
vi.mock('@/services/logistics/cep', () => cepMock);

import { AIService } from './ai';
import { simulateReply, type SimMessage, type SimScenario } from './simulator';
import { addExample, TEACH_HEADING } from './teach';

const generate = vi.spyOn(AIService, 'generateResponse');
const extract = vi.spyOn(AIService, 'extractOrderData');

const base: SimScenario = {
    aiConfig: { bot_name: 'Ana', system_prompt: '', audio_enabled: false },
    campaignPrompt: 'MANUAL: Bolsa Luna por R$ 59,90.',
    saleMode: 'entrega',
    product: null,
    checkoutLinks: [],
    knowledge: { context: '', items: [] },
    catalogue: '',
    askOwnerOn: true,
    aiKey: 'sk-teste',
};
const fresh = { orderRegistered: false };
const ai = (text: string): SimMessage => ({ from: 'ia', text });
const client = (text: string): SimMessage => ({ from: 'cliente', text });

const SUMMARY = 'Resumo do pedido\nNome: Maria Teste\nProduto: Bolsa Luna\nEndereço: Rua A, 10, Centro, Cidade X\nValor: R$ 59,90\nPosso confirmar seu pedido?';

beforeEach(() => {
    generate.mockReset();
    extract.mockReset();
    cepMock.lookupCep.mockReset();
});

describe('Testar minha IA', () => {
    it('"parar" responde a mensagem de saída sem chamar a IA', async () => {
        const r = await simulateReply(base, [], 'não me mande mais mensagem', fresh);
        expect(generate).not.toHaveBeenCalled();
        expect(r.paused).toBe(true);
        expect(r.bubbles[0]).toMatch(/Não vou mais te enviar/);
    });

    it('depois do preço, pede o CEP (mesma dica do atendimento)', async () => {
        generate.mockResolvedValue('Fica R$ 59,90! Me passa seu CEP?');
        const r = await simulateReply(base, [client('oi'), ai('A Bolsa Luna está R$ 59,90.')], 'gostei', fresh);
        const context = generate.mock.calls[0][4] as string;
        expect(context).toContain('[PRÓXIMO PASSO DA VENDA]');
        expect(context).toContain('[QUANDO VOCÊ NÃO SOUBER]');
        expect(r.bubbles.join(' ')).toContain('CEP');
        expect(r.state.orderRegistered).toBe(false);
    });

    it('o "sim" ao resumo completo mostra que o pedido seria registrado', async () => {
        extract.mockResolvedValue({ nome: 'Maria Teste', cep: '01001-000', rua: 'Rua A', numero: '10', bairro: 'Centro', cidade: 'Cidade X', estado: 'SP', produto: 'Bolsa Luna', valor_total: 59.9 });
        cepMock.lookupCep.mockResolvedValue({ status: 'ok', address: { cep: '01001-000', street: 'Rua A', neighborhood: 'Centro', city: 'Cidade X', uf: 'SP' } });
        generate.mockResolvedValue('Pedido confirmado! 🎉');
        const r = await simulateReply(base, [client('quero'), ai(SUMMARY)], 'sim', fresh);
        expect(r.state.orderRegistered).toBe(true);
        expect(r.notes.some(n => n.tone === 'venda' && n.text.includes('Maria Teste'))).toBe(true);
        // Com o pedido registrado, a IA pode dizer que confirmou: nada de refazer a resposta.
        expect(generate).toHaveBeenCalledTimes(1);
    });

    it('sem os dados, não vira pedido e a resposta que diz "confirmado" é refeita', async () => {
        extract.mockResolvedValue({ nome: 'Maria Teste', produto: 'Bolsa Luna' });
        generate.mockResolvedValueOnce('Pedido confirmado! 🎉').mockResolvedValueOnce('Me passa seu CEP, por favor?');
        const r = await simulateReply(base, [client('quero'), ai(SUMMARY)], 'sim', fresh);
        expect(r.state.orderRegistered).toBe(false);
        expect(r.notes.some(n => n.text.startsWith('Ainda não vira pedido'))).toBe(true);
        expect(r.bubbles.join(' ')).toContain('CEP');
        expect(generate).toHaveBeenCalledTimes(2);
    });

    it('venda por link: tira link inventado e avisa quando manda o link cadastrado', async () => {
        const scenario: SimScenario = { ...base, saleMode: 'link', campaignPrompt: 'Link: https://pay.exemplo.com/curso', checkoutLinks: ['https://pay.exemplo.com/curso'] };
        generate.mockResolvedValueOnce('Paga aqui: https://falso.com/x').mockResolvedValueOnce('Paga aqui: https://falso.com/x');
        const fake = await simulateReply(scenario, [], 'quero', fresh);
        expect(fake.bubbles.join(' ')).not.toContain('falso.com');
        expect(extract).not.toHaveBeenCalled();

        generate.mockReset().mockResolvedValue('Aqui está: https://pay.exemplo.com/curso');
        const real = await simulateReply(scenario, [], 'quero', fresh);
        expect(real.notes.some(n => n.tone === 'venda')).toBe(true);
    });

    it('orçamento: o pedido de orçamento pronto avisa o dono', async () => {
        generate.mockResolvedValue('Pedido de orçamento\nServiço/produto: banner\nDetalhes: 2x1m\nA equipe já te manda o valor!');
        const r = await simulateReply({ ...base, saleMode: 'orcamento', campaignPrompt: 'Gráfica' }, [], 'quero um banner 2x1', fresh);
        expect(r.notes.some(n => n.text.startsWith('Pedido de orçamento pronto'))).toBe(true);
    });

    it('do meu jeito: não empurra CEP', async () => {
        generate.mockResolvedValue('Pode retirar na loja!');
        await simulateReply({ ...base, saleMode: 'livre', aiConfig: { bot_name: 'Ana', system_prompt: 'Só retirada na loja.' } }, [ai('R$ 59,90')], 'quero', fresh);
        expect(generate.mock.calls[0][4]).not.toContain('[PRÓXIMO PASSO DA VENDA]');
        expect(generate.mock.calls[0][9]).toEqual({ saleMode: 'livre' });
    });

    it('marcas internas não aparecem: arquivo vira mídia e aviso vira anotação', async () => {
        generate.mockResolvedValue('Olha a foto! [SEND_MEDIA:abc] [AVISAR_DONO: se tem cor azul]');
        const scenario: SimScenario = { ...base, knowledge: { context: '', items: [{ id: 'abc', name: 'Foto', media_type: 'image', media_url: 'https://x/y.jpg' }] } };
        const r = await simulateReply(scenario, [], 'tem azul?', fresh);
        expect(r.bubbles.join(' ')).not.toMatch(/SEND_MEDIA|AVISAR_DONO|\[/);
        expect(r.media).toEqual({ name: 'Foto', type: 'image', url: 'https://x/y.jpg' });
        expect(r.history.at(-1)).toBe('[MÍDIA ENVIADA: abc | Foto]');
        expect(r.notes.some(n => n.text.includes('cor azul'))).toBe(true);
    });
});

describe('Responda assim', () => {
    it('cria a seção e depois acrescenta nela', () => {
        const once = addExample('Venda bolsas.', 'tem desconto?', 'Hoje o frete é por nossa conta! 😊');
        expect(once).toContain(TEACH_HEADING);
        expect(once).toContain('"tem desconto?"');
        const twice = addExample(once, 'entrega\nhoje?', 'Entrego amanhã.');
        expect(twice.split(TEACH_HEADING)).toHaveLength(2);
        expect(twice).toContain('"entrega hoje?", responda assim: "Entrego amanhã."');
    });

    it('acrescenta na seção certa mesmo com texto do dono depois dela', () => {
        const manual = `${TEACH_HEADING}\n- exemplo 1\n\n## Outras regras\nnada`;
        const out = addExample(manual, 'a', 'b');
        expect(out.indexOf('responda assim: "b"')).toBeLessThan(out.indexOf('## Outras regras'));
    });
});
