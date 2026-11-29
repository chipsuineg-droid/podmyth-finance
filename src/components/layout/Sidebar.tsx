'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState, useEffect } from 'react'
import Image from 'next/image'
import { formatCurrency } from '@/lib/finance'
import {
  LayoutDashboard,
  FileText,
  Receipt,
  Package,
  Users,
  TrendingUp,
  FileCheck2,
  Menu,
  X,
  ChevronRight,
} from 'lucide-react'

const MAIN_NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/invoices', label: 'Invoices', icon: Receipt },
  { href: '/quotations', label: 'Quotations', icon: FileText },
  { href: '/clients', label: 'Clients', icon: Users },
  {
    label: 'Inventory',
    icon: Package,
    children: [
      { href: '/inventory', label: 'Stock Catalog' },
      { href: '/inventory/orders', label: 'Order List (TANC)' },
      { href: '/inventory/receive', label: 'Receive Shipment' },
      { href: '/inventory/movements', label: 'Movement Audit' },
      { href: '/inventory/stocktake', label: 'Stock Take Mode' },
    ],
  },
  {
    label: 'Finance',
    icon: TrendingUp,
    children: [
      { href: '/finance/pl', label: 'Profit & Loss' },
      { href: '/finance/cashflow', label: 'Cash Flow' },
      { href: '/finance/balance', label: 'Balance Sheet' },
      { href: '/finance/expenses', label: 'Operating Expenses' },
      { href: '/subscriptions', label: 'Member Contributions' },
    ],
  },
]

