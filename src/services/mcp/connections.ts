/**
 * Links de conexão do Claude com o CRM. O link é como uma senha: só aparece
 * uma vez para o dono; no banco fica apenas o "hash" dele. O dono desliga o
 * link em Configurações quando quiser.
 */
import crypto from 'crypto';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { isAccessLevel, type AccessLevel, type McpContext } from './protocol';

export const MAX_ACTIVE_CONNECTIONS = 5;

/** Liberado para todas as contas (o acesso ao CRM em si continua dependendo do plano/teste). */
export const MCP_ADMIN_ONLY = false;

export function canUseMcp(profile: { is_admin?: boolean | null } | null | undefined): boolean {
    return !!profile && (!MCP_ADMIN_ONLY || profile.is_admin === true);
}

/** Lê o nível salvo; qualquer coisa estranha vira o mais restrito. */
export function normalizeLevel(v: unknown): AccessLevel {
    return isAccessLevel(v) ? v : 'ler';
}

export function newConnectionToken(): string {
    return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
    return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Formato do link gerado (43 caracteres base64url). Evita consulta ao banco com lixo. */
export function looksLikeToken(token: string | null | undefined): boolean {
    return !!token && /^[A-Za-z0-9_-]{40,64}$/.test(token);
}

export function connectionUrl(token: string, baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://codcontrolpro.bond'): string {
    return `${baseUrl.replace(/\/+$/, '')}/api/mcp/${token}`;
}

export interface McpConnectionInfo {
    id: string;
    name: string;
    token_hint: string;
    access_level: AccessLevel;
    created_at: string;
    last_used_at: string | null;
}

export class McpConnectionService {
    /** Conexão ativa dona deste link (ou null). Marca o último uso. */
    static async findActive(token: string): Promise<{ id: string; user_id: string; access_level: AccessLevel } | null> {
        if (!looksLikeToken(token)) return null;
        const supabase = getSupabaseAdmin();
        const { data, error } = await supabase
            .from('mcp_connections')
            .select('id, user_id, access_level')
            .eq('token_hash', hashToken(token))
            .is('revoked_at', null)
            .maybeSingle();
        if (error) {
            console.error('[MCP] Falha ao conferir o link de conexão:', error.message);
            return null;
        }
        if (!data) return null;
        await supabase.from('mcp_connections').update({ last_used_at: new Date().toISOString() }).eq('id', data.id);
        return { id: data.id, user_id: data.user_id, access_level: normalizeLevel(data.access_level) };
    }

    static async listActive(userId: string): Promise<McpConnectionInfo[]> {
        const { data, error } = await getSupabaseAdmin()
            .from('mcp_connections')
            .select('id, name, token_hint, access_level, created_at, last_used_at')
            .eq('user_id', userId)
            .is('revoked_at', null)
            .order('created_at', { ascending: false });
        if (error) throw new Error(error.message);
        return data || [];
    }

    /** Cria um link novo. Devolve o link completo (só desta vez). */
    static async create(userId: string, name: string, level: AccessLevel = 'editar'): Promise<{ url: string; connection: McpConnectionInfo }> {
        const active = await McpConnectionService.listActive(userId);
        if (active.length >= MAX_ACTIVE_CONNECTIONS) {
            throw new Error(`Limite de ${MAX_ACTIVE_CONNECTIONS} conexões ativas. Desligue uma antes de criar outra.`);
        }
        const token = newConnectionToken();
        const { data, error } = await getSupabaseAdmin()
            .from('mcp_connections')
            .insert({ user_id: userId, name: name.trim().slice(0, 60) || 'Claude', token_hash: hashToken(token), token_hint: token.slice(-4), access_level: level })
            .select('id, name, token_hint, access_level, created_at, last_used_at')
            .single();
        if (error || !data) throw new Error(error?.message || 'Falha ao criar a conexão');
        return { url: connectionUrl(token), connection: data };
    }

    /** Muda o nível de permissão de um link ativo do próprio dono. */
    static async setLevel(userId: string, id: string, level: AccessLevel): Promise<boolean> {
        const { data, error } = await getSupabaseAdmin()
            .from('mcp_connections')
            .update({ access_level: level })
            .eq('id', id)
            .eq('user_id', userId)
            .is('revoked_at', null)
            .select('id');
        if (error) throw new Error(error.message);
        return !!data && data.length > 0;
    }

    /** Últimas coisas que o Claude fez na conta. */
    static async recentActivity(userId: string, limit = 20): Promise<{ tool: string; summary: string; created_at: string }[]> {
        const { data, error } = await getSupabaseAdmin()
            .from('mcp_audit_log')
            .select('tool, summary, created_at')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(limit);
        if (error) throw new Error(error.message);
        return data || [];
    }

    static async revoke(userId: string, id: string): Promise<boolean> {
        const { data, error } = await getSupabaseAdmin()
            .from('mcp_connections')
            .update({ revoked_at: new Date().toISOString() })
            .eq('id', id)
            .eq('user_id', userId)
            .is('revoked_at', null)
            .select('id');
        if (error) throw new Error(error.message);
        return !!data && data.length > 0;
    }

    /** Registra o que o Claude mudou no CRM. Nunca derruba a ferramenta. */
    static async audit(ctx: McpContext, tool: string, targetId: string | null, summary: string): Promise<void> {
        console.log(`[MCP_AUDIT] user=${ctx.userId} ferramenta=${tool} alvo=${targetId || '-'} | ${summary}`);
        const { error } = await getSupabaseAdmin().from('mcp_audit_log').insert({
            user_id: ctx.userId,
            connection_id: ctx.connectionId,
            tool,
            target_id: targetId,
            summary: `${ctx.via ? `[${ctx.via}] ` : ''}${summary}`.slice(0, 1000),
        });
        if (error) console.error('[MCP_AUDIT] Falha ao gravar registro:', error.message);
    }
}
