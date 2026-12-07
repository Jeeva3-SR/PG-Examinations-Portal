-- The 8 tables of the timetable module's PostgreSQL database (Django app "main_app") that the
-- exam portal reads for item 5. Column names and types follow Structured_All_Database_Schema.xlsx;
-- only the columns the portal uses (plus their keys) are included.
-- In the real system Django creates these with `python manage.py migrate`. This file is only for
-- local testing:  psql -d timetable_demo -f schema.sql -f sample.sql

CREATE TABLE main_app_academicyear (
  id          BIGINT PRIMARY KEY,
  year        VARCHAR(10) NOT NULL UNIQUE,          -- '2026-27'
  created_at  TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE main_app_semester (
  id               BIGINT PRIMARY KEY,
  academic_year_id BIGINT NOT NULL REFERENCES main_app_academicyear(id),
  semester_number  INT NOT NULL,                    -- 1-8
  start_date       DATE NOT NULL,
  end_date         DATE NOT NULL
);

CREATE TABLE main_app_program (
  id              BIGINT PRIMARY KEY,
  code            VARCHAR(20) NOT NULL UNIQUE,      -- 'MECSE'
  name            VARCHAR(200) NOT NULL,            -- 'Computer Science and Engineering'
  degree          VARCHAR(10) NOT NULL,             -- 'BE' / 'ME'
  level           VARCHAR(5) NOT NULL,              -- 'UG' / 'PG'
  specialization  VARCHAR(200),                     -- 'Big Data Analytics'
  duration_years  INT NOT NULL DEFAULT 2,
  total_semesters INT NOT NULL DEFAULT 4,
  created_at      TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE main_app_programbatch (
  id               BIGINT PRIMARY KEY,
  academic_year_id BIGINT NOT NULL REFERENCES main_app_academicyear(id),
  program_id       BIGINT NOT NULL REFERENCES main_app_program(id),
  year_of_study    INT NOT NULL,
  batch_name       VARCHAR(10) NOT NULL,            -- section, 'P'
  capacity         INT NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE main_app_course (
  course_code     VARCHAR(10) PRIMARY KEY,          -- natural PK, 'CP4151'
  title           VARCHAR(200) NOT NULL,
  course_type     VARCHAR(10),                      -- T/L/LIT/...
  credits         NUMERIC(4,1) NOT NULL DEFAULT 3,
  is_placeholder  BOOLEAN NOT NULL DEFAULT false,   -- elective slots like PEC-01
  created_at      TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE main_app_course_assignment (
  id               BIGINT PRIMARY KEY,
  course_id        VARCHAR(10) NOT NULL REFERENCES main_app_course(course_code),
  faculty_id       BIGINT NOT NULL,                 -- main_app_faculty_profile(id), not read
  batch_id         BIGINT REFERENCES main_app_programbatch(id),
  academic_year_id BIGINT NOT NULL REFERENCES main_app_academicyear(id),
  semester_id      BIGINT NOT NULL REFERENCES main_app_semester(id),
  is_active        BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE main_app_admissionbatch (
  id                 BIGINT PRIMARY KEY,
  program_id         BIGINT NOT NULL REFERENCES main_app_program(id),
  admission_year     INT NOT NULL,
  batch_labels       VARCHAR(100) NOT NULL,         -- 'P,Q'
  capacity_per_batch INT NOT NULL DEFAULT 30,
  is_active          BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE main_app_student_profile (
  id                 BIGINT PRIMARY KEY,
  user_id            UUID,
  register_no        VARCHAR(10) NOT NULL UNIQUE,
  admission_batch_id BIGINT REFERENCES main_app_admissionbatch(id),
  batch_label        VARCHAR(10),
  branch             VARCHAR(20),
  program_type       VARCHAR(5) NOT NULL,
  current_sem        INT NOT NULL,
  status             VARCHAR(15) NOT NULL DEFAULT 'ACTIVE'
);
