import { describe, it, expect } from 'vitest';
import {
    isCleanYes, isCourtesy, confirmationState, orderGateContext, summaryProblems, summaryRetryInstruction,
    missingDataQuestion, buyerContext, isChangeRequest, formatChangeRequestAlert, summaryFacts,
    lastOrderSummary, variationComplete, missingOrderFields, formatOrderMismatchAlert, type OrderData,
} from './order-data';
import { matchesOption } from '@/services/whatsapp/product-sheet';
import { splitIntoBubbles } from '@/services/whatsapp/rules';
import { ORDER_CLOSING_GUARD } from '@/lib/constants';

const sizes = ['P', 'M', 'G', 'GG', 'XG'];
const colors = ['preto', 'nudes', 'rosa'];
const divaSlim = { sizes, colors };

const resumo = (nome: string, ref: string, produto = 'Body Modelador DivaSlim') =>
    `📋 *Resumo do pedido*\n• Produto: ${produto}\n• Quantidade: 1\n• Valor total: R$ 99,99\n• Nome: ${nome}\n• Endereço: Avenida Santa Isabel, 50, Vila Vicente Fialho, São Luís/MA — CEP 65073-735\n• Referência: ${ref}\n• Pagamento: na entrega\n\nEstá tudo certinho? Posso confirmar seu pedido?`;

// Conversa real do teste de 06/12 (09:46–09:55, número de teste do dono).
const manha = [
    { role: 'user', content: 'Bom dia Queria saber mais sobre body modelador' },
    { role: 'assistant', content: 'Se você quiser, podemos garantir o seu! O valor é R$ 139,99. Qual tamanho você costuma usar (P, M, G, GG, XG)?' },
    { role: 'user', content: 'Tem como baixar mais esse preço' },
    { role: 'assistant', content: 'Se você estiver interessada, posso liberar uma condição especial e o Body Modelador DivaSlim fica por R$ 99,99. O que acha?' },
    { role: 'user', content: 'Pois eu quero' },
    { role: 'assistant', content: 'Ótimo! Para a gente seguir com o pedido, preciso do seu CEP para confirmar se entregamos na sua região. Pode me passar?' },
    { role: 'user', content: '65073-735.' },
    { role: 'user', content: 'Veja esse ai' },
    { role: 'assistant', content: 'Esse CEP é da Avenida Santa Isabel, certo? Pode me passar o número da sua casa?' },
    { role: 'user', content: 'Sim n50s' },
];
const resumo1 = resumo('[seu nome completo]', 'sem referência');
const resumo2 = resumo('Maria Silva Gomes', 'sem referência');
const resumo3 = resumo('Maria Silva Gomes', 'loja de gesso');

describe('o "sim" da cliente é conferido por regra fixa', () => {
    it('vale como sim', () => {
        for (const t of ['Sim pode', 'Sim', 'sim!', 'Pode sim', 'Isso mesmo', 'Tá certo', 'Está tudo certo', 'Pode confirmar', 'Ok', 'Siiim', '👍', 'Sim 😊', 'Confirmo', 'Quero sim', 'É isso', 'É isso mesmo', 'Eu quero', 'Está correto', 'Tudo correto', 'Pode mandar sim, tô esperando']) {
            expect(isCleanYes(t), t).toBe(true);
        }
    });
    it('não vale como sim (dado novo, correção ou dúvida)', () => {
        for (const t of ['Meu nome é Maria Silva gomes', 'Referência loja de gesso', 'Sim n50s', 'Sim, mas troca a cor', 'Tudo bem?', 'Pode, quando chega?', 'Não', 'Rua 7', 'espera']) {
            expect(isCleanYes(t), t).toBe(false);
        }
    });
    it('cortesia junto com o sim não atrapalha', () => {
        expect(isCourtesy('obrigada')).toBe(true);
        expect(isCourtesy('Obrigada 🙏')).toBe(true);
        expect(isCourtesy('obrigada mas troca a cor')).toBe(false);
        expect(isCourtesy('Quando chega?')).toBe(false);
    });
});

