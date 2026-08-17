import { useState } from 'react'
import { LogOut } from 'lucide-react'
import Icon from './Icon'
import { BRAND, NAV_GROUPS } from '../../lib/brand'

/**
 * Fixed left navigation — frosted glass over the page gradient.
 *
 * The navy from the logo is used at ~85% opacity with a heavy backdrop blur
 * rather than as a solid fill. At full strength across a 288px column it
 * overwhelms everything to its right; translucent, it reads as depth instead
 * of weight. Gold marks the active row, red is reserved for the live dot.
 */
export default function Sidebar({
  activeTab,
  onSelect,
  open,
  onClose,
  userEmail,
  onSignOut,
}) {
  // Graceful fallback: if the logo file is missing the monogram renders
  // instead, so a missing asset never leaves a broken-image icon.
  const [logoOk, setLogoOk] = useState(true)
  const [signingOut, setSigningOut] = useState(false)

  async function handleSignOut() {
    setSigningOut(true)
    try {
      await onSignOut?.()
    } finally {
      // If sign-out fails the component stays mounted, so re-enable the button
      // rather than leaving it stuck in a spinner.
      setSigningOut(false)
    }
  }

  // Initials for the avatar chip: "ramesh.sahoo@x.in" -> "RS".
  const initials = (userEmail || '')
    .split('@')[0]
    .split(/[.\-_+]/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || 'HH'

  return (
    <>
      {/* Mobile backdrop */}
      {open && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={onClose}
          className="fixed inset-0 z-30 bg-[#1d3557]/30 backdrop-blur-md
                     transition-opacity duration-300 lg:hidden"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col
                    border-r border-white/10 bg-[#1d3557]/92 backdrop-blur-2xl
                    shadow-[0_0_60px_-15px_rgba(29,53,87,0.5)]
                    transition-transform duration-300 ease-out
                    ${open ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0`}
      >
        {/* Ambient colour wash sampled from the crest — gold high, red low. */}
        <div
          className="pointer-events-none absolute -left-16 -top-20 h-56 w-56 rounded-full bg-[#e4a83c]/15 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -right-16 h-56 w-56 rounded-full bg-[#d80818]/10 blur-3xl"
          aria-hidden="true"
        />

        {/* ---------- Brand header ---------- */}
        <div className="relative border-b border-white/10 px-5 py-6">
          <div className="relative flex items-center gap-3">
            {logoOk ? (
              <img
                src={BRAND.logo}
                alt=""
                onError={() => setLogoOk(false)}
                /* object-contain, not cover: the crest is a shield silhouette
                   and cover would clip its points. */
                className="h-12 w-12 shrink-0 object-contain
                           drop-shadow-[0_2px_8px_rgba(228,168,60,0.35)]
                           transition-transform duration-500 hover:scale-105"
              />
            ) : (
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl
                           bg-gradient-to-br from-[#e4a83c] to-[#c88f28] font-bold text-[#1d3557]
                           shadow-lg ring-1 ring-white/20"
              >
                HH
              </div>
            )}

            <div className="min-w-0">
              <h1 className="truncate text-[15px] font-bold leading-tight tracking-tight text-white">
                {BRAND.name}
              </h1>
              <p className="mt-0.5 text-[11px] italic leading-tight text-[#f0be5e]">
                {BRAND.tagline}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="absolute right-3 top-3 rounded-lg p-1.5 text-white/75
                       transition-all duration-300 hover:rotate-90 hover:bg-white/10
                       hover:text-white lg:hidden"
          >
            <Icon name="close" className="h-5 w-5" />
          </button>
        </div>

        {/* ---------- Navigation ---------- */}
        <nav
          className="relative flex-1 overflow-y-auto px-3 py-4"
          aria-label="Main navigation"
        >
          {NAV_GROUPS.map((group) => (
            <div key={group.id} className="mb-5 last:mb-0">
              {group.label && (
                <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-widest text-white/60">
                  {group.label}
                </p>
              )}

              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const isActive = activeTab === item.id
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onSelect(item.id)}
                        aria-current={isActive ? 'page' : undefined}
                        className={`group relative flex w-full items-center gap-3
                                    overflow-hidden rounded-lg px-3 py-2.5 text-sm
                                    transition-all duration-300 ease-out
                                    ${
                                      isActive
                                        ? 'bg-white/10 font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-sm'
                                        : 'font-medium text-white/80 hover:translate-x-1 hover:bg-white/[0.07] hover:text-white'
                                    }`}
                      >
                        {/* Gold wash behind the active row. */}
                        <span
                          className={`pointer-events-none absolute inset-0 bg-gradient-to-r
                                      from-[#e4a83c]/20 via-[#e4a83c]/5 to-transparent
                                      transition-opacity duration-500
                                      ${isActive ? 'opacity-100' : 'opacity-0'}`}
                          aria-hidden="true"
                        />
                        {/* Gold left-edge accent — grows in rather than blinking. */}
                        <span
                          className={`absolute left-0 top-1/2 w-[3px] -translate-y-1/2 rounded-r-full
                                      bg-[#e4a83c] shadow-[0_0_10px_rgba(228,168,60,0.7)]
                                      transition-all duration-300 ease-out
                                      ${isActive ? 'h-7 opacity-100' : 'h-0 opacity-0'}`}
                          aria-hidden="true"
                        />
                        <Icon
                          name={item.icon}
                          className={`relative h-[18px] w-[18px] shrink-0 transition-all duration-300
                                      ${
                                        isActive
                                          ? 'scale-110 text-[#f0be5e]'
                                          : 'text-white/70 group-hover:scale-110 group-hover:text-[#f0be5e]'
                                      }`}
                        />
                        <span className="relative truncate">{item.label}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* ---------- Footer ---------- */}
        <div className="relative border-t border-white/10 bg-white/[0.03] px-4 py-4">
          <div className="flex items-center gap-3 px-1">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full
                         bg-gradient-to-br from-[#e4a83c]/25 to-[#e4a83c]/5
                         text-xs font-semibold text-[#f0be5e] ring-1 ring-white/10"
            >
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-white" title={userEmail}>
                {userEmail || 'Signed in'}
              </p>
              <p className="flex items-center gap-1.5 truncate text-[10px] text-white/65">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
                </span>
                Signed in
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="group mt-3 flex w-full items-center justify-center gap-2 rounded-lg
                       border border-white/15 bg-white/[0.06] px-3 py-2
                       text-xs font-medium text-white/80 transition-all duration-300
                       hover:border-[#d80818]/40 hover:bg-[#d80818]/15 hover:text-white
                       active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LogOut className="h-3.5 w-3.5 transition-transform duration-300 group-hover:translate-x-0.5" />
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </aside>
    </>
  )
}
