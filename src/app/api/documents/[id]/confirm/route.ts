import { prisma } from '@/lib/prisma'
import { ok, err } from '@/lib/api'
import { z } from 'zod'
import { revalidateAllFinancialViews } from '@/lib/reconciliation'
import { resolveCatalogVariantId } from '@/lib/variantMatch'

const ConfirmSchema = z.object({
  confirmedVia: z.enum(['WHATSAPP', 'CALL', 'EMAIL', 'IN_PERSON', 'OTHER']).default('WHATSAPP'),
})

export async function POST(req: Request, { params }: { params: { id: string } }) {
  let body: unknown = {}
  try {
    body = await req.json()
  } catch {
    body = {}
  }

  const parsed = ConfirmSchema.safeParse(body)
  if (!parsed.success) return err(parsed.error.message)

  const quote = await prisma.document.findUnique({
    where: { id: params.id },
    include: {
      client: true,
      items: {
        include: {
          variant: {
            include: { product: true },
          },
        },
      },
    },
  })

  if (!quote) return err('Quotation not found', 404)
  if (quote.type !== 'QUOTATION') return err('Only quotations can be confirmed as orders')
  if (quote.status === 'ACCEPTED') return err('Quotation has already been converted to an invoice')
  if (quote.status === 'VOID' || quote.status === 'CANCELLED') return err('Cannot confirm a voided quotation')

  // Determine whether all physical items can be fulfilled from current stock
  let needsStock = false
  for (const item of quote.items) {
    let variant = item.variant
    if (!variant) {
      const matchedId = await resolveCatalogVariantId(null, item.description, item.notes)
      if (matchedId) {
        variant = await prisma.variant.findUnique({
          where: { id: matchedId },
          include: { product: true },
        })
        if (variant) {
          await prisma.documentItem.update({
            where: { id: item.id },
            data: { variantId: matchedId },
          })
        }
      }
    }
    if (!variant) {
      needsStock = true
      break
    }
    if (variant.product.isService) continue
    if (variant.stockQty < item.qty) {
      needsStock = true
      break
    }
  }

  const nextStatus = needsStock ? 'ORDER_PRESSED' : 'STOCK_READY'

  const updated = await prisma.document.update({
    where: { id: quote.id },
    data: {
      status: nextStatus,
      confirmedAt: new Date(),
      confirmedVia: parsed.data.confirmedVia,
    },
    include: { client: true, items: true, payments: true },
  })

  revalidateAllFinancialViews()
  return ok(updated)
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const quote = await prisma.document.findUnique({
    where: { id: params.id },
  })

  if (!quote) return err('Quotation not found', 404)
  if (quote.type !== 'QUOTATION') return err('Only quotations can be unconfirmed')
  if (quote.status === 'ACCEPTED') return err('Cannot unconfirm a quotation already converted to an invoice')

  const updated = await prisma.document.update({
    where: { id: quote.id },
    data: {
      status: 'ISSUED',
      confirmedAt: null,
      confirmedVia: null,
    },
    include: { client: true, items: true, payments: true },
  })

  revalidateAllFinancialViews()
  return ok(updated)
}
