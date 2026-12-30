/**
 * Lista própria do dono (colada na tela ou vinda de um arquivo .csv/.txt):
 * separa o número e o nome de cada linha. Só no servidor.
 */
import { phoneKey } from '@/services/whatsapp/rules';

export interface ListEntry {
    /** Só dígitos, com 55 na frente. */
    phone: string;
    /** Mesmo código para o número com e sem o 9. */
    key: string;
    name: string | null;
}

export interface ParsedList { entries: ListEntry[]; invalid: number; repeated: number }

const NUMBER_CHUNK = /\+?\(?\d[\d\s().-]*\d/g;

/** Número do Brasil com DDD, com 55 na frente; null se não for. */
export function brNumber(raw: string): string | null {
    let d = raw.replace(/\D/g, '').replace(/^0+/, '');
    if (d.length === 10 || d.length === 11) d = `55${d}`;
    return /^55[1-9][1-9]\d{8,9}$/.test(d) ? d : null;
}

/** Aceita "número", "Nome, número", "Nome;número" e linhas de planilha em .csv. */
export function parseList(text: string): ParsedList {
    const seen = new Set<string>();
    const entries: ListEntry[] = [];
    let invalid = 0;
    let repeated = 0;
    let first = true;
    for (const line of String(text || '').split(/\r?\n/)) {
        if (!line.trim()) continue;
        const isFirst = first;
        first = false;
        const numbers: string[] = [];
        const names: string[] = [];
        for (const cell of line.split(/[;,\t|]/)) {
            const rest = cell.replace(NUMBER_CHUNK, chunk => {
                // Vários números na mesma linha, separados só por espaço.
                const parts = chunk.replace(/\D/g, '').length > 13 ? chunk.trim().split(/\s+/) : [chunk];
                for (const part of parts) {
                    const n = brNumber(part);
                    if (n) numbers.push(n);
                }
                return ' ';
            });
            const name = rest.replace(/["']/g, '').replace(/\s+/g, ' ').trim();
            if (/\p{L}{2,}/u.test(name)) names.push(name);
        }
        if (!numbers.length) {
            // A primeira linha de uma planilha costuma ser o título ("Nome;Telefone").
            if (!(isFirst && !/\d/.test(line))) invalid++;
            continue;
        }
        const name = numbers.length === 1 && names[0] ? names[0].slice(0, 60) : null;
        for (const phone of numbers) {
            const key = phoneKey(phone) || phone;
            if (seen.has(key)) {
                repeated++;
                continue;
            }
            seen.add(key);
            entries.push({ phone, key, name });
        }
    }
    return { entries, invalid, repeated };
}
