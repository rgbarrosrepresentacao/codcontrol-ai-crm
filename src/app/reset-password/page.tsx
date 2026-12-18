'use client'
import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useRouter, useSearchParams } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { Lock, Eye, EyeOff, Loader2, CheckCircle2, ShieldCheck, LinkIcon } from 'lucide-react'
import { passwordStrength } from '@/lib/password-strength'

const schema = z.object({
    password: z.string().min(6, 'A senha precisa ter pelo menos 6 caracteres'),
    confirmPassword: z.string(),
}).refine((data) => data.password === data.confirmPassword, {
    message: 'As duas senhas não estão iguais',
    path: ['confirmPassword'],
})

type FormData = z.infer<typeof schema>
type Etapa = 'verificando' | 'pronto' | 'invalido' | 'sucesso'

export default function ResetPasswordPage() {
    return (
        <Suspense fallback={<Moldura><Verificando /></Moldura>}>
            <ResetPassword />
        </Suspense>
    )
}

function ResetPassword() {
    const router = useRouter()
    const params = useSearchParams()
    const [etapa, setEtapa] = useState<Etapa>('verificando')
    const [showPassword, setShowPassword] = useState(false)

    const { register, handleSubmit, watch, formState: { errors, isSubmitting } } = useForm<FormData>({
        resolver: zodResolver(schema),
    })
    const forca = passwordStrength(watch('password') || '')

    // Abre a sessão de troca de senha a partir do link do e-mail.
    // Aceita os três jeitos que o Supabase usa: token_hash, code e #access_token.
    useEffect(() => {
        let ativo = true
        const validar = async () => {
            const tokenHash = params.get('token_hash')
            const code = params.get('code')
            let ok = false
            if (tokenHash) {
                const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
                ok = !error
            } else if (code) {
                const { error } = await supabase.auth.exchangeCodeForSession(code)
                ok = !error
            }
            if (!ok) {
                // Link antigo com #access_token: o cliente do Supabase já abre a sessão sozinho.
                const { data } = await supabase.auth.getSession()
                ok = !!data.session
            }
            if (!ativo) return
            if (ok && (tokenHash || code)) window.history.replaceState(null, '', '/reset-password')
            setEtapa(ok ? 'pronto' : 'invalido')
        }
        validar()
        return () => { ativo = false }
    }, [params])

    const onSubmit = async (data: FormData) => {
        const { error } = await supabase.auth.updateUser({ password: data.password })
        if (error) {
            const msg = /different from the old/i.test(error.message)
                ? 'A senha nova precisa ser diferente da antiga.'
                : /session|expired|jwt/i.test(error.message)
                    ? 'O link venceu. Peça um novo link para trocar a senha.'
                    : 'Não foi possível trocar a senha. Tente de novo.'
            toast.error(msg)
            return
        }
        setEtapa('sucesso')
        setTimeout(() => router.push('/dashboard'), 2500)
    }

    return (
        <Moldura>
            {etapa === 'verificando' && <Verificando />}

            {etapa === 'invalido' && (
                <div className="text-center py-4">
                    <div className="w-16 h-16 rounded-full bg-amber-500/15 flex items-center justify-center mx-auto mb-4">
                        <LinkIcon className="w-8 h-8 text-amber-400" />
                    </div>
                    <h2 className="text-lg font-semibold text-foreground mb-2">Este link não vale mais</h2>
                    <p className="text-muted-foreground text-sm mb-6">
                        O link para trocar a senha vale por 1 hora e só pode ser usado uma vez. Peça um novo, é rapidinho.
                    </p>
                    <Link href="/forgot-password" className="inline-block gradient-primary text-white font-semibold px-6 py-2.5 rounded-lg hover:opacity-90 text-sm">
                        Pedir novo link
                    </Link>
                </div>
            )}

            {etapa === 'sucesso' && (
                <div className="text-center py-6">
                    <div className="w-16 h-16 rounded-full bg-emerald-500/20 flex items-center justify-center mx-auto mb-4">
                        <CheckCircle2 className="w-8 h-8 text-emerald-400" />
                    </div>
                    <h2 className="text-xl font-bold text-foreground mb-2">Senha trocada!</h2>
                    <p className="text-muted-foreground text-sm">Tudo certo. Já estamos te levando para o painel…</p>
                </div>
            )}

            {etapa === 'pronto' && (
                <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                    <div>
                        <label className="block text-sm font-medium text-foreground mb-1.5">Nova senha</label>
                        <div className="relative">
                            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <input
                                {...register('password')}
                                type={showPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                autoFocus
                                placeholder="Mínimo de 6 caracteres"
                                className="w-full bg-input border border-border rounded-lg pl-10 pr-10 py-2.5 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary transition-all text-sm"
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                aria-label={showPassword ? 'Esconder senha' : 'Mostrar senha'}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                            >
                                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                        </div>
                        {forca.nivel > 0 && (
                            <div className="mt-2">
                                <div className="flex gap-1">
                                    {[1, 2, 3, 4].map(i => (
                                        <div key={i} className={`h-1 flex-1 rounded-full ${i <= forca.nivel ? forca.cor : 'bg-border'}`} />
                                    ))}
                                </div>
                                <p className="text-xs text-muted-foreground mt-1">{forca.texto}</p>
                            </div>
                        )}
                        {errors.password && <p className="text-destructive text-xs mt-1">{errors.password.message}</p>}
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-foreground mb-1.5">Repita a nova senha</label>
                        <div className="relative">
                            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                            <input
                                {...register('confirmPassword')}
                                type={showPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                placeholder="Digite de novo"
                                className="w-full bg-input border border-border rounded-lg pl-10 py-2.5 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary transition-all text-sm"
                            />
                        </div>
                        {errors.confirmPassword && <p className="text-destructive text-xs mt-1">{errors.confirmPassword.message}</p>}
                    </div>

                    <button
                        type="submit"
                        disabled={isSubmitting}
                        className="w-full gradient-primary text-white font-semibold py-3 rounded-lg hover:opacity-90 transition-all flex items-center justify-center gap-2 disabled:opacity-60 shadow-lg shadow-primary/20 mt-2"
                    >
                        {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                        Salvar nova senha
                    </button>

                    <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground pt-1">
                        <ShieldCheck className="w-3.5 h-3.5" /> Ninguém da CodControl pede sua senha.
                    </p>
                </form>
            )}
        </Moldura>
    )
}

function Verificando() {
    return (
        <div className="text-center py-8">
            <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto mb-3" />
            <p className="text-muted-foreground text-sm">Conferindo o seu link…</p>
        </div>
    )
}

function Moldura({ children }: { children: React.ReactNode }) {
    return (
        <div className="min-h-screen gradient-hero flex items-center justify-center p-4">
            <div className="w-full max-w-md animate-slide-up">
                <div className="text-center mb-8">
                    <Link href="/" className="inline-flex items-center gap-2 mb-6">
                        <Image src="/logo.png" alt="" width={40} height={40} className="rounded-xl" />
                        <span className="font-bold text-xl text-foreground">CodControl AI CRM</span>
                    </Link>
                    <h1 className="text-2xl font-bold text-foreground mb-1">Criar nova senha</h1>
                    <p className="text-muted-foreground text-sm">Escolha uma senha que você não usa em outro lugar</p>
                </div>
                <div className="gradient-card border border-border rounded-2xl p-8 shadow-2xl">{children}</div>
            </div>
        </div>
    )
}
