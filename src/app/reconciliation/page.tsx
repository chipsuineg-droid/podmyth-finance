'use client'
import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { format } from 'date-fns'
import { formatCurrency, formatPercent } from '@/lib/finance'
import { toast } from '@/components/ui/Toaster'
import {
  CheckCircle2, Circle, Printer, Calendar, FileSpreadsheet,
  ArrowUpRight, ArrowDownLeft, Plus
} from 'lucide-react'

interface ActionPointItem {
  id: string
  title: string
  amount: number
  category: string
  person?: string | null
  status: string
  notes?: string | null
}

interface InflowItem {
  source: string
  amount: number
  method?: string
  date?: string
  ref?: string
}

interface OutflowItem {
  description: string
  category: string
  amount: number
  date?: string
}

interface PendingInvoiceItem {
  id: string
  refNumber: string
  clientName: string
  issueDate: string
  total: number
  paid: number
  pending: number
  status: string
}

interface TopProductItem {
  name: string
  unitsSold: number
  revenue: number
  cogs: number
  profit: number
}

interface StockTakeSummary {
  id: string
  status: string
  createdAt: string
  reconciledAt: string | null
  linesCount: number
  netVarianceUnits: number
  shrinkageLoss: number
}

interface ReconciliationData {
  month: string
  monthLabel: string
  isCurrentMonth: boolean
  availableMonths: { value: string; label: string; isCurrent?: boolean }[]
  cashAvailable: number
  pendingFunds: number
  stockInventoryValue: number
  stockInventoryCost: number
  stockUnitsCount: number
  totalRecordedAssets: number
  openingCash: number
  inflowItems: InflowItem[]
  totalCashReceived: number
  totalSubscriptions: number
  outflowItems: OutflowItem[]
  totalCashOutflows: number
  netCashFlow: number
  paymentMethodBreakdown: { method: string; amount: number }[]
  expenseCategoryBreakdown: { category: string; amount: number }[]
  pendingInvoices: PendingInvoiceItem[]
  trading: {
    grossRevenue: number
    totalCOGS: number
    grossProfit: number
    grossMargin: number
    operatingExpenses: number
    netProfit: number
    netMargin: number
    invoicesCount: number
    collectionRate: number
  }
  pipeline: {
    totalQuotes: number
    totalQuotedValue: number
    unconfirmedCount: number
    awaitingStockCount: number
    stockReadyCount: number
    convertedCount: number
    conversionRate: number
  }
  inventoryAudit: {
    inboundUnits: number
    outboundUnits: number
    returnedUnits: number
    adjustmentUnits: number
    shrinkageValue: number
    movementsCount: number
    stockTakes: StockTakeSummary[]
  }
  topProducts: TopProductItem[]
  actionPoints: ActionPointItem[]
  advisory?: {
    healthRating: 'STRONG' | 'STABLE' | 'ATTENTION REQUIRED' | 'CRITICAL'
    executiveSummary: string
    recommendations: Array<{
      area: string
      severity: 'HIGH' | 'MEDIUM' | 'POSITIVE'
      finding: string
      action: string
    }>
  }
}

