'use client'
import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import { formatCurrency } from '@/lib/finance'
import { toast } from '@/components/ui/Toaster'
import { Search, Plus, ArrowDownToLine, RefreshCw, ClipboardList, Pencil, Trash2, X } from 'lucide-react'

const STANDARD_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', 'One Size', 'N/A']

interface VariantItem {
  id: string
  sku: string
  color: string
  size: string
  stockQty: number
  lowStockThreshold: number
  defaultBuyPrice: number
  defaultSellPrice: number
  product: {
    id: string
    name: string
    isService: boolean
    category: {
      id: string
      name: string
    }
  }
}

export default function InventoryCatalogPage() {
  const [variants, setVariants] = useState<VariantItem[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('ALL')
  const [lowStockOnly, setLowStockOnly] = useState(false)

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    productName: '',
    categoryName: 'Medical Apparel',
    isService: false,
    color: '',
    size: 'M',
    sku: '',
    defaultBuyPrice: '',
    defaultSellPrice: '',
    stockQty: '0',
    lowStockThreshold: '2',
  })

  const loadVariants = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/inventory?lowStock=${lowStockOnly}`)
      const json = await res.json()
      setVariants((json.data ?? []).map((v: any) => ({
        ...v,
        defaultBuyPrice: Number(v.defaultBuyPrice),
        defaultSellPrice: Number(v.defaultSellPrice),
      })))
    } finally {
      setLoading(false)
    }
  }, [lowStockOnly])

  useEffect(() => {
    loadVariants()
  }, [loadVariants])

  const filtered = variants.filter(v => {
    if (categoryFilter !== 'ALL' && v.product.category.name !== categoryFilter) return false
    if (!q) return true
    const term = q.toLowerCase()
    return (
      v.product.name.toLowerCase().includes(term) ||
      v.sku.toLowerCase().includes(term) ||
      v.color.toLowerCase().includes(term) ||
      v.size.toLowerCase().includes(term)
    )
  })

  // Summary stats
  const totalPhysicalUnits = variants
    .filter(v => !v.product.isService)
    .reduce((s, v) => s + v.stockQty, 0)

  const totalInventoryValuation = variants
    .filter(v => !v.product.isService)
    .reduce((s, v) => s + v.stockQty * v.defaultSellPrice, 0)

  const totalInventoryCost = variants
    .filter(v => !v.product.isService)
    .reduce((s, v) => s + v.stockQty * v.defaultBuyPrice, 0)

  const lowStockCount = variants
    .filter(v => !v.product.isService && v.stockQty <= v.lowStockThreshold).length

  const categories = Array.from(new Set(variants.map(v => v.product.category.name)))
  const productNames = Array.from(new Set(variants.map(v => v.product.name))).sort()
  const colorNames = Array.from(new Set(variants.map(v => v.color).filter(c => c && c !== 'N/A'))).sort()

  const openAddModal = () => {
    setEditingId(null)
    setForm({
      productName: '',
      categoryName: categories[0] || 'Medical Apparel',
      isService: false,
      color: '',
      size: 'M',
      sku: '',
      defaultBuyPrice: '',
      defaultSellPrice: '',
      stockQty: '0',
      lowStockThreshold: '2',
    })
    setModalOpen(true)
  }

  const openEditModal = (v: VariantItem) => {
    setEditingId(v.id)
    setForm({
      productName: v.product.name,
      categoryName: v.product.category.name,
      isService: v.product.isService,
      color: v.color === 'N/A' ? '' : v.color,
      size: v.size,
      sku: v.sku,
      defaultBuyPrice: String(v.defaultBuyPrice),
      defaultSellPrice: String(v.defaultSellPrice),
      stockQty: String(v.stockQty),
      lowStockThreshold: String(v.lowStockThreshold),
    })
    setModalOpen(true)
  }

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.productName.trim()) {
      toast('Product name is required', 'error')
      return
    }
    setSaving(true)
    try {
      const payload = {
        productName: form.productName.trim(),
        categoryName: form.categoryName.trim() || 'Medical Apparel',
        isService: form.isService,
        color: form.color.trim() || 'N/A',
        size: form.size.trim() || 'N/A',
        ...(form.sku.trim() ? { sku: form.sku.trim().toUpperCase() } : {}),
        defaultBuyPrice: parseFloat(form.defaultBuyPrice) || 0,
        defaultSellPrice: parseFloat(form.defaultSellPrice) || 0,
        stockQty: parseInt(form.stockQty, 10) || 0,
        lowStockThreshold: parseInt(form.lowStockThreshold, 10) || 2,
      }

      const res = await fetch(editingId ? `/api/variants/${editingId}` : '/api/variants', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) {
        toast(json.error || 'Failed to save catalog item', 'error')
        return
      }
      toast(editingId ? 'Catalog item updated' : 'New item saved to Stock Catalog')
      setModalOpen(false)
      loadVariants()
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteItem = async (v: VariantItem) => {
    if (!confirm(`Delete "${v.product.name} (${v.color} / ${v.size})" [${v.sku}] from the Stock Catalog? Past invoices and quotations will remain intact.`)) {
      return
    }
    try {
      const res = await fetch(`/api/variants/${v.id}`, { method: 'DELETE' })
      const json = await res.json()
      if (!res.ok) {
        toast(json.error || 'Failed to delete item', 'error')
        return
      }
      toast('Item removed from Stock Catalog')
      loadVariants()
    } catch {
      toast('Failed to delete item', 'error')
    }
  }

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Top Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-[#111111] tracking-tight">Stock & Inventory Catalog</h1>
          <p className="text-sm text-gray-500 mt-1">
            Dynamic apparel variant tracking, unit costs, retail pricing & real-time inventory
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={openAddModal}
            className="btn-primary text-xs flex items-center gap-1.5"
          >
            <Plus size={14} /> Add New Item
          </button>
          <Link href="/inventory/orders" className="btn-secondary text-xs flex items-center gap-1.5">
            <ClipboardList size={14} /> TANC Order List
          </Link>
          <Link href="/inventory/stocktake" className="btn-secondary text-xs flex items-center gap-1.5">
            <ClipboardList size={14} /> Stock Take Mode
          </Link>
          <Link href="/inventory/movements" className="btn-secondary text-xs flex items-center gap-1.5">
            <RefreshCw size={14} /> Movement Log
          </Link>
          <Link href="/inventory/receive" className="btn-secondary text-xs flex items-center gap-1.5">
            <ArrowDownToLine size={14} /> Receive Stock
          </Link>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="stat-card">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">Total Stock Units</p>
          <p className="text-2xl font-black text-[#111111] tabular-nums">{totalPhysicalUnits}</p>
          <p className="text-[11px] text-gray-400 mt-0.5">Physical apparel in warehouse</p>
        </div>

        <div className="stat-card">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">Total Stock Value (at Selling Price)</p>
          <p className="text-2xl font-black text-[#111111] tabular-nums">{formatCurrency(totalInventoryValuation)}</p>
          <p className="text-[11px] text-gray-400 mt-0.5">Cost value (Balance Sheet): {formatCurrency(totalInventoryCost)}</p>
        </div>

        <div className="stat-card">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">Low-Stock Items (≤ 2)</p>
          <p className={`text-2xl font-black tabular-nums ${lowStockCount > 0 ? 'text-[#C62828]' : 'text-gray-800'}`}>
            {lowStockCount}
          </p>
          <p className="text-[11px] text-gray-400 mt-0.5">
            {lowStockCount > 0 ? 'Restock immediately' : 'All stock healthy'}
          </p>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-1 max-w-lg">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              className="input pl-9 text-xs"
              placeholder="Search by product, color, size, or SKU..."
              value={q}
              onChange={e => setQ(e.target.value)}
            />
          </div>

          <select
            className="select text-xs w-44"
            value={categoryFilter}
            onChange={e => setCategoryFilter(e.target.value)}
          >
            <option value="ALL">All Categories</option>
            {categories.map(cat => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer border border-[#E5E5E5] px-3 py-2 bg-white">
            <input
              type="checkbox"
              checked={lowStockOnly}
              onChange={e => setLowStockOnly(e.target.checked)}
              className="accent-[#C62828]"
            />
            <span>Show Low Stock Only (≤ 2)</span>
          </label>
        </div>
      </div>

      {/* Inventory Catalog Table */}
      <div className="card p-0">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="table-header text-left">SKU</th>
                <th className="table-header text-left">Product Name</th>
                <th className="table-header text-left">Color</th>
                <th className="table-header text-center">Size</th>
                <th className="table-header text-right">Buying Price (COGS)</th>
                <th className="table-header text-right">Selling Price</th>
                <th className="table-header text-right">Margin %</th>
                <th className="table-header text-center">Stock Level</th>
                <th className="table-header text-center">Status</th>
                <th className="table-header text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={10} className="py-16 text-center text-xs text-gray-400">Loading catalog...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={10} className="py-16 text-center text-xs text-gray-400">No matching products or variants found.</td></tr>
              ) : (
                filtered.map(v => {
                  const isService = v.product.isService
                  const isLow = !isService && v.stockQty <= v.lowStockThreshold
                  const isOut = !isService && v.stockQty === 0
                  const margin = v.defaultSellPrice > 0 ? ((v.defaultSellPrice - v.defaultBuyPrice) / v.defaultSellPrice) * 100 : 0

                  return (
                    <tr key={v.id} className="table-row">
                      <td className="table-cell font-mono text-xs text-gray-500 font-semibold">{v.sku}</td>
                      <td className="table-cell font-semibold text-xs text-[#111111]">
                        {v.product.name}
                        {isService && <span className="ml-2 text-[10px] bg-gray-100 text-gray-600 px-1.5 py-0.5 border border-gray-200">SERVICE</span>}
                      </td>
                      <td className="table-cell text-xs text-gray-600">{v.color}</td>
                      <td className="table-cell text-center font-mono text-xs font-bold">{v.size}</td>
                      <td className="table-cell text-right tabular-nums text-xs text-gray-600 font-medium">
                        {formatCurrency(v.defaultBuyPrice)}
                      </td>
                      <td className="table-cell text-right tabular-nums text-xs font-bold text-[#111111]">
                        {formatCurrency(v.defaultSellPrice)}
                      </td>
                      <td className="table-cell text-right tabular-nums text-xs font-semibold text-[#111111]">
                        {margin.toFixed(0)}%
                      </td>
                      <td className="table-cell text-center tabular-nums text-xs font-black">
                        {isService ? 'N/A' : v.stockQty}
                      </td>
                      <td className="table-cell text-center">
                        {isService ? (
                          <span className="text-[10px] text-gray-400 uppercase">On-Demand</span>
                        ) : isOut ? (
                          <span className="inline-block text-[10px] font-bold px-2 py-0.5 bg-white text-[#C62828] border border-[#C62828] uppercase">
                            OUT OF STOCK
                          </span>
                        ) : isLow ? (
                          <span className="inline-block text-[10px] font-bold px-2 py-0.5 bg-white text-[#C62828] border border-[#C62828] uppercase">
                            LOW ({v.stockQty})
                          </span>
                        ) : (
                          <span className="inline-block text-[10px] font-bold px-2 py-0.5 bg-[#111111] text-white border border-[#111111] uppercase">
                            IN STOCK
                          </span>
                        )}
                      </td>
                      <td className="table-cell text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(v)}
                            className="p-1.5 rounded-[8px] text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-[#F5F5F7] transition-colors"
                            title="Edit item"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(v)}
                            className="p-1.5 rounded-[8px] text-[#6e6e73] hover:text-[#C62828] hover:bg-[rgba(198,40,40,0.08)] transition-colors"
                            title="Delete item"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Catalog Item Modal */}
      {modalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-[2px] z-50 flex items-center justify-center p-4">
          <div className="bg-white max-w-lg w-full rounded-[16px] border border-[#E8E8ED] p-6 shadow-2xl max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-[16px] font-bold text-[#1d1d1f] tracking-tight">
                  {editingId ? 'Edit Stock Catalog Item' : 'Add New Stock Catalog Item'}
                </h2>
                <p className="text-[12px] text-[#6e6e73]">
                  Changes sync automatically with Quotations, Invoices, Stock Take, and Balance Sheet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-[8px] text-[#6e6e73] hover:bg-[#F5F5F7]"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveItem} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="label">Product Name *</label>
                  <input
                    list="catalog-products-list"
                    className="input"
                    placeholder="e.g. TANC Core Scrub Set"
                    value={form.productName}
                    onChange={e => setForm(f => ({ ...f, productName: e.target.value }))}
                    required
                  />
                  <datalist id="catalog-products-list">
                    {productNames.map(p => <option key={p} value={p} />)}
                  </datalist>
                </div>

                <div>
                  <label className="label">Category</label>
                  <input
                    list="catalog-categories-list"
                    className="input"
                    placeholder="e.g. Medical Apparel"
                    value={form.categoryName}
                    onChange={e => setForm(f => ({ ...f, categoryName: e.target.value }))}
                  />
                  <datalist id="catalog-categories-list">
                    {categories.map(c => <option key={c} value={c} />)}
                  </datalist>
                </div>

                <div>
                  <label className="label">SKU (Optional)</label>
                  <input
                    className="input font-mono"
                    placeholder="Auto-generated if blank"
                    value={form.sku}
                    onChange={e => setForm(f => ({ ...f, sku: e.target.value }))}
                  />
                </div>

                <div>
                  <label className="label">Color</label>
                  <input
                    list="catalog-colors-list"
                    className="input"
                    placeholder="e.g. Petrol, Navy Blue, Black..."
                    value={form.color}
                    onChange={e => setForm(f => ({ ...f, color: e.target.value }))}
                  />
                  <datalist id="catalog-colors-list">
                    {colorNames.map(c => <option key={c} value={c} />)}
                  </datalist>
                </div>

                <div>
                  <label className="label">Size</label>
                  <select
                    className="select"
                    value={form.size}
                    onChange={e => setForm(f => ({ ...f, size: e.target.value }))}
                  >
                    {STANDARD_SIZES.map(sz => (
                      <option key={sz} value={sz}>{sz}</option>
                    ))}
                    {form.size && !STANDARD_SIZES.includes(form.size) && (
                      <option value={form.size}>{form.size}</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="label">Buying Price / COGS ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="input tabular-nums"
                    value={form.defaultBuyPrice}
                    onChange={e => setForm(f => ({ ...f, defaultBuyPrice: e.target.value }))}
                    required
                  />
                </div>

                <div>
                  <label className="label">Selling Price ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="input tabular-nums"
                    value={form.defaultSellPrice}
                    onChange={e => setForm(f => ({ ...f, defaultSellPrice: e.target.value }))}
                    required
                  />
                </div>

                {!form.isService && (
                  <>
                    <div>
                      <label className="label">Stock Quantity</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        className="input tabular-nums"
                        value={form.stockQty}
                        onChange={e => setForm(f => ({ ...f, stockQty: e.target.value }))}
                      />
                    </div>
                    <div>
                      <label className="label">Low Stock Alert (≤)</label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        className="input tabular-nums"
                        value={form.lowStockThreshold}
                        onChange={e => setForm(f => ({ ...f, lowStockThreshold: e.target.value }))}
                      />
                    </div>
                  </>
                )}
              </div>

              <label className="flex items-center gap-2.5 text-xs font-medium text-[#1d1d1f] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={form.isService}
                  onChange={e => setForm(f => ({ ...f, isService: e.target.checked }))}
                  className="accent-[#C62828]"
                />
                Service item (e.g. Embroidery — no physical stock tracking)
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E8E8ED]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-primary"
                >
                  {saving ? 'Saving...' : (editingId ? 'Save Changes' : 'Save New Item')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
