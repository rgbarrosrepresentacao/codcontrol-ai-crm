import { describe, expect, it } from 'vitest';
import { inNumberRange, mentionsAddress, pickCep, shouldLookupAddress, spokenAddressContext, storedLookupValid, streetKey, type ViaCepRow } from './spoken-address';

// Linhas no formato da busca por endereço do ViaCEP (dados públicos dos Correios).
const row = (cep: string, logradouro: string, bairro: string, complemento = '', localidade = 'São Luís', uf = 'MA'): ViaCepRow => ({ cep, logradouro, bairro, complemento, localidade, uf });

const RUA_20_SLZ: ViaCepRow[] = [
    row('65058-199', 'Rua 20', 'Cidade Operária', '(Unidade 203)'),
    row('65058-304', 'Rua 20', 'Jardim América'),
    row('65058-147', 'Rua 20', 'Cidade Operária', '(Unidade 205)'),
    row('65058-221', 'Rua 201', 'Cidade Operária'),
    row('65072-340', 'Rua Vinte', 'Cohaserma'),
    row('65057-784', 'Rua Vinte', 'São Raimundo'),
];

describe('nome da rua', () => {
    it('tira "Rua/Av." e acento, e número por extenso vira número', () => {
        expect(streetKey('Rua Vinte')).toBe('20');
        expect(streetKey('rua 20')).toBe('20');
        expect(streetKey('Av. São João')).toBe('sao joao');
        expect(streetKey('Travessa Vinte e Um')).toBe('21');
    });
});

describe('escolher o CEP', () => {
    const base = { rua: 'rua vinte', numero: null, bairro: null, cidade: 'São Luís', uf: 'MA' };

    it('com o bairro, acha um CEP só', () => {
        const r = pickCep(RUA_20_SLZ, { ...base, bairro: 'jardim américa' });
        expect(r).toEqual({ status: 'found', address: { cep: '65058-304', street: 'Rua 20', neighborhood: 'Jardim América', city: 'São Luís', uf: 'MA' } });
    });

    it('"Rua 20" não vira "Rua 201"', () => {
        const r = pickCep(RUA_20_SLZ, { ...base, bairro: 'Cohaserma' });
        expect(r.status === 'found' && r.address.cep).toBe('65072-340');
    });

    it('sem bairro, pergunta o bairro e mostra as opções', () => {
        const r = pickCep(RUA_20_SLZ, base);
        expect(r.status).toBe('ambiguous');
        if (r.status === 'ambiguous') {
            expect(r.ask).toBe('bairro');
            expect(r.options).toEqual(expect.arrayContaining(['Cidade Operária', 'Jardim América', 'Cohaserma', 'São Raimundo']));
            expect(r.options).not.toContain(undefined);
        }
    });

    it('bairro que não bate: pergunta de novo', () => {
        expect(pickCep(RUA_20_SLZ, { ...base, bairro: 'Centro' }).status).toBe('ambiguous');
    });

    it('mesma rua e bairro com vários CEPs: decide pelo número da casa', () => {
        const rows = [
            row('01310-100', 'Avenida Paulista', 'Bela Vista', 'de 1 a 610 - lado par', 'São Paulo', 'SP'),
            row('01310-200', 'Avenida Paulista', 'Bela Vista', 'de 1 a 609 - lado ímpar', 'São Paulo', 'SP'),
            row('01311-000', 'Avenida Paulista', 'Bela Vista', 'de 612 a 1510 - lado par', 'São Paulo', 'SP'),
        ];
        const spoken = { rua: 'avenida paulista', bairro: 'bela vista', cidade: 'São Paulo', uf: 'SP' };
        expect(pickCep(rows, { ...spoken, numero: '1000' })).toMatchObject({ status: 'found', address: { cep: '01311-000' } });
        expect(pickCep(rows, { ...spoken, numero: '33' })).toMatchObject({ status: 'found', address: { cep: '01310-200' } });
        expect(pickCep(rows, { ...spoken, numero: null })).toEqual({ status: 'ambiguous', ask: 'numero', options: [] });
    });

    it('prefere o CEP da rua ao de prédio; com número e sem faixa, pede referência', () => {
        const rows = [
            { ...row('01310-919', 'Avenida Paulista', 'Bela Vista', '1728', 'São Paulo', 'SP'), unidade: 'Edifício Ourinvest' },
            row('01310-000', 'Avenida Paulista', 'Bela Vista', 'até 610 - lado par', 'São Paulo', 'SP'),
            row('01311-300', 'Avenida Paulista', 'Bela Vista', 'de 1867 ao fim - lado ímpar', 'São Paulo', 'SP'),
        ];
        const spoken = { rua: 'avenida paulista', bairro: 'bela vista', cidade: 'São Paulo', uf: 'SP' };
        expect(pickCep(rows, { ...spoken, numero: '1728' })).toEqual({ status: 'ambiguous', ask: 'referencia', options: [] });
        expect(pickCep(rows, { ...spoken, numero: '200' })).toMatchObject({ status: 'found', address: { cep: '01310-000' } });
        expect(spokenAddressContext({ status: 'ambiguous', ask: 'referencia', options: [] })).toContain('ponto de referência');
    });

    it('rua que não existe: não achou', () => {
        expect(pickCep(RUA_20_SLZ, { ...base, rua: 'Rua das Flores' })).toEqual({ status: 'not_found' });
        expect(pickCep([], base)).toEqual({ status: 'not_found' });
    });

    it('nome parcial da rua também vale', () => {
        const rows = [row('65000-000', 'Avenida Presidente João Pessoa', 'Centro')];
        expect(pickCep(rows, { ...base, rua: 'joão pessoa', bairro: 'centro' })).toMatchObject({ status: 'found' });
    });
});