export default function ReconciliationReportPage() {
  const [selectedMonth, setSelectedMonth] = useState(() => format(new Date(), 'yyyy-MM'))
  const [data, setData] = useState<ReconciliationData | null>(null)
  const [loading, setLoading] = useState(true)
  const [showAddAction, setShowAddAction] = useState(false)
  const [newActionTitle, setNewActionTitle] = useState('')
  const [newActionAmount, setNewActionAmount] = useState('')
  const [newActionPerson, setNewActionPerson] = useState('')

  const loadData = useCallback(async (month: string) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/reconciliation?month=${month}`, { cache: 'no-store' })
      const json = await res.json()
      if (json.data) {
        setData(json.data)
      }
    } catch {
      toast('Failed to load audit report', 'error')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData(selectedMonth)
  }, [selectedMonth, loadData])

  const toggleAction = async (id: string, currentStatus: string) => {
    const nextStatus = currentStatus === 'COMPLETED' ? 'PENDING' : 'COMPLETED'
    try {
      const res = await fetch('/api/reconciliation', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: nextStatus }),
      })
      if (!res.ok) throw new Error()
      toast(`Action marked as ${nextStatus.toLowerCase()}`)
      loadData(selectedMonth)
    } catch {
      toast('Failed to update action status', 'error')
    }
  }

  const handleAddAction = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newActionTitle.trim()) return
    try {
      const res = await fetch('/api/reconciliation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newActionTitle.trim(),
          amount: parseFloat(newActionAmount) || 0,
          person: newActionPerson.trim() || undefined,
          category: 'OPERATIONAL',
        }),
      })
      if (!res.ok) throw new Error()
      toast('Audit action item added')
      setNewActionTitle('')
      setNewActionAmount('')
      setNewActionPerson('')
      setShowAddAction(false)
      loadData(selectedMonth)
    } catch {
      toast('Failed to add action item', 'error')
    }
  }

  const exportCSV = () => {
    if (!data) return
    const lines: string[] = []
    lines.push(`PODMYTH MEDICAL APPAREL & DIAGNOSTIC GEAR`)
    lines.push(`MONTHLY FINANCIAL & INVENTORY AUDIT - ${data.monthLabel.toUpperCase()}`)
    lines.push(`Generated: ${new Date().toISOString()}`)
    lines.push(``)
    lines.push(`1. CONSOLIDATED ASSET STANDPOINT`)
    lines.push(`Metric,Amount (USD)`)
    lines.push(`Opening Cash Balance,${data.openingCash.toFixed(2)}`)
    lines.push(`Closing Physical Cash Available,${data.cashAvailable.toFixed(2)}`)
    lines.push(`Outstanding Pending Receivables,${data.pendingFunds.toFixed(2)}`)
    lines.push(`Stock Inventory Valuation (Selling),${data.stockInventoryValue.toFixed(2)}`)
    lines.push(`Stock Inventory Valuation (Cost),${data.stockInventoryCost.toFixed(2)}`)
    lines.push(`TOTAL RECORDED ASSETS,${data.totalRecordedAssets.toFixed(2)}`)
    lines.push(``)
    lines.push(`2. TRADING P&L & COLLECTION`)
    lines.push(`Gross Billed Revenue,${data.trading.grossRevenue.toFixed(2)}`)
    lines.push(`Cost of Goods Sold (COGS),${data.trading.totalCOGS.toFixed(2)}`)
    lines.push(`Gross Profit,${data.trading.grossProfit.toFixed(2)}`)
    lines.push(`Operating Expenses,${data.trading.operatingExpenses.toFixed(2)}`)
    lines.push(`Net Profit,${data.trading.netProfit.toFixed(2)}`)
    lines.push(`Collection Rate %,${data.trading.collectionRate.toFixed(1)}%`)
    lines.push(``)
    lines.push(`3. QUOTATION & ORDER PIPELINE`)
    lines.push(`Quotes Issued,${data.pipeline.totalQuotes}`)
    lines.push(`Unconfirmed Quotes,${data.pipeline.unconfirmedCount}`)
    lines.push(`Confirmed Awaiting Stock (TANC),${data.pipeline.awaitingStockCount}`)
    lines.push(`Stock Ready to Invoice,${data.pipeline.stockReadyCount}`)
    lines.push(`Converted to Invoice,${data.pipeline.convertedCount}`)
    lines.push(``)
    lines.push(`4. INVENTORY MOVEMENTS`)
    lines.push(`Inbound Units,${data.inventoryAudit.inboundUnits}`)
    lines.push(`Outbound Units Sold,${data.inventoryAudit.outboundUnits}`)
    lines.push(`Returned Units,${data.inventoryAudit.returnedUnits}`)
    lines.push(`Net Adjustments,${data.inventoryAudit.adjustmentUnits}`)
    lines.push(`Shrinkage Loss,${data.inventoryAudit.shrinkageValue.toFixed(2)}`)
    lines.push(``)
    lines.push(`5. CASH INFLOWS (PAYMENTS)`)
    lines.push(`Source,Amount (USD),Method,Date`)
    data.inflowItems.forEach(i => {
      lines.push(`"${i.source}",${i.amount.toFixed(2)},"${i.method || 'CASH'}","${i.date || ''}"`)
    })
    lines.push(``)
    lines.push(`6. CASH OUTFLOWS (EXPENSES)`)
    lines.push(`Description,Category,Amount (USD),Date`)
    data.outflowItems.forEach(o => {
      lines.push(`"${o.description}","${o.category}",${o.amount.toFixed(2)},"${o.date || ''}"`)
    })
    if (data.advisory) {
      lines.push(``)
      lines.push(`7. EXECUTIVE FINANCIAL ADVISORY (${data.advisory.healthRating})`)
      lines.push(`"${data.advisory.executiveSummary.replace(/"/g, '""')}"`)
      lines.push(`Area,Severity,Finding,Recommended Action`)
      data.advisory.recommendations.forEach(r => {
        lines.push(`"${r.area}","${r.severity}","${r.finding.replace(/"/g, '""')}","${r.action.replace(/"/g, '""')}"`)
      })
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `PodMyth-Monthly-Audit-${data.month}.csv`
    a.click()
    URL.revokeObjectURL(url)
    toast('Audit CSV downloaded successfully')
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-[22px] font-bold text-[#1d1d1f] tracking-tight">
              Monthly Financial &amp; Operations Audit
            </h1>
            {data?.isCurrentMonth && (
              <span className="badge-pending">Current Month</span>
            )}
          </div>
          <p className="text-[13px] text-[#6e6e73] mt-0.5">
            Live reconciliation across Invoices, Quotations, Cash Receipts, Expenses, and Inventory
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 bg-white border border-[#E8E8ED] px-3 py-2 rounded-[10px] shadow-sm">
            <Calendar size={14} className="text-[#6e6e73]" />
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="bg-transparent text-[13px] font-semibold text-[#1d1d1f] border-none focus:outline-none cursor-pointer"
            >
              {data?.availableMonths?.map(m => (
                <option key={m.value} value={m.value}>
                  {m.label} {m.isCurrent ? '(Current)' : ''}
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={exportCSV}
            disabled={!data || loading}
            className="btn-secondary text-xs"
          >
            <FileSpreadsheet size={14} /> Export CSV
          </button>

          <button
            onClick={() => window.print()}
            disabled={!data || loading}
            className="btn-primary text-xs"
          >
            <Printer size={14} /> Print / PDF
          </button>
        </div>
      </div>

      {loading && (
        <div className="card p-12 text-center text-xs font-semibold text-[#6e6e73] uppercase tracking-wider">
          Auditing {selectedMonth} records…
        </div>
      )}

      {data && !loading && (
        <>
          {/* 1. 4-Pillar Asset Standpoint */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="stat-card">
              <p className="label mb-2">Closing Cash Position</p>
              <p className="text-[26px] font-bold text-[#1d1d1f] tabular-nums leading-none">
                {formatCurrency(data.cashAvailable)}
              </p>
              <p className="text-[12px] text-[#aeaeb2] mt-2">
                Open {formatCurrency(data.openingCash)} · Net {data.netCashFlow >= 0 ? '+' : ''}{formatCurrency(data.netCashFlow)}
              </p>
            </div>

            <div className="stat-card">
              <p className="label mb-2">Pending Receivables</p>
              <p className="text-[26px] font-bold text-[#C62828] tabular-nums leading-none">
                {formatCurrency(data.pendingFunds)}
              </p>
              <p className="text-[12px] text-[#aeaeb2] mt-2">
                {data.pendingInvoices.length} unpaid/partial invoice{data.pendingInvoices.length === 1 ? '' : 's'}
              </p>
            </div>

            <div className="stat-card">
              <p className="label mb-2">Live Stock Valuation</p>
              <p className="text-[26px] font-bold text-[#1d1d1f] tabular-nums leading-none">
                {formatCurrency(data.stockInventoryValue)}
              </p>
              <p className="text-[12px] text-[#aeaeb2] mt-2">
                {data.stockUnitsCount} units · Cost {formatCurrency(data.stockInventoryCost)}
              </p>
            </div>

            <div className="stat-card" style={{ background: '#1d1d1f' }}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] mb-2" style={{ color: '#8e8e93' }}>
                Total Consolidated Assets
              </p>
              <p className="text-[26px] font-bold tabular-nums leading-none text-white">
                {formatCurrency(data.totalRecordedAssets)}
              </p>
              <p className="text-[12px] mt-2" style={{ color: '#8e8e93' }}>
                Cash + Receivables + Stock
              </p>
            </div>
          </div>

          {/* 1B. Executive Financial Advisor Summary & Recommendations */}
          {data.advisory && (
            <div className="card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E8E8ED]">
                <div>
                  <h2 className="text-[15px] font-bold text-[#1d1d1f]">
                    Executive Financial Advisory — {data.monthLabel}
                  </h2>
                  <p className="text-[12px] text-[#6e6e73]">
                    Corporate assessment &amp; strategic recommendations based on live ledger figures
                  </p>
                </div>
                <span className={`px-3 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                  data.advisory.healthRating === 'CRITICAL' || data.advisory.healthRating === 'ATTENTION REQUIRED'
                    ? 'bg-[rgba(198,40,40,0.08)] text-[#C62828]'
                    : data.advisory.healthRating === 'STRONG'
                    ? 'bg-[#1d1d1f] text-white'
                    : 'bg-[#F5F5F7] text-[#1d1d1f]'
                }`}>
                  Rating: {data.advisory.healthRating}
                </span>
              </div>

              <p className="text-[13px] text-[#1d1d1f] leading-relaxed bg-[#F5F5F7] rounded-[12px] p-4">
                {data.advisory.executiveSummary}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {data.advisory.recommendations.map((rec, i) => (
                  <div key={i} className="rounded-[12px] border border-[#E8E8ED] p-4 space-y-1.5 bg-white">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-bold text-[#1d1d1f]">{rec.area}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        rec.severity === 'HIGH'
                          ? 'bg-[rgba(198,40,40,0.08)] text-[#C62828]'
                          : rec.severity === 'MEDIUM'
                          ? 'bg-[#F5F5F7] text-[#1d1d1f]'
                          : 'bg-[#1d1d1f] text-white'
                      }`}>
                        {rec.severity === 'POSITIVE' ? 'HEALTHY' : rec.severity === 'HIGH' ? 'PRIORITY' : 'MONITOR'}
                      </span>
                    </div>
                    <p className="text-[12px] text-[#6e6e73] leading-relaxed">{rec.finding}</p>
                    <p className="text-[12px] font-semibold text-[#1d1d1f] pt-1">
                      Recommendation: <span className="font-normal text-[#1d1d1f]">{rec.action}</span>
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 2. Trading P&L + Quotation Pipeline + Inventory Audit */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Trading P&L */}
            <div className="card space-y-3">
              <div className="flex items-center justify-between pb-3 border-b border-[#E8E8ED]">
                <h2 className="text-[14px] font-semibold text-[#1d1d1f]">Trading P&amp;L ({data.monthLabel})</h2>
                <Link href="/finance/pl" className="text-xs text-[#C62828] font-semibold hover:underline">
                  Full P&amp;L →
                </Link>
              </div>
              <div className="space-y-2 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-[#6e6e73]">Billed Revenue ({data.trading.invoicesCount} inv)</span>
                  <span className="font-semibold tabular-nums">{formatCurrency(data.trading.grossRevenue)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6e6e73]">Cost of Goods Sold</span>
                  <span className="font-semibold tabular-nums text-[#C62828]">-{formatCurrency(data.trading.totalCOGS)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#F5F5F7]">
                  <span className="font-semibold">Gross Profit ({formatPercent(data.trading.grossMargin)})</span>
                  <span className="font-bold tabular-nums">{formatCurrency(data.trading.grossProfit)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6e6e73]">Operating Expenses</span>
                  <span className="font-semibold tabular-nums text-[#C62828]">-{formatCurrency(data.trading.operatingExpenses)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#E8E8ED]">
                  <span className="font-bold text-[#1d1d1f]">Net Profit ({formatPercent(data.trading.netMargin)})</span>
                  <span className={`font-bold tabular-nums ${data.trading.netProfit < 0 ? 'text-[#C62828]' : 'text-[#1d1d1f]'}`}>
                    {formatCurrency(data.trading.netProfit)}
                  </span>
                </div>
                <div className="flex justify-between text-xs pt-2 border-t border-[#F5F5F7]">
                  <span className="text-[#6e6e73]">Cash Collection Efficiency</span>
                  <span className="font-semibold tabular-nums">{formatPercent(data.trading.collectionRate)}</span>
                </div>
              </div>
            </div>

            {/* Quotation & Order Pipeline */}
            <div className="card space-y-3">
              <div className="flex items-center justify-between pb-3 border-b border-[#E8E8ED]">
                <h2 className="text-[14px] font-semibold text-[#1d1d1f]">Quotation Pipeline</h2>
                <Link href="/quotations" className="text-xs text-[#C62828] font-semibold hover:underline">
                  Quotes →
                </Link>
              </div>
              <div className="space-y-2 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-[#6e6e73]">Quotes Issued</span>
                  <span className="font-semibold tabular-nums">
                    {data.pipeline.totalQuotes} ({formatCurrency(data.pipeline.totalQuotedValue)})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6e6e73]">Unconfirmed (Pending Client)</span>
                  <span className="font-semibold tabular-nums">{data.pipeline.unconfirmedCount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6e6e73]">Confirmed · Awaiting TANC Stock</span>
                  <span className="font-semibold tabular-nums text-[#C62828]">{data.pipeline.awaitingStockCount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6e6e73]">Confirmed · Stock Ready</span>
                  <span className="font-semibold tabular-nums">{data.pipeline.stockReadyCount}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#E8E8ED]">
                  <span className="font-bold text-[#1d1d1f]">Converted to Invoice</span>
                  <span className="font-bold tabular-nums">{data.pipeline.convertedCount}</span>
                </div>
                <div className="flex justify-between text-xs pt-2 border-t border-[#F5F5F7]">
                  <span className="text-[#6e6e73]">Quote Confirmation Rate</span>
                  <span className="font-semibold tabular-nums">{formatPercent(data.pipeline.conversionRate)}</span>
                </div>
              </div>
            </div>

            {/* Inventory & Stock Take Audit */}
            <div className="card space-y-3">
              <div className="flex items-center justify-between pb-3 border-b border-[#E8E8ED]">
                <h2 className="text-[14px] font-semibold text-[#1d1d1f]">Inventory &amp; Stock Take Audit</h2>
                <Link href="/inventory/stocktake" className="text-xs text-[#C62828] font-semibold hover:underline">
                  Stock Take →
                </Link>
              </div>
              <div className="space-y-2 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-[#6e6e73]">Inbound Received</span>
                  <span className="font-semibold tabular-nums">+{data.inventoryAudit.inboundUnits} units</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6e6e73]">Outbound Sold</span>
                  <span className="font-semibold tabular-nums text-[#C62828]">-{data.inventoryAudit.outboundUnits} units</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6e6e73]">Returned / Void Restored</span>
                  <span className="font-semibold tabular-nums">+{data.inventoryAudit.returnedUnits} units</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6e6e73]">Stock Take Net Adjustments</span>
                  <span className="font-semibold tabular-nums">
                    {data.inventoryAudit.adjustmentUnits > 0 ? `+${data.inventoryAudit.adjustmentUnits}` : data.inventoryAudit.adjustmentUnits} units
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#E8E8ED]">
                  <span className="font-bold text-[#1d1d1f]">Shrinkage Loss (Cost)</span>
                  <span className={`font-bold tabular-nums ${data.inventoryAudit.shrinkageValue > 0 ? 'text-[#C62828]' : 'text-[#1d1d1f]'}`}>
                    {formatCurrency(data.inventoryAudit.shrinkageValue)}
                  </span>
                </div>
                <div className="flex justify-between text-xs pt-2 border-t border-[#F5F5F7]">
                  <span className="text-[#6e6e73]">Stock Takes Logged</span>
                  <span className="font-semibold tabular-nums">{data.inventoryAudit.stockTakes.length}</span>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Cash Inflows vs Cash Outflows */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Inflows */}
            <div className="card p-0 overflow-hidden">
              <div className="px-5 py-4 flex items-center justify-between border-b border-[#E8E8ED]">
                <div className="flex items-center gap-2">
                  <ArrowDownLeft size={16} className="text-[#1d1d1f]" />
                  <h2 className="text-[14px] font-semibold text-[#1d1d1f]">Cash Inflows ({data.inflowItems.length})</h2>
                </div>
                <span className="text-[14px] font-bold tabular-nums">{formatCurrency(data.totalCashReceived)}</span>
              </div>
              {data.paymentMethodBreakdown.length > 0 && (
                <div className="px-5 py-2.5 bg-[#F5F5F7] border-b border-[#E8E8ED] flex flex-wrap gap-3 text-xs">
                  {data.paymentMethodBreakdown.map(m => (
                    <span key={m.method} className="text-[#6e6e73]">
                      <strong className="text-[#1d1d1f]">{m.method.replace('_', ' ')}:</strong> {formatCurrency(m.amount)}
                    </span>
                  ))}
                </div>
              )}
              <div className="divide-y divide-[#F5F5F7] max-h-72 overflow-y-auto">
                {data.inflowItems.length === 0 ? (
                  <p className="p-6 text-center text-xs text-[#aeaeb2]">No cash payments recorded in {data.monthLabel}.</p>
                ) : (
                  data.inflowItems.map((item, idx) => (
                    <div key={idx} className="px-5 py-3 flex items-center justify-between text-[13px]">
                      <div>
                        <p className="font-medium text-[#1d1d1f]">{item.source}</p>
                        <p className="text-[11px] text-[#6e6e73]">{item.date} · {(item.method || 'CASH').replace('_', ' ')}</p>
                      </div>
                      <span className="font-semibold tabular-nums text-[#1d1d1f]">+{formatCurrency(item.amount)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Outflows */}
            <div className="card p-0 overflow-hidden">
              <div className="px-5 py-4 flex items-center justify-between border-b border-[#E8E8ED]">
                <div className="flex items-center gap-2">
                  <ArrowUpRight size={16} className="text-[#C62828]" />
                  <h2 className="text-[14px] font-semibold text-[#1d1d1f]">Operating Outflows ({data.outflowItems.length})</h2>
                </div>
                <span className="text-[14px] font-bold tabular-nums text-[#C62828]">{formatCurrency(data.totalCashOutflows)}</span>
              </div>
              {data.expenseCategoryBreakdown.length > 0 && (
                <div className="px-5 py-2.5 bg-[#F5F5F7] border-b border-[#E8E8ED] flex flex-wrap gap-3 text-xs">
                  {data.expenseCategoryBreakdown.map(c => (
                    <span key={c.category} className="text-[#6e6e73]">
                      <strong className="text-[#1d1d1f]">{c.category}:</strong> {formatCurrency(c.amount)}
                    </span>
                  ))}
                </div>
              )}
              <div className="divide-y divide-[#F5F5F7] max-h-72 overflow-y-auto">
                {data.outflowItems.length === 0 ? (
                  <p className="p-6 text-center text-xs text-[#aeaeb2]">No operating expenses recorded in {data.monthLabel}.</p>
                ) : (
                  data.outflowItems.map((item, idx) => (
                    <div key={idx} className="px-5 py-3 flex items-center justify-between text-[13px]">
                      <div>
                        <p className="font-medium text-[#1d1d1f]">{item.description}</p>
                        <p className="text-[11px] text-[#6e6e73]">{item.date} · {item.category}</p>
                      </div>
                      <span className="font-semibold tabular-nums text-[#C62828]">-{formatCurrency(item.amount)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* 4. Pending Receivables + Action Points */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Pending Receivables */}
            <div className="card p-0 overflow-hidden">
              <div className="px-5 py-4 flex items-center justify-between border-b border-[#E8E8ED]">
                <h2 className="text-[14px] font-semibold text-[#1d1d1f]">Outstanding Client Receivables</h2>
                <Link href="/invoices" className="text-xs text-[#C62828] font-semibold hover:underline">
                  All Invoices →
                </Link>
              </div>
              <div className="divide-y divide-[#F5F5F7]">
                {data.pendingInvoices.length === 0 ? (
                  <p className="p-6 text-center text-xs text-[#aeaeb2]">All invoices settled as of {data.monthLabel}.</p>
                ) : (
                  data.pendingInvoices.map(inv => (
                    <Link
                      key={inv.id}
                      href={`/invoices/${inv.id}`}
                      className="px-5 py-3 flex items-center justify-between hover:bg-[#FAFAFA] transition-colors"
                    >
                      <div>
                        <p className="text-[13px] font-semibold text-[#1d1d1f]">{inv.clientName}</p>
                        <p className="text-[11px] text-[#6e6e73]">{inv.refNumber} · {inv.issueDate}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[13px] font-bold text-[#C62828] tabular-nums">{formatCurrency(inv.pending)}</p>
                        <p className="text-[10px] text-[#aeaeb2] tabular-nums">of {formatCurrency(inv.total)}</p>
                      </div>
                    </Link>
                  ))
                )}
              </div>
            </div>

            {/* Action Points */}
            <div className="card p-0 overflow-hidden">
              <div className="px-5 py-4 flex items-center justify-between border-b border-[#E8E8ED]">
                <h2 className="text-[14px] font-semibold text-[#1d1d1f]">Audit Action Points</h2>
                <button
                  type="button"
                  onClick={() => setShowAddAction(!showAddAction)}
                  className="btn-secondary text-xs py-1 px-2.5"
                >
                  <Plus size={13} /> Add Item
                </button>
              </div>

              {showAddAction && (
                <form onSubmit={handleAddAction} className="p-4 bg-[#F5F5F7] border-b border-[#E8E8ED] space-y-2">
                  <input
                    className="input text-xs"
                    placeholder="Action item title (e.g. Follow up St John balance)..."
                    value={newActionTitle}
                    onChange={e => setNewActionTitle(e.target.value)}
                    required
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      step="0.01"
                      className="input text-xs"
                      placeholder="Amount ($)"
                      value={newActionAmount}
                      onChange={e => setNewActionAmount(e.target.value)}
                    />
                    <input
                      className="input text-xs"
                      placeholder="Person / Client"
                      value={newActionPerson}
                      onChange={e => setNewActionPerson(e.target.value)}
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setShowAddAction(false)} className="btn-ghost text-xs">Cancel</button>
                    <button type="submit" className="btn-primary text-xs">Save Action</button>
                  </div>
                </form>
              )}

              <div className="divide-y divide-[#F5F5F7]">
                {data.actionPoints.length === 0 ? (
                  <p className="p-6 text-center text-xs text-[#aeaeb2]">No audit action points logged.</p>
                ) : (
                  data.actionPoints.map(act => {
                    const done = act.status === 'COMPLETED'
                    return (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => toggleAction(act.id, act.status)}
                        className="w-full text-left px-5 py-3 flex items-center justify-between hover:bg-[#FAFAFA] transition-colors"
                      >
                        <div className="flex items-start gap-2.5">
                          {done ? (
                            <CheckCircle2 size={16} className="text-[#1d1d1f] mt-0.5 shrink-0" />
                          ) : (
                            <Circle size={16} className="text-[#C62828] mt-0.5 shrink-0" />
                          )}
                          <div>
                            <p className={`text-[13px] font-medium ${done ? 'line-through text-[#aeaeb2]' : 'text-[#1d1d1f]'}`}>
                              {act.title}
                            </p>
                            {act.person && <p className="text-[11px] text-[#6e6e73]">{act.person}</p>}
                          </div>
                        </div>
                        {act.amount > 0 && (
                          <span className="text-[13px] font-semibold tabular-nums text-[#1d1d1f]">
                            {formatCurrency(act.amount)}
                          </span>
                        )}
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
