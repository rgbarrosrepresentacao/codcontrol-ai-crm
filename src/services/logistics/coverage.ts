/**
 * Cobertura de entrega por produto (funções puras, testáveis).
 * A lista vem da ficha do produto (campo "Cidades onde a Logzz entrega").
 * Lista vazia = entrega em todo o Brasil (sem conferência).
 */

export const UFS = [
    'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
    'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;

export interface CoverageList {
    cities: { city: string; uf: string | null }[];
    states: string[]; // UF inteira atendida
}

export interface CepAddress {
    cep: string;           // 00000-000
    street: string | null;
    neighborhood: string | null;
    city: string;
    uf: string;
}

export type CepLookup =
    | { status: 'ok'; address: CepAddress }
    | { status: 'invalid'; cep: string }
    | { status: 'unavailable'; cep: string };

/** A IA já falou essa rua nesta conversa? (então não pergunta "é essa rua?" de novo) */
export function streetAlreadyAsked(history: { role: string; content: string | null }[], street: string | null | undefined): boolean {
    const s = foldText(street || '');
    if (s.length < 4) return false;
    return history.some(m => m.role === 'assistant' && foldText(m.content || '').includes(s));
}

export function foldText(s: string): string {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const isUF = (s: string) => (UFS as readonly string[]).includes(s.toUpperCase());

function parseEntry(raw: string): { city: string; uf: string | null } | null {
    const t = raw.trim().replace(/\s+/g, ' ');
    if (!t) return null;
    const m = t.match(/^(.+?)[\s,/–-]+([A-Za-z]{2})$/);
    if (m && isUF(m[2])) return { city: m[1].trim(), uf: m[2].toUpperCase() };
    return { city: t, uf: null };
}

/**
 * Aceita uma cidade por linha ("São Paulo - SP", "Guarulhos/SP", "Osasco"),
 * listas com ponto e vírgula, cidades separadas por vírgula numa linha, e
 * "SP" sozinho para o estado inteiro.
 */
export function parseCoverageList(text: string | null | undefined): CoverageList {
    const out: CoverageList = { cities: [], states: [] };
    const lines = (text || '').split(/[\n;]+/).map(l => l.trim()).filter(Boolean);
    for (const line of lines) {
        if (isUF(line)) { out.states.push(line.toUpperCase()); continue; }
        const parts = line.split(',').map(p => p.trim()).filter(Boolean);
        if (parts.length <= 1) {
            const e = parseEntry(line);
            if (e) out.cities.push(e);
            continue;
        }
        // "SP, RJ, MG" = estados inteiros
        if (parts.every(isUF)) { out.states.push(...parts.map(p => p.toUpperCase())); continue; }
        // "São Paulo, SP" = uma cidade com o estado; "São Paulo/SP, Natal/RN, Osasco" = várias cidades.
        // Um estado sozinho no meio da lista ("Contagem, MG") vai para a cidade de antes.
        for (const part of parts) {
            const prev = out.cities[out.cities.length - 1];
            if (isUF(part) && prev && !prev.uf) { prev.uf = part.toUpperCase(); continue; }
            if (isUF(part)) continue;
            const e = parseEntry(part);
            if (e) out.cities.push(e);
        }
    }
    return out;
}

export function hasCoverageRestriction(list: CoverageList): boolean {
    return list.cities.length > 0 || list.states.length > 0;
}

/** true = entrega; false = não entrega; null = produto sem restrição cadastrada. */
export function isCovered(list: CoverageList, city: string | null | undefined, uf: string | null | undefined): boolean | null {
    if (!hasCoverageRestriction(list)) return null;
    const c = foldText(city || '');
    const u = (uf || '').toUpperCase();
    if (u && list.states.includes(u)) return true;
    if (!c) return false;
    return list.cities.some(e => foldText(e.city) === c && (!e.uf || !u || e.uf === u));
}

/** Acha um CEP no texto (8 dígitos, com ou sem traço/ponto), sem pegar pedaço de telefone. */
export function extractCep(text: string | null | undefined): string | null {
    const t = text || '';
    const m = t.match(/(?<![\d])(\d{2})\.?(\d{3})[-\s.]?(\d{3})(?![\d])/);
    if (m) return `${m[1]}${m[2]}${m[3]}`;
    // Zero a mais no CEP geral da cidade ("55380.0000", "55380-0000"): vira 55380-000.
    // Só com o final todo zero, para não adivinhar outros números.
    const z = t.match(/(?<![\d])(\d{2})\.?(\d{3})[-\s.]?0000(?![\d])/);
    return z ? `${z[1]}${z[2]}000` : null;
}

export function formatCep(digits: string): string {
    const d = digits.replace(/\D/g, '');
    return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : digits;
}

/** Cidades/estados atendidos em texto ("Belo Horizonte/MG, Contagem/MG, estado SP"). */
export function coverageLabel(list: CoverageList | undefined): string {
    if (!list) return '';
    return [
        ...list.cities.map(c => (c.uf ? `${c.city}/${c.uf}` : c.city)),
        ...list.states.map(s => `todo o estado ${s}`),
    ].join(', ');
}

/** Texto que entra no contexto da IA (prioridade máxima) depois da consulta. */
export function buildCepContext(lookup: CepLookup, covered: boolean | null, coverage?: CoverageList, options: { ownWay?: boolean; streetAsked?: boolean } = {}): string {
    if (lookup.status === 'unavailable') return '';
    if (lookup.status === 'invalid') {
        return `[CONSULTA DE CEP] O CEP ${formatCep(lookup.cep)} NÃO existe nos Correios. Peça com gentileza para a cliente conferir o CEP. Não faça o resumo do pedido com esse CEP.`;
    }
    const a = lookup.address;
    const place = `${a.city}/${a.uf}`;
    const parts = [a.street, a.neighborhood, place].filter(Boolean).join(', ');
    const generic = !a.street;
    // "Do meu jeito": sem conferência de entrega; só pergunta do endereço se não bater com o que ela disse.
    if (options.ownWay && covered !== false) {
        return `[CONSULTA DE CEP — DADOS OFICIAIS DOS CORREIOS] CEP ${a.cep} = ${parts}. Use no endereço do resumo. NÃO peça para ela confirmar o CEP nem a rua: só pergunte se o que ela escreveu for diferente disso (outra rua ou cidade) ou se faltar o número da casa.`;
    }
    const lines = [`[CONSULTA DE CEP — DADOS OFICIAIS DOS CORREIOS] CEP ${a.cep} = ${parts}.`];
    if (covered === false) {
        lines.push(`❌ NÃO entregamos em ${place} para este produto. Diga com gentileza que infelizmente ainda não entregamos nesse endereço e que em breve pode ser que a entrega chegue aí. Se a ficha tiver uma opção para quem está fora da área (por exemplo, envio pelos Correios com pagamento antecipado e um link), ofereça essa opção exatamente como está na ficha. Se não tiver, pergunte se ela tem outro endereço para receber (trabalho, parente) em outra cidade. NÃO faça o resumo e NÃO confirme pedido para este endereço.`);
        const served = coverageLabel(coverage);
        lines.push(served
            ? `As ÚNICAS cidades atendidas são: ${served}. Se for citar cidades, cite só estas. NUNCA diga que entregamos em outra cidade (nem em cidades vizinhas à dela).`
            : 'NUNCA cite nomes de cidades onde entregamos (você não tem a lista aqui).');
        return lines.join('\n');
    }
    if (covered === true) lines.push(`✅ Entregamos em ${place}.`);
    lines.push('Use estes dados oficiais no resumo (cidade e estado; rua e bairro se vierem). Se a cliente tiver dito outra cidade ou bairro, confirme com ela qual está certo.');
    if (generic) {
        lines.push('Este é um CEP geral da cidade (sem rua): peça rua, número e bairro normalmente.');
    } else if (options.streetAsked) {
        lines.push(`Este CEP é de uma rua só: ${a.street}${a.neighborhood ? `, bairro ${a.neighborhood}` : ''}. Você JÁ falou essa rua para ela nesta conversa: NÃO pergunte de novo a rua, o bairro nem o CEP; considere confirmados, a não ser que ela tenha dito que é outra rua (aí explique que esse CEP é da ${a.street} e peça para conferir o CEP). Peça só o que ainda falta.`);
    } else {
        lines.push(`Este CEP é de uma rua só: ${a.street}${a.neighborhood ? `, bairro ${a.neighborhood}` : ''}. NÃO pergunte a rua nem o bairro: confirme com ela UMA VEZ SÓ ("Esse CEP é da ${a.street}, certo?") e peça só o número da casa. Se no histórico ela já confirmou essa rua, NÃO confirme de novo: siga pedindo só o que ainda falta. Se ela disser outra rua, explique com gentileza que esse CEP é da ${a.street} e peça para conferir o CEP, porque o entregador se guia por ele. Se mesmo assim ela confirmar a outra rua, siga com o endereço dela.`);
    }
    return lines.join('\n');
}