export function Sidebar() {
  const pathname = usePathname()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [openGroups, setOpenGroups] = useState<string[]>(['Inventory', 'Finance'])
  const [totalAssets, setTotalAssets] = useState<number | null>(null)

  useEffect(() => {
    let active = true
    fetch('/api/analytics', { cache: 'no-store' })
      .then(r => r.json())
      .then(json => {
        if (active && json?.data && typeof json.data.totalRecordedAssets === 'number') {
          setTotalAssets(json.data.totalRecordedAssets)
        }
      })
      .catch(() => {})
    return () => { active = false }
  }, [pathname])

  const toggleGroup = (label: string) => {
    setOpenGroups(prev =>
      prev.includes(label) ? prev.filter(l => l !== label) : [...prev, label]
    )
  }

  const isActive = (href: string) => pathname === href || pathname.startsWith(href + '/')

  const NavContent = () => (
    <nav className="flex flex-col h-full" style={{ background: '#ffffff' }}>

      {/* ── Brand ── */}
      <div className="px-5 pt-5 pb-4">
        <Link href="/dashboard" className="block overflow-hidden rounded-[8px]">
          <Image
            src="/podmyth-logo.png"
            alt="PodMyth Logo"
            width={220}
            height={220}
            priority
            className="w-[196px] h-[76px] object-cover object-center"
          />
        </Link>
        <p className="text-[10px] text-[#aeaeb2] font-medium mt-1.5 tracking-wide uppercase">
          Finance & Inventory
        </p>
      </div>

      {/* ── Nav items ── */}
      <div className="flex-1 overflow-y-auto px-3 space-y-0.5 pb-4">

        {/* Section label */}
        <p className="px-3 pt-1 pb-2 text-[10px] font-semibold text-[#aeaeb2] uppercase tracking-[0.07em]">
          Main
        </p>

        {MAIN_NAV.map(item => {
          if (item.children) {
            const isGroupOpen = openGroups.includes(item.label)
            const hasActive = item.children.some(c => isActive(c.href))
            return (
              <div key={item.label}>
                <button
                  onClick={() => toggleGroup(item.label)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-[9px] text-[13px] font-medium transition-all duration-150 ${
                    hasActive
                      ? 'text-[#C62828] bg-[rgba(198,40,40,0.06)]'
                      : 'text-[#1d1d1f] hover:bg-[#F5F5F7]'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <item.icon size={16} className={hasActive ? 'text-[#C62828]' : 'text-[#6e6e73]'} />
                    <span>{item.label}</span>
                  </div>
                  <ChevronRight
                    size={13}
                    className={`text-[#aeaeb2] transition-transform duration-200 ${isGroupOpen ? 'rotate-90' : ''}`}
                  />
                </button>

                {isGroupOpen && (
                  <div className="ml-[26px] mt-0.5 pl-3 border-l border-[#E8E8ED] space-y-0.5 mb-1">
                    {item.children.map(child => (
                      <Link
                        key={child.href}
                        href={child.href}
                        onClick={() => setMobileOpen(false)}
                        className={`block px-3 py-1.5 rounded-[8px] text-[13px] transition-all duration-100 ${
                          isActive(child.href)
                            ? 'text-[#C62828] font-semibold bg-[rgba(198,40,40,0.06)]'
                            : 'text-[#6e6e73] font-medium hover:text-[#1d1d1f] hover:bg-[#F5F5F7]'
                        }`}
                      >
                        {child.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )
          }

          const active = isActive(item.href!)
          return (
            <Link
              key={item.href}
              href={item.href!}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-[9px] text-[13px] font-medium transition-all duration-150 ${
                active
                  ? 'bg-[#1d1d1f] text-white'
                  : 'text-[#1d1d1f] hover:bg-[#F5F5F7]'
              }`}
            >
              <item.icon size={16} className={active ? 'text-white' : 'text-[#6e6e73]'} />
              <span>{item.label}</span>
            </Link>
          )
        })}

        {/* Divider */}
        <div className="h-px bg-[#E8E8ED] my-3 mx-3" />

        {/* Monthly Audits */}
        <Link
          href="/reconciliation"
          onClick={() => setMobileOpen(false)}
          className={`flex items-center justify-between px-3 py-2 rounded-[9px] text-[13px] font-medium transition-all duration-150 ${
            isActive('/reconciliation')
              ? 'bg-[#1d1d1f] text-white'
              : 'text-[#1d1d1f] hover:bg-[#F5F5F7]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <FileCheck2 size={16} className={isActive('/reconciliation') ? 'text-white' : 'text-[#6e6e73]'} />
            <span>Monthly Audits</span>
          </div>
          <span
            className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full"
            style={{ background: 'rgba(198,40,40,0.08)', color: '#C62828' }}
          >
            Reports
          </span>
        </Link>
      </div>

      {/* ── Footer strip ── */}
      <div
        className="mx-3 mb-4 px-4 py-3 rounded-[12px]"
        style={{ background: '#F5F5F7', border: '1px solid #E8E8ED' }}
      >
        <p className="text-[10px] font-semibold text-[#aeaeb2] uppercase tracking-[0.06em] mb-1">Total Assets</p>
        <p className="text-[16px] font-bold text-[#1d1d1f] tabular-nums">
          {totalAssets !== null ? formatCurrency(totalAssets) : 'Loading…'}
        </p>
      </div>
    </nav>
  )

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className="hidden lg:flex flex-col fixed left-0 top-0 h-screen z-30 print:hidden"
        style={{ width: '248px', background: '#ffffff', borderRight: '1px solid #E8E8ED' }}
      >
        <NavContent />
      </aside>

      {/* Mobile Top Header */}
      <div
        className="lg:hidden fixed top-0 left-0 right-0 z-30 print:hidden flex items-center justify-between px-4 h-[58px] pt-[env(safe-area-inset-top)]"
        style={{ background: '#ffffff', borderBottom: '1px solid #E8E8ED' }}
      >
        <Link href="/dashboard" className="block overflow-hidden">
          <Image
            src="/podmyth-logo.png"
            alt="PodMyth Logo"
            width={140}
            height={140}
            priority
            className="w-[128px] h-[44px] object-cover object-center"
          />
        </Link>
        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'}
          className="p-2 rounded-[10px] hover:bg-[#F5F5F7] active:scale-95 transition-all"
        >
          {mobileOpen ? <X size={20} className="text-[#1d1d1f]" /> : <Menu size={20} className="text-[#1d1d1f]" />}
        </button>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <>
          <div
            className="lg:hidden fixed inset-0 z-40 print:hidden"
            style={{ background: 'rgba(0,0,0,0.3)', backdropFilter: 'blur(4px)' }}
            onClick={() => setMobileOpen(false)}
          />
          <aside
            className="lg:hidden fixed left-0 top-0 h-[100dvh] z-50 print:hidden pb-[env(safe-area-inset-bottom)]"
            style={{ width: '272px', background: '#ffffff', boxShadow: '0 20px 60px rgba(0,0,0,0.15)' }}
          >
            <NavContent />
          </aside>
        </>
      )}
    </>
  )
}
