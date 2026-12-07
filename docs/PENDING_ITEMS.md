# Pending items — what was built (branch `feature/pending-items`)

This note lists each item from the task list, what it does now, and where the code is.
Tests (no MongoDB needed):
- `cd backend && npm test` — 182 unit and API tests.
- `npm run test:e2e` — the whole workflow over real HTTP (login → roles → timetable → course sync → student lists → seating → seat moves → duties → QP orders → ACoE letters) against an in-memory database that runs real mongoose (validation, hooks, unique indexes).
- `npm run serve:memory` — the same in-memory backend on :5100 with demo data, a room-booking mock (:6100) and a timetable-module mock (:6200); logins are printed at startup. Point the frontend at it to click through without a database.

## Completed items, checked and hardened

| # | Item | What changed |
|---|------|--------------|
| 1 | Single login; only assigned roles reach HoD / admin powers | Server checks `faculties.roles` on every coordinator/HoD/admin route (`backend/middleware/roles.js` → `requireRole`). Frontend `RoleGate` blocks `/faculty/coordinator/*` and `/faculty/hod/*` unless the live roles (`GET /api/faculty/me/roles`) include the role. Closed holes: anyone could set their own roles via profile update; any faculty could edit another faculty's profile; `GET /api/users/:userId` returned password hashes without login. |
| 3 | Several coordinators per exam cycle | Admin assigns/revokes through one endpoint `POST /api/faculty/:facultyId/roles` that also writes role history. A user can't be both HoD and Coordinator. |
| 4 | Coordinator history | `rolehistory` rows are written by the server; only the same role's open timeline is closed; rows carry `status` Current/Ended; assistants shown in Admin → Role History. |
| 14 | No HoD approval; coordinator sees letters; faculty sees the table only | HoD "Approve QP Orders" removed; `GET /api/qporders/:facultyId` hides `letterText` from faculty; a faculty can only see/respond to their own orders. |

## Pending items, now implemented

| # | Item | How it works | Code |
|---|------|--------------|------|
| 2 | Multiple exam types | `exams.examType`: Regular, Arrear, Supplementary, Re-Exam. Part of the unique key (a regular and an arrear paper can share a slot). Startup migration drops the old index. | `models/Exam.js`, `utils/examHelpers.js`, `ExamView.jsx` |
| 3.1 | If >1 coordinator: 1 Coordinator, others Assistant | `faculties.coordinatorRank` = chief / assistant. First coordinator is chief; admin can "Make Chief". History records Coordinator / Assistant Coordinator. Signatures on documents show the title. | `utils/coordinatorRanks.js`, `controllers/roleAssignmentController.js`, `UserAssignments.jsx` |
| 5 | Course list from the combined DB (timetable module) | The timetable module is PostgreSQL: set `COMBINED_PG_URL` (optional `COMBINED_PROGRAM_LEVEL`, `COMBINED_ACADEMIC_YEAR`). It reads active `main_app_course_assignment` rows for PG programmes in the current term, with head counts from `main_app_student_profile`. (MongoDB `COMBINED_DB_URI` / HTTP API also supported.) `npm run serve:memory` runs this against an in-memory copy of their tables (`backend/dev/timetable-postgres/schema.sql` + `sample.sql`); the same two files load into a real PostgreSQL with `psql -f`. A course shared by several programmes keeps off the exam days of all of them. Exam Management → Auto-generate → "Sync courses from timetable module", or generate straight from it. | `utils/combinedDb.js`, `GET /api/courses/combined`, `POST /api/courses/sync-combined` |
| 6 | Auto-generate and edit timetable | Pick dates, FN/AN, holidays, Saturdays, minimum gap, max candidates per slot. Same specialization never twice on one day; arrear paper goes in the same slot as its regular paper. Result opens in the editable preview table; nothing is saved until Commit. | `utils/timetableGenerator.js`, `POST /api/exams/auto-generate`, `TimetableUpload.jsx` |
| 7 | Session → Exam | Remaining links/labels fixed (old `/sessions` dashboard card). Data was already renamed by the startup migration. | `pages/coordinator/Dashboard.jsx` |
| 8 | Auto-generate for existing courses | "Only courses not yet scheduled" keeps the current timetable and fills in the rest; commit with "Add to the existing timetable" (`mode: 'append'`) never wipes exams. | `examController.commitTimetableUpload` |
| 9 | Divide arrear and regular | Exam list filter + badges by type; seating can put Regular and Arrear candidates in separate rooms (`candidateMode: 'separate'`). | `ExamView.jsx`, `seatingArrangementController.generateFromExcel` |
| 10 | Room availability from the room booking module | Set `ROOM_BOOKING_API_URL` (expects `GET ?date=YYYY-MM-DD&session=FN` → `[{roomNumber, status}]`). Booked rooms are skipped with a warning; seats already used by other courses in the slot are respected. Works without the module (portal-only check). | `utils/roomBooking.js`, `GET /api/rooms/availability`, `GET /api/seating-arrangement/room-availability` |
| 11 | Room – seat – register-number mapping | Students seated in register-number order per category, mixed categories kept off the same bench; a room can be shared by several courses without seat clashes. Fixed a bug where multi-room plans duplicated/skipped students. | `utils/seatMappingEngine.js` |
| 12 | Alternate seating (two per bench, one per bench, serial lab) | Strategies: two-students-per-bench, one-student-per-bench (strict, never two on a bench), alternate-bench, serial-lab (S1, S2 … S10 order), round-robin. | same |
| 13 | BookMyShow / redBus style seating when students < capacity | "Spread" strategy spaces students out (one per bench while possible). New **Seat Map** page shows free / taken / blocked seats per room and lets the coordinator click a student and then a seat to move or swap. | `SeatMap.jsx`, `GET /api/seating-arrangement/room-map`, `PUT /api/seating-arrangement/move-seat` |
| 15 | Separate evaluation and invigilation letters to the ACoE | **Letters to ACoE** page: preview, edit, save with a reference number (separate series per type, restarting each year), download PDF, optional email (`ACOE_EMAIL`). Evaluators come from QP setters, falling back to subject teachers. | `models/AcoeLetter.js`, `utils/acoeLetters.js`, `controllers/acoeLetterController.js`, `AcoeLetters.jsx` |
| 16 | Seating PDF | One sheet per room (courses sharing a room merged): course code, register no., name, seat no., category; HoD signature space; name, title and signature space of the coordinator who generated it; page numbers and "continued" headers. | `frontend/src/lib/seatingPdf.js` |

