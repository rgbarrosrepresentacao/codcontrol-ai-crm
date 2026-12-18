import { describe, it, expect } from 'vitest'
import { passwordStrength } from './password-strength'

describe('passwordStrength', () => {
    it('vazia não mostra nada', () => expect(passwordStrength('').nivel).toBe(0))
    it('curta é muito curta', () => expect(passwordStrength('abc').texto).toBe('Muito curta'))
    it('só letras minúsculas é fraca', () => expect(passwordStrength('abcdefgh').texto).toBe('Fraca'))
    it('longa e variada é forte', () => expect(passwordStrength('Codcontrol#2026').nivel).toBe(4))
})
