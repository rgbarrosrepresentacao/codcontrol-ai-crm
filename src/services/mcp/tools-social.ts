/**
 * Ferramentas de redes sociais para o Claude: ver contas e posts, ver as fotos e vídeos
 * já enviados, agendar post no Instagram (com prévia e ok do dono) e cancelar.
 * Quem publica é o CRM (o mesmo agendador da tela Redes sociais).
 */
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { ToolInputError, type McpTool } from './protocol';
import { McpConnectionService } from './connections';
import { toInputSchema, parseArgs } from './tools';
import {
    CAPTION_MAX, IMPORT_MAX_BYTES, SOCIAL_BUCKET, STATUS_LABEL, isPrivateAddress, isVideoUrl, looksLikeJpeg, ownMediaUrl, validatePost,
    type SocialPostStatus,
} from '@/services/social/rules';

const db = () => getSupabaseAdmin();
const ID = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'id inválido');
const TYPE_LABEL = { IMAGE: 'Foto', CAROUSEL: 'Carrossel', REELS: 'Reels' } as const;
const spTime = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

/* ─── ver_posts_instagram ─────────────────────────────────────────────── */

const verPostsSchema = z.object({}).strict();

const verPosts: McpTool = {
    name: 'ver_posts_instagram',
    title: 'Ver Instagram conectado e posts',
    description: 'Mostra as contas de Instagram conectadas no CRM e os posts agendados, publicados e com erro (os mais recentes). Use antes de agendar para saber o id da conta e não repetir post.',
    inputSchema: toInputSchema(verPostsSchema),
    readOnly: true,
    async run(args, ctx) {
        parseArgs(verPostsSchema, args);
        const [acc, posts] = await Promise.all([
            db().from('social_accounts').select('id, username, status, last_error').eq('user_id', ctx.userId).neq('status', 'desconectado'),
            db().from('social_posts').select('id, account_id, media_type, media_urls, caption, scheduled_at, status, permalink, error, published_at')
                .eq('user_id', ctx.userId).order('scheduled_at', { ascending: false }).limit(30),
        ]);
        const accounts = acc.data || [];
        if (!accounts.length) return 'Nenhum Instagram conectado. O dono precisa abrir Marketing → Redes sociais no CRM e clicar em "Conectar Instagram".';
        const names = new Map(accounts.map(a => [a.id, a.username]));
        return [
            'INSTAGRAM CONECTADO:',
            ...accounts.map(a => `- @${a.username} (account_id: ${a.id}) — ${a.status === 'conectado' ? 'conectado' : `precisa conectar de novo${a.last_error ? `: ${a.last_error}` : ''}`}`),
            '',
            'POSTS (horário de Brasília):',
            ...((posts.data || []).length ? (posts.data || []).map(p => [
                `- ${STATUS_LABEL[p.status as SocialPostStatus]} | ${TYPE_LABEL[p.media_type as keyof typeof TYPE_LABEL]} | @${names.get(p.account_id) || '?'} | ${spTime(p.published_at || p.scheduled_at)} | ${(p.media_urls as string[]).length} arquivo(s) (post_id: ${p.id})`,
                `  Legenda: ${p.caption ? (p.caption.length > 160 ? `${p.caption.slice(0, 160)}…` : p.caption) : '(sem legenda)'}`,
                ...(p.permalink ? [`  Link: ${p.permalink}`] : []),
                ...(p.error ? [`  Erro: ${p.error}`] : []),
            ].join('\n')) : ['Nenhum post ainda.']),
        ].join('\n');
    },
};

/* ─── listar_midias_instagram ─────────────────────────────────────────── */

const listarMidiasSchema = z.object({}).strict();

const listarMidias: McpTool = {
    name: 'listar_midias_instagram',
    title: 'Ver fotos e vídeos enviados para posts',
    description: 'Lista as fotos (JPG) e vídeos (MP4/MOV) que já estão guardados no CRM para posts (enviados pela tela Redes sociais ou importados). Use os links daqui em agendar_post_instagram.',
    inputSchema: toInputSchema(listarMidiasSchema),
    readOnly: true,
    async run(args, ctx) {
        parseArgs(listarMidiasSchema, args);
        const store = db().storage.from(SOCIAL_BUCKET);
        const { data, error } = await store.list(ctx.userId, { limit: 50, sortBy: { column: 'created_at', order: 'desc' } });
        if (error) throw new Error(error.message);
        const files = (data || []).filter(f => /\.(jpg|mp4|mov)$/i.test(f.name));
        if (!files.length) return 'Nenhuma foto ou vídeo guardado ainda. O dono pode subir pela tela Redes sociais (botão "Novo post"), ou você pode importar uma foto JPG de um link com importar_foto_instagram.';
        return [
            'FOTOS E VÍDEOS GUARDADOS (mais novos primeiro):',
            ...files.map(f => `- ${/\.jpg$/i.test(f.name) ? 'Foto' : 'Vídeo'} | ${f.created_at ? spTime(f.created_at) : ''} | ${store.getPublicUrl(`${ctx.userId}/${f.name}`).data.publicUrl}`),
        ].join('\n');
    },
};

