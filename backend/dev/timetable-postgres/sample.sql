-- Sample data for schema.sql (demo / local testing). Dates are relative to today, so the
-- "current term" is always the one running now.
--   psql -d timetable_demo -f schema.sql -f sample.sql

INSERT INTO main_app_academicyear (id, year) VALUES (4, '2025-26'), (5, '2026-27');

-- odd semesters of 2026-27 are running now; a 2025-26 semester is long over
INSERT INTO main_app_semester (id, academic_year_id, semester_number, start_date, end_date) VALUES
  (8, 5, 1, (CURRENT_DATE - INTERVAL '100 days')::date, (CURRENT_DATE + INTERVAL '20 days')::date),
  (9, 5, 3, (CURRENT_DATE - INTERVAL '100 days')::date, (CURRENT_DATE + INTERVAL '20 days')::date),
  (3, 4, 1, (CURRENT_DATE - INTERVAL '480 days')::date, (CURRENT_DATE - INTERVAL '360 days')::date);

INSERT INTO main_app_program (id, code, name, degree, level, specialization) VALUES
  (1, 'CSE',   'Computer Science and Engineering', 'BE', 'UG', NULL),
  (6, 'MECSE', 'Computer Science and Engineering', 'ME', 'PG', NULL),
  (7, 'MEBDA', 'Computer Science and Engineering', 'ME', 'PG', 'Big Data Analytics'),
  (8, 'MESE',  'Software Engineering',             'ME', 'PG', NULL);

INSERT INTO main_app_programbatch (id, academic_year_id, program_id, year_of_study, batch_name, capacity) VALUES
  (21, 5, 6, 1, 'P', 30),   -- M.E. CSE, 1st year
  (22, 5, 7, 1, 'Q', 25),   -- M.E. CSE (BDA), 1st year
  (23, 5, 8, 1, 'R', 25),   -- M.E. SE, 1st year
  (24, 5, 6, 2, 'P', 30),   -- M.E. CSE, 2nd year
  (25, 5, 1, 3, 'N', 60),   -- B.E. CSE (UG)
  (20, 4, 6, 1, 'P', 30);   -- last year's batch

INSERT INTO main_app_course (course_code, title, course_type, credits, is_placeholder) VALUES
  ('CP4151', 'Advanced Data Structures and Algorithms', 'LIT', 4, false),
  ('CP4152', 'Database Practices',                       'LIT', 4, false),
  ('MA4151', 'Applied Probability and Statistics',       'T',   4, false),
  ('BD4151', 'Big Data Platforms',                       'T',   3, false),
  ('SE4151', 'Software Requirements Engineering',        'T',   3, false),
  ('SE4152', 'Software Architecture',                    'T',   3, false),
  ('CP4351', 'Security Practices',                       'T',   3, false),
  ('CP4352', 'Deep Learning',                            'T',   3, false),
  ('PEC-01', 'Professional Elective I',                  NULL,  3, true),
  ('CS3401', 'Algorithms',                               'LIT', 4, false),
  ('CP4099', 'Old Course',                               'T',   3, false);

INSERT INTO main_app_course_assignment (id, course_id, faculty_id, batch_id, academic_year_id, semester_id, is_active) VALUES
  (1,  'CP4151', 15, 21, 5, 8, true),
  (2,  'CP4151', 15, 22, 5, 8, true),   -- same course for two programmes (clubbed)
  (3,  'CP4152', 16, 21, 5, 8, true),
  (4,  'MA4151', 17, 21, 5, 8, true),
  (5,  'MA4151', 17, 22, 5, 8, true),
  (6,  'MA4151', 17, 23, 5, 8, true),   -- shared by all three 1st-year programmes
  (7,  'BD4151', 18, 22, 5, 8, true),
  (8,  'SE4151', 19, 23, 5, 8, true),
  (9,  'SE4152', 20, 23, 5, 8, true),
  (10, 'CP4351', 15, 24, 5, 9, true),
  (11, 'CP4352', 16, 24, 5, 9, true),
  (12, 'PEC-01', 18, 24, 5, 9, true),   -- elective placeholder: skipped
  (13, 'CS3401', 21, 25, 5, 9, true),   -- UG: skipped by default
  (14, 'BD4151', 18, 22, 5, 8, false),  -- inactive duplicate: skipped
  (15, 'CP4099', 15, 20, 4, 3, true);   -- last year's term: skipped

