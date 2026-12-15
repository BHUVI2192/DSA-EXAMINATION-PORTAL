# DSA Examination Platform

An online exam platform for data-structure and competitive-programming assessments (built for about 70 students at a time).
Admins manage students, questions, exams and live monitoring; students take a proctored-style exam in a Monaco code editor
with C, C++, Java and Python. Code is executed only by **Judge0**, never on the Express server.

- Client: React + Vite + Tailwind + React Router + Monaco (`client/`)
- Server: Node + Express + Prisma + JWT + bcrypt + Nodemailer + PDFKit (`server/`)
- Database: Supabase PostgreSQL. Code execution: Judge0 (self-hosted or RapidAPI). Deploy: Vercel + Render + Supabase.

> **Be honest with your students and yourself.** Fullscreen, tab-switch, copy/paste and shortcut blocking are browser-level
> deterrents. They cannot stop a second device, a phone photo or a determined user. The server independently enforces the
> timer, session rules, submission limits and the violation threshold, and hidden tests / reference solutions never leave the server.

## 1. Folder structure

```
dsa-examination-platform/
  client/                    React app (Vite)
    src/pages/               Login, ForgotPassword, ResetPassword, ChangePassword
      admin/                 Dashboard (live monitoring), Students, Questions, QuestionEditor, Exams, ExamDetail
      student/               Dashboard, ExamRoom (Monaco editor, timer, security)
    src/{components,hooks,editor,context,services,layouts,utils}
    vercel.json              SPA rewrite
  server/
    prisma/schema.prisma     16 models
    prisma/migrations/       20261211000000_init (SQL)
    prisma/seed.js           admin + the 15 questions
    prisma/seed-data/        questions.js (with reference solutions), selfcheck.js
    src/
      app.js index.js        Express app, startup, session-expiry job
      config/ middleware/ validators/ utils/
      controllers/           auth, students, questions, exams, code, monitoring, reports
      services/              judge0, grading, allocation, testgen, examService, pdf, reportData, email, studentImport
      routes/index.js        all REST routes under /api
  scripts/
    e2e-test.js              77-check end-to-end API test
    load-test.js             ~70 concurrent simulated students
    import-students.js       CLI bulk import
    sample-students.csv
  render.yaml                Render blueprint for the API
  .env.example               all variables (also server/.env.example, client/.env.example)
```

## 2. Local setup

Requirements: Node 18.18+, a PostgreSQL database (Supabase or local), and a Judge0 endpoint.

```bash
npm run install:all                     # installs server (runs prisma generate) and client
cp server/.env.example server/.env      # then edit it (see section 4)
cp client/.env.example client/.env
npm run migrate:deploy                  # applies prisma/migrations to the database
npm run seed                            # creates the admin and the 15 questions
npm run dev:server                      # http://localhost:4000
npm run dev:client                      # http://localhost:5173
```

Useful commands: `npm run migrate:dev` (create new migrations while developing), `npm run check:seed --prefix server`
(offline check that all 15 reference solutions run on every generated test; needs `python3`),
`npm run build:client`, `npm run import-students -- scripts/sample-students.csv`.

Seed options: `node prisma/seed.js --no-questions` or `--force-questions` (re-create questions).
The admin is created from `ADMIN_EMAIL` / `ADMIN_PASSWORD` and is never overwritten. Change that password after first login.

### Verify the migration (do this once)
The SQL migration was written to match `schema.prisma` without Prisma's schema engine (it could not be downloaded in the build environment).
Confirm there is no drift on your machine:

```bash
cd server
npx prisma migrate diff --from-migrations ./prisma/migrations --to-schema-datamodel ./prisma/schema.prisma --shadow-database-url "<an empty scratch database URL>" --exit-code
```
Exit code 0 means identical. If it reports a difference, run `npx prisma migrate dev --name sync` and commit the result.

## 3. Question bank (15 questions, 10 topics)

Arrays and dynamic arrays (2), strings and structures (1), stack applications (2), queues and circular queues (1),
singly and doubly linked lists (2), binary trees and traversals (2), binary search trees (1), graphs and traversals (2),
hashing (1), priority queues / leftist trees (1). Each question has a sample, a public template test and four hidden tests
(normal, two edge cases, large). Template tests are **generated per student** from a seeded generator, and expected outputs
are computed by running the reference solution in Judge0 (cached). The exam publish step checks that exactly 15 questions are chosen.