/* ─── importar_foto_instagram ─────────────────────────────────────────── */

const importarSchema = z.object({
    url: z.string().url().max(2000).describe('Link https direto de uma foto JPG (até 8 MB).'),
}).strict();

/** Baixa a foto com cuidado: só https, nada de rede interna, só JPG, até 8 MB. */
async function downloadJpeg(raw: string): Promise<Uint8Array> {
    let u: URL;
    try { u = new URL(raw); } catch { throw new ToolInputError('Link inválido.'); }
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) throw new ToolInputError('Use um link https direto da foto.');
    const addrs = await lookup(u.hostname, { all: true }).catch(() => []);
    if (!addrs.length || addrs.some(a => isPrivateAddress(a.address))) throw new ToolInputError('Não consigo baixar desse endereço.');
    const res = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!res || !res.ok || !res.body) throw new ToolInputError('Não consegui baixar a foto desse link.');
    if (Number(res.headers.get('content-length') || 0) > IMPORT_MAX_BYTES) throw new ToolInputError('A foto passa de 8 MB.');
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > IMPORT_MAX_BYTES) { await reader.cancel(); throw new ToolInputError('A foto passa de 8 MB.'); }
        chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { bytes.set(c, off); off += c.length; }
    if (!looksLikeJpeg(bytes)) throw new ToolInputError('Esse arquivo não é JPG. O Instagram só aceita foto em JPG.');
    return bytes;
}

const importarFoto: McpTool = {
    name: 'importar_foto_instagram',
    title: 'Guardar uma foto de um link para postar',
    description: 'Baixa uma foto JPG de um link https público e guarda no CRM para usar em post. Devolve o link guardado para usar em agendar_post_instagram. Só JPG, até 8 MB. Vídeo: o dono sobe pela tela Redes sociais. Só use fotos que o dono tem direito de postar.',
    inputSchema: toInputSchema(importarSchema),
    readOnly: false,
    async run(args, ctx) {
        const { url } = parseArgs(importarSchema, args);
        const bytes = await downloadJpeg(url);
        const store = db().storage.from(SOCIAL_BUCKET);
        const path = `${ctx.userId}/${randomUUID()}.jpg`;
        const { error } = await store.upload(path, bytes, { contentType: 'image/jpeg' });
        if (error) throw new Error(error.message);
        const publicUrl = store.getPublicUrl(path).data.publicUrl;
        await McpConnectionService.audit(ctx, 'importar_foto_instagram', null, `Foto importada (${Math.round(bytes.length / 1024)} KB)`);
        return `✅ Foto guardada: ${publicUrl}\nUse este link em agendar_post_instagram.`;
    },
};

/* ─── agendar_post_instagram ──────────────────────────────────────────── */

const agendarSchema = z.object({
    account_id: ID.describe('Conta do Instagram (veja ver_posts_instagram).'),
    tipo: z.enum(['foto', 'carrossel', 'reels']).describe('foto (1 JPG), carrossel (2 a 10 fotos/vídeos) ou reels (1 vídeo).'),
    midias: z.array(z.string().url()).min(1).max(10).describe('Links das fotos/vídeos guardados no CRM (listar_midias_instagram ou importar_foto_instagram).'),
    legenda: z.string().max(CAPTION_MAX).optional().describe(`Legenda (até ${CAPTION_MAX} letras e 30 hashtags).`),
    quando: z.string().max(40).optional().describe('Data e hora no horário de Brasília, ex.: "2026-12-20T19:30". Vazio = agora.'),
    confirmado: z.boolean().optional().describe('Só true depois que o dono viu a prévia e disse que pode.'),
}).strict();

const TYPE_FROM = { foto: 'IMAGE', carrossel: 'CAROUSEL', reels: 'REELS' } as const;

/** "2026-12-20T19:30" (Brasília) → ISO. Aceita também data com fuso. */
export function parseBrasilia(v: string | undefined): string {
    const s = (v || '').trim();
    if (!s) return '';
    if (/[zZ]|[+-]\d\d:?\d\d$/.test(s)) return s;
    const m = s.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?$/);
    if (!m) throw new ToolInputError('Data inválida. Use o formato 2026-12-20T19:30 (horário de Brasília).');
    return `${m[1]}T${m[2]}${m[3] || ':00'}-03:00`;
}

