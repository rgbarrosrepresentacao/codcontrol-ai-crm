import { describe, expect, it, vi } from 'vitest';
import { FakeQuery, fakeStore } from '@/test-utils/fake-supabase';

const campaign = (id: string, name: string, trigger: string) => ({ id, name, trigger_phrase: trigger, user_id: 'u', instance_id: 'i', is_active: true });
const store = fakeStore({ campaigns: [campaign('a', 'Cinta Modeladora', 'Quero a cinta'), campaign('b', 'Resina Brilho', 'Quero a resina')] });
vi.mock('@/lib/supabase-admin', () => ({ getSupabaseAdmin: () => ({ from: (table: string) => new FakeQuery(store, table) }) }));

import { CampaignService } from './campaigns';

describe('produtos desmarcados no Direct', () => {
    it('sem nada desmarcado, segue como antes', async () => {
        expect(await CampaignService.getCatalogueSummary('u', 'i')).toContain('Resina Brilho');
        expect(await CampaignService.getSingleActiveCampaignId('u', 'i')).toBeNull();
        expect(await CampaignService.detect('u', 'i', 'Quero a resina')).toBe('b');
    });

    it('o desmarcado sai do catálogo, da detecção e da escolha automática', async () => {
        expect(await CampaignService.getCatalogueSummary('u', 'i', ['b'])).toBe('- Cinta Modeladora: Gatilho: Quero a cinta');
        expect(await CampaignService.getSingleActiveCampaignId('u', 'i', ['b'])).toBe('a');
        expect(await CampaignService.detect('u', 'i', 'Quero a resina', ['b'])).toBeNull();
    });
});
