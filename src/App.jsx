import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'

import Sidebar from './components/layout/Sidebar'
import Icon from './components/layout/Icon'
import { PAGE_META } from './lib/brand'
import { supabase } from './lib/supabaseClient'

import Auth from './components/Auth'
import Dashboard from './components/Dashboard'
import BranchManager from './components/BranchManager'
import LineManager from './components/LineManager'
import FarmerManager from './components/FarmerManager'
import ShedManager from './components/ShedManager'
import PlacementManager from './components/PlacementManager'
import SupplierManager from './components/SupplierManager'
import PurchaseInwardManager from './components/PurchaseInwardManager'
import FarmTransferManager from './components/FarmTransferManager'
import DailyLogManager from './components/DailyLogManager'
import SalesLiftingManager from './components/SalesLiftingManager'
import GCSchemeManager from './components/GCSchemeManager'
import GCSettlementManager from './components/GCSettlementManager'

// Route table. Keys match the ids in lib/brand.js NAV_GROUPS.
const SCREENS = {
  branches: BranchManager,
  lines: LineManager,
  farmers: FarmerManager,
  sheds: ShedManager,
  suppliers: SupplierManager,
  placements: PlacementManager,
  dailylogs: DailyLogManager,
  sales: SalesLiftingManager,
  inwards: PurchaseInwardManager,
  transfers: FarmTransferManager,
  gcschemes: GCSchemeManager,
  settlements: GCSettlementManager,
}

