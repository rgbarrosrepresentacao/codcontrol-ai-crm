import { evolutionApi } from '@/lib/evolution';
import { getSupabaseAdmin } from '@/lib/supabase-admin';
import { chatCompletion } from '@/lib/openai-chat';
import crypto from 'crypto';
import { validateMediaBuffer, sanitizeStoragePath, MEDIA_LIMITS } from '@/lib/media-validator';
import { describeLocation } from '@/services/whatsapp/meta-normalize';
import { fetchMediaBuffer } from '@/services/storage/chat-media';

export class ProcessorService {
    /**
     * Extrai o conteúdo de texto de uma mensagem (incluindo áudio e visão)
     */
    static async extractMessageContent(body: any, instanceName: string, openaiKey: string | null): Promise<{ text: string | null, audioUrl?: string } | null> {
        const messageData = body.data?.message;
        if (!messageData) return null;

        // 1. Texto Direto (a legenda da foto entra junto com a leitura da foto, no passo 3)
        const caption: string | undefined = messageData.imageMessage?.caption || undefined;
        let text = messageData.conversation || messageData.extendedTextMessage?.text;
        let audioUrl: string | undefined;

        // 2. Transcrição de Áudio
        if (!text && messageData.audioMessage && openaiKey) {
            const result = await this.transcribeAudio(body, instanceName, openaiKey);
            text = result?.text;
            audioUrl = result?.audioUrl;
        }

        // 3. Vision (Análise de Imagem). B14: foto com legenda também é lida (antes só a legenda).
        if (!text && messageData.imageMessage) {
            const seen = openaiKey ? await this.analyzeImage(body, instanceName, openaiKey) : null;
            text = [caption, seen].filter(Boolean).join(' ') || null;
        }

        // 4. Fallbacks de Status
        if (!text) {
            if (messageData.audioMessage) text = '[Áudio]';
            else if (messageData.imageMessage) text = '[Imagem]';
            else if (messageData.videoMessage) text = '[Vídeo]';
            else if (messageData.stickerMessage) text = '[Figurinha]';
            else if (messageData.documentMessage) text = '[Documento]';
            else if (messageData.contactMessage || messageData.contactsArrayMessage) text = '[Contato]';
            else if (messageData.locationMessage) text = describeLocation(messageData.locationMessage);
        }

        return { text: text || null, audioUrl };
    }

