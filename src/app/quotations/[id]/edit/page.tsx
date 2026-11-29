import { DocumentBuilder } from '@/components/documents/DocumentBuilder'

export default function EditQuotationPage({ params }: { params: { id: string } }) {
  return <DocumentBuilder type="QUOTATION" documentId={params.id} />
}
