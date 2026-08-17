import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { friendlyError, inputClass, labelClass } from '../lib/formatErrors'

function formatINR(paise) {
  return (paise / 100).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function toPaise(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.round(n * 100)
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

function Stat({ label, value, sub, tone = 'slate', mono = true }) {
  const tones = {
    slate: 'bg-white ring-slate-200 text-slate-900',
    emerald: 'bg-emerald-50 ring-emerald-200 text-emerald-900',
    amber: 'bg-amber-50 ring-amber-200 text-amber-900',
    red: 'bg-red-50 ring-red-200 text-red-900',
  }
  return (
    <div className={`rounded-lg px-3 py-2 ring-1 ${tones[tone]}`}>
      <p className="text-xs opacity-70">{label}</p>
      <p className={`text-lg font-bold ${mono ? 'font-mono' : ''}`}>{value}</p>
      {sub && <p className="text-xs opacity-60">{sub}</p>}
    </div>
  )
}

export default function GCSettlementManager() {
  const [placements, setPlacements] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [calc, setCalc] = useState(null)
  const [register, setRegister] = useState([])

  const [incentive, setIncentive] = useState('')
  const [penalty, setPenalty] = useState('')
  const [remarks, setRemarks] = useState('')
  const [settlementNumber, setSettlementNumber] = useState('')
  const [approvedBy, setApprovedBy] = useState('')
  const [allowNoTier, setAllowNoTier] = useState(false)

  const [loading, setLoading] = useState(true)
  const [calcLoading, setCalcLoading] = useState(false)
  const [approving, setApproving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const fetchLists = useCallback(async () => {
    const [placementRes, registerRes] = await Promise.all([
      supabase
        .from('placements')
        .select(
          'id, code, status, birds_placed, lifted_on, gc_scheme_id, farmers ( code, name ), sheds ( code, name ), gc_schemes ( id, name, based_on )',
        )
        .eq('status', 'lifted')
        .order('code', { ascending: true }),
      supabase
        .from('gc_settlement_register')
        .select(
          'settlement_id, settlement_number, settlement_date, status, placement_code, farmer_name, shed_code, scheme_name, based_on, birds_placed, birds_delivered, liveability_pct, total_sold_weight_kg, actual_fcr, production_cost_per_kg, applied_gc_rate, gross_farmer_payment, incentive_amount, penalty_amount, net_farmer_payable, approved_by',
        )
        .order('settlement_date', { ascending: false }),
    ])
    return { placementRes, registerRes }
  }, [])

  const loadAll = useCallback(async () => {
    setLoading(true)
    const { placementRes, registerRes } = await fetchLists()
    if (placementRes.error) setError(friendlyError(placementRes.error))
    else setPlacements(placementRes.data ?? [])
    if (!registerRes.error) setRegister(registerRes.data ?? [])
    setLoading(false)
  }, [fetchLists])

  useEffect(() => {
    let ignore = false
    ;(async () => {
      const { placementRes, registerRes } = await fetchLists()
      if (ignore) return
      if (placementRes.error) setError(friendlyError(placementRes.error))
      else setPlacements(placementRes.data ?? [])
      if (!registerRes.error) setRegister(registerRes.data ?? [])
      setLoading(false)
    })()
    return () => {
      ignore = true
    }
  }, [fetchLists])

  // The maths is NOT recomputed in JS. calculate_gc_settlement() is the single
  // source of truth, and the approve RPC re-runs it server-side — so what is
  // shown here is exactly what will be stored.
  const loadCalculation = useCallback(async (placementId) => {
    if (!placementId) {
      setCalc(null)
      return
    }
    setCalcLoading(true)
    setError('')
    const { data, error: err } = await supabase.rpc('calculate_gc_settlement', {
      p_placement_id: placementId,
    })
    setCalcLoading(false)
    if (err) {
      setError(friendlyError(err))
      setCalc(null)
      return
    }
    setCalc(Array.isArray(data) ? (data[0] ?? null) : data)
  }, [])

  useEffect(() => {
    loadCalculation(selectedId)
    setAllowNoTier(false)
  }, [selectedId, loadCalculation])

  const netPaise = useMemo(() => {
    if (!calc) return 0
    return (
      toPaise(calc.gross_farmer_payment) + toPaise(incentive) - toPaise(penalty)
    )
  }, [calc, incentive, penalty])

  const basisLabel = calc?.based_on === 'fcr' ? 'FCR' : 'Production cost/kg'
  const achieved =
    calc?.based_on === 'fcr' ? calc?.actual_fcr : calc?.production_cost_per_kg

  const noScheme = calc && !calc.scheme_id
  const noTier = calc && calc.scheme_id && calc.applied_gc_rate == null
  const noFeed = calc && Number(calc.feed_issued_kg ?? 0) <= 0

  async function handleApprove() {
    setError('')
    setNotice('')
    if (!selectedId || !calc) return

    if (Number(incentive || 0) < 0 || Number(penalty || 0) < 0) {
      setError('Incentive and penalty cannot be negative.')
      return
    }

    setApproving(true)
    // Only adjustments and metadata are sent. Every computed figure is
    // re-derived by the database — client numbers are never trusted for money.
    const { error: err } = await supabase.rpc('approve_gc_settlement', {
      p_placement_id: selectedId,
      p_settlement_number: settlementNumber.trim() || null,
      p_incentive: Number(incentive || 0),
      p_penalty: Number(penalty || 0),
      p_remarks: remarks.trim() || null,
      p_approved_by: approvedBy.trim() || null,
      p_allow_no_tier: allowNoTier,
    })
    setApproving(false)

    if (err) {
      setError(friendlyError(err))
      return
    }

    setNotice(
      `Settlement approved — ${formatINR(netPaise)} payable to ${calc.farmer_name}.`,
    )
    setSelectedId('')
    setCalc(null)
    setIncentive('')
    setPenalty('')
    setRemarks('')
    setSettlementNumber('')
    loadAll()
  }

  const noLifted = !loading && placements.length === 0

  return (
    <section className="bg-transparent">
      {noLifted && (
        <div className="border-b border-white/60 px-6 py-5">
          <div className="rounded-lg bg-amber-50 px-4 py-3">
            <p className="text-sm font-medium text-amber-900">
              No flocks awaiting settlement
            </p>
            <p className="mt-0.5 text-xs text-amber-800">
              A flock must be in <strong>Lifted</strong> status. Complete lifting
              on the Sales Lifting tab first.
            </p>
          </div>
        </div>
      )}

      {/* ---------- selector ---------- */}
      <div className="border-b border-white/60 px-6 py-5">
        <label htmlFor="gc-placement" className={labelClass}>
          Placement to settle <span className="text-red-500">*</span>
        </label>
        <select
          id="gc-placement"
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
          disabled={noLifted}
          className={`${inputClass} max-w-2xl`}
        >
          <option value="">Select a lifted flock…</option>
          {placements.map((p) => (
            <option key={p.id} value={p.id}>
              {p.farmers?.name} — {p.sheds?.name} ({p.code})
              {p.gc_schemes ? ` · ${p.gc_schemes.name}` : '  ●  NO SCHEME'}
            </option>
          ))}
        </select>
        {calcLoading && (
          <p className="mt-2 text-sm text-slate-500">Calculating…</p>
        )}
      </div>

      {/* ---------- calculation ---------- */}
      {calc && (
        <>
          {noScheme && (
            <div className="border-b border-white/60 px-6 py-4">
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3">
                <p className="text-sm font-medium text-red-900">
                  No GC scheme linked
                </p>
                <p className="mt-0.5 text-xs text-red-800">
                  This placement has no contract scheme, so no payout rate can be
                  determined. Assign one before settling.
                </p>
              </div>
            </div>
          )}

          {noFeed && !noScheme && (
            <div className="border-b border-white/60 px-6 py-4">
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3">
                <p className="text-sm font-medium text-red-900">
                  No feed issued to this flock
                </p>
                <p className="mt-0.5 text-xs text-red-800">
                  FCR cannot be computed without feed data. Record the farm
                  transfers before settling — settling now would misprice the
                  payout.
                </p>
              </div>
            </div>
          )}

          {/* performance */}
          <div className="border-b border-white/60 px-6 py-5">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Flock performance
            </h3>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat
                label="Birds placed"
                value={Number(calc.birds_placed ?? 0).toLocaleString('en-IN')}
              />
              <Stat
                label="Mortality"
                value={Number(calc.total_mortality ?? 0).toLocaleString('en-IN')}
                sub={`${calc.liveability_pct ?? '—'}% liveability`}
              />
              <Stat
                label="Birds delivered"
                value={Number(calc.birds_delivered ?? 0).toLocaleString('en-IN')}
              />
              <Stat
                label="Sold weight"
                value={`${Number(calc.total_sold_weight_kg ?? 0).toLocaleString('en-IN')} kg`}
                sub={
                  calc.avg_lifted_weight_kg
                    ? `${Number(calc.avg_lifted_weight_kg).toFixed(3)} kg/bird`
                    : undefined
                }
              />
              <Stat
                label="Feed issued"
                value={`${Number(calc.feed_issued_kg ?? 0).toLocaleString('en-IN')} kg`}
              />
              <Stat
                label="Actual FCR"
                value={calc.actual_fcr != null ? Number(calc.actual_fcr).toFixed(4) : '—'}
                sub="feed issued ÷ sold weight"
                tone={calc.actual_fcr == null ? 'red' : 'slate'}
              />
              <Stat
                label="Production cost/kg"
                value={
                  calc.production_cost_per_kg != null
                    ? `₹${Number(calc.production_cost_per_kg).toFixed(4)}`
                    : '—'
                }
              />
              <Stat
                label="Sale revenue"
                value={formatINR(toPaise(calc.sale_revenue))}
                sub="company side"
              />
            </div>
          </div>

          {/* cost build-up */}
          <div className="border-b border-white/60 px-6 py-5">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Production cost — at contract rates
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full max-w-2xl text-left text-sm">
                <tbody className="divide-y divide-white/60">
                  <tr>
                    <td className="py-2 text-slate-600">Chicks</td>
                    <td className="py-2 text-right font-mono text-xs text-slate-500">
                      {Number(calc.birds_placed ?? 0).toLocaleString('en-IN')} ×{' '}
                      ₹{Number(calc.std_chick_cost ?? 0).toFixed(2)}
                    </td>
                    <td className="py-2 text-right font-mono text-slate-900">
                      {formatINR(toPaise(calc.chick_cost))}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 text-slate-600">Feed</td>
                    <td className="py-2 text-right font-mono text-xs text-slate-500">
                      {Number(calc.feed_issued_kg ?? 0).toLocaleString('en-IN')} kg ×{' '}
                      ₹{Number(calc.std_feed_cost ?? 0).toFixed(2)}
                    </td>
                    <td className="py-2 text-right font-mono text-slate-900">
                      {formatINR(toPaise(calc.feed_cost))}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 text-slate-600">Medicine &amp; vaccine</td>
                    <td className="py-2 text-right font-mono text-xs text-slate-500">
                      at actual cost
                    </td>
                    <td className="py-2 text-right font-mono text-slate-900">
                      {formatINR(toPaise(calc.medicine_cost))}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 text-slate-600">Admin</td>
                    <td className="py-2 text-right font-mono text-xs text-slate-500">
                      {Number(calc.total_sold_weight_kg ?? 0).toLocaleString('en-IN')} kg
                      × ₹{Number(calc.admin_cost_rate_per_kg ?? 0).toFixed(2)}
                    </td>
                    <td className="py-2 text-right font-mono text-slate-900">
                      {formatINR(toPaise(calc.admin_cost))}
                    </td>
                  </tr>
                  <tr className="border-t-2 border-slate-300">
                    <td className="py-2 font-medium text-slate-900">
                      Total production cost
                    </td>
                    <td />
                    <td className="py-2 text-right font-mono font-bold text-slate-900">
                      {formatINR(toPaise(calc.total_production_cost))}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* payout */}
          <div className="border-b border-white/60 px-6 py-5">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Growing charge
            </h3>

            <div className="mb-3 rounded-lg bg-white/40 px-4 py-3 text-sm">
              <span className="text-slate-600">
                Scheme <strong>{calc.scheme_name ?? '—'}</strong> matched on{' '}
                {basisLabel} of{' '}
                <strong>
                  {achieved != null ? Number(achieved).toFixed(4) : '—'}
                </strong>
              </span>
              {calc.matched_target != null ? (
                <span className="text-slate-600">
                  {' '}
                  → tier ≤ {Number(calc.matched_target)} pays{' '}
                  <strong>₹{Number(calc.applied_gc_rate).toFixed(2)}/kg</strong>
                </span>
              ) : (
                <span className="font-medium text-amber-700">
                  {' '}
                  → no matching tier
                </span>
              )}
            </div>

            {noTier && !noFeed && (
              <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
                <p className="text-sm font-medium text-amber-900">
                  Performance is outside every slab
                </p>
                <p className="mt-0.5 text-xs text-amber-800">
                  The flock performed worse than the loosest tier, so no rate
                  applies. Approving now records a zero growing charge — use the
                  adjustment fields if a discretionary payment was agreed.
                </p>
                <label className="mt-2 flex items-center gap-2 text-xs text-amber-900">
                  <input
                    type="checkbox"
                    checked={allowNoTier}
                    onChange={(e) => setAllowNoTier(e.target.checked)}
                  />
                  Settle manually without a matched tier
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Stat
                label="Applied GC rate"
                value={
                  calc.applied_gc_rate != null
                    ? `₹${Number(calc.applied_gc_rate).toFixed(2)}/kg`
                    : '—'
                }
                tone={calc.applied_gc_rate != null ? 'slate' : 'amber'}
              />
              <Stat
                label="Sold weight"
                value={`${Number(calc.total_sold_weight_kg ?? 0).toLocaleString('en-IN')} kg`}
              />
              <Stat
                label="Gross growing charge"
                value={formatINR(toPaise(calc.gross_farmer_payment))}
                sub="sold weight × rate"
                tone="emerald"
              />
            </div>
          </div>

          {/* adjustments */}
          <div className="border-b border-white/60 px-6 py-5">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Manual adjustments
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="gc-incentive" className={labelClass}>
                  Incentive (₹)
                </label>
                <input
                  id="gc-incentive"
                  type="number"
                  min="0"
                  step="0.01"
                  value={incentive}
                  onChange={(e) => setIncentive(e.target.value)}
                  placeholder="0.00"
                  className={`${inputClass} font-mono placeholder:font-sans`}
                />
              </div>
              <div>
                <label htmlFor="gc-penalty" className={labelClass}>
                  Penalty (₹)
                </label>
                <input
                  id="gc-penalty"
                  type="number"
                  min="0"
                  step="0.01"
                  value={penalty}
                  onChange={(e) => setPenalty(e.target.value)}
                  placeholder="0.00"
                  className={`${inputClass} font-mono placeholder:font-sans`}
                />
              </div>
              <div className="lg:col-span-2">
                <label htmlFor="gc-remarks" className={labelClass}>
                  Adjustment remarks
                </label>
                <input
                  id="gc-remarks"
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Bonus for low mortality; penalty for late lift"
                  className={inputClass}
                />
              </div>
              <div>
                <label htmlFor="gc-number" className={labelClass}>
                  Settlement number
                </label>
                <input
                  id="gc-number"
                  type="text"
                  value={settlementNumber}
                  onChange={(e) => setSettlementNumber(e.target.value.toUpperCase())}
                  placeholder="GCS-2026-0001"
                  className={`${inputClass} font-mono uppercase placeholder:font-sans placeholder:normal-case`}
                />
              </div>
              <div>
                <label htmlFor="gc-by" className={labelClass}>
                  Approved by
                </label>
                <input
                  id="gc-by"
                  type="text"
                  value={approvedBy}
                  onChange={(e) => setApprovedBy(e.target.value)}
                  placeholder="Central Accountant"
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          {/* net payable */}
          <div className="border-b border-white/60 bg-white/40 px-6 py-5">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-wide text-slate-500">
                  Net payable to farmer
                </p>
                <p className="font-mono text-3xl font-bold text-emerald-700">
                  {formatINR(netPaise)}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {formatINR(toPaise(calc.gross_farmer_payment))} gross
                  {Number(incentive || 0) > 0 &&
                    ` + ${formatINR(toPaise(incentive))} incentive`}
                  {Number(penalty || 0) > 0 &&
                    ` − ${formatINR(toPaise(penalty))} penalty`}
                </p>
              </div>

              <button
                type="button"
                onClick={handleApprove}
                disabled={
                  approving || noScheme || noFeed || (noTier && !allowNoTier)
                }
                className="rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-medium text-white transition
                           hover:bg-violet-700 focus:outline-none focus:ring-2 focus:ring-violet-500/40
                           disabled:cursor-not-allowed disabled:opacity-50"
              >
                {approving ? 'Approving…' : '🔒 Approve settlement'}
              </button>
            </div>

            <p className="mt-3 text-xs text-slate-500">
              Approving writes the settlement and moves the flock to{' '}
              <strong>Settled</strong>. Figures are recomputed server-side at
              that moment. Branch Office action — to be restricted to the admin
              role via RLS once auth is in place.
            </p>

            {error && (
              <p className="mt-3 text-sm font-medium text-red-600" role="alert">
                {error}
              </p>
            )}
            {notice && !error && (
              <p className="mt-3 text-sm font-medium text-emerald-600">{notice}</p>
            )}
          </div>
        </>
      )}

      {!calc && !calcLoading && (error || notice) && (
        <div className="border-b border-white/60 px-6 py-4">
          {error && (
            <p className="text-sm font-medium text-red-600" role="alert">
              {error}
            </p>
          )}
          {notice && !error && (
            <p className="text-sm font-medium text-emerald-600">{notice}</p>
          )}
        </div>
      )}

      {/* ---------- register ---------- */}
      <div className="px-6 py-5">
        <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
          Settlement register
        </h3>

        {loading && <p className="text-sm text-slate-500">Loading…</p>}

        {!loading && register.length === 0 && (
          <div className="rounded-lg bg-white/40 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-700">
              No settlements yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Approve your first settlement above. If you expected rows, confirm
              migration 0011 has been run.
            </p>
          </div>
        )}

        {!loading && register.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-4 font-medium">Settlement</th>
                  <th className="pb-2 pr-4 font-medium">Farmer / flock</th>
                  <th className="pb-2 pr-4 text-right font-medium">Sold kg</th>
                  <th className="pb-2 pr-4 text-right font-medium">FCR</th>
                  <th className="pb-2 pr-4 text-right font-medium">Rate</th>
                  <th className="pb-2 pr-4 text-right font-medium">Gross</th>
                  <th className="pb-2 pr-4 text-right font-medium">Adj.</th>
                  <th className="pb-2 text-right font-medium">Net payable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {register.map((r) => {
                  const adj =
                    toPaise(r.incentive_amount) - toPaise(r.penalty_amount)
                  return (
                    <tr key={r.settlement_id} className="hover:bg-white/40">
                      <td className="py-2.5 pr-4 font-mono text-xs text-slate-900">
                        {r.settlement_number ?? '—'}
                        <div className="text-slate-400">
                          {fmtDate(r.settlement_date)}
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 text-xs">
                        <div className="font-medium text-slate-900">
                          {r.farmer_name}
                        </div>
                        <div className="text-slate-400">
                          {r.shed_code} · {r.placement_code}
                        </div>
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                        {Number(r.total_sold_weight_kg).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                        {r.actual_fcr != null ? Number(r.actual_fcr).toFixed(3) : '—'}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                        {r.applied_gc_rate != null
                          ? `₹${Number(r.applied_gc_rate).toFixed(2)}`
                          : '—'}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                        {formatINR(toPaise(r.gross_farmer_payment))}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono text-xs">
                        <span
                          className={
                            adj > 0
                              ? 'text-emerald-600'
                              : adj < 0
                                ? 'text-red-600'
                                : 'text-slate-400'
                          }
                        >
                          {adj === 0 ? '—' : formatINR(adj)}
                        </span>
                      </td>
                      <td className="py-2.5 text-right font-mono text-xs font-bold text-slate-900">
                        {formatINR(toPaise(r.net_farmer_payable))}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300">
                  <td colSpan={7} className="pt-3 text-right text-xs font-medium text-slate-700">
                    Total settled
                  </td>
                  <td className="pt-3 text-right font-mono text-sm font-bold text-slate-900">
                    {formatINR(
                      register.reduce(
                        (s, r) => s + toPaise(r.net_farmer_payable),
                        0,
                      ),
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>

            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs text-slate-400">
                {register.length} settlement{register.length === 1 ? '' : 's'}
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