    private static async transcribeAudio(body: any, instanceName: string, openaiKey: string): Promise<{ text: string | null, audioUrl?: string } | null> {
        try {
            let audioBuffer: Buffer;
            let audioUrl = body.metaAudioUrl || body.data?.message?.audioMessage?.url || '';
            // Meta e Instagram: o webhook já baixou o arquivo e guardou no Storage.
            const stored = body.provider === 'meta' || body.provider === 'instagram';
            // O Direct manda áudio em MP4/M4A: o Whisper reconhece o formato pelo nome do arquivo.
            const ext = body.provider === 'instagram' ? (audioUrl.split('?')[0].split('.').pop() || 'm4a') : 'ogg';
            const mime = ext === 'ogg' ? 'audio/ogg' : ext === 'mp3' ? 'audio/mpeg' : ext === 'wav' ? 'audio/wav' : 'audio/mp4';

            if (stored && audioUrl) {
                console.log(`[ProcessorService] [META_AUDIO] Baixando áudio para transcrição: ${audioUrl}`);
                audioBuffer = await fetchMediaBuffer(getSupabaseAdmin(), audioUrl);
            } else {
                const EVOLUTION_URL = process.env.EVOLUTION_API_URL || 'https://api.codcontrolpro.bond';
                const mediaRes = await fetch(`${EVOLUTION_URL}/chat/getBase64FromMediaMessage/${instanceName}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'apikey': process.env.EVOLUTION_API_KEY || '' },
                    body: JSON.stringify({ message: body.data, convertToMp4: false })
                });

                if (!mediaRes.ok) return null;
                const mediaData = await mediaRes.json();
                const base64Audio = mediaData.base64 || mediaData.base64Data || mediaData.data;
                if (!base64Audio) return null;

                audioBuffer = Buffer.from(base64Audio, 'base64');
            }

            // ── Validação de tamanho do áudio recebido ──
            // Para o MP4 do Direct os primeiros bytes dizem "vídeo": nesse caso vale só o tamanho.
            const audioValidation = ext === 'm4a' || ext === 'mp4'
                ? { valid: audioBuffer.length <= MEDIA_LIMITS.audio, error: 'áudio grande demais' }
                : validateMediaBuffer(audioBuffer, mime, 'audio', `processor/${instanceName}`);
            if (!audioValidation.valid) {
                console.warn(`[MEDIA_REJECTED] [processor/${instanceName}] Áudio recebido rejeitado: ${audioValidation.error}`);
                return { text: '[Audio muito grande para transcrever]', audioUrl: undefined };
            }

            if (!stored || !audioUrl) {
                // Upload para Supabase Storage com path sanitizado
                const supabase = getSupabaseAdmin();
                const fileName = sanitizeStoragePath('audio', 'audio/ogg', `received-audios/${instanceName}`);
                const { error: uploadError } = await supabase.storage
                    .from('chat-media')
                    .upload(fileName, audioBuffer, { contentType: 'audio/ogg' });

                if (!uploadError) {
                    const { data: { publicUrl } } = supabase.storage
                        .from('chat-media')
                        .getPublicUrl(fileName);
                    audioUrl = publicUrl;
                    console.log(`[MEDIA_UPLOAD_DONE] [processor/${instanceName}] audio=${publicUrl}`);
                } else {
                    console.error('[ProcessorService] Storage upload error:', uploadError);
                }
            }

            const formData = new FormData();
            formData.append('file', new File([audioBuffer as any], `audio.${ext}`, { type: mime }));
            // O whisper-1 sai do ar em 26/02/2027; o gpt-transcribe é o substituto.
            formData.append('model', 'gpt-transcribe');
            formData.append('language', 'pt');

            const whisperRes = await this.fetchWithTimeout('https://api.openai.com/v1/audio/transcriptions', {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${openaiKey}` },
                body: formData
            }, 45000); // 45s timeout

            if (whisperRes.ok) {
                const whisperData = await whisperRes.json();
                // Créditos de IA: registra o gasto da transcrição (sem atrasar).
                Promise.all([import('@/services/ai-credits/wallet'), import('@/services/ai-credits/pricing')])
                    .then(([{ recordAiUsage }, { transcriptionCostUsd }]) => recordAiUsage(openaiKey, { kind: 'transcricao', model: 'gpt-transcribe', units: audioBuffer.length, costUsd: transcriptionCostUsd(audioBuffer.length, whisperData.usage?.seconds) }))
                    .catch(() => { /* medidor nunca atrapalha */ });
                return { text: whisperData.text, audioUrl };
            } else {
                const errText = await whisperRes.text();
                console.error('[ProcessorService] Whisper error response:', errText);
            }
        } catch (err: any) {
            if (err?.message === 'OPENAI_TIMEOUT') {
                console.error('[ProcessorService] [OPENAI_TIMEOUT] Whisper request timed out.');
            }
            console.error('[ProcessorService] Audio error:', err);
        }
        return null;
    }

    private static async analyzeImage(body: any, instanceName: string, openaiKey: string): Promise<string | null> {
        try {
            let base64Image: string | undefined;
            if (body.provider === 'meta' || body.provider === 'instagram') {
                // Meta e Instagram: a foto já foi baixada pelo webhook e guardada no Storage.
                const url = body.metaMediaUrl || body.data?.message?.imageMessage?.url;
                if (!url) return null;
                const imgBuffer = await fetchMediaBuffer(getSupabaseAdmin(), url).catch(() => null);
                if (!imgBuffer) return null;
                base64Image = imgBuffer.toString('base64');
            } else {
                const EVOLUTION_URL = process.env.EVOLUTION_API_URL || 'https://api.codcontrolpro.bond';
                const mediaRes = await fetch(`${EVOLUTION_URL}/chat/getBase64FromMediaMessage/${instanceName}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'apikey': process.env.EVOLUTION_API_KEY || '' },
                    body: JSON.stringify({ message: body.data, convertToMp4: false })
                });

                if (!mediaRes.ok) return null;
                const mediaData = await mediaRes.json();
                base64Image = mediaData.base64 || mediaData.base64Data || mediaData.data;
            }
            if (!base64Image) return null;

            // ── Validação de tamanho de imagem recebida ──
            // Estima tamanho do buffer: base64 aumenta tamanho em ~33%
            const estimatedBytes = Math.ceil(base64Image.length * 0.75);
            const imageValidation = validateMediaBuffer(
                Buffer.alloc(estimatedBytes), // buffer falso só para checar tamanho
                'image/jpeg',
                'image',
                `vision/${instanceName}`
            );
            // Substitui por verificação direta de tamanho
            const IMG_LIMIT = 10 * 1024 * 1024; // 10 MB
            if (estimatedBytes > IMG_LIMIT) {
                console.warn(`[MEDIA_REJECTED] [vision/${instanceName}] Imagem muito grande (${(estimatedBytes / 1024 / 1024).toFixed(1)} MB) para Vision. Pulando.`);
                return '[Imagem muito grande para análise]';
            }

            const visionResponse = await chatCompletion(openaiKey, {
                messages: [
                    { role: 'system', content: 'Uma cliente mandou esta foto no WhatsApp de uma loja. Descreva em 1 ou 2 frases curtas o que aparece. Se houver nome, CPF, endereço, CEP ou valores escritos, transcreva exatamente. Não invente nada que não esteja na foto.' },
                    { role: 'user', content: [{ type: 'text', text: 'O que tem nesta foto?' }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${base64Image}` } }] }
                ],
                maxTokens: 300,
            }, 30000); // 30s timeout

            if (visionResponse.ok) {
                const visionData = await visionResponse.json();
                return `[VISION: ${visionData.choices[0].message.content}]`;
            }
        } catch (err: any) {
            if (err?.message === 'OPENAI_TIMEOUT') {
                console.error('[ProcessorService] [OPENAI_TIMEOUT] Vision request timed out.');
            }
            console.error('[ProcessorService] Vision error:', err);
        }
        return null;
    }

    private static async fetchWithTimeout(url: string, options: any, timeoutMs: number): Promise<Response> {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await fetch(url, {
                ...options,
                signal: controller.signal
            });
            return response;
        } catch (error: any) {
            if (error.name === 'AbortError') {
                console.error(`[OPENAI_TIMEOUT] Request to ${url} timed out after ${timeoutMs}ms`);
                throw new Error('OPENAI_TIMEOUT');
            }
            throw error;
        } finally {
            clearTimeout(timeoutId);
        }
    }
}
