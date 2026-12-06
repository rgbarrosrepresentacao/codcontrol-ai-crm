'use client';

import {
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
} from 'recharts';

const tooltipStyle = {
  contentStyle: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderRadius: '12px',
    color: '#F8FAFC',
    fontSize: '12px',
    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.2)',
  },
  cursor: { fill: 'rgba(226, 232, 240, 0.4)' },
};

const axisStyle = {
  axisLine: false as const,
  tickLine: false as const,
  tick: { fill: '#64748B', fontSize: 11, fontWeight: 500 },
};

// Tamanho inicial evita o aviso "width(-1)" quando a página é montada no servidor.
const INITIAL = { width: 320, height: 180 };

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// ─── Vendas dos últimos 7 dias ──────────────────────────────────────────────
export function SalesChart({ data }: { data: { label: string; pedidos: number; valor: number }[] }) {
  const total = data.reduce((n, d) => n + d.valor, 0);
  const count = data.reduce((n, d) => n + d.pedidos, 0);
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] flex flex-col justify-between">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h3 className="font-semibold text-[15px] text-slate-900">Vendas dos últimos 7 dias</h3>
          <p className="text-xs text-slate-500">Pedidos confirmados no WhatsApp (sem cancelados)</p>
        </div>
        <div className="text-right">
          <div className="text-lg font-bold text-slate-900 leading-none">{brl(total)}</div>
          <div className="text-xs text-slate-500 mt-1">{count} {count === 1 ? 'pedido' : 'pedidos'}</div>
        </div>
      </div>
      <div className="h-[200px] w-full">
        <ResponsiveContainer width="100%" height="100%" initialDimension={INITIAL}>
          <BarChart data={data} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
            <XAxis dataKey="label" {...axisStyle} />
            <YAxis {...axisStyle} allowDecimals={false} />
            <Tooltip
              {...tooltipStyle}
              formatter={(v, _n, item) => [`${v} ${Number(v) === 1 ? 'pedido' : 'pedidos'} · ${brl(Number(item?.payload?.valor) || 0)}`, 'Vendas']}
            />
            <Bar dataKey="pedidos" fill="#10B981" radius={[6, 6, 0, 0]} barSize={28} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

// ─── Mensagens por hora (hoje) ──────────────────────────────────────────────
export function MessageVolumeChart({ data }: { data: { hour: string; count: number }[] }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] flex flex-col justify-between">
      <div className="mb-4">
        <h3 className="font-semibold text-[15px] text-slate-900">Mensagens por hora</h3>
        <p className="text-xs text-slate-500">Recebidas e enviadas hoje</p>
      </div>
      <div className="h-[180px] w-full">
        <ResponsiveContainer width="100%" height="100%" initialDimension={INITIAL}>
          <AreaChart data={data} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
            <defs>
              <linearGradient id="gradMsg" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#14B8A6" stopOpacity={0.4} />
                <stop offset="95%" stopColor="#14B8A6" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
            <XAxis dataKey="hour" {...axisStyle} interval={3} />
            <YAxis {...axisStyle} allowDecimals={false} />
            <Tooltip {...tooltipStyle} formatter={(v) => [v, 'Mensagens']} />
            <Area
              type="monotone"
              dataKey="count"
              stroke="#14B8A6"
              strokeWidth={2.5}
              fill="url(#gradMsg)"
              activeDot={{ r: 5, stroke: '#14B8A6', strokeWidth: 2, fill: '#fff' }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
