/**
 * Generates a lossless, deflate-compressed A4 PDF from a DOM element.
 * Uses scale: 2 PNG + jsPDF compress: true + 'SLOW' zlib compression
 * to minimize file size without any visual quality loss.
 */
export async function generateCompressedPdf(el: HTMLElement) {
  const html2canvas = (await import('html2canvas')).default
  const { jsPDF } = await import('jspdf')

  const canvas = await html2canvas(el, {
    scale: 2,
    useCORS: true,
    logging: false,
    backgroundColor: '#FFFFFF',
  })

  const imgData = canvas.toDataURL('image/png')
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  })

  const imgWidth = 210
  const imgHeight = (canvas.height * imgWidth) / canvas.width
  pdf.addImage(imgData, 'PNG', 0, 0, imgWidth, Math.min(imgHeight, 297), undefined, 'SLOW')

  return pdf
}
