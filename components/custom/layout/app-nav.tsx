"use client"

import { useState, useEffect, useRef } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { createBrowserSupabaseClient } from "@/lib/supabase-browser"
import type { User } from "@supabase/supabase-js"
import { SidebarTrigger } from "@/components/custom/layout/sidebar-trigger"
import { LogoutButton } from "@/components/custom/auth/logout-button"
import { useCanViewRequests } from "@/hooks/useCanViewRequests"
import { staffNavLinks } from "@/lib/staff-nav"
import { StaffRequestsLink } from "@/components/staff/RequestsNavLink"

export function AppNav() {
  const pathname = usePathname()
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const navRef = useRef<HTMLElement>(null)

  // Check authentication status
  useEffect(() => {
    const supabase = createBrowserSupabaseClient()

    // Get initial session
    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        setUser(session?.user ?? null)
      })
      .catch((error) => {
        console.error("Failed to get auth session:", error)
        setUser(null)
      })
      .finally(() => {
        setLoading(false)
      })

    // Listen for auth changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (event === "INITIAL_SESSION" && !session)) {
        setUser(null)
      } else if (session) {
        setUser(session.user)
      }
      setLoading(false)
    })

    return () => subscription.unsubscribe()
  }, [])

  // Close the mobile menu on outside pointerdown or Escape (only while open).
  // The toggle button is inside navRef, so its own click isn't treated as outside.
  useEffect(() => {
    if (!mobileMenuOpen) return
    const handlePointerDown = (e: PointerEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false)
    }
    document.addEventListener("pointerdown", handlePointerDown)
    document.addEventListener("keydown", handleKeyDown)
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown)
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [mobileMenuOpen])

  const isActive = (path: string) => pathname === path

  // Display only: the server answers whether this user may open the request inbox.
  const canViewRequests = useCanViewRequests(user?.id ?? null)
  const { showRequests } = staffNavLinks({ signedIn: !!user, isAdmin: false, canViewRequests })

  // Taps on the nav's own blank background (not on a link/button) close the menu.
  const closeOnBlankTap = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) setMobileMenuOpen(false)
  }

  return (
    <>
    {/* Backdrop: sibling of <nav> (nav's backdrop-blur would trap a fixed child). Below nav z-[55], above sticky page bars (z-50). */}
    {mobileMenuOpen && (
      <div
        className="fixed inset-0 z-[54] md:hidden"
        onClick={() => setMobileMenuOpen(false)}
        aria-hidden="true"
      />
    )}
    <nav
      ref={navRef}
      onClick={closeOnBlankTap}
      className="fixed top-0 z-[55] w-full border-b border-[#2A2A2A] bg-[#121113]/95 backdrop-blur-lg"
    >
      <div className="w-full px-4 sm:px-6 lg:px-8" onClick={closeOnBlankTap}>
        <div className="flex h-16 items-center justify-between" onClick={closeOnBlankTap}>
          {/* Left group: RTNY + RocTicketNy */}
          <div className="flex items-center">
            {/* Desktop: plain link to home */}
            <Link
              href="/"
              className="hidden md:block font-header text-2xl font-bold text-[#59FFA0] transition-opacity hover:opacity-80"
            >
              RTNY
            </Link>
            {/* Mobile: sidebar trigger on the left */}
            <div className="md:hidden">
              <SidebarTrigger />
            </div>
            <div
              className="hidden items-center font-header md:flex"
              style={{ marginLeft: '40px', marginRight: '60px' }}
            >
              <span className="text-3xl font-black text-[#1AC8ED]">Roc</span>
              <span className="text-3xl font-black text-[#F9FDFF]">Ticket</span>
              <span className="text-3xl font-black text-[#59FFA0]">Ny</span>
            </div>
          </div>

          {/* Mobile: centered RocTicketNy wordmark (absolute so it doesn't affect flex layout) */}
          <div className="absolute left-0 right-0 flex justify-center md:hidden pointer-events-none">
            <span className="font-header text-2xl font-black">
              <span className="text-[#1AC8ED]">Roc</span>
              <span className="text-[#F9FDFF]">Ticket</span>
              <span className="text-[#59FFA0]">Ny</span>
            </span>
          </div>

          {/* Right group: Desktop Navigation */}
          <div className="hidden items-center gap-6 md:flex">
            {/* Staff only. First in the cluster on purpose: this cluster is pinned to the right edge, so a
                link that arrives late only grows it leftward, and Home, Events and the rest do not move. */}
            <StaffRequestsLink canView={showRequests} variant="topbar" />

            {/* Home Link */}
            <Link
              href="/"
              className={`font-sans text-sm font-medium transition-colors ${
                isActive("/")
                  ? "text-[#59FFA0]"
                  : "text-[#F9FDFF] hover:text-[#59FFA0]"
              }`}
            >
              Home
            </Link>

            {/* Events Link */}
            <Link
              href="/events"
              className={`font-sans text-sm font-medium transition-colors ${
                isActive("/events")
                  ? "text-[#59FFA0]"
                  : "text-[#F9FDFF] hover:text-[#59FFA0]"
              }`}
            >
              Events
            </Link>

            {/* Groups Link */}
            <Link
              href="/groups"
              className={`font-sans text-sm font-medium transition-colors ${
                pathname.startsWith("/groups")
                  ? "text-[#59FFA0]"
                  : "text-[#F9FDFF] hover:text-[#59FFA0]"
              }`}
            >
              Groups
            </Link>

            {/* Plans Link */}
            <Link
              href="/plan"
              className={`font-sans text-sm font-medium transition-colors ${
                pathname.startsWith("/plan")
                  ? "text-[#59FFA0]"
                  : "text-[#F9FDFF] hover:text-[#59FFA0]"
              }`}
            >
              Plan
            </Link>

            {/* Packages Link */}
            <Link
              href="/packages"
              className={`font-sans text-sm font-medium transition-colors ${
                pathname.startsWith("/packages")
                  ? "text-[#59FFA0]"
                  : "text-[#F9FDFF] hover:text-[#59FFA0]"
              }`}
            >
              Theme Packages
            </Link>

            {/* Conditional Links based on Auth State */}
            {!loading && (
              <>
                {user ? (
                  // Logged In State
                  <>
                    <Link
                      href="/dashboard/tickets"
                      className={`font-sans text-sm font-medium transition-colors ${
                        isActive("/dashboard/tickets")
                          ? "text-[#59FFA0]"
                          : "text-[#F9FDFF] hover:text-[#59FFA0]"
                      }`}
                    >
                      My Tickets
                    </Link>

                    {/* User Menu */}
                    <div className="flex items-center gap-4">
                      <Link
                        href="/dashboard"
                        className={`flex items-center gap-1.5 font-sans text-sm transition-colors ${
                          isActive("/dashboard")
                            ? "text-[#59FFA0]"
                            : "text-[#A0A0A0] hover:text-[#59FFA0]"
                        }`}
                      >
                        <svg
                          className="h-4 w-4 shrink-0"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          viewBox="0 0 24 24"
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z" />
                        </svg>
                        {user.email}
                      </Link>
                      <LogoutButton className="rounded-lg border border-[#2A2A2A] bg-[#1A1A1A] px-4 py-2 font-sans text-sm text-[#F9FDFF] transition-all hover:border-[#59FFA0] hover:bg-[#59FFA0]/10 disabled:cursor-not-allowed disabled:opacity-50" />
                    </div>
                  </>
                ) : (
                  // Logged Out State
                  <Link
                    href="/login"
                    className="rounded-lg bg-[#59FFA0] px-4 py-2 font-sans text-sm font-medium text-[#121113] transition-all hover:bg-[#4DE08A]"
                  >
                    Login
                  </Link>
                )}
              </>
            )}
          </div>

          {/* Mobile Menu Button */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden rounded-lg p-2 text-[#F9FDFF] hover:bg-[#1A1A1A]"
            aria-label="Toggle menu"
          >
            <svg
              className="h-6 w-6"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              {mobileMenuOpen ? (
                <path d="M6 18L18 6M6 6l12 12" />
              ) : (
                <path d="M4 6h16M4 12h16M4 18h16" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile Menu */}
      {mobileMenuOpen && (
        <div className="border-t border-[#2A2A2A] bg-[#0A0A0A] md:hidden">
          <div className="space-y-1 px-4 pb-3 pt-2">
            <Link
              href="/"
              onClick={() => setMobileMenuOpen(false)}
              className={`block rounded-lg px-3 py-2 font-sans text-base font-medium transition-colors ${
                isActive("/")
                  ? "bg-[#59FFA0]/10 text-[#59FFA0]"
                  : "text-[#F9FDFF] hover:bg-[#1A1A1A]"
              }`}
            >
              Home
            </Link>

            <Link
              href="/events"
              onClick={() => setMobileMenuOpen(false)}
              className={`block rounded-lg px-3 py-2 font-sans text-base font-medium transition-colors ${
                isActive("/events")
                  ? "bg-[#59FFA0]/10 text-[#59FFA0]"
                  : "text-[#F9FDFF] hover:bg-[#1A1A1A]"
              }`}
            >
              Events
            </Link>

            <Link
              href="/groups"
              onClick={() => setMobileMenuOpen(false)}
              className={`block rounded-lg px-3 py-2 font-sans text-base font-medium transition-colors ${
                pathname.startsWith("/groups")
                  ? "bg-[#59FFA0]/10 text-[#59FFA0]"
                  : "text-[#F9FDFF] hover:bg-[#1A1A1A]"
              }`}
            >
              Groups
            </Link>

            <Link
              href="/plan"
              onClick={() => setMobileMenuOpen(false)}
              className={`block rounded-lg px-3 py-2 font-sans text-base font-medium transition-colors ${
                pathname.startsWith("/plan")
                  ? "bg-[#59FFA0]/10 text-[#59FFA0]"
                  : "text-[#F9FDFF] hover:bg-[#1A1A1A]"
              }`}
            >
              Plan
            </Link>

            <Link
              href="/packages"
              onClick={() => setMobileMenuOpen(false)}
              className={`block rounded-lg px-3 py-2 font-sans text-base font-medium transition-colors ${
                pathname.startsWith("/packages")
                  ? "bg-[#59FFA0]/10 text-[#59FFA0]"
                  : "text-[#F9FDFF] hover:bg-[#1A1A1A]"
              }`}
            >
              Theme Packages
            </Link>

            {!loading && (
              <>
                {user ? (
                  <>
                    <Link
                      href="/dashboard"
                      onClick={() => setMobileMenuOpen(false)}
                      className={`block rounded-lg px-3 py-2 font-sans text-base font-medium transition-colors ${
                        isActive("/dashboard")
                          ? "bg-[#59FFA0]/10 text-[#59FFA0]"
                          : "text-[#F9FDFF] hover:bg-[#1A1A1A]"
                      }`}
                    >
                      Dashboard
                    </Link>

                    <Link
                      href="/dashboard/tickets"
                      onClick={() => setMobileMenuOpen(false)}
                      className={`block rounded-lg px-3 py-2 font-sans text-base font-medium transition-colors ${
                        isActive("/dashboard/tickets")
                          ? "bg-[#59FFA0]/10 text-[#59FFA0]"
                          : "text-[#F9FDFF] hover:bg-[#1A1A1A]"
                      }`}
                    >
                      My Tickets
                    </Link>

                    <StaffRequestsLink canView={showRequests} variant="menu" onNavigate={() => setMobileMenuOpen(false)} />

                    <div className="mt-4 border-t border-[#2A2A2A] pt-4">
                      <p className="px-3 font-sans text-sm text-[#A0A0A0]">
                        {user.email}
                      </p>
                      <LogoutButton
                        onDone={() => setMobileMenuOpen(false)}
                        className="mt-2 w-full rounded-lg border border-[#2A2A2A] bg-[#1A1A1A] px-3 py-2 text-left font-sans text-base font-medium text-[#F9FDFF] transition-all hover:border-[#59FFA0] hover:bg-[#59FFA0]/10 disabled:cursor-not-allowed disabled:opacity-50"
                      />
                    </div>
                  </>
                ) : (
                  <Link
                    href="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="block rounded-lg bg-[#59FFA0] px-3 py-2 text-center font-sans text-base font-medium text-[#121113] transition-all hover:bg-[#4DE08A]"
                  >
                    Login
                  </Link>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </nav>
    </>
  )
}