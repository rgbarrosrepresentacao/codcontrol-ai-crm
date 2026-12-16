/**
 * Arquivos da cliente no armazenamento (bucket chat-media) citados nas mensagens dela.
 * Só apaga áudios e fotos da conversa (received-*, sent-audios/*); nunca fotos de produto do dono.
 */
const RE = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/chat-media\/([^"'\s?#)\\]+)/g;

export function chatMediaPaths(texts: (string | null | undefined)[]): string[] {
    const out = new Set<string>();
    for (const t of texts) {
        if (!t) continue;
        for (const m of t.matchAll(RE)) {
            let path: string;
            try { path = decodeURIComponent(m[1]); } catch { path = m[1]; }
            if (path.includes('..')) continue;
            if (/^(received-[a-z]+|sent-audios)\//.test(path)) out.add(path);
        }
    }
    return [...out];
}
