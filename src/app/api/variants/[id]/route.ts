import { prisma } from '@/lib/prisma'
import { ok, err } from '@/lib/api'
import { z } from 'zod'
import { Decimal } from '@prisma/client/runtime/library'
import { revalidateAllFinancialViews } from '@/lib/reconciliation'

const UpdateVariantSchema = z.object({
  productName: z.string().min(1).optional(),
  categoryName: z.string().min(1).optional(),
  isService: z.boolean().optional(),
  color: z.string().optional(),
  size: z.string().optional(),
  sku: z.string().min(1).optional(),
  defaultBuyPrice: z.number().min(0).optional(),
  defaultSellPrice: z.number().min(0).optional(),
  stockQty: z.number().int().min(0).optional(),
  lowStockThreshold: z.number().int().min(0).optional(),
})

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const body = await req.json()
    const parsed = UpdateVariantSchema.safeParse(body)
    if (!parsed.success) return err(parsed.error.message)

    const existing = await prisma.variant.findUnique({
      where: { id: params.id },
      include: { product: { include: { category: true } } },
    })
    if (!existing) return err('Catalog item not found', 404)

    const data = parsed.data
    const nextSku = data.sku ? data.sku.trim().toUpperCase() : existing.sku

    if (nextSku !== existing.sku) {
      const dup = await prisma.variant.findUnique({ where: { sku: nextSku } })
      if (dup) return err(`SKU "${nextSku}" is already used by another item`)
    }

    const updated = await prisma.$transaction(async (tx) => {
      // Update Product name / category / isService if provided
      if (data.productName || data.categoryName || data.isService !== undefined) {
        let categoryId = existing.product.categoryId
        if (data.categoryName && data.categoryName.trim() !== existing.product.category.name) {
          const cat = await tx.category.upsert({
            where: { name: data.categoryName.trim() },
            update: {},
            create: { name: data.categoryName.trim() },
          })
          categoryId = cat.id
        }

        await tx.product.update({
          where: { id: existing.productId },
          data: {
            ...(data.productName ? { name: data.productName.trim() } : {}),
            ...(data.isService !== undefined ? { isService: data.isService } : {}),
            categoryId,
            ...(data.defaultSellPrice !== undefined ? { defaultSellPrice: new Decimal(data.defaultSellPrice) } : {}),
          },
        })
      }

      const nextIsService = data.isService ?? existing.product.isService
      const nextStockQty = nextIsService ? 0 : (data.stockQty ?? existing.stockQty)
      const stockDelta = nextStockQty - existing.stockQty

      const variant = await tx.variant.update({
        where: { id: params.id },
        data: {
          sku: nextSku,
          color: data.color !== undefined ? (data.color.trim() || 'N/A') : existing.color,
          size: data.size !== undefined ? (data.size.trim() || 'N/A') : existing.size,
          defaultBuyPrice: data.defaultBuyPrice !== undefined ? new Decimal(data.defaultBuyPrice) : existing.defaultBuyPrice,
          defaultSellPrice: data.defaultSellPrice !== undefined ? new Decimal(data.defaultSellPrice) : existing.defaultSellPrice,
          stockQty: nextStockQty,
          lowStockThreshold: data.lowStockThreshold ?? existing.lowStockThreshold,
        },
        include: { product: { include: { category: true } } },
      })

      if (!nextIsService && stockDelta !== 0) {
        await tx.stockMovement.create({
          data: {
            variantId: variant.id,
            type: stockDelta > 0 ? 'ADJUSTMENT' : 'SHRINKAGE',
            qty: stockDelta,
            buyingPrice: variant.defaultBuyPrice,
            sellingPrice: variant.defaultSellPrice,
            notes: `Stock updated via Catalog Edit (${existing.stockQty} → ${nextStockQty})`,
          },
        })
      }

      return variant
    })

    revalidateAllFinancialViews()
    return ok(updated)
  } catch (e: any) {
    console.error(e)
    return err(e.message || 'Failed to update catalog item')
  }
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  try {
    const existing = await prisma.variant.findUnique({
      where: { id: params.id },
      include: { product: true },
    })
    if (!existing) return err('Catalog item not found', 404)

    await prisma.$transaction(async (tx) => {
      // Preserve historical invoice/quotation line items by unlinking variantId
      await tx.documentItem.updateMany({
        where: { variantId: params.id },
        data: { variantId: null },
      })
      await tx.stockTakeLine.deleteMany({ where: { variantId: params.id } })
      await tx.stockMovement.deleteMany({ where: { variantId: params.id } })
      await tx.variant.delete({ where: { id: params.id } })

      const remaining = await tx.variant.count({ where: { productId: existing.productId } })
      if (remaining === 0) {
        await tx.product.delete({ where: { id: existing.productId } })
      }
    })

    revalidateAllFinancialViews()
    return ok({ deleted: true })
  } catch (e: any) {
    console.error(e)
    return err(e.message || 'Failed to delete catalog item')
  }
}
