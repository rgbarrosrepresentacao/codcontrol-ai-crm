/** Código do convite (só no servidor): vai só no link; no banco fica apenas o resumo (hash). */
import { createHash, randomBytes } from 'crypto';
import { INVITE_DAYS } from './team';

export function newInviteToken(): string {
    return randomBytes(24).toString('base64url');
}

export function hashInviteToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
}

export function inviteExpiry(now = new Date()): string {
    return new Date(now.getTime() + INVITE_DAYS * 86_400_000).toISOString();
}
