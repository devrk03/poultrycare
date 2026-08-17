/**
 * Shed type options.
 *
 * `value` MUST match the `shed_type` enum from migration 0001 exactly:
 *   'open_sided' | 'environmentally_controlled' | 'semi_controlled'
 * Postgres rejects anything else with
 *   invalid input value for enum shed_type: "..."
 *
 * `label` is what the user sees. The industry terms FLOOR and EC appear in the
 * labels so the screen still reads naturally to field staff.
 */
export const SHED_TYPES = [
  { value: 'open_sided', label: 'Open sided (floor / deep litter)', short: 'Floor' },
  {
    value: 'environmentally_controlled',
    label: 'Environmentally controlled (EC)',
    short: 'EC',
  },
  { value: 'semi_controlled', label: 'Semi controlled', short: 'Semi' },
]

export function shedTypeLabel(value) {
  return SHED_TYPES.find((t) => t.value === value)?.label ?? '—'
}

export function shedTypeShort(value) {
  return SHED_TYPES.find((t) => t.value === value)?.short ?? '—'
}
