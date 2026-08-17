import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { friendlyError, inputClass, labelClass } from '../lib/formatErrors'

const EMPTY_SCHEME = {
  name: '',
  code: '',
  based_on: 'fcr',
  std_chick_cost: '',
  std_feed_cost: '',
  admin_cost_rate_per_kg: '',
}

function emptyTier() {
  return {
    key: `t${Math.random().toString(36).slice(2, 10)}`,
    target_value: '',
    payout_gc_per_kg: '',
  }
}

const SCHEME_SELECT = `
  id, name, code, based_on, std_chick_cost, std_feed_cost,
  admin_cost_rate_per_kg, status, created_at,
  gc_scheme_tiers ( id, target_value, payout_gc_per_kg, remarks )
`

const BASES = [
  {
    value: 'fcr',
    label: 'FCR',
    unit: '',
    hint: 'Tiers are matched on Feed Conversion Ratio. Lower is better.',
    example: '1.4000',
  },
  {
    value: 'production_cost',
    label: 'Production cost per kg',
    unit: '₹',
    hint: 'Tiers are matched on production cost per kg. Lower is better.',
    example: '75.00',
  },
]

function basisMeta(v) {
  return BASES.find((b) => b.value === v) ?? BASES[0]
}

export default function GCSchemeManager() {
  const [scheme, setScheme] = useState(EMPTY_SCHEME)
  const [tiers, setTiers] = useState([emptyTier(), emptyTier()])
  const [schemes, setSchemes] = useState([])
  const [expanded, setExpanded] = useState(null)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadAll = useCallback(async () => {
    setLoading(true)
    const { data, error: err } = await supabase
      .from('gc_schemes')
      .select(SCHEME_SELECT)
      .order('name', { ascending: true })
    if (err) setError(friendlyError(err))
    else setSchemes(data ?? [])
    setLoading(false)
  }, [])

  useEffect(() => {
    let ignore = false
    ;(async () => {
      const { data, error: err } = await supabase
        .from('gc_schemes')
        .select(SCHEME_SELECT)
        .order('name', { ascending: true })
      if (ignore) return
      if (err) setError(friendlyError(err))
      else setSchemes(data ?? [])
      setLoading(false)
    })()
    return () => {
      ignore = true
    }
  }, [])

  function updateScheme(field, value) {
    setScheme((prev) => ({ ...prev, [field]: value }))
  }

  function updateTier(key, field, value) {
    setTiers((prev) =>
      prev.map((t) => (t.key === key ? { ...t, [field]: value } : t)),
    )
  }

  function addTier() {
    setTiers((prev) => [...prev, emptyTier()])
  }

  function removeTier(key) {
    setTiers((prev) => (prev.length === 1 ? prev : prev.filter((t) => t.key !== key)))
  }

  const meta = basisMeta(scheme.based_on)

  // Duplicate targets make the payout non-deterministic; the DB has a unique
  // index on (scheme_id, target_value), so catch it before the round trip.
  const duplicateTargets = useMemo(() => {
    const seen = new Map()
    const dupes = new Set()
    for (const t of tiers) {
      const v = String(t.target_value).trim()
      if (!v) continue
      if (seen.has(v)) {
        dupes.add(t.key)
        dupes.add(seen.get(v))
      } else {
        seen.set(v, t.key)
      }
    }
    return dupes
  }, [tiers])

  // Tiers sorted best-first, so the operator sees the slab ladder as it will
  // actually be matched.
  const sortedPreview = useMemo(
    () =>
      tiers
        .filter((t) => t.target_value && t.payout_gc_per_kg)
        .map((t) => ({
          target: Number(t.target_value),
          payout: Number(t.payout_gc_per_kg),
        }))
        .sort((a, b) => a.target - b.target),
    [tiers],
  )

  // A tighter target paying LESS is almost certainly a data-entry slip.
  const inverted = useMemo(() => {
    for (let i = 1; i < sortedPreview.length; i += 1) {
      if (sortedPreview[i].payout > sortedPreview[i - 1].payout) return true
    }
    return false
  }, [sortedPreview])

  function resetForm() {
    setScheme(EMPTY_SCHEME)
    setTiers([emptyTier(), emptyTier()])
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setNotice('')

    const name = scheme.name.trim()
    if (!name) return setError('Scheme name is required.')
    if (schemes.some((s) => s.name.trim().toLowerCase() === name.toLowerCase())) {
      return setError('A scheme with that name already exists.')
    }

    const chick = Number(scheme.std_chick_cost)
    if (!Number.isFinite(chick) || chick < 0) {
      return setError('Standard chick cost must be zero or more.')
    }
    const feed = Number(scheme.std_feed_cost)
    if (!Number.isFinite(feed) || feed < 0) {
      return setError('Standard feed cost must be zero or more.')
    }
    const admin = scheme.admin_cost_rate_per_kg.trim()
      ? Number(scheme.admin_cost_rate_per_kg)
      : 0
    if (!Number.isFinite(admin) || admin < 0) {
      return setError('Admin cost rate must be zero or more.')
    }

    const filled = tiers.filter((t) => t.target_value || t.payout_gc_per_kg)
    if (filled.length === 0) {
      return setError('Add at least one tier — a scheme with no slabs cannot pay out.')
    }
    if (duplicateTargets.size > 0) {
      return setError('Two tiers share the same target. Each target must be unique.')
    }

    const tierRows = []
    for (let i = 0; i < filled.length; i += 1) {
      const t = filled[i]
      const n = i + 1
      const target = Number(t.target_value)
      if (!Number.isFinite(target) || target <= 0) {
        return setError(`Tier ${n}: target must be greater than zero.`)
      }
      const payout = Number(t.payout_gc_per_kg)
      if (!Number.isFinite(payout) || payout < 0) {
        return setError(`Tier ${n}: payout cannot be negative.`)
      }
      tierRows.push({ target_value: target, payout_gc_per_kg: payout })
    }

    setSaving(true)
    const { data: created, error: schemeErr } = await supabase
      .from('gc_schemes')
      .insert({
        name,
        code: scheme.code.trim().toUpperCase() || null,
        based_on: scheme.based_on,
        std_chick_cost: chick,
        std_feed_cost: feed,
        admin_cost_rate_per_kg: admin,
      })
      .select('id')
      .single()

    if (schemeErr) {
      setSaving(false)
      setError(friendlyError(schemeErr))
      return
    }

    const { error: tierErr } = await supabase
      .from('gc_scheme_tiers')
      .insert(tierRows.map((t) => ({ ...t, scheme_id: created.id })))
    setSaving(false)

    if (tierErr) {
      // Roll back the orphan header so a failed tier insert cannot leave a
      // payout-less scheme behind.
      await supabase.from('gc_schemes').delete().eq('id', created.id)
      setError(`${friendlyError(tierErr)} No scheme was saved.`)
      return
    }

    setNotice(`Scheme "${name}" created with ${tierRows.length} tiers.`)
    resetForm()
    setExpanded(created.id)
    loadAll()
  }

  return (
    <section className="bg-transparent">
      <form onSubmit={handleSubmit}>
        {/* ---------- scheme header ---------- */}
        <div className="border-b border-white/60 px-6 py-5">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Scheme
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <label htmlFor="gs-name" className={labelClass}>
                Scheme name <span className="text-red-500">*</span>
              </label>
              <input
                id="gs-name"
                type="text"
                value={scheme.name}
                onChange={(e) => updateScheme('name', e.target.value)}
                placeholder="Standard FCR Scheme 2026"
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="gs-code" className={labelClass}>
                Code
              </label>
              <input
                id="gs-code"
                type="text"
                value={scheme.code}
                onChange={(e) => updateScheme('code', e.target.value.toUpperCase())}
                placeholder="GC-FCR-26"
                className={`${inputClass} font-mono uppercase placeholder:font-sans placeholder:normal-case`}
              />
            </div>

            <div>
              <label htmlFor="gs-basis" className={labelClass}>
                Based on <span className="text-red-500">*</span>
              </label>
              <select
                id="gs-basis"
                value={scheme.based_on}
                onChange={(e) => updateScheme('based_on', e.target.value)}
                className={inputClass}
              >
                {BASES.map((b) => (
                  <option key={b.value} value={b.value}>
                    {b.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-400">{meta.hint}</p>
            </div>

            <div>
              <label htmlFor="gs-chick" className={labelClass}>
                Standard chick cost (₹/bird) <span className="text-red-500">*</span>
              </label>
              <input
                id="gs-chick"
                type="number"
                min="0"
                step="0.0001"
                value={scheme.std_chick_cost}
                onChange={(e) => updateScheme('std_chick_cost', e.target.value)}
                placeholder="38.50"
                className={`${inputClass} font-mono placeholder:font-sans`}
              />
            </div>

            <div>
              <label htmlFor="gs-feed" className={labelClass}>
                Standard feed cost (₹/kg) <span className="text-red-500">*</span>
              </label>
              <input
                id="gs-feed"
                type="number"
                min="0"
                step="0.0001"
                value={scheme.std_feed_cost}
                onChange={(e) => updateScheme('std_feed_cost', e.target.value)}
                placeholder="34.20"
                className={`${inputClass} font-mono placeholder:font-sans`}
              />
            </div>

            <div>
              <label htmlFor="gs-admin" className={labelClass}>
                Admin cost (₹/kg)
              </label>
              <input
                id="gs-admin"
                type="number"
                min="0"
                step="0.0001"
                value={scheme.admin_cost_rate_per_kg}
                onChange={(e) =>
                  updateScheme('admin_cost_rate_per_kg', e.target.value)
                }
                placeholder="1.50"
                className={`${inputClass} font-mono placeholder:font-sans`}
              />
            </div>
          </div>

          <p className="mt-3 rounded-lg bg-white/40 px-3 py-2 text-xs text-slate-500">
            These are <strong>contract</strong> prices used to compute what the
            farmer is charged — deliberately different from the moving-average
            cost used to value stock.
          </p>
        </div>

        {/* ---------- tiers ---------- */}
        <div className="border-b border-white/60 px-6 py-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Performance tiers
            </h3>
            <button
              type="button"
              onClick={addTier}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700
                         transition hover:bg-slate-100"
            >
              + Add tier
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-2 font-medium">
                    Target {meta.label}
                    <span
                      className="ml-1 cursor-help text-slate-400"
                      title="A flock achieving this value or better earns this rate."
                    >
                      ⓘ
                    </span>
                  </th>
                  <th className="pb-2 pr-2 font-medium">Payout (₹/kg)</th>
                  <th className="pb-2 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {tiers.map((t, idx) => {
                  const isDupe = duplicateTargets.has(t.key)
                  return (
                    <tr key={t.key} className="align-top">
                      <td className="py-2 pr-2">
                        <div className="flex items-center gap-2">
                          {meta.unit && (
                            <span className="text-sm text-slate-400">{meta.unit}</span>
                          )}
                          <input
                            aria-label={`Tier ${idx + 1} target`}
                            type="number"
                            min="0"
                            step="0.0001"
                            value={t.target_value}
                            onChange={(e) =>
                              updateTier(t.key, 'target_value', e.target.value)
                            }
                            placeholder={meta.example}
                            className={`${inputClass} font-mono placeholder:font-sans ${isDupe ? 'border-red-400' : ''}`}
                          />
                        </div>
                        {isDupe && (
                          <p className="mt-1 text-xs font-medium text-red-600">
                            Duplicate target
                          </p>
                        )}
                      </td>
                      <td className="py-2 pr-2">
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-slate-400">₹</span>
                          <input
                            aria-label={`Tier ${idx + 1} payout`}
                            type="number"
                            min="0"
                            step="0.0001"
                            value={t.payout_gc_per_kg}
                            onChange={(e) =>
                              updateTier(t.key, 'payout_gc_per_kg', e.target.value)
                            }
                            placeholder="11.00"
                            className={`${inputClass} font-mono placeholder:font-sans`}
                          />
                        </div>
                      </td>
                      <td className="py-2">
                        <button
                          type="button"
                          onClick={() => removeTier(t.key)}
                          disabled={tiers.length === 1}
                          className="mt-2 rounded px-2 py-1 text-xs font-medium text-red-600 transition
                                     hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-30"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {sortedPreview.length > 0 && (
            <div className="mt-4 rounded-lg bg-white/40 px-4 py-3">
              <p className="mb-2 text-xs font-medium text-slate-600">
                Slab ladder (best first — this is the matching order)
              </p>
              <div className="flex flex-wrap gap-2">
                {sortedPreview.map((t) => (
                  <span
                    key={t.target}
                    className="rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200"
                  >
                    ≤ {meta.unit}
                    {t.target} → ₹{t.payout.toFixed(2)}/kg
                  </span>
                ))}
              </div>
              {inverted && (
                <p className="mt-2 text-xs font-medium text-amber-700">
                  A tighter target pays less than a looser one. Check the rates —
                  better performance normally earns more.
                </p>
              )}
              <p className="mt-2 text-xs text-slate-400">
                A flock performing worse than {meta.unit}
                {sortedPreview[sortedPreview.length - 1].target} matches no tier
                and needs a manual settlement decision.
              </p>
            </div>
          )}
        </div>

        <div className="border-b border-white/60 px-6 py-5">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#1c4670] px-4 py-2 text-sm font-medium text-white transition
                         hover:bg-[#2c4f73] focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/40
                         disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Create scheme'}
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100"
            >
              Clear
            </button>

            {error && (
              <p className="w-full text-sm font-medium text-red-600" role="alert">
                {error}
              </p>
            )}
            {notice && !error && (
              <p className="w-full text-sm font-medium text-emerald-600">{notice}</p>
            )}
          </div>
        </div>
      </form>

      {/* ---------- existing schemes ---------- */}
      <div className="px-6 py-5">
        {loading && <p className="text-sm text-slate-500">Loading schemes…</p>}

        {!loading && schemes.length === 0 && !error && (
          <div className="rounded-lg bg-white/40 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-700">No schemes yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Create your first contract scheme above. If you expected rows,
              confirm migration 0011 has been run.
            </p>
          </div>
        )}

        {!loading && schemes.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-4 font-medium">Scheme</th>
                  <th className="pb-2 pr-4 font-medium">Based on</th>
                  <th className="pb-2 pr-4 text-right font-medium">Chick ₹</th>
                  <th className="pb-2 pr-4 text-right font-medium">Feed ₹/kg</th>
                  <th className="pb-2 pr-4 text-right font-medium">Admin ₹/kg</th>
                  <th className="pb-2 pr-4 text-right font-medium">Tiers</th>
                  <th className="pb-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {schemes.map((s) => {
                  const isOpen = expanded === s.id
                  const rows = [...(s.gc_scheme_tiers ?? [])].sort(
                    (a, b) => Number(a.target_value) - Number(b.target_value),
                  )
                  const m = basisMeta(s.based_on)
                  return (
                    <Fragment key={s.id}>
                      <tr
                        onClick={() => setExpanded(isOpen ? null : s.id)}
                        className="cursor-pointer hover:bg-white/40"
                      >
                        <td className="py-2.5 pr-4 font-medium text-slate-900">
                          {isOpen ? '▾' : '▸'} {s.name}
                          {s.code && (
                            <div className="font-mono text-xs text-slate-400">
                              {s.code}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pr-4">
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                            {m.label}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                          {Number(s.std_chick_cost).toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                          {Number(s.std_feed_cost).toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                          {Number(s.admin_cost_rate_per_kg).toFixed(2)}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                          {rows.length}
                        </td>
                        <td className="py-2.5">
                          <span
                            className={
                              s.status === 'active'
                                ? 'rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700'
                                : 'rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600'
                            }
                          >
                            {s.status}
                          </span>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td colSpan={7} className="bg-white/40 px-4 py-3">
                            {rows.length === 0 ? (
                              <p className="text-xs text-amber-700">
                                This scheme has no tiers, so it cannot pay out.
                              </p>
                            ) : (
                              <div className="flex flex-wrap gap-2">
                                {rows.map((t) => (
                                  <span
                                    key={t.id}
                                    className="rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200"
                                  >
                                    ≤ {m.unit}
                                    {Number(t.target_value)} → ₹
                                    {Number(t.payout_gc_per_kg).toFixed(2)}/kg
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>

            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs text-slate-400">
                {schemes.length} scheme{schemes.length === 1 ? '' : 's'} · click a
                row to see its tiers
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
