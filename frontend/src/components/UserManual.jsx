import React, { useState, useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';

const manualContent = {
  '/dashboard': 'Welcome to the dashboard! Use the Side navigation bar to access different features.\n First in the sessions page upload TimeTable then enter student input for every sessions.\n Then assign qp setter for each subject. \n Next go to seating arrangement page and generate seating arrangement for each session. \n Then go to duties page and assign duties for each session. \n Then go to letters page and generate letters for each session. \n Then go to claims page and generate claims for each session.',
  '/login': 'Enter your credentials to log in. If you forgot your password, use the reset link.',
  '/faculty/dashboard': 'This is the Faculty Dashboard. Here you can view your assigned courses, duties, and more.',
  '/hod/HODDashboard': 'This is the HOD Dashboard. Approve QP orders, assign duties, and manage faculty here.',
  '/student-input': `This page is used to enter the student strength for each course and category. It is the first step before generating Question Paper (QP) orders and claim letters.\n Enter all the required feilds.Enter 0 if no student is present .\nClick Submit to save.\nCan also edit the submitted enteries if needed.\nUsed for QP order, seating, script request & claims.`,
  '/assign-qpsetter': `Select Subject\n→ Choose the subject for which a question paper needs to be set.\nSelect Faculty\n→ Pick a faculty member from the dropdown to assign as QP setter.\nClick Assign\n→ Saves the assignment in the system.\nThen hod can approve or reject the assignment.\nIf the hod approves then the assignment letter is sent to the concerned faculty\n→ Used for generating QP order and setting claim letters.`,
  '/hod/assign-qpsetter': `Here you can view the QP order and aprove or reject it as individually or as a bunk.`,
  '/dashboard/seating-arrangement': `Select Date\n→ Choose the exam date for which seating needs to be arranged.\nSelect Session\n→ Pick the session (FN / AN ) for that date.\nClick \"Generate Arrangement\"\n→ Auto-generates room-wise seating based on student count.\n→ Used for printing hall allotment sheets.\n✅ Make sure student input and timetable are added before this.`,
  '/duties': `Select Date & Session\n→ Choose the exam date and session (FN/AN).\nSelect Room\n→ Pick a room to view or assign duty.\nView Assigned Duties\n→ See which faculty is assigned to which room, along with date, session, and status.\nIf the faculty completed their duty then mark it as completed.\nIf not completed then mark it as incomplete and re-assign another faculty for the same venue.\n📌 Used for managing invigilation.`,
  '/claims': `In this page you can view the claims of the faculty.\nFaculties who have completed their duty can claim their amount.\nFaculties who set the question paper can claim their amount.\nFaculties who invigilated can claim their amount.\nSearch Faculty\n→ Use Faculty ID or Name to filter claim records.\n\nAfter generating all the letters in the letters page you can generate the settlement.\nGenerate Settlement\n→ Click \"Generate Settlement PDF\" to download claim report for ACOE submission.`,
  '/letters': `This page is used to generate official letters required for PG examinations.\n\n"Answer Sheet Request Letter"\n→ Click Generate PDF to create request based on student data.\n\n"Advance Claim Letter"\n→ Click Generate & Forward to HoD to raise fund request.\n\n"Evaluation Letter"\n→ Generate evaluator assignment letter.\nYou can generate the letter and forward it to hod for approval.\n If hod approves you can sucessfully download the letter if hod rejects you cannot able to download the letter.\n\n"Advance Requisition for PG Claims"\n→ You can generate the advance claim letter and forward it to hod for approval.\nIf hod approves you can sucessfully download the letter if hod rejects you cannot able to download the letter.`,
  '/sessions': `Upload Timetable File First (Excel/CSV)
→ Session data will be extracted from this file.

View Exam Sessions
→ Shows date-wise & session-wise exam schedule (FN / AN).
→ Includes course code, name, and specialization.

Edit if Required
→ Update session details in case of timetable changes.

📌 Base for QP orders, seating, invigilation & letter generation.`,
  '/coordinator/reset-password': `Enter Current Password
→ Required for verification.

Enter New Password
→ Choose a strong new password.

Confirm New Password
→ Must match the new password exactly.

Click "Reset"
→ Updates your login password securely.

✅ Only the logged-in coordinator can use this page.`,
  '/faculty/assigned-courses': `Here you can see the course name and subject name that you have been assigned.`,
  '/faculty/qp-orders': `Here you can view the QP order that has been assigned to you and can able to download the QP order.`,
  '/faculty/invigilation-duty': `Here you can see the date, session and room number that you have been assigned.`,
  '/faculty/update-profile': `Faculty must update profile before submitting any exam-related claims.\nAnd also every newly registered faculty must first fill this.`,
  '/hod/consolidated-sessions': `Here you can see the consolidation session of the examinations.`,
  '/hod/letters': `MAKE SURE ALL THE LETTERS IN THIS PAGE IS GENERATED BY COORDINATOR!\n\n"Evaluation Letter"
→ You can view the letter generated bu the coordinator for evaluation and able to approve or reject it.\n\n"Advance Requisition Letter for PG Claims." \n->Here you can view the Advance Requisition Letter for PG Claims generated by the coordinator and able to approve or reject it. \n\n"Release Advance Claim Letter"\n-> Here you can view the Release Advance Claim Letter generated by coordinator and able to approve or reject it. 

🧾 HOD is the final authority for approval of all letters before submission to ACOE.`,
  '/hod/reset-password': `Enter Current Password
→ For verification and security.

Enter New Password
→ Choose a strong new password.

Confirm New Password
→ Must match the new password.

Click "Reset"
→ Updates your login credentials.

👨‍🏫 Only the logged-in HOD can reset their own password.`,
  '/faculty/coordinator/rooms': `ROOM MANAGEMENT — QUICK GUIDE

ADD / EDIT ROOM
• Building, Floor, Room Number, Physical Capacity are required.
• Building defaults to "Main Block" if left blank.
• Click Add or Update to save.

ROOM TABLE
• Physical Capacity: max seats the room can hold.
• Calculated Capacity: available seats from the saved layout (shows "-" until a layout exists).

ACTIONS
• Edit — load room into the form above.
• Delete — removes room and all saved layouts (confirm first).
• Layout — open the Room Layout Designer for that room.

📌 Create rooms here first, then design layouts before generating seating arrangements.`,
  '/faculty/coordinator/rooms/:roomId/layout': `ROOM LAYOUT DESIGNER — QUICK GUIDE

GETTING STARTED
1. Click Edit Layout to enter edit mode.
2. Pick a tool from the left sidebar (Seat, Bench, Wall, Partition, Eraser).
3. Click grid cells to place items. Use Pointer to select.
4. Click Save Layout when finished.

CLICK A SEAT → PROPERTIES (right panel)
• Label — seat ID (e.g. A1, B2); editable inline or in panel.
• Status — Available | Disabled | Reserved | Broken | Blocked.
• Position — column & row; adjust with +/- buttons.
• Size — width & height (walls/partitions only).
• Lock — prevent accidental edits.
• Bench Info — seats per bench when applicable.

VIEW MODE
• Layout View — inspect layout; click any element to see read-only info.
• Allocated Students — click a seat to see assigned student details (after seating is generated).
• Print — exports room details + layout grid + legend.

TOOLS (left sidebar)
• Pointer — select / multi-select (Shift+click or drag).
• Seat — single chair (capacity +1).
• Bench — linked seats (choose 1–4 seats per bench).
• Wall / Partition — click-drag to draw.
• Eraser — remove element.
• Seat Lock Mode — lock layout; only labels can change.

GRID & TEMPLATES
• Rows / Columns — resize grid (+/− buttons).
• Configure Labels — set start labels & fill series (A,B,C or Front-1, Front-2…).
• Row/Col order — toggle A-Z / Z-A and 1-N / N-1.
• Templates — Blank, Classroom, Lab, Bench Layout; save/load custom templates.

EDITING SHORTCUTS
• Right-click cell — insert/delete row/col, copy, paste, duplicate.
• Ctrl+Z / Ctrl+Y — undo / redo.
• Ctrl+C / X / V — copy, cut, paste selection.
• Delete key — remove selected element.
• Ctrl+Scroll — zoom canvas.
• Double-click seat — quick label edit.

MULTI-SELECT (edit mode)
• Shift+click or drag with Pointer.
• Lock/Unlock, Shift, Copy, Cut, Delete Group from properties panel.

VERSIONS & CAPACITY
• Save creates a new version; restore older versions from the right panel.
• Toolbar shows calculated vs physical capacity; warns if layout exceeds room capacity.

📌 Available seats (status = Available) are used when generating seating arrangements.`,
};

const hiddenPages = [
  '/',
  '/about',
  '/faculty/login',
  '/hod/login',
  '/coordinator/reset-password',
];

const getManualKey = (pathname) => {
  if (/\/coordinator\/rooms\/[^/]+\/layout$/.test(pathname)) {
    return '/faculty/coordinator/rooms/:roomId/layout';
  }
  if (pathname === '/faculty/coordinator/rooms') {
    return '/faculty/coordinator/rooms';
  }
  return pathname;
};

const UserManual = () => {
  const location = useLocation();
  const manualKey = getManualKey(location.pathname);
  const isRoomManagementPage = manualKey === '/faculty/coordinator/rooms';
  const isLayoutPage = manualKey === '/faculty/coordinator/rooms/:roomId/layout';
  const isSupportedPage = isRoomManagementPage || isLayoutPage;

  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!isLayoutPage) return;
    const stored = typeof window !== 'undefined' ? sessionStorage.getItem('roomLayoutUserManualOpen') : null;
    setOpen(stored === 'true');
  }, [isLayoutPage]);

  useEffect(() => {
    if (!isLayoutPage) return;
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('roomLayoutUserManualOpen', open ? 'true' : 'false');
    }
  }, [isLayoutPage, open]);

  useEffect(() => {
    if (!isSupportedPage) return;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSupportedPage]);

  const content = useMemo(() => {
    return manualContent[manualKey] || 'User manual for this page is coming soon.';
  }, [manualKey]);

  const subtitle = isLayoutPage
    ? 'Room Layout Designer guidance'
    : 'Room Management guidance';

  if (hiddenPages.includes(location.pathname) || !isSupportedPage) {
    return null;
  }

  return (
    <>
      <div
        className={`fixed top-16 right-6 z-50 w-[min(420px,calc(100%-3rem))] h-[calc(100vh-5rem)] rounded-3xl bg-white shadow-2xl border border-slate-200 transition-transform duration-300 ease-in-out overflow-hidden ${
          open ? 'translate-x-0' : 'translate-x-[110%]'
        }`}
        style={{ pointerEvents: open ? 'auto' : 'none' }}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-4 bg-slate-50">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">User Manual</h2>
            <p className="text-xs text-slate-500">{subtitle}</p>
          </div>
          <button
            className="text-slate-500 hover:text-slate-900 text-xl font-bold focus:outline-none"
            onClick={() => setOpen(false)}
            aria-label="Close user manual"
          >
            ✕
          </button>
        </div>
        <div className="h-full overflow-y-auto px-4 py-4 text-slate-700 whitespace-pre-line text-sm leading-relaxed">
          {content}
        </div>
      </div>
      <button
        className="fixed bottom-6 right-6 z-50 bg-blue-600 text-white px-4 py-2 rounded-full shadow-lg hover:bg-blue-700 transition-colors"
        onClick={() => setOpen(true)}
        style={{ display: open ? 'none' : 'block' }}
        aria-label="Open user manual"
      >
        User Manual
      </button>
    </>
  );
};

export default UserManual;