INSERT INTO main_app_admissionbatch (id, program_id, admission_year, batch_labels, capacity_per_batch) VALUES
  (1, 6, 2026, 'P', 30), (2, 7, 2026, 'Q', 25), (3, 8, 2026, 'R', 25), (4, 6, 2025, 'P', 30);

INSERT INTO main_app_student_profile (id, register_no, admission_batch_id, batch_label, branch, program_type, current_sem, status) VALUES
  (1, '2026101001', 1, 'P', 'MECSE', 'PG', 1, 'ACTIVE'),
  (2, '2026101002', 1, 'P', 'MECSE', 'PG', 1, 'ACTIVE'),
  (3, '2026101003', 1, 'P', 'MECSE', 'PG', 1, 'ACTIVE'),
  (4, '2026101004', 1, 'P', 'MECSE', 'PG', 1, 'ACTIVE'),
  (5, '2026101005', 1, 'P', 'MECSE', 'PG', 1, 'ACTIVE'),
  (6, '2026101006', 1, 'P', 'MECSE', 'PG', 1, 'ACTIVE'),
  (7, '2026101007', 1, 'P', 'MECSE', 'PG', 1, 'ACTIVE'),
  (8, '2026101008', 1, 'P', 'MECSE', 'PG', 1, 'ACTIVE'),
  (9, '2026101009', 1, 'P', 'MECSE', 'PG', 1, 'ACTIVE'),
  (10, '2026101010', 1, 'P', 'MECSE', 'PG', 1, 'ACTIVE'),
  (11, '2026101011', 1, 'P', 'MECSE', 'PG', 1, 'ACTIVE'),
  (12, '2026101012', 1, 'P', 'MECSE', 'PG', 1, 'DROPPED'),
  (13, '2026102001', 2, 'Q', 'MEBDA', 'PG', 1, 'ACTIVE'),
  (14, '2026102002', 2, 'Q', 'MEBDA', 'PG', 1, 'ACTIVE'),
  (15, '2026102003', 2, 'Q', 'MEBDA', 'PG', 1, 'ACTIVE'),
  (16, '2026102004', 2, 'Q', 'MEBDA', 'PG', 1, 'ACTIVE'),
  (17, '2026102005', 2, 'Q', 'MEBDA', 'PG', 1, 'ACTIVE'),
  (18, '2026102006', 2, 'Q', 'MEBDA', 'PG', 1, 'ACTIVE'),
  (19, '2026102007', 2, 'Q', 'MEBDA', 'PG', 1, 'ACTIVE'),
  (20, '2026102008', 2, 'Q', 'MEBDA', 'PG', 1, 'ACTIVE'),
  (21, '2026103001', 3, 'R', 'MESE', 'PG', 1, 'ACTIVE'),
  (22, '2026103002', 3, 'R', 'MESE', 'PG', 1, 'ACTIVE'),
  (23, '2026103003', 3, 'R', 'MESE', 'PG', 1, 'ACTIVE'),
  (24, '2026103004', 3, 'R', 'MESE', 'PG', 1, 'ACTIVE'),
  (25, '2026103005', 3, 'R', 'MESE', 'PG', 1, 'ACTIVE'),
  (26, '2026103006', 3, 'R', 'MESE', 'PG', 1, 'ACTIVE'),
  (27, '2026103007', 3, 'R', 'MESE', 'PG', 1, 'ACTIVE'),
  (28, '2026103008', 3, 'R', 'MESE', 'PG', 1, 'ACTIVE'),
  (29, '2026103009', 3, 'R', 'MESE', 'PG', 1, 'ACTIVE'),
  (30, '2025101001', 4, 'P', 'MECSE', 'PG', 3, 'ACTIVE'),
  (31, '2025101002', 4, 'P', 'MECSE', 'PG', 3, 'ACTIVE'),
  (32, '2025101003', 4, 'P', 'MECSE', 'PG', 3, 'ACTIVE'),
  (33, '2025101004', 4, 'P', 'MECSE', 'PG', 3, 'ACTIVE'),
  (34, '2025101005', 4, 'P', 'MECSE', 'PG', 3, 'ACTIVE'),
  (35, '2025101006', 4, 'P', 'MECSE', 'PG', 3, 'ACTIVE'),
  (36, '2025101007', 4, 'P', 'MECSE', 'PG', 3, 'ACTIVE'),
  (37, '2025101008', 4, 'P', 'MECSE', 'PG', 3, 'ACTIVE'),
  (38, '2025101009', 4, 'P', 'MECSE', 'PG', 3, 'ACTIVE'),
  (39, '2025101010', 4, 'P', 'MECSE', 'PG', 3, 'ACTIVE');
