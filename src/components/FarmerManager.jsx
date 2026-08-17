import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { friendlyError, inputClass, labelClass } from '../lib/formatErrors'

const EMPTY_FORM = {
  line_id: '',
  code: '',
  name: '',
  phone: '',
  village: '',
}

// Two-level embed: farmers -> lines -> branches. PostgREST resolves both
// foreign keys in a single request, so the table can show the line name and
// the owning branch without extra round trips or client-side joining.
// Capacity and shed type moved to the sheds table in migration 0004.
// `sheds ( capacity_birds )` returns the child rows so we can show a rollup
// instead of the single number that used to live on this table.
const FARMER_SELECT = `
  id, code, name, phone, village, status, created_at,
  line_id,
  lines (
    id, code, name,
    branches ( id, code, name )
  ),
  sheds ( id, capacity_birds, status )
`

// Capacity now lives on child shed rows, so it must be summed per farmer.
function shedCount(farmer) {
  return (farmer.sheds ?? []).filter((s) => s.status === 'active').length
}

function totalCapacity(farmer) {
  return (farmer.sheds ?? [])
    .filter((s) => s.status === 'active')
    .reduce((sum, s) => sum + (s.capacity_birds ?? 0), 0)
}

export default function FarmerManager() {
  const [farmers, setFarmers] = useState([])
  const [lines, setLines] = useState([])
  const [form, setForm] = useState(EMPTY_FORM)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadAll = useCallback(async () => {
    setLoading(true)
    const [lineRes, farmerRes] = await Promise.all([
      supabase
        .from('lines')
        .select('id, code, name, branches ( code, name )')
        .eq('status', 'active')
        .order('code', { ascending: true }),
      supabase.from('farmers').select(FARMER_SELECT).order('code', { ascending: true }),
    ])

    if (lineRes.error) setError(friendlyError(lineRes.error))
    else setLines(lineRes.data ?? [])

    if (farmerRes.error) setError(friendlyError(farmerRes.error))
    else setFarmers(farmerRes.data ?? [])

    setLoading(false)
  }, [])

  useEffect(() => {
    let ignore = false
    ;(async () => {
      const [lineRes, farmerRes] = await Promise.all([
        supabase
          .from('lines')
          .select('id, code, name, branches ( code, name )')
          .eq('status', 'active')
          .order('code', { ascending: true }),
        supabase.from('farmers').select(FARMER_SELECT).order('code', { ascending: true }),
      ])
      if (ignore) return
      if (lineRes.error) setError(friendlyError(lineRes.error))
      else setLines(lineRes.data ?? [])
      if (farmerRes.error) setError(friendlyError(farmerRes.error))
      else setFarmers(farmerRes.data ?? [])
      setLoading(false)
    })()
    return () => {
      ignore = true
    }
  }, [])

  function updateField(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setNotice('')

    const line_id = form.line_id
    const code = form.code.trim().toUpperCase()
    const name = form.name.trim()
    const phone = form.phone.trim()
    const village = form.village.trim()

    if (!line_id) return setError('Select a line.')
    if (!code) return setError('Farmer code is required.')
    if (!name) return setError('Farmer name is required.')
    if (!phone) return setError('Mobile number is required.')
    if (!/^[0-9+][0-9 +()-]{6,19}$/.test(phone)) {
      return setError('Mobile number looks invalid. Enter 10 digits.')
    }

    if (farmers.some((f) => f.code.toLowerCase() === code.toLowerCase())) {
      return setError('That farmer code is already in use.')
    }

    setSaving(true)
    const { data, error: err } = await supabase
      .from('farmers')
      .insert({
        line_id,
        code,
        name,
        phone,
        village: village || null,
      })
      .select(FARMER_SELECT)
      .single()
    setSaving(false)

    if (err) {
      setError(friendlyError(err))
      return
    }

    setFarmers((prev) => [...prev, data].sort((a, b) => a.code.localeCompare(b.code)))
    // Keep the line selected — farmers are usually entered line by line.
    setForm({ ...EMPTY_FORM, line_id })
    setNotice(`Farmer "${data.name}" created.`)
  }

  const noLines = !loading && lines.length === 0

  return (
    <section className="bg-transparent">
      {noLines && (
        <div className="border-b border-white/60 px-6 py-5">
          <div className="rounded-lg bg-amber-50 px-4 py-3">
            <p className="text-sm font-medium text-amber-900">No active lines</p>
            <p className="mt-0.5 text-xs text-amber-800">
              Every farmer must be assigned to a line. Create a line on the
              Lines tab first.
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="border-b border-white/60 px-6 py-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="farmer-line" className={labelClass}>
              Line <span className="text-red-500">*</span>
            </label>
            <select
              id="farmer-line"
              value={form.line_id}
              onChange={(e) => updateField('line_id', e.target.value)}
              disabled={noLines}
              className={inputClass}
            >
              <option value="">Select a line…</option>
              {lines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.code} — {l.name}
                  {l.branches ? ` (${l.branches.code})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="farmer-code" className={labelClass}>
              Farmer code <span className="text-red-500">*</span>
            </label>
            <input
              id="farmer-code"
              type="text"
              value={form.code}
              onChange={(e) => updateField('code', e.target.value.toUpperCase())}
              placeholder="F00123"
              maxLength={20}
              disabled={noLines}
              className={`${inputClass} font-mono uppercase placeholder:font-sans placeholder:normal-case`}
            />
          </div>

          <div>
            <label htmlFor="farmer-name" className={labelClass}>
              Farmer name <span className="text-red-500">*</span>
            </label>
            <input
              id="farmer-name"
              type="text"
              value={form.name}
              onChange={(e) => updateField('name', e.target.value)}
              placeholder="Sanjay Nayak"
              disabled={noLines}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="farmer-phone" className={labelClass}>
              Mobile number <span className="text-red-500">*</span>
            </label>
            <input
              id="farmer-phone"
              type="tel"
              inputMode="tel"
              value={form.phone}
              onChange={(e) => updateField('phone', e.target.value)}
              placeholder="9876543210"
              disabled={noLines}
              className={`${inputClass} font-mono placeholder:font-sans`}
            />
          </div>

          <div>
            <label htmlFor="farmer-village" className={labelClass}>
              Village
            </label>
            <input
              id="farmer-village"
              type="text"
              value={form.village}
              onChange={(e) => updateField('village', e.target.value)}
              placeholder="Balipatna"
              disabled={noLines}
              className={inputClass}
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving || noLines}
            className="rounded-lg bg-[#1c4670] px-4 py-2 text-sm font-medium text-white transition
                       hover:bg-[#2c4f73] focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/40
                       disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Add farmer'}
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

        <p className="mt-3 text-xs text-slate-400">
          New farmers are created with status <code>prospect</code>. Shed
          capacity and type are recorded per shed on the Sheds tab. Bank and
          KYC details are captured during onboarding, in a later phase.
        </p>
      </form>

      <div className="px-6 py-5">
        {loading && <p className="text-sm text-slate-500">Loading farmers…</p>}

        {!loading && farmers.length === 0 && !error && (
          <div className="rounded-lg bg-white/40 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-700">No farmers yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Add your first farmer above. If you expected rows, confirm
              migration 0002 has been run — RLS returns an empty list rather
              than an error.
            </p>
          </div>
        )}

        {!loading && farmers.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-4 font-medium">Code</th>
                  <th className="pb-2 pr-4 font-medium">Farmer</th>
                  <th className="pb-2 pr-4 font-medium">Mobile</th>
                  <th className="pb-2 pr-4 font-medium">Line</th>
                  <th className="pb-2 pr-4 text-right font-medium">Sheds</th>
                  <th className="pb-2 pr-4 text-right font-medium">Capacity</th>
                  <th className="pb-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {farmers.map((f) => (
                  <tr key={f.id} className="hover:bg-white/40">
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-900">
                      {f.code}
                    </td>
                    <td className="py-2.5 pr-4">
                      <div className="font-medium text-slate-900">{f.name}</div>
                      {f.village && (
                        <div className="text-xs text-slate-400">{f.village}</div>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-600">
                      {f.phone}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600">
                      {f.lines ? (
                        <div>
                          <span className="font-mono text-xs text-slate-400">
                            {f.lines.code}
                          </span>{' '}
                          {f.lines.name}
                          {f.lines.branches && (
                            <div className="text-xs text-slate-400">
                              {f.lines.branches.name}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                      {shedCount(f) || '—'}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                      {totalCapacity(f)
                        ? totalCapacity(f).toLocaleString('en-IN')
                        : '—'}
                    </td>
                    <td className="py-2.5">
                      <span
                        className={
                          f.status === 'active'
                            ? 'rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700'
                            : f.status === 'blacklisted'
                              ? 'rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700'
                              : 'rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600'
                        }
                      >
                        {f.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs text-slate-400">
                {farmers.length} farmer{farmers.length === 1 ? '' : 's'}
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
