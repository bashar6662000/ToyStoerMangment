import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';

/**
 * Generates a crisp Arabic RTL PDF directly from a rendered DOM element
 * using html-to-image (native HarfBuzz Arabic shaping + Tailwind v4 oklch safe)
 * and embeds it into a multi-page A4 jsPDF document.
 */
export async function exportElementToArabicPdf(
  element: HTMLElement,
  filename: string
): Promise<Blob> {
  const dataUrl = await toPng(element, {
    cacheBust: true,
    pixelRatio: 2,
    backgroundColor: '#ffffff',
  });

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const imgProps = pdf.getImageProperties(dataUrl);
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const printableWidth = pageWidth - margin * 2;
  const printableHeight = (imgProps.height * printableWidth) / imgProps.width;

  let heightLeft = printableHeight;
  let position = margin;

  pdf.addImage(dataUrl, 'PNG', margin, position, printableWidth, printableHeight, undefined, 'FAST');
  heightLeft -= pageHeight - margin * 2;

  while (heightLeft > 0) {
    position = margin - (printableHeight - heightLeft);
    pdf.addPage();
    pdf.addImage(dataUrl, 'PNG', margin, position, printableWidth, printableHeight, undefined, 'FAST');
    heightLeft -= pageHeight - margin * 2;
  }

  const safeName = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  pdf.save(safeName);
  return pdf.output('blob');
}

export function exportArrayToCsv(headers: string[], rows: Array<Array<string | number>>, filename: string): void {
  const escape = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
  const csv = '\uFEFF' + [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
