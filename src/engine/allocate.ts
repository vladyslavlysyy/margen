import type { AllocationMode, Cents } from '../db/types'
import type { GoalInfo } from './core'
import { splitProportional } from './money'

export interface Allocation {
  goalId: string
  amount: Cents
}

/**
 * Reparte `amount` entre metas activas.
 * - cascade: por prioridad; primero cubre lo planificado de este mes de cada meta, y con lo que sobre
 *   va llenando hasta el objetivo, también por prioridad.
 * - proportional: en proporción a lo que le falta a cada meta.
 * - manual: no reparte (devuelve ceros); lo decides tú.
 * Nunca da a una meta más de lo que le falta. Lo que no se pueda repartir queda libre.
 */
export function allocate(amount: Cents, goals: GoalInfo[], mode: AllocationMode): Allocation[] {
  const eligible = goals
    .filter((g) => g.goal.status === 'active' && g.remaining > 0)
    .sort((a, b) => a.goal.priority - b.goal.priority)
  const out = new Map<string, Cents>(eligible.map((g) => [g.goal.id, 0]))
  if (amount <= 0 || mode === 'manual' || eligible.length === 0) return eligible.map((g) => ({ goalId: g.goal.id, amount: 0 }))

  let left = amount
  if (mode === 'cascade') {
    for (const g of eligible) {
      if (left <= 0) break
      const give = Math.min(left, g.pendingThisPeriod, g.remaining)
      out.set(g.goal.id, give)
      left -= give
    }
    for (const g of eligible) {
      if (left <= 0) break
      const already = out.get(g.goal.id) ?? 0
      const give = Math.min(left, g.remaining - already)
      out.set(g.goal.id, already + give)
      left -= give
    }
  } else {
    // proporcional con reparto iterativo cuando alguna meta se llena
    let open = eligible.map((g) => g.goal.id)
    const cap = new Map(eligible.map((g) => [g.goal.id, g.remaining]))
    let guard = 0
    while (left > 0 && open.length && guard++ < 20) {
      const weights = open.map((id) => (cap.get(id) ?? 0) - (out.get(id) ?? 0))
      const parts = splitProportional(left, weights)
      let used = 0
      open.forEach((id, i) => {
        const room = (cap.get(id) ?? 0) - (out.get(id) ?? 0)
        const give = Math.min(room, parts[i])
        out.set(id, (out.get(id) ?? 0) + give)
        used += give
      })
      left -= used
      open = open.filter((id) => (cap.get(id) ?? 0) - (out.get(id) ?? 0) > 0)
      if (used === 0) break
    }
  }
  return eligible.map((g) => ({ goalId: g.goal.id, amount: out.get(g.goal.id) ?? 0 }))
}

export const ALLOCATION_LABEL: Record<AllocationMode, string> = {
  manual: 'Manual: lo decides tú',
  cascade: 'Por prioridad (cascada)',
  proportional: 'Proporcional a lo que falta',
}
