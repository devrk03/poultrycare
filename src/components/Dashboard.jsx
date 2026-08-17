import { useCallback, useEffect, useState } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  AlertTriangle,
  Bird,
  ClipboardList,
  IndianRupee,
  RefreshCw,
  Scale,
  TrendingDown,
  TrendingUp,
  Truck,
  Warehouse,
  Wheat,
} from 'lucide-react'

import { supabase } from '../lib/supabaseClient'
import { BRAND } from '../lib/brand'

/**
 * Analytics dashboard.
 *
 * All aggregation happens in Postgres (views dashboard_kpis,
 * monthly_performance, branch_capacity from migration 0013). The component
 * fetches three small result sets rather than reducing thousands of rows in
 * the browser, so the same numbers appear anywhere else they are needed.
 *
 * Chart palette is intentionally independent of the navy/gold app chrome —
 * categorical series need to be told apart, which brand colours alone cannot
 * do. The FCR chart is the exception: the brief specifies navy and gold.
 */

// Cobb-430y breed standard band.
const FCR_TARGET_LOW = 1.42
const FCR_TARGET_HIGH = 1.45
const FCR_TARGET_MID = 1.435

const CHART = {
  fcrActual: '#1d3557',
  fcrTarget: '#e4a83c',
  revenue: '#0ea5e9',
  cost: '#f97316',
  payout: '#8b5cf6',
  margin: '#10b981',
  branch: ['#0ea5e9', '#8b5cf6', '#f59e0b', '#10b981', '#ef4444', '#6366f1'],
}

const nf = new Intl.NumberFormat('en-IN')

function inr(v, digits = 0) {
  const n = Number(v ?? 0)
  if (!Number.isFinite(n)) return '—'
  if (Math.abs(n) >= 1e7) return `₹${(n / 1e7).toFixed(2)} Cr`
  if (Math.abs(n) >= 1e5) return `₹${(n / 1e5).toFixed(2)} L`
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: digits })}`
}

/* -------------------------------------------------------------------------- */
/* KPI card                                                                    */
/* -------------------------------------------------------------------------- */

function KpiCard({ icon: IconCmp, label, value, sub, trend, accent, loading }) {
  const accents = {
    navy: 'bg-[#1d3557]/10 text-[#1d3557] ring-[#1d3557]/15',
    gold: 'bg-[#e4a83c]/15 text-[#a97a08] ring-[#e4a83c]/25',
    red: 'bg-[#d80818]/10 text-[#b0121e] ring-[#d80818]/20',
    mist: 'bg-[#c0ccd8]/25 text-[#5c7b9c] ring-[#c0ccd8]/40',
  }
  return (
    <div
      className="group relative overflow-hidden rounded-xl border border-white/70
                 bg-white/55 p-5 backdrop-blur-xl
                 shadow-[0_8px_32px_-14px_rgba(29,53,87,0.18)]
                 transition-all duration-500 ease-out
                 hover:-translate-y-1 hover:border-white/90 hover:bg-white/75
                 hover:shadow-[0_16px_40px_-12px_rgba(29,53,87,0.28)]"
    >
      <div
        className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full
                   bg-[#e4a83c]/0 blur-2xl transition-all duration-700
                   group-hover:bg-[#e4a83c]/25"
        aria-hidden="true"
      />
      <div className="relative flex items-start justify-between">
        <div
          className={`rounded-lg p-2.5 ring-1 transition-transform duration-500
                      group-hover:scale-110 ${accents[accent] ?? accents.navy}`}
        >
          <IconCmp className="h-5 w-5" strokeWidth={2} />
        </div>
        {trend && !loading && (
          <span
            className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold
                        ${
                          trend.good
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-[#d80818]/10 text-[#b0121e]'
                        }`}
          >
            {trend.good ? (
              <TrendingUp className="h-3 w-3" />
            ) : (
              <TrendingDown className="h-3 w-3" />
            )}
            {trend.label}
          </span>
        )}
      </div>

      <p className="relative mt-4 text-xs font-medium uppercase tracking-wide text-[#5c7b9c]">
        {label}
      </p>
      <p className="relative mt-1 font-mono text-2xl font-bold text-[#1d3557]">
        {loading ? (
          <span className="inline-block h-7 w-24 animate-pulse rounded bg-[#c0ccd8]/50" />
        ) : (
          value
        )}
      </p>
      {sub && <p className="relative mt-1 text-xs text-[#5c7b9c]/80">{sub}</p>}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Chart shell + tooltips                                                      */
