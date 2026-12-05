import { prisma } from '@/lib/prisma'
import { ok } from '@/lib/api'
import { CASH_BASELINE_AMOUNT, CASH_BASELINE_AT } from '@/lib/reconciliation'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const from = searchParams.get('from') ? new Date(searchParams.get('from')!) : undefined
  const to = searchParams.get('to') ? new Date(searchParams.get('to')!) : undefined
  const dateFilter = from || to ? { gte: from, lte: to } : undefined

  const [
    invoiceAgg,
    paymentAgg,
    expenseAgg,
    paymentsByMethod,
    allPaymentsAgg,
    allExpensesAgg,
    allSubsAgg,
    arAgg,
    variants,
  ] = await Promise.all([
    prisma.document.aggregate({
      where: {
        type: 'INVOICE',
        status: { notIn: ['VOID', 'CANCELLED'] },
        ...(dateFilter ? { issueDate: dateFilter } : {}),
      },
      _sum: { totalSellPrice: true, totalBuyPrice: true, netProfit: true, amountPaid: true },
    }),
    prisma.payment.aggregate({
      where: dateFilter ? { paidAt: dateFilter } : {},
      _sum: { amount: true },
    }),
    prisma.expense.aggregate({
      where: dateFilter ? { date: dateFilter } : {},
      _sum: { amount: true },
    }),
    prisma.payment.groupBy({
      by: ['method'],
      where: dateFilter ? { paidAt: dateFilter } : {},
      _sum: { amount: true },
    }),
    prisma.payment.aggregate({
      where: { createdAt: { gt: CASH_BASELINE_AT } },
      _sum: { amount: true },
    }),
    prisma.expense.aggregate({
      where: { createdAt: { gt: CASH_BASELINE_AT } },
      _sum: { amount: true },
    }),
    prisma.memberSubscription.aggregate({
      where: { status: 'PAID', createdAt: { gt: CASH_BASELINE_AT } },
      _sum: { amount: true },
    }),
    prisma.document.aggregate({
      where: {
        type: 'INVOICE',
        status: { notIn: ['PAID', 'VOID', 'CANCELLED'] },
        ...(dateFilter ? { issueDate: dateFilter } : {}),
      },
      _sum: { totalSellPrice: true, amountPaid: true },
    }),
    prisma.variant.findMany({
      where: { product: { isService: false } },
      select: { stockQty: true, defaultSellPrice: true, defaultBuyPrice: true },
    }),
  ])

  const inventoryValue = variants.reduce((s, v) => s + v.stockQty * Number(v.defaultSellPrice), 0)
  const inventoryCost = variants.reduce((s, v) => s + v.stockQty * Number(v.defaultBuyPrice), 0)

  const grossRevenue = Number(invoiceAgg._sum.totalSellPrice ?? 0)
  const totalCOGS = Number(invoiceAgg._sum.totalBuyPrice ?? 0)
  const grossProfit = grossRevenue - totalCOGS
  const totalExpenses = Number(expenseAgg._sum.amount ?? 0)
  const netProfit = grossProfit - totalExpenses
  const totalCollected = Number(paymentAgg._sum.amount ?? 0)
  const arBalance = Math.max(0, Number(arAgg._sum.totalSellPrice ?? 0) - Number(arAgg._sum.amountPaid ?? 0))

  // Unified Cash on Hand (Verified $570.50 as of 5 Dec 2026 + subsequent payments/contributions - subsequent expenses)
  const totalAllPayments = Number(allPaymentsAgg._sum.amount ?? 0)
  const totalAllSubs = Number(allSubsAgg._sum.amount ?? 0)
  const totalAllExpenses = Number(allExpensesAgg._sum.amount ?? 0)
  const cashAvailable = CASH_BASELINE_AMOUNT + totalAllPayments + totalAllSubs - totalAllExpenses

  return ok({
    grossRevenue,
    totalCOGS,
    grossProfit,
    grossMargin: grossRevenue > 0 ? (grossProfit / grossRevenue) * 100 : 0,
    totalExpenses,
    netProfit,
    netMargin: grossRevenue > 0 ? (netProfit / grossRevenue) * 100 : 0,
    totalCollected,
    totalSubscriptions: totalAllSubs,
    arBalance,
    inventoryValue,
    inventoryCost,
    cashAvailable,
    paymentsByMethod: paymentsByMethod.map(p => ({ method: p.method, amount: Number(p._sum.amount ?? 0) })),
  })
}
