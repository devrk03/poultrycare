import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { friendlyError, inputClass, labelClass } from '../lib/formatErrors'
import {
  TRANSITION_REQUIREMENTS,
  capacityWarning,
  nextStatuses,
  statusMeta,
} from '../lib/placementLifecycle'

const EMPTY_FORM = {
  shed_id: '',
  code: '',
  scheduled_on: '',
  expected_lift_on: '',
  birds_scheduled: '',
  chick_item_id: '',
  chick_rate: '',
}

const PLACEMENT_SELECT = `
  id, code, status,
  scheduled_on, expected_lift_on, placed_on, lifted_on, settled_on,
  birds_scheduled, birds_placed, chick_rate,
  shed_id, farmer_id,
  sheds (
    id, code, name, capacity_birds,
    farmers ( id, code, name )
  ),
  catalog_items ( id, sku, name )
`

// A broiler cycle runs roughly 42 days; used only to prefill the form.
const DEFAULT_CYCLE_DAYS = 42

function addDays(isoDate, days) {
  if (!isoDate) return ''
  const d = new Date(`${isoDate}T00:00:00`)
  if (Number.isNaN(d.getTime())) return ''
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

function fmtDate(value) {
  if (!value) return '—'
  const d = new Date(`${value}T00:00:00`)
  if (Number.isNaN(d.getTime())) return value
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  })
}

