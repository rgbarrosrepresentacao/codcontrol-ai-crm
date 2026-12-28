'use client'
import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { isMemberPage } from '@/services/team/team'

/** Quem está logado e de quem são os dados (o atendente trabalha na conta do dono). */
export interface AccountInfo {
    userId: string
    accountId: string
    isMember: boolean
    /** Nome de quem está logado (aparece nas mensagens do atendente). */
    myName: string
}

const Ctx = createContext<AccountInfo | null>(null)

export function AccountProvider({ value, children }: { value: AccountInfo; children: ReactNode }) {
    return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** Sempre dentro do painel (/dashboard). */
export function useAccount(): AccountInfo {
    const account = useContext(Ctx)
    if (!account) throw new Error('useAccount fora do painel')
    return account
}

/** O atendente só abre o chat, a agenda e a tela do app; o resto volta para o chat. */
export function MemberGuard({ children }: { children: ReactNode }) {
    const { isMember } = useAccount()
    const pathname = usePathname()
    const router = useRouter()
    const blocked = isMember && !isMemberPage(pathname)

    useEffect(() => {
        if (blocked) router.replace('/dashboard/chat')
    }, [blocked, router])

    return blocked ? null : <>{children}</>
}
