/**
 * Translates raw Postgres / PostgREST errors into messages a data-entry clerk
 * can act on. Raw messages leak constraint names like
 * "lines_branch_code_unique_ci", which are meaningless to an office user.
 *
 * Shared by every master-data manager component.
 */

const CONSTRAINT_MESSAGES = {
  // branches
  branches_code_unique_ci: 'That branch code is already in use.',
  branches_pincode_format: 'PIN code must be 6 digits and cannot start with 0.',
  branches_name_not_blank: 'Branch name cannot be blank.',
  branches_code_not_blank: 'Branch code cannot be blank.',

  // lines
  lines_branch_code_unique_ci:
    'That line code is already used in this branch. Codes must be unique within a branch.',
  lines_name_not_blank: 'Line name cannot be blank.',
  lines_code_not_blank: 'Line code cannot be blank.',
  lines_phone_format: 'Supervisor phone number looks invalid.',

  // farmers
  farmers_code_unique_ci: 'That farmer code is already in use.',
  farmers_name_not_blank: 'Farmer name cannot be blank.',
  farmers_code_not_blank: 'Farmer code cannot be blank.',
  farmers_phone_format:
    'Mobile number looks invalid. Enter 10 digits, optionally with a country code.',
  farmers_alt_phone_format: 'Alternate phone number looks invalid.',
  farmers_pincode_format: 'PIN code must be 6 digits and cannot start with 0.',
  farmers_capacity_positive: 'Capacity must be greater than zero.',
  farmers_area_positive: 'Shed area must be greater than zero.',
  farmers_gps_paired:
    'Latitude and longitude must be provided together, or both left blank.',
  farmers_latitude_range: 'Latitude must be between -90 and 90.',
  farmers_longitude_range: 'Longitude must be between -180 and 180.',
  farmers_ifsc_format: 'IFSC code looks invalid (expected format: SBIN0001234).',
  farmers_pan_format: 'PAN looks invalid (expected format: ABCDE1234F).',
  farmers_aadhaar_last4: 'Enter only the last 4 digits of Aadhaar.',

  // placements
  placements_no_overlap_per_shed:
    'This shed already has a flock for those dates. All-in/all-out means one shed holds one flock at a time — close the current cycle first, or pick different dates.',
  placements_code_unique_ci: 'That placement code is already in use.',
  placements_code_not_blank: 'Placement code cannot be blank.',
  placements_birds_positive: 'Birds placed must be greater than zero.',
  placements_rate_non_negative: 'Chick rate cannot be negative.',
  placements_dates_ordered: 'The close date cannot be before the placement date.',
  placements_closed_needs_date:
    'A closed cycle needs a close date.',
  placements_open_has_no_close_date:
    'A planned or active cycle cannot have a close date. Set the status to Closed instead.',

  // inwards
  inwards_number_unique_ci: 'That inward number is already in use.',
  inwards_number_not_blank: 'Inward number cannot be blank.',
  inwards_supplier_not_blank: 'Supplier name cannot be blank.',
  inwards_date_not_future: 'Inward date cannot be in the future.',
  inwards_converted_needs_timestamp:
    'Conversion status and timestamp are out of step.',
  inward_lines_billed_positive: 'Billed quantity must be greater than zero.',
  inward_lines_offer_non_negative: 'Offer quantity cannot be negative.',
  inward_lines_rate_non_negative: 'Rate cannot be negative.',
  inward_lines_unique_item_per_inward:
    'That item appears twice on this inward. Combine the rows into one line.',
  inward_lines_unique_number_per_inward: 'Duplicate line number on this inward.',

  // suppliers
  suppliers_name_unique_ci: 'A supplier with that name already exists.',
  suppliers_name_not_blank: 'Supplier name cannot be blank.',
  suppliers_gstin_format: 'GSTIN must be 15 characters, e.g. 21AAACS1234A1ZP.',
  suppliers_gstin_unique: 'That GSTIN is already registered to another supplier.',
  suppliers_phone_format: 'Contact number looks invalid.',
  suppliers_email_format: 'Email address looks invalid.',
  suppliers_code_unique_ci: 'That supplier code is already in use.',

  // purchase invoices
  pi_supplier_number_unique_ci:
    'That invoice number has already been used for this supplier.',
  pi_inward_unique: 'This inward has already been invoiced.',
  pi_number_not_blank: 'Invoice number cannot be blank.',
  pi_total_non_negative: 'Invoice total cannot be negative.',

  // inventory ledger
  inv_txn_one_direction:
    'A stock entry must be either a receipt or an issue, not both.',
  inv_txn_qty_non_negative: 'Stock quantities cannot be negative.',

  // farm transfers
  ft_number_unique_ci: 'That transfer number is already in use.',
  ft_number_not_blank: 'Transfer number cannot be blank.',
  ft_date_not_future: 'Transfer date cannot be in the future.',
  ftl_quantity_positive: 'Quantity must be greater than zero.',
  ftl_rate_non_negative: 'Transfer rate cannot be negative.',
  ftl_unique_item_per_transfer:
    'That item appears twice on this transfer. Combine the rows into one line.',
  ftl_unique_number_per_transfer: 'Duplicate line number on this transfer.',

  // daily farm entries
  dfe_unique_placement_date:
    'An entry already exists for this flock on that date. Edit it rather than adding a second.',
  dfe_mortality_non_negative: 'Mortality cannot be negative.',
  dfe_culls_non_negative: 'Culls cannot be negative.',
  dfe_feed_non_negative: 'Feed consumed cannot be negative.',
  dfe_weight_positive: 'Body weight must be greater than zero.',
  dfe_weight_plausible: 'Body weight looks implausible — enter grams, not kilograms.',
  dfe_date_not_future: 'Entry date cannot be in the future.',

  // sales deliveries
  sd_number_unique_ci: 'That delivery number is already in use.',
  sd_number_not_blank: 'Delivery number cannot be blank.',
  sd_customer_not_blank: 'Customer name cannot be blank.',
  sd_loaded_gt_empty: 'Loaded weight must be greater than the empty weight.',
  sd_birds_positive: 'Number of birds must be greater than zero.',
  sd_rate_non_negative: 'Rate per kg cannot be negative.',
  sd_weights_non_negative: 'Weights cannot be negative.',
  sd_date_not_future: 'Delivery date cannot be in the future.',

  // GC schemes & settlements
  gcs_name_unique_ci: 'A scheme with that name already exists.',
  gcs_code_unique_ci: 'That scheme code is already in use.',
  gcs_name_not_blank: 'Scheme name cannot be blank.',
  gcs_chick_positive: 'Standard chick cost cannot be negative.',
  gcs_feed_positive: 'Standard feed cost cannot be negative.',
  gcs_admin_positive: 'Admin cost rate cannot be negative.',
  gct_unique_target_per_scheme:
    'Two tiers share the same target. Each target must be unique within a scheme.',
  gct_target_positive: 'Tier target must be greater than zero.',
  gct_payout_non_negative: 'Tier payout cannot be negative.',
  gcst_unique_placement: 'This flock has already been settled.',
  gcst_number_unique_ci: 'That settlement number is already in use.',
  gcst_incentive_non_negative: 'Incentive cannot be negative.',
  gcst_penalty_non_negative: 'Penalty cannot be negative.',
}

