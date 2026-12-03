import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

/**
 * Item 16 — seating arrangement PDF.
 * One page (or more) per room with course code, register no., name and seat no.,
 * a signature space for the HoD, and the name + signature space of the
 * coordinator who generated the arrangement.
 *
 * arrangements: [{ roomNumber, floor, date, session, courseCode, candidateType, students: [{ seatNo, regNo, studentName, courseCode, category }] }]
 * info: { hod: { name }, generatedBy: { name, designation }, title?, department? }
 */
const fmtDate = (d) => {
  if (!d) return '';
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return String(d);
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

const naturalCompare = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });

/** Several courses can share one room in a slot: merge them into one sheet per room. */
export function groupByRoom(arrangements = []) {
  const rooms = new Map();
  arrangements.forEach((arr) => {
    const key = `${String(arr.date).slice(0, 10)}|${arr.session}|${arr.roomNumber}`;
    if (!rooms.has(key)) {
      rooms.set(key, { roomNumber: arr.roomNumber, floor: arr.floor, date: arr.date, session: arr.session, courses: new Set(), types: new Set(), students: [], generatedBy: arr.generatedBy });
    }
    const room = rooms.get(key);
    room.courses.add(arr.courseCode);
    if (arr.candidateType) room.types.add(arr.candidateType);
    (arr.students || []).forEach((s) => room.students.push({ ...s, courseCode: s.courseCode || arr.courseCode }));
    if (!room.generatedBy && arr.generatedBy) room.generatedBy = arr.generatedBy;
  });
  return [...rooms.values()]
    .map((room) => ({ ...room, courses: [...room.courses], types: [...room.types], students: room.students.sort((a, b) => naturalCompare(a.seatNo, b.seatNo)) }))
    .sort((a, b) => naturalCompare(a.roomNumber, b.roomNumber));
}

export function buildSeatingPdf(arrangements, info = {}) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const department = info.department || 'Department of Computer Science and Engineering';
  const rooms = groupByRoom(arrangements);

  rooms.forEach((room, index) => {
    if (index > 0) doc.addPage();
    const signer = room.generatedBy || info.generatedBy || {};

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('ANNA UNIVERSITY, CHENNAI - 600 025', pageWidth / 2, 14, { align: 'center' });
    doc.setFontSize(11);
    doc.text(department, pageWidth / 2, 20, { align: 'center' });
    doc.text(info.title || 'PG EXAMINATIONS - SEATING ARRANGEMENT', pageWidth / 2, 26, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`Date: ${fmtDate(room.date)}`, 14, 35);
    doc.text(`Session: ${room.session}`, 62, 35);
    doc.text(`Candidates: ${room.students.length}`, pageWidth - 14, 35, { align: 'right' });
    // Long room / floor names and course lists wrap instead of overlapping
    const usable = pageWidth - 28;
    const roomLines = doc.splitTextToSize(`Room: ${room.roomNumber}${room.floor ? ` (${room.floor})` : ''}`, usable);
    const courseLines = doc.splitTextToSize(`Course code(s): ${room.courses.join(', ')}${room.types.length ? `   |   ${room.types.join(' / ')}` : ''}`, usable);
    doc.text(roomLines, 14, 41);
    const courseY = 41 + roomLines.length * 5;
    doc.text(courseLines, 14, courseY);
    const tableStart = courseY + courseLines.length * 5;
    const firstPage = doc.internal.getNumberOfPages();
    const roomTag = `Room ${room.roomNumber} · ${fmtDate(room.date)} · ${room.session} (continued)`;

    autoTable(doc, {
      startY: tableStart,
      head: [['S.No', 'Seat No', 'Register No', 'Name of the Candidate', 'Course Code', 'Category']],
      body: room.students.map((s, i) => [i + 1, s.seatNo ?? '', s.regNo ?? '', s.studentName || s.name || '', s.courseCode || '', s.category || '']),
      styles: { fontSize: 9, cellPadding: 1.6, lineColor: [180, 180, 180], lineWidth: 0.1 },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 12, halign: 'center' }, 1: { cellWidth: 18, halign: 'center' }, 2: { cellWidth: 32 }, 4: { cellWidth: 24 }, 5: { cellWidth: 26 } },
      margin: { top: 22, left: 14, right: 14, bottom: 40 },
      didDrawPage: () => {
        // Continuation pages say which hall they belong to
        if (doc.internal.getNumberOfPages() > firstPage) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(10);
          doc.text(roomTag, 14, 14);
        }
        // Signature block on every page of the room
        const y = pageHeight - 30;
        doc.setFontSize(9);
        doc.setDrawColor(120);
        doc.line(14, y, 84, y);
        doc.line(pageWidth - 84, y, pageWidth - 14, y);
        doc.setFont('helvetica', 'bold');
        doc.text('Signature of the Coordinator', 14, y + 5);
        doc.text('Signature of the HoD', pageWidth - 84, y + 5);
        doc.setFont('helvetica', 'normal');
        doc.text(`${signer.name || ''}${signer.designation ? `, ${signer.designation}` : ''}`, 14, y + 10);
        doc.text('(Generated by)', 14, y + 14);
        doc.text(info.hod?.name ? `${info.hod.name}, Head of the Department` : 'Head of the Department', pageWidth - 84, y + 10);
        doc.setFontSize(7);
        doc.setTextColor(130);
        doc.text(`Printed on ${new Date().toLocaleString('en-GB')}`, pageWidth / 2, pageHeight - 8, { align: 'center' });
        doc.setTextColor(0);
      },
    });
  });

  const total = doc.internal.getNumberOfPages();
  for (let i = 1; i <= total; i += 1) {
    doc.setPage(i);
    doc.setFontSize(7);
    doc.setTextColor(130);
    doc.text(`Page ${i} of ${total}`, pageWidth - 14, pageHeight - 8, { align: 'right' });
    doc.setTextColor(0);
  }

  return doc;
}

export function downloadSeatingPdf(arrangements, info, filename = 'seating-arrangement.pdf') {
  const doc = buildSeatingPdf(arrangements, info);
  doc.save(filename);
  return doc;
}
