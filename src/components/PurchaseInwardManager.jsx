import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabaseClient'
import { friendlyError, inputClass, labelClass } from '../lib/formatErrors'

const EMPTY_HEADER = {
  inward_number: '',
  supplier_id: '',
  inward_date: new Date().toISOString().slice(0, 10),
  truck_number: '',
  supplier_dc_number: '',
  branch_id: '',
  notes: '',
}

function emptyLine() {
  return {
    // Local-only key so React can track rows before they have a DB id.
    key: `l${Math.random().toString(36).slice(2, 10)}`,
    catalog_item_id: '',
    billed_quantity: '',
    offer_quantity: '',
    unit_rate: '',
  }
}

const INWARD_SELECT = `
  id, inward_number, inward_date, truck_number,
  supplier_dc_number, status, converted_at, created_at,
  supplier_id,
  suppliers ( id, name, gstin ),
  branches ( id, code, name ),
  purchase_invoices ( id, invoice_number, invoice_date, total_amount, status ),
  inward_line_items (
    id, line_number, billed_quantity, offer_quantity, received_quantity,
    unit_rate, total_amount, unit_snapshot,
    catalog_items ( id, sku, name )
  )
`

/**
 * Money maths in paise (integers) rather than floats.
 * 0.1 + 0.2 !== 0.3 in IEEE-754, and a purchase document that disagrees with
 * the supplier invoice by a paisa is a real reconciliation problem.
 */
function lineTotalPaise(qtyStr, rateStr) {
  const qty = Number(qtyStr)
  const rate = Number(rateStr)
  if (!Number.isFinite(qty) || !Number.isFinite(rate)) return 0
  if (qty <= 0 || rate < 0) return 0
  // Mirrors the DB: round(billed_quantity * unit_rate, 2)
  return Math.round(qty * rate * 100)
}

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