/* -------------------------------------------------------------------------- */

function Panel({ title, subtitle, children, right }) {
  return (
    <div
      className="rounded-xl border border-white/70 bg-white/55 p-5 backdrop-blur-xl
                 shadow-[0_8px_32px_-14px_rgba(29,53,87,0.18)]
                 transition-shadow duration-500
                 hover:shadow-[0_12px_36px_-12px_rgba(29,53,87,0.24)]"
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[#1d3557]">{title}</h3>
          {subtitle && (
            <p className="mt-0.5 text-xs text-[#5c7b9c]">{subtitle}</p>
          )}
        </div>
        {right}
      </div>
      {children}
    </div>
  )
}

const tipBox =
  'rounded-lg border border-white/80 bg-white/95 px-3 py-2 shadow-lg backdrop-blur-xl'

function FcrTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  const variance = d.avg_fcr - FCR_TARGET_MID
  const over = variance > 0
  return (
    <div className={tipBox}>
      <p className="text-xs font-semibold text-[#1d3557]">{d.month_full ?? label}</p>
      <dl className="mt-1.5 space-y-1 text-[11px]">
        <div className="flex justify-between gap-6">
          <dt className="text-[#5c7b9c]">Actual FCR</dt>
          <dd className="font-mono font-semibold text-[#1d3557]">
            {d.avg_fcr?.toFixed(3)}
          </dd>
        </div>
        <div className="flex justify-between gap-6">
          <dt className="text-[#5c7b9c]">Breed standard</dt>
          <dd className="font-mono text-[#a97a08]">
            {FCR_TARGET_LOW}–{FCR_TARGET_HIGH}
          </dd>
        </div>
        <div className="flex justify-between gap-6">
          <dt className="text-[#5c7b9c]">Variance</dt>
          <dd
            className={`font-mono font-semibold ${
              over ? 'text-[#b0121e]' : 'text-emerald-700'
            }`}
          >
            {over ? '+' : ''}
            {variance.toFixed(3)} {over ? '(over)' : '(under)'}
          </dd>
        </div>
        <div className="flex justify-between gap-6 border-t border-slate-100 pt-1">
          <dt className="text-[#5c7b9c]">Liveability</dt>
          <dd className="font-mono text-[#1d3557]">
            {d.avg_liveability?.toFixed(2)}%
          </dd>
        </div>
        <div className="flex justify-between gap-6">
          <dt className="text-[#5c7b9c]">Batches</dt>
          <dd className="font-mono text-[#1d3557]">{d.batches}</dd>
        </div>
      </dl>
    </div>
  )
}

function MoneyTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div className={tipBox}>
      <p className="text-xs font-semibold text-[#1d3557]">{d.month_full ?? label}</p>
      <dl className="mt-1.5 space-y-1 text-[11px]">
        {payload.map((p) => (
          <div key={p.dataKey} className="flex justify-between gap-6">
            <dt className="flex items-center gap-1.5 text-[#5c7b9c]">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: p.color }}
              />
              {p.name}
            </dt>
            <dd className="font-mono font-semibold text-[#1d3557]">
              {inr(p.value)}
            </dd>
          </div>
        ))}
        <div className="flex justify-between gap-6 border-t border-slate-100 pt-1">
          <dt className="text-[#5c7b9c]">Company margin</dt>
          <dd
            className={`font-mono font-semibold ${
              d.net_margin >= 0 ? 'text-emerald-700' : 'text-[#b0121e]'
            }`}
          >
            {inr(d.net_margin)}
          </dd>
        </div>
      </dl>
    </div>
  )
}

function BranchTooltip({ active, payload }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  const util =
    d.total_capacity > 0
      ? ((d.live_birds / d.total_capacity) * 100).toFixed(1)
      : '0.0'
  return (
    <div className={tipBox}>
      <p className="text-xs font-semibold text-[#1d3557]">{d.branch_name}</p>
      <dl className="mt-1.5 space-y-1 text-[11px]">
        <div className="flex justify-between gap-6">
          <dt className="text-[#5c7b9c]">Capacity</dt>
          <dd className="font-mono text-[#1d3557]">
            {nf.format(d.total_capacity)} birds
          </dd>
        </div>
        <div className="flex justify-between gap-6">
          <dt className="text-[#5c7b9c]">Live now</dt>
          <dd className="font-mono text-[#1d3557]">
            {nf.format(d.live_birds)} birds
          </dd>
        </div>
        <div className="flex justify-between gap-6">
          <dt className="text-[#5c7b9c]">Utilisation</dt>
          <dd className="font-mono font-semibold text-[#a97a08]">{util}%</dd>
        </div>
        <div className="flex justify-between gap-6 border-t border-slate-100 pt-1">
          <dt className="text-[#5c7b9c]">Sheds / farmers</dt>
          <dd className="font-mono text-[#1d3557]">
            {d.shed_count} / {d.farmer_count}
          </dd>
        </div>
      </dl>
    </div>
  )
}

