import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { friendlyError, inputClass, labelClass } from '../lib/formatErrors'
import { SHED_TYPES, shedTypeShort } from '../lib/shedTypes'

const EMPTY_FORM = {
  farmer_id: '',
  code: '',
  name: '',
  capacity_birds: '',
  shed_type: '',
  floor_area_sqft: '',
}

// Two-level embed: sheds -> farmers -> lines. Shows which farmer owns the shed
// and which line they sit on, in a single request.
const SHED_SELECT = `
  id, code, name, shed_type, capacity_birds, floor_area_sqft, status, created_at,
  farmer_id,
  farmers (
    id, code, name,
    lines ( id, code, name )
  )
`

export default function ShedManager() {
  const [sheds, setSheds] = useState([])
  const [farmers, setFarmers] = useState([])
  const [form, setForm] = useState(EMPTY_FORM)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const fetchAll = useCallback(async () => {
    const [farmerRes, shedRes] = await Promise.all([
      supabase
        .from('farmers')
        .select('id, code, name, lines ( code, name )')
        .order('code', { ascending: true }),
      supabase.from('sheds').select(SHED_SELECT).order('code', { ascending: true }),
    ])
    return { farmerRes, shedRes }
  }, [])

  const loadAll = useCallback(async () => {
    setLoading(true)
    const { farmerRes, shedRes } = await fetchAll()
    if (farmerRes.error) setError(friendlyError(farmerRes.error))
    else setFarmers(farmerRes.data ?? [])
    if (shedRes.error) setError(friendlyError(shedRes.error))
    else setSheds(shedRes.data ?? [])
    setLoading(false)
  }, [fetchAll])

  useEffect(() => {
    let ignore = false
    ;(async () => {
      const { farmerRes, shedRes } = await fetchAll()
      if (ignore) return
      if (farmerRes.error) setError(friendlyError(farmerRes.error))
      else setFarmers(farmerRes.data ?? [])
      if (shedRes.error) setError(friendlyError(shedRes.error))
      else setSheds(shedRes.data ?? [])
      setLoading(false)
    })()
    return () => {
      ignore = true
    }
  }, [fetchAll])

  function updateField(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setNotice('')

    const farmer_id = form.farmer_id
    const code = form.code.trim().toUpperCase()
    const name = form.name.trim()
    const capacityRaw = form.capacity_birds.trim()
    const areaRaw = form.floor_area_sqft.trim()
    const shed_type = form.shed_type

    if (!farmer_id) return setError('Select a farmer.')
    if (!code) return setError('Shed code is required.')
    if (!name) return setError('Shed name is required.')

    // capacity_birds is NOT NULL in the schema — it drives placement sizing.
    if (!capacityRaw) return setError('Capacity is required.')
    const capacity = Number(capacityRaw)
    if (!Number.isInteger(capacity) || capacity <= 0) {
      return setError('Capacity must be a whole number greater than zero.')
    }

    let floor_area_sqft = null
    if (areaRaw) {
      const parsed = Number(areaRaw)
      if (!Number.isFinite(parsed) || parsed <= 0) {
        return setError('Floor area must be greater than zero.')
      }
      floor_area_sqft = parsed
    }

    // Shed codes are unique WITHIN a farmer, so only check that farmer's sheds.
    const clash = sheds.some(
      (s) => s.farmer_id === farmer_id && s.code.toLowerCase() === code.toLowerCase(),
    )
    if (clash) return setError('That shed code already exists for this farmer.')

    setSaving(true)
    const { data, error: err } = await supabase
      .from('sheds')
      .insert({
        farmer_id,
        code,
        name,
        // '' is not a valid enum value — must be null when unspecified.
        shed_type: shed_type || null,
        capacity_birds: capacity,
        floor_area_sqft,
      })
      .select(SHED_SELECT)
      .single()
    setSaving(false)

    if (err) {
      setError(friendlyError(err))
      return
    }

    setSheds((prev) => [...prev, data].sort((a, b) => a.code.localeCompare(b.code)))
    // Keep the farmer selected — sheds are usually added several at a time.
    setForm({ ...EMPTY_FORM, farmer_id })
    setNotice(`Shed "${data.name}" created.`)
  }

  const noFarmers = !loading && farmers.length === 0

  // Rollup for the currently selected farmer, so the user can see what this
  // shed adds to. The old farmers.shed_capacity_birds is now this sum.
  const selectedFarmerSheds = form.farmer_id
    ? sheds.filter((s) => s.farmer_id === form.farmer_id)
    : []
  const selectedFarmerCapacity = selectedFarmerSheds.reduce(
    (sum, s) => sum + (s.capacity_birds ?? 0),
    0,
  )

  const totalCapacity = sheds.reduce((sum, s) => sum + (s.capacity_birds ?? 0), 0)

  return (
    <section className="bg-transparent">
      {noFarmers && (
        <div className="border-b border-white/60 px-6 py-5">
          <div className="rounded-lg bg-amber-50 px-4 py-3">
            <p className="text-sm font-medium text-amber-900">No farmers yet</p>
            <p className="mt-0.5 text-xs text-amber-800">
              Every shed belongs to a farmer. Create a farmer on the Farmers tab
              first.
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="border-b border-white/60 px-6 py-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="shed-farmer" className={labelClass}>
              Farmer <span className="text-red-500">*</span>
            </label>
            <select
              id="shed-farmer"
              value={form.farmer_id}
              onChange={(e) => updateField('farmer_id', e.target.value)}
              disabled={noFarmers}
              className={inputClass}
            >
              <option value="">Select a farmer…</option>
              {farmers.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.code} — {f.name}
                  {f.lines ? ` (${f.lines.code})` : ''}
                </option>
              ))}
            </select>
            {form.farmer_id && (
              <p className="mt-1 text-xs text-slate-400">
                {selectedFarmerSheds.length} existing shed
                {selectedFarmerSheds.length === 1 ? '' : 's'} ·{' '}
                {selectedFarmerCapacity.toLocaleString('en-IN')} birds
              </p>
            )}
          </div>

          <div>
            <label htmlFor="shed-code" className={labelClass}>
              Shed code <span className="text-red-500">*</span>
            </label>
            <input
              id="shed-code"
              type="text"
              value={form.code}
              onChange={(e) => updateField('code', e.target.value.toUpperCase())}
              placeholder="S1"
              maxLength={20}
              disabled={noFarmers}
              className={`${inputClass} font-mono uppercase placeholder:font-sans placeholder:normal-case`}
            />
          </div>

          <div>
            <label htmlFor="shed-name" className={labelClass}>
              Shed name <span className="text-red-500">*</span>
            </label>
            <input
              id="shed-name"
              type="text"
              value={form.name}
              onChange={(e) => updateField('name', e.target.value)}
              placeholder="Shed 1"
              disabled={noFarmers}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="shed-capacity" className={labelClass}>
              Capacity (birds) <span className="text-red-500">*</span>
            </label>
            <input
              id="shed-capacity"
              type="number"
              min="1"
              step="1"
              value={form.capacity_birds}
              onChange={(e) => updateField('capacity_birds', e.target.value)}
              placeholder="5000"
              disabled={noFarmers}
              className={`${inputClass} font-mono placeholder:font-sans`}
            />
          </div>

          <div>
            <label htmlFor="shed-type" className={labelClass}>
              Shed type
            </label>
            <select
              id="shed-type"
              value={form.shed_type}
              onChange={(e) => updateField('shed_type', e.target.value)}
              disabled={noFarmers}
              className={inputClass}
            >
              <option value="">Not specified</option>
              {SHED_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="shed-area" className={labelClass}>
              Floor area (sq ft)
            </label>
            <input
              id="shed-area"
              type="number"
              min="1"
              step="0.01"
              value={form.floor_area_sqft}
              onChange={(e) => updateField('floor_area_sqft', e.target.value)}
              placeholder="4200"
              disabled={noFarmers}
              className={`${inputClass} font-mono placeholder:font-sans`}
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving || noFarmers}
            className="rounded-lg bg-[#1c4670] px-4 py-2 text-sm font-medium text-white transition
                       hover:bg-[#2c4f73] focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/40
                       disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Add shed'}
          </button>

          {error && (
            <p className="text-sm font-medium text-red-600" role="alert">
              {error}
            </p>
          )}
          {notice && !error && (
            <p className="text-sm font-medium text-emerald-600">{notice}</p>
          )}
        </div>
      </form>

      <div className="px-6 py-5">
        {loading && <p className="text-sm text-slate-500">Loading sheds…</p>}

        {!loading && sheds.length === 0 && !error && (
          <div className="rounded-lg bg-white/40 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-700">No sheds yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Add your first shed above. If you expected rows, confirm migration
              0004 has been run — RLS returns an empty list rather than an error.
            </p>
          </div>
        )}

        {!loading && sheds.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-4 font-medium">Code</th>
                  <th className="pb-2 pr-4 font-medium">Shed</th>
                  <th className="pb-2 pr-4 font-medium">Farmer</th>
                  <th className="pb-2 pr-4 font-medium">Type</th>
                  <th className="pb-2 pr-4 text-right font-medium">Capacity</th>
                  <th className="pb-2 pr-4 text-right font-medium">Area</th>
                  <th className="pb-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {sheds.map((s) => (
                  <tr key={s.id} className="hover:bg-white/40">
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-900">
                      {s.code}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-slate-900">{s.name}</td>
                    <td className="py-2.5 pr-4 text-slate-600">
                      {s.farmers ? (
                        <div>
                          <span className="font-mono text-xs text-slate-400">
                            {s.farmers.code}
                          </span>{' '}
                          {s.farmers.name}
                          {s.farmers.lines && (
                            <div className="text-xs text-slate-400">
                              {s.farmers.lines.name}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4">
                      {s.shed_type ? (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                          {shedTypeShort(s.shed_type)}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-900">
                      {s.capacity_birds.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                      {s.floor_area_sqft
                        ? Number(s.floor_area_sqft).toLocaleString('en-IN')
                        : '—'}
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
                ))}
              </tbody>
            </table>

            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs text-slate-400">
                {sheds.length} shed{sheds.length === 1 ? '' : 's'} ·{' '}
                {totalCapacity.toLocaleString('en-IN')} birds total capacity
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
