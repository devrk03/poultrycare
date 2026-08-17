import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { friendlyError, inputClass, labelClass } from '../lib/formatErrors'

const EMPTY_FORM = {
  branch_id: '',
  code: '',
  name: '',
  supervisor_name: '',
  supervisor_phone: '',
}

// Columns fetched for the table. `branches(name, code)` is PostgREST's
// embedded-resource syntax: it resolves the lines.branch_id foreign key and
// nests the parent row, so we render the branch NAME instead of a raw UUID.
const LINE_SELECT = `
  id, code, name, supervisor_name, supervisor_phone, status, created_at,
  branch_id,
  branches ( id, code, name )
`

export default function LineManager() {
  const [lines, setLines] = useState([])
  const [branches, setBranches] = useState([])
  const [form, setForm] = useState(EMPTY_FORM)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadAll = useCallback(async () => {
    setLoading(true)

    // Both queries are independent, so run them concurrently.
    const [branchRes, lineRes] = await Promise.all([
      supabase
        .from('branches')
        .select('id, code, name')
        .eq('status', 'active') // only active branches may receive new lines
        .order('code', { ascending: true }),
      supabase.from('lines').select(LINE_SELECT).order('code', { ascending: true }),
    ])

    if (branchRes.error) setError(friendlyError(branchRes.error))
    else setBranches(branchRes.data ?? [])

    if (lineRes.error) setError(friendlyError(lineRes.error))
    else setLines(lineRes.data ?? [])

    setLoading(false)
  }, [])

  useEffect(() => {
    let ignore = false
    ;(async () => {
      const [branchRes, lineRes] = await Promise.all([
        supabase
          .from('branches')
          .select('id, code, name')
          .eq('status', 'active')
          .order('code', { ascending: true }),
        supabase.from('lines').select(LINE_SELECT).order('code', { ascending: true }),
      ])
      if (ignore) return
      if (branchRes.error) setError(friendlyError(branchRes.error))
      else setBranches(branchRes.data ?? [])
      if (lineRes.error) setError(friendlyError(lineRes.error))
      else setLines(lineRes.data ?? [])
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

    const branch_id = form.branch_id
    const code = form.code.trim().toUpperCase()
    const name = form.name.trim()
    const supervisorName = form.supervisor_name.trim()
    const supervisorPhone = form.supervisor_phone.trim()

    if (!branch_id) return setError('Select a branch.')
    if (!code) return setError('Line code is required.')
    if (!name) return setError('Line name is required.')
    if (supervisorPhone && !/^[0-9+][0-9 +()-]{6,19}$/.test(supervisorPhone)) {
      return setError('Supervisor phone number looks invalid.')
    }

    // Line codes are unique WITHIN a branch, not globally (Phase 2 decision).
    // Check against the same branch only.
    const clash = lines.some(
      (l) => l.branch_id === branch_id && l.code.toLowerCase() === code.toLowerCase(),
    )
    if (clash) {
      return setError('That line code is already used in this branch.')
    }

    setSaving(true)
    const { data, error: err } = await supabase
      .from('lines')
      .insert({
        branch_id,
        code,
        name,
        supervisor_name: supervisorName || null,
        supervisor_phone: supervisorPhone || null,
      })
      .select(LINE_SELECT)
      .single()
    setSaving(false)

    if (err) {
      setError(friendlyError(err))
      return
    }

    setLines((prev) => [...prev, data].sort((a, b) => a.code.localeCompare(b.code)))
    // Keep the branch selected: users typically add several lines to one branch.
    setForm({ ...EMPTY_FORM, branch_id })
    setNotice(`Line "${data.name}" created.`)
  }

  const noBranches = !loading && branches.length === 0

  return (
    <section className="bg-transparent">
      {/* A line cannot exist without a branch. Say so instead of showing an
          empty dropdown the user cannot resolve. */}
      {noBranches && (
        <div className="border-b border-white/60 px-6 py-5">
          <div className="rounded-lg bg-amber-50 px-4 py-3">
            <p className="text-sm font-medium text-amber-900">
              No active branches
            </p>
            <p className="mt-0.5 text-xs text-amber-800">
              Every line must belong to a branch. Create a branch on the
              Branches tab first.
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="border-b border-white/60 px-6 py-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="line-branch" className={labelClass}>
              Branch <span className="text-red-500">*</span>
            </label>
            <select
              id="line-branch"
              value={form.branch_id}
              onChange={(e) => updateField('branch_id', e.target.value)}
              disabled={noBranches}
              className={inputClass}
            >
              <option value="">Select a branch…</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="line-code" className={labelClass}>
              Line code <span className="text-red-500">*</span>
            </label>
            <input
              id="line-code"
              type="text"
              value={form.code}
              onChange={(e) => updateField('code', e.target.value.toUpperCase())}
              placeholder="L01"
              maxLength={20}
              disabled={noBranches}
              className={`${inputClass} font-mono uppercase placeholder:font-sans placeholder:normal-case`}
            />
          </div>

          <div>
            <label htmlFor="line-name" className={labelClass}>
              Line name <span className="text-red-500">*</span>
            </label>
            <input
              id="line-name"
              type="text"
              value={form.name}
              onChange={(e) => updateField('name', e.target.value)}
              placeholder="Khordha Route"
              disabled={noBranches}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="line-supervisor" className={labelClass}>
              Field Officer
            </label>
            <input
              id="line-supervisor"
              type="text"
              value={form.supervisor_name}
              onChange={(e) => updateField('supervisor_name', e.target.value)}
              placeholder="R. Sahoo"
              disabled={noBranches}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="line-supervisor-phone" className={labelClass}>
              Officer mobile
            </label>
            <input
              id="line-supervisor-phone"
              type="tel"
              inputMode="tel"
              value={form.supervisor_phone}
              onChange={(e) => updateField('supervisor_phone', e.target.value)}
              placeholder="9876543210"
              disabled={noBranches}
              className={`${inputClass} font-mono placeholder:font-sans`}
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving || noBranches}
            className="rounded-lg bg-[#1c4670] px-4 py-2 text-sm font-medium text-white transition
                       hover:bg-[#2c4f73] focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/40
                       disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Add line'}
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
        {loading && <p className="text-sm text-slate-500">Loading lines…</p>}

        {!loading && lines.length === 0 && !error && (
          <div className="rounded-lg bg-white/40 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-700">No lines yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Add your first line above. If you expected rows, confirm migration
              0002 has been run — RLS returns an empty list rather than an error.
            </p>
          </div>
        )}

        {!loading && lines.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-4 font-medium">Code</th>
                  <th className="pb-2 pr-4 font-medium">Line name</th>
                  <th className="pb-2 pr-4 font-medium">Branch</th>
                  <th className="pb-2 pr-4 font-medium">Field Officer</th>
                  <th className="pb-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {lines.map((l) => (
                  <tr key={l.id} className="hover:bg-white/40">
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-900">
                      {l.code}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-slate-900">{l.name}</td>
                    <td className="py-2.5 pr-4 text-slate-600">
                      {/* Embedded parent row. Falls back if the join returned
                          nothing — e.g. RLS hid the branch from this role. */}
                      {l.branches ? (
                        <span>
                          <span className="font-mono text-xs text-slate-400">
                            {l.branches.code}
                          </span>{' '}
                          {l.branches.name}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600">
                      {l.supervisor_name || '—'}
                      {l.supervisor_phone && (
                        <span className="ml-2 font-mono text-xs text-slate-400">
                          {l.supervisor_phone}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5">
                      <span
                        className={
                          l.status === 'active'
                            ? 'rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700'
                            : 'rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600'
                        }
                      >
                        {l.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs text-slate-400">
                {lines.length} line{lines.length === 1 ? '' : 's'}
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
