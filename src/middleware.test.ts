import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const auth = { getSession: vi.fn(), getUser: vi.fn() };
vi.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth }) }));

import { middleware } from './middleware';

const open = (path: string) => middleware(new NextRequest(`https://codcontrolpro.bond${path}`, {
    headers: { host: 'codcontrolpro.bond', cookie: 'sb-banco-auth-token=abc' },
}));
const deleted = (res: Response) => (res.headers.get('set-cookie') ?? '').includes('sb-banco-auth-token=;');

describe('login com cookie guardado', () => {
    beforeEach(() => {
        auth.getSession.mockResolvedValue({ data: { session: {} }, error: null });
    });

    it('sessão válida vai para o painel', async () => {
        auth.getUser.mockResolvedValue({ data: { user: { id: '1' } }, error: null });
        const res = await open('/login');
        expect(res.headers.get('location')).toBe('https://codcontrolpro.bond/dashboard');
    });

    it.each([
        ['AuthSessionMissingError', 400],
        ['AuthApiError', 403],
    ])('sessão encerrada em outro aparelho (%s) mostra o login e apaga o cookie', async (name, status) => {
        auth.getUser.mockResolvedValue({ data: { user: null }, error: { name, status } });
        const res = await open('/login');
        expect(res.headers.get('location')).toBeNull();
        expect(deleted(res)).toBe(true);
    });

    it('banco fora do ar não apaga o cookie nem entra em círculo', async () => {
        auth.getUser.mockResolvedValue({ data: { user: null }, error: { name: 'AuthRetryableFetchError', status: 503 } });
        const res = await open('/register');
        expect(res.headers.get('location')).toBeNull();
        expect(deleted(res)).toBe(false);
    });
});
