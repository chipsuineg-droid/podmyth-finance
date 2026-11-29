import { prisma } from '@/lib/prisma'
import { ok, err } from '@/lib/api'
import { z } from 'zod'
import { Decimal } from '@prisma/client/runtime/library'
import { revalidateAllFinancialViews } from '@/lib/reconciliation'
import { calcOrderTotals } from '@/lib/finance'
import { resolveCatalogVariantId } from '@/lib/variantMatch'

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const doc = await prisma.document.findUnique({
    where: { id: params.id },
    include: {
      client: true,
      items: {
        include: { variant: { include: { product: true } } },
        orderBy: { sortOrder: 'asc' },
      },
      payments: { orderBy: { paidAt: 'desc' } },
    }
  })
  if (!doc) return err('Document not found', 404)
  return ok(doc)
}

const UpdateSchema = z.object({
  status: z.string().optional(),
  notes: z.string().optional(),
  dueDate: z.string().optional().nullable(),
  paymentMethod: z.string().optional(),
})

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  const body = await req.json()
  const parsed = UpdateSchema.safeParse(body)
  if (!parsed.success) return err(parsed.error.message)

  const currentDoc = await prisma.document.findUnique({
    where: { id: params.id },
    include: { items: { include: { variant: { include: { product: true } } } }, payments: true }
  })
  if (!currentDoc) return err('Document not found', 404)

  const newStatus = parsed.data.status ?? currentDoc.status
  const isInvoice = currentDoc.type === 'INVOICE'

  const doc = await prisma.$transaction(async (tx) => {
    // 1. If marking PAID
    if (isInvoice && newStatus === 'PAID' && currentDoc.status !== 'PAID') {
      const sellPrice = Number(currentDoc.totalSellPrice)
      const totalPayments = currentDoc.payments.reduce((s, p) => s + Number(p.amount), 0)
      if (totalPayments < sellPrice) {
        await tx.payment.create({
          data: {
            documentId: currentDoc.id,
            amount: new Decimal(sellPrice - totalPayments),
            method: parsed.data.paymentMethod || currentDoc.paymentMethod || 'USD_CASH',
            paidAt: new Date(),
            notes: `Settled via status update for ${currentDoc.refNumber}`,
          }
        })
      }
      // Idempotent stock check
      for (const item of currentDoc.items) {
        if (!item.variantId || !item.variant || item.variant.product.isService) continue
        const existingMovement = await tx.stockMovement.findFirst({
          where: { referenceId: currentDoc.id, variantId: item.variantId, type: { in: ['SALE', 'OUTBOUND_SALE'] } }
        })
        if (!existingMovement) {
          await tx.variant.update({ where: { id: item.variantId }, data: { stockQty: { decrement: item.qty } } })
          await tx.stockMovement.create({
            data: {
              variantId: item.variantId, type: 'OUTBOUND_SALE', qty: -item.qty,
              buyingPrice: item.buyingPrice, sellingPrice: item.sellingPrice,
              referenceId: currentDoc.id, notes: `Stock deducted on payment for invoice ${currentDoc.refNumber}`,
            }
          })
        }
      }
    }

    // 2. If reverting from PAID to UNPAID (DELIVERED_PENDING)
    if (isInvoice && currentDoc.status === 'PAID' && (newStatus === 'DELIVERED_PENDING' || newStatus === 'ISSUED')) {
      await tx.payment.deleteMany({ where: { documentId: currentDoc.id } })
      await tx.document.update({
        where: { id: currentDoc.id },
        data: { amountPaid: new Decimal(0), paidDate: null }
      })
    }

    // 3. If VOID / CANCELLED: restore stock idempotently
    if (isInvoice && (newStatus === 'VOID' || newStatus === 'CANCELLED') && currentDoc.status !== 'VOID' && currentDoc.status !== 'CANCELLED') {
      for (const item of currentDoc.items) {
        if (!item.variantId || !item.variant || item.variant.product.isService) continue
        const outMovement = await tx.stockMovement.findFirst({
          where: { referenceId: currentDoc.id, variantId: item.variantId, qty: { lt: 0 } }
        })
        const returnMovement = await tx.stockMovement.findFirst({
          where: { referenceId: currentDoc.id, variantId: item.variantId, type: { in: ['RETURN', 'RETURN_VOID'] } }
        })
        if (outMovement && !returnMovement) {
          await tx.variant.update({ where: { id: item.variantId }, data: { stockQty: { increment: item.qty } } })
          await tx.stockMovement.create({
            data: {
              variantId: item.variantId, type: 'RETURN_VOID', qty: item.qty,
              buyingPrice: item.buyingPrice, sellingPrice: item.sellingPrice,
              referenceId: currentDoc.id, notes: `Restored stock for voided invoice ${currentDoc.refNumber}`,
            }
          })
        }
      }
      await tx.payment.deleteMany({ where: { documentId: currentDoc.id } })
    }

    const updated = await tx.document.update({
      where: { id: params.id },
      data: {
        status: newStatus,
        ...(newStatus === 'PAID' ? { amountPaid: currentDoc.totalSellPrice, paidDate: currentDoc.paidDate || new Date() } : {}),
        ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
        ...(parsed.data.dueDate !== undefined ? { dueDate: parsed.data.dueDate ? new Date(parsed.data.dueDate) : null } : {}),
      },
      include: { client: true, items: true }
    })

    return updated
  })

  revalidateAllFinancialViews()
  return ok(doc)
}

