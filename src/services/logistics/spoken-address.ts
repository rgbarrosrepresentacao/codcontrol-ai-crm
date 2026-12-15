/**
 * CEP pelo endereço falado: a cliente não sabe o CEP (ou não sabe escrever) e fala
 * cidade, bairro e rua. O CRM procura nos Correios (ViaCEP) e escolhe o CEP certo.
 * Funções puras (sem banco nem internet), para testar.
 */
import { foldText, formatCep, type CepAddress } from './coverage';

/** Endereço que a IA separou do que a cliente falou. */
export interface SpokenAddress {
    rua: string | null;
    numero: string | null;
    bairro: string | null;
    cidade: string | null;
    uf: string | null;
}

/** Uma linha da busca por endereço do ViaCEP. */
export interface ViaCepRow {
    cep: string;
    logradouro: string;
    complemento?: string;
    /** Preenchido em CEP de prédio ou empresa (grande usuário). */
    unidade?: string;
    bairro: string;
    localidade: string;
    uf: string;
}

export type AddressPick =
    | { status: 'found'; address: CepAddress }
    | { status: 'ambiguous'; ask: 'bairro' | 'numero' | 'referencia'; options: string[] }
    | { status: 'not_found' };

/** CEP achado e guardado na cliente (contacts.address_lookup). */
export interface StoredAddressLookup extends CepAddress { at: string }

const STORED_DAYS = 7;

/* ─── Nome da rua ───────────────────────────────────────────────────────── */

const STREET_TYPES = /^(rua|r|avenida|av|travessa|tv|trav|alameda|al|estrada|est|rodovia|rod|praca|pca|largo|beco|viela|vila|passagem|ladeira|servidao|quadra|qd)\b\.?\s*/;
const UNITS: Record<string, number> = {
    um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
    onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19,
};
const TENS: Record<string, number> = { vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90 };

/** "vinte e um" → "21" (o ViaCEP tem tanto "Rua 20" quanto "Rua Vinte"). */
function numberWords(s: string): string {
    return s.replace(/\b(vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa)(?: e (um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove))?\b|\b(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove)\b/g,
        (_m, ten?: string, unit?: string, alone?: string) => String(ten ? TENS[ten] + (unit ? UNITS[unit] : 0) : UNITS[alone as string]));
}

