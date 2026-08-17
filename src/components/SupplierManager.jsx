import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { friendlyError, inputClass, labelClass } from '../lib/formatErrors'

const EMPTY_FORM = {
  name: '',
  contact_person: '',
  contact_number: '',
  gstin: '',
  city: '',
}

const SUPPLIER_SELECT =
  'id, code, name, contact_person, contact_number, gstin, city, status, created_at'

// 2 state code + 10 PAN + 1 entity + Z + 1 checksum. Mirrors the DB CHECK.
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/

export default function SupplierManager() {
  const [suppliers, setSuppliers] = useState([])
  const [form, setForm] = useState(EMPTY_FORM)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadAll = useCallback(async () => {
    setLoading(true)
    const { data, error: err } = await supabase
      .from('suppliers')
      .select(SUPPLIER_SELECT)
      .order('name', { ascending: true })
    if (err) {
      setError(friendlyError(err))
      setSuppliers([])
    } else {
      setError('')
      setSuppliers(data ?? [])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    let ignore = false
    ;(async () => {
      const { data, error: err } = await supabase
        .from('suppliers')
        .select(SUPPLIER_SELECT)
        .order('name', { ascending: true })
      if (ignore) return
      if (err) setError(friendlyError(err))
      else setSuppliers(data ?? [])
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

    const name = form.name.trim()
    const gstin = form.gstin.trim().toUpperCase()
    const phone = form.contact_number.trim()

    if (!name) return setError('Supplier name is required.')
    if (gstin && !GSTIN_RE.test(gstin)) {
      return setError('GSTIN must be 15 characters, e.g. 21AAACS1234A1ZP.')
    }
    if (phone && !/^[0-9+][0-9 +()-]{6,19}$/.test(phone)) {
      return setError('Contact number looks invalid.')
    }
    // The DB has a case-insensitive unique index; catch it before the trip.
    if (suppliers.some((s) => s.name.trim().toLowerCase() === name.toLowerCase())) {
      return setError('A supplier with that name already exists.')
    }

    setSaving(true)
    const { data, error: err } = await supabase
      .from('suppliers')
      .insert({
        name,
        contact_person: form.contact_person.trim() || null,
        contact_number: phone || null,
        gstin: gstin || null,
        city: form.city.trim() || null,
      })
      .select(SUPPLIER_SELECT)
      .single()
    setSaving(false)

    if (err) {
      setError(friendlyError(err))
      return
    }

    setSuppliers((prev) =>
      [...prev, data].sort((a, b) => a.name.localeCompare(b.name)),
    )
    setForm(EMPTY_FORM)
    setNotice(`Supplier "${data.name}" added.`)
  }

  return (
    <section className="bg-transparent">
      <form onSubmit={handleSubmit} className="border-b border-white/60 px-6 py-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <label htmlFor="sp-name" className={labelClass}>
              Supplier name <span className="text-red-500">*</span>
            </label>
            <input
              id="sp-name"
              type="text"
              value={form.name}
              onChange={(e) => updateField('name', e.target.value)}
              placeholder="Sunrise Feeds Pvt Ltd"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="sp-gstin" className={labelClass}>
              GSTIN
            </label>
            <input
              id="sp-gstin"
              type="text"
              value={form.gstin}
              onChange={(e) => updateField('gstin', e.target.value.toUpperCase())}
              placeholder="21AAACS1234A1ZP"
              maxLength={15}
              className={`${inputClass} font-mono uppercase placeholder:font-sans`}
            />
            <p className="mt-1 text-xs text-slate-400">
              15 characters. Validated for shape, not against the GST portal.
            </p>
          </div>

          <div>
            <label htmlFor="sp-person" className={labelClass}>
              Contact person
            </label>
            <input
              id="sp-person"
              type="text"
              value={form.contact_person}
              onChange={(e) => updateField('contact_person', e.target.value)}
              placeholder="A. Mohanty"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="sp-phone" className={labelClass}>
              Contact number
            </label>
            <input
              id="sp-phone"
              type="tel"
              inputMode="tel"
              value={form.contact_number}
              onChange={(e) => updateField('contact_number', e.target.value)}
              placeholder="9876543210"
              className={`${inputClass} font-mono placeholder:font-sans`}
            />
          </div>

          <div>
            <label htmlFor="sp-city" className={labelClass}>
              City
            </label>
            <input
              id="sp-city"
              type="text"
              value={form.city}
              onChange={(e) => updateField('city', e.target.value)}
              placeholder="Bhubaneswar"
              className={inputClass}
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-[#1c4670] px-4 py-2 text-sm font-medium text-white transition
                       hover:bg-[#2c4f73] focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/40
                       disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Add supplier'}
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
        {loading && <p className="text-sm text-slate-500">Loading suppliers…</p>}

        {!loading && suppliers.length === 0 && !error && (
          <div className="rounded-lg bg-white/40 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-700">No suppliers yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Add your first supplier above. If you expected rows, confirm
              migration 0008 has been run.
            </p>
          </div>
        )}

        {!loading && suppliers.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-4 font-medium">Supplier</th>
                  <th className="pb-2 pr-4 font-medium">GSTIN</th>
                  <th className="pb-2 pr-4 font-medium">Contact</th>
                  <th className="pb-2 pr-4 font-medium">City</th>
                  <th className="pb-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {suppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-white/40">
                    <td className="py-2.5 pr-4 font-medium text-slate-900">
                      {s.name}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-600">
                      {s.gstin || '—'}
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-slate-600">
                      {s.contact_person || '—'}
                      {s.contact_number && (
                        <div className="font-mono text-slate-400">
                          {s.contact_number}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600">{s.city || '—'}</td>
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
                {suppliers.length} supplier{suppliers.length === 1 ? '' : 's'}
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
