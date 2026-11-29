'use client'
import { useState, useEffect, useCallback, Suspense } from 'react'
import { useRouter } from 'next/navigation'
import { useSearchParams } from 'next/navigation'
import { formatCurrency, calcOrderTotals } from '@/lib/finance'
import { toast } from '@/components/ui/Toaster'
import { Plus, Trash2, AlertTriangle, TrendingUp, TrendingDown, Search, X, CreditCard, CheckCircle } from 'lucide-react'
import { format } from 'date-fns'

interface Variant {
  id: string; sku: string; color: string; size: string; stockQty: number
  defaultBuyPrice: number; defaultSellPrice: number
  product: { id: string; name: string; isService: boolean; category: { name: string } }
}

interface Client { id: string; name: string; phone?: string; city?: string }

interface LineItem {
  tempId: string
  variantId: string | null
  stockQty?: number | null
  isService?: boolean
  productName: string
  color: string
  size: string
  description: string
  notes: string
  qty: number
  buyingPrice: number
  sellingPrice: number
}

interface NewClientForm {
  name: string
  phone: string
  email: string
  city: string
  deliveryZone: string
  notes: string
}

function newItem(): LineItem {
  return {
    tempId: Math.random().toString(36).slice(2),
    variantId: null,
    productName: '',
    color: '',
    size: '',
    description: '',
    notes: '',
    qty: 1,
    buyingPrice: 0,
    sellingPrice: 0,
  }
}

function parseItemFields(description: string, rawNotes?: string | null) {
  let productName = (description || '').trim()
  let color = ''
  let size = ''
  let cleanNotes = (rawNotes || '').trim()

  // Strip auto-generated "Color: X | Size: Y" prefix from notes
  if (cleanNotes) {
    const bulletIdx = cleanNotes.indexOf('•')
    if (bulletIdx !== -1 && (/color\s*:/i.test(cleanNotes.slice(0, bulletIdx)) || /size\s*:/i.test(cleanNotes.slice(0, bulletIdx)))) {
      cleanNotes = cleanNotes.slice(bulletIdx + 1).trim()
    } else if (/^(color|size)\s*:/i.test(cleanNotes)) {
      cleanNotes = ''
    }
  }

  // Parse "Product - Color (Size)" or "Product - Color"
  const parenMatch = productName.match(/^(.+?)\s*-\s*(.+?)\s*\(([^)]+)\)$/)
  if (parenMatch) {
    productName = parenMatch[1].trim()
    color = parenMatch[2].trim()
    size = parenMatch[3].trim()
  } else {
    const sizeOnlyMatch = productName.match(/^(.+?)\s*\(([^)]+)\)$/)
    if (sizeOnlyMatch) {
      productName = sizeOnlyMatch[1].trim()
      size = sizeOnlyMatch[2].trim()
    } else {
      const colorOnlyMatch = productName.match(/^(.+?)\s+-\s+(.+)$/)
      if (colorOnlyMatch) {
        productName = colorOnlyMatch[1].trim()
        color = colorOnlyMatch[2].trim()
      }
    }
  }

  return { productName, color, size, cleanNotes }
}

const STANDARD_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', 'One Size']

const DEFAULT_COLORS = [
  'Black', 'Navy Blue', 'Charcoal Grey', 'Petrol', 'Raspberry',
  'Turquoise', 'Orange', 'White', 'Royal Blue', 'Burgundy',
  'Teal', 'Olive', 'Wine', 'Sky Blue', 'Emerald', 'Maroon',
  'Grey', 'Pink', 'Purple', 'Red', 'Khaki', 'Beige'
]

