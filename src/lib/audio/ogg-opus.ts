/**
 * Monta um arquivo Ogg/Opus (RFC 7845), o formato de mensagem de voz do WhatsApp,
 * a partir dos pacotes Opus que o navegador gera. Sem dependências.
 */

export interface OpusPacket {
    data: Uint8Array;
    /** Duração do pacote em amostras a 48 kHz (960 = 20 ms). */
    samples: number;
}

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let r = i << 24;
        for (let j = 0; j < 8; j++) r = (r & 0x80000000) ? ((r << 1) ^ 0x04c11db7) : (r << 1);
        table[i] = r >>> 0;
    }
    return table;
})();

export function oggCrc(bytes: Uint8Array): number {
    let crc = 0;
    for (let i = 0; i < bytes.length; i++) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ bytes[i]) & 0xff]) >>> 0;
    return crc;
}

const BOS = 0x02;
const EOS = 0x04;

function page(packets: Uint8Array[], headerType: number, granule: number, serial: number, sequence: number): Uint8Array {
    const lacing: number[] = [];
    for (const p of packets) {
        for (let n = p.length; ; n -= 255) {
            if (n >= 255) lacing.push(255);
            else { lacing.push(n); break; }
        }
    }
    const size = packets.reduce((sum, p) => sum + p.length, 0);
    const out = new Uint8Array(27 + lacing.length + size);
    const view = new DataView(out.buffer);
    out.set([0x4f, 0x67, 0x67, 0x53, 0, headerType]); // "OggS", versão 0
    view.setUint32(6, granule % 0x100000000, true);
    view.setUint32(10, Math.floor(granule / 0x100000000), true);
    view.setUint32(14, serial, true);
    view.setUint32(18, sequence, true);
    out[26] = lacing.length;
    out.set(lacing, 27);
    let offset = 27 + lacing.length;
    for (const p of packets) { out.set(p, offset); offset += p.length; }
    view.setUint32(22, oggCrc(out), true);
    return out;
}

function ascii(text: string): number[] {
    return Array.from(text, c => c.charCodeAt(0));
}

function opusHead(channels: number, preSkip: number): Uint8Array {
    const head = new Uint8Array(19);
    const view = new DataView(head.buffer);
    head.set(ascii('OpusHead'));
    head[8] = 1;                      // versão
    head[9] = channels;
    view.setUint16(10, preSkip, true);
    view.setUint32(12, 48000, true);  // taxa de origem
    view.setInt16(16, 0, true);       // ganho
    head[18] = 0;                     // mono/estéreo simples
    return head;
}

function opusTags(vendor: string): Uint8Array {
    const tags = new Uint8Array(8 + 4 + vendor.length + 4);
    const view = new DataView(tags.buffer);
    tags.set(ascii('OpusTags'));
    view.setUint32(8, vendor.length, true);
    tags.set(ascii(vendor), 12);
    view.setUint32(12 + vendor.length, 0, true);
    return tags;
}

export function muxOggOpus(
    packets: OpusPacket[],
    options: { channels?: number; preSkip?: number; serial?: number } = {},
): Uint8Array {
    const channels = options.channels ?? 1;
    const preSkip = options.preSkip ?? 312;
    const serial = options.serial ?? (Math.floor(Math.random() * 0xffffffff) >>> 0);

    const pages: Uint8Array[] = [
        page([opusHead(channels, preSkip)], BOS, 0, serial, 0),
        page([opusTags('CodControl')], 0, 0, serial, 1),
    ];

    let sequence = 2;
    let granule = 0;
    let group: Uint8Array[] = [];
    let segments = 0;
    const flush = (last: boolean) => {
        if (!group.length) return;
        pages.push(page(group, last ? EOS : 0, granule, serial, sequence++));
        group = [];
        segments = 0;
    };
    packets.forEach((packet, index) => {
        const needed = Math.floor(packet.data.length / 255) + 1;
        if (segments + needed > 255 || group.length >= 50) flush(false); // ~1 s por página
        group.push(packet.data);
        segments += needed;
        granule += packet.samples;
        if (index === packets.length - 1) flush(true);
    });

    const total = pages.reduce((sum, p) => sum + p.length, 0);
    const file = new Uint8Array(total);
    let offset = 0;
    for (const p of pages) { file.set(p, offset); offset += p.length; }
    return file;
}

/** Duração de um Ogg/Opus: a posição da última página, em 48 mil amostras por segundo. */
export function oggOpusSeconds(bytes: Uint8Array): number | null {
    for (let i = bytes.length - 27; i >= 0; i--) {
        if (bytes[i] !== 0x4f || bytes[i + 1] !== 0x67 || bytes[i + 2] !== 0x67 || bytes[i + 3] !== 0x53) continue;
        const view = new DataView(bytes.buffer, bytes.byteOffset + i + 6, 8);
        const samples = view.getUint32(4, true) * 4294967296 + view.getUint32(0, true);
        return samples > 0 ? samples / 48000 : null;
    }
    return null;
}
