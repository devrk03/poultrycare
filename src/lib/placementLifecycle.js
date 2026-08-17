/**
 * Placement lifecycle.
 *
 * `value` must match the placement_status_v2 enum from migration 0006 exactly.
 * The transition map mirrors the database trigger
 * (placements_guard_transition) — the DB is the real enforcement layer; this
 * copy exists so the UI can hide actions the database would reject anyway.
 */

export const PLACEMENT_STATUSES = [
  {
    value: 'draft',
    label: 'Draft',
    hint: 'Being entered. Reserves nothing.',
    tone: 'bg-slate-100 text-slate-700',
  },
  {
    value: 'scheduled',
    label: 'Scheduled',
    hint: 'Shed reserved, hatchery slot booked.',
    tone: 'bg-blue-100 text-blue-700',
  },
  {
    value: 'shed_ready',
    label: 'Shed ready',
    hint: 'Cleaned, disinfected, downtime observed.',
    tone: 'bg-indigo-100 text-indigo-700',
  },
  {
    value: 'placed',
    label: 'Placed',
    hint: 'Chicks delivered. Flock running.',
    tone: 'bg-emerald-100 text-emerald-700',
  },
  {
    value: 'lifted',
    label: 'Lifted',
    hint: 'Birds loaded onto trucks. Shed empty.',
    tone: 'bg-amber-100 text-amber-800',
  },
  {
    value: 'settled',
    label: 'Settled',
    hint: 'GC settlement complete.',
    tone: 'bg-violet-100 text-violet-700',
  },
  {
    value: 'cancelled',
    label: 'Cancelled',
    hint: 'Called off. Reserves nothing.',
    tone: 'bg-red-100 text-red-700',
  },
]

/** Mirrors placements_guard_transition() in migration 0006. */
export const ALLOWED_TRANSITIONS = {
  draft: ['scheduled', 'cancelled'],
  scheduled: ['shed_ready', 'draft', 'cancelled'],
  shed_ready: ['placed', 'scheduled', 'cancelled'],
  placed: ['lifted', 'shed_ready', 'cancelled'],
  lifted: ['settled', 'placed'],
  settled: ['lifted'],
  cancelled: ['draft'],
}

/**
 * Extra data each transition requires, matching the CHECK constraints.
 * `fields` are collected by the UI before the update is sent.
 */
export const TRANSITION_REQUIREMENTS = {
  placed: {
    fields: ['placed_on', 'birds_placed'],
    title: 'Record chick arrival',
    description:
      'Enter the actual delivery date and the number of chicks received. These may differ from the scheduled figures.',
  },
  lifted: {
    fields: ['lifted_on'],
    title: 'Record lifting',
    description: 'Enter the date the birds were loaded onto trucks.',
  },
  settled: {
    fields: ['settled_on'],
    title: 'Close cycle — GC settlement',
    description:
      'Financial close. This is a Branch Office / Central Accountant action and will be restricted to the admin role once auth is in place.',
    adminOnly: true,
  },
}

export function statusMeta(value) {
  return (
    PLACEMENT_STATUSES.find((s) => s.value === value) ?? {
      value,
      label: value,
      hint: '',
      tone: 'bg-slate-100 text-slate-700',
    }
  )
}

export function nextStatuses(current) {
  return ALLOWED_TRANSITIONS[current] ?? []
}

/**
 * Soft capacity check. Per PM direction the database stays permissive;
 * operations deliberately over/understock for seasonal temperature and
 * expected early mortality. Warn only past +5%.
 */
export const OVERSTOCK_THRESHOLD = 0.05

export function capacityWarning(birds, capacity) {
  if (!birds || !capacity || capacity <= 0) return null
  const ratio = birds / capacity
  if (ratio <= 1 + OVERSTOCK_THRESHOLD) return null
  const pct = Math.round((ratio - 1) * 100)
  return `${birds.toLocaleString('en-IN')} birds is ${pct}% above this shed's stated capacity of ${capacity.toLocaleString('en-IN')}. Allowed, but confirm this is deliberate.`
}
