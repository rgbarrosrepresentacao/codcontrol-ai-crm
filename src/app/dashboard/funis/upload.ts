import { supabase } from '@/lib/supabase'

/** Guarda um arquivo do funil e devolve o endereço público. */
export async function uploadFunnelAsset(file: Blob, extension: string): Promise<{ path: string; url: string }> {
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) throw new Error('Sua sessão expirou. Entre de novo.')
    const path = `${user.id}/funis/${crypto.randomUUID()}.${extension}`
    const { error } = await supabase.storage.from('funnel-assets').upload(path, file, { contentType: file.type || undefined })
    if (error) throw new Error(error.message)
    return { path, url: supabase.storage.from('funnel-assets').getPublicUrl(path).data.publicUrl }
}
