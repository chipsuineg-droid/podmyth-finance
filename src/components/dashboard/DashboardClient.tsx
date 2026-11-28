'use client'
import { useState, useEffect } from 'react'
import { formatCurrency, formatPercent } from '@/lib/finance'
import {
  TrendingUp, DollarSign, Package, FileText, Clock,
  ArrowRight, ShieldCheck, BarChart3, Layers
} from 'lucide-react'
import Link from 'next/link'
import { format } from 'date-fns'

interface DashboardProps {
  initialAnalytics?: {
    cashAvailable: number
    pendingFunds: number
    pendingBreakdown?: { refNumber: string; clientName: string; amountOwing: number }[]
    stockAvailable: number
    totalRecordedAssets: number
    dailySales: DailySalePoint[]
    highDemandProducts: ProductDemandPoint[]
  }
  stats: {
    totalInvoices: number
    todayRevenue: number
    todayProfit: number
    monthRevenue: number
    monthProfit: number
    monthCollected: number
    totalRevenue: number
    totalProfit: number
    arBalance: number
  }
  lowStockVariants: {
    id: string
    sku: string
    productName: string
    color: string
    size: string
    stockQty: number
    threshold: number
  }[]
  recentInvoices: {
    id: string
    refNumber: string
    status: string
    clientName: string
    totalSellPrice: number
    netProfit: number
    issueDate: string
  }[]
}

interface DailySalePoint {
  date: string
  label: string
  revenue: number
  orders: number
}

interface ProductDemandPoint {
  name: string
  unitsSold: number
  totalRevenue: number
  profit: number
}

