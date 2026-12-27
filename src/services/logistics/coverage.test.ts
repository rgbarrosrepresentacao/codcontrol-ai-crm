import { describe, it, expect } from 'vitest';
import { parseCoverageList, isCovered, extractCep, buildCepContext, hasCoverageRestriction, streetAlreadyAsked, type CepLookup } from './coverage';
import { formatProductSheet, type Product } from '@/services/whatsapp/product-sheet';

describe('lista de cidades atendidas', () => {
    it('entende os formatos comuns', () => {
        const list = parseCoverageList('São Paulo - SP\nGuarulhos/SP\nOsasco, Barueri; Cotia\nRJ\nBelo Horizonte, MG');
        expect(list.states).toEqual(['RJ']);
        expect(list.cities).toEqual([
            { city: 'São Paulo', uf: 'SP' },
            { city: 'Guarulhos', uf: 'SP' },
            { city: 'Osasco', uf: null },
            { city: 'Barueri', uf: null },
            { city: 'Cotia', uf: null },
            { city: 'Belo Horizonte', uf: 'MG' },
        ]);
    });
    it('vazio = sem restrição (entrega em todo o Brasil)', () => {
        expect(hasCoverageRestriction(parseCoverageList(''))).toBe(false);
        expect(isCovered(parseCoverageList(null), 'Qualquer', 'MA')).toBeNull();
    });
    it('confere cidade e estado sem ligar para acento ou maiúscula', () => {
        const list = parseCoverageList('São Luís - MA\nSP');
        expect(isCovered(list, 'Sao Luis', 'MA')).toBe(true);
        expect(isCovered(list, 'São Bernardo', 'MA')).toBe(false);
        expect(isCovered(list, 'Campinas', 'SP')).toBe(true); // estado inteiro
        expect(isCovered(list, 'São Luís', 'PI')).toBe(false); // mesma cidade, outro estado
    });
});

describe('lista salva numa linha só, separada por vírgula (erro de 12/12)', () => {
    // Era assim que a ficha estava: a linha inteira virava UMA cidade e todo CEP dava "não entrega".
    const saved = 'São Paulo/SP, Guarulhos/SP, Osasco/SP, Goiânia/GO, Aparecida de Goiânia/GO, Natal/RN, Parnamirim/RN, Indaial/SC';
    const list = parseCoverageList(saved);
    it('lê cada cidade separada', () => {
        expect(list.cities).toHaveLength(8);
        expect(list.cities[0]).toEqual({ city: 'São Paulo', uf: 'SP' });
        expect(list.cities[7]).toEqual({ city: 'Indaial', uf: 'SC' });
    });
    it('Natal (CEP 59052-480) e Goiânia (CEP 74740-410) entregam', () => {
        expect(isCovered(list, 'Natal', 'RN')).toBe(true);
        expect(isCovered(list, 'Goiânia', 'GO')).toBe(true);
    });
    it('cidade fora da lista continua fora', () => {
        expect(isCovered(list, 'Manaus', 'AM')).toBe(false);
    });
    it('"São Paulo, SP" ainda é uma cidade só, e "SP, RJ" são estados', () => {
        expect(parseCoverageList('São Paulo, SP').cities).toEqual([{ city: 'São Paulo', uf: 'SP' }]);
        expect(parseCoverageList('SP, RJ').states).toEqual(['SP', 'RJ']);
        expect(parseCoverageList('Contagem, MG, Betim, MG').cities).toEqual([{ city: 'Contagem', uf: 'MG' }, { city: 'Betim', uf: 'MG' }]);
    });
});

describe('achar o CEP na mensagem', () => {
    it('pega CEP com e sem traço e ignora telefone', () => {
        expect(extractCep('meu cep é 65550-000')).toBe('65550000');
        expect(extractCep('65550000')).toBe('65550000');
        expect(extractCep('Cep 55380.0000')).toBe('55380000');
        expect(extractCep('55380-0000')).toBe('55380000');
        expect(extractCep('553800001')).toBeNull();
        expect(extractCep('55380-1234')).toBeNull();
        expect(extractCep('CEP 01.310-100')).toBe('01310100');
        expect(extractCep('meu zap 98988887777')).toBeNull();
        expect(extractCep('número 265')).toBeNull();
    });
});

