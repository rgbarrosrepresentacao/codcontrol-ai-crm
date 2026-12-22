'use client'
import { createContext, useContext } from 'react'
import type { Flow, ListRef, Step, StepType } from './model'

export type Branch = 'yes' | 'no'

export interface EditorApi {
    flow: Flow
    problems: Map<string, string>
    selected: string | null
    dragging: string | null
    branchOf: (conditionId: string) => Branch
    setBranch: (conditionId: string, branch: Branch) => void
    select: (id: string | null) => void
    setDragging: (id: string | null) => void
    update: (id: string, patch: Partial<Step>) => void
    add: (ref: ListRef, index: number, type: StepType) => void
    move: (id: string, ref: ListRef, index: number) => void
    remove: (step: Step) => void
    duplicate: (step: Step, ref: ListRef, index: number) => void
}

export const EditorContext = createContext<EditorApi | null>(null)

export function useEditor(): EditorApi {
    const api = useContext(EditorContext)
    if (!api) throw new Error('useEditor fora do editor de funil')
    return api
}
