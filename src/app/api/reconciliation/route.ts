import { prisma } from '@/lib/prisma'
import { ok, err } from '@/lib/api'
import { startOfMonth, endOfMonth, format } from 'date-fns'
import { z } from 'zod'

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

  // 3. Cash Reconciliation (opening + payments - expenses)
  const openingCash = Math.max(
    0,
    Number(priorPayments._sum.amount ?? 0) - Number(priorExpenses._sum.amount ?? 0)
  )
  const totalInvoicePayments = monthPayments.reduce((s, p) => s + Number(p.amount), 0)
  const totalSubscriptions = monthSubscriptions.reduce((s, m) => s + Number(m.amount), 0)
  const totalCashReceived = totalInvoicePayments
  const totalCashOutflows = totalOperatingExpenses
  const closingCash = openingCash + totalCashReceived - totalCashOutflows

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

  const inflowItems = monthPayments.map(p => ({
    source: p.document?.client?.name ? `${p.document.client.name} (${p.document.refNumber})` : (p.notes || 'Direct Payment'),
    amount: Number(p.amount),
    method: p.method,
    date: format(new Date(p.paidAt), 'yyyy-MM-dd'),
    ref: p.document?.refNumber,
  }))

  const outflowItems = monthExpenses.map(e => ({
    description: e.description,
    category: e.category,
    amount: Number(e.amount),
    date: format(new Date(e.date), 'yyyy-MM-dd'),
  }))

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
    netCashFlow: totalCashReceived - totalCashOutflows,
    paymentMethodBreakdown,
    expenseCategoryBreakdown,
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
