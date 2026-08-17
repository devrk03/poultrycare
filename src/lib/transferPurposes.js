/**
 * Farm transfer purposes.
 *
 * `value` must match the farm_transfer_purpose enum from migration 0009.
 * `itemTypes` mirrors the server-side validation in farm_transfer_line_prepare()
 * — the UI filters the item dropdown for convenience, but the database is what
 * actually guarantees a MEDICATION transfer cannot carry feed.
 */
export const TRANSFER_PURPOSES = [
  {
    value: 'chick_placement',
    label: 'Chick placement',
    itemTypes: ['bird'],
    hint: 'Day-old chicks issued to the shed.',
  },
  {
    value: 'feed_supply',
    label: 'Feed supply',
    itemTypes: ['feed'],
    hint: 'Feed issued against the flock.',
  },
  {
    value: 'medication',
    label: 'Medication',
    itemTypes: ['medicine'],
    hint: 'Curative or supportive medicine.',
  },
  {
    value: 'vaccination',
    label: 'Vaccination',
    itemTypes: ['vaccine'],
    hint: 'Vaccines issued for the flock.',
  },
  {
    value: 'consumables',
    label: 'Consumables',
    itemTypes: ['consumable'],
    hint: 'Litter, gas, equipment.',
  },
]

export function purposeMeta(value) {
  return (
    TRANSFER_PURPOSES.find((p) => p.value === value) ?? {
      value,
      label: value,
      itemTypes: [],
      hint: '',
    }
  )
}

/** Item types permitted for a purpose. Empty array => allow everything. */
export function allowedItemTypes(purpose) {
  return purposeMeta(purpose).itemTypes ?? []
}
