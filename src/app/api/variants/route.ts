import { prisma } from '@/lib/prisma'
import { ok, err } from '@/lib/api'
import { z } from 'zod'
import { Decimal } from '@prisma/client/runtime/library'
import { revalidateAllFinancialViews } from '@/lib/reconciliation'

export const dynamic = 'force-dynamic'

const CreateVariantSchema = z.object({
  productName: z.string().min(1, 'Product name is required'),
  categoryName: z.string().min(1).default('Medical Apparel'),
  isService: z.boolean().default(false),
  color: z.string().default('N/A'),
  size: z.string().default('N/A'),
  sku: z.string().optional(),
  defaultBuyPrice: z.number().min(0).default(0),
  defaultSellPrice: z.number().min(0).default(0),
  stockQty: z.number().int().min(0).default(0),
  lowStockThreshold: z.number().int().min(0).default(2),
})

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const productId = searchParams.get('productId')
  const q = searchParams.get('q') ?? ''

  const variants = await prisma.variant.findMany({
    where: {
      ...(productId ? { productId } : {}),
      ...(q ? {
        OR: [
          { product: { name: { contains: q } } },
          { color: { contains: q } },
          { sku: { contains: q } },
        ]
      } : {}),
    },
    include: { product: { include: { category: true } } },
    orderBy: [{ product: { name: 'asc' } }, { color: 'asc' }, { size: 'asc' }],
    take: 100,
  })
  return ok(variants)
}

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const parsed = CreateVariantSchema.safeParse(body)
    if (!parsed.success) return err(parsed.error.message)

    const {
      productName,
      categoryName,
      isService,
      color,
      size,
      sku: rawSku,
      defaultBuyPrice,
      defaultSellPrice,
      stockQty,
      lowStockThreshold,
    } = parsed.data

    const cleanProdName = productName.trim()
    const cleanCatName = categoryName.trim() || 'Medical Apparel'
    const cleanColor = color.trim() || 'N/A'
    const cleanSize = size.trim() || 'N/A'

    // Generate clean SKU if omitted
    const slug = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 5) || 'ITEM'
    let sku = (rawSku || '').trim().toUpperCase()
    if (!sku) {
      const baseSku = `PM-${slug(cleanProdName)}-${slug(cleanColor)}-${slug(cleanSize)}`
      const suffix = Math.random().toString(36).slice(2, 5).toUpperCase()
      const existingSku = await prisma.variant.findUnique({ where: { sku: baseSku } })
      sku = existingSku ? `${baseSku}-${suffix}` : baseSku
    } else {
      const duplicate = await prisma.variant.findUnique({ where: { sku } })
      if (duplicate) return err(`SKU "${sku}" already exists in the catalog`)
    }

    const created = await prisma.$transaction(async (tx) => {
      // 1. Find or create category
      const category = await tx.category.upsert({
        where: { name: cleanCatName },
        update: {},
        create: { name: cleanCatName },
      })

      // 2. Find or create product
      let product = await tx.product.findFirst({
        where: { name: cleanProdName },
      })
      if (!product) {
        const prodId = `prod-${cleanProdName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}-${Date.now().toString(36)}`
        product = await tx.product.create({
          data: {
            id: prodId,
            name: cleanProdName,
            categoryId: category.id,
            isService,
            defaultSellPrice: new Decimal(defaultSellPrice),
          },
        })
      }

      // 3. Create variant
      const variant = await tx.variant.create({
        data: {
          productId: product.id,
          color: cleanColor,
          size: cleanSize,
          sku,
          defaultBuyPrice: new Decimal(defaultBuyPrice),
          defaultSellPrice: new Decimal(defaultSellPrice),
          stockQty: isService ? 0 : stockQty,
          lowStockThreshold,
        },
        include: { product: { include: { category: true } } },
      })

      // 4. Log initial stock movement if physical stock > 0
      if (!isService && stockQty > 0) {
        await tx.stockMovement.create({
          data: {
            variantId: variant.id,
            type: 'INBOUND',
            qty: stockQty,
            buyingPrice: new Decimal(defaultBuyPrice),
            sellingPrice: new Decimal(defaultSellPrice),
            notes: `Initial stock added via Stock Catalog (${sku})`,
          },
        })
      }

      return variant
    })

    revalidateAllFinancialViews()
    return ok(created)
  } catch (e: any) {
    console.error(e)
    return err(e.message || 'Failed to create catalog item')
  }
}
