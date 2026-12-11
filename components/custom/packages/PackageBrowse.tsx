'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { PackageCard } from './PackageCard'
import { filterByOccasion, mergeCards, occasionChips } from '@/lib/package-browse'
import type { PublicCard } from '@/lib/theme-package-public'

interface Page {
  packages: PublicCard[]
  has_more: boolean
  next_offset: number | null
}

const chipClass = (active: boolean) =>
  `font-sans min-h-[40px] shrink-0 whitespace-nowrap rounded-full border px-4 text-sm font-medium touch-manipulation transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#59FFA0] ${
    active
      ? 'border-[#59FFA0] bg-[#59FFA0] text-[#121113]'
      : 'border-white/15 bg-[#1a1a1a] text-[#F9FDFF] hover:border-white/30'
  }`

/** The /packages page body. The first page arrives from the server; "Load more" fetches the rest. */
export function PackageBrowse({ initial }: { initial: Page }) {
  const [packages, setPackages] = useState(initial.packages)
  const [hasMore, setHasMore] = useState(initial.has_more)
  const [nextOffset, setNextOffset] = useState(initial.next_offset)
  const [selected, setSelected] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState(false)

  const chips = useMemo(() => occasionChips(packages), [packages])
  const visible = useMemo(() => filterByOccasion(packages, selected), [packages, selected])
  const selectedLabel = chips.find(c => c.key === selected)?.label ?? ''

  async function loadMore() {
    if (nextOffset === null || loadingMore) return
    setLoadingMore(true)
    setLoadError(false)
    try {
      const res = await fetch(`/api/v1/theme-packages?offset=${nextOffset}`)
      const json = await res.json()
      if (!res.ok || !json?.success || !Array.isArray(json.data?.packages)) throw new Error('bad response')
      const data = json.data as Page
      setPackages(prev => mergeCards(prev, data.packages))
      setHasMore(!!data.has_more)
      setNextOffset(typeof data.next_offset === 'number' ? data.next_offset : null)
    } catch {
      setLoadError(true)
    } finally {
      setLoadingMore(false)
    }
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6">
      <div className="max-w-prose">
        <h1 className="font-header break-words text-5xl font-bold [word-spacing:-0.1em]">
          <span className="text-[#F9FDFF]">Theme</span> <span className="text-[#59FFA0]">Packages</span>
        </h1>
        <div aria-hidden="true" className="mt-3 h-[2px] w-full bg-gradient-to-r from-[#1AC8ED] to-transparent" />
        <section aria-labelledby="packages-intro-heading" className="mt-5">
          <h2 id="packages-intro-heading" className="font-header break-words text-2xl font-black text-[#F9FDFF] [word-spacing:-0.1em]">
            <span className="text-[#1AC8ED]">Roc</span><span className="text-[#F9FDFF]">Ticket</span><span className="text-[#59FFA0]">Ny</span> Themes
          </h2>
          <p className="font-header mt-5 break-words text-2xl font-bold leading-snug text-[#59FFA0] [word-spacing:-0.1em]">
            Curated locally. Ready for your celebration.
          </p>
          <p className="font-sans mt-5 break-words text-base leading-relaxed text-[#BDBDBD]">
            Explore creative themes and ready-to-book celebration packages brought to you by local curators.
          </p>
          <p className="font-sans mt-6 break-words border-l-[3px] border-[#59FFA0] pl-4 text-base leading-relaxed text-[#BDBDBD]">
            From a <span className="font-bold text-[#F9FDFF]">90s Throwback</span> or classic{' '}
            <span className="font-bold text-[#F9FDFF]">Black &amp; White</span> affair to a{' '}
            <span className="font-bold text-[#F9FDFF]">Casino Night</span>, discover themes that bring the right local
            services, details, and experiences together.
          </p>
          <p className="font-header mt-6 break-words text-xl font-bold [word-spacing:-0.1em]">
            <span className="text-[#F9FDFF]">Your theme. Your celebration.</span>{' '}
            <span className="block text-[#59FFA0]">An easier way to bring it all together.</span>
          </p>
        </section>
      </div>

      {packages.length === 0 ? (
        <div className="mt-10 rounded-xl border border-white/10 bg-[#1a1a1a] p-8 text-center">
          <p className="font-header text-xl font-bold text-[#F9FDFF]">No packages yet</p>
          <p className="font-sans mt-2 text-sm text-[#a8a8a8]">
            We&apos;re putting together something special. Check back soon, or see what&apos;s on in the meantime.
          </p>
          <Link
            href="/events"
            className="font-sans mt-5 inline-flex min-h-[44px] items-center rounded-full bg-[#59FFA0] px-5 text-sm font-semibold text-[#121113] touch-manipulation focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#59FFA0]"
          >
            Browse events
          </Link>
        </div>
      ) : (
        <>
          {chips.length >= 2 && (
            <div
              className="-mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              role="group"
              aria-label="Filter by occasion"
            >
              <button type="button" aria-pressed={selected === null} onClick={() => setSelected(null)} className={chipClass(selected === null)}>
                All
              </button>
              {chips.map(chip => (
                <button
                  key={chip.key}
                  type="button"
                  aria-pressed={selected === chip.key}
                  onClick={() => setSelected(chip.key)}
                  className={chipClass(selected === chip.key)}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}

          {visible.length === 0 ? (
            <div className="mt-8 rounded-xl border border-white/10 bg-[#1a1a1a] p-8 text-center">
              <p className="font-sans text-sm text-[#a8a8a8]">
                Nothing under {selectedLabel || 'that occasion'} right now. Try another, or see everything.
              </p>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="font-sans mt-4 min-h-[44px] rounded-full border border-white/15 px-5 text-sm font-medium text-[#F9FDFF] touch-manipulation focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#59FFA0]"
              >
                Show all packages
              </button>
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map(card => (
                <PackageCard key={card.key} card={card} />
              ))}
            </div>
          )}

          {hasMore && nextOffset !== null && (
            <div className="mt-8 flex flex-col items-center gap-2">
              {loadError && (
                <p role="alert" className="font-sans text-sm text-[#a8a8a8]">
                  Couldn&apos;t load more. Please try again.
                </p>
              )}
              <button
                type="button"
                onClick={loadMore}
                disabled={loadingMore}
                className="font-sans min-h-[44px] rounded-full border border-white/15 bg-[#1a1a1a] px-6 text-sm font-medium text-[#F9FDFF] touch-manipulation disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#59FFA0]"
              >
                {loadingMore ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
