import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { friendlyError, inputClass, labelClass } from '../lib/formatErrors'

const EMPTY_FORM = {
  placement_id: '',
  entry_date: new Date().toISOString().slice(0, 10),
  mortality_count: '',
  culls_count: '',
  feed_consumed_bags: '',
  avg_body_weight_g: '',
  recorded_by: '',
}

const ENTRY_SELECT = `
  id, entry_date, day_age, mortality_count, culls_count,
  feed_consumed_bags, feed_consumed_kg, avg_body_weight_g, recorded_by, created_at,
  placement_id,
  placements ( id, code, birds_placed, placed_on, farmers ( code, name ), sheds ( code, name ) )
`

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

export default function DailyLogManager() {
  const [form, setForm] = useState(EMPTY_FORM)
  const [placements, setPlacements] = useState([])
  const [entries, setEntries] = useState([])
  const [recon, setRecon] = useState([])

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const fetchAll = useCallback(async () => {
    const [placementRes, entryRes, reconRes] = await Promise.all([
      supabase
        .from('placements')
        .select(
          'id, code, status, birds_placed, placed_on, farmers ( code, name ), sheds ( code, name )',
        )
        .eq('status', 'placed')
        .order('code', { ascending: true }),
      supabase
        .from('daily_farm_entries')
        .select(ENTRY_SELECT)
        .order('entry_date', { ascending: false })
        .limit(200),
      supabase
        .from('placement_bird_reconciliation')
        .select(
          'placement_id, placement_code, birds_placed, total_mortality, birds_delivered, birds_unaccounted, liveability_pct',
        ),
    ])
    return { placementRes, entryRes, reconRes }
  }, [])

  const loadAll = useCallback(async () => {
    setLoading(true)
    const { placementRes, entryRes, reconRes } = await fetchAll()
    if (!placementRes.error) setPlacements(placementRes.data ?? [])
    if (entryRes.error) setError(friendlyError(entryRes.error))
    else setEntries(entryRes.data ?? [])
    if (!reconRes.error) setRecon(reconRes.data ?? [])
    setLoading(false)
  }, [fetchAll])

  useEffect(() => {
    let ignore = false
    ;(async () => {
      const { placementRes, entryRes, reconRes } = await fetchAll()
      if (ignore) return
      if (!placementRes.error) setPlacements(placementRes.data ?? [])
      if (entryRes.error) setError(friendlyError(entryRes.error))
      else setEntries(entryRes.data ?? [])
      if (!reconRes.error) setRecon(reconRes.data ?? [])
      setLoading(false)
    })()
    return () => {
      ignore = true
    }
  }, [fetchAll])

  function updateField(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  const selected = placements.find((p) => p.id === form.placement_id) ?? null
  const selectedRecon = recon.find((r) => r.placement_id === form.placement_id) ?? null

  // Day age preview, mirroring the DB trigger (entry_date - placed_on).
  const dayAge = useMemo(() => {
    if (!selected?.placed_on || !form.entry_date) return null
    const a = new Date(`${selected.placed_on}T00:00:00`)
    const b = new Date(`${form.entry_date}T00:00:00`)
    if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null
    return Math.round((b - a) / 86400000)
  }, [selected, form.entry_date])

  // Birds alive right now — the ceiling for today's mortality entry.
  const birdsAlive = useMemo(() => {
    if (!selectedRecon) return null
    return (
      Number(selectedRecon.birds_placed ?? 0) -
      Number(selectedRecon.total_mortality ?? 0) -
      Number(selectedRecon.birds_delivered ?? 0)
    )
  }, [selectedRecon])

  const todaysDeaths =
    (Number(form.mortality_count) || 0) + (Number(form.culls_count) || 0)
  const exceedsAlive = birdsAlive != null && todaysDeaths > birdsAlive

  // Entries already logged for the chosen flock, newest first.
  const flockEntries = useMemo(
    () =>
      form.placement_id
        ? entries.filter((e) => e.placement_id === form.placement_id)
        : entries,
    [entries, form.placement_id],
  )

  const duplicateDate = useMemo(
    () =>
      form.placement_id && form.entry_date
        ? entries.some(
            (e) =>
              e.placement_id === form.placement_id && e.entry_date === form.entry_date,
          )
        : false,
    [entries, form.placement_id, form.entry_date],
  )

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setNotice('')

    if (!form.placement_id) return setError('Select a placement.')
    if (!form.entry_date) return setError('Entry date is required.')
    if (form.entry_date > new Date().toISOString().slice(0, 10)) {
      return setError('Entry date cannot be in the future.')
    }
    if (selected?.placed_on && form.entry_date < selected.placed_on) {
      return setError(
        `Entry date is before the chicks were placed on ${fmtDate(selected.placed_on)}.`,
      )
    }
    if (duplicateDate) {
      return setError(
        'An entry already exists for this flock on that date. Edit it rather than adding a second.',
      )
    }

    const mortality = Number(form.mortality_count || 0)
    const culls = Number(form.culls_count || 0)
    if (!Number.isInteger(mortality) || mortality < 0) {
      return setError('Mortality must be a whole number of zero or more.')
    }
    if (!Number.isInteger(culls) || culls < 0) {
      return setError('Culls must be a whole number of zero or more.')
    }
    if (exceedsAlive) {
      return setError(
        `Only ${birdsAlive?.toLocaleString('en-IN')} birds are alive in this flock.`,
      )
    }

    const bags = Number(form.feed_consumed_bags || 0)
    if (!Number.isFinite(bags) || bags < 0) {
      return setError('Feed consumed cannot be negative.')
    }

    let weight = null
    if (String(form.avg_body_weight_g).trim()) {
      weight = Number(form.avg_body_weight_g)
      if (!Number.isFinite(weight) || weight <= 0) {
        return setError('Body weight must be greater than zero.')
      }
      if (weight > 10000) {
        return setError('Body weight looks implausible — enter grams, not kilograms.')
      }
    }

    setSaving(true)
    const { data, error: err } = await supabase
      .from('daily_farm_entries')
      .insert({
        placement_id: form.placement_id,
        entry_date: form.entry_date,
        mortality_count: mortality,
        culls_count: culls,
        feed_consumed_bags: bags,
        avg_body_weight_g: weight,
        recorded_by: form.recorded_by.trim() || null,
      })
      .select(ENTRY_SELECT)
      .single()
    setSaving(false)

    if (err) {
      setError(friendlyError(err))
      return
    }

    setEntries((prev) => [data, ...prev])
    setForm({
      ...EMPTY_FORM,
      placement_id: form.placement_id,
      recorded_by: form.recorded_by,
    })
    setNotice(`Day ${data.day_age} logged for ${data.placements?.code ?? 'the flock'}.`)
    loadAll()
  }

  const noPlacements = !loading && placements.length === 0

  return (
    <section className="bg-transparent">
      {noPlacements && (
        <div className="border-b border-white/60 px-6 py-5">
          <div className="rounded-lg bg-amber-50 px-4 py-3">
            <p className="text-sm font-medium text-amber-900">No running flocks</p>
            <p className="mt-0.5 text-xs text-amber-800">
              Daily data is logged against a flock in <strong>Placed</strong>{' '}
              status. Move a placement to Placed on the Placements tab first.
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="border-b border-white/60 px-6 py-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <label htmlFor="dl-placement" className={labelClass}>
              Placement <span className="text-red-500">*</span>
            </label>
            <select
              id="dl-placement"
              value={form.placement_id}
              onChange={(e) => updateField('placement_id', e.target.value)}
              disabled={noPlacements}
              className={inputClass}
            >
              <option value="">Select a flock…</option>
              {placements.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.farmers?.name} — {p.sheds?.name} ({p.code})
                </option>
              ))}
            </select>
            {selected && (
              <p className="mt-1 text-xs text-slate-400">
                Placed {fmtDate(selected.placed_on)} ·{' '}
                {selected.birds_placed?.toLocaleString('en-IN')} chicks
                {birdsAlive != null && (
                  <>
                    {' '}
                    ·{' '}
                    <strong className="text-slate-600">
                      {birdsAlive.toLocaleString('en-IN')} alive
                    </strong>
                  </>
                )}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="dl-date" className={labelClass}>
              Entry date <span className="text-red-500">*</span>
            </label>
            <input
              id="dl-date"
              type="date"
              value={form.entry_date}
              max={new Date().toISOString().slice(0, 10)}
              min={selected?.placed_on ?? undefined}
              onChange={(e) => updateField('entry_date', e.target.value)}
              disabled={noPlacements}
              className={`${inputClass} ${duplicateDate ? 'border-red-400' : ''}`}
            />
            {dayAge != null && dayAge >= 0 && (
              <p className="mt-1 text-xs text-slate-400">
                Day {dayAge} of the cycle
              </p>
            )}
            {duplicateDate && (
              <p className="mt-1 text-xs font-medium text-red-600">
                An entry already exists for this date
              </p>
            )}
          </div>

          <div>
            <label htmlFor="dl-mortality" className={labelClass}>
              Mortality
            </label>
            <input
              id="dl-mortality"
              type="number"
              min="0"
              step="1"
              value={form.mortality_count}
              onChange={(e) => updateField('mortality_count', e.target.value)}
              placeholder="0"
              disabled={noPlacements}
              className={`${inputClass} font-mono placeholder:font-sans ${exceedsAlive ? 'border-red-400' : ''}`}
            />
            {exceedsAlive && (
              <p className="mt-1 text-xs font-medium text-red-600">
                Only {birdsAlive?.toLocaleString('en-IN')} birds alive
              </p>
            )}
          </div>

          <div>
            <label htmlFor="dl-culls" className={labelClass}>
              Culls
            </label>
            <input
              id="dl-culls"
              type="number"
              min="0"
              step="1"
              value={form.culls_count}
              onChange={(e) => updateField('culls_count', e.target.value)}
              placeholder="0"
              disabled={noPlacements}
              className={`${inputClass} font-mono placeholder:font-sans`}
            />
          </div>

          <div>
            <label htmlFor="dl-feed" className={labelClass}>
              Feed consumed (bags)
            </label>
            <input
              id="dl-feed"
              type="number"
              min="0"
              step="0.001"
              value={form.feed_consumed_bags}
              onChange={(e) => updateField('feed_consumed_bags', e.target.value)}
              placeholder="0"
              disabled={noPlacements}
              className={`${inputClass} font-mono placeholder:font-sans`}
            />
            {Number(form.feed_consumed_bags) > 0 && (
              <p className="mt-1 text-xs text-slate-400">
                ≈ {(Number(form.feed_consumed_bags) * 50).toLocaleString('en-IN')} kg
              </p>
            )}
          </div>

          <div>
            <label htmlFor="dl-weight" className={labelClass}>
              Sample body weight (g)
            </label>
            <input
              id="dl-weight"
              type="number"
              min="0"
              step="1"
              value={form.avg_body_weight_g}
              onChange={(e) => updateField('avg_body_weight_g', e.target.value)}
              placeholder="1450"
              disabled={noPlacements}
              className={`${inputClass} font-mono placeholder:font-sans`}
            />
            {Number(form.avg_body_weight_g) > 0 && (
              <p className="mt-1 text-xs text-slate-400">
                {(Number(form.avg_body_weight_g) / 1000).toFixed(3)} kg per bird
              </p>
            )}
          </div>

          <div>
            <label htmlFor="dl-by" className={labelClass}>
              Recorded by
            </label>
            <input
              id="dl-by"
              type="text"
              value={form.recorded_by}
              onChange={(e) => updateField('recorded_by', e.target.value)}
              placeholder="Field Officer"
              disabled={noPlacements}
              className={inputClass}
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving || noPlacements || exceedsAlive || duplicateDate}
            className="rounded-lg bg-[#1c4670] px-4 py-2 text-sm font-medium text-white transition
                       hover:bg-[#2c4f73] focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/40
                       disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Log entry'}
          </button>
          <span className="text-xs text-slate-400">
            One entry per flock per day.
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

      <div className="px-6 py-5">
        {loading && <p className="text-sm text-slate-500">Loading entries…</p>}

        {!loading && flockEntries.length === 0 && !error && (
          <div className="rounded-lg bg-white/40 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-700">No entries yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Log the first day above. If you expected rows, confirm migration
              0010 has been run.
            </p>
          </div>
        )}

        {!loading && flockEntries.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-4 font-medium">Date</th>
                  <th className="pb-2 pr-4 text-right font-medium">Day</th>
                  {!form.placement_id && (
                    <th className="pb-2 pr-4 font-medium">Flock</th>
                  )}
                  <th className="pb-2 pr-4 text-right font-medium">Mortality</th>
                  <th className="pb-2 pr-4 text-right font-medium">Culls</th>
                  <th className="pb-2 pr-4 text-right font-medium">Feed</th>
                  <th className="pb-2 pr-4 text-right font-medium">Body wt</th>
                  <th className="pb-2 font-medium">By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {flockEntries.map((e) => (
                  <tr key={e.id} className="hover:bg-white/40">
                    <td className="py-2.5 pr-4 text-xs text-slate-900">
                      {fmtDate(e.entry_date)}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                      {e.day_age}
                    </td>
                    {!form.placement_id && (
                      <td className="py-2.5 pr-4 text-xs text-slate-600">
                        {e.placements?.farmers?.name}
                        <div className="text-slate-400">{e.placements?.code}</div>
                      </td>
                    )}
                    <td className="py-2.5 pr-4 text-right font-mono text-xs">
                      <span
                        className={
                          e.mortality_count > 0 ? 'text-red-600' : 'text-slate-400'
                        }
                      >
                        {e.mortality_count}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                      {e.culls_count || '—'}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                      {Number(e.feed_consumed_bags).toLocaleString('en-IN')}
                      <div className="text-slate-400">
                        {Number(e.feed_consumed_kg ?? 0).toLocaleString('en-IN')} kg
                      </div>
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                      {e.avg_body_weight_g
                        ? `${Number(e.avg_body_weight_g).toLocaleString('en-IN')} g`
                        : '—'}
                    </td>
                    <td className="py-2.5 text-xs text-slate-500">
                      {e.recorded_by || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs text-slate-400">
                {flockEntries.length} entr{flockEntries.length === 1 ? 'y' : 'ies'}
                {form.placement_id ? ' for the selected flock' : ' across all flocks'}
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
    </section>
  )
}