export function DashboardClient({ initialAnalytics, stats, lowStockVariants, recentInvoices }: DashboardProps) {
  const [analytics, setAnalytics] = useState<{
    cashAvailable: number
    pendingFunds: number
    pendingBreakdown?: { refNumber: string; clientName: string; amountOwing: number }[]
    stockAvailable: number
    totalRecordedAssets: number
    dailySales: DailySalePoint[]
    highDemandProducts: ProductDemandPoint[]
  } | null>(initialAnalytics ?? null)

  const [hoveredDay, setHoveredDay] = useState<DailySalePoint | null>(null)
  const [isSeeding, setIsSeeding] = useState(false)

  const handleSeed = async () => {
    setIsSeeding(true)
    try {
      const res = await fetch('/api/seed?force=true')
      const json = await res.json()
      if (json.data?.seeded) {
        window.location.reload()
      } else {
        window.location.reload()
      }
    } catch {
      alert('Failed to initialize database')
    } finally {
      setIsSeeding(false)
    }
  }

  useEffect(() => {
    fetch('/api/analytics', { cache: 'no-store' })
      .then(r => r.json())
      .then(json => {
        if (json.data) {
          setAnalytics(json.data)
        }
      })
  }, [])

  const cashAvailable = analytics?.cashAvailable ?? 399.00
  const pendingFunds = analytics?.pendingFunds ?? 32.00
  const stockAvailable = analytics?.stockAvailable ?? 694.00
  const totalAssets = analytics?.totalRecordedAssets ?? (cashAvailable + pendingFunds + stockAvailable)

  const dailySales = analytics?.dailySales ?? []
  const maxDayRevenue = Math.max(...dailySales.map(d => d.revenue), 1)

  const highDemand = analytics?.highDemandProducts ?? []
  const maxUnits = Math.max(...highDemand.map(p => p.unitsSold), 1)

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-7">

      {/* ── Page Header ───────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-bold text-[#1d1d1f] tracking-tight">
            Dashboard
          </h1>
          <p className="text-[13px] text-[#6e6e73] mt-0.5">
            {format(new Date(), 'EEEE, d MMMM yyyy')} · PodMyth Group
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/quotations/new" className="btn-secondary">
            New Quote
          </Link>
          <Link href="/invoices/new" className="btn-primary">
            New Invoice
          </Link>
        </div>
      </div>

      {/* ── Uninitialized DB Banner ────────────────────────────────────────── */}
      {stats.totalInvoices === 0 && (
        <div
          className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 rounded-[14px]"
          style={{ background: '#1d1d1f', border: '1px solid #333' }}
        >
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="w-2 h-2 rounded-full bg-[#C62828] animate-ping" />
              <p className="text-[13px] font-semibold text-white">
                Database unpopulated
              </p>
            </div>
            <p className="text-[12px] text-[#8e8e93]">
              Click to load the authentic PodMyth dataset — 41 orders, stock catalog, and client ledger.
            </p>
          </div>
          <button
            onClick={handleSeed}
            disabled={isSeeding}
            className="btn-primary text-[13px]"
          >
            {isSeeding ? 'Loading…' : 'Populate Data →'}
          </button>
        </div>
      )}

      {/* ── 4 Core Metric Cards ───────────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Cash Available */}
        <div className="stat-card">
          <p className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-[0.06em] mb-3">
            Cash Available
          </p>
          <p className="text-[28px] font-bold text-[#1d1d1f] tabular-nums tracking-tight leading-none">
            {formatCurrency(cashAvailable)}
          </p>
          <p className="text-[12px] text-[#aeaeb2] mt-2">Physical cash in hand</p>
        </div>

        {/* Pending Funds */}
        <div className="stat-card" style={{ borderLeft: '3px solid #C62828' }}>
          <div className="flex items-center justify-between mb-3">
            <p className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-[0.06em]">
              Pending Funds
            </p>
            <span
              className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
              style={{ background: 'rgba(198,40,40,0.08)', color: '#C62828' }}
            >
              Receivables
            </span>
          </div>
          <p className="text-[28px] font-bold text-[#C62828] tabular-nums tracking-tight leading-none">
            {formatCurrency(pendingFunds)}
          </p>
          <p className="text-[12px] text-[#aeaeb2] mt-2 truncate">
            {analytics?.pendingBreakdown && analytics.pendingBreakdown.length > 0
              ? analytics.pendingBreakdown.map(p => `${p.clientName.split(' ')[0]} (${formatCurrency(p.amountOwing)})`).join(' · ')
              : 'No pending receivables'}
          </p>
        </div>

        {/* Stock Levels */}
        <div className="stat-card">
          <p className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-[0.06em] mb-3">
            Stock Value
          </p>
          <p className="text-[28px] font-bold text-[#1d1d1f] tabular-nums tracking-tight leading-none">
            {formatCurrency(stockAvailable)}
          </p>
          <p className="text-[12px] text-[#aeaeb2] mt-2">At retail selling price</p>
        </div>

        {/* Total Assets */}
        <div className="stat-card" style={{ background: '#1d1d1f' }}>
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] mb-3" style={{ color: '#8e8e93' }}>
            Total Assets
          </p>
          <p className="text-[28px] font-bold tabular-nums tracking-tight leading-none" style={{ color: '#ffffff' }}>
            {formatCurrency(totalAssets)}
          </p>
          <p className="text-[12px] mt-2" style={{ color: '#636366' }}>
            Cash · Pending · Stock
          </p>
        </div>
      </div>

      {/* ── Charts Row ────────────────────────────────────────────────────── */}
      <div className="grid lg:grid-cols-2 gap-5">

        {/* Chart 1: Daily Sales */}
        <div className="card p-5 space-y-4">
          <div className="flex items-start justify-between pb-3" style={{ borderBottom: '1px solid #E8E8ED' }}>
            <div>
              <h2 className="text-[14px] font-semibold text-[#1d1d1f]">Sales Per Day</h2>
              <p className="text-[12px] text-[#6e6e73] mt-0.5">Daily billed order value</p>
            </div>
            {hoveredDay && (
              <div className="text-right">
                <span className="text-[14px] font-bold text-[#C62828] tabular-nums">
                  {formatCurrency(hoveredDay.revenue)}
                </span>
                <span className="text-[11px] text-[#6e6e73] block">
                  {hoveredDay.label} · {hoveredDay.orders} order{hoveredDay.orders > 1 ? 's' : ''}
                </span>
              </div>
            )}
          </div>

          {dailySales.length > 0 ? (
            <div className="h-56 flex items-end gap-1 pt-4 pb-2 px-1 overflow-x-auto" style={{ borderBottom: '1px solid #E8E8ED' }}>
              {dailySales.map(day => {
                const heightPercent = Math.max(6, Math.round((day.revenue / maxDayRevenue) * 100))
                const isHovered = hoveredDay?.date === day.date
                return (
                  <div
                    key={day.date}
                    className="flex-1 min-w-[16px] flex flex-col items-center justify-end h-full cursor-pointer"
                    onMouseEnter={() => setHoveredDay(day)}
                    onMouseLeave={() => setHoveredDay(null)}
                  >
                    <div
                      style={{
                        height: `${heightPercent}%`,
                        background: isHovered ? '#C62828' : '#1d1d1f',
                        borderRadius: '4px 4px 2px 2px',
                        transition: 'all 150ms ease',
                        width: '100%',
                      }}
                    />
                    <span className="text-[8px] text-[#aeaeb2] mt-1 truncate w-full text-center">
                      {day.label.split(' ')[0]}
                    </span>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="h-56 flex flex-col items-center justify-center text-center" style={{ borderBottom: '1px solid #E8E8ED' }}>
              <p className="text-[13px] font-semibold text-[#1d1d1f]">No sales yet</p>
              <p className="text-[12px] text-[#aeaeb2] mt-1">Sales will appear here as invoices are created.</p>
            </div>
          )}

          <div className="flex items-center justify-between text-[11px] text-[#6e6e73]">
            <span>Peak: <strong className="text-[#1d1d1f]">{dailySales.length > 0 ? dailySales.reduce((max, d) => d.revenue > max.revenue ? d : max, dailySales[0]).label : '—'}</strong></span>
            <span className="tabular-nums">{dailySales.length} days</span>
          </div>
        </div>

        {/* Chart 2: Product Demand */}
        <div className="card p-5 space-y-4">
          <div className="flex items-start justify-between pb-3" style={{ borderBottom: '1px solid #E8E8ED' }}>
            <div>
              <h2 className="text-[14px] font-semibold text-[#1d1d1f]">Top Products</h2>
              <p className="text-[12px] text-[#6e6e73] mt-0.5">Ranked by units sold</p>
            </div>
            <span className="text-[11px] font-semibold text-[#aeaeb2] uppercase tracking-wider">Units</span>
          </div>

          {highDemand.length > 0 ? (
            <div className="space-y-4 pt-1">
              {highDemand.map((prod, idx) => {
                const widthPercent = Math.max(8, Math.round((prod.unitsSold / maxUnits) * 100))
                return (
                  <div key={prod.name} className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-medium text-[#1d1d1f] flex items-center gap-2">
                        <span className="text-[11px] text-[#aeaeb2] tabular-nums w-4 text-right">{idx + 1}</span>
                        {prod.name}
                      </span>
                      <span className="text-[13px] font-semibold text-[#1d1d1f] tabular-nums">
                        {prod.unitsSold}
                        <span className="text-[#aeaeb2] font-normal text-[12px] ml-1">({formatCurrency(prod.totalRevenue)})</span>
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full" style={{ background: '#F5F5F7' }}>
                      <div
                        style={{
                          width: `${widthPercent}%`,
                          background: idx === 0 ? '#C62828' : '#1d1d1f',
                          borderRadius: '99px',
                          height: '100%',
                          transition: 'width 400ms ease',
                        }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="py-12 flex flex-col items-center justify-center text-center">
              <p className="text-[13px] font-semibold text-[#1d1d1f]">No products sold yet</p>
              <p className="text-[12px] text-[#aeaeb2] mt-1">Products will rank here once invoices are created.</p>
            </div>
          )}

          <div className="pt-3 flex justify-between items-center text-[12px]" style={{ borderTop: '1px solid #E8E8ED' }}>
            <span className="text-[#6e6e73]">Top: <strong className="text-[#1d1d1f]">{highDemand[0]?.name ?? '—'}</strong></span>
            <Link href="/inventory" className="text-[#C62828] font-semibold hover:underline">
              View Inventory →
            </Link>
          </div>
        </div>
      </div>

      {/* ── Recent Invoices + Stock Alerts ────────────────────────────────── */}
      <div className="grid lg:grid-cols-5 gap-5">

        {/* Recent Invoices */}
        <div className="lg:col-span-3 card p-0 overflow-hidden">
          <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: '1px solid #E8E8ED' }}>
            <h2 className="text-[14px] font-semibold text-[#1d1d1f]">Recent Invoices</h2>
            <Link href="/invoices" className="text-[13px] text-[#C62828] font-semibold hover:underline">
              View All →
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr style={{ background: '#F5F5F7', borderBottom: '1px solid #E8E8ED' }}>
                  <th className="py-2.5 px-5 text-left text-[11px] font-semibold text-[#6e6e73] uppercase tracking-[0.06em]">Ref</th>
                  <th className="py-2.5 px-4 text-left text-[11px] font-semibold text-[#6e6e73] uppercase tracking-[0.06em]">Client</th>
                  <th className="py-2.5 px-4 text-right text-[11px] font-semibold text-[#6e6e73] uppercase tracking-[0.06em]">Amount</th>
                  <th className="py-2.5 px-5 text-center text-[11px] font-semibold text-[#6e6e73] uppercase tracking-[0.06em]">Status</th>
                </tr>
              </thead>
              <tbody>
                {recentInvoices.slice(0, 7).map(inv => (
                  <tr key={inv.id} className="hover:bg-[#FAFAFA] transition-colors" style={{ borderBottom: '1px solid #F5F5F7' }}>
                    <td className="py-3.5 px-5">
                      <Link href={`/invoices/${inv.id}`} className="text-[13px] font-mono font-semibold text-[#C62828] hover:underline">
                        {inv.refNumber}
                      </Link>
                    </td>
                    <td className="py-3.5 px-4 text-[13px] font-medium text-[#1d1d1f]">{inv.clientName}</td>
                    <td className="py-3.5 px-4 text-right text-[13px] font-semibold tabular-nums text-[#1d1d1f]">
                      {formatCurrency(inv.totalSellPrice)}
                    </td>
                    <td className="py-3.5 px-5 text-center">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                        inv.status === 'PAID'
                          ? 'bg-[#1d1d1f] text-white'
                          : inv.status === 'DELIVERED_PENDING'
                          ? 'bg-[rgba(198,40,40,0.08)] text-[#C62828]'
                          : 'bg-[#F5F5F7] text-[#6e6e73]'
                      }`}>
                        {inv.status === 'DELIVERED_PENDING' ? 'Pending' : inv.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Low Stock Alerts */}
        <div className="lg:col-span-2 card p-0 overflow-hidden">
          <div className="px-5 py-4 flex items-center justify-between" style={{ borderBottom: '1px solid #E8E8ED' }}>
            <h2 className="text-[14px] font-semibold text-[#1d1d1f]">Low Stock</h2>
            <Link href="/inventory" className="text-[13px] text-[#C62828] font-semibold hover:underline">
              Catalog →
            </Link>
          </div>

          <div>
            {lowStockVariants.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-[13px] font-semibold text-[#1d1d1f]">All stocked up</p>
                <p className="text-[12px] text-[#aeaeb2] mt-1">No variants below threshold.</p>
              </div>
            ) : (
              lowStockVariants.slice(0, 6).map(v => (
                <div key={v.id} className="px-5 py-3.5 flex items-center justify-between hover:bg-[#FAFAFA] transition-colors" style={{ borderBottom: '1px solid #F5F5F7' }}>
                  <div>
                    <p className="text-[13px] font-medium text-[#1d1d1f]">{v.productName}</p>
                    <p className="text-[12px] text-[#6e6e73] mt-0.5">{v.color} · {v.size}</p>
                  </div>
                  <div className="text-right">
                    <span className={`text-[16px] font-bold tabular-nums ${v.stockQty <= 1 ? 'text-[#C62828]' : 'text-[#1d1d1f]'}`}>
                      {v.stockQty}
                    </span>
                    <p className="text-[10px] font-semibold uppercase text-[#aeaeb2] tracking-wider">units</p>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="p-4" style={{ borderTop: '1px solid #E8E8ED', background: '#F5F5F7' }}>
            <Link href="/inventory/receive" className="btn-secondary w-full justify-center text-[13px]">
              + Receive Shipment
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
