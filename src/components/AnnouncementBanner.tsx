'use client'
import { useState, useEffect, useRef } from 'react'
import { supabase } from '@/lib/supabase'
import { Bell, ExternalLink } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { ptBR } from 'date-fns/locale'

/**
 * Sininho de novidades. Fica dentro do menu: no computador ao lado do logo (a lista abre para
 * a direita), no celular na barra de cima (a lista abre para baixo). Antes ele flutuava por cima
 * das telas e cobria botões.
 */
export function AnnouncementBanner({ placement = 'mobile' }: { placement?: 'sidebar' | 'mobile' }) {
    const [announcements, setAnnouncements] = useState<any[]>([])
    const [isOpen, setIsOpen] = useState(false)
    const [unread, setUnread] = useState(false)
    const popoverRef = useRef<HTMLDivElement>(null)

    useEffect(() => {
        const fetchAnnouncements = async () => {
            const { data } = await supabase
                .from('announcements')
                .select('*')
                .eq('is_active', true)
                .order('created_at', { ascending: false })
            
            if (data) {
                setAnnouncements(data)
                if (data.length > 0) setUnread(true)
            }
        }

        fetchAnnouncements()

        // Realtime updates
        const channel = supabase
            .channel(`announcements-${placement}`)
            .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, () => {
                fetchAnnouncements()
                setUnread(true)
            })
            .subscribe()

        return () => {
            supabase.removeChannel(channel)
        }
    }, [placement])

    // Fechar popover ao clicar fora
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (popoverRef.current && !popoverRef.current.contains(event.target as Node)) {
                setIsOpen(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])

    return (
        <div className="relative" ref={popoverRef}>
            {/* Sininho Botão */}
            <button 
                onClick={() => {
                    setIsOpen(!isOpen)
                    if (!isOpen) setUnread(false) // marca como lido ao abrir
                }}
                title="Novidades"
                aria-label="Novidades"
                className="relative w-8 h-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
            >
                <Bell className="w-[18px] h-[18px]" />
                {unread && announcements.length > 0 && (
                    <span className="absolute top-1 right-1 w-2 h-2 bg-rose-500 rounded-full ring-2 ring-white" />
                )}
            </button>

            {/* Popover / Dropdown */}
            {isOpen && (
                <div className={
                    placement === 'sidebar'
                        ? 'absolute top-0 left-full ml-3 z-50 w-[380px] bg-card border border-border rounded-2xl shadow-2xl overflow-hidden animate-slide-up origin-top-left'
                        : 'absolute top-full right-0 mt-3 z-50 w-[min(320px,calc(100vw-2rem))] bg-card border border-border rounded-2xl shadow-2xl overflow-hidden animate-slide-up origin-top-right'
                }>
                    
                    {/* Header Verde do Popover */}
                    <div className="bg-[#10b981] p-4 flex items-center justify-between text-white">
                        <h3 className="font-bold flex items-center gap-2">
                            Últimas Atualizações 
                        </h3>
                        <ExternalLink className="w-4 h-4 opacity-70" />
                    </div>
                    
                    {/* Lista de Comunicados */}
                    <div className="max-h-[400px] overflow-y-auto divide-y divide-border">
                        {announcements.length === 0 ? (
                            <div className="p-6 text-center text-muted-foreground text-sm">
                                Nenhuma atualização no momento.
                            </div>
                        ) : (
                            announcements.map((item, i) => {
                                // Configuração de tags como no exemplo: NEW (Verde), FIX (Laranja), etc.
                                const tagConfig: any = {
                                    info: { label: 'NEW', color: 'bg-emerald-500 text-white' },
                                    warning: { label: 'FIX', color: 'bg-orange-500 text-white' },
                                    critical: { label: 'URGENT', color: 'bg-red-500 text-white' }
                                }
                                const tag = tagConfig[item.type] || tagConfig.info

                                let timeAgo = ''
                                try {
                                    timeAgo = formatDistanceToNow(new Date(item.created_at), { addSuffix: true, locale: ptBR })
                                } catch (e) {}

                                return (
                                    <div key={item.id || i} className="p-5 hover:bg-secondary/30 transition-colors">
                                        <div className="text-xs text-muted-foreground mb-2 font-medium">{timeAgo}</div>
                                        <h4 className="font-bold text-foreground text-[15px] leading-tight mb-2">
                                            {item.title}
                                        </h4>
                                        <p className="text-sm text-muted-foreground leading-relaxed mb-4">
                                            {item.content}
                                        </p>
                                        <span className={`inline-block px-2.5 py-0.5 rounded text-[10px] font-bold tracking-wider ${tag.color}`}>
                                            {tag.label}
                                        </span>
                                    </div>
                                )
                            })
                        )}
                    </div>

                    {/* Footer Padrão */}
                    <div className="p-3 border-t border-border bg-secondary/30 text-center">
                        <span className="text-xs text-muted-foreground font-medium flex items-center justify-center gap-2">
                            <span className="w-3 h-3 border-2 border-muted-foreground/30 border-t-muted-foreground rounded-full animate-spin" />
                            Powered by CodControl
                        </span>
                    </div>

                </div>
            )}
        </div>
    )
}