export default function PlacementManager() {
  const [placements, setPlacements] = useState([])
  const [occupancy, setOccupancy] = useState([])
  const [chickItems, setChickItems] = useState([])
  const [form, setForm] = useState(EMPTY_FORM)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Transition modal state
  const [transition, setTransition] = useState(null) // { placement, to }
  const [transitionData, setTransitionData] = useState({})
  const [transitionError, setTransitionError] = useState('')
  const [transitioning, setTransitioning] = useState(false)

  const fetchAll = useCallback(async () => {
    const [occRes, plRes, itemRes] = await Promise.all([
      // shed_occupancy already flags is_occupied / is_reserved per shed.
      supabase
        .from('shed_occupancy')
        .select(
          'shed_id, shed_code, shed_name, capacity_birds, farmer_code, farmer_name, placement_code, placement_status, is_occupied, is_reserved, flock_age_days',
        )
        .order('farmer_code', { ascending: true }),
      supabase
        .from('placements')
        .select(PLACEMENT_SELECT)
        .order('scheduled_on', { ascending: false }),
      supabase
        .from('catalog_items')
        .select('id, sku, name')
        .eq('item_type', 'bird')
        .eq('status', 'active')
        .order('sku', { ascending: true }),
    ])
    return { occRes, plRes, itemRes }
  }, [])

  const loadAll = useCallback(async () => {
    setLoading(true)
    const { occRes, plRes, itemRes } = await fetchAll()
    if (occRes.error) setError(friendlyError(occRes.error))
    else setOccupancy(occRes.data ?? [])
    if (plRes.error) setError(friendlyError(plRes.error))
    else setPlacements(plRes.data ?? [])
    if (!itemRes.error) setChickItems(itemRes.data ?? [])
    setLoading(false)
  }, [fetchAll])

  useEffect(() => {
    let ignore = false
    ;(async () => {
      const { occRes, plRes, itemRes } = await fetchAll()
      if (ignore) return
      if (occRes.error) setError(friendlyError(occRes.error))
      else setOccupancy(occRes.data ?? [])
      if (plRes.error) setError(friendlyError(plRes.error))
      else setPlacements(plRes.data ?? [])
      if (!itemRes.error) setChickItems(itemRes.data ?? [])
      setLoading(false)
    })()
    return () => {
      ignore = true
    }
  }, [fetchAll])

  function updateField(field, value) {
    setForm((prev) => {
      const next = { ...prev, [field]: value }
      // Prefill the expected lift date one cycle after the scheduled date.
      if (field === 'scheduled_on' && value && !prev.expected_lift_on) {
        next.expected_lift_on = addDays(value, DEFAULT_CYCLE_DAYS)
      }
      return next
    })
  }

  // One row per shed, carrying its current occupancy state.
  const shedOptions = useMemo(() => {
    const bySheds = new Map()
    for (const row of occupancy) {
      const existing = bySheds.get(row.shed_id)
      // A shed can appear more than once (e.g. reserved AND running); the
      // occupied row wins because it is the stronger signal.
      if (!existing || row.is_occupied) bySheds.set(row.shed_id, row)
    }
    return [...bySheds.values()].sort((a, b) =>
      `${a.farmer_code}${a.shed_code}`.localeCompare(`${b.farmer_code}${b.shed_code}`),
    )
  }, [occupancy])

  const selectedShed = shedOptions.find((s) => s.shed_id === form.shed_id) ?? null

  const formWarning = useMemo(() => {
    if (!selectedShed) return null
    const birds = Number(form.birds_scheduled)
    if (!Number.isFinite(birds) || birds <= 0) return null
    return capacityWarning(birds, selectedShed.capacity_birds)
  }, [form.birds_scheduled, selectedShed])

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setNotice('')

    const shed_id = form.shed_id
    const code = form.code.trim().toUpperCase()
    const scheduled_on = form.scheduled_on
    const expected_lift_on = form.expected_lift_on
    const birdsRaw = form.birds_scheduled.trim()

    if (!shed_id) return setError('Select a shed.')
    if (!code) return setError('Placement code is required.')
    if (!scheduled_on) return setError('Scheduled placement date is required.')
    if (!expected_lift_on) return setError('Expected lift date is required.')
    if (expected_lift_on < scheduled_on) {
      return setError('Expected lift date cannot be before the scheduled date.')
    }
    if (!birdsRaw) return setError('Scheduled bird quantity is required.')
    const birds = Number(birdsRaw)
    if (!Number.isInteger(birds) || birds <= 0) {
      return setError('Scheduled birds must be a whole number greater than zero.')
    }

    let chick_rate = null
    if (form.chick_rate.trim()) {
      const parsed = Number(form.chick_rate)
      if (!Number.isFinite(parsed) || parsed < 0) {
        return setError('Chick rate cannot be negative.')
      }
      chick_rate = parsed
    }

    setSaving(true)
    const { data, error: err } = await supabase
      .from('placements')
      .insert({
        shed_id,
        // farmer_id is derived from the shed by a DB trigger, but PostgREST
        // needs the NOT NULL column present. The trigger overwrites it.
        farmer_id: selectedShed?.farmer_id ?? null,
        code,
        scheduled_on,
        expected_lift_on,
        birds_scheduled: birds,
        chick_item_id: form.chick_item_id || null,
        chick_rate,
        // Created as SCHEDULED per the planned-then-promote rule: the shed is
        // reserved immediately, actuals are recorded later.
        status: 'scheduled',
      })
      .select(PLACEMENT_SELECT)
      .single()
    setSaving(false)

    if (err) {
      setError(friendlyError(err))
      return
    }

    setPlacements((prev) => [data, ...prev])
    setForm({ ...EMPTY_FORM, shed_id })
    setNotice(`Placement "${data.code}" scheduled.`)
    // Occupancy changed, so refresh the shed states.
    loadAll()
  }

  function openTransition(placement, to) {
    setTransition({ placement, to })
    setTransitionError('')
    const today = new Date().toISOString().slice(0, 10)
    const prefill = {}
    const req = TRANSITION_REQUIREMENTS[to]
    if (req?.fields.includes('placed_on')) prefill.placed_on = today
    if (req?.fields.includes('birds_placed')) {
      prefill.birds_placed = String(placement.birds_scheduled ?? '')
    }
    if (req?.fields.includes('lifted_on')) prefill.lifted_on = today
    if (req?.fields.includes('settled_on')) prefill.settled_on = today
    setTransitionData(prefill)
  }

  async function applyTransition() {
    if (!transition) return
    const { placement, to } = transition
    const req = TRANSITION_REQUIREMENTS[to]
    const patch = { status: to }
    setTransitionError('')

    if (req) {
      for (const field of req.fields) {
        const value = transitionData[field]
        if (!value) {
          setTransitionError('All fields are required.')
          return
        }
        if (field === 'birds_placed') {
          const n = Number(value)
          if (!Number.isInteger(n) || n <= 0) {
            setTransitionError('Birds placed must be a whole number greater than zero.')
            return
          }
          patch[field] = n
        } else {
          patch[field] = value
        }
      }
    }

    setTransitioning(true)
    const { data, error: err } = await supabase
      .from('placements')
      .update(patch)
      .eq('id', placement.id)
      .select(PLACEMENT_SELECT)
      .single()
    setTransitioning(false)

    if (err) {
      setTransitionError(friendlyError(err))
      return
    }

    setPlacements((prev) => prev.map((p) => (p.id === data.id ? data : p)))
    setTransition(null)
    setNotice(`${data.code} moved to ${statusMeta(to).label}.`)
    loadAll()
  }

  const transitionWarning = useMemo(() => {
    if (!transition || transition.to !== 'placed') return null
    const birds = Number(transitionData.birds_placed)
    const cap = transition.placement.sheds?.capacity_birds
    if (!Number.isFinite(birds) || birds <= 0) return null
    return capacityWarning(birds, cap)
  }, [transition, transitionData])

  const noSheds = !loading && shedOptions.length === 0

  return (
    <section className="bg-transparent">
      {noSheds && (
        <div className="border-b border-white/60 px-6 py-5">
          <div className="rounded-lg bg-amber-50 px-4 py-3">
            <p className="text-sm font-medium text-amber-900">No sheds yet</p>
            <p className="mt-0.5 text-xs text-amber-800">
              Every placement goes into a shed. Create one on the Sheds tab
              first.
            </p>
          </div>
        </div>
      )}

      {/* ---------------- Create form ---------------- */}
      <form onSubmit={handleSubmit} className="border-b border-white/60 px-6 py-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <label htmlFor="pl-shed" className={labelClass}>
              Shed <span className="text-red-500">*</span>
            </label>
            <select
              id="pl-shed"
              value={form.shed_id}
              onChange={(e) => updateField('shed_id', e.target.value)}
              disabled={noSheds}
              className={inputClass}
            >
              <option value="">Select a shed…</option>
              {shedOptions.map((s) => (
                <option
                  key={s.shed_id}
                  value={s.shed_id}
                  // Occupied sheds are disabled: a running flock blocks the
                  // shed until it is lifted, so the DB would reject this.
                  disabled={s.is_occupied}
                >
                  {s.farmer_code} · {s.shed_code} — {s.shed_name} (
                  {s.capacity_birds?.toLocaleString('en-IN')} birds)
                  {s.is_occupied
                    ? `  ●  OCCUPIED — ${s.placement_code}, day ${s.flock_age_days}`
                    : s.is_reserved
                      ? `  ○  reserved — ${s.placement_code}`
                      : '  ○  free'}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-slate-400">
              Occupied sheds are disabled — a running flock holds the shed until
              it is lifted. Reserved sheds can still take a later cycle.
            </p>
          </div>

          <div>
            <label htmlFor="pl-code" className={labelClass}>
              Placement code <span className="text-red-500">*</span>
            </label>
            <input
              id="pl-code"
              type="text"
              value={form.code}
              onChange={(e) => updateField('code', e.target.value.toUpperCase())}
              placeholder="BBS-2026-0142"
              maxLength={40}
              disabled={noSheds}
              className={`${inputClass} font-mono uppercase placeholder:font-sans placeholder:normal-case`}
            />
          </div>

          <div>
            <label htmlFor="pl-scheduled" className={labelClass}>
              Scheduled placement date <span className="text-red-500">*</span>
            </label>
            <input
              id="pl-scheduled"
              type="date"
              value={form.scheduled_on}
              onChange={(e) => updateField('scheduled_on', e.target.value)}
              disabled={noSheds}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="pl-lift" className={labelClass}>
              Expected lift date <span className="text-red-500">*</span>
            </label>
            <input
              id="pl-lift"
              type="date"
              value={form.expected_lift_on}
              onChange={(e) => updateField('expected_lift_on', e.target.value)}
              disabled={noSheds}
              className={inputClass}
            />
            <p className="mt-1 text-xs text-slate-400">
              Prefilled to {DEFAULT_CYCLE_DAYS} days. Bounds the reservation so
              later cycles can be booked into the same shed.
            </p>
          </div>

          <div>
            <label htmlFor="pl-birds" className={labelClass}>
              Chicks scheduled <span className="text-red-500">*</span>
            </label>
            <input
              id="pl-birds"
              type="number"
              min="1"
              step="1"
              value={form.birds_scheduled}
              onChange={(e) => updateField('birds_scheduled', e.target.value)}
              placeholder="5000"
              disabled={noSheds}
              className={`${inputClass} font-mono placeholder:font-sans`}
            />
            {selectedShed && (
              <p className="mt-1 text-xs text-slate-400">
                Shed capacity {selectedShed.capacity_birds?.toLocaleString('en-IN')}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="pl-item" className={labelClass}>
              Chick item
            </label>
            <select
              id="pl-item"
              value={form.chick_item_id}
              onChange={(e) => updateField('chick_item_id', e.target.value)}
              disabled={noSheds}
              className={inputClass}
            >
              <option value="">Not specified</option>
              {chickItems.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.sku} — {i.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pl-rate" className={labelClass}>
              Chick rate (₹)
            </label>
            <input
              id="pl-rate"
              type="number"
              min="0"
              step="0.01"
              value={form.chick_rate}
              onChange={(e) => updateField('chick_rate', e.target.value)}
              placeholder="38.50"
              disabled={noSheds}
              className={`${inputClass} font-mono placeholder:font-sans`}
            />
            <p className="mt-1 text-xs text-slate-400">
              Snapshotted at placement; catalog rates change between cycles.
            </p>
          </div>
        </div>

        {/* Soft overstock warning — DB stays permissive by design. */}
        {formWarning && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
            <p className="text-sm font-medium text-amber-900">
              Above stated capacity
            </p>
            <p className="mt-0.5 text-xs text-amber-800">{formWarning}</p>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving || noSheds}
            className="rounded-lg bg-[#1c4670] px-4 py-2 text-sm font-medium text-white transition
                       hover:bg-[#2c4f73] focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/40
                       disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Schedule placement'}
          </button>
          <span className="text-xs text-slate-400">
            Created as <strong>Scheduled</strong> — actuals are recorded when
            the chicks arrive.
          </span>

          {error && (
            <p className="w-full text-sm font-medium text-red-600" role="alert">
              {error}
            </p>
          )}
          {notice && !error && (
            <p className="w-full text-sm font-medium text-emerald-600">{notice}</p>
          )}
        </div>
      </form>

      {/* ---------------- List ---------------- */}
      <div className="px-6 py-5">
        {loading && <p className="text-sm text-slate-500">Loading placements…</p>}

        {!loading && placements.length === 0 && !error && (
          <div className="rounded-lg bg-white/40 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-700">No placements yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Schedule your first cycle above. If you expected rows, confirm
              migrations 0005 and 0006 have been run.
            </p>
          </div>
        )}

        {!loading && placements.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-4 font-medium">Code</th>
                  <th className="pb-2 pr-4 font-medium">Shed / farmer</th>
                  <th className="pb-2 pr-4 font-medium">Status</th>
                  <th className="pb-2 pr-4 font-medium">Scheduled</th>
                  <th className="pb-2 pr-4 font-medium">Placed</th>
                  <th className="pb-2 pr-4 text-right font-medium">Birds</th>
                  <th className="pb-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {placements.map((p) => {
                  const meta = statusMeta(p.status)
                  const birds = p.birds_placed ?? p.birds_scheduled
                  const cap = p.sheds?.capacity_birds
                  const over = capacityWarning(birds, cap)
                  return (
                    <tr key={p.id} className="hover:bg-white/40">
                      <td className="py-2.5 pr-4 font-mono text-xs text-slate-900">
                        {p.code}
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600">
                        {p.sheds ? (
                          <div>
                            <span className="font-mono text-xs text-slate-400">
                              {p.sheds.code}
                            </span>{' '}
                            {p.sheds.name}
                            {p.sheds.farmers && (
                              <div className="text-xs text-slate-400">
                                {p.sheds.farmers.code} · {p.sheds.farmers.name}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-4">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${meta.tone}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-slate-600">
                        {fmtDate(p.scheduled_on)}
                        <div className="text-slate-400">
                          lift {fmtDate(p.expected_lift_on)}
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 text-xs text-slate-600">
                        {fmtDate(p.placed_on)}
                        {p.lifted_on && (
                          <div className="text-slate-400">
                            lifted {fmtDate(p.lifted_on)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono text-xs">
                        <span className={over ? 'text-amber-700' : 'text-slate-900'}>
                          {birds?.toLocaleString('en-IN') ?? '—'}
                        </span>
                        {over && (
                          <div
                            className="text-[10px] font-medium text-amber-600"
                            title={over}
                          >
                            over capacity
                          </div>
                        )}
                      </td>
                      <td className="py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {nextStatuses(p.status).map((to) => {
                            const toMeta = statusMeta(to)
                            const isAdmin = TRANSITION_REQUIREMENTS[to]?.adminOnly
                            const isDestructive = to === 'cancelled'
                            return (
                              <button
                                key={to}
                                type="button"
                                onClick={() => openTransition(p, to)}
                                title={toMeta.hint}
                                className={
                                  isDestructive
                                    ? 'rounded border border-red-200 px-2 py-1 text-xs font-medium text-red-600 transition hover:bg-red-50'
                                    : isAdmin
                                      ? 'rounded border border-violet-300 bg-violet-50 px-2 py-1 text-xs font-medium text-violet-700 transition hover:bg-violet-100'
                                      : 'rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100'
                                }
                              >
                                {isAdmin && '🔒 '}
                                {toMeta.label}
                              </button>
                            )
                          })}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs text-slate-400">
                {placements.length} placement
                {placements.length === 1 ? '' : 's'}
              </p>
              <button
                type="button"
                onClick={loadAll}
                className="text-xs font-medium text-slate-500 underline-offset-2 hover:text-slate-900 hover:underline"
              >
                Refresh
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ---------------- Transition modal ---------------- */}
      {transition && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            {(() => {
              const req = TRANSITION_REQUIREMENTS[transition.to]
              const toMeta = statusMeta(transition.to)
              return (
                <>
                  <h3 className="text-lg font-semibold text-slate-900">
                    {req?.title ?? `Move to ${toMeta.label}`}
                  </h3>
                  <p className="mt-1 text-sm text-slate-500">
                    {transition.placement.code} ·{' '}
                    {transition.placement.sheds?.name}
                  </p>

                  {req?.description && (
                    <p className="mt-3 text-xs text-slate-600">{req.description}</p>
                  )}

                  {req?.adminOnly && (
                    <div className="mt-3 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2">
                      <p className="text-xs font-medium text-violet-900">
                        Branch Office action
                      </p>
                      <p className="mt-0.5 text-xs text-violet-800">
                        Financial close. Will be restricted to the admin role
                        via RLS once auth is in place — any user can perform it
                        today.
                      </p>
                    </div>
                  )}

                  {!req && (
                    <p className="mt-3 text-sm text-slate-600">
                      Move this placement to{' '}
                      <strong>{toMeta.label}</strong>? {toMeta.hint}
                    </p>
                  )}

                  <div className="mt-4 space-y-3">
                    {req?.fields.includes('placed_on') && (
                      <div>
                        <label htmlFor="tr-placed-on" className={labelClass}>
                          Actual placement date
                        </label>
                        <input
                          id="tr-placed-on"
                          type="date"
                          value={transitionData.placed_on ?? ''}
                          onChange={(e) =>
                            setTransitionData((p) => ({
                              ...p,
                              placed_on: e.target.value,
                            }))
                          }
                          className={inputClass}
                        />
                      </div>
                    )}

                    {req?.fields.includes('birds_placed') && (
                      <div>
                        <label htmlFor="tr-birds" className={labelClass}>
                          Chicks actually received
                        </label>
                        <input
                          id="tr-birds"
                          type="number"
                          min="1"
                          step="1"
                          value={transitionData.birds_placed ?? ''}
                          onChange={(e) =>
                            setTransitionData((p) => ({
                              ...p,
                              birds_placed: e.target.value,
                            }))
                          }
                          className={`${inputClass} font-mono`}
                        />
                        <p className="mt-1 text-xs text-slate-400">
                          Scheduled:{' '}
                          {transition.placement.birds_scheduled?.toLocaleString(
                            'en-IN',
                          )}{' '}
                          · Shed capacity:{' '}
                          {transition.placement.sheds?.capacity_birds?.toLocaleString(
                            'en-IN',
                          )}
                        </p>
                      </div>
                    )}

                    {req?.fields.includes('lifted_on') && (
                      <div>
                        <label htmlFor="tr-lifted-on" className={labelClass}>
                          Lift date
                        </label>
                        <input
                          id="tr-lifted-on"
                          type="date"
                          value={transitionData.lifted_on ?? ''}
                          onChange={(e) =>
                            setTransitionData((p) => ({
                              ...p,
                              lifted_on: e.target.value,
                            }))
                          }
                          className={inputClass}
                        />
                      </div>
                    )}

                    {req?.fields.includes('settled_on') && (
                      <div>
                        <label htmlFor="tr-settled-on" className={labelClass}>
                          Settlement date
                        </label>
                        <input
                          id="tr-settled-on"
                          type="date"
                          value={transitionData.settled_on ?? ''}
                          onChange={(e) =>
                            setTransitionData((p) => ({
                              ...p,
                              settled_on: e.target.value,
                            }))
                          }
                          className={inputClass}
                        />
                      </div>
                    )}
                  </div>

                  {transitionWarning && (
                    <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                      <p className="text-xs font-medium text-amber-900">
                        Above stated capacity
                      </p>
                      <p className="mt-0.5 text-xs text-amber-800">
                        {transitionWarning}
                      </p>
                    </div>
                  )}

                  {transitionError && (
                    <p className="mt-3 text-sm font-medium text-red-600" role="alert">
                      {transitionError}
                    </p>
                  )}

                  <div className="mt-5 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setTransition(null)}
                      className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={applyTransition}
                      disabled={transitioning}
                      className="rounded-lg bg-[#1c4670] px-4 py-2 text-sm font-medium text-white transition
                                 hover:bg-[#2c4f73] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {transitioning ? 'Saving…' : `Confirm ${toMeta.label}`}
                    </button>
                  </div>
                </>
              )
            })()}
          </div>
        </div>
      )}
    </section>
  )
}
