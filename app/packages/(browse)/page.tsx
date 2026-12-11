import type { Metadata } from 'next'
import { PackageBrowse } from '@/components/custom/packages/PackageBrowse'
import { createSupabaseAdmin } from '@/lib/supabase'
import { listLiveCards } from '@/lib/theme-package-public-api'

// Always read the live state: publishing or archiving a package must show up immediately.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Theme Packages | RTNY',
  description: 'Brought to you by local curators and available as ready-to-book packages.',
}

export default async function PackagesPage() {
  // A database error throws to app/packages/error.tsx; nothing raw is rendered.
  const first = await listLiveCards(createSupabaseAdmin(), { offset: 0 })
  return (
    <div className="min-h-screen bg-[#121113] text-[#F9FDFF]">
      <PackageBrowse initial={first} />
    </div>
  )
}
