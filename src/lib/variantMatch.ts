import { prisma } from '@/lib/prisma'

/**
 * Attempts to resolve a catalog Variant ID from an item's description/notes
 * when the client did not explicitly select a variant from the dropdown.
 */
export async function resolveCatalogVariantId(
  explicitVariantId: string | null | undefined,
  description: string,
  notes?: string | null
): Promise<string | null> {
  if (explicitVariantId) return explicitVariantId

  const descLower = (description || '').toLowerCase()
  const notesLower = (notes || '').toLowerCase()
  const combined = `${descLower} ${notesLower}`

  if (!combined.trim()) return null

  const variants = await prisma.variant.findMany({
    include: { product: true },
  })

  for (const v of variants) {
    const prodLower = v.product.name.toLowerCase()
    if (!descLower.includes(prodLower)) continue

    const colorOk =
      v.color === 'N/A' ||
      combined.includes(v.color.toLowerCase())

    const sizeLower = v.size.toLowerCase()
    const sizeOk =
      v.size === 'N/A' ||
      new RegExp(`\\b${sizeLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(combined)

    if (colorOk && sizeOk) {
      return v.id
    }
  }

  return null
}
