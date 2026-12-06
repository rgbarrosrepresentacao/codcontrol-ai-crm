/**
 * Consulta de CEP no ViaCEP (serviço público e gratuito dos dados dos Correios).
 * Só o CEP é enviado. Resultado guardado em memória por 24h para não repetir.
 * Se o ViaCEP estiver fora do ar, devolve "unavailable" e o atendimento segue normal.
 */
import { formatCep, type CepLookup } from './coverage';

const TTL_MS = 24 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; value: CepLookup }>();

export async function lookupCep(cepDigits: string): Promise<CepLookup> {
    const cep = cepDigits.replace(/\D/g, '');
    if (cep.length !== 8) return { status: 'invalid', cep };

    const hit = cache.get(cep);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

    let value: CepLookup;
    try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4000);
        const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: ctrl.signal, cache: 'no-store' });
        clearTimeout(timer);
        if (res.status === 400) {
            value = { status: 'invalid', cep };
        } else if (!res.ok) {
            return { status: 'unavailable', cep };
        } else {
            const data = await res.json() as { erro?: boolean | string; logradouro?: string; bairro?: string; localidade?: string; uf?: string };
            if (data.erro || !data.localidade || !data.uf) {
                value = { status: 'invalid', cep };
            } else {
                value = {
                    status: 'ok',
                    address: {
                        cep: formatCep(cep),
                        street: data.logradouro?.trim() || null,
                        neighborhood: data.bairro?.trim() || null,
                        city: data.localidade.trim(),
                        uf: data.uf.trim().toUpperCase(),
                    },
                };
            }
        }
    } catch (err) {
        console.warn('[CEP] ViaCEP indisponível:', err instanceof Error ? err.message : err);
        return { status: 'unavailable', cep };
    }

    cache.set(cep, { at: Date.now(), value });
    return value;
}
