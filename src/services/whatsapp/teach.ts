/**
 * "Responda assim": o dono corrige uma resposta no "Testar minha IA" e o exemplo
 * entra no manual da campanha (ou nas instruções gerais), numa seção própria.
 * O texto de antes fica em "Histórico das regras".
 */

export const TEACH_HEADING = '## COMO O DONO QUER QUE VOCÊ RESPONDA';
const TEACH_INTRO = '(Exemplos ensinados pelo dono. Em situação parecida, responda no mesmo sentido e do mesmo jeito, adaptando ao momento da conversa.)';

const clean = (text: string) => text.replace(/\s+/g, ' ').replace(/["“”]/g, "'").trim().slice(0, 600);

export function exampleLine(customer: string, answer: string): string {
    return `- Quando a cliente disser algo como "${clean(customer)}", responda assim: "${clean(answer)}"`;
}

/** Acrescenta o exemplo no fim da seção do dono (cria a seção se ainda não existir). */
export function addExample(text: string | null | undefined, customer: string, answer: string): string {
    const base = (text || '').trimEnd();
    const line = exampleLine(customer, answer);
    const at = base.indexOf(TEACH_HEADING);
    if (at < 0) return `${base ? `${base}\n\n` : ''}${TEACH_HEADING}\n${TEACH_INTRO}\n${line}`;
    // A seção vai até o próximo título "## " (se o dono escreveu algo depois dela).
    const next = base.indexOf('\n## ', at + TEACH_HEADING.length);
    if (next < 0) return `${base}\n${line}`;
    return `${base.slice(0, next).trimEnd()}\n${line}\n${base.slice(next)}`;
}
