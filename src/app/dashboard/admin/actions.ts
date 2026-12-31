'use server'

import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { revalidatePath } from 'next/cache'
import { kiwify, kiwifyKeys } from '@/lib/kiwify'
import { monthTotals, salesWindow, toSale, type Sale } from '@/lib/kiwify-stats'
import { createSupabaseServerClient } from '@/lib/supabase-server'

async function requireAdmin() {
    const supabase = await createSupabaseServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Acesso Negado')
    
    const { data: profile } = await supabase.from('profiles').select('is_admin').eq('id', user.id).single()
    if (!profile || !profile.is_admin) throw new Error('Acesso Negado')
}

export async function toggleUserStatusAction(userId: string, isActive: boolean) {
    await requireAdmin()
    const adminSupabase = getSupabaseAdmin()
    const { error } = await adminSupabase.from('profiles').update({ is_active: !isActive }).eq('id', userId)
    if (error) throw new Error(error.message)
    return true
}

export async function deleteUserAction(userId: string) {
    await requireAdmin()
    const adminSupabase = getSupabaseAdmin()
    
    // Tenta deletar do Auth (isolará do sistema de login)
    const { error: authError } = await adminSupabase.auth.admin.deleteUser(userId)
    
    // Deleta do banco de dados (perfis, etc) - redundância de segurança
    const { error: dbError } = await adminSupabase.from('profiles').delete().eq('id', userId)
    
    if (authError && dbError) throw new Error(authError.message || dbError.message)
    
    revalidatePath('/dashboard/admin')
    return true
}


export async function saveAnnouncementAction(title: string, content: string, type: string) {
    await requireAdmin()
    const adminSupabase = getSupabaseAdmin()
    
    const { error } = await adminSupabase.from('announcements').insert({
        title,
        content,
        type,
        is_active: true
    })
    
    if (error) throw new Error(error.message)
    revalidatePath('/dashboard/admin')
    return true
}

export async function deleteAnnouncementAction(id: string) {
    await requireAdmin()
    const adminSupabase = getSupabaseAdmin()
    
    const { error } = await adminSupabase.from('announcements').delete().eq('id', id)
    if (error) throw new Error(error.message)
    revalidatePath('/dashboard/admin')
    return true
}

export async function saveMaterialAction(title: string, type: string, link: string) {
    await requireAdmin()
    const adminSupabase = getSupabaseAdmin()
    
    const { error } = await adminSupabase.from('academy_materials').insert({
        title,
        type,
        link
    })
    
    if (error) throw new Error(error.message)
    revalidatePath('/dashboard/tutoriais')
    revalidatePath('/dashboard/admin')
    return true
}

export async function deleteMaterialAction(id: string) {
    await requireAdmin()
    const adminSupabase = getSupabaseAdmin()
    
    const { error } = await adminSupabase.from('academy_materials').delete().eq('id', id)
    if (error) throw new Error(error.message)
    revalidatePath('/dashboard/tutoriais')
    revalidatePath('/dashboard/admin')
    return true
}

// ─── KIWIFY FINANCIAL ACTIONS ─────────────────────────────────────────

export async function getKiwifyStatsAction() {
    await requireAdmin()
    if (!kiwifyKeys()) return { state: 'missing' as const }
    try {
        const { start, end } = salesWindow()
        const sales: Sale[] = []
        let partial = false
        for (let page = 1; ; page++) {
            const res = await kiwify.getSales(start, end, page)
            const rows = res.data || []
            sales.push(...rows.map(toSale))
            if (rows.length < (Number(res.pagination?.page_size) || 100)) break
            if (page === 10) { partial = true; break }
        }
        const balance = await kiwify.getAccountBalance().catch((e) => {
            console.error('[KIWIFY_ACTION] Balance error:', e.message)
            return null
        })
        sales.sort((x, y) => y.createdAt.localeCompare(x.createdAt))
        return { state: 'ok' as const, balance, month: monthTotals(sales), sales: sales.slice(0, 15), partial }
    } catch (e: any) {
        console.error('[KIWIFY_ACTION] Sales error:', e.message)
        return { state: 'error' as const }
    }
}

export async function refundKiwifyOrderAction(orderId: string) {
    await requireAdmin()
    try {
        await kiwify.refundSale(orderId)
        revalidatePath('/dashboard/admin')
        return true
    } catch (e: any) {
        throw new Error(e.message)
    }
}
