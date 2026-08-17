import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { friendlyError, inputClass, labelClass } from '../lib/formatErrors'

const EMPTY_FORM = {
  placement_id: '',
  delivery_number: '',
  delivery_date: new Date().toISOString().slice(0, 10),
  customer_name: '',
  truck_number: '',
  driver_name: '',
  empty_weight_kg: '',
  loaded_weight_kg: '',
  number_of_birds: '',
  rate_per_kg: '',
}

const DELIVERY_SELECT = `
  id, delivery_number, delivery_date, customer_name, truck_number, driver_name,
  empty_weight_kg, loaded_weight_kg, net_weight_kg, number_of_birds,
  avg_weight_kg, rate_per_kg, total_amount, created_at,
  placement_id,
  placements ( id, code, status, farmers ( code, name ), sheds ( code, name ) )
`

function formatINR(paise) {
  return (paise / 100).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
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

export default function SalesLiftingManager() {
  const [form, setForm] = useState(EMPTY_FORM)
  const [placements, setPlacements] = useState([])
  const [deliveries, setDeliveries] = useState([])
  const [recon, setRecon] = useState([])

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Close-flock modal
  const [closing, setClosing] = useState(null)
  const [closeDate, setCloseDate] = useState('')
  const [closeForce, setCloseForce] = useState(false)
  const [closeError, setCloseError] = useState('')
  const [closeBusy, setCloseBusy] = useState(false)

  const fetchAll = useCallback(async () => {
    const [placementRes, deliveryRes, reconRes] = await Promise.all([
      supabase
        .from('placements')
        .select(
          'id, code, status, birds_placed, placed_on, farmers ( code, name ), sheds ( code, name )',
        )
        .in('status', ['placed', 'lifted'])
        .order('code', { ascending: true }),
      supabase
        .from('sales_deliveries')
        .select(DELIVERY_SELECT)
        .order('delivery_date', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from('placement_bird_reconciliation')
        .select(
          'placement_id, placement_code, placement_status, birds_placed, total_mortality, birds_delivered, birds_unaccounted, liveability_pct, total_live_weight_kg, total_revenue, avg_lifted_weight_kg',
        ),
    ])
    return { placementRes, deliveryRes, reconRes }
  }, [])

  const loadAll = useCallback(async () => {
    setLoading(true)
    const { placementRes, deliveryRes, reconRes } = await fetchAll()
    if (!placementRes.error) setPlacements(placementRes.data ?? [])
    if (deliveryRes.error) setError(friendlyError(deliveryRes.error))
    else setDeliveries(deliveryRes.data ?? [])
    if (!reconRes.error) setRecon(reconRes.data ?? [])
    setLoading(false)
  }, [fetchAll])

  useEffect(() => {
    let ignore = false
    ;(async () => {
      const { placementRes, deliveryRes, reconRes } = await fetchAll()
      if (ignore) return
      if (!placementRes.error) setPlacements(placementRes.data ?? [])
      if (deliveryRes.error) setError(friendlyError(deliveryRes.error))
      else setDeliveries(deliveryRes.data ?? [])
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

  const selectedRecon = recon.find((r) => r.placement_id === form.placement_id) ?? null

  // ---- LIVE WEIGHBRIDGE MATHS -------------------------------------------
  // Mirrors the generated columns in migration 0010 exactly:
  //   net    = loaded - empty
  //   avg    = net / birds
  //   amount = net * rate
  // Money is computed in integer paise to avoid float drift.
  const calc = useMemo(() => {
    const empty = Number(form.empty_weight_kg)
    const loaded = Number(form.loaded_weight_kg)
    const birds = Number(form.number_of_birds)
    const rate = Number(form.rate_per_kg)

    const hasWeights = Number.isFinite(empty) && Number.isFinite(loaded)
    const net = hasWeights ? loaded - empty : null
    const netValid = net != null && net > 0

    const avg =
      netValid && Number.isFinite(birds) && birds > 0 ? net / birds : null
    const amountPaise =
      netValid && Number.isFinite(rate) && rate >= 0
        ? Math.round(net * rate * 100)
        : null

    return { empty, loaded, birds, rate, net, netValid, avg, amountPaise }
  }, [form])

  // Birds still in the shed for this flock.
  const birdsAvailable = useMemo(() => {
    if (!selectedRecon) return null
    return (
      Number(selectedRecon.birds_placed ?? 0) -
      Number(selectedRecon.total_mortality ?? 0) -
      Number(selectedRecon.birds_delivered ?? 0)
    )
  }, [selectedRecon])

  const exceedsAvailable =
    birdsAvailable != null &&
    Number.isFinite(calc.birds) &&
    calc.birds > birdsAvailable

  // Same plausibility band the DB enforces.
  const implausibleAvg =
    calc.avg != null && (calc.avg < 0.2 || calc.avg > 8)

  const weightsInverted =
    Number.isFinite(calc.empty) &&
    Number.isFinite(calc.loaded) &&
    calc.loaded <= calc.empty &&
    String(form.loaded_weight_kg).trim() !== ''

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setNotice('')

    if (!form.placement_id) return setError('Select a placement.')
    if (!form.delivery_number.trim()) return setError('Delivery number is required.')
    if (!form.customer_name.trim()) return setError('Customer name is required.')
    if (!form.delivery_date) return setError('Delivery date is required.')
    if (form.delivery_date > new Date().toISOString().slice(0, 10)) {
      return setError('Delivery date cannot be in the future.')
    }
    if (!Number.isFinite(calc.empty) || calc.empty < 0) {
      return setError('Enter the empty truck weight.')
    }
    if (!Number.isFinite(calc.loaded) || calc.loaded <= calc.empty) {
      return setError('Loaded weight must be greater than the empty weight.')
    }
    if (!Number.isInteger(calc.birds) || calc.birds <= 0) {
      return setError('Enter the number of birds.')
    }
    if (exceedsAvailable) {
      return setError(
        `Only ${birdsAvailable?.toLocaleString('en-IN')} birds remain in this flock.`,
      )
    }
    if (implausibleAvg) {
      return setError(
        `Average bird weight of ${calc.avg?.toFixed(3)} kg is implausible. Check the weights and bird count.`,
      )
    }
    if (!Number.isFinite(calc.rate) || calc.rate < 0) {
      return setError('Enter a valid rate per kg.')
    }

    setSaving(true)
    // net_weight_kg / avg_weight_kg / total_amount are GENERATED columns —
    // sending them would be rejected. The DB recomputes from the readings.
    const { data, error: err } = await supabase
      .from('sales_deliveries')
      .insert({
        placement_id: form.placement_id,
        delivery_number: form.delivery_number.trim().toUpperCase(),
        delivery_date: form.delivery_date,
        customer_name: form.customer_name.trim(),
        truck_number: form.truck_number.trim() || null,
        driver_name: form.driver_name.trim() || null,
        empty_weight_kg: calc.empty,
        loaded_weight_kg: calc.loaded,
        number_of_birds: calc.birds,
        rate_per_kg: calc.rate,
      })
      .select(DELIVERY_SELECT)
      .single()
    setSaving(false)

    if (err) {
      setError(friendlyError(err))
      return
    }

    setDeliveries((prev) => [data, ...prev])
    setForm({
      ...EMPTY_FORM,
      placement_id: form.placement_id,
      customer_name: form.customer_name,
      rate_per_kg: form.rate_per_kg,
    })
    setNotice(
      `${data.delivery_number} recorded — ${Number(data.net_weight_kg).toLocaleString('en-IN')} kg, ${formatINR(Math.round(Number(data.total_amount) * 100))}.`,
    )
    loadAll()
  }

  function openClose(placement) {
    setClosing(placement)
    setCloseError('')
    setCloseForce(false)
    setCloseDate(new Date().toISOString().slice(0, 10))
  }

  async function applyClose() {
    if (!closing) return
    setCloseBusy(true)
    const { error: err } = await supabase.rpc('complete_lifting', {
      p_placement_id: closing.placement_id ?? closing.id,
      p_lifted_on: closeDate || null,
      p_force: closeForce,
    })
    setCloseBusy(false)
    if (err) {
      setCloseError(friendlyError(err))
      return
    }
    setNotice(`${closing.placement_code ?? closing.code} marked as Lifted.`)
    setClosing(null)
    loadAll()
  }

  // Flocks with at least one delivery that are not yet closed.
  const openFlocks = useMemo(
    () =>
      recon.filter(
        (r) => r.placement_status === 'placed' && Number(r.birds_delivered) > 0,
      ),
    [recon],
  )

  const noPlacements = !loading && placements.length === 0

  return (
    <section className="bg-transparent">
      {noPlacements && (
        <div className="border-b border-white/60 px-6 py-5">
          <div className="rounded-lg bg-amber-50 px-4 py-3">
            <p className="text-sm font-medium text-amber-900">No flocks to lift</p>
            <p className="mt-0.5 text-xs text-amber-800">
              Birds are lifted from a flock in <strong>Placed</strong> status.
            </p>
          </div>
        </div>
      )}

      {/* Flocks awaiting closure */}
      {openFlocks.length > 0 && (
        <div className="border-b border-white/60 px-6 py-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Lifting in progress
          </p>
          <div className="flex flex-wrap gap-2">
            {openFlocks.map((r) => (
              <div
                key={r.placement_id}
                className="flex items-center gap-3 rounded-lg border border-white/70 px-3 py-2"
              >
                <div>
                  <p className="font-mono text-xs text-slate-900">
                    {r.placement_code}
                  </p>
                  <p className="text-xs text-slate-500">
                    {Number(r.birds_delivered).toLocaleString('en-IN')} lifted ·{' '}
                    <span
                      className={
                        Number(r.birds_unaccounted) > 10
                          ? 'font-medium text-amber-700'
                          : 'text-slate-500'
                      }
                    >
                      {Number(r.birds_unaccounted).toLocaleString('en-IN')} remaining
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openClose(r)}
                  className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs
                             font-medium text-amber-800 transition hover:bg-amber-100"
                >
                  Complete lifting
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="border-b border-white/60 px-6 py-5">
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Weighbridge ticket
        </h3>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <label htmlFor="sl-placement" className={labelClass}>
              Placement <span className="text-red-500">*</span>
            </label>
            <select
              id="sl-placement"
              value={form.placement_id}
              onChange={(e) => updateField('placement_id', e.target.value)}
              disabled={noPlacements}
              className={inputClass}
            >
              <option value="">Select a flock…</option>
              {placements.map((p) => (
                <option key={p.id} value={p.id} disabled={p.status === 'lifted'}>
                  {p.farmers?.name} — {p.sheds?.name} ({p.code})
                  {p.status === 'lifted' ? '  ●  already lifted' : ''}
                </option>
              ))}
            </select>
            {selectedRecon && (
              <p className="mt-1 text-xs text-slate-400">
                {Number(selectedRecon.birds_placed).toLocaleString('en-IN')} placed ·{' '}
                {Number(selectedRecon.total_mortality).toLocaleString('en-IN')} dead ·{' '}
                {Number(selectedRecon.birds_delivered).toLocaleString('en-IN')} lifted ·{' '}
                <strong className="text-slate-600">
                  {birdsAvailable?.toLocaleString('en-IN')} available
                </strong>
              </p>
            )}
          </div>

          <div>
            <label htmlFor="sl-number" className={labelClass}>
              Delivery number <span className="text-red-500">*</span>
            </label>
            <input
              id="sl-number"
              type="text"
              value={form.delivery_number}
              onChange={(e) =>
                updateField('delivery_number', e.target.value.toUpperCase())
              }
              placeholder="SD-2026-0001"
              maxLength={40}
              disabled={noPlacements}
              className={`${inputClass} font-mono uppercase placeholder:font-sans placeholder:normal-case`}
            />
          </div>

          <div>
            <label htmlFor="sl-customer" className={labelClass}>
              Customer <span className="text-red-500">*</span>
            </label>
            <input
              id="sl-customer"
              type="text"
              value={form.customer_name}
              onChange={(e) => updateField('customer_name', e.target.value)}
              placeholder="Metro Chicken Traders"
              list="sl-customers"
              disabled={noPlacements}
              className={inputClass}
            />
            <datalist id="sl-customers">
              {[...new Set(deliveries.map((d) => d.customer_name))].map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </div>

          <div>
            <label htmlFor="sl-date" className={labelClass}>
              Delivery date <span className="text-red-500">*</span>
            </label>
            <input
              id="sl-date"
              type="date"
              value={form.delivery_date}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => updateField('delivery_date', e.target.value)}
              disabled={noPlacements}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="sl-truck" className={labelClass}>
              Truck number
            </label>
            <input
              id="sl-truck"
              type="text"
              value={form.truck_number}
              onChange={(e) =>
                updateField('truck_number', e.target.value.toUpperCase())
              }
              placeholder="OD02TR5566"
              disabled={noPlacements}
              className={`${inputClass} font-mono uppercase placeholder:font-sans placeholder:normal-case`}
            />
          </div>
        </div>

        {/* ---- weighbridge readings ---- */}
        <div className="mt-5 rounded-xl border border-white/70 bg-white/40 p-4">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Weighbridge readings
          </p>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="sl-empty" className={labelClass}>
                Empty weight (kg) <span className="text-red-500">*</span>
              </label>
              <input
                id="sl-empty"
                type="number"
                min="0"
                step="0.001"
                value={form.empty_weight_kg}
                onChange={(e) => updateField('empty_weight_kg', e.target.value)}
                placeholder="4820.500"
                disabled={noPlacements}
                className={`${inputClass} bg-white text-right font-mono placeholder:font-sans`}
              />
            </div>

            <div>
              <label htmlFor="sl-loaded" className={labelClass}>
                Loaded weight (kg) <span className="text-red-500">*</span>
              </label>
              <input
                id="sl-loaded"
                type="number"
                min="0"
                step="0.001"
                value={form.loaded_weight_kg}
                onChange={(e) => updateField('loaded_weight_kg', e.target.value)}
                placeholder="11240.750"
                disabled={noPlacements}
                className={`${inputClass} bg-white text-right font-mono placeholder:font-sans ${weightsInverted ? 'border-red-400' : ''}`}
              />
              {weightsInverted && (
                <p className="mt-1 text-xs font-medium text-red-600">
                  Must exceed empty weight
                </p>
              )}
            </div>

            <div>
              <label htmlFor="sl-birds" className={labelClass}>
                Number of birds <span className="text-red-500">*</span>
              </label>
              <input
                id="sl-birds"
                type="number"
                min="1"
                step="1"
                value={form.number_of_birds}
                onChange={(e) => updateField('number_of_birds', e.target.value)}
                placeholder="3200"
                disabled={noPlacements}
                className={`${inputClass} bg-white text-right font-mono placeholder:font-sans ${exceedsAvailable ? 'border-red-400' : ''}`}
              />
              {exceedsAvailable && (
                <p className="mt-1 text-xs font-medium text-red-600">
                  Only {birdsAvailable?.toLocaleString('en-IN')} remain
                </p>
              )}
            </div>

            <div>
              <label htmlFor="sl-rate" className={labelClass}>
                Rate per kg (₹) <span className="text-red-500">*</span>
              </label>
              <input
                id="sl-rate"
                type="number"
                min="0"
                step="0.0001"
                value={form.rate_per_kg}
                onChange={(e) => updateField('rate_per_kg', e.target.value)}
                placeholder="112.50"
                disabled={noPlacements}
                className={`${inputClass} bg-white text-right font-mono placeholder:font-sans`}
              />
            </div>
          </div>

          {/* ---- live derived values ---- */}
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200">
              <p className="text-xs text-slate-500">Net weight</p>
              <p className="font-mono text-lg font-bold text-slate-900">
                {calc.netValid
                  ? `${calc.net.toLocaleString('en-IN', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg`
                  : '—'}
              </p>
              <p className="text-xs text-slate-400">loaded − empty</p>
            </div>

            <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200">
              <p className="text-xs text-slate-500">Average bird weight</p>
              <p
                className={`font-mono text-lg font-bold ${implausibleAvg ? 'text-red-600' : 'text-slate-900'}`}
              >
                {calc.avg != null ? `${calc.avg.toFixed(3)} kg` : '—'}
              </p>
              <p
                className={`text-xs ${implausibleAvg ? 'font-medium text-red-600' : 'text-slate-400'}`}
              >
                {implausibleAvg ? 'Implausible — check inputs' : 'net ÷ birds'}
              </p>
            </div>

            <div className="rounded-lg bg-emerald-50 px-3 py-2 ring-1 ring-emerald-200">
              <p className="text-xs text-emerald-700">Total amount</p>
              <p className="font-mono text-lg font-bold text-emerald-900">
                {calc.amountPaise != null ? formatINR(calc.amountPaise) : '—'}
              </p>
              <p className="text-xs text-emerald-600">net × rate</p>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={
              saving ||
              noPlacements ||
              exceedsAvailable ||
              implausibleAvg ||
              weightsInverted
            }
            className="rounded-lg bg-[#1c4670] px-4 py-2 text-sm font-medium text-white transition
                       hover:bg-[#2c4f73] focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/40
                       disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Record delivery'}
          </button>
          <span className="text-xs text-slate-400">
            Records one truck. The flock stays open for further loads.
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

      {/* ---- deliveries ---- */}
      <div className="px-6 py-5">
        {loading && <p className="text-sm text-slate-500">Loading deliveries…</p>}

        {!loading && deliveries.length === 0 && !error && (
          <div className="rounded-lg bg-white/40 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-700">No deliveries yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Record the first weighbridge ticket above. If you expected rows,
              confirm migration 0010 has been run.
            </p>
          </div>
        )}

        {!loading && deliveries.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-4 font-medium">Delivery #</th>
                  <th className="pb-2 pr-4 font-medium">Flock</th>
                  <th className="pb-2 pr-4 font-medium">Customer</th>
                  <th className="pb-2 pr-4 text-right font-medium">Birds</th>
                  <th className="pb-2 pr-4 text-right font-medium">Net kg</th>
                  <th className="pb-2 pr-4 text-right font-medium">Avg kg</th>
                  <th className="pb-2 pr-4 text-right font-medium">Rate</th>
                  <th className="pb-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {deliveries.map((d) => (
                  <tr key={d.id} className="hover:bg-white/40">
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-900">
                      {d.delivery_number}
                      <div className="text-slate-400">{fmtDate(d.delivery_date)}</div>
                    </td>
                    <td className="py-2.5 pr-4 text-xs">
                      <div className="font-medium text-slate-900">
                        {d.placements?.farmers?.name}
                      </div>
                      <div className="text-slate-400">
                        {d.placements?.sheds?.code} · {d.placements?.code}
                      </div>
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-slate-600">
                      {d.customer_name}
                      {d.truck_number && (
                        <div className="font-mono text-slate-400">
                          {d.truck_number}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-900">
                      {Number(d.number_of_birds).toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-900">
                      {Number(d.net_weight_kg).toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                      {Number(d.avg_weight_kg).toFixed(3)}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                      {Number(d.rate_per_kg).toLocaleString('en-IN', {
                        minimumFractionDigits: 2,
                      })}
                    </td>
                    <td className="py-2.5 text-right font-mono text-xs font-medium text-slate-900">
                      {formatINR(Math.round(Number(d.total_amount) * 100))}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300">
                  <td colSpan={3} className="pt-3 text-right text-xs font-medium text-slate-700">
                    Total
                  </td>
                  <td className="pt-3 text-right font-mono text-xs font-bold text-slate-900">
                    {deliveries
                      .reduce((s, d) => s + Number(d.number_of_birds), 0)
                      .toLocaleString('en-IN')}
                  </td>
                  <td className="pt-3 text-right font-mono text-xs font-bold text-slate-900">
                    {deliveries
                      .reduce((s, d) => s + Number(d.net_weight_kg), 0)
                      .toLocaleString('en-IN')}
                  </td>
                  <td colSpan={2} />
                  <td className="pt-3 text-right font-mono text-sm font-bold text-slate-900">
                    {formatINR(
                      deliveries.reduce(
                        (s, d) => s + Math.round(Number(d.total_amount) * 100),
                        0,
                      ),
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>

            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs text-slate-400">
                {deliveries.length} deliver{deliveries.length === 1 ? 'y' : 'ies'}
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

      {/* ---- complete lifting modal ---- */}
      {closing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-slate-900">
              Complete lifting
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {closing.placement_code}
            </p>

            <div className="mt-4 space-y-1 rounded-lg bg-white/40 px-3 py-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Birds placed</span>
                <span className="font-mono text-slate-900">
                  {Number(closing.birds_placed).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Mortality</span>
                <span className="font-mono text-slate-900">
                  {Number(closing.total_mortality).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Delivered</span>
                <span className="font-mono text-slate-900">
                  {Number(closing.birds_delivered).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between border-t border-white/70 pt-1">
                <span className="font-medium text-slate-700">Unaccounted</span>
                <span
                  className={`font-mono font-bold ${Number(closing.birds_unaccounted) > 10 ? 'text-amber-700' : 'text-emerald-700'}`}
                >
                  {Number(closing.birds_unaccounted).toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            {Number(closing.birds_unaccounted) > 10 && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                <p className="text-xs font-medium text-amber-900">
                  Birds still unaccounted for
                </p>
                <p className="mt-0.5 text-xs text-amber-800">
                  Record the remaining deliveries or mortality first. Closing
                  now writes off {Number(closing.birds_unaccounted).toLocaleString('en-IN')}{' '}
                  birds against the farmer&apos;s settlement.
                </p>
                <label className="mt-2 flex items-center gap-2 text-xs text-amber-900">
                  <input
                    type="checkbox"
                    checked={closeForce}
                    onChange={(e) => setCloseForce(e.target.checked)}
                  />
                  Close anyway — the shortfall is confirmed
                </label>
              </div>
            )}

            <div className="mt-4">
              <label htmlFor="cl-date" className={labelClass}>
                Lift completed on
              </label>
              <input
                id="cl-date"
                type="date"
                value={closeDate}
                onChange={(e) => setCloseDate(e.target.value)}
                className={inputClass}
              />
            </div>

            {closeError && (
              <p className="mt-3 text-sm font-medium text-red-600" role="alert">
                {closeError}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClosing(null)}
                className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applyClose}
                disabled={closeBusy}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white transition
                           hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {closeBusy ? 'Closing…' : 'Mark as Lifted'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
