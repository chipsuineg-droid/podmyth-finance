import { DocumentBuilder } from '@/components/documents/DocumentBuilder'

export default function EditInvoicePage({ params }: { params: { id: string } }) {
  return <DocumentBuilder type="INVOICE" documentId={params.id} />
}
