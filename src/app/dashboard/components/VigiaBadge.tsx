'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ShieldCheck, ShieldOff } from 'lucide-react'

interface Overview {
  tableReady: boolean
  settings: { vigia_on: boolean }
  open: { alerted_at: string | null }[]
}

const pill = 'px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5'

/** Dashboard: uma linha só com a situação do Vigia. Os ajustes ficam em Conta → Vigia e avisos. */
export function VigiaBadge() {
  const [data, setData] = useState<Overview | null>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/vigia', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (alive) setData(d) })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  if (!data || !data.tableReady) return null

  if (!data.settings.vigia_on) {
    return (
      <Link href="/dashboard/vigia" className={`${pill} border-slate-200 bg-white text-slate-600 hover:bg-slate-50`}>
        <ShieldOff className="w-3.5 h-3.5" /> Ligar o Vigia
      </Link>
    )
  }

  const problems = data.open.filter(p => p.alerted_at).length
  return problems > 0 ? (
    <Link href="/dashboard/vigia" className={`${pill} border-rose-200 bg-rose-50 text-rose-700`}>
      <AlertTriangle className="w-3.5 h-3.5" /> Vigia: {problems === 1 ? '1 problema agora' : `${problems} problemas agora`}
    </Link>
  ) : (
    <Link href="/dashboard/vigia" className={`${pill} border-emerald-200 bg-emerald-50 text-emerald-700`}>
      <ShieldCheck className="w-3.5 h-3.5" /> Vigia: tudo funcionando
    </Link>
  )
}
