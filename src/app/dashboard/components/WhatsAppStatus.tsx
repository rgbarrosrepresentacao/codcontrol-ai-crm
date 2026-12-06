import { Smartphone, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';

interface WhatsAppInstance {
    id: string;
    display_name?: string;
    instance_name: string;
    phone_number?: string;
    status: string;
    /** Já calculado com isInstanceOnline (na Meta vale o teste de conexão). */
    online: boolean;
    is_meta: boolean;
    /** Mensagens de hoje neste número. */
    received_today: number;
    sent_today: number;
}

interface WhatsAppStatusProps {
    instances: WhatsAppInstance[];
}

export function WhatsAppStatus({ instances }: WhatsAppStatusProps) {
    return (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-teal-50 flex items-center justify-center border border-teal-200/60">
                        <Smartphone className="w-4 h-4 text-teal-600" />
                    </div>
                    <h3 className="font-extrabold text-base text-slate-900">Seus números de WhatsApp</h3>
                </div>
                <a href="/dashboard/whatsapp" className="text-[11px] font-bold text-teal-600 hover:text-teal-700 tracking-wider flex items-center gap-1">
                    Gerenciar <Zap className="w-3 h-3" />
                </a>
            </div>

            {instances.length === 0 ? (
                <div className="py-10 flex flex-col items-center gap-4 bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                    <div className="w-14 h-14 rounded-2xl bg-white flex items-center justify-center border border-slate-200 shadow-sm">
                        <Smartphone className="w-7 h-7 text-slate-400" />
                    </div>
                    <div className="text-center">
                        <p className="text-sm font-bold text-slate-700 mb-1">Nenhuma instância conectada</p>
                        <p className="text-xs text-slate-500 font-medium">Conecte seu WhatsApp para começar a atender</p>
                    </div>
                    <a href="/dashboard/whatsapp" className="bg-teal-500 text-white text-xs font-extrabold px-5 py-2.5 rounded-xl hover:bg-teal-600 transition-colors shadow-sm inline-flex items-center gap-2">
                        <Zap className="w-3.5 h-3.5" /> Conectar Agora
                    </a>
                </div>
            ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                    {instances.map((inst) => (
                        <div
                            key={inst.id}
                            className={cn(
                                "rounded-xl p-4 border transition-all hover:shadow-md",
                                inst.online
                                    ? "bg-emerald-50/50 border-emerald-200"
                                    : "bg-slate-50/80 border-slate-200"
                            )}
                        >
                            {/* Top row */}
                            <div className="flex items-center gap-2.5 mb-3">
                                <div className={cn(
                                    "w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border",
                                    inst.online ? "bg-emerald-100 border-emerald-200" : "bg-slate-200/60 border-slate-300"
                                )}>
                                    <Smartphone className={cn("w-4 h-4", inst.online ? 'text-emerald-700' : 'text-slate-500')} />
                                </div>
                                <div className="min-w-0">
                                    <div className="text-sm font-bold text-slate-900 truncate leading-tight">
                                        {inst.display_name || inst.instance_name}
                                    </div>
                                    <div className="flex items-center gap-1.5 mt-0.5">
                                        <div className={cn(
                                            "w-2 h-2 rounded-full shrink-0",
                                            inst.online ? 'bg-emerald-500' :
                                            inst.status === 'qr_code' ? 'bg-amber-500' : 'bg-slate-400'
                                        )} />
                                        <span className={cn(
                                            "text-[10px] font-extrabold leading-none",
                                            inst.online ? 'text-emerald-700' :
                                            inst.status === 'qr_code' ? 'text-amber-700' : 'text-slate-500'
                                        )}>
                                            {inst.online ? 'Funcionando' : inst.status === 'qr_code' ? 'Aguardando QR Code' : 'Fora do ar'}{inst.is_meta ? ' · API Oficial' : ''}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Stats */}
                            <div className="grid grid-cols-2 gap-2">
                                <div className="bg-white rounded-lg p-2.5 border border-slate-200/80">
                                    <div className="text-[9px] uppercase font-bold text-slate-400 tracking-wider leading-none mb-1">Recebidas hoje</div>
                                    <div className="text-base font-black text-teal-600 leading-none">{inst.received_today}</div>
                                </div>
                                <div className="bg-white rounded-lg p-2.5 border border-slate-200/80">
                                    <div className="text-[9px] uppercase font-bold text-slate-400 tracking-wider leading-none mb-1">Enviadas hoje</div>
                                    <div className="text-base font-black text-emerald-600 leading-none">{inst.sent_today}</div>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
