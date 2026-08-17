import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { friendlyError, inputClass, labelClass } from '../lib/formatErrors'
import {
  TRANSFER_PURPOSES,
  allowedItemTypes,
  purposeMeta,
} from '../lib/transferPurposes'

const EMPTY_HEADER = {
  transfer_number: '',
  transfer_date: new Date().toISOString().slice(0, 10),
  placement_id: '',
  purpose: 'feed_supply',
  vehicle_number: '',
  issued_by: '',
  received_by: '',
}

function emptyLine() {
  return {
    key: `l${Math.random().toString(36).slice(2, 10)}`,
    item_id: '',
    quantity: '',
    transfer_rate: '',
  }
}

const TRANSFER_SELECT = `
  id, transfer_number, transfer_date, purpose, status,
  vehicle_number, issued_by, received_by, created_at,
  placement_id,
  placements ( id, code, birds_placed ),
  farmers ( id, code, name ),
  sheds ( id, code, name ),
  farm_transfer_lines (
    id, line_number, quantity, transfer_rate, total_value, unit_snapshot,
    catalog_items ( id, sku, name, item_type )
  )
`

function formatINR(paise) {
  return (paise / 100).toLocaleString('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

// Money in integer paise — floats drift (0.1 * 3 !== 0.3).
function lineValuePaise(qtyStr, rateStr) {
  const qty = Number(qtyStr)
  const rate = Number(rateStr)
  if (!Number.isFinite(qty) || !Number.isFinite(rate)) return 0
  if (qty <= 0 || rate < 0) return 0
  return Math.round(qty * rate * 100)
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

export default function FarmTransferManager() {
  const [header, setHeader] = useState(EMPTY_HEADER)
  const [lines, setLines] = useState([emptyLine()])
  const [stock, setStock] = useState([])
  const [placements, setPlacements] = useState([])
  const [transfers, setTransfers] = useState([])
  const [expanded, setExpanded] = useState(null)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const fetchAll = useCallback(async () => {
    const [stockRes, placementRes, transferRes] = await Promise.all([
      // stock_availability carries the live balance AND the moving average,
      // so one query drives both the availability badge and the rate default.
      supabase
        .from('stock_availability')
        .select('item_id, sku, item_name, item_type, base_unit, available_qty, moving_avg_cost')
        .order('sku', { ascending: true }),
      // Only flocks that are actually running can consume material.
      supabase
        .from('placements')
        .select(
          'id, code, status, birds_placed, placed_on, farmers ( code, name ), sheds ( code, name )',
        )
        .in('status', ['placed', 'shed_ready'])
        .order('code', { ascending: true }),
      supabase
        .from('farm_transfers')
        .select(TRANSFER_SELECT)
        .order('transfer_date', { ascending: false })
        .order('created_at', { ascending: false }),
    ])
    return { stockRes, placementRes, transferRes }
  }, [])

  const loadAll = useCallback(async () => {
    setLoading(true)
    const { stockRes, placementRes, transferRes } = await fetchAll()
    if (stockRes.error) setError(friendlyError(stockRes.error))
    else setStock(stockRes.data ?? [])
    if (!placementRes.error) setPlacements(placementRes.data ?? [])
    if (transferRes.error) setError(friendlyError(transferRes.error))
    else setTransfers(transferRes.data ?? [])
    setLoading(false)
  }, [fetchAll])

  useEffect(() => {
    let ignore = false
    ;(async () => {
      const { stockRes, placementRes, transferRes } = await fetchAll()
      if (ignore) return
      if (stockRes.error) setError(friendlyError(stockRes.error))
      else setStock(stockRes.data ?? [])
      if (!placementRes.error) setPlacements(placementRes.data ?? [])
      if (transferRes.error) setError(friendlyError(transferRes.error))
      else setTransfers(transferRes.data ?? [])
      setLoading(false)
    })()
    return () => {
      ignore = true
    }
  }, [fetchAll])

  function updateHeader(field, value) {
    setHeader((prev) => {
      const next = { ...prev, [field]: value }
      return next
    })
    // Changing purpose invalidates any chosen items — the DB would reject
    // feed on a MEDICATION transfer, so clear rather than let it fail on save.
    if (field === 'purpose') setLines([emptyLine()])
  }

  function updateLine(key, field, value) {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l
        const next = { ...l, [field]: value }
        // Default the rate to the item's moving average cost.
        if (field === 'item_id' && value) {
          const s = stock.find((x) => x.item_id === value)
          if (s?.moving_avg_cost != null) next.transfer_rate = String(s.moving_avg_cost)
        }
        return next
      }),
    )
  }

  function addLine() {
    setLines((prev) => [...prev, emptyLine()])
  }

  function removeLine(key) {
    setLines((prev) => (prev.length === 1 ? prev : prev.filter((l) => l.key !== key)))
  }

  // Items valid for the selected purpose, matching the server-side rule.
  const selectableItems = useMemo(() => {
    const types = allowedItemTypes(header.purpose)
    return stock.filter((s) => types.length === 0 || types.includes(s.item_type))
  }, [stock, header.purpose])

  function stockFor(itemId) {
    return stock.find((s) => s.item_id === itemId) ?? null
  }

  // Requested totals per item across ALL rows — two rows of the same item must
  // be checked together, not individually.
  const requestedByItem = useMemo(() => {
    const map = new Map()
    for (const l of lines) {
      if (!l.item_id) continue
      const q = Number(l.quantity)
      if (!Number.isFinite(q) || q <= 0) continue
      map.set(l.item_id, (map.get(l.item_id) ?? 0) + q)
    }
    return map
  }, [lines])

  // Rows requesting more than is on hand. Advisory only — the database is the
  // real guard (a UI check is racy between two clerks).
  const shortKeys = useMemo(() => {
    const bad = new Set()
    for (const l of lines) {
      if (!l.item_id) continue
      const s = stockFor(l.item_id)
      if (!s) continue
      const requested = requestedByItem.get(l.item_id) ?? 0
      if (requested > Number(s.available_qty)) bad.add(l.key)
    }
    return bad
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, stock, requestedByItem])

  const duplicateKeys = useMemo(() => {
    const seen = new Map()
    const dupes = new Set()
    for (const l of lines) {
      if (!l.item_id) continue
      if (seen.has(l.item_id)) {
        dupes.add(l.key)
        dupes.add(seen.get(l.item_id))
      } else {
        seen.set(l.item_id, l.key)
      }
    }
    return dupes
  }, [lines])

  const lineValues = useMemo(
    () => lines.map((l) => lineValuePaise(l.quantity, l.transfer_rate)),
    [lines],
  )
  const grandTotalPaise = useMemo(
    () => lineValues.reduce((a, b) => a + b, 0),
    [lineValues],
  )

  const selectedPlacement = placements.find((p) => p.id === header.placement_id) ?? null

  function resetForm() {
    setHeader({
      ...EMPTY_HEADER,
      transfer_date: new Date().toISOString().slice(0, 10),
      placement_id: header.placement_id,
      purpose: header.purpose,
    })
    setLines([emptyLine()])
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setNotice('')

    const num = header.transfer_number.trim().toUpperCase()
    if (!num) return setError('Transfer number is required.')
    if (!header.placement_id) return setError('Select a placement.')
    if (!header.purpose) return setError('Select a purpose.')
    if (!header.transfer_date) return setError('Transfer date is required.')
    if (header.transfer_date > new Date().toISOString().slice(0, 10)) {
      return setError('Transfer date cannot be in the future.')
    }

    const filled = lines.filter((l) => l.item_id || l.quantity)
    if (filled.length === 0) return setError('Add at least one line item.')
    if (duplicateKeys.size > 0) {
      return setError('The same item appears on more than one row. Combine them.')
    }

    const payload = []
    for (let i = 0; i < filled.length; i += 1) {
      const l = filled[i]
      const n = i + 1
      if (!l.item_id) return setError(`Row ${n}: select an item.`)
      const q = Number(l.quantity)
      if (!Number.isFinite(q) || q <= 0) {
        return setError(`Row ${n}: quantity must be greater than zero.`)
      }
      const s = stockFor(l.item_id)
      const available = Number(s?.available_qty ?? 0)
      const requested = requestedByItem.get(l.item_id) ?? 0
      // Block before the round trip; the DB re-checks under a lock anyway.
      if (requested > available) {
        return setError(
          `Row ${n}: only ${available.toLocaleString('en-IN')} ${s?.base_unit ?? ''} of ${s?.sku ?? 'this item'} in stock, ${requested.toLocaleString('en-IN')} requested.`,
        )
      }
      let rate = null
      if (String(l.transfer_rate).trim()) {
        const r = Number(l.transfer_rate)
        if (!Number.isFinite(r) || r < 0) return setError(`Row ${n}: rate cannot be negative.`)
        rate = String(r)
      }
      payload.push({
        item_id: l.item_id,
        quantity: String(q),
        // Empty => the DB defaults it to the moving average cost.
        transfer_rate: rate ?? '',
      })
    }

    setSaving(true)
    const { error: rpcError } = await supabase.rpc('create_farm_transfer', {
      header: {
        transfer_number: num,
        transfer_date: header.transfer_date,
        placement_id: header.placement_id,
        purpose: header.purpose,
        branch_id: '',
        vehicle_number: header.vehicle_number.trim(),
        issued_by: header.issued_by.trim(),
        received_by: header.received_by.trim(),
        notes: '',
      },
      lines: payload,
    })
    setSaving(false)

    if (rpcError) {
      setError(friendlyError(rpcError))
      return
    }

    setNotice(
      `Transfer ${num} issued — ${payload.length} item${payload.length === 1 ? '' : 's'}, ${formatINR(grandTotalPaise)} charged to ${selectedPlacement?.code ?? 'the flock'}.`,
    )
    resetForm()
    loadAll()
  }

  const noPlacements = !loading && placements.length === 0
  const noStock = !loading && selectableItems.length === 0

  return (
    <section className="bg-transparent">
      {noPlacements && (
        <div className="border-b border-white/60 px-6 py-5">
          <div className="rounded-lg bg-amber-50 px-4 py-3">
            <p className="text-sm font-medium text-amber-900">
              No active placements
            </p>
            <p className="mt-0.5 text-xs text-amber-800">
              Material is issued against a running flock. Move a placement to
              Shed ready or Placed on the Placements tab first.
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit}>
        {/* ============== HEADER ============== */}
        <div className="border-b border-white/60 px-6 py-5">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Transfer header
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <label htmlFor="ft-placement" className={labelClass}>
                Placement <span className="text-red-500">*</span>
              </label>
              <select
                id="ft-placement"
                value={header.placement_id}
                onChange={(e) => updateHeader('placement_id', e.target.value)}
                disabled={noPlacements}
                className={inputClass}
              >
                <option value="">Select a flock…</option>
                {placements.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.farmers?.name} — {p.sheds?.name} ({p.code})
                    {p.birds_placed ? ` · ${p.birds_placed.toLocaleString('en-IN')} birds` : ''}
                  </option>
                ))}
              </select>
              {selectedPlacement && (
                <p className="mt-1 text-xs text-slate-400">
                  {selectedPlacement.farmers?.code} ·{' '}
                  {selectedPlacement.sheds?.code} · placed{' '}
                  {fmtDate(selectedPlacement.placed_on)}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="ft-number" className={labelClass}>
                Transfer number <span className="text-red-500">*</span>
              </label>
              <input
                id="ft-number"
                type="text"
                value={header.transfer_number}
                onChange={(e) =>
                  updateHeader('transfer_number', e.target.value.toUpperCase())
                }
                placeholder="FT-2026-0001"
                maxLength={40}
                disabled={noPlacements}
                className={`${inputClass} font-mono uppercase placeholder:font-sans placeholder:normal-case`}
              />
            </div>

            <div>
              <label htmlFor="ft-purpose" className={labelClass}>
                Purpose <span className="text-red-500">*</span>
              </label>
              <select
                id="ft-purpose"
                value={header.purpose}
                onChange={(e) => updateHeader('purpose', e.target.value)}
                disabled={noPlacements}
                className={inputClass}
              >
                {TRANSFER_PURPOSES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-400">
                {purposeMeta(header.purpose).hint} Items are filtered to match.
              </p>
            </div>

            <div>
              <label htmlFor="ft-date" className={labelClass}>
                Transfer date <span className="text-red-500">*</span>
              </label>
              <input
                id="ft-date"
                type="date"
                value={header.transfer_date}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => updateHeader('transfer_date', e.target.value)}
                disabled={noPlacements}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="ft-vehicle" className={labelClass}>
                Vehicle number
              </label>
              <input
                id="ft-vehicle"
                type="text"
                value={header.vehicle_number}
                onChange={(e) =>
                  updateHeader('vehicle_number', e.target.value.toUpperCase())
                }
                placeholder="OD02XY4411"
                disabled={noPlacements}
                className={`${inputClass} font-mono uppercase placeholder:font-sans placeholder:normal-case`}
              />
            </div>

            <div>
              <label htmlFor="ft-received" className={labelClass}>
                Received by
              </label>
              <input
                id="ft-received"
                type="text"
                value={header.received_by}
                onChange={(e) => updateHeader('received_by', e.target.value)}
                placeholder="Farmer / representative"
                disabled={noPlacements}
                className={inputClass}
              />
            </div>
          </div>
        </div>

        {/* ============== LINES ============== */}
        <div className="border-b border-white/60 px-6 py-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Items issued
            </h3>
            <button
              type="button"
              onClick={addLine}
              disabled={noPlacements || noStock}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700
                         transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              + Add item
            </button>
          </div>

          {noStock && (
            <div className="mb-3 rounded-lg bg-amber-50 px-4 py-3">
              <p className="text-xs text-amber-800">
                No <strong>{purposeMeta(header.purpose).label.toLowerCase()}</strong>{' '}
                items in the catalog. Receive stock on the Purchases tab, or
                pick another purpose.
              </p>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-2 font-medium" style={{ width: '38%' }}>
                    Item
                  </th>
                  <th className="pb-2 pr-2 text-right font-medium">Quantity</th>
                  <th className="pb-2 pr-2 text-right font-medium">
                    Rate
                    <span
                      className="ml-1 cursor-help text-slate-400"
                      title="Defaults to the item's moving average cost."
                    >
                      ⓘ
                    </span>
                  </th>
                  <th className="pb-2 pr-2 text-right font-medium">Value</th>
                  <th className="pb-2 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {lines.map((l, idx) => {
                  const s = stockFor(l.item_id)
                  const isShort = shortKeys.has(l.key)
                  const isDupe = duplicateKeys.has(l.key)
                  const available = Number(s?.available_qty ?? 0)
                  return (
                    <tr key={l.key} className="align-top">
                      <td className="py-2 pr-2">
                        <select
                          aria-label={`Row ${idx + 1} item`}
                          value={l.item_id}
                          onChange={(e) => updateLine(l.key, 'item_id', e.target.value)}
                          disabled={noPlacements || noStock}
                          className={`${inputClass} ${isShort || isDupe ? 'border-red-400' : ''}`}
                        >
                          <option value="">Select item…</option>
                          {selectableItems.map((i) => (
                            <option key={i.item_id} value={i.item_id}>
                              {i.sku} — {i.item_name}
                            </option>
                          ))}
                        </select>

                        {/* Live availability, the smart-UI requirement. */}
                        {s && (
                          <p className="mt-1 text-xs">
                            <span
                              className={
                                available <= 0
                                  ? 'font-medium text-red-600'
                                  : isShort
                                    ? 'font-medium text-red-600'
                                    : 'font-medium text-emerald-700'
                              }
                            >
                              {available.toLocaleString('en-IN')} {s.base_unit}
                            </span>
                            <span className="text-slate-400"> available</span>
                            {s.moving_avg_cost != null && (
                              <span className="text-slate-400">
                                {' '}
                                · avg ₹
                                {Number(s.moving_avg_cost).toLocaleString('en-IN', {
                                  minimumFractionDigits: 2,
                                })}
                              </span>
                            )}
                          </p>
                        )}
                        {isDupe && (
                          <p className="mt-1 text-xs font-medium text-red-600">
                            Duplicate item
                          </p>
                        )}
                        {isShort && !isDupe && (
                          <p className="mt-1 text-xs font-medium text-red-600">
                            Exceeds available stock
                          </p>
                        )}
                      </td>

                      <td className="py-2 pr-2">
                        <input
                          aria-label={`Row ${idx + 1} quantity`}
                          type="number"
                          min="0"
                          step="0.001"
                          value={l.quantity}
                          onChange={(e) => updateLine(l.key, 'quantity', e.target.value)}
                          placeholder="0"
                          disabled={noPlacements || noStock}
                          className={`${inputClass} text-right font-mono ${isShort ? 'border-red-400' : ''}`}
                        />
                      </td>

                      <td className="py-2 pr-2">
                        <input
                          aria-label={`Row ${idx + 1} rate`}
                          type="number"
                          min="0"
                          step="0.0001"
                          value={l.transfer_rate}
                          onChange={(e) =>
                            updateLine(l.key, 'transfer_rate', e.target.value)
                          }
                          placeholder="auto"
                          disabled={noPlacements || noStock}
                          className={`${inputClass} text-right font-mono`}
                        />
                      </td>

                      <td className="py-2 pr-2 text-right">
                        <div className="py-2 font-mono text-sm font-medium text-slate-900">
                          {formatINR(lineValues[idx] ?? 0)}
                        </div>
                      </td>

                      <td className="py-2">
                        <button
                          type="button"
                          onClick={() => removeLine(l.key)}
                          disabled={lines.length === 1}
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
              <tfoot>
                <tr className="border-t-2 border-slate-300">
                  <td colSpan={3} className="pt-3 text-right text-sm font-medium text-slate-700">
                    Total value charged to flock
                  </td>
                  <td className="pt-3 text-right font-mono text-lg font-bold text-slate-900">
                    {formatINR(grandTotalPaise)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* ============== ACTIONS ============== */}
        <div className="border-b border-white/60 px-6 py-5">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving || noPlacements || noStock || shortKeys.size > 0}
              className="rounded-lg bg-[#1c4670] px-4 py-2 text-sm font-medium text-white transition
                         hover:bg-[#2c4f73] focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/40
                         disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Issuing…' : 'Issue transfer'}
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100"
            >
              Clear
            </button>
            <span className="text-xs text-slate-400">
              Deducts central stock and charges the flock.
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
        </div>
      </form>

      {/* ============== EXISTING TRANSFERS ============== */}
      <div className="px-6 py-5">
        {loading && <p className="text-sm text-slate-500">Loading transfers…</p>}

        {!loading && transfers.length === 0 && !error && (
          <div className="rounded-lg bg-white/40 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-700">No transfers yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Issue your first material transfer above. If you expected rows,
              confirm migration 0009 has been run.
            </p>
          </div>
        )}

        {!loading && transfers.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-4 font-medium">Transfer #</th>
                  <th className="pb-2 pr-4 font-medium">Flock</th>
                  <th className="pb-2 pr-4 font-medium">Purpose</th>
                  <th className="pb-2 pr-4 font-medium">Date</th>
                  <th className="pb-2 pr-4 text-right font-medium">Items</th>
                  <th className="pb-2 text-right font-medium">Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {transfers.map((t) => {
                  const rows = t.farm_transfer_lines ?? []
                  const total = rows.reduce(
                    (sum, r) => sum + Math.round(Number(r.total_value) * 100),
                    0,
                  )
                  const isOpen = expanded === t.id
                  return (
                    <Fragment key={t.id}>
                      <tr
                        onClick={() => setExpanded(isOpen ? null : t.id)}
                        className="cursor-pointer hover:bg-white/40"
                      >
                        <td className="py-2.5 pr-4 font-mono text-xs text-slate-900">
                          {isOpen ? '▾' : '▸'} {t.transfer_number}
                        </td>
                        <td className="py-2.5 pr-4">
                          <div className="font-medium text-slate-900">
                            {t.farmers?.name ?? '—'}
                          </div>
                          <div className="text-xs text-slate-400">
                            {t.sheds?.name} · {t.placements?.code}
                          </div>
                        </td>
                        <td className="py-2.5 pr-4">
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                            {purposeMeta(t.purpose).label}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-slate-600">
                          {fmtDate(t.transfer_date)}
                          {t.vehicle_number && (
                            <div className="font-mono text-slate-400">
                              {t.vehicle_number}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                          {rows.length}
                        </td>
                        <td className="py-2.5 text-right font-mono text-xs font-medium text-slate-900">
                          {formatINR(total)}
                        </td>
                      </tr>

                      {isOpen && (
                        <tr>
                          <td colSpan={6} className="bg-white/40 px-4 py-3">
                            <table className="w-full text-left text-xs">
                              <thead>
                                <tr className="text-slate-500">
                                  <th className="pb-1 pr-3 font-medium">#</th>
                                  <th className="pb-1 pr-3 font-medium">Item</th>
                                  <th className="pb-1 pr-3 text-right font-medium">
                                    Qty
                                  </th>
                                  <th className="pb-1 pr-3 text-right font-medium">
                                    Rate
                                  </th>
                                  <th className="pb-1 text-right font-medium">Value</th>
                                </tr>
                              </thead>
                              <tbody>
                                {[...rows]
                                  .sort((a, b) => a.line_number - b.line_number)
                                  .map((r) => (
                                    <tr key={r.id} className="text-slate-700">
                                      <td className="py-1 pr-3 font-mono">
                                        {r.line_number}
                                      </td>
                                      <td className="py-1 pr-3">
                                        <span className="font-mono text-slate-400">
                                          {r.catalog_items?.sku}
                                        </span>{' '}
                                        {r.catalog_items?.name}
                                      </td>
                                      <td className="py-1 pr-3 text-right font-mono">
                                        {Number(r.quantity).toLocaleString('en-IN')}{' '}
                                        <span className="text-slate-400">
                                          {r.unit_snapshot}
                                        </span>
                                      </td>
                                      <td className="py-1 pr-3 text-right font-mono">
                                        {r.transfer_rate != null
                                          ? Number(r.transfer_rate).toLocaleString(
                                              'en-IN',
                                              { minimumFractionDigits: 2 },
                                            )
                                          : '—'}
                                      </td>
                                      <td className="py-1 text-right font-mono">
                                        {formatINR(
                                          Math.round(Number(r.total_value) * 100),
                                        )}
                                      </td>
                                    </tr>
                                  ))}
                              </tbody>
                            </table>
                            {t.received_by && (
                              <p className="mt-2 text-xs text-slate-500">
                                Received by {t.received_by}
                                {t.issued_by ? ` · issued by ${t.issued_by}` : ''}
                              </p>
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
                {transfers.length} transfer{transfers.length === 1 ? '' : 's'} ·
                click a row to see its items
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
