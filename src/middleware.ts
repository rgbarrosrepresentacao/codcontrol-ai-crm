import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { isPagesHost } from '@/services/sales-pages/rules'

export async function middleware(request: NextRequest) {
    const pathname = request.nextUrl.pathname
    // Domínio das páginas de venda dos clientes: sem login nem sessão do CRM.
    if (isPagesHost(request.headers.get('host'))) return NextResponse.next()
    // Link de troca de senha que caiu na página inicial (?code=...): leva para a tela de nova senha.
    if (pathname === '/') {
        const code = request.nextUrl.searchParams.get('code')
        if (!code) return NextResponse.next()
        // Endereço do site público: atrás do proxy o request.url aponta para localhost.
        return NextResponse.redirect(new URL(`/reset-password?code=${encodeURIComponent(code)}`, publicOrigin()))
    }
    const response = NextResponse.next()

    try {
        // Cria cliente Supabase que lê/escreve cookies da request
        const supabase = createServerClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
            {
                cookies: {
                    getAll() {
                        return request.cookies.getAll()
                    },
                    setAll(cookiesToSet) {
                        cookiesToSet.forEach(({ name, value, options }) => {
                            response.cookies.set(name, value, options)
                        })
                    },
                },
            }
        )

        // Verifica a sessão com o servidor (valida de verdade)
        const { data: { session }, error } = await supabase.auth.getSession()

        // Se deu erro na sessão (corrompida/expirada), limpa os cookies e deixa passar
        if (error) {
            const clearResponse = pathname.startsWith('/dashboard')
                ? NextResponse.redirect(new URL('/login', request.url))
                : NextResponse.next()

            // Apaga todos os cookies de auth do Supabase
            request.cookies.getAll().forEach(cookie => {
                if (cookie.name.includes('sb-') && cookie.name.includes('-auth-token')) {
                    clearResponse.cookies.delete(cookie.name)
                }
            })
            return clearResponse
        }

        const hasValidSession = !!session

        // Sem sessão → protege o dashboard
        if (!hasValidSession && pathname.startsWith('/dashboard')) {
            const loginUrl = new URL('/login', request.url)
            loginUrl.searchParams.set('from', pathname)
            return NextResponse.redirect(loginUrl)
        }

        // Com sessão válida → não deixa acessar login/register.
        // O cookie sozinho não basta: depois de "Sair" em outro aparelho ele ainda parece válido,
        // o painel recusa e devolve para cá, e o navegador fica em círculo. Pergunta ao servidor.
        if (hasValidSession && (pathname === '/login' || pathname === '/register')) {
            const { data: { user }, error: userError } = await supabase.auth.getUser()
            if (user) return NextResponse.redirect(new URL('/dashboard', request.url))
            // Sessão encerrada → apaga o cookie. Banco fora do ar não desloga ninguém.
            if (userError?.name === 'AuthSessionMissingError' || userError?.status === 401 || userError?.status === 403) {
                const clearResponse = NextResponse.next()
                request.cookies.getAll().forEach(cookie => {
                    if (cookie.name.includes('sb-') && cookie.name.includes('-auth-token')) {
                        clearResponse.cookies.delete(cookie.name)
                    }
                })
                return clearResponse
            }
        }

    } catch {
        // Se qualquer erro acontecer, redireciona para login de forma segura
        if (pathname.startsWith('/dashboard')) {
            return NextResponse.redirect(new URL('/login', request.url))
        }
    }

    return response
}

function publicOrigin(): string {
    try { return new URL(process.env.NEXT_PUBLIC_APP_URL || '').origin } catch { return 'https://codcontrolpro.bond' }
}

export const config = {
    matcher: [
        '/',
        '/dashboard/:path*',
        '/login',
        '/register',
    ],
}
