'use client'
import { Fragment } from 'react'
import { Flag, Sparkles } from 'lucide-react'
import { AddStep, StepMenu } from './AddStep'
import { StepCard } from './StepCard'
import { useEditor } from './editor-context'
import { endsList, getList, type ListRef } from './model'

function EndMarker({ closed }: { closed: boolean }) {
    const Icon = closed ? Flag : Sparkles
    return (
        <div className="mx-auto flex w-fit max-w-full items-center gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-sm">
            <Icon className="w-5 h-5 shrink-0 text-emerald-300" />
            <div>
                <p className="text-sm font-bold">{closed ? 'Fim do funil' : 'A IA continua a conversa'}</p>
                <p className="text-[11px] text-slate-300">{closed ? 'Depois disso, a IA responde normalmente.' : 'Ela sabe o que o funil mandou e segue até o pedido.'}</p>
            </div>
        </div>
    )
}

/** Uma sequência de blocos, de cima para baixo. */
export function FlowList({ listRef }: { listRef: ListRef }) {
    const { flow, add } = useEditor()
    const list = getList(flow, listRef)
    const last = list[list.length - 1]

    if (!list.length && !listRef) return (
        <div className="mt-4 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-5">
            <p className="text-center text-sm font-bold text-slate-800">Qual é a primeira coisa que o cliente recebe?</p>
            <p className="mb-4 text-center text-xs text-slate-500">Escolha um bloco para começar.</p>
            <StepMenu onPick={type => add(null, 0, type)} />
        </div>
    )

    return (
        <div>
            <AddStep listRef={listRef} index={0} />
            {list.map((step, i) => (
                <Fragment key={step.id}>
                    <StepCard step={step} listRef={listRef} index={i} list={list} />
                    {!endsList(step) && <AddStep listRef={listRef} index={i + 1} />}
                </Fragment>
            ))}
            {last?.type !== 'condition' && <EndMarker closed={last?.type === 'end'} />}
        </div>
    )
}