export default function PurchaseInwardManager() {
  const [header, setHeader] = useState(EMPTY_HEADER)
  const [lines, setLines] = useState([emptyLine()])
  const [items, setItems] = useState([])
  const [branches, setBranches] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [inwards, setInwards] = useState([])
  const [expanded, setExpanded] = useState(null)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  // Convert-to-invoice modal
  const [converting, setConverting] = useState(null) // inward row
  const [convertForm, setConvertForm] = useState({ invoice_number: '', invoice_date: '' })
  const [convertError, setConvertError] = useState('')
  const [convertBusy, setConvertBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const fetchAll = useCallback(async () => {
    const [itemRes, branchRes, supplierRes, inwardRes] = await Promise.all([
      supabase
        .from('catalog_items')
        .select('id, sku, name, item_type, base_unit, standard_rate')
        .eq('status', 'active')
        .order('sku', { ascending: true }),
      supabase
        .from('branches')
        .select('id, code, name')
        .eq('status', 'active')
        .order('code', { ascending: true }),
      supabase
        .from('suppliers')
        .select('id, name, gstin')
        .eq('status', 'active')
        .order('name', { ascending: true }),
      supabase
        .from('inwards')
        .select(INWARD_SELECT)
        .order('inward_date', { ascending: false })
        .order('created_at', { ascending: false }),
    ])
    return { itemRes, branchRes, supplierRes, inwardRes }
  }, [])

  const loadAll = useCallback(async () => {
    setLoading(true)
    const { itemRes, branchRes, supplierRes, inwardRes } = await fetchAll()
    if (itemRes.error) setError(friendlyError(itemRes.error))
    else setItems(itemRes.data ?? [])
    if (!branchRes.error) setBranches(branchRes.data ?? [])
    if (!supplierRes.error) setSuppliers(supplierRes.data ?? [])
    if (inwardRes.error) setError(friendlyError(inwardRes.error))
    else setInwards(inwardRes.data ?? [])
    setLoading(false)
  }, [fetchAll])

  useEffect(() => {
    let ignore = false
    ;(async () => {
      const { itemRes, branchRes, supplierRes, inwardRes } = await fetchAll()
      if (ignore) return
      if (itemRes.error) setError(friendlyError(itemRes.error))
      else setItems(itemRes.data ?? [])
      if (!branchRes.error) setBranches(branchRes.data ?? [])
      if (!supplierRes.error) setSuppliers(supplierRes.data ?? [])
      if (inwardRes.error) setError(friendlyError(inwardRes.error))
      else setInwards(inwardRes.data ?? [])
      setLoading(false)
    })()
    return () => {
      ignore = true
    }
  }, [fetchAll])

  function updateHeader(field, value) {
    setHeader((prev) => ({ ...prev, [field]: value }))
  }

  function updateLine(key, field, value) {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l
        const next = { ...l, [field]: value }
        // Prefill the rate from the catalog when an item is chosen, so the
        // clerk only overrides it when the invoice differs.
        if (field === 'catalog_item_id' && value && !l.unit_rate) {
          const item = items.find((i) => i.id === value)
          if (item?.standard_rate != null) next.unit_rate = String(item.standard_rate)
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

  // Live totals, recomputed on every keystroke.
  const lineTotals = useMemo(
    () => lines.map((l) => lineTotalPaise(l.billed_quantity, l.unit_rate)),
    [lines],
  )
  const grandTotalPaise = useMemo(
    () => lineTotals.reduce((sum, p) => sum + p, 0),
    [lineTotals],
  )
  const totalOffer = useMemo(
    () =>
      lines.reduce((sum, l) => {
        const n = Number(l.offer_quantity)
        return sum + (Number.isFinite(n) && n > 0 ? n : 0)
      }, 0),
    [lines],
  )

  // Same item selected on two rows — the DB has a unique index on
  // (inward_id, catalog_item_id), so catch it before the round trip.
  const duplicateItemKeys = useMemo(() => {
    const seen = new Map()
    const dupes = new Set()
    for (const l of lines) {
      if (!l.catalog_item_id) continue
      if (seen.has(l.catalog_item_id)) {
        dupes.add(l.key)
        dupes.add(seen.get(l.catalog_item_id))
      } else {
        seen.set(l.catalog_item_id, l.key)
      }
    }
    return dupes
  }, [lines])

  function openConvert(inward) {
    setConverting(inward)
    setConvertError('')
    setConvertForm({
      invoice_number: '',
      invoice_date: inward.inward_date ?? new Date().toISOString().slice(0, 10),
    })
  }

  async function applyConvert() {
    if (!converting) return
    const num = convertForm.invoice_number.trim()
    if (!num) {
      setConvertError('Supplier invoice number is required.')
      return
    }

    setConvertBusy(true)
    // One RPC: creates the invoice AND flips the inward to converted inside a
    // single transaction. Doing it as two PostgREST calls could leave an
    // invoice with an unconverted inward (double-billing) or a converted
    // inward with no invoice (untracked liability).
    const { error: err } = await supabase.rpc('convert_inward_to_invoice', {
      p_inward_id: converting.id,
      p_invoice_number: num,
      p_invoice_date: convertForm.invoice_date || null,
      p_notes: null,
    })
    setConvertBusy(false)

    if (err) {
      setConvertError(friendlyError(err))
      return
    }

    setNotice(
      `Invoice ${num} raised against ${converting.inward_number}. Liability recorded; the inward is now locked.`,
    )
    setConverting(null)
    loadAll()
  }

  function resetForm() {
    setHeader({ ...EMPTY_HEADER, inward_date: new Date().toISOString().slice(0, 10) })
    setLines([emptyLine()])
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setNotice('')

    const inwardNumber = header.inward_number.trim().toUpperCase()
    const supplierId = header.supplier_id

    if (!inwardNumber) return setError('Inward number is required.')
    if (!supplierId) return setError('Select a supplier.')
    if (!header.inward_date) return setError('Inward date is required.')
    if (header.inward_date > new Date().toISOString().slice(0, 10)) {
      return setError('Inward date cannot be in the future.')
    }

    const filled = lines.filter(
      (l) => l.catalog_item_id || l.billed_quantity || l.unit_rate,
    )
    if (filled.length === 0) return setError('Add at least one line item.')

    if (duplicateItemKeys.size > 0) {
      return setError(
        'The same item appears on more than one row. Combine them into a single line.',
      )
    }

    const payloadLines = []
    for (let i = 0; i < filled.length; i += 1) {
      const l = filled[i]
      const n = i + 1
      if (!l.catalog_item_id) return setError(`Row ${n}: select an item.`)
      const qty = Number(l.billed_quantity)
      if (!Number.isFinite(qty) || qty <= 0) {
        return setError(`Row ${n}: billed quantity must be greater than zero.`)
      }
      const rate = Number(l.unit_rate)
      if (!Number.isFinite(rate) || rate < 0) {
        return setError(`Row ${n}: rate cannot be negative.`)
      }
      let offer = 0
      if (String(l.offer_quantity).trim()) {
        offer = Number(l.offer_quantity)
        if (!Number.isFinite(offer) || offer < 0) {
          return setError(`Row ${n}: offer quantity cannot be negative.`)
        }
      }
      payloadLines.push({
        catalog_item_id: l.catalog_item_id,
        billed_quantity: String(qty),
        offer_quantity: String(offer),
        unit_rate: String(rate),
      })
    }

    setSaving(true)
    // Single RPC so the header and every line commit in ONE transaction.
    // Inserting the header then the lines over two PostgREST calls would leave
    // an orphan header if the second call failed.
    const { data: newId, error: rpcError } = await supabase.rpc('create_inward', {
      header: {
        inward_number: inwardNumber,
        supplier_id: supplierId,
        inward_date: header.inward_date,
        truck_number: header.truck_number.trim(),
        supplier_dc_number: header.supplier_dc_number.trim(),
        branch_id: header.branch_id,
        notes: header.notes.trim(),
      },
      lines: payloadLines,
    })
    setSaving(false)

    if (rpcError) {
      setError(friendlyError(rpcError))
      return
    }

    setNotice(
      `Inward ${inwardNumber} recorded — ${payloadLines.length} line${payloadLines.length === 1 ? '' : 's'}, ${formatINR(grandTotalPaise)}. Stock updated; no purchase liability yet.`,
    )
    resetForm()
    setExpanded(newId)
    loadAll()
  }

  const noItems = !loading && items.length === 0
  const noSuppliers = !loading && suppliers.length === 0

  return (
    <section className="bg-transparent">
      {noSuppliers && (
        <div className="border-b border-white/60 px-6 py-5">
          <div className="rounded-lg bg-amber-50 px-4 py-3">
            <p className="text-sm font-medium text-amber-900">No suppliers</p>
            <p className="mt-0.5 text-xs text-amber-800">
              Every inward is raised against a supplier. Add one on the
              Suppliers tab first.
            </p>
          </div>
        </div>
      )}

      {noItems && (
        <div className="border-b border-white/60 px-6 py-5">
          <div className="rounded-lg bg-amber-50 px-4 py-3">
            <p className="text-sm font-medium text-amber-900">
              No catalog items
            </p>
            <p className="mt-0.5 text-xs text-amber-800">
              Line items are chosen from the catalog. Add feed, medicine, or
              chick items to <code>catalog_items</code> first.
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit}>
        {/* ================= HEADER ================= */}
        <div className="border-b border-white/60 px-6 py-5">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Document header
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="iw-number" className={labelClass}>
                Inward number <span className="text-red-500">*</span>
              </label>
              <input
                id="iw-number"
                type="text"
                value={header.inward_number}
                onChange={(e) =>
                  updateHeader('inward_number', e.target.value.toUpperCase())
                }
                placeholder="IN-2026-0001"
                maxLength={40}
                disabled={noItems}
                className={`${inputClass} font-mono uppercase placeholder:font-sans placeholder:normal-case`}
              />
            </div>

            <div>
              <label htmlFor="iw-supplier" className={labelClass}>
                Supplier <span className="text-red-500">*</span>
              </label>
              <select
                id="iw-supplier"
                value={header.supplier_id}
                onChange={(e) => updateHeader('supplier_id', e.target.value)}
                disabled={noItems || noSuppliers}
                className={inputClass}
              >
                <option value="">Select a supplier…</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.gstin ? ` — ${s.gstin}` : ''}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-400">
                Managed on the Suppliers tab.
              </p>
            </div>

            <div>
              <label htmlFor="iw-date" className={labelClass}>
                Inward date <span className="text-red-500">*</span>
              </label>
              <input
                id="iw-date"
                type="date"
                value={header.inward_date}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(e) => updateHeader('inward_date', e.target.value)}
                disabled={noItems}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="iw-truck" className={labelClass}>
                Truck number
              </label>
              <input
                id="iw-truck"
                type="text"
                value={header.truck_number}
                onChange={(e) =>
                  updateHeader('truck_number', e.target.value.toUpperCase())
                }
                placeholder="OD02AB1234"
                disabled={noItems}
                className={`${inputClass} font-mono uppercase placeholder:font-sans placeholder:normal-case`}
              />
            </div>

            <div>
              <label htmlFor="iw-dc" className={labelClass}>
                Supplier DC number
              </label>
              <input
                id="iw-dc"
                type="text"
                value={header.supplier_dc_number}
                onChange={(e) => updateHeader('supplier_dc_number', e.target.value)}
                placeholder="DC-8891"
                disabled={noItems}
                className={`${inputClass} font-mono placeholder:font-sans`}
              />
            </div>

            <div>
              <label htmlFor="iw-branch" className={labelClass}>
                Receiving branch
              </label>
              <select
                id="iw-branch"
                value={header.branch_id}
                onChange={(e) => updateHeader('branch_id', e.target.value)}
                disabled={noItems}
                className={inputClass}
              >
                <option value="">Not specified</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* ================= LINE ITEMS ================= */}
        <div className="border-b border-white/60 px-6 py-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Line items
            </h3>
            <button
              type="button"
              onClick={addLine}
              disabled={noItems}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700
                         transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              + Add item
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-2 font-medium" style={{ width: '34%' }}>
                    Item
                  </th>
                  <th className="pb-2 pr-2 text-right font-medium">Billed qty</th>
                  <th className="pb-2 pr-2 text-right font-medium">
                    Offer qty
                    <span
                      className="ml-1 cursor-help text-slate-400"
                      title="Free / scheme goods. Adds stock but is NOT billed."
                    >
                      ⓘ
                    </span>
                  </th>
                  <th className="pb-2 pr-2 text-right font-medium">Rate</th>
                  <th className="pb-2 pr-2 text-right font-medium">Amount</th>
                  <th className="pb-2 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {lines.map((l, idx) => {
                  const item = items.find((i) => i.id === l.catalog_item_id)
                  const isDupe = duplicateItemKeys.has(l.key)
                  const billed = Number(l.billed_quantity)
                  const offer = Number(l.offer_quantity)
                  const received =
                    (Number.isFinite(billed) && billed > 0 ? billed : 0) +
                    (Number.isFinite(offer) && offer > 0 ? offer : 0)
                  return (
                    <tr key={l.key} className="align-top">
                      <td className="py-2 pr-2">
                        <select
                          aria-label={`Row ${idx + 1} item`}
                          value={l.catalog_item_id}
                          onChange={(e) =>
                            updateLine(l.key, 'catalog_item_id', e.target.value)
                          }
                          disabled={noItems}
                          className={`${inputClass} ${isDupe ? 'border-red-400' : ''}`}
                        >
                          <option value="">Select item…</option>
                          {items.map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.sku} — {i.name}
                            </option>
                          ))}
                        </select>
                        {isDupe && (
                          <p className="mt-1 text-xs font-medium text-red-600">
                            Duplicate item
                          </p>
                        )}
                        {item && !isDupe && (
                          <p className="mt-1 text-xs text-slate-400">
                            {item.item_type} · per {item.base_unit}
                            {received > 0 && (
                              <>
                                {' '}
                                · receiving{' '}
                                <strong className="text-slate-600">
                                  {received.toLocaleString('en-IN')}
                                </strong>
                              </>
                            )}
                          </p>
                        )}
                      </td>

                      <td className="py-2 pr-2">
                        <input
                          aria-label={`Row ${idx + 1} billed quantity`}
                          type="number"
                          min="0"
                          step="0.001"
                          value={l.billed_quantity}
                          onChange={(e) =>
                            updateLine(l.key, 'billed_quantity', e.target.value)
                          }
                          placeholder="0"
                          disabled={noItems}
                          className={`${inputClass} text-right font-mono`}
                        />
                      </td>

                      <td className="py-2 pr-2">
                        <input
                          aria-label={`Row ${idx + 1} offer quantity`}
                          type="number"
                          min="0"
                          step="0.001"
                          value={l.offer_quantity}
                          onChange={(e) =>
                            updateLine(l.key, 'offer_quantity', e.target.value)
                          }
                          placeholder="0"
                          disabled={noItems}
                          className={`${inputClass} text-right font-mono`}
                        />
                      </td>

                      <td className="py-2 pr-2">
                        <input
                          aria-label={`Row ${idx + 1} rate`}
                          type="number"
                          min="0"
                          step="0.0001"
                          value={l.unit_rate}
                          onChange={(e) => updateLine(l.key, 'unit_rate', e.target.value)}
                          placeholder="0.00"
                          disabled={noItems}
                          className={`${inputClass} text-right font-mono`}
                        />
                      </td>

                      <td className="py-2 pr-2 text-right">
                        <div className="py-2 font-mono text-sm font-medium text-slate-900">
                          {formatINR(lineTotals[idx] ?? 0)}
                        </div>
                        {offer > 0 && (
                          <div className="text-xs text-emerald-600">
                            +{offer.toLocaleString('en-IN')} free
                          </div>
                        )}
                      </td>

                      <td className="py-2">
                        <button
                          type="button"
                          onClick={() => removeLine(l.key)}
                          disabled={lines.length === 1}
                          title={
                            lines.length === 1
                              ? 'An inward needs at least one line'
                              : 'Remove row'
                          }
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
                  <td colSpan={4} className="pt-3 text-right text-sm font-medium text-slate-700">
                    Grand total (billed only)
                  </td>
                  <td className="pt-3 text-right font-mono text-lg font-bold text-slate-900">
                    {formatINR(grandTotalPaise)}
                  </td>
                  <td />
                </tr>
                {totalOffer > 0 && (
                  <tr>
                    <td colSpan={4} className="pt-1 text-right text-xs text-emerald-700">
                      Plus {totalOffer.toLocaleString('en-IN')} free units received
                      (stock only, not billed)
                    </td>
                    <td className="pt-1 text-right font-mono text-xs text-emerald-700">
                      ₹0.00
                    </td>
                    <td />
                  </tr>
                )}
              </tfoot>
            </table>
          </div>
        </div>

        {/* ================= ACTIONS ================= */}
        <div className="border-b border-white/60 px-6 py-5">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving || noItems || noSuppliers}
              className="rounded-lg bg-[#1c4670] px-4 py-2 text-sm font-medium text-white transition
                         hover:bg-[#2c4f73] focus:outline-none focus:ring-2 focus:ring-[#e4a83c]/40
                         disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Record inward'}
            </button>
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100"
            >
              Clear
            </button>
            <span className="text-xs text-slate-400">
              Saved as <strong>Received</strong> — stock in, no liability yet.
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

      {/* ================= EXISTING DOCUMENTS ================= */}
      <div className="px-6 py-5">
        {loading && <p className="text-sm text-slate-500">Loading inwards…</p>}

        {!loading && inwards.length === 0 && !error && (
          <div className="rounded-lg bg-white/40 px-4 py-6 text-center">
            <p className="text-sm font-medium text-slate-700">No inwards yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Record your first goods receipt above. If you expected rows,
              confirm migration 0007 has been run.
            </p>
          </div>
        )}

        {!loading && inwards.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/70 text-xs uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-4 font-medium">Inward #</th>
                  <th className="pb-2 pr-4 font-medium">Supplier</th>
                  <th className="pb-2 pr-4 font-medium">Date</th>
                  <th className="pb-2 pr-4 font-medium">Truck / DC</th>
                  <th className="pb-2 pr-4 text-right font-medium">Lines</th>
                  <th className="pb-2 pr-4 text-right font-medium">Total</th>
                  <th className="pb-2 pr-4 font-medium">Status</th>
                  <th className="pb-2 font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/60">
                {inwards.map((iw) => {
                  const rows = iw.inward_line_items ?? []
                  const total = rows.reduce(
                    (sum, r) => sum + Math.round(Number(r.total_amount) * 100),
                    0,
                  )
                  const offer = rows.reduce(
                    (sum, r) => sum + Number(r.offer_quantity ?? 0),
                    0,
                  )
                  const isOpen = expanded === iw.id
                  const converted = iw.status === 'converted_to_purchase'
                  const invoice = (iw.purchase_invoices ?? []).find(
                    (pi) => pi.status !== 'cancelled',
                  )
                  return (
                    // Keyed Fragment: a bare <> in a .map() triggers React's
                    // missing-key warning and breaks reconciliation.
                    <Fragment key={iw.id}>
                      <tr
                        onClick={() => setExpanded(isOpen ? null : iw.id)}
                        className="cursor-pointer hover:bg-white/40"
                      >
                        <td className="py-2.5 pr-4 font-mono text-xs text-slate-900">
                          {isOpen ? '▾' : '▸'} {iw.inward_number}
                        </td>
                        <td className="py-2.5 pr-4 font-medium text-slate-900">
                          {iw.suppliers?.name ?? '—'}
                          {iw.branches && (
                            <div className="text-xs text-slate-400">
                              {iw.branches.code}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pr-4 text-xs text-slate-600">
                          {fmtDate(iw.inward_date)}
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-xs text-slate-600">
                          {iw.truck_number || '—'}
                          {iw.supplier_dc_number && (
                            <div className="text-slate-400">
                              {iw.supplier_dc_number}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono text-xs text-slate-600">
                          {rows.length}
                          {offer > 0 && (
                            <div className="text-emerald-600">
                              +{offer.toLocaleString('en-IN')} free
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pr-4 text-right font-mono text-xs font-medium text-slate-900">
                          {formatINR(total)}
                        </td>
                        <td className="py-2.5 pr-4">
                          <span
                            className={
                              converted
                                ? 'rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-700'
                                : iw.status === 'cancelled'
                                  ? 'rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700'
                                  : 'rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700'
                            }
                          >
                            {converted
                              ? 'Converted'
                              : iw.status === 'cancelled'
                                ? 'Cancelled'
                                : 'Received'}
                          </span>
                          {invoice && (
                            <div className="mt-0.5 font-mono text-xs text-violet-600">
                              {invoice.invoice_number}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5">
                          {/* Conversion is offered only while the document is
                              still open. The RPC re-checks server-side. */}
                          {iw.status === 'received' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                openConvert(iw)
                              }}
                              className="rounded border border-violet-300 bg-violet-50 px-2 py-1 text-xs
                                         font-medium text-violet-700 transition hover:bg-violet-100"
                            >
                              Convert to invoice
                            </button>
                          )}
                        </td>
                      </tr>

                      {isOpen && (
                        <tr>
                          <td colSpan={8} className="bg-white/40 px-4 py-3">
                            <table className="w-full text-left text-xs">
                              <thead>
                                <tr className="text-slate-500">
                                  <th className="pb-1 pr-3 font-medium">#</th>
                                  <th className="pb-1 pr-3 font-medium">Item</th>
                                  <th className="pb-1 pr-3 text-right font-medium">
                                    Billed
                                  </th>
                                  <th className="pb-1 pr-3 text-right font-medium">
                                    Offer
                                  </th>
                                  <th className="pb-1 pr-3 text-right font-medium">
                                    Received
                                  </th>
                                  <th className="pb-1 pr-3 text-right font-medium">
                                    Rate
                                  </th>
                                  <th className="pb-1 text-right font-medium">
                                    Amount
                                  </th>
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
                                        {Number(r.billed_quantity).toLocaleString(
                                          'en-IN',
                                        )}
                                      </td>
                                      <td className="py-1 pr-3 text-right font-mono text-emerald-600">
                                        {Number(r.offer_quantity) > 0
                                          ? `+${Number(r.offer_quantity).toLocaleString('en-IN')}`
                                          : '—'}
                                      </td>
                                      <td className="py-1 pr-3 text-right font-mono font-medium">
                                        {Number(r.received_quantity).toLocaleString(
                                          'en-IN',
                                        )}{' '}
                                        <span className="text-slate-400">
                                          {r.unit_snapshot}
                                        </span>
                                      </td>
                                      <td className="py-1 pr-3 text-right font-mono">
                                        {Number(r.unit_rate).toLocaleString('en-IN', {
                                          minimumFractionDigits: 2,
                                        })}
                                      </td>
                                      <td className="py-1 text-right font-mono">
                                        {formatINR(
                                          Math.round(Number(r.total_amount) * 100),
                                        )}
                                      </td>
                                    </tr>
                                  ))}
                              </tbody>
                            </table>
                            {converted && (
                              <p className="mt-2 text-xs text-violet-700">
                                {invoice
                                  ? `Invoiced as ${invoice.invoice_number} on ${fmtDate(invoice.invoice_date)} — ${formatINR(Math.round(Number(invoice.total_amount) * 100))}. `
                                  : 'Converted to purchase. '}
                                This document is locked; amendments require a
                                debit or credit note.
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
                {inwards.length} inward{inwards.length === 1 ? '' : 's'} · click a
                row to see its lines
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

      {/* ============ Convert to invoice modal ============ */}
      {converting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-slate-900">
              Convert to purchase invoice
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {converting.inward_number} · {converting.suppliers?.name}
            </p>

            <div className="mt-4 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2">
              <p className="text-xs font-medium text-violet-900">
                This creates a financial liability
              </p>
              <p className="mt-0.5 text-xs text-violet-800">
                Stock already moved when the goods were received. This step
                records the payable and permanently locks the inward.
              </p>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label htmlFor="cv-number" className={labelClass}>
                  Supplier invoice number <span className="text-red-500">*</span>
                </label>
                <input
                  id="cv-number"
                  type="text"
                  value={convertForm.invoice_number}
                  onChange={(e) =>
                    setConvertForm((p) => ({ ...p, invoice_number: e.target.value }))
                  }
                  placeholder="SUP-INV-5521"
                  className={`${inputClass} font-mono placeholder:font-sans`}
                />
                <p className="mt-1 text-xs text-slate-400">
                  The supplier&apos;s own number. Unique per supplier.
                </p>
              </div>

              <div>
                <label htmlFor="cv-date" className={labelClass}>
                  Invoice date
                </label>
                <input
                  id="cv-date"
                  type="date"
                  value={convertForm.invoice_date}
                  onChange={(e) =>
                    setConvertForm((p) => ({ ...p, invoice_date: e.target.value }))
                  }
                  className={inputClass}
                />
              </div>

              <div className="rounded-lg bg-white/40 px-3 py-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-600">Invoice total</span>
                  <span className="font-mono font-bold text-slate-900">
                    {formatINR(
                      (converting.inward_line_items ?? []).reduce(
                        (sum, r) => sum + Math.round(Number(r.total_amount) * 100),
                        0,
                      ),
                    )}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Computed by the database from the line items — billed
                  quantities only, free goods excluded.
                </p>
              </div>
            </div>

            {convertError && (
              <p className="mt-3 text-sm font-medium text-red-600" role="alert">
                {convertError}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConverting(null)}
                className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applyConvert}
                disabled={convertBusy}
                className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white transition
                           hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {convertBusy ? 'Converting…' : 'Raise invoice'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
