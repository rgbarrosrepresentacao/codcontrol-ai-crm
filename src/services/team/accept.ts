/**
 * Aceitar o convite: cria o login do atendente (sem teste grátis, sem cobrança) e liga à conta
 * do dono. Se algo falhar no meio, o login criado é apagado e o convite continua valendo.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { hashInviteToken } from './invite-token';
import { MEMBER_STATUS, type AcceptInput } from './team';

export type AcceptResult = { ok: true } | { ok: false; status: number; error: string };

const INVALID = { ok: false as const, status: 404, error: 'Este convite não vale mais. Peça um link novo ao dono da loja.' };
const FAIL = { ok: false as const, status: 500, error: 'Não consegui criar seu acesso. Tente de novo.' };

/** O convite ainda vale? Devolve o nome escolhido pelo dono e o nome do dono. */
export async function findInvite(db: SupabaseClient, token: string, now = new Date()) {
    const { data, error } = await db.from('team_members').select('id, owner_id, name, invite_expires_at')
        .eq('invite_token_hash', hashInviteToken(token)).is('member_id', null).maybeSingle();
    if (error) {
        console.error('[EQUIPE] Falha ao procurar convite:', error.message);
        return null;
    }
    if (!data || !data.invite_expires_at || new Date(data.invite_expires_at as string) <= now) return null;
    const { data: owner } = await db.from('profiles').select('name').eq('id', data.owner_id).maybeSingle();
    return { id: data.id as string, name: data.name as string, ownerName: (owner?.name as string) || 'a loja' };
}

export async function acceptInvite(db: SupabaseClient, input: AcceptInput): Promise<AcceptResult> {
    const invite = await findInvite(db, input.token);
    if (!invite) return INVALID;

    const { data: created, error: authError } = await db.auth.admin.createUser({
        email: input.email,
        password: input.password,
        email_confirm: true,
        user_metadata: { name: input.name, full_name: input.name },
    });
    if (authError || !created?.user) {
        if (authError && (authError.code === 'email_exists' || /already (been )?registered/i.test(authError.message))) {
            return { ok: false, status: 409, error: 'Este e-mail já tem conta no CodControl. Use outro e-mail para atender.' };
        }
        console.error('[EQUIPE] Erro ao criar login:', authError?.message);
        return FAIL;
    }
    const userId = created.user.id;
    const undo = async () => {
        const { error } = await db.auth.admin.deleteUser(userId);
        if (error) console.error('[EQUIPE] Falha ao desfazer login:', error.message);
    };

    // O cadastro automático cria um perfil com teste grátis: atendente não tem teste nem cobrança.
    const { error: profileError } = await db.from('profiles').update({
        name: input.name,
        email: input.email,
        stripe_subscription_status: MEMBER_STATUS,
        trial_started_at: null,
        trial_ends_at: null,
    }).eq('id', userId);
    if (profileError) {
        console.error('[EQUIPE] Erro ao preparar perfil:', profileError.message);
        await undo();
        return FAIL;
    }

    // Só liga se o convite ainda estiver livre (dois cliques ou duas pessoas com o mesmo link).
    const { data: linked, error: linkError } = await db.from('team_members').update({
        member_id: userId,
        name: input.name,
        email: input.email,
        accepted_at: new Date().toISOString(),
        invite_token_hash: null,
        invite_expires_at: null,
    }).eq('id', invite.id).eq('invite_token_hash', hashInviteToken(input.token)).is('member_id', null).select('id');
    if (linkError || !linked?.length) {
        if (linkError) console.error('[EQUIPE] Erro ao ligar atendente:', linkError.message);
        await undo();
        return linkError ? FAIL : INVALID;
    }
    console.log(`[EQUIPE] Atendente entrou: ${userId}`);
    return { ok: true };
}