## Other fixes found while testing
- `POST /api/seating-arrangement/generate` was registered twice, so loading a saved plan by date/session always failed.
- `Document#remove()` (removed in Mongoose 7+) broke deleting courses, QP orders and claims.
- `/api/qporders/exam-month` was swallowed by `/:facultyId`.
- Broken links: "Assign Invigilator", Claims → Settlement, QP Orders login redirect.
- `npm test` pointed at a missing test file.
- Student lists are stored on local disk (`backend/uploads/`) when S3 isn't configured, so the full flow runs in development.

## Final QA round (security and workflow fixes)
- Registration onto a profile that already has Coordinator/HoD access needs the admin to activate the login (Admin → Users).
- Faculty personal details (DOB, pay, phone, bank) are visible only to the admin and the person.
- Claims: generated from completed duties; coordinator signs off, HoD approves/rejects (HoD → Sign Off); faculty request release (Release Claim).
- Cancelling/rescheduling an exam only clears that exam's seating and the duties of rooms no other exam uses; rescheduling moves its student counts.
- Seating, duty assignment, layout saves and coordinator ranks are serialised so simultaneous requests can't double-book seats or people.
- Changing a room layout flags affected seating plans for regeneration.

## Trying items 5 and 10 without the other modules
- **Room booking (10):** `cd backend && npm run mock:room-booking`, then set `ROOM_BOOKING_API_URL=http://localhost:6100/api/bookings` in `backend/.env`. Edit `backend/dev/bookings.json` to book rooms (re-read on every request).
- **Timetable module (5):** either
  - a database: `COMBINED_DB_URI=mongodb://localhost:27017/combined_timetable npm run seed:combined`, then set `COMBINED_DB_URI` and the `COMBINED_COURSE_FIELDS` map shown at the top of `backend/dev/seedCombinedDb.js`; or
  - an HTTP API: set `COMBINED_COURSES_API_URL` (array of courses, or `{courses: [...]}`), with the same field map.

## New environment variables (`backend/.env.example`)
`COMBINED_PG_URL`, `COMBINED_PROGRAM_LEVEL`, `COMBINED_ACADEMIC_YEAR`, `COMBINED_COURSES_SQL`, `COMBINED_DB_URI`, `COMBINED_COURSES_COLLECTION`, `COMBINED_COURSE_FIELDS`, `COMBINED_COURSES_API_URL`, `COMBINED_COURSES_API_KEY`, `ROOM_BOOKING_API_URL`, `ROOM_BOOKING_API_KEY`, `ACOE_EMAIL`, `DEPARTMENT_NAME`, `STORAGE_DRIVER`.

## Still depends on the other teams
- The real timetable module and room booking module aren't in this repo. The adapters follow the contracts above and are tested against stand-ins; confirm the real field names / response shape with those teams.
- HoD has a read-only Letters to ACoE page (`/faculty/hod/acoe-letters`).
- Automated tests run without MongoDB (in-memory model stand-in that validates against the real schemas). Run the app once against a real MongoDB before release.
