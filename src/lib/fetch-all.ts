/**
 * O banco (Supabase) entrega no máximo 1.000 linhas por pedido, mesmo pedindo mais.
 * Para somar tudo de um período, busca em partes de 1.000 até acabar.
 * Quem chama deve ordenar a consulta (ex.: .order('id')) para as partes não se repetirem.
 */
export const PAGE_SIZE = 1000

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

export async function fetchAll<T>(page: (from: number, to: number) => Page<T>, maxRows = 200_000): Promise<T[]> {
    const all: T[] = []
    for (let from = 0; from < maxRows; from += PAGE_SIZE) {
        const { data, error } = await page(from, from + PAGE_SIZE - 1)
        if (error) throw new Error(error.message)
        const rows = data ?? []
        all.push(...rows)
        if (rows.length < PAGE_SIZE) break
    }
    return all
}

/** Divide uma lista em pedaços (listas grandes de ids não cabem num pedido só). */
export function chunk<T>(list: T[], size: number): T[][] {
    const out: T[][] = []
    for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
    return out
}
