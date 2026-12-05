import { prisma } from '@/lib/prisma'
import { ok, err } from '@/lib/api'
import { startOfMonth, endOfMonth, format } from 'date-fns'
import { z } from 'zod'
import { CASH_BASELINE_AMOUNT, CASH_BASELINE_AT } from '@/lib/reconciliation'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const currentMonth = format(new Date(), 'yyyy-MM')
  const requestedMonth = searchParams.get('month') || currentMonth

  // Discover all months across documents, payments, expenses, stock movements, and stock takes
  const [docDates, payDates, expDates, moveDates] = await Promise.all([
    prisma.document.findMany({ select: { issueDate: true }, orderBy: { issueDate: 'desc' } }),
    prisma.payment.findMany({ select: { paidAt: true }, orderBy: { paidAt: 'desc' } }),
    prisma.expense.findMany({ select: { date: true }, orderBy: { date: 'desc' } }),
    prisma.stockMovement.findMany({ select: { createdAt: true }, orderBy: { createdAt: 'desc' } }),
  ])

  const monthSet = new Set<string>([currentMonth])
  docDates.forEach(d => monthSet.add(format(new Date(d.issueDate), 'yyyy-MM')))
  payDates.forEach(p => monthSet.add(format(new Date(p.paidAt), 'yyyy-MM')))
  expDates.forEach(e => monthSet.add(format(new Date(e.date), 'yyyy-MM')))
  moveDates.forEach(m => monthSet.add(format(new Date(m.createdAt), 'yyyy-MM')))

  const availableMonths = Array.from(monthSet)
    .sort((a, b) => b.localeCompare(a))
    .map(m => {
      const [y, mo] = m.split('-')
      const d = new Date(Number(y), Number(mo) - 1, 1)
      return {
        value: m,
        label: format(d, 'MMMM yyyy'),
        isCurrent: m === currentMonth,
      }
    })

  const [yearStr, monthStr] = requestedMonth.split('-')
  const startDate = startOfMonth(new Date(Number(yearStr), Number(monthStr) - 1, 1))
  const endDate = endOfMonth(startDate)
  const monthLabel = format(startDate, 'MMMM yyyy')
  const monthNameOnly = format(startDate, 'MMMM')
  const yearNumber = Number(yearStr)

  const [
    physicalVariants,
    actionPoints,
    monthInvoices,
    monthQuotes,
    monthExpenses,
    monthPayments,
    monthSubscriptions,
    monthMovements,
    monthStockTakes,
    pendingInvoices,
    priorPayments,
    priorExpenses,
  ] = await Promise.all([
    prisma.variant.findMany({
      where: { product: { isService: false } },
      include: { product: { include: { category: true } } },
    }),
    prisma.actionPoint.findMany({ orderBy: { createdAt: 'asc' } }),
    prisma.document.findMany({
      where: {
        type: 'INVOICE',
        status: { notIn: ['VOID', 'CANCELLED'] },
        issueDate: { gte: startDate, lte: endDate },
      },
      include: { client: true, items: true },
      orderBy: { issueDate: 'desc' },
    }),
    prisma.document.findMany({
      where: {
        type: 'QUOTATION',
        status: { notIn: ['VOID', 'CANCELLED'] },
        issueDate: { gte: startDate, lte: endDate },
      },
      include: { client: true },
    }),
    prisma.expense.findMany({
      where: { date: { gte: startDate, lte: endDate } },
      orderBy: { date: 'asc' },
    }),
    prisma.payment.findMany({
      where: { paidAt: { gte: startDate, lte: endDate } },
      include: { document: { include: { client: true } } },
      orderBy: { paidAt: 'asc' },
    }),
    prisma.memberSubscription.findMany({
      where: { month: monthNameOnly, year: yearNumber, status: 'PAID' },
    }),
    prisma.stockMovement.findMany({
      where: { createdAt: { gte: startDate, lte: endDate } },
      include: { variant: { include: { product: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.stockTake.findMany({
      where: { createdAt: { gte: startDate, lte: endDate } },
      include: { lines: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.document.findMany({
      where: {
        type: 'INVOICE',
        status: { in: ['DELIVERED_PENDING', 'PARTIAL'] },
        issueDate: { lte: endDate },
      },
      include: { client: true },
      orderBy: { issueDate: 'asc' },
    }),
    prisma.payment.aggregate({
      where: { paidAt: { lt: startDate } },
      _sum: { amount: true },
    }),
    prisma.expense.aggregate({
      where: { date: { lt: startDate } },
      _sum: { amount: true },
    }),
  ])

  // 1. Live Stock Valuation
  const stockUnitsCount = physicalVariants.reduce((s, v) => s + v.stockQty, 0)
  const stockInventoryValue = physicalVariants.reduce(
    (sum, v) => sum + v.stockQty * Number(v.defaultSellPrice),
    0
  )
  const stockInventoryCost = physicalVariants.reduce(
    (sum, v) => sum + v.stockQty * Number(v.defaultBuyPrice),
    0
  )

  // 2. Trading P&L for requested month
  const grossRevenue = monthInvoices.reduce((s, inv) => s + Number(inv.totalSellPrice), 0)
  const totalCOGS = monthInvoices.reduce((s, inv) => s + Number(inv.totalBuyPrice), 0)
  const grossProfit = grossRevenue - totalCOGS
  const grossMargin = grossRevenue > 0 ? (grossProfit / grossRevenue) * 100 : 0

  const totalOperatingExpenses = monthExpenses.reduce((s, e) => s + Number(e.amount), 0)
  const netTradingProfit = grossProfit - totalOperatingExpenses
  const netMargin = grossRevenue > 0 ? (netTradingProfit / grossRevenue) * 100 : 0

  // Top products for the month
  const productMoveMap: Record<string, { name: string; unitsSold: number; revenue: number; cogs: number; profit: number }> = {}
  monthInvoices.forEach(inv => {
    inv.items.forEach(it => {
      const clean = it.description.split('–')[0].split('-')[0].trim()
      if (!productMoveMap[clean]) {
        productMoveMap[clean] = { name: clean, unitsSold: 0, revenue: 0, cogs: 0, profit: 0 }
      }
      productMoveMap[clean].unitsSold += it.qty
      productMoveMap[clean].revenue += Number(it.lineTotal)
      productMoveMap[clean].cogs += Number(it.lineCost)
      productMoveMap[clean].profit += Number(it.lineProfit)
    })
  })
  const topProducts = Object.values(productMoveMap).sort((a, b) => b.unitsSold - a.unitsSold)

  // 3. Cash Reconciliation
  // For current/future periods (>= Dec 2026), anchor closing cash to the verified $570.50 baseline as of 5 Dec 2026
  const totalInvoicePayments = monthPayments.reduce((s, p) => s + Number(p.amount), 0)
  const totalSubscriptions = monthSubscriptions.reduce((s, m) => s + Number(m.amount), 0)
  const totalCashReceived = totalInvoicePayments + totalSubscriptions
  const totalCashOutflows = totalOperatingExpenses

  let openingCash = Number(priorPayments._sum.amount ?? 0) - Number(priorExpenses._sum.amount ?? 0)
  let closingCash = openingCash + totalCashReceived - totalCashOutflows

  if (requestedMonth >= '2026-12') {
    const [postBasePay, postBaseSubs, postBaseExp] = await Promise.all([
      prisma.payment.aggregate({
        where: { createdAt: { gt: CASH_BASELINE_AT }, paidAt: { lte: endDate } },
        _sum: { amount: true },
      }),
      prisma.memberSubscription.aggregate({
        where: { status: 'PAID', createdAt: { gt: CASH_BASELINE_AT, lte: endDate } },
        _sum: { amount: true },
      }),
      prisma.expense.aggregate({
        where: { createdAt: { gt: CASH_BASELINE_AT }, date: { lte: endDate } },
        _sum: { amount: true },
      }),
    ])
    closingCash =
      CASH_BASELINE_AMOUNT +
      Number(postBasePay._sum.amount ?? 0) +
      Number(postBaseSubs._sum.amount ?? 0) -
      Number(postBaseExp._sum.amount ?? 0)
    openingCash = closingCash - (totalCashReceived - totalCashOutflows)
  }

  // Payment method breakdown
  const methodMap: Record<string, number> = {}
  monthPayments.forEach(p => {
    const m = p.method || 'USD_CASH'
    methodMap[m] = (methodMap[m] ?? 0) + Number(p.amount)
  })
  const paymentMethodBreakdown = Object.entries(methodMap)
    .map(([method, amount]) => ({ method, amount }))
    .sort((a, b) => b.amount - a.amount)

  // Expense category breakdown
  const expCatMap: Record<string, number> = {}
  monthExpenses.forEach(e => {
    const c = e.category || 'OTHER'
    expCatMap[c] = (expCatMap[c] ?? 0) + Number(e.amount)
  })
  const expenseCategoryBreakdown = Object.entries(expCatMap)
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount)

  // 4. Receivables
  const totalPendingInvoices = pendingInvoices.reduce(
    (s, inv) => s + Math.max(0, Number(inv.totalSellPrice) - Number(inv.amountPaid)),
    0
  )

  const totalRecordedAssets = closingCash + totalPendingInvoices + stockInventoryValue

  // 5. Quotation & Order Pipeline Audit
  const totalQuotes = monthQuotes.length
  const totalQuotedValue = monthQuotes.reduce((s, q) => s + Number(q.totalSellPrice), 0)
  const unconfirmedCount = monthQuotes.filter(q => q.status === 'DRAFT' || q.status === 'ISSUED').length
  const awaitingStockCount = monthQuotes.filter(q => q.status === 'ORDER_PRESSED').length
  const stockReadyCount = monthQuotes.filter(q => q.status === 'STOCK_READY').length
  const convertedCount = monthQuotes.filter(q => q.status === 'ACCEPTED').length
  const confirmedOrConverted = awaitingStockCount + stockReadyCount + convertedCount
  const conversionRate = totalQuotes > 0 ? (confirmedOrConverted / totalQuotes) * 100 : 0

  // 6. Inventory Movements & Stock Take Audit for the month
  let inboundUnits = 0
  let outboundUnits = 0
  let returnedUnits = 0
  let adjustmentUnits = 0
  let shrinkageValue = 0

  monthMovements.forEach(m => {
    if (m.type === 'INBOUND') inboundUnits += m.qty
    else if (m.type === 'OUTBOUND_SALE' || m.type === 'SALE') outboundUnits += Math.abs(m.qty)
    else if (m.type === 'RETURN' || m.type === 'RETURN_VOID') returnedUnits += m.qty
    else if (m.type === 'ADJUSTMENT' || m.type === 'SHRINKAGE') {
      adjustmentUnits += m.qty
      if (m.qty < 0) shrinkageValue += Math.abs(m.qty) * Number(m.buyingPrice)
    }
  })

  const stockTakesSummary = monthStockTakes.map(st => {
    const netVarianceUnits = st.lines.reduce((s, l) => s + l.variance, 0)
    const stShrinkage = st.lines.reduce((s, l) => s + (l.variance < 0 ? Number(l.varianceValue) : 0), 0)
    return {
      id: st.id,
      status: st.status,
      createdAt: st.createdAt.toISOString(),
      reconciledAt: st.reconciledAt ? st.reconciledAt.toISOString() : null,
      linesCount: st.lines.length,
      netVarianceUnits,
      shrinkageLoss: stShrinkage,
    }
  })

  const inflowItems = [
    ...monthPayments.map(p => ({
      source: p.document?.client?.name ? `${p.document.client.name} (${p.document.refNumber})` : (p.notes || 'Direct Payment'),
      amount: Number(p.amount),
      method: p.method,
      date: format(new Date(p.paidAt), 'yyyy-MM-dd'),
      ref: p.document?.refNumber,
    })),
    ...monthSubscriptions.map(s => ({
      source: `Member Contribution — ${s.memberName}`,
      amount: Number(s.amount),
      method: 'SUBSCRIPTION',
      date: format(new Date(s.createdAt), 'yyyy-MM-dd'),
      ref: `${s.month} ${s.year}`,
    })),
  ]

  const outflowItems = monthExpenses.map(e => ({
    description: e.description,
    category: e.category,
    amount: Number(e.amount),
    date: format(new Date(e.date), 'yyyy-MM-dd'),
  }))

  // 7. Executive Financial Advisory Engine (Data-driven CFO analysis)
  const fmt = (n: number) => `$${n.toFixed(2)}`
  const netCashFlowVal = totalCashReceived - totalCashOutflows
  const collectionRateVal = grossRevenue > 0 ? Math.min(100, (totalInvoicePayments / grossRevenue) * 100) : 0
  const unconfirmedQuoteVal = monthQuotes
    .filter(q => q.status === 'DRAFT' || q.status === 'ISSUED')
    .reduce((s, q) => s + Number(q.totalSellPrice), 0)

  const recommendations: Array<{
    area: string
    severity: 'HIGH' | 'MEDIUM' | 'POSITIVE'
    finding: string
    action: string
  }> = []

  // A. Liquidity & Cash Flow
  if (closingCash < 0) {
    recommendations.push({
      area: 'Liquidity & Cash Position',
      severity: 'HIGH',
      finding: `Closing cash position is negative (${fmt(closingCash)}), with operating outflows (${fmt(totalCashOutflows)}) exceeding inflows (${fmt(totalCashReceived)}).`,
      action: `Freeze non-essential overhead spending immediately and prioritize collecting ${fmt(totalPendingInvoices)} in outstanding receivables.`,
    })
  } else if (netCashFlowVal < 0) {
    recommendations.push({
      area: 'Cash Burn Warning',
      severity: 'MEDIUM',
      finding: `Net cash flow for ${monthLabel} is negative (${fmt(netCashFlowVal)}), reducing cash reserves from ${fmt(openingCash)} to ${fmt(closingCash)}.`,
      action: `Audit recurring overheads and accelerate conversion of confirmed orders to paid invoices before month-end.`,
    })
  } else {
    recommendations.push({
      area: 'Liquidity & Cash Flow',
      severity: 'POSITIVE',
      finding: `Positive net cash generation of ${fmt(netCashFlowVal)} in ${monthLabel}, bringing closing cash on hand to ${fmt(closingCash)}.`,
      action: `Maintain a minimum operating buffer of ${fmt(Math.max(100, totalOperatingExpenses * 1.5))} before committing surplus cash to speculative stock.`,
    })
  }

  // B. Receivables & Credit Control
  if (totalPendingInvoices > 0) {
    const topDebtors = pendingInvoices
      .map(inv => ({
        name: inv.client.name,
        ref: inv.refNumber,
        owing: Math.max(0, Number(inv.totalSellPrice) - Number(inv.amountPaid)),
      }))
      .sort((a, b) => b.owing - a.owing)
      .slice(0, 3)
    const debtorList = topDebtors.map(d => `${d.name} (${d.ref}: ${fmt(d.owing)})`).join(', ')
    const highRisk = grossRevenue > 0 ? totalPendingInvoices > grossRevenue * 0.35 : totalPendingInvoices > 50
    recommendations.push({
      area: 'Accounts Receivable & Credit Control',
      severity: highRisk ? 'HIGH' : 'MEDIUM',
      finding: `${fmt(totalPendingInvoices)} remains uncollected across ${pendingInvoices.length} invoice(s). Top balances: ${debtorList}.`,
      action: `Issue formal payment reminders with EcoCash USSD details and require a 50% upfront deposit on repeat orders from overdue accounts.`,
    })
  } else if (monthInvoices.length > 0) {
    recommendations.push({
      area: 'Accounts Receivable & Credit Control',
      severity: 'POSITIVE',
      finding: `Zero overdue receivables — 100% of invoiced sales up to ${monthLabel} have been settled.`,
      action: `Continue enforcing payment on delivery or deposit-before-processing terms.`,
    })
  }

  // C. Margin & Overhead Discipline
  if (monthInvoices.length > 0) {
    if (grossMargin < 30) {
      recommendations.push({
        area: 'Gross Margin Compression',
        severity: 'HIGH',
        finding: `Gross margin stands at ${grossMargin.toFixed(1)}% (${fmt(grossProfit)} on ${fmt(grossRevenue)} revenue), below the 30% target threshold.`,
        action: `Renegotiate unit wholesale costs with TANC or adjust retail pricing on low-margin SKUs.`,
      })
    } else if (netTradingProfit < 0) {
      const topExp = expenseCategoryBreakdown[0]
      recommendations.push({
        area: 'Overhead Absorption',
        severity: 'HIGH',
        finding: `Operating overheads (${fmt(totalOperatingExpenses)}) exceeded gross profit (${fmt(grossProfit)}), resulting in a net loss of ${fmt(netTradingProfit)}.${topExp ? ` Largest cost driver: ${topExp.category} (${fmt(topExp.amount)}).` : ''}`,
        action: `Cap discretionary spending in ${topExp ? topExp.category : 'overheads'} until monthly gross profit exceeds ${fmt(totalOperatingExpenses * 1.25)}.`,
      })
    } else {
      recommendations.push({
        area: 'Profitability & Margin Health',
        severity: 'POSITIVE',
        finding: `Healthy gross margin of ${grossMargin.toFixed(1)}% and net operating margin of ${netMargin.toFixed(1)}% (${fmt(netTradingProfit)} net profit).`,
        action: `Reinvest net surplus into top-selling variants while keeping overheads below 35% of gross profit.`,
      })
    }
  }

  // D. Inventory & TANC Procurement
  if (awaitingStockCount > 0) {
    recommendations.push({
      area: 'Fulfillment & TANC Procurement',
      severity: 'MEDIUM',
      finding: `${awaitingStockCount} confirmed client order(s) are currently blocked awaiting TANC stock delivery.`,
      action: `Submit the consolidated TANC Order List immediately to unlock trapped revenue and convert confirmed orders to invoices.`,
    })
  }
  if (shrinkageValue > 0) {
    recommendations.push({
      area: 'Inventory Control & Shrinkage',
      severity: 'HIGH',
      finding: `Stock take / manual adjustments recorded ${fmt(shrinkageValue)} in inventory shrinkage at cost during ${monthLabel}.`,
      action: `Enforce mandatory invoice creation before physical dispatch and conduct bi-weekly Stock Takes on high-value scrubs.`,
    })
  }

  // E. Quotation Pipeline
  if (unconfirmedCount > 0) {
    recommendations.push({
      area: 'Sales Pipeline Conversion',
      severity: 'MEDIUM',
      finding: `${unconfirmedCount} quotation(s) totaling ${fmt(unconfirmedQuoteVal)} remain unconfirmed by clients (${conversionRate.toFixed(0)}% confirmation rate).`,
      action: `Follow up via WhatsApp/call within 48 hours of issuing quotes to convert pending interest into confirmed orders.`,
    })
  }

  const highIssues = recommendations.filter(r => r.severity === 'HIGH').length
  const medIssues = recommendations.filter(r => r.severity === 'MEDIUM').length
  const healthRating: 'STRONG' | 'STABLE' | 'ATTENTION REQUIRED' | 'CRITICAL' =
    highIssues >= 2 || closingCash < 0
      ? 'CRITICAL'
      : highIssues === 1
      ? 'ATTENTION REQUIRED'
      : medIssues >= 2
      ? 'STABLE'
      : 'STRONG'

  const executiveSummary =
    `For ${monthLabel}, PodMyth Group recorded ${fmt(grossRevenue)} in billed revenue across ${monthInvoices.length} invoice(s), ` +
    `generating ${fmt(grossProfit)} gross profit (${grossMargin.toFixed(1)}% margin) and ${fmt(netTradingProfit)} net profit after ${fmt(totalOperatingExpenses)} in operating expenses. ` +
    `Cash on hand closed at ${fmt(closingCash)} (net cash flow ${netCashFlowVal >= 0 ? '+' : ''}${fmt(netCashFlowVal)}), alongside ${fmt(totalPendingInvoices)} in pending client receivables ` +
    `and ${fmt(stockInventoryValue)} in retail stock (${fmt(stockInventoryCost)} at cost across ${stockUnitsCount} units), bringing total consolidated assets to ${fmt(totalRecordedAssets)}.`

  return ok({
    month: requestedMonth,
    monthLabel,
    isCurrentMonth: requestedMonth === currentMonth,
    availableMonths,
    // 4 Pillar Fund Standpoint
    cashAvailable: closingCash,
    pendingFunds: totalPendingInvoices,
    stockInventoryValue,
    stockInventoryCost,
    stockUnitsCount,
    totalRecordedAssets,
    // Cash Statement
    openingCash,
    inflowItems,
    totalCashReceived,
    totalSubscriptions,
    outflowItems,
    totalCashOutflows,
    netCashFlow: netCashFlowVal,
    paymentMethodBreakdown,
    expenseCategoryBreakdown,
    // Financial Advisory
    advisory: {
      healthRating,
      executiveSummary,
      recommendations,
    },
    // Receivables
    pendingInvoices: pendingInvoices.map(inv => ({
      id: inv.id,
      refNumber: inv.refNumber,
      clientName: inv.client.name,
      issueDate: format(new Date(inv.issueDate), 'dd MMM yyyy'),
      total: Number(inv.totalSellPrice),
      paid: Number(inv.amountPaid),
      pending: Math.max(0, Number(inv.totalSellPrice) - Number(inv.amountPaid)),
      status: inv.status,
    })),
    // Trading Performance
    trading: {
      grossRevenue,
      totalCOGS,
      grossProfit,
      grossMargin,
      operatingExpenses: totalOperatingExpenses,
      netProfit: netTradingProfit,
      netMargin,
      invoicesCount: monthInvoices.length,
      collectionRate: grossRevenue > 0 ? Math.min(100, (totalCashReceived / grossRevenue) * 100) : 0,
    },
    // Quotations Pipeline
    pipeline: {
      totalQuotes,
      totalQuotedValue,
      unconfirmedCount,
      awaitingStockCount,
      stockReadyCount,
      convertedCount,
      conversionRate,
    },
    // Inventory Movements & Stock Takes
    inventoryAudit: {
      inboundUnits,
      outboundUnits,
      returnedUnits,
      adjustmentUnits,
      shrinkageValue,
      movementsCount: monthMovements.length,
      stockTakes: stockTakesSummary,
    },
    topProducts,
    actionPoints: actionPoints.map(a => ({
      ...a,
      amount: Number(a.amount),
    })),
  })
}

const ActionCreateSchema = z.object({
  title: z.string().min(1),
  amount: z.number().min(0).default(0),
  category: z.enum(['COLLECT_CLIENT', 'CASH_IN', 'WITHDRAWAL', 'OPERATIONAL']).default('OPERATIONAL'),
  person: z.string().optional(),
  notes: z.string().optional(),
})

export async function POST(req: Request) {
  const body = await req.json()
  const parsed = ActionCreateSchema.safeParse(body)
  if (!parsed.success) return err(parsed.error.message)

  const created = await prisma.actionPoint.create({
    data: {
      title: parsed.data.title,
      amount: parsed.data.amount,
      category: parsed.data.category,
      person: parsed.data.person,
      notes: parsed.data.notes,
    },
  })

  return ok({ ...created, amount: Number(created.amount) })
}

export async function PATCH(req: Request) {
  const body = await req.json()
  const { id, status } = body

  if (!id) return err('ID is required')

  const updated = await prisma.actionPoint.update({
    where: { id },
    data: {
      status,
      completedAt: status === 'COMPLETED' ? new Date() : null,
    },
  })

  return ok(updated)
}