export default function App() {
  const [activeTab, setActiveTab] = useState('dashboard')
  const [navOpen, setNavOpen] = useState(false)

  // ---- Session ----------------------------------------------------------
  // `session === undefined` means "still checking". Distinguishing that from
  // `null` (definitely signed out) prevents the login screen flashing for a
  // moment on every page load while getSession() resolves.
  const [session, setSession] = useState(undefined)

  useEffect(() => {
    let active = true

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active) setSession(data.session ?? null)
      })
      .catch(() => {
        // A network failure here should not leave the app stuck on a spinner.
        if (active) setSession(null)
      })

    // Fires on sign-in, sign-out, token refresh and cross-tab changes, so the
    // UI follows the session without a reload.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
      if (!newSession) {
        // Reset navigation so the next user does not land on the previous
        // user's screen.
        setActiveTab('dashboard')
        setNavOpen(false)
      }
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  const handleSignOut = useCallback(async () => {
    // `local` revokes only this browser's session. It still calls the server,
    // but — crucially — supabase-js clears local storage even if that call
    // fails, so a network blip or an already-expired token cannot strand a
    // user inside the app with no way out.
    //
    // The server-side token is short-lived and RLS rejects it once expired,
    // so the security consequence of a failed server revoke is minimal
    // compared with the risk of an un-signoutable session.
    try {
      await supabase.auth.signOut({ scope: 'local' })
    } catch {
      // Ignore: the finally block below guarantees the UI signs out anyway.
    } finally {
      // Belt and braces. If signOut somehow left the session in place, drop it
      // ourselves so the gate re-renders <Auth />.
      setSession(null)
    }
  }, [])

  function go(tab) {
    setActiveTab(tab)
    setNavOpen(false)
  }

  // Escape closes the mobile drawer — expected behaviour for an overlay.
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') setNavOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const meta = PAGE_META[activeTab] ?? { title: activeTab, subtitle: '' }
  const Screen = SCREENS[activeTab]

  // ---- Gate -------------------------------------------------------------
  // Still resolving the stored session.
  if (session === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#f4f7fb] via-[#eef2f8] to-[#e8edf5]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-6 w-6 animate-spin text-[#2c4f73]" />
          <p className="text-xs text-[#5c7b9c]">Checking your session…</p>
        </div>
      </div>
    )
  }

  // No session: the login screen is the entire app.
  //
  // This is a convenience gate, not the security boundary. Anyone can edit
  // client-side state; what actually protects the data is RLS in Postgres,
  // which rejects unauthenticated requests regardless of what the UI renders.
  if (!session) {
    return <Auth />
  }

  return (
    <div className="relative min-h-screen">
      {/* ------------------------------------------------------------------
          Fixed backdrop.

          Frosted glass only reads as glass if there is something varied
          behind it to blur. These blobs are what the panels sample; without
          them backdrop-blur produces flat grey. Fixed, so content scrolls
          over a stationary field rather than dragging the blobs along.
         ------------------------------------------------------------------ */}
      <div
        className="pointer-events-none fixed inset-0 -z-10 bg-gradient-to-br from-[#f4f7fb] via-[#eef2f8] to-[#e8edf5]"
        aria-hidden="true"
      >
        <div className="absolute -left-32 top-[-10%] h-[32rem] w-[32rem] rounded-full bg-[#2c4f73]/10 blur-[100px]" />
        <div className="absolute right-[-8rem] top-[15%] h-[28rem] w-[28rem] rounded-full bg-[#e4a83c]/15 blur-[100px]" />
        <div className="absolute bottom-[-6rem] left-[35%] h-[26rem] w-[26rem] rounded-full bg-[#d80818]/[0.06] blur-[110px]" />
        <div className="absolute bottom-[20%] right-[10%] h-[20rem] w-[20rem] rounded-full bg-[#5c7b9c]/10 blur-[90px]" />
      </div>

      <Sidebar
        activeTab={activeTab}
        onSelect={go}
        open={navOpen}
        onClose={() => setNavOpen(false)}
        userEmail={session.user?.email}
        onSignOut={handleSignOut}
      />

      {/* Offset by the sidebar width on large screens. */}
      <div className="lg:pl-72">
        {/* ---------- Top bar ---------- */}
        <header className="sticky top-0 z-20 border-b border-white/50 bg-white/55 backdrop-blur-xl">
          <div className="flex items-center gap-4 px-5 py-4 sm:px-8">
            <button
              type="button"
              onClick={() => setNavOpen(true)}
              aria-label="Open navigation"
              className="rounded-lg border border-white/60 bg-white/50 p-2 text-[#2c4f73]
                         transition-all duration-300 hover:scale-105 hover:bg-white/80
                         hover:text-[#1d3557] active:scale-95 lg:hidden"
            >
              <Icon name="menu" className="h-5 w-5" />
            </button>

            <div className="min-w-0 flex-1">
              {/* key= restarts the fade whenever the destination changes, so
                  switching tabs feels like a transition, not a repaint. */}
              <h2
                key={activeTab}
                className="animate-[fadeIn_0.4s_ease-out] truncate text-lg font-bold tracking-tight text-[#1d3557]"
              >
                {meta.title}
              </h2>
              {meta.subtitle && (
                <p className="truncate text-xs text-[#5c7b9c]">{meta.subtitle}</p>
              )}
            </div>

            <span
              className="hidden shrink-0 items-center gap-2 rounded-full border border-emerald-500/25
                         bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-800
                         backdrop-blur-sm sm:inline-flex"
              title="Row Level Security is active; every request is authenticated."
            >
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
              </span>
              Secure session
            </span>
          </div>
        </header>

        {/* ---------- Content ---------- */}
        <main className="px-5 py-6 sm:px-8 sm:py-8">
          <div key={activeTab} className="mx-auto max-w-7xl animate-[fadeUp_0.45s_ease-out]">
            {activeTab === 'dashboard' ? (
              <Dashboard onNavigate={go} />
            ) : (
              /* The managers render their own bg-white section; this wrapper
                 supplies the frosted shell and clips it to the radius. */
              <div
                className="overflow-hidden rounded-2xl border border-white/70 bg-white/60
                           shadow-[0_8px_32px_-12px_rgba(29,53,87,0.18)] backdrop-blur-xl
                           transition-shadow duration-500
                           hover:shadow-[0_12px_40px_-12px_rgba(29,53,87,0.24)]"
              >
                {Screen ? <Screen /> : null}
              </div>
            )}
          </div>

          <footer className="mx-auto mt-8 max-w-7xl border-t border-white/60 pt-5">
            <p className="text-xs text-[#5c7b9c]">
              Happy Harvest Poultry ·{' '}
              <span className="italic">Growing Better Together</span>
            </p>
          </footer>
        </main>
      </div>
    </div>
  )
}