describe('o que a IA recebe depois da consulta', () => {
    const ok: CepLookup = { status: 'ok', address: { cep: '65550-000', street: null, neighborhood: null, city: 'São Bernardo', uf: 'MA' } };
    it('fora da área: avisa com gentileza e proíbe o resumo', () => {
        const ctx = buildCepContext(ok, false);
        expect(ctx).toContain('São Bernardo/MA');
        expect(ctx).toContain('NÃO entregamos');
        expect(ctx).toContain('NÃO faça o resumo');
    });
    it('fora da área: só cita as cidades cadastradas (teste de 06/12 inventou "São Luís")', () => {
        const ctx = buildCepContext(ok, false, parseCoverageList('Belo Horizonte/MG; Contagem/MG; SP'));
        expect(ctx).toContain('As ÚNICAS cidades atendidas são: Belo Horizonte/MG, Contagem/MG, todo o estado SP');
        expect(ctx).toContain('NUNCA diga que entregamos em outra cidade');
        expect(buildCepContext(ok, false)).toContain('NUNCA cite nomes de cidades');
    });
    it('dentro da área: manda usar os dados oficiais e confirmar cidade diferente', () => {
        const ctx = buildCepContext(ok, true);
        expect(ctx).toContain('Entregamos em São Bernardo/MA');
        expect(ctx).toContain('confirme com ela qual está certo');
        expect(ctx).toContain('CEP geral da cidade');
    });
    it('CEP de rua: confirma a rua uma vez só (teste de 06/12 confirmou duas vezes)', () => {
        const rua: CepLookup = { status: 'ok', address: { cep: '30130-000', street: 'Avenida Afonso Pena', neighborhood: 'Centro', city: 'Belo Horizonte', uf: 'MG' } };
        const ctx = buildCepContext(rua, true);
        expect(ctx).toContain('UMA VEZ SÓ');
        expect(ctx).toContain('já confirmou essa rua, NÃO confirme de novo');
    });
    it('rua que a IA já falou não é perguntada de novo (27/12: repetia em toda mensagem)', () => {
        const rua: CepLookup = { status: 'ok', address: { cep: '01001-000', street: 'Praça da Sé', neighborhood: 'Sé', city: 'São Paulo', uf: 'SP' } };
        const history = [{ role: 'assistant', content: 'Esse CEP é da praça da se, certo?' }, { role: 'user', content: 'quero a preta' }];
        expect(streetAlreadyAsked(history, 'Praça da Sé')).toBe(true);
        expect(streetAlreadyAsked([{ role: 'user', content: 'Praça da Sé' }], 'Praça da Sé')).toBe(false);
        const ctx = buildCepContext(rua, true, undefined, { streetAsked: true });
        expect(ctx).toContain('NÃO pergunte de novo a rua');
        expect(ctx).not.toContain('UMA VEZ SÓ');
    });
    it('CEP que não existe: pede para conferir', () => {
        expect(buildCepContext({ status: 'invalid', cep: '99999999' }, null)).toContain('NÃO existe nos Correios');
    });
    it('ViaCEP fora do ar: não atrapalha o atendimento', () => {
        expect(buildCepContext({ status: 'unavailable', cep: '65550000' }, null)).toBe('');
    });
});

describe('ficha com área de entrega', () => {
    const base = {
        id: 'p', user_id: 'u', campaign_id: 'c', name: 'Produto', sku: null, status: 'teste', description: null, benefits: null,
        regular_price: 100, promo_price: null, offers: null, cost: null, logzz_product_code: null, payment_terms: 'Na entrega',
        delivery_regions: null, delivery_time: '1 a 2 dias', warranty: null, policies: null, availability: null, faqs: null,
        objections: null, approved_arguments: null, approved_proofs: null, use_in_ai: true,
    } as Product;
    it('lista as cidades e pede o CEP primeiro', () => {
        const sheet = formatProductSheet({ ...base, delivery_cities: 'São Luís - MA\nImperatriz - MA' });
        expect(sheet).toContain('ENTREGA SÓ EM ALGUMAS CIDADES: São Luís/MA, Imperatriz/MA.');
        expect(sheet).toContain('peça o CEP PRIMEIRO');
    });
    it('sem lista, não fala de restrição', () => {
        expect(formatProductSheet(base)).not.toContain('ENTREGA SÓ EM');
    });
});
