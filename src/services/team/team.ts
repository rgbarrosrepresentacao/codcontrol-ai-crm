/**
 * Equipe: várias pessoas atendendo a mesma conta (cada atendente com e-mail e senha próprios).
 * Regras sem banco, usadas no servidor e no navegador.
 */
import { SUBSCRIPTION_CONSTANTS } from '@/lib/constants';

/** Quantos atendentes além do dono (convite pendente conta). O preço do plano não muda. */
export const MAX_TEAM_MEMBERS = 3;
export const INVITE_DAYS = 7;
/** Marca no perfil do atendente: não é cliente, não tem teste grátis nem cobrança. */
export const MEMBER_STATUS = 'team_member';
export const MIN_PASSWORD = 8;

/** Telas do painel que o atendente abre. O resto volta para o chat. */
export const MEMBER_PAGES = ['/dashboard/chat', '/dashboard/agenda', '/dashboard/app'];

export function isMemberPage(pathname: string): boolean {
    return MEMBER_PAGES.some(p => pathname === p || pathname.startsWith(p + '/'));
}

/** Formato do código que vai no link do convite. */
export function isInviteToken(token: unknown): token is string {
    return typeof token === 'string' && /^[A-Za-z0-9_-]{32}$/.test(token);
}

export function cleanName(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const name = value.replace(/\s+/g, ' ').trim().slice(0, 60);
    return name.length >= 2 ? name : null;
}

export interface TeamRow {
    id: string;
    name: string;
    email: string | null;
    member_id: string | null;
    invite_expires_at: string | null;
    accepted_at: string | null;
    created_at: string;
}

export type MemberState = 'ativo' | 'convidado' | 'convite_vencido';

export function memberState(row: Pick<TeamRow, 'member_id' | 'invite_expires_at'>, now = new Date()): MemberState {
    if (row.member_id) return 'ativo';
    return row.invite_expires_at && new Date(row.invite_expires_at) > now ? 'convidado' : 'convite_vencido';
}

export interface AcceptInput {
    token: string;
    name: string;
    email: string;
    password: string;
}

/** Confere o que a pessoa preencheu para aceitar o convite. */
export function checkAccept(body: unknown): { ok: true; data: AcceptInput } | { ok: false; error: string } {
    const b = (body || {}) as Record<string, unknown>;
    if (!isInviteToken(b.token)) return { ok: false, error: 'Link de convite inválido.' };
    const name = cleanName(b.name);
    if (!name) return { ok: false, error: 'Escreva seu nome.' };
    const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return { ok: false, error: 'E-mail inválido.' };
    const password = typeof b.password === 'string' ? b.password : '';
    if (password.length < MIN_PASSWORD) return { ok: false, error: `A senha precisa ter pelo menos ${MIN_PASSWORD} letras ou números.` };
    if (password.length > 72) return { ok: false, error: 'Senha muito longa.' };
    return { ok: true, data: { token: b.token, name, email, password } };
}

export interface OwnerProfile {
    is_admin?: boolean | null;
    is_active?: boolean | null;
    stripe_subscription_status?: string | null;
    trial_ends_at?: string | null;
}

/** O atendente só trabalha enquanto o dono tem acesso (mesma regra da tela do dono). */
export function ownerHasAccess(owner: OwnerProfile | null | undefined, now = new Date()): boolean {
    if (!owner) return false;
    if (owner.is_admin) return true;
    if (owner.is_active === false) return false;
    const status = owner.stripe_subscription_status || '';
    const ends = owner.trial_ends_at ? new Date(owner.trial_ends_at).getTime() + SUBSCRIPTION_CONSTANTS.GRACE_PERIOD_MS : null;
    if (['paid', 'active', 'aprovado', 'approved'].includes(status)) return ends === null || now.getTime() <= ends;
    return status === 'trialing' && ends !== null && now.getTime() <= ends;
}
