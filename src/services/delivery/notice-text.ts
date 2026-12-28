/**
 * Avisos de entrega (número oficial): textos dos modelos da Meta, nomes e
 * horários. Funções puras, para testar sem banco.
 */

export type NoticeKind = 'agendado' | 'dia_entrega' | 'nao_entregue';
export const NOTICE_KINDS: NoticeKind[] = ['agendado', 'dia_entrega', 'nao_entregue'];

export const NOTICE_LABEL: Record<NoticeKind, string> = {
    agendado: 'Pedido agendado',
    dia_entrega: 'Dia da entrega',
    nao_entregue: 'Não conseguiu entregar',
};

export const NOTICE_WHEN: Record<NoticeKind, string> = {
    agendado: 'Quando a Logzz agenda ou remarca a entrega.',
    dia_entrega: 'No dia da entrega, às 8h da manhã.',
    nao_entregue: 'Quando a Logzz avisa que não conseguiu entregar.',
};

/** Modelos da Meta (categoria Utilidade, português do Brasil). */
export const TEMPLATE_NAME: Record<NoticeKind, string> = {
    agendado: 'aviso_entrega_agendada',
    dia_entrega: 'aviso_entrega_hoje',
    nao_entregue: 'aviso_entrega_nao_realizada',
};
export const TEMPLATE_LANGUAGE = 'pt_BR';

/** Dados de exemplo que a Meta pede para aprovar o modelo (e que a tela mostra). */
export const TEMPLATE_EXAMPLE: Record<NoticeKind, string[]> = {
    agendado: ['Maria', 'Body Modelador', 'sexta-feira, 11/12', 'R$ 197,00'],
    dia_entrega: ['Maria', 'Body Modelador', 'R$ 197,00'],
    nao_entregue: ['Maria', 'Body Modelador'],
};

export const SEND_START_HOUR = 8;
export const SEND_END_HOUR = 21;
const TZ = 'America/Sao_Paulo';

/** Texto de uma linha só, sem espaço especial (a Meta recusa quebra de linha nos dados do modelo). */
export function oneLine(v: string | null | undefined, max = 120): string {
    return String(v || '').replace(/ /g, ' ').replace(/[\r\n\t]+/g, ' ').replace(/\{\{|\}\}/g, '').replace(/\s{2,}/g, ' ').trim().slice(0, max);
}

/** Nome da empresa como vai no texto do modelo. */
export function companyForTemplate(company: string | null | undefined): string {
    return oneLine(company, 60) || 'nossa loja';
}

/** Texto do modelo, com {{1}}, {{2}}... no lugar dos dados do pedido. O nome da empresa vai fixo. */
export function templateBody(kind: NoticeKind, company: string | null | undefined): string {
    const empresa = companyForTemplate(company);
    switch (kind) {
        case 'agendado':
            return `Olá, {{1}}! Aqui é da ${empresa}. 😊 Seu pedido de {{2}} foi agendado para {{3}}. O pagamento é na entrega: {{4}}. Vai ter alguém no endereço para receber?`;
        case 'dia_entrega':
            return `Olá, {{1}}! Aqui é da ${empresa}. Hoje é o dia da entrega do seu {{2}}. 📦 Deixe {{3}} separado para pagar na entrega. Se tiver algum imprevisto, é só responder esta mensagem.`;
        case 'nao_entregue':
            return `Olá, {{1}}! Aqui é da ${empresa}. O entregador não conseguiu entregar o seu {{2}}. 😕 Você ainda quer receber? Responda com o melhor dia que a gente remarca para você.`;
    }
}

export interface NoticeData {
    nome: string | null;
    produto: string | null;
    /** Valor já escrito ("R$ 197,00"). */
    valor: string | null;
    /** Dia da entrega (AAAA-MM-DD). */
    dia: string | null;
}

/** Dados do pedido na ordem dos {{n}} do modelo. Nunca vazios (a Meta recusa). */
export function templateParams(kind: NoticeKind, d: NoticeData): string[] {
    const nome = oneLine(firstName(d.nome)) || 'cliente';
    const produto = oneLine(d.produto) || 'pedido';
    const valor = oneLine(d.valor) || 'o valor combinado';
    const dia = weekdayPt(d.dia) ? `${weekdayPt(d.dia)}, ${formatDateBr(d.dia)}` : 'o dia combinado';
    switch (kind) {
        case 'agendado': return [nome, produto, dia, valor];
        case 'dia_entrega': return [nome, produto, valor];
        case 'nao_entregue': return [nome, produto];
    }
}

/** Troca {{1}}, {{2}}... pelos dados: é o texto que a cliente vê. */
export function fillTemplate(body: string, params: string[]): string {
    return body.replace(/\{\{(\d+)\}\}/g, (m, n: string) => params[Number(n) - 1] ?? m);
}

/** Primeiro nome, sem número de telefone no lugar do nome. */
export function firstName(name: string | null | undefined): string {
    const first = String(name || '').trim().split(/\s+/)[0] || '';
    if (!first || /\d/.test(first)) return '';
    return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

function validDay(day: string | null | undefined): string | null {
    return day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

/** "2026-12-10" → "10/12". */
export function formatDateBr(day: string | null | undefined): string {
    const d = validDay(day);
    return d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '';
}

/** "2026-12-10" → "quinta-feira". */
export function weekdayPt(day: string | null | undefined): string {
    const d = validDay(day);
    if (!d) return '';
    return new Date(`${d}T12:00:00-03:00`).toLocaleDateString('pt-BR', { weekday: 'long', timeZone: TZ });
}

/** Hora (0-23) em São Paulo. */
export function spHour(now: Date = new Date()): number {
    return Number(now.toLocaleString('en-US', { hour: 'numeric', hour12: false, timeZone: TZ })) % 24;
}

/** Dia (AAAA-MM-DD) em São Paulo. */
export function spToday(now: Date = new Date()): string {
    return now.toLocaleDateString('en-CA', { timeZone: TZ });
}

/** "2026-12-10" + 1 → "2026-12-11". */
export function addDays(day: string, n: number): string {
    return new Date(new Date(`${day}T12:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
}

/** Um horário (hora cheia) de um dia de São Paulo. SP é UTC-3 o ano todo. */
export function spAt(day: string, hour: number): Date {
    return new Date(`${day}T${String(hour).padStart(2, '0')}:00:00-03:00`);
}

/** Pode mandar mensagem agora? Só entre 8h e 21h de São Paulo. */
export function isSendHour(now: Date = new Date()): boolean {
    const h = spHour(now);
    return h >= SEND_START_HOUR && h < SEND_END_HOUR;
}

/** Agora, se estiver no horário; senão, às 8h (de hoje, se ainda é madrugada; de amanhã, se já passou das 21h). */
export function nextSendTime(now: Date = new Date()): Date {
    if (isSendHour(now)) return now;
    const day = spHour(now) >= SEND_END_HOUR ? addDays(spToday(now), 1) : spToday(now);
    return spAt(day, SEND_START_HOUR);
}