const EditItemSchema = z.object({
  variantId: z.string().nullable().optional(),
  description: z.string().min(1),
  notes: z.string().optional().nullable(),
  qty: z.number().int().positive(),
  buyingPrice: z.number().min(0),
  sellingPrice: z.number().min(0),
})

const EditDocumentSchema = z.object({
  clientId: z.string().min(1),
  issueDate: z.string().min(1),
  dueDate: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  allowBackorder: z.boolean().optional(),
  items: z.array(EditItemSchema).min(1),
})

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const body = await req.json()
  const parsed = EditDocumentSchema.safeParse(body)
  if (!parsed.success) return err(parsed.error.message)

  const currentDoc = await prisma.document.findUnique({
    where: { id: params.id },
    include: {
      items: { include: { variant: { include: { product: true } } } },
      payments: true,
    },
  })

  if (!currentDoc) return err('Document not found', 404)
  if (currentDoc.status === 'VOID' || currentDoc.status === 'CANCELLED') {
    return err('Cannot edit a voided document')
  }

  const { clientId, issueDate, dueDate, notes, allowBackorder, items: rawItems } = parsed.data
  const items = await Promise.all(
    rawItems.map(async (item) => ({
      ...item,
      variantId: await resolveCatalogVariantId(item.variantId, item.description, item.notes),
    }))
  )
  const isInvoice = currentDoc.type === 'INVOICE'
  const totals = calcOrderTotals(items.map(it => ({ ...it, notes: it.notes ?? undefined })))

  // Compute net stock delta per variantId when editing an INVOICE
  const oldVariantQty = new Map<string, number>()
  const newVariantQty = new Map<string, number>()

  if (isInvoice) {
    for (const oldItem of currentDoc.items) {
      if (!oldItem.variantId || !oldItem.variant || oldItem.variant.product.isService) continue
      oldVariantQty.set(oldItem.variantId, (oldVariantQty.get(oldItem.variantId) ?? 0) + oldItem.qty)
    }
    for (const newItem of items) {
      if (!newItem.variantId) continue
      newVariantQty.set(newItem.variantId, (newVariantQty.get(newItem.variantId) ?? 0) + newItem.qty)
    }

    // Validate stock availability for any positive net increase
    const allVariantIds = Array.from(new Set([...Array.from(oldVariantQty.keys()), ...Array.from(newVariantQty.keys())]))
    for (const vId of allVariantIds) {
      const variant = await prisma.variant.findUnique({ where: { id: vId }, include: { product: true } })
      if (!variant || variant.product.isService) continue
      const delta = (newVariantQty.get(vId) ?? 0) - (oldVariantQty.get(vId) ?? 0)
      if (delta > 0 && variant.stockQty < delta && !allowBackorder) {
        return err(`Insufficient stock for "${variant.product.name} (${variant.color}/${variant.size})". Available: ${variant.stockQty}, Additional needed: ${delta}`)
      }
    }
  }

  // Determine next status
  let nextStatus = currentDoc.status
  let nextPaidDate = currentDoc.paidDate

  if (isInvoice) {
    const totalPaid = currentDoc.payments.reduce((s, p) => s + Number(p.amount), 0)
    if (totalPaid >= totals.totalSellPrice && totals.totalSellPrice > 0) {
      nextStatus = 'PAID'
      nextPaidDate = currentDoc.paidDate || new Date()
    } else if (totalPaid > 0) {
      nextStatus = 'PARTIAL'
      nextPaidDate = null
    } else {
      nextStatus = 'DELIVERED_PENDING'
      nextPaidDate = null
    }
  } else if (currentDoc.status === 'ORDER_PRESSED' || currentDoc.status === 'STOCK_READY') {
    let needsStock = false
    for (const item of items) {
      if (!item.variantId) {
        needsStock = true
        break
      }
      const variant = await prisma.variant.findUnique({ where: { id: item.variantId }, include: { product: true } })
      if (!variant || (!variant.product.isService && variant.stockQty < item.qty)) {
        needsStock = true
        break
      }
    }
    nextStatus = needsStock ? 'ORDER_PRESSED' : 'STOCK_READY'
  }

  const updated = await prisma.$transaction(async (tx) => {
    // 1. Apply net stock deltas for invoices
    if (isInvoice) {
      const allVariantIds = Array.from(new Set([...Array.from(oldVariantQty.keys()), ...Array.from(newVariantQty.keys())]))
      for (const vId of allVariantIds) {
        const variant = await tx.variant.findUnique({ where: { id: vId }, include: { product: true } })
        if (!variant || variant.product.isService) continue
        const oldQ = oldVariantQty.get(vId) ?? 0
        const newQ = newVariantQty.get(vId) ?? 0
        const delta = newQ - oldQ
        if (delta === 0) continue

        if (delta > 0) {
          await tx.variant.update({ where: { id: vId }, data: { stockQty: { decrement: delta } } })
          await tx.stockMovement.create({
            data: {
              variantId: vId,
              type: 'OUTBOUND_SALE',
              qty: -delta,
              buyingPrice: variant.defaultBuyPrice,
              sellingPrice: variant.defaultSellPrice,
              referenceId: currentDoc.id,
              notes: `Stock deducted (+${delta}) on edit of invoice ${currentDoc.refNumber}`,
            },
          })
        } else {
          const restoreQty = Math.abs(delta)
          await tx.variant.update({ where: { id: vId }, data: { stockQty: { increment: restoreQty } } })
          await tx.stockMovement.create({
            data: {
              variantId: vId,
              type: 'RETURN',
              qty: restoreQty,
              buyingPrice: variant.defaultBuyPrice,
              sellingPrice: variant.defaultSellPrice,
              referenceId: currentDoc.id,
              notes: `Stock restored (+${restoreQty}) on edit of invoice ${currentDoc.refNumber}`,
            },
          })
        }
      }
    }

    // 2. Replace line items
    await tx.documentItem.deleteMany({ where: { documentId: currentDoc.id } })

    // 3. Update document header & totals
    return tx.document.update({
      where: { id: currentDoc.id },
      data: {
        clientId,
        issueDate: new Date(issueDate),
        dueDate: dueDate ? new Date(dueDate) : null,
        notes: notes ?? null,
        status: nextStatus,
        paidDate: nextPaidDate,
        totalSellPrice: new Decimal(totals.totalSellPrice),
        totalBuyPrice: new Decimal(totals.totalBuyPrice),
        netProfit: new Decimal(totals.netProfit),
        profitMargin: new Decimal(totals.profitMargin),
        items: {
          create: items.map((item, idx) => ({
            variantId: item.variantId ?? undefined,
            description: item.description,
            notes: item.notes ?? undefined,
            qty: item.qty,
            buyingPrice: new Decimal(item.buyingPrice),
            sellingPrice: new Decimal(item.sellingPrice),
            lineTotal: new Decimal(item.qty * item.sellingPrice),
            lineCost: new Decimal(item.qty * item.buyingPrice),
            lineProfit: new Decimal(item.qty * (item.sellingPrice - item.buyingPrice)),
            sortOrder: idx,
          })),
        },
      },
      include: { client: true, items: { orderBy: { sortOrder: 'asc' } }, payments: true },
    })
  })

  revalidateAllFinancialViews()
  return ok(updated)
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const doc = await prisma.document.findUnique({
    where: { id: params.id },
    include: { items: { include: { variant: { include: { product: true } } } } }
  })
  if (!doc) return err('Not found', 404)

  await prisma.$transaction(async (tx) => {
    if (doc.type === 'INVOICE' && doc.status !== 'VOID' && doc.status !== 'CANCELLED') {
      for (const item of doc.items) {
        if (!item.variantId || !item.variant || item.variant.product.isService) continue
        await tx.variant.update({ where: { id: item.variantId }, data: { stockQty: { increment: item.qty } } })
        await tx.stockMovement.create({
          data: {
            variantId: item.variantId, type: 'RETURN_VOID', qty: item.qty,
            buyingPrice: item.buyingPrice, sellingPrice: item.sellingPrice,
            referenceId: doc.id, notes: `Restored stock on deletion of document ${doc.refNumber}`,
          }
        })
      }
      await tx.payment.deleteMany({ where: { documentId: doc.id } })
    }
    await tx.document.delete({ where: { id: params.id } })
  })

  revalidateAllFinancialViews()
  return ok({ deleted: true })
}