describe('faixa de numeração', () => {
    it('entende "de X a Y", "ao fim", "até" e lado par/ímpar', () => {
        expect(inNumberRange('de 1 a 999 - lado ímpar', '35')).toBe(true);
        expect(inNumberRange('de 1 a 999 - lado ímpar', '36')).toBe(false);
        expect(inNumberRange('de 1001 ao fim', '2000')).toBe(true);
        expect(inNumberRange('até 500/501', '600')).toBe(false);
        expect(inNumberRange('(Unidade 203)', '10')).toBeNull();
        expect(inNumberRange('de 1 a 999', null)).toBeNull();
    });
});

describe('quando procurar', () => {
    const base = { deliverySale: true, alreadyBuyer: false, typedCep: false, lastUserMessage: '', lastAssistantMessages: [] as string[] };

    it('procura quando a cliente fala o endereço', () => {
        expect(shouldLookupAddress({ ...base, lastUserMessage: 'moro na rua 20 do jardim américa em São Luís' })).toBe(true);
        expect(shouldLookupAddress({ ...base, lastUserMessage: 'é no jardim américa, São Luís', lastAssistantMessages: ['Qual é o CEP do endereço?'] })).toBe(true);
    });

    it('não procura fora da hora, com CEP digitado, venda por link ou pedido feito', () => {
        expect(shouldLookupAddress({ ...base, lastUserMessage: 'quanto custa o kit?' })).toBe(false);
        expect(shouldLookupAddress({ ...base, typedCep: true, lastUserMessage: 'rua 20' })).toBe(false);
        expect(shouldLookupAddress({ ...base, deliverySale: false, lastUserMessage: 'moro na rua 20' })).toBe(false);
        expect(shouldLookupAddress({ ...base, alreadyBuyer: true, lastUserMessage: 'moro na rua 20' })).toBe(false);
        expect(shouldLookupAddress({ ...base, lastUserMessage: 'sim', lastAssistantMessages: ['Qual o CEP?'] })).toBe(false);
    });

    it('endereço novo na mensagem', () => {
        expect(mentionsAddress('não, é na rua 30')).toBe(true);
        expect(mentionsAddress('sim, é aí')).toBe(false);
    });
});

describe('guardado e o que a IA recebe', () => {
    it('CEP guardado vale 7 dias', () => {
        const now = new Date('2026-12-15T12:00:00Z');
        const v = { cep: '65058-304', street: 'Rua 20', neighborhood: 'Jardim América', city: 'São Luís', uf: 'MA', at: '2026-12-10T12:00:00Z' };
        expect(storedLookupValid(v, now)).toEqual(v);
        expect(storedLookupValid({ ...v, at: '2026-12-01T12:00:00Z' }, now)).toBeNull();
        expect(storedLookupValid(null, now)).toBeNull();
    });

    it('a IA nunca é mandada pedir o CEP de novo', () => {
        const found = spokenAddressContext({ status: 'found', address: { cep: '65058-304', street: 'Rua 20', neighborhood: 'Jardim América', city: 'São Luís', uf: 'MA' } });
        expect(found).toContain('CEP 65058-304');
        expect(found).toContain('NÃO precisa falar nem escrever o CEP');
        for (const s of ['no_city', 'no_street', 'not_found'] as const) expect(spokenAddressContext({ status: s })).not.toMatch(/(?<!Não )peça o CEP/);
        expect(spokenAddressContext({ status: 'ambiguous', ask: 'bairro', options: ['A', 'B'] })).toContain('(A, B)');
    });
});