describe('situação da confirmação (conversa de 06/12 de manhã)', () => {
    it('nome e referência depois do resumo NÃO confirmam o pedido (o erro da manhã)', () => {
        const h = [...manha, { role: 'assistant', content: resumo1 }, { role: 'user', content: 'Meu nome é Maria Silva gomes' }];
        expect(confirmationState(h)).toBe('not_confirmed');
        const h2 = [...h, { role: 'assistant', content: resumo2 }, { role: 'user', content: 'Referência loja de gesso' }];
        expect(confirmationState(h2)).toBe('not_confirmed');
    });
    it('"Sim pode" depois do resumo confirma', () => {
        const h = [...manha, { role: 'assistant', content: 'Ótimo, Maria! Vou atualizar o resumo.' }, { role: 'assistant', content: resumo3 }, { role: 'user', content: 'Sim pode' }];
        expect(confirmationState(h)).toBe('confirmed');
    });
    it('"Sim" + "obrigada" confirma; "Sim" + dado novo não', () => {
        const base = [...manha, { role: 'assistant', content: resumo3 }];
        expect(confirmationState([...base, { role: 'user', content: 'Sim' }, { role: 'user', content: 'obrigada' }])).toBe('confirmed');
        expect(confirmationState([...base, { role: 'user', content: 'Sim' }, { role: 'user', content: 'Rua 7' }])).toBe('not_confirmed');
    });
    it('sem resumo não há o que confirmar', () => {
        expect(confirmationState(manha)).toBe('none');
    });
    it('pedido já confirmado: no dia seguinte "quando chega?" não reabre o resumo', () => {
        const h = [...manha, { role: 'assistant', content: resumo3 }, { role: 'user', content: 'Sim pode' },
            { role: 'assistant', content: 'Obrigada, Maria! Seu pedido foi confirmado! 🎉' }, { role: 'user', content: 'Bom dia, quando chega?' }];
        expect(confirmationState(h)).toBe('none');
    });
    it('dúvida no meio: só confirma quando a IA pergunta de novo', () => {
        const base = [...manha, { role: 'assistant', content: resumo3 }, { role: 'user', content: 'Quando chega?' }];
        expect(confirmationState(base)).toBe('not_confirmed');
        const semPergunta = [...base, { role: 'assistant', content: 'Chega em 1 a 2 dias!' }, { role: 'user', content: 'ok' }];
        expect(confirmationState(semPergunta)).toBe('none');
        const comPergunta = [...base, { role: 'assistant', content: 'Chega em 1 a 2 dias! Posso confirmar seu pedido?' }, { role: 'user', content: 'Pode' }];
        expect(confirmationState(comPergunta)).toBe('confirmed');
    });
});

describe('o resumo é conferido antes de sair', () => {
    it('pega tudo o que faltou no resumo da manhã, na ordem da venda', () => {
        expect(summaryProblems(resumo1, { ...divaSlim, history: manha })).toEqual([
            'tamanho (P, M, G, GG, XG)', 'cor (preto, nudes, rosa)', 'nome completo', 'ponto de referência',
        ]);
    });
    it('resumo completo passa', () => {
        const h = [...manha,
            { role: 'assistant', content: 'Qual cor você prefere?' }, { role: 'user', content: 'G preta' },
            { role: 'assistant', content: 'Qual seu nome completo?' }, { role: 'user', content: 'Maria Silva Gomes' },
            { role: 'assistant', content: 'Tem algum ponto de referência perto da sua casa?' }, { role: 'user', content: 'não tem' },
        ];
        expect(summaryProblems(resumo('Maria Silva Gomes', 'sem referência', 'Body Modelador DivaSlim — G, preta'), { ...divaSlim, history: h })).toEqual([]);
    });
    it('nome do perfil do WhatsApp que a cliente não disse não vale', () => {
        expect(summaryProblems(resumo('Rafael Barros', 'loja de gesso', 'Body — G, preto'), { ...divaSlim, history: manha })).toEqual(['nome completo']);
    });
    it('endereço sem número da casa', () => {
        const semNumero = resumo3.replace('Avenida Santa Isabel, 50,', 'Avenida Santa Isabel,').replace('Body Modelador DivaSlim', 'Body — M, rosa');
        const h = [...manha, { role: 'user', content: 'Maria Silva Gomes' }];
        expect(summaryProblems(semNumero, { ...divaSlim, history: h })).toEqual(['número da casa']);
    });
    it('produto sem tamanho e cor: não cobra tamanho nem cor', () => {
        const h = [...manha, { role: 'user', content: 'Maria Silva Gomes' }];
        expect(summaryProblems(resumo3, { history: h })).toEqual([]);
    });
    it('instrução para refazer e pergunta pronta pedem no máximo 2 coisas', () => {
        const problems = summaryProblems(resumo1, { ...divaSlim, history: manha });
        expect(summaryRetryInstruction(problems)).toContain('NÃO mande o resumo agora');
        expect(missingDataQuestion(problems)).toBe('Antes de eu fechar seu pedido, me diz só qual tamanho você quer (P, M, G, GG, XG) e qual cor você prefere (preto, nudes, rosa)? 😊');
        expect(missingDataQuestion(['ponto de referência'])).toContain('ponto de referência perto da sua casa');
        expect(missingDataQuestion(['produto'])).toBeNull();
    });
});