function DocumentBuilderInner({ type, documentId }: { type: 'QUOTATION' | 'INVOICE'; documentId?: string }) {
  const isEdit = Boolean(documentId)
  const router = useRouter()
  const searchParams = useSearchParams()
  const [clients, setClients] = useState<Client[]>([])
  const [clientId, setClientId] = useState('')
  const [refNumber, setRefNumber] = useState('')
  const [loadingDoc, setLoadingDoc] = useState(isEdit)
  const [issueDate, setIssueDate] = useState(format(new Date(), 'yyyy-MM-dd'))
  const [notes, setNotes] = useState('')
  const [items, setItems] = useState<LineItem[]>([newItem()])
  const [saving, setSaving] = useState(false)
  const [allowBackorder, setAllowBackorder] = useState(false)
  const [isPaid, setIsPaid] = useState(true)
  const [paymentMethod, setPaymentMethod] = useState<'USD_CASH' | 'ECOCASH' | 'INNBUCKS' | 'BANK_NOSTRO'>('USD_CASH')
  const [amountPaidInput, setAmountPaidInput] = useState('')
  const [variantSearch, setVariantSearch] = useState<Record<string, string>>({})
  const [variantResults, setVariantResults] = useState<Record<string, Variant[]>>({})
  const [showDropdown, setShowDropdown] = useState<Record<string, boolean>>({})
  const [colorDropdownOpen, setColorDropdownOpen] = useState<Record<string, boolean>>({})
  const [availableColors, setAvailableColors] = useState<string[]>(DEFAULT_COLORS)

  // New client modal state
  const [showNewClientModal, setShowNewClientModal] = useState(false)
  const [newClientForm, setNewClientForm] = useState<NewClientForm>({
    name: '', phone: '', email: '', city: '', deliveryZone: '', notes: ''
  })
  const [savingNewClient, setSavingNewClient] = useState(false)

  useEffect(() => {
    fetch('/api/clients').then(r => r.json()).then(j => setClients(j.data ?? []))
    fetch('/api/inventory')
      .then(r => r.json())
      .then(j => {
        const catalogColors: string[] = (j.data ?? [])
          .map((v: any) => (v.color || '').trim())
          .filter((c: string) => c && c !== 'N/A')
        const merged = Array.from(new Set([...catalogColors, ...DEFAULT_COLORS])).sort()
        setAvailableColors(merged)
      })
      .catch(() => {})
  }, [])

  // Load existing document when in Edit mode
  useEffect(() => {
    if (!documentId) return
    setLoadingDoc(true)
    fetch(`/api/documents/${documentId}`)
      .then(r => r.json())
      .then(j => {
        if (!j.data) {
          toast(j.error || 'Document not found', 'error')
          return
        }
        const d = j.data
        setRefNumber(d.refNumber || '')
        setClientId(d.clientId || '')
        setIssueDate(d.issueDate ? format(new Date(d.issueDate), 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd'))
        setNotes(d.notes || '')
        if (Array.isArray(d.items) && d.items.length > 0) {
          setItems(d.items.map((it: any) => {
            const parsed = parseItemFields(it.description || '', it.notes)
            return {
              tempId: it.id || Math.random().toString(36).slice(2),
              variantId: it.variantId || null,
              stockQty: it.variant ? Number(it.variant.stockQty) : null,
              isService: it.variant?.product?.isService ?? false,
              productName: parsed.productName,
              color: parsed.color,
              size: parsed.size,
              description: it.description || '',
              notes: parsed.cleanNotes,
              qty: Number(it.qty) || 1,
              buyingPrice: Number(it.buyingPrice) || 0,
              sellingPrice: Number(it.sellingPrice) || 0,
            }
          }))
        }
      })
      .finally(() => setLoadingDoc(false))
  }, [documentId])

  // Pre-select client from URL param once clients are loaded
  useEffect(() => {
    const preselected = searchParams.get('clientId')
    if (preselected && clients.some(c => c.id === preselected)) {
      setClientId(preselected)
    }
  }, [clients, searchParams])

  const searchVariants = useCallback(async (tempId: string, q: string) => {
    if (!q || q.length < 2) { setVariantResults(prev => ({ ...prev, [tempId]: [] })); return }
    const res = await fetch(`/api/variants?q=${encodeURIComponent(q)}`)
    const json = await res.json()
    const results = (json.data ?? []).map((v: any) => ({
      ...v,
      defaultBuyPrice: Number(v.defaultBuyPrice),
      defaultSellPrice: Number(v.defaultSellPrice),
    }))
    setVariantResults(prev => ({ ...prev, [tempId]: results }))
    setShowDropdown(prev => ({ ...prev, [tempId]: true }))
  }, [])

  const selectVariant = (tempId: string, variant: Variant) => {
    const prodName = variant.product.name
    const col = variant.color !== 'N/A' ? variant.color : ''
    const sz = variant.size !== 'N/A' ? variant.size : ''
    const formattedDesc = `${prodName}${col ? ` - ${col}` : ''}${sz ? ` (${sz})` : ''}`

    setItems(prev => prev.map(it => it.tempId === tempId ? {
      ...it,
      variantId: variant.id,
      stockQty: variant.stockQty,
      isService: variant.product.isService,
      productName: prodName,
      color: col,
      size: sz,
      description: formattedDesc,
      buyingPrice: variant.defaultBuyPrice,
      sellingPrice: variant.defaultSellPrice,
    } : it))
    setVariantSearch(prev => ({ ...prev, [tempId]: '' }))
    setShowDropdown(prev => ({ ...prev, [tempId]: false }))
  }

  const updateItem = (tempId: string, field: keyof LineItem, value: any) => {
    setItems(prev => prev.map(it => {
      if (it.tempId !== tempId) return it
      const updated = { ...it, [field]: value }

      if (field === 'productName' || field === 'color' || field === 'size') {
        const pName = field === 'productName' ? value : it.productName
        const col = field === 'color' ? value : it.color
        const sz = field === 'size' ? value : it.size
        updated.description = `${(pName || '').trim()}${col ? ` - ${col.trim()}` : ''}${sz ? ` (${sz.trim()})` : ''}`
      }
      return updated
    }))
  }

  const removeItem = (tempId: string) => setItems(prev => prev.filter(it => it.tempId !== tempId))
  const addItem = () => setItems(prev => [...prev, newItem()])

  const totals = calcOrderTotals(items.map(it => ({ ...it, buyingPrice: Number(it.buyingPrice), sellingPrice: Number(it.sellingPrice) })))
  const isLoss = totals.netProfit < 0

  const handleSubmit = async () => {
    if (!clientId) { toast('Please select a client', 'error'); return }
    if (items.some(it => !it.description.trim() && !it.productName.trim())) {
      toast('All items need a product name or description', 'error')
      return
    }

    setSaving(true)
    try {
      const parsedAmount = parseFloat(amountPaidInput)
      const paidVal = isPaid ? (isNaN(parsedAmount) ? totals.totalSellPrice : parsedAmount) : 0

      const endpoint = isEdit ? `/api/documents/${documentId}` : '/api/documents'
      const method = isEdit ? 'PUT' : 'POST'

      const payloadItems = items.map(it => {
        const pName = (it.productName || it.description || '').trim()
        const col = (it.color || '').trim()
        const sz = (it.size || '').trim()
        const finalDesc = `${pName}${col ? ` - ${col}` : ''}${sz ? ` (${sz})` : ''}`

        const tags = [
          col ? `Color: ${col}` : '',
          sz ? `Size: ${sz}` : ''
        ].filter(Boolean).join(' | ')

        const combinedNotes = (it.notes || '').trim()
          ? (tags ? `${tags} • ${(it.notes || '').trim()}` : (it.notes || '').trim())
          : (tags || undefined)

        return {
          variantId: it.variantId || null,
          description: finalDesc,
          notes: combinedNotes,
          qty: Number(it.qty),
          buyingPrice: Number(it.buyingPrice),
          sellingPrice: Number(it.sellingPrice),
        }
      })

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isEdit
            ? { clientId, issueDate, notes: notes || null, allowBackorder, items: payloadItems }
            : {
                type, clientId, issueDate, notes,
                allowBackorder,
                isPaid: type === 'INVOICE' ? isPaid : false,
                paymentMethod: type === 'INVOICE' && isPaid ? paymentMethod : undefined,
                amountPaid: type === 'INVOICE' ? paidVal : 0,
                items: payloadItems,
              }
        )
      })
      const json = await res.json()
      if (!res.ok) { toast(json.error ?? 'Failed to save', 'error'); return }
      toast(`${type === 'INVOICE' ? 'Invoice' : 'Quotation'} ${isEdit ? 'updated' : 'created'} successfully!`)
      router.push(type === 'INVOICE' ? `/invoices/${json.data.id}` : `/quotations/${json.data.id}`)
    } finally {
      setSaving(false)
    }
  }

  const handleCreateClient = async () => {
    if (!newClientForm.name.trim()) {
      toast('Client name is required', 'error')
      return
    }
    setSavingNewClient(true)
    try {
      const res = await fetch('/api/clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newClientForm),
      })
      const json = await res.json()
      if (!res.ok) {
        toast(json.error ?? 'Failed to create client', 'error')
        return
      }
      const created: Client = json.data
      setClients(prev => [...prev, created])
      setClientId(created.id)
      setShowNewClientModal(false)
      setNewClientForm({ name: '', phone: '', email: '', city: '', deliveryZone: '', notes: '' })
      toast('Client created and selected')
    } finally {
      setSavingNewClient(false)
    }
  }

  const label = type === 'INVOICE' ? 'Invoice' : 'Quotation'

  if (loadingDoc) {
    return <div className="p-8 text-center text-sm text-gray-400">Loading {label.toLowerCase()} for editing...</div>
  }

  return (
    <div className="p-6 lg:p-8 max-w-5xl mx-auto">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-[#111111] tracking-tight">
            {isEdit ? `Edit ${label} ${refNumber}` : `New ${label}`}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {isEdit ? `Correct details or line items on ${refNumber}` : `Build a new ${label.toLowerCase()} for PodMyth`}
          </p>
        </div>
        {isEdit && (
          <button
            type="button"
            onClick={() => router.push(type === 'INVOICE' ? `/invoices/${documentId}` : `/quotations/${documentId}`)}
            className="btn-secondary text-xs"
          >
            Cancel &amp; Return
          </button>
        )}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Main Form */}
        <div className="lg:col-span-2 space-y-6">
          {/* Header Details */}
          <div className="card">
            <h2 className="text-xs font-bold text-[#111111] uppercase tracking-wider mb-4">Document Details</h2>
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2">
                <label className="label">Client *</label>
                <select className="select" value={clientId} onChange={e => setClientId(e.target.value)}>
                  <option value="">Select client...</option>
                  {clients.map(c => <option key={c.id} value={c.id}>{c.name}{c.city ? ` - ${c.city}` : ''}</option>)}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setNewClientForm({ name: '', phone: '', email: '', city: '', deliveryZone: '', notes: '' })
                    setShowNewClientModal(true)
                  }}
                  className="mt-1.5 text-xs text-[#C62828] hover:underline font-semibold"
                >
                  + Add new client
                </button>
              </div>
              <div>
                <label className="label">Issue Date</label>
                <input type="date" className="input" value={issueDate} onChange={e => setIssueDate(e.target.value)} />
              </div>
              <div>
                <label className="label">Notes (Internal)</label>
                <input className="input" placeholder="Optional internal notes..." value={notes} onChange={e => setNotes(e.target.value)} />
              </div>
            </div>
          </div>

          {/* Line Items */}
          <div className="card p-0">
            <div className="px-5 py-4 border-b border-[#E5E5E5]">
              <h2 className="text-xs font-bold text-[#111111] uppercase tracking-wider">Line Items</h2>
            </div>
            <div className="divide-y divide-[#E5E5E5]">
              {items.map((item, idx) => (
                <div key={item.tempId} className="p-4">
                  <div className="flex items-start gap-2 mb-3">
                    <span className="text-xs font-bold text-gray-400 w-6 mt-2.5">{idx + 1}</span>
                    <div className="flex-1 relative">
                      {/* Variant Search */}
                      <div className="relative mb-2">
                        <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                          className="input pl-8 text-xs"
                          placeholder="Search product/SKU to auto-fill..."
                          value={variantSearch[item.tempId] ?? ''}
                          onChange={e => {
                            const val = e.target.value
                            setVariantSearch(prev => ({ ...prev, [item.tempId]: val }))
                            searchVariants(item.tempId, val)
                          }}
                          onFocus={() => setShowDropdown(prev => ({ ...prev, [item.tempId]: true }))}
                        />
                        {showDropdown[item.tempId] && (variantResults[item.tempId] ?? []).length > 0 && (
                          <div className="absolute top-full left-0 right-0 bg-white border border-[#E5E5E5] shadow-lg z-20 max-h-56 overflow-y-auto">
                            {(variantResults[item.tempId] ?? []).map(v => (
                              <button
                                key={v.id}
                                type="button"
                                className="w-full text-left px-3 py-2 hover:bg-[#F8F9FA] text-xs border-b border-[#E5E5E5] last:border-0"
                                onClick={() => selectVariant(item.tempId, v)}
                              >
                                <div className="font-semibold text-[#111111]">{v.product.name}</div>
                                <div className="text-gray-500 flex gap-3 mt-0.5">
                                  {v.color !== 'N/A' && <span>{v.color}</span>}
                                  {v.size !== 'N/A' && <span>Size: {v.size}</span>}
                                  {!v.product.isService && <span className={v.stockQty <= 2 ? 'text-[#C62828] font-bold' : 'text-green-700'}>Stock: {v.stockQty}</span>}
                                  <span>Sell: {formatCurrency(v.defaultSellPrice)}</span>
                                </div>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        {/* Product Name */}
                        <div>
                          <label className="block text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">
                            Product Name *
                          </label>
                          <input
                            className="input text-sm"
                            placeholder="e.g. TANC Core Scrub Set, Diagnostic Stethoscope..."
                            value={item.productName || item.description}
                            onChange={e => updateItem(item.tempId, 'productName', e.target.value)}
                          />
                        </div>

                        {/* Dedicated spaces for Color, Size, and Notes */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div className="relative">
                            <label className="block text-[10px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-1">
                              Color
                            </label>
                            <input
                              className="input text-xs py-2"
                              placeholder="Type to auto-suggest..."
                              value={item.color}
                              onFocus={() => setColorDropdownOpen(prev => ({ ...prev, [item.tempId]: true }))}
                              onBlur={() => setTimeout(() => setColorDropdownOpen(prev => ({ ...prev, [item.tempId]: false })), 150)}
                              onChange={e => {
                                updateItem(item.tempId, 'color', e.target.value)
                                setColorDropdownOpen(prev => ({ ...prev, [item.tempId]: true }))
                              }}
                              onKeyDown={e => {
                                if (e.key === 'Enter' && item.color.trim()) {
                                  const qLower = item.color.trim().toLowerCase()
                                  const match = availableColors.find(c => c.toLowerCase().startsWith(qLower))
                                    || availableColors.find(c => c.toLowerCase().includes(qLower))
                                  if (match) {
                                    e.preventDefault()
                                    updateItem(item.tempId, 'color', match)
                                    setColorDropdownOpen(prev => ({ ...prev, [item.tempId]: false }))
                                  }
                                }
                              }}
                            />
                            {colorDropdownOpen[item.tempId] && (() => {
                              const qLower = item.color.trim().toLowerCase()
                              const matches = availableColors
                                .filter(c => !qLower || c.toLowerCase().includes(qLower))
                                .sort((a, b) => {
                                  const aStarts = a.toLowerCase().startsWith(qLower) ? 0 : 1
                                  const bStarts = b.toLowerCase().startsWith(qLower) ? 0 : 1
                                  return aStarts - bStarts || a.localeCompare(b)
                                })
                                .slice(0, 7)
                              if (matches.length === 0) return null
                              if (matches.length === 1 && matches[0].toLowerCase() === qLower) return null
                              return (
                                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-[#E8E8ED] rounded-[12px] shadow-lg z-30 max-h-48 overflow-y-auto py-1">
                                  {matches.map(colorOpt => (
                                    <button
                                      key={colorOpt}
                                      type="button"
                                      onMouseDown={(e) => {
                                        e.preventDefault()
                                        updateItem(item.tempId, 'color', colorOpt)
                                        setColorDropdownOpen(prev => ({ ...prev, [item.tempId]: false }))
                                      }}
                                      className="w-full text-left px-3 py-1.5 text-xs text-[#1d1d1f] hover:bg-[#F5F5F7] transition-colors font-medium"
                                    >
                                      {colorOpt}
                                    </button>
                                  ))}
                                </div>
                              )
                            })()}
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-1">
                              Size
                            </label>
                            <select
                              className="select text-xs py-2"
                              value={item.size}
                              onChange={e => updateItem(item.tempId, 'size', e.target.value)}
                            >
                              <option value="">Select size...</option>
                              {STANDARD_SIZES.map(sz => (
                                <option key={sz} value={sz}>{sz}</option>
                              ))}
                              {item.size && !STANDARD_SIZES.includes(item.size) && (
                                <option value={item.size}>{item.size}</option>
                              )}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-1">
                              Embroidery / Notes
                            </label>
                            <input
                              className="input text-xs py-2 text-gray-600"
                              placeholder='e.g. Chest: "Dr. Matiashe"'
                              value={item.notes}
                              onChange={e => updateItem(item.tempId, 'notes', e.target.value)}
                            />
                          </div>
                        </div>

                        {/* Live Stock Catalog Status */}
                        <div className="pt-1 flex items-center gap-2 flex-wrap">
                          {item.variantId ? (
                            item.isService ? (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#F5F5F7] text-[#6e6e73]">
                                Service item · No physical stock deduction
                              </span>
                            ) : (item.stockQty ?? 0) >= Number(item.qty) ? (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[rgba(52,199,89,0.1)] text-[#1a7f37]">
                                In Stock · {item.stockQty ?? 0} available
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[rgba(198,40,40,0.08)] text-[#C62828]">
                                Out of Stock · {item.stockQty ?? 0} available (need {item.qty})
                                {type === 'QUOTATION' ? ' · Needs TANC order if confirmed' : ' · Restock or allow backorder'}
                              </span>
                            )
                          ) : (
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#F5F5F7] text-[#6e6e73]">
                              {type === 'INVOICE'
                                ? 'Not linked from search (auto-matches catalog if exact match)'
                                : 'Custom / unlinked item · Treated as out of stock if confirmed'}
                            </span>
                          )}
                        </div>

                        {/* Preview description tag */}
                        {(item.color || item.size) && (
                          <div className="text-[11px] text-gray-500 bg-[#F8F9FA] px-2 py-1 border border-[#E5E5E5] flex items-center justify-between">
                            <span>Quotation Label: <strong>{(item.productName || item.description || 'Product')}{item.color ? ` - ${item.color}` : ''}{item.size ? ` (${item.size})` : ''}</strong></span>
                            <span className="text-[10px] text-[#C62828] font-bold">Standardized for TANC Order List</span>
                          </div>
                        )}
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="label text-[10px]">Qty</label>
                            <input type="number" min={1} className="input text-sm tabular-nums" value={item.qty}
                              onChange={e => updateItem(item.tempId, 'qty', parseInt(e.target.value) || 1)} />
                          </div>
                          <div>
                            <label className="label text-[10px] text-gray-500">Buy Price (Internal)</label>
                            <input type="number" min={0} step="0.01" className="input text-sm tabular-nums text-gray-600"
                              value={item.buyingPrice}
                              onChange={e => updateItem(item.tempId, 'buyingPrice', parseFloat(e.target.value) || 0)} />
                          </div>
                          <div>
                            <label className="label text-[10px]">Sell Price</label>
                            <input type="number" min={0} step="0.01" className="input text-sm tabular-nums font-semibold"
                              value={item.sellingPrice}
                              onChange={e => updateItem(item.tempId, 'sellingPrice', parseFloat(e.target.value) || 0)} />
                          </div>
                        </div>
                      </div>
                    </div>
                    <button type="button" onClick={() => removeItem(item.tempId)}
                      className="mt-2 p-1.5 text-gray-400 hover:text-[#C62828] transition-colors">
                      <Trash2 size={15} />
                    </button>
                  </div>
                  <div className="ml-8 flex items-center gap-4 text-xs text-gray-500">
                    <span>Subtotal: <span className="font-semibold tabular-nums text-[#111111]">{formatCurrency(item.qty * item.sellingPrice)}</span></span>
                    <span>Cost: <span className="tabular-nums">{formatCurrency(item.qty * item.buyingPrice)}</span></span>
                    <span className={`font-semibold tabular-nums ${(item.qty * item.sellingPrice - item.qty * item.buyingPrice) < 0 ? 'text-[#C62828]' : 'text-green-700'}`}>
                      Line Profit: {formatCurrency(item.qty * item.sellingPrice - item.qty * item.buyingPrice)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            <div className="px-5 py-3 border-t border-[#E5E5E5]">
              <button type="button" onClick={addItem}
                className="flex items-center gap-2 text-sm text-[#111111] hover:text-[#C62828] font-semibold transition-colors">
                <Plus size={15} /> Add Line Item
              </button>
            </div>
          </div>
        </div>

        {/* Sidebar: P&L Summary */}
        <div className="space-y-4">
          {/* Internal P&L */}
          <div className="card">
            <h2 className="text-xs font-bold uppercase tracking-wider mb-4 flex items-center gap-2">
              {isLoss ? <TrendingDown size={14} className="text-[#C62828]" /> : <TrendingUp size={14} className="text-green-600" />}
              Internal P&L (Private)
            </h2>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-600">Total Revenue</span>
                <span className="tabular-nums font-semibold">{formatCurrency(totals.totalSellPrice)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-600">Total COGS</span>
                <span className="tabular-nums text-gray-500">-{formatCurrency(totals.totalBuyPrice)}</span>
              </div>
              <div className="border-t border-[#E5E5E5] pt-2 flex justify-between font-bold">
                <span>Net Profit</span>
                <span className={`tabular-nums ${isLoss ? 'text-[#C62828]' : 'text-green-700'}`}>{formatCurrency(totals.netProfit)}</span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-gray-500">Margin</span>
                <span className={`tabular-nums font-semibold ${isLoss ? 'text-[#C62828]' : 'text-green-700'}`}>{totals.profitMargin.toFixed(1)}%</span>
              </div>
            </div>
            {isLoss && (
              <div className="mt-3 flex items-start gap-2 bg-red-50 border border-red-200 p-2.5">
                <AlertTriangle size={14} className="text-[#C62828] mt-0.5 shrink-0" />
                <p className="text-xs text-[#C62828] font-semibold">Warning: This order is running at a loss. Selling prices are below buying costs.</p>
              </div>
            )}
          </div>

          {/* Client Total */}
          <div className="card">
            <h2 className="text-xs font-bold uppercase tracking-wider mb-3">Client Facing Total</h2>
            <div className="text-3xl font-black tabular-nums text-[#111111]">{formatCurrency(totals.totalSellPrice)}</div>
            <p className="text-xs text-gray-500 mt-1">Amount shown on {label.toLowerCase()}</p>
          </div>

          {/* Payment Status (New Invoices Only — existing invoices manage payments on detail page) */}
          {type === 'INVOICE' && !isEdit && (
            <div className="card space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#111111] flex items-center gap-1.5">
                  <CreditCard size={14} className="text-[#C62828]" />
                  Settlement Standpoint
                </h2>
                <span className="text-[10px] font-mono text-gray-400">FINANCE</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsPaid(true)
                    setAmountPaidInput(totals.totalSellPrice.toString())
                  }}
                  className={`py-2 px-3 text-xs font-bold border text-center transition-colors ${
                    isPaid
                      ? 'bg-[#111111] text-white border-[#111111]'
                      : 'bg-white text-gray-700 border-[#E5E5E5] hover:bg-gray-50'
                  }`}
                >
                  Paid Now (Cash)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPaid(false)
                    setAmountPaidInput('0')
                  }}
                  className={`py-2 px-3 text-xs font-bold border text-center transition-colors ${
                    !isPaid
                      ? 'bg-[#C62828] text-white border-[#C62828]'
                      : 'bg-white text-gray-700 border-[#E5E5E5] hover:bg-gray-50'
                  }`}
                >
                  ⏳ Pending / Credit
                </button>
              </div>

              {isPaid ? (
                <div className="space-y-2.5 pt-2 border-t border-[#E5E5E5]">
                  <div>
                    <label className="label">Deposit Method</label>
                    <select
                      className="select text-xs"
                      value={paymentMethod}
                      onChange={e => setPaymentMethod(e.target.value as any)}
                    >
                      <option value="USD_CASH">USD Cash (Liquid Physical Cash)</option>
                      <option value="ECOCASH">EcoCash</option>
                      <option value="INNBUCKS">InnBucks</option>
                      <option value="BANK_NOSTRO">Bank Nostro</option>
                    </select>
                  </div>
                  <div>
                    <label className="label">Amount Paid ($)</label>
                    <input
                      type="number"
                      step="0.01"
                      className="input text-xs"
                      placeholder={totals.totalSellPrice.toString()}
                      value={amountPaidInput}
                      onChange={e => setAmountPaidInput(e.target.value)}
                    />
                  </div>
                  <p className="text-[11px] text-green-700 font-medium">
                    Physical cash in hand will immediately update by {formatCurrency(parseFloat(amountPaidInput) || totals.totalSellPrice)}.
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-gray-500 pt-1 border-t border-[#E5E5E5]">
                  Will be logged as Pending Receivables ({formatCurrency(totals.totalSellPrice)}) until settlement is collected.
                </p>
              )}
            </div>
          )}

          {/* Backorder Toggle (invoices only) */}
          {type === 'INVOICE' && (
            <div className="card">
              <label className="flex items-center gap-3 cursor-pointer">
                <div
                  className={`w-10 h-5 relative cursor-pointer ${allowBackorder ? 'bg-[#111111]' : 'bg-[#E5E5E5]'} transition-colors`}
                  onClick={() => setAllowBackorder(!allowBackorder)}
                >
                  <div className={`absolute top-0.5 w-4 h-4 bg-white transition-all ${allowBackorder ? 'left-5' : 'left-0.5'}`} />
                </div>
                <span className="text-xs font-semibold">Allow Backorder (oversell)</span>
              </label>
            </div>
          )}

          {/* Submit */}
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving}
            className="btn-primary w-full py-3 text-sm font-bold justify-center"
          >
            {saving ? (isEdit ? 'Saving Changes...' : 'Creating...') : (isEdit ? `Save ${label} Changes` : `Create ${label}`)}
          </button>
          <p className="text-xs text-gray-400 text-center">Internal buying prices are never shown on client PDFs.</p>
        </div>
      </div>

      {/* New Client Modal */}
      {showNewClientModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white max-w-lg w-full border border-[#111111] p-6 shadow-2xl relative">
            <button
              type="button"
              onClick={() => setShowNewClientModal(false)}
              className="absolute top-4 right-4 text-gray-400 hover:text-[#111111] transition-colors"
            >
              <X size={18} />
            </button>
            <h2 className="text-sm font-black uppercase tracking-wider text-[#111111] mb-5">Add New Client</h2>
            <div className="space-y-3">
              <div>
                <label className="label">Name *</label>
                <input
                  className="input"
                  value={newClientForm.name}
                  onChange={e => setNewClientForm(prev => ({ ...prev, name: e.target.value }))}
                  placeholder="Client name"
                />
              </div>
              <div>
                <label className="label">Phone</label>
                <input
                  className="input"
                  value={newClientForm.phone}
                  onChange={e => setNewClientForm(prev => ({ ...prev, phone: e.target.value }))}
                  placeholder="Phone number"
                />
              </div>
              <div>
                <label className="label">Email</label>
                <input
                  type="email"
                  className="input"
                  value={newClientForm.email}
                  onChange={e => setNewClientForm(prev => ({ ...prev, email: e.target.value }))}
                  placeholder="Email address"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">City</label>
                  <input
                    className="input"
                    value={newClientForm.city}
                    onChange={e => setNewClientForm(prev => ({ ...prev, city: e.target.value }))}
                    placeholder="City"
                  />
                </div>
                <div>
                  <label className="label">Delivery Zone</label>
                  <input
                    className="input"
                    value={newClientForm.deliveryZone}
                    onChange={e => setNewClientForm(prev => ({ ...prev, deliveryZone: e.target.value }))}
                    placeholder="Zone"
                  />
                </div>
              </div>
              <div>
                <label className="label">Notes</label>
                <textarea
                  className="input resize-none"
                  rows={3}
                  value={newClientForm.notes}
                  onChange={e => setNewClientForm(prev => ({ ...prev, notes: e.target.value }))}
                  placeholder="Internal notes..."
                />
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button
                type="button"
                onClick={handleCreateClient}
                disabled={savingNewClient}
                className="btn-primary flex-1"
              >
                {savingNewClient ? 'Creating...' : 'Create Client'}
              </button>
              <button
                type="button"
                onClick={() => setShowNewClientModal(false)}
                className="btn-secondary flex-1"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function DocumentBuilder({ type, documentId }: { type: 'QUOTATION' | 'INVOICE'; documentId?: string }) {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm text-gray-400">Loading...</div>}>
      <DocumentBuilderInner type={type} documentId={documentId} />
    </Suspense>
  )
}
