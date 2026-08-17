import { createClient } from '@supabase/supabase-js'

// ---------------------------------------------------------------------------
// Environment variables
//
// Vite replaces `import.meta.env.VITE_*` at BUILD time by literal string
// substitution. Two consequences worth knowing:
//   1. Only names prefixed with VITE_ are exposed to browser code.
//   2. You must restart `npm run dev` after editing .env.local. Vite does not
//      hot-reload env files, and a stale dev server is the single most common
//      cause of "my key is right but it says undefined".
// ---------------------------------------------------------------------------
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY

// Fail loudly and early. Without this, a missing variable surfaces much later
// as an opaque "Failed to fetch" or "Invalid URL" from deep inside the client.
if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    '[PoultryCare] Missing Supabase environment variables.\n' +
      `  VITE_SUPABASE_URL      = ${supabaseUrl ? 'set' : 'MISSING'}\n` +
      `  VITE_SUPABASE_ANON_KEY = ${supabaseKey ? 'set' : 'MISSING'}\n` +
      'Create .env.local in the project root (copy .env.example), then RESTART the dev server.',
  )
}

// Guard against pasting the wrong value from the dashboard.
if (!/^https:\/\/.+\.supabase\.(co|in)$/.test(supabaseUrl.replace(/\/$/, ''))) {
  console.warn(
    `[PoultryCare] VITE_SUPABASE_URL looks unusual: "${supabaseUrl}". ` +
      'Expected the Project URL, e.g. https://abcdefghijk.supabase.co',
  )
}

// Hard stop: a secret/service_role key must never reach the browser bundle.
// This app deploys to GitHub Pages, where every env var is publicly readable.
if (
  supabaseKey.startsWith('sb_secret_') ||
  supabaseKey.includes('service_role')
) {
  throw new Error(
    '[PoultryCare] SECRET KEY DETECTED IN CLIENT CODE. ' +
      'VITE_SUPABASE_ANON_KEY must hold the publishable (sb_publishable_...) ' +
      'or legacy anon key. A secret key bypasses Row Level Security and would ' +
      'be exposed to anyone who opens DevTools. Rotate that key immediately.',
  )
}

// ---------------------------------------------------------------------------
// Single shared client instance.
//
// Exported as a module-level singleton on purpose. Creating a client per
// component would spawn duplicate auth listeners and token-refresh timers.
// Always `import { supabase } from '@/lib/supabaseClient'` — never call
// createClient() anywhere else in the app.
// ---------------------------------------------------------------------------
export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    // Keep the session in localStorage and refresh it in the background so a
    // logged-in user survives a page reload. Relevant once auth lands.
    persistSession: true,
    autoRefreshToken: true,
    // We are a static SPA on GitHub Pages using hash-free routing; there is no
    // server to strip auth fragments from the URL. Leave detection on so OAuth
    // and magic-link redirects work later.
    detectSessionInUrl: true,
  },
})

export default supabase
