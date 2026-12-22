import { describe, it, expect } from 'vitest';
import { muxOggOpus, oggCrc, oggOpusSeconds } from './ogg-opus';

/** Lê as páginas de volta, conferindo o CRC de cada uma. */
function readPages(file: Uint8Array) {
    const pages: { type: number; granule: number; seq: number; packets: number[] }[] = [];
    let offset = 0;
    while (offset < file.length) {
        expect(String.fromCharCode(...file.subarray(offset, offset + 4))).toBe('OggS');
        const view = new DataView(file.buffer, file.byteOffset + offset);
        const count = file[offset + 26];
        const lacing = Array.from(file.subarray(offset + 27, offset + 27 + count));
        const size = 27 + count + lacing.reduce((a, b) => a + b, 0);
        const page = file.slice(offset, offset + size);
        const crc = new DataView(page.buffer).getUint32(22, true);
        page.fill(0, 22, 26);
        expect(oggCrc(page)).toBe(crc);
        const packets: number[] = [];
        let length = 0;
        for (const l of lacing) { length += l; if (l < 255) { packets.push(length); length = 0; } }
        pages.push({ type: file[offset + 5], granule: view.getUint32(6, true), seq: view.getUint32(18, true), packets });
        offset += size;
    }
    return pages;
}

describe('muxOggOpus', () => {
    it('cria cabeçalhos, pacotes e fim de arquivo válidos', () => {
        const packets = Array.from({ length: 120 }, (_, i) => ({ data: new Uint8Array(i === 3 ? 510 : 80).fill(i), samples: 960 }));
        const pages = readPages(muxOggOpus(packets, { serial: 7 }));
        expect(pages[0]).toMatchObject({ type: 2, seq: 0, packets: [19] });
        expect(pages[1].packets.length).toBe(1);
        const audio = pages.slice(2);
        expect(audio.flatMap(p => p.packets)).toHaveLength(120);
        expect(audio[0].packets[3]).toBe(510); // pacote múltiplo de 255 fecha com segmento 0
        expect(audio.map(p => p.seq)).toEqual([2, 3, 4]);
        expect(audio.at(-1)!.type).toBe(4);
        expect(audio.at(-1)!.granule).toBe(120 * 960);
    });

    it('lê a duração de volta', () => {
        const packets = Array.from({ length: 150 }, () => ({ data: new Uint8Array(80), samples: 960 }));
        expect(oggOpusSeconds(muxOggOpus(packets))).toBeCloseTo(3);
        expect(oggOpusSeconds(new Uint8Array([1, 2, 3]))).toBeNull();
    });
});
