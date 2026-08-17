import { useState } from 'react'
import { AlertCircle, Eye, EyeOff, Loader2, LogIn, Mail, Lock } from 'lucide-react'

import { supabase } from '../lib/supabaseClient'
import { BRAND } from '../lib/brand'

/**
 * Sign-in screen.
 *
 * Rendered instead of the whole app whenever there is no Supabase session.
 * Email + password only — that is what the brief asks for and it keeps the
 * attack surface small. Sign-up is deliberately absent: accounts for an
 * internal ERP are provisioned by an administrator in the Supabase dashboard,
 * not self-served by anyone who finds the URL.
 */
export default function Auth() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [logoOk, setLogoOk] = useState(true)

  /**
   * Supabase returns deliberately vague messages so an attacker cannot probe
   * which emails exist. Keep that property, but make the common cases
   * actionable for a legitimate user who mistyped something.
   */
  function friendlyAuthError(err) {
    const raw = (err?.message || '').toLowerCase()

    if (raw.includes('invalid login credentials')) {
      return 'That email and password combination is not recognised. Check for typos, or ask an administrator to reset your password.'
    }
    if (raw.includes('email not confirmed')) {
      return 'This account has not been confirmed yet. An administrator can confirm it in Authentication → Users, or you can use the link in your invitation email.'
    }
    if (raw.includes('too many requests') || raw.includes('rate limit')) {
      return 'Too many sign-in attempts. Wait a minute and try again.'
    }
    if (raw.includes('failed to fetch') || raw.includes('networkerror')) {
      return 'Could not reach the authentication server. Check your internet connection, and that VITE_SUPABASE_URL is correct.'
    }
    // A non-JSON response means we reached something that is not the Supabase
    // auth API — usually a wrong VITE_SUPABASE_URL, a proxy, or a captive
    // portal. Never surface the raw parser error; it is meaningless to a user.
    if (
      raw.includes('is not valid json') ||
      raw.includes('unexpected token') ||
      raw.includes('json.parse')
    ) {
      return 'The server returned an unexpected response. This usually means VITE_SUPABASE_URL points somewhere that is not your Supabase project. Check the value and restart the dev server.'
    }
    if (raw.includes('404')) {
      return 'Authentication endpoint not found (404). Confirm VITE_SUPABASE_URL is your full project URL, e.g. https://abcdefgh.supabase.co'
    }
    return err?.message || 'Sign-in failed. Please try again.'
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError(null)

    const cleanEmail = email.trim()
    if (!cleanEmail || !password) {
      setError('Enter both your email address and password.')
      return
    }

    setBusy(true)
    let authError = null
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      })
      authError = error
    } catch (thrown) {
      // Transport-level failures reject rather than resolving with an error.
      authError = thrown
    } finally {
      setBusy(false)
    }

    if (authError) {
      setError(friendlyAuthError(authError))
      setPassword('')
      return
    }
    // Success needs no action here: the onAuthStateChange listener in App.jsx
    // sees the new session and swaps this screen for the dashboard.
  }

  const inputBase =
    'w-full rounded-lg border border-white/70 bg-white/60 py-2.5 pl-10 pr-3 text-sm ' +
    'text-[#1d3557] placeholder-[#5c7b9c]/60 backdrop-blur-sm transition-all duration-300 ' +
    'focus:border-[#e4a83c]/60 focus:bg-white/90 focus:outline-none ' +
    'focus:ring-2 focus:ring-[#e4a83c]/30 disabled:opacity-60'

  return (
    <div className="relative flex min-h-screen items-center justify-center px-4 py-10">
      {/* Same frosted backdrop the app uses, so login feels part of the product. */}
      <div
        className="pointer-events-none fixed inset-0 -z-10 bg-gradient-to-br from-[#f4f7fb] via-[#eef2f8] to-[#e8edf5]"
        aria-hidden="true"
      >
        <div className="absolute -left-32 top-[-10%] h-[32rem] w-[32rem] rounded-full bg-[#2c4f73]/10 blur-[100px]" />
        <div className="absolute right-[-8rem] top-[15%] h-[28rem] w-[28rem] rounded-full bg-[#e4a83c]/15 blur-[100px]" />
        <div className="absolute bottom-[-6rem] left-[35%] h-[26rem] w-[26rem] rounded-full bg-[#d80818]/[0.06] blur-[110px]" />
      </div>

      <div className="w-full max-w-md">
        {/* ---------------- Brand header ---------------- */}
        <div className="mb-6 flex flex-col items-center text-center">
          {logoOk ? (
            <img
              src={BRAND.logo}
              alt=""
              onError={() => setLogoOk(false)}
              className="h-20 w-20 object-contain drop-shadow-[0_4px_16px_rgba(228,168,60,0.35)]"
            />
          ) : (
            <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-[#e4a83c] to-[#c88f28] text-2xl font-bold text-[#1d3557] shadow-lg">
              HH
            </div>
          )}
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-[#1d3557]">
            {BRAND.name}
          </h1>
          <p className="mt-1 text-sm italic text-[#a97a08]">{BRAND.tagline}</p>
        </div>

        {/* ---------------- Card ---------------- */}
        <div
          className="rounded-2xl border border-white/70 bg-white/60 p-7 backdrop-blur-xl
                     shadow-[0_12px_40px_-12px_rgba(29,53,87,0.25)]"
        >
          <h2 className="text-base font-semibold text-[#1d3557]">Sign in</h2>
          <p className="mt-0.5 text-xs text-[#5c7b9c]">
            Contract Broiler Farming ERP — authorised users only.
          </p>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
            {/* Email */}
            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-xs font-medium text-[#2c4f73]"
              >
                Email address
              </label>
              <div className="relative">
                <Mail
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5c7b9c]"
                  aria-hidden="true"
                />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="username"
                  autoFocus
                  disabled={busy}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@happyharvest.in"
                  className={inputBase}
                />
              </div>
            </div>

            {/* Password */}
            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-xs font-medium text-[#2c4f73]"
              >
                Password
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5c7b9c]"
                  aria-hidden="true"
                />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  disabled={busy}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={`${inputBase} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5
                             text-[#5c7b9c] transition-colors duration-300
                             hover:bg-[#1d3557]/5 hover:text-[#1d3557]"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Error. role=alert so screen readers announce it. */}
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-[#d80818]/25
                           bg-[#d80818]/[0.07] px-3.5 py-3"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#b0121e]" />
                <p className="text-xs leading-relaxed text-[#8a1520]">{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-lg
                         bg-gradient-to-r from-[#1d3557] to-[#2c4f73] px-4 py-2.5
                         text-sm font-semibold text-white shadow-md
                         transition-all duration-300
                         hover:from-[#25507f] hover:to-[#356088] hover:shadow-lg
                         active:scale-[0.98]
                         disabled:cursor-not-allowed disabled:opacity-70"
            >
              {busy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in…
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" />
                  Sign in
                </>
              )}
            </button>
          </form>
        </div>

        <p className="mt-5 text-center text-[11px] leading-relaxed text-[#5c7b9c]">
          Accounts are created by your administrator.
          <br />
          Contact the Branch Office if you cannot sign in.
        </p>
      </div>
    </div>
  )
}