Each student gets all 15 questions in a different, persisted order; the first question is balanced across the class.

## 4. Environment variables (server)

| Variable | Purpose |
|---|---|
| `NODE_ENV`, `PORT` | runtime |
| `CLIENT_URL` | allowed browser origin(s), comma separated; also used in password-reset links |
| `JWT_SECRET` | at least 32 random characters (server refuses to start otherwise) |
| `JWT_EXPIRES_IN`, `BCRYPT_ROUNDS` | token lifetime (12h), bcrypt cost (10) |
| `DATABASE_URL` | Supabase **pooled** URL (port 6543, `?pgbouncer=true`) used by the app |
| `DIRECT_URL` | Supabase **direct** URL (port 5432) used only by `prisma migrate` |
| `JUDGE0_URL` | Judge0 base URL |
| `JUDGE0_API_KEY`, `JUDGE0_API_HOST` | RapidAPI mode |
| `JUDGE0_AUTH_HEADER`, `JUDGE0_AUTH_TOKEN` | self-hosted auth token, if you enabled one |
| `JUDGE0_MAX_CONCURRENT` | max parallel Judge0 jobs from this server (default 10) |
| `JUDGE0_LANGUAGE_IDS` | optional JSON override, e.g. `{"c":50,"cpp":54,"java":62,"python":71}` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Gmail SMTP |
| `RESET_TOKEN_TTL_MIN` | reset link lifetime (30) |
| `EXAM_QUESTION_COUNT` | questions required to publish (15) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | first admin, used by the seed |
| `RATE_LIMIT_GLOBAL_PER_MIN`, `RATE_LIMIT_CODE_PER_MIN` | limits (the global one is generous because a college network shares one IP) |

Client: `VITE_API_URL` (the Render API URL, no trailing slash). Never commit real `.env` files; only `.env.example` is tracked.

## 5. Supabase

1. Create a project. Settings, Database, Connection string.
2. Copy the **Transaction pooler** string (port 6543) into `DATABASE_URL` and append `?pgbouncer=true&connection_limit=10`.
3. Copy the **Session/direct** string (port 5432) into `DIRECT_URL`.
4. Run `npm run migrate:deploy` and `npm run seed` from your machine (or let Render run the migration at build time, see section 8).

## 6. Judge0

- **Self-hosted (recommended for a real exam):** run Judge0 CE with Docker on a VM you control, set `JUDGE0_URL=http://<host>:2358`
  and an auth token via `JUDGE0_AUTH_TOKEN`. Size the workers for peak load; 70 students submitting 15 tests each is bursty.
  Put it behind your firewall or HTTPS reverse proxy; do not expose an unauthenticated Judge0 to the internet.
- **RapidAPI:** set `JUDGE0_URL=https://judge0-ce.p.rapidapi.com` and `JUDGE0_API_KEY`. Check the plan's rate limit against your class size.
  A Judge0 outage returns HTTP 502 for that submission and nothing is recorded; students can retry.
- Admin dashboard shows whether Judge0 is reachable. Time limits are multiplied per language (C 1x, C++ 1x, Java 2x, Python 3x) with minimum memory for Java and Python.

## 7. Gmail App Password (password-reset emails)

1. Turn on 2-Step Verification for the Gmail account.
2. Google Account, Security, App passwords, create one for "Mail". Copy the 16 characters.
3. `SMTP_USER=<gmail address>`, `SMTP_PASS=<app password>`, host `smtp.gmail.com`, port `465`.

The reset flow returns the same response whether or not the USN exists, tokens are random, hashed, single-use and expire.
Students without an email on file must ask the admin to reset their password (the admin sees the new initial password once).

## 8. Deployment

**Render (API):** New, Blueprint, point at the repo (uses `render.yaml`) or create a Web Service with root directory `server`,
build `npm install && npx prisma generate && npx prisma migrate deploy`, start `npm start`, health check `/api/health`.
Add the variables from section 4. Use a paid instance during exams: free instances sleep and cold-start.
Set `CLIENT_URL` to your exact Vercel URL.

