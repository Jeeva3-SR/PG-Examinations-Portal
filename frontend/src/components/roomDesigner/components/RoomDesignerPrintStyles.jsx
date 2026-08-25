export default function RoomDesignerPrintStyles() {
  return (
    <style>{`
      @media print {
        body { background: white !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        .print\\:hidden { display: none !important; }
        .room-layout-page-header { display: none !important; }
        header, aside, nav, footer { display: none !important; }
        .print\\:border-none { border: none !important; }
        .print\\:shadow-none { box-shadow: none !important; }
        .print\\:overflow-visible { overflow: visible !important; }
        .print\\:block { display: block !important; }
        .print\\:p-0 { padding: 0 !important; }
        .print\\:max-h-none { max-height: none !important; }
        table { page-break-inside: avoid; }
        td { border: 1px solid #d1d5db !important; }
        th { border: 1px solid #d1d5db !important; background: #f9fafb !important; }
      }
    `}</style>
  );
}