describe('o que a IA fica sabendo sobre o pedido', () => {
    const order = { produto: 'Body Modelador DivaSlim', variacao: 'G, preto', valor_total: 99.99 } as OrderData;
    it('só pode dizer "confirmado" com o pedido registrado', () => {
        expect(orderGateContext('confirmed', { status: 'created', order })).toContain('[PEDIDO REGISTRADO]');
        expect(orderGateContext('confirmed', { status: 'created', order })).toContain('G, preto');
        const faltando = orderGateContext('confirmed', { status: 'missing', order, missing: ['tamanho (P, M)'] });
        expect(faltando).toContain('[PEDIDO NÃO REGISTRADO]');
        expect(faltando).toContain('falta: tamanho (P, M)');
        expect(orderGateContext('not_confirmed', null)).toContain('[PEDIDO AINDA NÃO REGISTRADO]');
        expect(orderGateContext('none', null)).toBe('');
    });
    it('quem já comprou: avisa se ainda não foi confirmado para ela', () => {
        const semAviso = [...manha, { role: 'assistant', content: resumo3 }, { role: 'user', content: 'Sim pode' }, { role: 'user', content: 'obrigada' }];
        expect(buyerContext(semAviso, false)).toContain('Ela ainda não foi avisada');
        const comAviso = [...semAviso, { role: 'assistant', content: 'Obrigada, Maria! Seu pedido foi confirmado! 🎉' }];
        expect(buyerContext(comAviso, false)).not.toContain('Ela ainda não foi avisada');
        expect(buyerContext(comAviso, true)).toContain('mudar ou cancelar');
    });
    it('reconhece pedido de mudança de quem já comprou', () => {
        expect(isChangeRequest('Quero trocar a cor pra rosa')).toBe(true);
        expect(isChangeRequest('quero cancelar')).toBe(true);
        expect(isChangeRequest('obrigada, aguardo')).toBe(false);
        const alerta = formatChangeRequestAlert('5598999990000', 'Maria', 'troca pra rosa', 'https://codcontrolpro.bond/dashboard/chat?contactId=abc');
        expect(alerta).toContain('MUDANÇA NO PEDIDO');
        expect(alerta).toContain('"troca pra rosa"');
    });
    it('alerta ao dono diz se foi a IA que falou "confirmado"', () => {
        expect(formatOrderMismatchAlert('559', 'Maria', 'erro', null, false)).toContain('A cliente confirmou o pedido, mas o sistema não conseguiu salvar.');
        expect(formatOrderMismatchAlert('559', 'Maria', 'erro', null)).toContain('A IA disse à cliente');
    });
});

describe('tamanho, cor e valor do pedido', () => {
    it('aceita "preta" para Preto e "nude" para Nudes', () => {
        expect(matchesOption('Body G preta', ['preto'])).toBe(true);
        expect(matchesOption('cor nude', ['nudes'])).toBe(true);
        expect(matchesOption('GG', ['G'])).toBe(false);
        expect(matchesOption('preto', ['P', 'M'])).toBe(false);
    });
    it('lê tamanho, cor e valor do resumo que a cliente confirmou', () => {
        const r = resumo3.replace('Body Modelador DivaSlim', 'Body Modelador DivaSlim — G, preta');
        expect(summaryFacts(r, divaSlim)).toEqual({ variation: 'G, preto', total: 99.99 });
        expect(summaryFacts(resumo3, divaSlim)).toEqual({ variation: null, total: 99.99 });
        expect(lastOrderSummary([...manha, { role: 'assistant', content: resumo1 }, { role: 'assistant', content: resumo3 }])).toBe(resumo3);
    });
    it('confere a variação com as opções da ficha', () => {
        expect(variationComplete('G, Preta', divaSlim)).toBe(true);
        expect(variationComplete('G', divaSlim)).toBe(false);
        expect(variationComplete(null, {})).toBe(true);
    });
    it('produto sem tamanho e cor registra normalmente', () => {
        const o: OrderData = {
            nome: 'Maria Silva', cpf: null, cep: '65073-735', rua: 'Avenida Santa Isabel', numero: '50', complemento: null,
            bairro: 'Vila Vicente Fialho', cidade: 'São Luís', estado: 'MA', ponto_referencia: 'loja de gesso',
            produto: 'Creme X', variacao: null, quantidade: 1, valor_total: 99.99, usou_promocao: false,
            preferencia_entrega: null, observacoes: null, cliente_confirmou: true,
        };
        expect(missingOrderFields(o, { sizes: [], colors: [] })).toEqual([]);
        expect(missingOrderFields(o, divaSlim)).toEqual(['tamanho (P, M, G, GG, XG)', 'cor (preto, nudes, rosa)']);
    });
});

describe('balões e regras do fechamento', () => {
    it('"o endereço é:" vai junto com o resumo', () => {
        const reply = `Perfeito! Agora, só para confirmar, o endereço é:\n\n${resumo3}`;
        expect(splitIntoBubbles(reply, 'Resumo do pedido')).toEqual([`Perfeito! Agora, só para confirmar, o endereço é:\n\n${resumo3}`]);
        expect(splitIntoBubbles('Oi!\n\nTudo bem?', 'Resumo do pedido')).toEqual(['Oi!', 'Tudo bem?']);
    });
    it('a IA só fala "confirmado" com o aviso do sistema e pergunta a referência', () => {
        expect(ORDER_CLOSING_GUARD).toContain('quando o sistema avisar [PEDIDO REGISTRADO]');
        expect(ORDER_CLOSING_GUARD).toContain('só escreva "sem referência" se ela disser que não tem');
        expect(ORDER_CLOSING_GUARD).toContain('Nunca escreva campos entre colchetes');
    });
});