**Vercel (client):** import the repo, set root directory `client`, framework Vite, env `VITE_API_URL=https://<your-render-service>.onrender.com`.
`client/vercel.json` provides the SPA rewrite so `/student/exam/...` refreshes work.

**Order:** Supabase, then Render (migrate), seed admin, then Vercel, then update `CLIENT_URL` on Render and redeploy.

## 9. Running an exam

1. Admin: Students, import CSV/Excel (columns `name, usn, password, email`). Download the generated credentials file once.
2. Question Bank: review/edit questions; use **Verify reference** to run the reference solution against every test in Judge0.
3. Examinations, New: select the 15 questions and students, set duration/window/violation limit.
4. Open the exam: **Publish and allocate**, optionally **Pre-compute expected outputs** (removes grading latency), then **Start**.
5. Monitor live (online, attempting, submitted, violations, release a stuck session, terminate a student).
6. After it ends: **Release results**, download the consolidated PDF, CSV or Excel. Students download their own PDF
   ("LEARNING ACTIVITY 1 / COMPETITIVE PROGRAMMING ASSIGNMENTS") only after release.

Students must change their initial password at first login. Only one active window per account (the server returns 409 for a second one).

## 10. Testing

Automated (needs a running server with a working Judge0):

```bash
API_URL=http://localhost:4000 ADMIN_EMAIL=... ADMIN_PASSWORD=... node scripts/e2e-test.js     # 77 checks
API_URL=... ADMIN_EMAIL=... ADMIN_PASSWORD=... STUDENTS=70 node scripts/load-test.js
```
Both create `E2E`/`LT` test data in the database you point them at. Use a staging database, and never run the load test during a real exam
(it sends real jobs to Judge0).

Manual checklist (browser): login for both roles, forced password change, forgot password email, student import, per-student question order,
different generated inputs per student, hidden tests never visible (check the network tab), Run vs Submit, C/C++/Java/Python,
compile error / runtime error / TLE / wrong answer, draft restore after refresh, timer survives refresh, second window blocked,
fullscreen exit / tab switch / blur warnings and termination on the 3rd, copy/paste blocked, admin live monitoring, release results,
student PDF, consolidated PDF, CSV/Excel.

## 11. What was and was not verified

Verified in the build environment (local PostgreSQL + a **mock** Judge0 that runs code with local compilers):
the migration applies, the seed runs, all 15 reference solutions pass on 41 generated runs each, the 77-check e2e test passes,
a 70-student load run completed with zero failed requests, both PDFs render, and the client compiles (`vite build`).

**Not verified, you must test these:** a real Judge0 (self-hosted or RapidAPI) including its real rate limits and latency;
a real Supabase project; sending a real reset email through Gmail and completing a reset with the emailed token;
the browser UI by hand (the interface was built and compiled but not clicked through in a browser here); fullscreen and
blur behaviour on your students' browsers; the migration-drift check above; and load on your actual hosting plan.
In the load run, login/bcrypt and grading shared one machine with the mock Judge0, so treat its latencies as a rough lower bound, not a forecast.

## 12. Security notes and known limitations

- Passwords are bcrypt-hashed (`bcryptjs`, pure JS, for portable builds). No plain-text storage; initial passwords are shown once.
- Auth is a Bearer JWT kept in `sessionStorage` (no cookies, so no CSRF surface; an XSS bug would expose it, hence helmet and strict validation).
  The user's active status is re-checked against the database on every request.
- Hash, hidden tests, expected outputs, reference solutions, SMTP and Judge0 secrets are never returned by any student endpoint (covered by the e2e test).
- The Monaco editor loads from a CDN (jsDelivr) by default; students need access to it. Self-host it if your network blocks CDNs.
- `xlsx` 0.18.5 (from npm) has published advisories related to parsing untrusted files. Import is admin-only with a 2 MB limit, but prefer CSV from untrusted sources.
- Only the first violation type counts per physical action (events within 1.5 s are merged).
- Single-process server: the expiry job and rate limits are in-memory. Run one Render instance, or move limits to Redis before scaling out.
