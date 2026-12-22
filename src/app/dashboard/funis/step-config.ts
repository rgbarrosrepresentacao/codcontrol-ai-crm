import { Clock, Flag, GitBranch, Image as ImageIcon, Link2, MessageSquare, Mic, Video, type LucideIcon } from 'lucide-react';
import type { StepType } from './model';

export const STEP_CONFIG: Record<StepType, { label: string; hint: string; icon: LucideIcon; tile: string }> = {
    text:      { label: 'Mensagem',         hint: 'Escreva o que o cliente vai receber',        icon: MessageSquare, tile: 'bg-sky-100 text-sky-600' },
    audio:     { label: 'Áudio de voz',     hint: 'Sua voz, chega como se fosse na hora',       icon: Mic,           tile: 'bg-emerald-100 text-emerald-600' },
    image:     { label: 'Foto',             hint: 'Mostre o produto',                           icon: ImageIcon,     tile: 'bg-orange-100 text-orange-600' },
    video:     { label: 'Vídeo',            hint: 'Demonstração ou depoimento',                 icon: Video,         tile: 'bg-violet-100 text-violet-600' },
    delay:     { label: 'Espera',           hint: 'Dá um tempo antes da próxima',               icon: Clock,         tile: 'bg-slate-100 text-slate-600' },
    condition: { label: 'Pergunta Sim/Não', hint: 'A IA lê a resposta e escolhe o caminho',     icon: GitBranch,     tile: 'bg-amber-100 text-amber-600' },
    action:    { label: 'Link',             hint: 'Texto com um endereço para clicar',          icon: Link2,         tile: 'bg-cyan-100 text-cyan-600' },
    end:       { label: 'Mensagem final',   hint: 'Encerra o funil',                            icon: Flag,          tile: 'bg-rose-100 text-rose-600' },
};

export const ADD_ORDER: StepType[] = ['text', 'audio', 'image', 'video', 'delay', 'condition', 'action'];