const agendarPost: McpTool = {
    name: 'agendar_post_instagram',
    title: 'Agendar post no Instagram',
    description: 'Agenda (ou posta agora) uma foto, carrossel ou Reels no Instagram conectado; o CRM publica sozinho no horário. Passo obrigatório: chame primeiro SEM "confirmado" para ver a prévia, mostre ao dono a legenda, os arquivos e o horário, e só chame de novo com confirmado: true depois que ele disser que pode. Nunca invente preço, promoção, depoimento ou resultado; sem promessa de saúde ou milagre.',
    inputSchema: toInputSchema(agendarSchema),
    readOnly: false,
    level: 'total',
    async run(args, ctx) {
        const a = parseArgs(agendarSchema, args);
        const notOwn = a.midias.filter(m => !ownMediaUrl(m, ctx.userId));
        if (notOwn.length) throw new ToolInputError('Use só fotos e vídeos guardados no CRM desta conta (listar_midias_instagram ou importar_foto_instagram).');
        const checked = validatePost({ accountId: a.account_id, mediaType: TYPE_FROM[a.tipo], mediaUrls: a.midias, caption: a.legenda || '', scheduledAt: parseBrasilia(a.quando) }, ctx.userId);
        if (!checked.ok) throw new ToolInputError(checked.errors.join(' '));
        const { data: account } = await db().from('social_accounts').select('id, username, status').eq('id', a.account_id).eq('user_id', ctx.userId).maybeSingle();
        if (!account) throw new ToolInputError('Conta do Instagram não encontrada nesta conta (veja ver_posts_instagram).');
        if (account.status !== 'conectado') throw new ToolInputError('Esse Instagram precisa ser conectado de novo na tela Redes sociais.');
        const p = checked.post;
        const now = !a.quando?.trim();

        if (a.confirmado !== true) {
            return [
                'PRÉVIA — nada foi agendado ainda.',
                `Conta: @${account.username}`,
                `Tipo: ${TYPE_LABEL[p.media_type]} com ${p.media_urls.length} arquivo(s):`,
                ...p.media_urls.map(m => `  - ${isVideoUrl(m) ? 'vídeo' : 'foto'}: ${m}`),
                `Quando: ${now ? 'agora (sai em até 2 minutos)' : spTime(p.scheduled_at) + ' (Brasília)'}`,
                'Legenda:',
                p.caption || '(sem legenda)',
                '',
                'Mostre isto ao dono. Se ele disser que pode, chame agendar_post_instagram de novo com os mesmos dados e confirmado: true.',
            ].join('\n');
        }

        const { data, error } = await db().from('social_posts').insert({ user_id: ctx.userId, ...p }).select('id').single();
        if (error || !data) throw new Error(error?.message || 'falha ao salvar');
        await McpConnectionService.audit(ctx, 'agendar_post_instagram', data.id, `${TYPE_LABEL[p.media_type]} para @${account.username} em ${spTime(p.scheduled_at)}`);
        return `✅ ${now ? 'Post na fila: sai em até 2 minutos' : `Post agendado para ${spTime(p.scheduled_at)} (Brasília)`} no @${account.username} (post_id: ${data.id}). Dá para acompanhar em Marketing → Redes sociais ou com ver_posts_instagram.`;
    },
};

/* ─── cancelar_post_instagram ─────────────────────────────────────────── */

const cancelarSchema = z.object({ post_id: ID.describe('Post agendado (veja ver_posts_instagram).') }).strict();

const cancelarPost: McpTool = {
    name: 'cancelar_post_instagram',
    title: 'Cancelar post agendado',
    description: 'Cancela um post que ainda está agendado (não apaga post já publicado). Só use quando o dono pedir.',
    inputSchema: toInputSchema(cancelarSchema),
    readOnly: false,
    async run(args, ctx) {
        const { post_id } = parseArgs(cancelarSchema, args);
        const { data } = await db().from('social_posts').update({ status: 'cancelado', updated_at: new Date().toISOString() })
            .eq('id', post_id).eq('user_id', ctx.userId).eq('status', 'agendado').select('id');
        if (!data?.length) throw new ToolInputError('Esse post não está agendado (pode já ter saído, ter sido cancelado ou não ser desta conta).');
        await McpConnectionService.audit(ctx, 'cancelar_post_instagram', post_id, 'Post cancelado');
        return '✅ Post cancelado. Ele não vai mais sair.';
    },
};

export const SOCIAL_TOOLS: McpTool[] = [verPosts, listarMidias, importarFoto, agendarPost, cancelarPost];
