/**
 * Sócio no WhatsApp — regras simples (sem banco, fáceis de testar).
 *
 * O dono da conta manda mensagem do WhatsApp de avisos (Configurações) para o
 * número da própria IA e quem responde é o Sócio: consulta vendas, conversas,
 * pedidos e anúncios na hora, e só age (pausar IA, mudar pedido, mandar
 * mensagem, ligar/desligar a IA) depois do "OK" do dono.
 */
import { phoneKey } from '@/services/whatsapp/rules';

/** Quanto tempo o "OK" do dono vale para a ação proposta. */
export const PENDING_MINUTES = 10;
/** Quantas falas ficam na memória da conversa com o Sócio. */
export const HISTORY_LIMIT = 16;
/** Rodadas de consulta antes de responder (evita laço infinito). */
export const MAX_ROUNDS = 5;

export interface HistoryItem { role: 'user' | 'assistant'; content: string }

export interface PendingAction {
    tool: string;
    args: Record<string, unknown>;
    /** O que o Sócio disse que vai fazer (para o registro e a resposta). */
    description: string;
}

const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[!.,;:?]+/g, ' ').replace(/\s+/g, ' ').trim();

/** A mensagem veio do WhatsApp de avisos do dono desta conta? (aceita com ou sem o 9 a mais) */
export function isOwnerPhone(notificationPhone: string | null | undefined, remoteJid: string): boolean {
    if (!notificationPhone || !remoteJid || remoteJid.endsWith('@g.us')) return false;
    const owner = phoneKey(notificationPhone);
    return !!owner && owner === phoneKey(remoteJid);
}

const OK_WORDS = new Set([
    'ok', 'okay', 'oki', 'okk', 'okok', 'pode', 'pode sim', 'sim', 'sim pode', 'pode fazer', 'pode mandar', 'pode enviar',
    'manda', 'envia', 'faz', 'confirmo', 'confirma', 'confirmado', 'isso', 'beleza', 'blz', 'certo', 'fechado', 'bora', 'vai', '👍',
]);

/** O dono respondeu "OK" (só a confirmação, sem pedir outra coisa)? */
export function isOkReply(text: string): boolean {
    const t = norm(text);
    if (!t || t.length > 25) return false;
    return OK_WORDS.has(t) || /^ok+\b(?: pode| sim| manda| faz)?$/.test(t) || /^sim(?: pode)?(?: fazer| mandar)?$/.test(t);
}

/** O dono desistiu da ação proposta? */
export function isCancelReply(text: string): boolean {
    const t = norm(text);
    if (!t || t.length > 30) return false;
    return /^(nao|n|cancela|cancelar|deixa|deixa pra la|esquece|para|pare|nao precisa|nao faz|nao manda|nao pode)( \w+)?$/.test(t);
}

/** Pedido de ajuda (responde sem gastar IA). */
export function isHelp(text: string): boolean {
    if (text.trim() === '?') return true;
    return /^(ajuda|menu|help|socio|comandos|o que voce faz|oque voce faz)$/.test(norm(text));
}

export const HELP_TEXT = [
    '🤝 *Sócio do CodControl*',
    'Me mande por texto ou áudio. Alguns exemplos:',
    '',
    '*Na hora:*',
    '• "Como foram as vendas hoje?" (ou ontem, 7 dias)',
    '• "Quem está esperando resposta?"',
    '• "Pedidos de hoje" ou "Como está o pedido da Maria?"',
    '• "Como estão os anúncios?"',
    '• "O que a Maria falou?"',
    '',
    '*Com o seu OK antes:*',
    '• "Pausa a IA na conversa da Maria" / "Devolve a Maria para a IA"',
    '• "Marca o pedido da Maria como entregue"',
    '• "Manda para a Maria: seu pedido sai amanhã"',
    '• "Desliga a IA" / "Liga a IA"',
    '',
    'Eu não apago nada, não mando mensagem para várias clientes de uma vez e não mudo preço, produto ou as regras da IA (isso é pela tela do CRM).',
].join('\n');

/** Guarda só as últimas falas. */
export function trimHistory(items: HistoryItem[], limit = HISTORY_LIMIT): HistoryItem[] {
    const valid = items.filter(i => i && (i.role === 'user' || i.role === 'assistant') && typeof i.content === 'string');
    return valid.slice(-limit);
}

/** A ação esperando o OK ainda vale? */
export function pendingValid(expiresAt: string | null | undefined, now: Date = new Date()): boolean {
    if (!expiresAt) return false;
    const t = new Date(expiresAt).getTime();
    return !Number.isNaN(t) && t > now.getTime();
}

/** Ferramenta do CRM → formato que a OpenAI entende. Tira o "confirmado": quem confirma é o OK do dono. */
export function toOpenAiTool(t: { name: string; description: string; inputSchema: Record<string, unknown> }): Record<string, unknown> {
    const schema = JSON.parse(JSON.stringify(t.inputSchema)) as Record<string, unknown>;
    const props = schema.properties as Record<string, unknown> | undefined;
    if (props && 'confirmado' in props) {
        delete props.confirmado;
        if (Array.isArray(schema.required)) schema.required = (schema.required as string[]).filter(r => r !== 'confirmado');
    }
    return { type: 'function', function: { name: t.name, description: t.description.slice(0, 1000), parameters: schema } };
}

/** Texto do WhatsApp: tira a formatação "de site" que o modelo às vezes usa. */
export function whatsappText(text: string): string {
    return text
        .replace(/\*\*(.+?)\*\*/g, '*$1*')
        .replace(/^#{1,4}\s*(.+)$/gm, '*$1*')
        .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1: $2')
        .trim();
}

export function systemPrompt(now: Date = new Date()): string {
    const today = now.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
    const hour = now.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
    return [
        'Você é o Sócio: o assistente do DONO da loja no WhatsApp. Quem fala com você é o dono, nunca uma cliente.',
        `Agora: ${today}, ${hour} (horário de Brasília).`,
        'Responda curto, em português do Brasil simples, sem termos técnicos, no formato do WhatsApp (*negrito*, listas com •). Nada de tabelas.',
        'Use as ferramentas para buscar os dados. Nunca invente números, nomes, pedidos ou valores. Se a ferramenta não trouxe, diga que não achou.',
        'Nunca mostre ids (contact_id, order_id, config_id) para o dono: fale pelo nome da cliente.',
        'Para achar uma cliente pelo nome, use buscar_cliente. Se aparecer mais de uma com o mesmo nome, pergunte qual (mostre o final do telefone).',
        'AÇÕES (pausar ou devolver a IA numa conversa, mudar a situação de um pedido, mandar mensagem para uma cliente, ligar ou desligar a IA): chame a ferramenta da ação. O sistema mostra o que vai ser feito e pede o OK do dono antes de fazer. Uma ação por vez.',
        'Mensagem para cliente: use o texto que o dono ditou (pode só corrigir erro de digitação). Nunca invente promoção, preço, prazo ou desconto.',
        'Você NÃO faz: mandar mensagem para várias clientes de uma vez, mudar preço, produto, campanha ou regras da IA, apagar qualquer coisa, pausar anúncios. Diga que isso é pela tela do CRM.',
        'Se o pedido do dono não estiver claro, pergunte em uma frase.',
    ].join('\n');
}
