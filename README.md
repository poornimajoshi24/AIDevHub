# AIDevHub

**Live demo:** https://aidevhub.onrender.com (free hosting: the first load can take up to a minute while the server wakes up). **API docs:** https://aidevhub.onrender.com/api-docs

A web app that reviews a student developer's **resume** and **GitHub repositories** the way a hiring engineer would, an **AI assistant** that knows those results, and an **agent** that investigates a repository on its own using the same tools.

- **Resume review**: upload a PDF, DOCX or TXT resume and (optionally) the role or job description you are targeting. You get an overall score, keyword matches and gaps, skill gaps for the role, and specific rewrite tips.
- **Repository audit**: paste a public GitHub URL. The app reads the repository through the GitHub API, runs 21 rule-based checks (documentation, testing, activity, structure, security) and, if an AI provider is configured, reviews up to six real source files.
- **Assistant**: a streaming chat for coding, system design and interview questions that can refer to your latest resume and audit.
- **Agent**: give it a task such as "Audit owner/repo and tell me the 3 biggest problems". The model decides which tools to call (fetch the repository, run the checks, list and read files, look up your resume review), one step at a time, and the page shows every step live.

## Screenshots

The results below are real output from the live site (resume review of a sample resume, audit of [Code-Execution-Visualizer](https://github.com/poornimajoshi24/Code-Execution-Visualizer-react.js)).

| Resume review | Repository audit |
|---|---|
| ![Resume review report](docs/screenshots/resume-review.png) | ![Repository audit report](docs/screenshots/repo-audit.png) |

| Landing page | Overview |
|---|---|
| ![Landing page](docs/screenshots/landing.png) | ![Overview](docs/screenshots/dashboard.png) |

**Agent mode** on the live site, auditing another repository (each step is a tool call the model chose):

![Agent mode auditing the Code Execution Visualizer repository: 5 tool calls, then a table of the 3 biggest problems](docs/screenshots/agent.png)

## How it works

```
React (Vite) ──HTTP──▶ Express API ──▶ MongoDB (users, analyses)
      │                     │
      └──Socket.IO──────────┤──▶ LLM API (any OpenAI-compatible: Groq, OpenAI, Ollama…)
                            └──▶ GitHub REST API
```

### Resume review (`Backend/src/services/resumeText.js`, `resumeAnalyzer.js`)
1. The upload is kept in memory (never written to disk or stored). Text is extracted with `unpdf` (PDF) or `mammoth` (DOCX).
2. **Deterministic checks** run on the text: contact details, standard sections, word count, how many bullets contain numbers or start with an action verb.
3. The text, target role and these facts are sent to the LLM, which returns JSON: detected skills, keywords found and missing, impact and relevance scores, skill gaps and tips.
4. The response is **validated and normalised**: scores are clamped to 0–100, enums are enforced, and duplicates and empty items are removed. The overall and ATS scores are **calculated by the server** from the parts, not chosen by the model.

### Repository audit (`githubRepo.js`, `githubReview.js`)
1. Fetches metadata, languages, the full file tree, the last 100 commits, the README and the `package.json` files.
2. Runs 21 weighted checks, for example "README has setup steps", "contains test files", "has a CI workflow", "no `.env` files committed", "no hard-coded secrets", "descriptive commit messages". Category scores and the overall score come only from these checks, so every point can be explained.
3. Picks up to six meaningful source files (skipping tests, builds, lockfiles, vendored code) and sends them to the LLM for a code review. Suggestions that reference files the model was not shown are discarded.

### Assistant (`Backend/src/socket/socketServer.js`)
Socket.IO connection authenticated with the same HttpOnly JWT cookie. Replies stream token by token from the LLM. History is kept per connection (last 12 messages), messages are rate-limited (15/minute) and generation can be stopped.

### Agent (`Backend/src/services/agent.js`, `Backend/src/socket/agentHandlers.js`)
A tool-calling loop built on the OpenAI `tools` format (supported by Groq):

```
task ──▶ LLM ──tool_calls──▶ run tools ──results──▶ LLM ──▶ … ──▶ answer (no more tool calls)
```

1. The model gets the task and six tools, which wrap the code the other features already use: `get_repo_overview` and `run_quality_checks` (`githubRepo.js`), `list_files`, `read_file`, `get_my_resume_review` and `list_my_audits` (MongoDB).
2. Each round, the model either asks for one or more tool calls or answers. Tool results go back as `tool` messages. Errors (unknown tool, invalid JSON arguments, missing file) are returned to the model as results, so it can correct itself instead of crashing the run.
3. Limits keep it predictable: at most 8 rounds (then it must answer with what it has), 6 file reads per run, 5,000 characters per tool result (older results are shortened to 1,200 so each request stays small), 10 runs per user per hour. Repository data is fetched once per run and reused across tools.
4. Every step is streamed over Socket.IO (`agent_run` → `agent_event`) and the run is saved, so past runs can be reopened (`GET /api/v1/agent/runs`).

### Accounts
- Sign-up checks the email format and password strength (8+ characters, a letter and a number), then emails a 6-digit code. Features stay locked until the code is entered.
- Codes are stored hashed, expire after 10 minutes, lock after 5 wrong tries and can be resent once a minute.
- Forgot password sends a code to the inbox; resetting signs out every other session.
- Login uses one message for an unknown email and a wrong password, so the form cannot be used to find out who has an account.
- Sessions refresh automatically; each refresh token can be used only once.
- Profile: change password (signs out other devices) and delete the account with all its data.
- Each user can run at most 15 resume reviews and 15 repository audits per hour, so one account cannot use up the AI quota.

### Security notes
- JWTs are only stored in HttpOnly cookies, never returned in JSON bodies. JWT secrets are required in production.
- The role is never taken from the registration request (no self-registration as admin).
- Helmet, CORS allow-list, rate limiting, `express-mongo-sanitize`, 16 KB JSON limit, 5 MB upload limit.
- Users can only read and delete their own analyses.

## Tech stack
**Frontend:** React 18, React Router, Tailwind CSS, Socket.IO client, react-markdown
**Backend:** Node.js, Express, MongoDB/Mongoose, Socket.IO, JWT, Multer, unpdf, mammoth, Winston, optional Redis (cache and BullMQ email queue, with in-memory fallback)
**Testing:** Jest, Supertest, mongodb-memory-server (90 tests)
**DevOps:** Docker, docker-compose, GitHub Actions

## Running locally

Requirements: Node.js 22+, and MongoDB (local, Atlas, or none: in development an in-memory MongoDB starts automatically).

```bash
git clone https://github.com/poornimajoshi24/AIDevHub.git
cd AIDevHub
npm run install:all

cp Backend/.env.example Backend/.env
# Edit Backend/.env and set at least LLM_API_KEY (free key: https://console.groq.com/keys)

npm run dev:backend    # API on http://localhost:5001
npm run dev:frontend   # app on http://localhost:5173 (proxies /api and /socket.io)
```

Without `LLM_API_KEY` the app still runs: repository audits work with checks only, and the UI shows that AI features are off.

### Environment variables (`Backend/.env`)
| Variable | Required | Purpose |
|---|---|---|
| `MONGODB_URI` | in production | MongoDB connection string |
| `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET` | in production | random strings, 32+ characters |
| `LLM_API_KEY` | for AI features | key for the LLM provider |
| `LLM_BASE_URL`, `LLM_MODEL` | no | defaults to Groq and `openai/gpt-oss-120b` (must be a model your key can use, see [Groq models](https://console.groq.com/docs/models)) |
| `GITHUB_TOKEN` | no | raises the GitHub API limit from 60 to 5,000 requests/hour |
| `CORS_ORIGIN` | no | allowed frontend origins, comma-separated |
| `BREVO_API_KEY`, `EMAIL_FROM` | for email | sends verification and password-reset codes over HTTPS (works on Render's free plan, which blocks SMTP). Without them, accounts are verified automatically |

### Docker
```bash
cp Backend/.env.example Backend/.env   # fill it in
docker compose up --build              # http://localhost:5001
```

## Tests

```bash
cd Backend && npm test
```

90 tests cover the resume checks and normalisation, PDF/DOCX/TXT extraction, the repository checks and file selection, the LLM client (including streaming), auth (role escalation, token exposure), and the resume, audit and chat endpoints end to end, and the agent (loop order, error recovery, step limit, stop, tool caching, and a full run over Socket.IO with a mocked model that makes tool calls). The LLM and GitHub APIs are mocked so the tests run offline. Set `TEST_MONGODB_URI` to use a real MongoDB instead of the in-memory one.

## Project structure
```
Backend/
  server.js                 HTTP + Socket.IO entry point
  src/config/               env, database, Redis, logger
  src/controllers/          auth, resumes, GitHub audits, health, admin
  src/services/             llm, resumeText, resumeAnalyzer, githubRepo, githubReview, agent
  src/socket/               chat server, agent events
  src/models/               User, Resume, GithubAudit, AgentRun
  tests/                    Jest unit + integration tests
Frontend/
  src/pages/                Landing, Auth, Dashboard, ResumeReview, RepoAudit, Assistant, Agent, Profile
  src/components/           UI primitives, report components (scores, checklist)
  src/services/             API and socket clients
```

## Limitations
- Scanned or image-only PDFs cannot be read (no OCR).
- The AI review sees at most six files and about 24,000 characters of code, so it is a first pass, not a full code review.
- Private repositories are not supported.
- The agent only sees what its tools return (5,000 characters per file), so on large files it can miss code further down.
- AI feedback can be wrong; the rule-based checks are the reliable part of every score.

## License

[MIT](LICENSE)