function ChartEmpty({ message }) {
  return (
    <div className="flex h-[280px] items-center justify-center rounded-lg bg-white/40">
      <p className="text-xs text-[#5c7b9c]">{message}</p>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Dashboard                                                                   */
/* -------------------------------------------------------------------------- */

export default function Dashboard({ onNavigate }) {
  const [kpis, setKpis] = useState(null)
  const [monthly, setMonthly] = useState([])
  const [branches, setBranches] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)

    const [k, m, b] = await Promise.all([
      supabase.from('dashboard_kpis').select('*').maybeSingle(),
      supabase
        .from('monthly_performance')
        .select('*')
        .order('month_key', { ascending: true }),
      supabase
        .from('branch_capacity')
        .select('*')
        .order('total_capacity', { ascending: false }),
    ])

    const failed = [k, m, b].find((r) => r.error)
    if (failed) {
      // Most likely cause is migration 0013 not having been applied yet.
      setError(failed.error.message)
      setLoading(false)
      return
    }

    // Postgres numerics arrive as strings over PostgREST; charts need numbers.
    const num = (v) => (v === null || v === undefined ? null : Number(v))

    setKpis(
      k.data
        ? Object.fromEntries(
            Object.entries(k.data).map(([key, val]) => [key, num(val)]),
          )
        : null,
    )
    setMonthly(
      (m.data ?? []).map((r) => ({
        ...r,
        avg_fcr: num(r.avg_fcr),
        avg_liveability: num(r.avg_liveability),
        sold_weight_mt: num(r.sold_weight_mt),
        revenue: num(r.revenue),
        input_cost: num(r.input_cost),
        gc_payout: num(r.gc_payout),
        net_margin: num(r.net_margin),
        batches: num(r.batches),
        target_fcr: FCR_TARGET_MID,
      })),
    )
    setBranches(
      (b.data ?? []).map((r) => ({
        ...r,
        total_capacity: num(r.total_capacity),
        live_birds: num(r.live_birds),
        shed_count: num(r.shed_count),
        farmer_count: num(r.farmer_count),
      })),
    )
    setLoading(false)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  // Latest vs previous month, for the KPI trend chips.
  const last = monthly[monthly.length - 1]
  const prev = monthly[monthly.length - 2]
  const fcrTrend =
    last && prev
      ? {
          // Lower FCR is better, so a fall is the good direction.
          good: last.avg_fcr <= prev.avg_fcr,
          label: `${last.avg_fcr <= prev.avg_fcr ? '' : '+'}${(
            last.avg_fcr - prev.avg_fcr
          ).toFixed(3)}`,
        }
      : null
  const revTrend =
    last && prev && prev.revenue > 0
      ? {
          good: last.revenue >= prev.revenue,
          label: `${last.revenue >= prev.revenue ? '+' : ''}${(
            ((last.revenue - prev.revenue) / prev.revenue) *
            100
          ).toFixed(0)}%`,
        }
      : null

  const util = kpis?.capacity_utilisation_pct ?? 0

  if (error) {
    return (
      <div className="rounded-xl border border-[#d80818]/25 bg-[#d80818]/[0.06] p-6 backdrop-blur-md">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#b0121e]" />
          <div>
            <p className="text-sm font-semibold text-[#b0121e]">
              Analytics data could not be loaded
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#8a1520]">
              {error}
            </p>
            <p className="mt-2 text-xs text-[#5c7b9c]">
              The dashboard reads the views <code>dashboard_kpis</code>,{' '}
              <code>monthly_performance</code> and <code>branch_capacity</code>.
              Apply migrations <code>0012</code> and <code>0013</code> if you
              have not already.
            </p>
            <button
              type="button"
              onClick={load}
              className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[#1d3557] px-3 py-1.5
                         text-xs font-medium text-white transition hover:bg-[#2c4f73]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* ---------------- Hero ---------------- */}
      <div
        className="relative overflow-hidden rounded-2xl border border-white/15
                   bg-gradient-to-br from-[#1d3557]/92 via-[#25507f]/88 to-[#1d3557]/92
                   p-8 backdrop-blur-xl shadow-[0_12px_40px_-12px_rgba(29,53,87,0.35)]"
      >
        <div
          className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-[#e4a83c]/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 left-1/4 h-56 w-56 rounded-full bg-[#d80818]/10 blur-3xl"
          aria-hidden="true"
        />
        <img
          src={BRAND.logo}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-8 right-6 hidden h-56 w-56 object-contain opacity-[0.07] sm:block"
        />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#f0be5e]">
              Happy Harvest Poultry
            </p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-white">
              Operations Analytics
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/70">
              Six months of contract broiler performance — flock efficiency,
              financial throughput and branch reach, aggregated live from the
              operational ledger.
            </p>
            <p className="mt-4 text-sm italic text-[#f0be5e]/80">
              Growing Better Together
            </p>
          </div>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/10
                       px-3 py-2 text-xs font-medium text-white backdrop-blur-sm
                       transition-all duration-300 hover:bg-white/20"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* ---------------- KPI row ---------------- */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={Bird}
          accent="navy"
          label="Active bird population"
          value={nf.format(kpis?.live_birds ?? 0)}
          sub={`${kpis?.live_flocks ?? 0} flocks under grow-out`}
          loading={loading}
        />
        <KpiCard
          icon={Warehouse}
          accent="gold"
          label="Sheds & utilisation"
          value={`${kpis?.occupied_sheds ?? 0}/${kpis?.total_sheds ?? 0}`}
          sub={`${util}% of ${nf.format(kpis?.total_capacity ?? 0)} bird capacity`}
          loading={loading}
        />
        <KpiCard
          icon={Scale}
          accent="mist"
          label="Cumulative meat produced"
          value={`${nf.format(kpis?.meat_produced_mt ?? 0)} MT`}
          sub={`across ${kpis?.delivery_count ?? 0} weighbridge deliveries`}
          loading={loading}
        />
        <KpiCard
          icon={IndianRupee}
          accent="navy"
          label="Total sales revenue"
          value={`₹${(kpis?.revenue_lakhs ?? 0).toFixed(2)} L`}
          sub={`${inr(kpis?.total_gc_paid)} paid to growers`}
          trend={revTrend}
          loading={loading}
        />
      </div>

      {/* ---------------- Chart 1: FCR vs breed standard ---------------- */}
      <Panel
        title="Operational efficiency — Feed Conversion Ratio"
        subtitle="Monthly average FCR against the Cobb-430y breed standard. Lower is better."
        right={
          fcrTrend && (
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                fcrTrend.good
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-[#d80818]/10 text-[#b0121e]'
              }`}
            >
              {fcrTrend.good ? 'Improving' : 'Worsening'} {fcrTrend.label}
            </span>
          )
        }
      >
        {loading ? (
          <ChartEmpty message="Loading…" />
        ) : monthly.length === 0 ? (
          <ChartEmpty message="No settled flocks yet — settle a lifted flock to populate this chart." />
        ) : (
          <ResponsiveContainer width="100%" height={300}>
            <LineChart
              data={monthly}
              margin={{ top: 8, right: 16, bottom: 4, left: -8 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#c0ccd8" opacity={0.4} />
              {/* Shaded breed-standard band, so "good" is visible at a glance. */}
              <ReferenceArea
                y1={FCR_TARGET_LOW}
                y2={FCR_TARGET_HIGH}
                fill={CHART.fcrTarget}
                fillOpacity={0.22}
                stroke={CHART.fcrTarget}
                strokeOpacity={0.35}
                label={{
                  value: 'Breed standard',
                  position: 'insideBottomLeft',
                  fontSize: 10,
                  fill: '#a97a08',
                }}
              />
              <XAxis
                dataKey="month_label"
                tick={{ fontSize: 12, fill: '#5c7b9c' }}
                axisLine={{ stroke: '#c0ccd8' }}
                tickLine={false}
              />
              <YAxis
                domain={[1.35, 1.70]}
                tick={{ fontSize: 12, fill: '#5c7b9c' }}
                axisLine={false}
                tickLine={false}
                width={52}
              />
              <Tooltip content={<FcrTooltip />} />
              <Legend
                wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                iconType="line"
              />
              <Line
                type="monotone"
                dataKey="avg_fcr"
                name="Actual FCR"
                stroke={CHART.fcrActual}
                strokeWidth={2.5}
                dot={{ r: 4, fill: CHART.fcrActual }}
                activeDot={{ r: 6 }}
              />
              <Line
                type="monotone"
                dataKey="target_fcr"
                name="Breed standard (1.42–1.45)"
                stroke={CHART.fcrTarget}
                strokeWidth={2}
                strokeDasharray="6 4"
                dot={false}
                activeDot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </Panel>

      {/* ---------------- Charts 2 & 3 ---------------- */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <div className="xl:col-span-3">
          <Panel
            title="Monthly financials"
            subtitle="Sales revenue against production inputs and grower payouts."
          >
            {loading ? (
              <ChartEmpty message="Loading…" />
            ) : monthly.length === 0 ? (
              <ChartEmpty message="No financial history yet." />
            ) : (
              <ResponsiveContainer width="100%" height={300}>
                <AreaChart
                  data={monthly}
                  margin={{ top: 8, right: 16, bottom: 4, left: 4 }}
                >
                  <defs>
                    <linearGradient id="gRev" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={CHART.revenue} stopOpacity={0.35} />
                      <stop offset="95%" stopColor={CHART.revenue} stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="gCost" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={CHART.cost} stopOpacity={0.3} />
                      <stop offset="95%" stopColor={CHART.cost} stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="gPay" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={CHART.payout} stopOpacity={0.3} />
                      <stop offset="95%" stopColor={CHART.payout} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#c0ccd8" opacity={0.4} />
                  <XAxis
                    dataKey="month_label"
                    tick={{ fontSize: 12, fill: '#5c7b9c' }}
                    axisLine={{ stroke: '#c0ccd8' }}
                    tickLine={false}
                  />
                  <YAxis
                    tickFormatter={(v) => `${(v / 100000).toFixed(0)}L`}
                    tick={{ fontSize: 12, fill: '#5c7b9c' }}
                    axisLine={false}
                    tickLine={false}
                    width={48}
                  />
                  <Tooltip content={<MoneyTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                  {/* Not stacked: revenue must be readable against the costs
                      it has to cover, and stacking would imply they sum. */}
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    name="Sales revenue"
                    stroke={CHART.revenue}
                    strokeWidth={2}
                    fill="url(#gRev)"
                  />
                  <Area
                    type="monotone"
                    dataKey="input_cost"
                    name="Production input cost"
                    stroke={CHART.cost}
                    strokeWidth={2}
                    fill="url(#gCost)"
                  />
                  <Area
                    type="monotone"
                    dataKey="gc_payout"
                    name="Farmer GC payout"
                    stroke={CHART.payout}
                    strokeWidth={2}
                    fill="url(#gPay)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </Panel>
        </div>

        <div className="xl:col-span-2">
          <Panel
            title="Branch reach & capacity"
            subtitle="Bird capacity split across operating branches."
          >
            {loading ? (
              <ChartEmpty message="Loading…" />
            ) : branches.length === 0 ? (
              <ChartEmpty message="No branches configured." />
            ) : (
              <>
                <ResponsiveContainer width="100%" height={220}>
                  <PieChart>
                    <Pie
                      data={branches}
                      dataKey="total_capacity"
                      nameKey="branch_name"
                      innerRadius={58}
                      outerRadius={92}
                      paddingAngle={3}
                      stroke="none"
                    >
                      {branches.map((b, i) => (
                        <Cell
                          key={b.branch_id ?? i}
                          fill={CHART.branch[i % CHART.branch.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip content={<BranchTooltip />} />
                  </PieChart>
                </ResponsiveContainer>

                {/* Legend as a table: the donut shows share, these give the
                    absolute numbers people actually act on. */}
                <ul className="mt-3 space-y-2">
                  {branches.map((b, i) => {
                    const pct =
                      b.total_capacity > 0
                        ? (b.live_birds / b.total_capacity) * 100
                        : 0
                    return (
                      <li key={b.branch_id ?? i} className="text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 text-[#1d3557]">
                            <span
                              className="inline-block h-2.5 w-2.5 rounded-full"
                              style={{
                                backgroundColor:
                                  CHART.branch[i % CHART.branch.length],
                              }}
                            />
                            {b.branch_name}
                          </span>
                          <span className="font-mono text-[#5c7b9c]">
                            {nf.format(b.total_capacity)}
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#c0ccd8]/35">
                          <div
                            className="h-full rounded-full transition-all duration-700"
                            style={{
                              width: `${Math.min(pct, 100)}%`,
                              backgroundColor:
                                CHART.branch[i % CHART.branch.length],
                            }}
                          />
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </Panel>
        </div>
      </div>

      {/* ---------------- Throughput ---------------- */}
      <Panel
        title="Monthly throughput"
        subtitle="Live weight sold per month, in metric tons."
      >
        {loading ? (
          <ChartEmpty message="Loading…" />
        ) : monthly.length === 0 ? (
          <ChartEmpty message="No deliveries recorded yet." />
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <BarChart
              data={monthly}
              margin={{ top: 8, right: 16, bottom: 4, left: -8 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#c0ccd8" opacity={0.4} vertical={false} />
              <XAxis
                dataKey="month_label"
                tick={{ fontSize: 12, fill: '#5c7b9c' }}
                axisLine={{ stroke: '#c0ccd8' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 12, fill: '#5c7b9c' }}
                axisLine={false}
                tickLine={false}
                width={44}
                tickFormatter={(v) => `${v}`}
              />
              <Tooltip
                cursor={{ fill: '#e4a83c', fillOpacity: 0.08 }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null
                  const d = payload[0].payload
                  return (
                    <div className={tipBox}>
                      <p className="text-xs font-semibold text-[#1d3557]">
                        {d.month_full}
                      </p>
                      <p className="mt-1 text-[11px] text-[#5c7b9c]">
                        <span className="font-mono font-semibold text-[#1d3557]">
                          {d.sold_weight_mt?.toFixed(2)} MT
                        </span>{' '}
                        from {d.batches} batch{d.batches === 1 ? '' : 'es'}
                      </p>
                      <p className="text-[11px] text-[#5c7b9c]">
                        {nf.format(d.birds_delivered)} birds delivered
                      </p>
                    </div>
                  )
                }}
              />
              <Bar
                dataKey="sold_weight_mt"
                name="Live weight sold (MT)"
                fill={CHART.margin}
                radius={[6, 6, 0, 0]}
                maxBarSize={54}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </Panel>

      {/* ---------------- Quick actions ---------------- */}
      <div
        className="rounded-xl border border-white/70 bg-white/55 p-6 backdrop-blur-xl
                   shadow-[0_8px_32px_-14px_rgba(29,53,87,0.18)]"
      >
        <h3 className="text-sm font-semibold text-[#1d3557]">Quick actions</h3>
        <p className="mt-0.5 text-xs text-[#5c7b9c]">
          Jump straight to the screens used most often.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { id: 'placements', label: 'Schedule a placement', icon: Bird },
            { id: 'dailylogs', label: 'Log daily data', icon: ClipboardList },
            { id: 'transfers', label: 'Issue feed', icon: Wheat },
            { id: 'sales', label: 'Record a lifting', icon: Truck },
          ].map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => onNavigate?.(l.id)}
              className="group flex items-center gap-3 rounded-lg border border-white/70
                         bg-white/40 px-4 py-3 text-left text-sm font-medium text-[#2c4f73]
                         backdrop-blur-sm transition-all duration-300 ease-out
                         hover:-translate-y-0.5 hover:border-[#e4a83c]/60 hover:bg-white/70
                         hover:text-[#1d3557] hover:shadow-[0_8px_20px_-8px_rgba(29,53,87,0.25)]"
            >
              <span
                className="rounded-md bg-[#c0ccd8]/30 p-2 text-[#5c7b9c] transition-all duration-300
                           group-hover:scale-110 group-hover:bg-[#e4a83c]/25 group-hover:text-[#a97a08]"
              >
                <l.icon className="h-4 w-4" />
              </span>
              {l.label}
            </button>
          ))}
        </div>
      </div>

      {/* ---------------- Demo-data notice ---------------- */}
      <div className="rounded-xl border border-[#e4a83c]/30 bg-[#e4a83c]/[0.09] px-5 py-4 backdrop-blur-md">
        <p className="text-sm font-semibold text-[#8a6205]">
          Demonstration data
        </p>
        <p className="mt-1 text-xs leading-relaxed text-[#8a6205]/85">
          The figures above come from the synthetic six-month history loaded by
          setup part 4. Clear those records before entering live farmer or
          settlement data.
        </p>
      </div>

    </div>
  )
}
