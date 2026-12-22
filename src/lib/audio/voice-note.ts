/**
 * Transforma qualquer áudio (gravado ou enviado) em mensagem de voz do WhatsApp
 * (Ogg/Opus mono). Roda no navegador de quem está montando o funil.
 */
import { muxOggOpus, type OpusPacket } from './ogg-opus';

const RATE = 48000;
const FRAME = 960; // 20 ms
const ENCODER_CONFIG = { codec: 'opus', sampleRate: RATE, numberOfChannels: 1, bitrate: 32000 };

export interface VoiceNote {
    blob: Blob;
    /** Duração em segundos. */
    seconds: number;
    /** false = este navegador não converte; o arquivo original é enviado. */
    converted: boolean;
}

async function decodeMono(file: Blob): Promise<Float32Array> {
    const AudioContextClass = window.AudioContext
        || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const context = new AudioContextClass();
    try {
        const decoded = await context.decodeAudioData(await file.arrayBuffer());
        const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * RATE)), RATE);
        const source = offline.createBufferSource();
        source.buffer = decoded;
        source.connect(offline.destination);
        source.start();
        return (await offline.startRendering()).getChannelData(0);
    } finally {
        void context.close();
    }
}

async function canEncode(): Promise<boolean> {
    if (typeof AudioEncoder === 'undefined') return false;
    try {
        return !!(await AudioEncoder.isConfigSupported(ENCODER_CONFIG)).supported;
    } catch {
        return false;
    }
}

/** Lê o "pre-skip" do cabeçalho que o navegador informa (quando informa). */
function preSkipFrom(description: AllowSharedBufferSource | undefined): number | null {
    if (!description) return null;
    const bytes = ArrayBuffer.isView(description)
        ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
        : new Uint8Array(description);
    if (bytes.length < 19 || String.fromCharCode(...bytes.subarray(0, 8)) !== 'OpusHead') return null;
    return bytes[10] | (bytes[11] << 8);
}

async function encodeOgg(samples: Float32Array): Promise<Blob> {
    const packets: OpusPacket[] = [];
    let preSkip = 312;
    let failure: Error | null = null;
    const encoder = new AudioEncoder({
        output: (chunk, metadata) => {
            preSkip = preSkipFrom(metadata?.decoderConfig?.description) ?? preSkip;
            const data = new Uint8Array(chunk.byteLength);
            chunk.copyTo(data);
            packets.push({ data, samples: chunk.duration ? Math.round(chunk.duration * RATE / 1e6) : FRAME });
        },
        error: e => { failure = e; },
    });
    encoder.configure(ENCODER_CONFIG);
    for (let offset = 0; offset < samples.length; offset += FRAME) {
        const data = samples.slice(offset, offset + FRAME);
        const audio = new AudioData({
            format: 'f32-planar', sampleRate: RATE, numberOfChannels: 1, numberOfFrames: data.length,
            timestamp: Math.round(offset / RATE * 1e6), data,
        });
        encoder.encode(audio);
        audio.close();
    }
    await encoder.flush();
    encoder.close();
    if (failure) throw failure;
    if (!packets.length) throw new Error('O áudio está vazio.');
    return new Blob([muxOggOpus(packets, { preSkip }) as Uint8Array<ArrayBuffer>], { type: 'audio/ogg' });
}

export async function toVoiceNote(file: Blob): Promise<VoiceNote> {
    let samples: Float32Array;
    try {
        samples = await decodeMono(file);
    } catch {
        throw new Error('Não consegui ler este áudio. Tente um arquivo MP3, M4A ou OGG.');
    }
    const seconds = samples.length / RATE;
    if (!(await canEncode())) return { blob: file, seconds, converted: false };
    return { blob: await encodeOgg(samples), seconds, converted: true };
}
