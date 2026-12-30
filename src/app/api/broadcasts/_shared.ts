/**
 * Só o dono da conta faz disparos (atendente da equipe não).
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedUser } from '@/lib/supabase-server';
import { resolveAccount } from '@/services/team/account';
import { DAYS_OPTIONS, WHO } from '@/services/broadcast/broadcast-text';

export async function ownerId(): Promise<string | NextResponse> {
    let userId: string;
    try {
        userId = (await getAuthenticatedUser()).user.id;
    } catch {
        return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }
    if ((await resolveAccount(userId)).member) return NextResponse.json({ error: 'Só o dono da conta faz disparos.' }, { status: 403 });
    return userId;
}

export const audienceSchema = z.object({
    who: z.enum(WHO),
    stage: z.string().max(40).nullable().default(null),
    days: z.number().refine(d => (DAYS_OPTIONS as readonly number[]).includes(d), 'Período inválido.'),
}).refine(a => a.who !== 'etapa' || !!a.stage, 'Escolha a etapa.');

export const templateRefSchema = z.object({
    templateName: z.string().min(1).max(512),
    templateLanguage: z.string().min(2).max(10),
});

/** Erro de banco (ex.: antes da migração) vira uma frase para a tela. */
export function failure(err: unknown) {
    console.error('[DISPARO] Falha:', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Não foi possível agora. Tente de novo em alguns minutos.' }, { status: 500 });
}