export function friendlyError(error) {
  if (!error) return ''

  const raw = `${error.message ?? ''} ${error.details ?? ''}`

  // Match a known constraint name anywhere in the message.
  for (const [constraint, message] of Object.entries(CONSTRAINT_MESSAGES)) {
    if (raw.includes(constraint)) return message
  }

  const lower = raw.toLowerCase()

  // EXCLUDE violations report as 23P01. Catch it even if the constraint name
  // was not matched above.
  if (error.code === '23P01' || lower.includes('exclusion constraint')) {
    return CONSTRAINT_MESSAGES.placements_no_overlap_per_shed
  }

  // Messages raised directly by PL/pgSQL guards — already human-readable.
  const passthrough = [
    'total mortality',
    'is before the chicks were placed',
    'birds remain',
    'implausible',
    'still unaccounted for',
    'already been marked lifted',
    'no deliveries recorded yet',
    'only a placed flock can be lifted',
    'birds can only be lifted',
    'no actual chick figures yet',
    'already been settled',
    'only a lifted flock can be settled',
    'no gc scheme is linked',
    'no feed has been issued',
    'outside every slab',
    'no sold weight recorded',
    'production cost per kg could not be computed',
    'incentive and penalty must not be negative',
  ]
  if (passthrough.some((p) => lower.includes(p))) {
    return error.message.replace(/^ERROR:\s*/i, '')
  }

  // Server-side stock guard (raised by the farm-transfer ledger trigger).
  if (lower.includes('insufficient stock')) {
    return error.message.replace(/^ERROR:\s*/i, '')
  }

  // Purpose / item-type mismatch on a farm transfer.
  if (lower.includes('transfer cannot carry')) {
    return error.message.replace(/^ERROR:\s*/i, '')
  }

  if (lower.includes('at least one line item')) {
    return 'Add at least one line item before saving.'
  }

  if (lower.includes('a placement must be selected')) {
    return 'Select a placement before saving.'
  }

  // Append-only ledger guard.
  if (lower.includes('append-only')) {
    return 'Stock ledger entries cannot be changed. Post a reversing entry instead.'
  }

  // Converted documents are locked by a trigger.
  if (lower.includes('converted to a purchase')) {
    return 'This inward has been converted to a purchase and can no longer be edited. Raise a debit or credit note instead.'
  }

  if (lower.includes('at least one line item')) {
    return 'Add at least one line item before saving.'
  }

  // Generated columns cannot be written to.
  if (lower.includes('can only be updated to default') || lower.includes('is a generated column')) {
    return 'Totals are calculated by the database and cannot be set directly.'
  }

  // A daterange built with closed_on < placed_on fails inside the generated
  // column before the CHECK constraint is reached, so it has no constraint
  // name to match on.
  if (lower.includes('range lower bound must be less than or equal to range upper bound')) {
    return 'The close date cannot be before the placement date.'
  }

  // FK violation: parent row missing or child rows still attached.
  if (error.code === '23503') {
    if (lower.includes('still referenced')) {
      return 'Cannot delete: other records still reference this row. Deactivate it instead.'
    }
    return 'The selected parent record no longer exists. Refresh and try again.'
  }

  if (error.code === '23505') return 'That value is already in use. It must be unique.'
  if (error.code === '23502') return 'A required field is missing.'

  // RLS blocks writes with 42501. Reads are filtered silently to [] instead.
  if (error.code === '42501' || lower.includes('row-level security')) {
    return 'Blocked by Row Level Security. Has migration 0002 been run on this project?'
  }

  if (error.code === '42P01' || (lower.includes('relation') && lower.includes('does not exist'))) {
    return 'That table does not exist. Run migration 0001 first.'
  }

  // PostgREST could not find a FK to embed on.
  if (error.code === 'PGRST200') {
    return 'Could not join the related table. Confirm the foreign key exists in the schema.'
  }

  return error.message || 'Something went wrong.'
}

/** Shared Tailwind classes so every form field looks identical. */
export const inputClass =
  'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm placeholder:text-slate-400 ' +
  'focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/20 ' +
  'disabled:cursor-not-allowed disabled:bg-white/40 disabled:text-slate-400'

export const labelClass = 'mb-1 block text-xs font-medium text-slate-700'