/** Nome da rua para comparar: sem acento, sem "Rua/Av.", números por extenso viram dígitos. */
export function streetKey(s: string | null | undefined): string {
    let t = foldText(s || '').replace(/[.,;:()"'-]/g, ' ').replace(/\s+/g, ' ').trim();
    t = t.replace(STREET_TYPES, '');
    t = numberWords(t);
    return t.replace(/\b(de|da|do|das|dos|e)\b/g, ' ').replace(/\s+/g, ' ').trim();
}

const tokens = (s: string) => s.split(' ').filter(Boolean);

/** Mesma rua? exata = igual; parcial = um nome contém o outro inteiro ("Joao Pessoa" e "Presidente Joao Pessoa"). */
function streetMatch(spoken: string, official: string): 'exata' | 'parcial' | null {
    if (!spoken || !official) return null;
    if (spoken === official) return 'exata';
    const a = tokens(spoken);
    const b = tokens(official);
    const [small, big] = a.length <= b.length ? [a, b] : [b, a];
    // Rua de número só vale exata ("20" não pode virar "201").
    if (small.every(t => /^\d+$/.test(t))) return null;
    if (small.length && small.every(t => big.includes(t))) return 'parcial';
    return null;
}

const BAIRRO_NOISE = new Set(['jardim', 'jd', 'vila', 'vl', 'parque', 'pq', 'conjunto', 'conj', 'residencial', 'res', 'bairro', 'setor', 'nucleo', 'loteamento', 'cidade', 'nova', 'novo']);

function bairroMatch(spoken: string | null, official: string): boolean {
    if (!spoken) return true;
    const a = foldText(spoken).replace(/[.,()-]/g, ' ');
    const b = foldText(official).replace(/[.,()-]/g, ' ');
    if (!b) return false;
    if (a.includes(b) || b.includes(a)) return true;
    const strong = (s: string) => tokens(numberWords(s)).filter(t => t.length > 2 && !BAIRRO_NOISE.has(t));
    const sa = strong(a);
    const sb = new Set(strong(b));
    return sa.length > 0 && sa.some(t => sb.has(t));
}

/* ─── Faixa de numeração ("de 1 a 999 - lado ímpar") ────────────────────── */

export function inNumberRange(complemento: string | null | undefined, numero: string | null | undefined): boolean | null {
    const c = foldText(complemento || '');
    const n = parseInt((numero || '').replace(/\D/g, ''), 10);
    if (!c || !Number.isFinite(n)) return null;
    let min = -Infinity;
    let max = Infinity;
    let found = false;
    const range = c.match(/de (\d+) (?:a|ate) (\d+)/);
    const from = c.match(/de (\d+) (?:ao|a) fim/);
    const upTo = c.match(/^ate (\d+)/);
    if (range) { min = +range[1]; max = +range[2]; found = true; }
    else if (from) { min = +from[1]; found = true; }
    else if (upTo) { max = +upTo[1]; found = true; }
    if (!found) return null;
    if (n < min || n > max) return false;
    if (/lado par/.test(c) && n % 2 !== 0) return false;
    if (/lado impar/.test(c) && n % 2 === 0) return false;
    return true;
}

/* ─── Escolha do CEP ────────────────────────────────────────────────────── */

const toAddress = (r: ViaCepRow): CepAddress => ({
    cep: formatCep(r.cep),
    street: r.logradouro?.trim() || null,
    neighborhood: r.bairro?.trim() || null,
    city: r.localidade.trim(),
    uf: r.uf.trim().toUpperCase(),
});

/** Escolhe o CEP certo entre o que os Correios acharam para a rua. */
export function pickCep(rows: ViaCepRow[], spoken: SpokenAddress): AddressPick {
    const key = streetKey(spoken.rua);
    if (!key) return { status: 'not_found' };
    const scored = rows.map(r => ({ r, m: streetMatch(key, streetKey(r.logradouro)) })).filter(x => x.m);
    const exact = scored.filter(x => x.m === 'exata').map(x => x.r);
    let cands = exact.length ? exact : scored.map(x => x.r);
    if (!cands.length) return { status: 'not_found' };
    // CEP de prédio/empresa só se a rua não tiver CEP próprio (entrega é na casa dela).
    const streetRows = cands.filter(r => !(r.unidade || '').trim());
    if (streetRows.length) cands = streetRows;

    const sameBairro = cands.filter(r => bairroMatch(spoken.bairro, r.bairro));
    if (spoken.bairro) {
        if (!sameBairro.length) return { status: 'ambiguous', ask: 'bairro', options: distinct(cands.map(r => r.bairro)) };
        cands = sameBairro;
    }

    const ceps = () => distinct(cands.map(r => r.cep));
    if (ceps().length > 1 && spoken.numero) {
        const byNumber = cands.filter(r => inNumberRange(r.complemento, spoken.numero) === true);
        if (byNumber.length) cands = byNumber;
    }
    if (ceps().length === 1) return { status: 'found', address: toAddress(cands[0]) };

    const bairros = distinct(cands.map(r => r.bairro));
    if (bairros.length > 1 && !spoken.bairro) return { status: 'ambiguous', ask: 'bairro', options: bairros };
    // Já tem bairro e número e ainda não deu: não repete a pergunta, pede uma referência.
    return { status: 'ambiguous', ask: spoken.numero ? 'referencia' : 'numero', options: [] };
}

function distinct(list: (string | null | undefined)[]): string[] {
    return [...new Set(list.map(s => (s || '').trim()).filter(Boolean))];
}

/* ─── Quando procurar ───────────────────────────────────────────────────── */

const ADDRESS_WORDS = /\b(rua|r\.|avenida|av\.?|travessa|alameda|estrada|rodovia|bairro|quadra|conjunto|residencial|loteamento|endereco|moro|mora|minha casa|perto d[oa])\b/;
const ASKED_ADDRESS = /\b(cep|endereco|bairro|rua|cidade)\b/;

/**
 * Vale procurar o CEP pelo endereço nesta mensagem?
 * Só na hora do endereço: sem CEP digitado e com cara de endereço (ou logo depois da IA pedir o CEP/endereço).
 */
export function shouldLookupAddress(o: {
    deliverySale: boolean;
    alreadyBuyer: boolean;
    typedCep: boolean;
    lastUserMessage: string;
    lastAssistantMessages: string[];
}): boolean {
    if (!o.deliverySale || o.alreadyBuyer || o.typedCep) return false;
    const msg = foldText(o.lastUserMessage || '');
    if ((msg.match(/[a-z]/g) || []).length < 6) return false;
    if (ADDRESS_WORDS.test(msg)) return true;
    return o.lastAssistantMessages.some(m => ASKED_ADDRESS.test(foldText(m || '')));
}

/** A mensagem traz um endereço novo (procura de novo mesmo com um CEP já guardado). */
export function mentionsAddress(message: string): boolean {
    return ADDRESS_WORDS.test(foldText(message || ''));
}

/** CEP guardado ainda vale? (7 dias) */
export function storedLookupValid(v: unknown, now: Date = new Date()): StoredAddressLookup | null {
    if (!v || typeof v !== 'object') return null;
    const s = v as Partial<StoredAddressLookup>;
    if (!s.cep || !s.city || !s.uf || !s.at) return null;
    const age = now.getTime() - new Date(s.at).getTime();
    if (!Number.isFinite(age) || age > STORED_DAYS * 86_400_000) return null;
    return s as StoredAddressLookup;
}

/* ─── O que a IA recebe ─────────────────────────────────────────────────── */

export function spokenAddressContext(r: AddressPick | { status: 'no_city' } | { status: 'no_street' } | { status: 'stored'; address: CepAddress }): string {
    switch (r.status) {
        case 'found':
        case 'stored': {
            const a = r.address;
            const place = [a.street, a.neighborhood, `${a.city}/${a.uf}`].filter(Boolean).join(', ');
            return [
                `[CEP ACHADO PELO ENDEREÇO QUE A CLIENTE FALOU] O sistema achou nos Correios: ${place} — CEP ${a.cep}.`,
                'A cliente NÃO precisa falar nem escrever o CEP. Se ela ainda não confirmou este endereço, confirme UMA VEZ, de um jeito simples (ex.: "Achei aqui: rua, bairro e cidade. É aí mesmo?"). Se ela disser que não, peça de novo o bairro e o nome da rua.',
                `Use o CEP ${a.cep} no resumo do pedido.`,
            ].join(' ');
        }
        case 'ambiguous':
            if (r.ask === 'bairro') return `[BUSCA DE CEP PELO ENDEREÇO] Essa rua existe em mais de um bairro${r.options.length && r.options.length <= 6 ? ` (${r.options.join(', ')})` : ''}. Pergunte com carinho qual é o bairro dela. Não peça o CEP.`;
            if (r.ask === 'numero') return '[BUSCA DE CEP PELO ENDEREÇO] Essa rua tem mais de um CEP. Pergunte o número da casa (e o bairro, se ela ainda não disse). Não peça o CEP.';
            return '[BUSCA DE CEP PELO ENDEREÇO] Essa rua é grande e tem vários CEPs: não deu para achar o certo só com rua, bairro e número. Peça um ponto de referência perto (mercado, escola, praça) ou se alguém perto dela sabe o CEP. Se não der, ofereça chamar uma pessoa da equipe para ajudar.';
        case 'no_city':
            return '[BUSCA DE CEP PELO ENDEREÇO] Para achar o CEP falta a cidade (e o estado). Pergunte em qual cidade e estado é a entrega. Não peça o CEP.';
        case 'no_street':
            return '[BUSCA DE CEP PELO ENDEREÇO] Para achar o CEP falta o nome da rua e o bairro. Peça para ela falar o nome da rua e o bairro. Não peça o CEP.';
        case 'not_found':
            return '[BUSCA DE CEP PELO ENDEREÇO] Não achei essa rua nos Correios. Peça com carinho para ela repetir o nome da rua, o bairro e a cidade (pode ser por áudio), ou um ponto de referência perto. Se ela já repetiu e ainda não deu, ofereça chamar uma pessoa da equipe para ajudar.';
    }
}
