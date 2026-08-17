/**
 * Happy Harvest Poultry — brand tokens.
 *
 * Centralised so a palette change is a one-file edit rather than a hunt
 * through every component.
 *
 * Palette sampled directly from the logo artwork:
 *   navy    #1d3557   crest outline  — used at reduced weight, never full-bleed
 *   gold    #e4a83c   sunburst       — accents, active states, key figures
 *   red     #d80818   comb & wattle  — sparingly: destructive + live indicators
 *   mist    #c0ccd8   plumage shade  — hairlines and muted text
 *
 * The navy is deliberately lightened and made translucent in the UI. Solid
 * #1d3557 across a full sidebar reads far heavier than it does inside a small
 * crest, so surfaces use slate-tinted glass with a navy wash behind it.
 */

export const COLORS = {
  navy: '#1d3557',
  navySoft: '#2c4f73',
  navyMist: '#5c7b9c',
  gold: '#e4a83c',
  goldDeep: '#c88f28',
  red: '#d80818',
  redSoft: '#e34a52',
  mist: '#c0ccd8',
}

/**
 * Frosted-glass surface recipes. Kept as strings so every panel picks up the
 * same blur radius and border treatment.
 *
 * NOTE: backdrop-blur needs something behind it to sample, which is why the
 * page paints a fixed gradient + colour blobs beneath the scrolling content.
 */
export const GLASS = {
  panel:
    'bg-white/65 backdrop-blur-xl border border-white/70 ' +
    'shadow-[0_8px_32px_-12px_rgba(29,53,87,0.18)]',
  panelHover:
    'hover:bg-white/80 hover:border-white/90 ' +
    'hover:shadow-[0_12px_40px_-10px_rgba(29,53,87,0.25)]',
  sidebar: 'bg-[#12304f]/85 backdrop-blur-2xl border-r border-white/10',
  bar: 'bg-white/60 backdrop-blur-xl border-b border-white/60',
}

export const BRAND = {
  name: 'Happy Harvest Poultry',
  shortName: 'Happy Harvest',
  tagline: 'Growing Better Together',
  logo: `${import.meta.env.BASE_URL}logo.png`,
}

/** Navigation, grouped so twelve destinations stay scannable. */
export const NAV_GROUPS = [
  {
    id: 'overview',
    label: null, // no heading above the first group
    items: [{ id: 'dashboard', label: 'Dashboard', icon: 'grid' }],
  },
  {
    id: 'masters',
    label: 'Master Data',
    items: [
      { id: 'branches', label: 'Branches', icon: 'building' },
      { id: 'lines', label: 'Lines', icon: 'route' },
      { id: 'farmers', label: 'Farmers', icon: 'user' },
      { id: 'sheds', label: 'Sheds', icon: 'home' },
      { id: 'suppliers', label: 'Suppliers', icon: 'truck' },
    ],
  },
  {
    id: 'operations',
    label: 'Operations',
    items: [
      { id: 'placements', label: 'Placements', icon: 'calendar' },
      { id: 'dailylogs', label: 'Daily Logs', icon: 'clipboard' },
      { id: 'sales', label: 'Sales Lifting', icon: 'scale' },
    ],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    items: [
      { id: 'inwards', label: 'Purchases (Inward)', icon: 'inbox' },
      { id: 'transfers', label: 'Farm Transfers', icon: 'arrows' },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    items: [
      { id: 'gcschemes', label: 'GC Schemes', icon: 'layers' },
      { id: 'settlements', label: 'Settlements', icon: 'rupee' },
    ],
  },
]

/** Flat lookup for page titles and subtitles. */
export const PAGE_META = {
  dashboard: {
    title: 'Dashboard',
    subtitle: 'Operational overview across every branch',
  },
  branches: { title: 'Branches', subtitle: 'Regional operating units' },
  lines: { title: 'Lines', subtitle: 'Field routes within a branch' },
  farmers: { title: 'Farmers', subtitle: 'Contract growers' },
  sheds: { title: 'Sheds', subtitle: 'Physical houses on a farm' },
  suppliers: { title: 'Suppliers', subtitle: 'Vendor master' },
  placements: { title: 'Placements', subtitle: 'Flock cycles' },
  dailylogs: {
    title: 'Daily Logs',
    subtitle: 'Mortality, feed and body weight',
  },
  sales: { title: 'Sales Lifting', subtitle: 'Weighbridge dispatch' },
  inwards: {
    title: 'Purchases — Goods Inward',
    subtitle: 'Step 1 of the two-step procurement workflow',
  },
  transfers: {
    title: 'Farm Transfers',
    subtitle: 'Material issued from central stock to a flock',
  },
  gcschemes: { title: 'GC Schemes', subtitle: 'Contract terms and payout slabs' },
  settlements: { title: 'GC Settlements', subtitle: 'Financial close of a flock' },
}

export const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items)
