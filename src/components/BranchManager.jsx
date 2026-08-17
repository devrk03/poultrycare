import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'

const EMPTY_FORM = { code: '', name: '', city: '', pincode: '' }

/**
 * Maps a Postgres/PostgREST error onto a message an office user can act on.
 * The raw messages leak constraint names ("branches_code_unique_ci") which are
 * meaningless to the person doing data entry.
 */
function friendlyError(error) {
  const raw = `${error.message ?? ''} ${error.details ?? ''}`.toLowerCase()

  if (raw.includes('branches_code_unique_ci') || error.code === '23505') {
    return 'That branch code is already in use. Codes must be unique.'
  }
  if (raw.includes('branches_pincode_format')) {
    return 'PIN code must be 6 digits and cannot start with 0.'
  }
  if (raw.includes('branches_name_not_blank')) {
    return 'Branch name cannot be blank.'
  }
  if (raw.includes('branches_code_not_blank')) {
    return 'Branch code cannot be blank.'
  }
  // RLS rejections surface as 42501 on write, or as silently-empty reads.
  if (error.code === '42501' || raw.includes('row-level security')) {
    return 'Blocked by Row Level Security. Has migration 0002 been run on this project?'
  }
  if (raw.includes('relation') && raw.includes('does not exist')) {
    return 'The branches table does not exist. Run migration 0001 first.'
  }
  return error.message || 'Something went wrong.'
}

export default function BranchManager() {
  const [branches, setBranches] = useState([])
  const [form, setForm] = useState(EMPTY_FORM)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadBranches = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('branches')
      .select('id, code, name, city, pincode, status, created_at')
      .order('code', { ascending: true })

    if (err) {
      setError(friendlyError(err))
      setBranches([])
    } else {
      setError('')
      setBranches(data ?? [])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    let ignore = false
    // Wrapped so React 19 StrictMode's double-invoke can't set state twice.
    ;(async () => {
      const { data, error: err } = await supabase
        .from('branches')
        .select('id, code, name, city, pincode, status, created_at')
        .order('code', { ascending: true })
      if (ignore) return
      if (err) setError(friendlyError(err))
      else setBranches(data ?? [])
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

    const code = form.code.trim().toUpperCase()
    const name = form.name.trim()
    const city = form.city.trim()
    const pincode = form.pincode.trim()

    // Client-side checks mirror the DB constraints so the user gets instant
    // feedback. The database remains the real enforcement layer.
    if (!code) return setError('Branch code is required.')
    if (!name) return setError('Branch name is required.')
    if (pincode && !/^[1-9][0-9]{5}$/.test(pincode)) {
      return setError('PIN code must be 6 digits and cannot start with 0.')
    }
    if (branches.some((b) => b.code.toLowerCase() === code.toLowerCase())) {
      return setError('That branch code is already in use.')
    }

    setSaving(true)

    // `.select()` makes Postgres return the inserted row, so we can update the
    // list without a second round trip.
    const { data, error: err } = await supabase
      .from('branches')
      .insert({
        code,
        name,
        city: city || null,
        pincode: pincode || null,
      })
      .select('id, code, name, city, pincode, status, created_at')
      .single()

    setSaving(false)

    if (err) {
      setError(friendlyError(err))
      return
    }

    // Insert locally and re-sort, rather than refetching the whole table.
    setBranches((prev) =>
      [...prev, data].sort((a, b) => a.code.localeCompare(b.code)),
    )
    setForm(EMPTY_FORM)
    setNotice(`Branch "${data.name}" created.`)
  }

  return (
    <section className="bg-transparent">
      {/* ---------- Create form ---------- */}
      <form onSubmit={handleSubmit} className="border-b border-white/60 px-6 py-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="branch-code"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Branch code <span className="text-red-500">*</span>
            </label>
            <input
              id="branch-code"
              type="text"
              value={form.code}
              onChange={(e) => updateField('code', e.target.value.toUpperCase())}
              placeholder="BBS"
              maxLength={20}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase
                         placeholder:font-sans placeholder:normal-case placeholder:text-slate-400
                         focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/20"
            />
          </div>

          <div>
            <label
              htmlFor="branch-name"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Branch name <span className="text-red-500">*</span>
            </label>
            <input
              id="branch-name"
              type="text"
              value={form.name}
              onChange={(e) => updateField('name', e.target.value)}
              placeholder="Bhubaneswar"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm
                         placeholder:text-slate-400
                         focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/20"
            />
          </div>

          <div>
            <label
              htmlFor="branch-city"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              City
            </label>
            <input
              id="branch-city"
              type="text"
              value={form.city}
              onChange={(e) => updateField('city', e.target.value)}
              placeholder="Bhubaneswar"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm
                         placeholder:text-slate-400
                         focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/20"
            />
          </div>

          <div>
            <label
              htmlFor="branch-pincode"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              PIN code
            </label>
            <input
              id="branch-pincode"
              type="text"
              inputMode="numeric"
              value={form.pincode}
              onChange={(e) =>
                updateField('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))
              }
              placeholder="751024"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm
                         placeholder:font-sans placeholder:text-slate-400
                         focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/20"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-[#1c4670] px-4 py-2 text-sm font-medium text-white
                       transition hover:bg-[#2c4f73]
                       focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/40
                       disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Add branch'}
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

      {/* ---------- List ---------- */}
      <div className="px-6 py-5">
        {loading && <p className="text-sm text-slate-500">Loading branches…</p>}

        {!loading && branches.length === 0 && !error && (
          <div className="rounded-lg bg-white/40 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-700">No branches yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Add your first branch above. If you expected rows here, confirm
              migration 0002 has been run — RLS returns an empty list rather
              than an error.
            </p>
          </div>
        )}

        {!loading && branches.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-4 font-medium">Code</th>
                  <th className="pb-2 pr-4 font-medium">Name</th>
                  <th className="pb-2 pr-4 font-medium">City</th>
                  <th className="pb-2 pr-4 font-medium">PIN</th>
                  <th className="pb-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {branches.map((b) => (
                  <tr key={b.id} className="hover:bg-white/40">
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-900">
                      {b.code}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-slate-900">
                      {b.name}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600">{b.city || '—'}</td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-600">
                      {b.pincode || '—'}
                    </td>
                    <td className="py-2.5">
                      <span
                        className={
                          b.status === 'active'
                            ? 'rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700'
                            : 'rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600'
                        }
                      >
                        {b.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs text-slate-400">
                {branches.length} branch{branches.length === 1 ? '' : 'es'}
              </p>
              <button
                type="button"
                onClick={loadBranches}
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
