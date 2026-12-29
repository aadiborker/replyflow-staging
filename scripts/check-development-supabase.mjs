import nextEnv from '@next/env'

const { loadEnvConfig } = nextEnv

loadEnvConfig(process.cwd(), true)

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const stagingRef = process.env.REPLYFLOW_STAGING_SUPABASE_REF

if (!url) {
  console.error('Set NEXT_PUBLIC_SUPABASE_URL to your staging Supabase project before running the app.')
  process.exit(1)
}

let host
try {
  host = new URL(url).hostname
} catch {
  console.error('NEXT_PUBLIC_SUPABASE_URL is not a valid URL.')
  process.exit(1)
}

if (host === 'localhost' || host === '127.0.0.1') process.exit(0)

if (!stagingRef || host !== `${stagingRef}.supabase.co`) {
  console.error('Local development is blocked until REPLYFLOW_STAGING_SUPABASE_REF matches the staging Supabase URL. Production must not be used for tests.')
  process.exit(1)
}
