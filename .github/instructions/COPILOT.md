# CLAUDE.md

This file provides guidance to Any LLM-powered coding agent when working with code in this repository.

## Working Instructions

These instructions are mandatory and must be followed strictly on every execution.

### 1) Mandatory Discovery Before Coding

Before writing or editing any code, always gather sufficient codebase knowledge.

- Read relevant README files using the README Routing Table in the Agents Architecture section — read only the READMEs relevant to the affected component(s).
- Identify current behavior, contracts, and side effects.
- Validate assumptions against existing code and docs.
- Do not code until the affected flow is fully understood.

Definition of sufficient knowledge:

- You can explain the current behavior and why it exists.
- You can list impacted modules, data flow, and external dependencies.
- You can describe how the change will be validated.

Output required before implementation:

- A short impact map listing upstream/downstream dependencies.
- Any compatibility risks and migration requirements.

### 2) Simplicity Rule

Always adopt the simplest approach that solves the requirement.

- Prefer minimal, local, low-risk changes.
- Reuse existing patterns before introducing new abstractions.
- Avoid speculative refactors or architecture expansion.
- If two solutions work, choose the one with less complexity.

### 3) Unit Testing Is Required

- TDD for python backend microservices → delegate to tdd-micro-test-runner
- Simple unit testing after implementation for all others

### 4) End-to-End Validation Is Required

For meaningful app behavior changes, run end-to-end validation by deploying the Terraform-based dev environment.

- Deploy the full dev environment from `terraform/environments/dev`.
- Run/verify the affected end-to-end flows against deployed services.
- If failures occur, debug and fix before declaring completion.
- Document what was tested, outcomes, and any residual limitations.

### 5) Context Budget Management

For iterative tasks (terraform apply debug cycles, test-fix loops):
- After 3+ iterations on the same error, compress prior cycle outputs to a single summary line per cycle.
- Format: `[Cycle N: <action taken> → <outcome> → <unresolved blockers>]`
- Never compress: the current error, the current goal, the completion checklist, or the agent output currently being evaluated.
- Trigger compaction at approximately 15 tool call/result pairs in the conversation.

### 6) Completion Checklist (Must Pass)

Before finalizing any task, verify all checks below are true.

- [ ] Codebase knowledge was gathered before edits.
- [ ] Dependencies were evaluated before design.
- [ ] The implemented solution is the simplest viable option.
- [ ] Unit tests were added/updated and executed.
- [ ] E2E testing was run in Terraform dev environment.
- [ ] Any failures were debugged and resolved, or clearly documented.
- [ ] Every README.md affected by the change has been updated. This is mandatory — not optional. Affected READMEs include: the module or environment where the change lives, any upstream/downstream module whose interface or behaviour changed, and `microservices/README.md` for microservice changes. Update testing sections when tests are added. Update operational notes when deployment behaviour changes.

Non-compliance with any checklist item means the task is not complete.

---

## Agents Architecture

This project has a multi-agentic operational setting, with various specialised agents.
Adopt the sub-agent pattern: when you encounter one of the trigger events in the following handoff rules, delegate execution to the respective subagents with the agent tool and act as orchestrator.
The handoff plan is dynamic — not every agent in the chain is always required. Decide at each step whether the next handoff is actually needed given the work done so far.

### Delegation Guidelines

- You are not required to read the whole agent description to decide whether to handoff; after committing to a handoff, read the description to understand how to communicate effectively.
- Use the README Routing Table below to decide which READMEs to include in sub-agent prompts. Only include READMEs for the specific affected component — never dump all 5.
- The agent may already have gained context-specific details saved in their memory files; only specify READMEs to read if there were changes since their latest interaction.
- Always run Agent Execution Evaluation gates on every sub-agent output before consuming or forwarding it.

### README Routing Table

| Agent | READMEs to include in prompt |
|---|---|
| `tdd-micro-test-runner` | `microservices/README.md` only |
| `terraform-engineer` | `terraform/modules/<changed-module>/README.md` only — one per changed module |
| `terraform-tester` | Same as terraform-engineer for changed modules + `terraform/README.md` |
| `aws-architecture-specialist` | All 5 module READMEs + `walkthrough.md` (needs full system view) |
| `frontend-expert` | `README.md` (root) only |
| `mobile-testing-specialist` | `README.md` (root) only |

### Handoff Contracts

Each agent must receive structured input and return structured output within the token bounds below. When constructing a sub-agent prompt, include only the fields listed under the Input Contract. When consuming a result, extract only the Output Contract fields and discard the full agent output from active context.

#### frontend-expert

**Input Contract** (include in prompt):
```
scope: <which screens, components, or flows are affected>
change_description: <what frontend change to implement, max 100 words>
context_delta: <backend API or env var changes since last agent run — omit if none>
```

**Output Contract** (max 400 tokens — extract these fields, discard the rest):
```
status: <COMPLETE|FAILED|BLOCKED>
files_changed: <list of files created or modified under app/>
components_affected: <list of React component names added or changed>
patterns_applied: <list of react-native skill patterns used>
env_vars_used: <EXPO_PUBLIC_* vars referenced — omit if none>
notes: <max 3 bullet points — omit if none>
blocker: <description — include only if status is BLOCKED>
```

---

#### mobile-testing-specialist

**Input Contract** (include in prompt):
```
scope: <which screens, components, or flows to test>
test_mode: <UNIT|E2E|BOTH>
test_description: <what behavior to validate, plain English, max 100 words>
implementation_source: <frontend-expert output summary if post-implementation — omit if standalone>
context_delta: <app changes since last agent run — omit if none>
```

**Output Contract** (max 500 tokens — extract these fields, discard the rest):
```
status: <ALL_PASS|PARTIAL_PASS|FAIL|BLOCKED>
test_mode: <UNIT|E2E|BOTH>
unit_tests:
  total: <number>
  passed: <number>
  failed: <number>
  test_files: <list of test files created/modified>
  test_names: <list of test function/describe names>
e2e_tests:
  total: <number>
  passed: <number>
  failed: <number>
  flow_files: <list of .yaml files created/modified>
  flow_names: <list of flow descriptions>
testids_missing: <list of components that need testID additions — omit if none>
setup_changes: <list of config/dependency changes made — omit if none>
notes: <max 3 bullet points — omit if none>
blocker: <description — include only if status is BLOCKED>
```

---

#### tdd-micro-test-runner

**Input Contract** (include in prompt):
```
service: <user|feed|newsletter|event|chat>
feature_description: <what behavior to test, plain English, max 100 words>
affected_files: <list of files that will be created/modified>
context_delta: <schema or API changes since last agent run — omit if none>
```

**Output Contract** (max 400 tokens — extract these fields, discard the rest):
```
status: <PASS|FAIL|BLOCKED>
tests_written: <list of test function names>
scaffold_files: <list of files created or modified>
test_command: <exact pytest command to run new tests>
notes_for_implementation: <max 3 bullet points on what the robust implementation must do>
blocker: <description — include only if status is BLOCKED>
```

#### terraform-engineer

**Input Contract** (include in prompt):
```
scope: <which modules/environments are affected>
change_description: <infrastructure change to implement, max 100 words>
architecture_decision: <paste relevant section from .claude/agent-state.md if aws-architecture-specialist ran — omit if not applicable>
context_delta: <codebase changes since last agent run — omit if none>
```

**Output Contract** (max 400 tokens — extract these fields, discard the rest):
```
status: <COMPLETE|FAILED|BLOCKED>
files_changed: <list of .tf files created or modified>
resources_affected: <list of Terraform resource addresses added/changed/destroyed>
validation: <fmt ✅/❌ | validate ✅/❌ | plan: brief summary>
notes: <max 3 bullet points — omit if none>
blocker: <description — include only if status is BLOCKED>
```

#### terraform-tester

**Input Contract** (include in prompt):
```
scope: <which modules were changed>
apply_required: <true|false — whether to run terraform apply first>
```

**Output Contract** (max 400 tokens — extract these fields, discard the rest):
```
status: <ALL_PASS|PARTIAL_PASS|ALL_FAIL|BLOCKED>
total_tests: <number>
passed: <number>
failed: <number>
failed_details: <list of failed test names with one-line root cause each — omit if 0>
integration_paths_tested: <list of component pairs tested, e.g. "API Gateway → ECS">
residual_risks: <max 2 bullet points — omit if none>
blocker: <description — include only if status is BLOCKED>
```

#### aws-architecture-specialist

**Input Contract** (include in prompt):
```
change_request: <description of the architectural change or feature, max 150 words>
already_read_files: <list of files the orchestrator has already read, so agent can skip them>
```

**Output Contract** (max 500 tokens — extract these fields, discard the rest):
```
blast_radius: <LOW|MEDIUM|HIGH>
decision: <recommended approach, 2-3 sentences>
implementation_steps: <ordered list, max 5 steps>
terraform_directives: <specific instructions for terraform-engineer: resource types, config constraints, naming>
risks: <max 3 bullet points — omit if none>
localstack_caveats: <LocalStack-specific considerations — omit if none>
```
The agent must also write a decision summary to `.claude/agent-state.md` before returning (see Shared Agent State below).

---

### Agent Execution Evaluation

Before consuming any sub-agent output, run every gate in the relevant table. A failing gate is a **blocker** — do not proceed until resolved or explicitly surfaced to the user. Gates are deterministic: each check has a concrete pass condition and a defined action on failure.

#### frontend-expert

| Gate | Pass condition | Action on fail |
|---|---|---|
| Required fields | `status`, `files_changed`, `components_affected`, `patterns_applied` all present | BLOCKED — re-run agent with same input |
| Status | `status` == `COMPLETE` | BLOCKED — surface error to user |
| Files under app/ | `files_changed` contains at least one path starting with `app/` | BLOCKED — agent must produce frontend output |
| No hardcoded endpoints | None of the changed files contain `localhost` or a hardcoded IP as a string literal in fetch/API calls | Fix before proceeding — all endpoints must use `EXPO_PUBLIC_*` env vars |
| Lint | Agent confirms `npm run lint` ran without errors | Re-run agent instructing it to fix lint errors first |

---

#### mobile-testing-specialist

| Gate | Pass condition | Action on fail |
|---|---|---|
| Required fields | `status`, `test_mode`, and at least one of `unit_tests` or `e2e_tests` present | BLOCKED — re-run agent with same input |
| Status | `status` == `ALL_PASS` | If `PARTIAL_PASS`: surface failures to user. If `FAIL` or `BLOCKED`: investigate and re-run |
| Minimum test count | Total tests (unit + e2e) ≥ 2 | BLOCKED — re-run agent instructing it to write more tests |
| Edge case coverage | At least 1 test name contains `invalid`, `empty`, `error`, `missing`, `unauthorized`, or `failure` (case-insensitive) | BLOCKED — re-run agent instructing it to add edge case tests |
| No hardcoded endpoints | Test files do not contain `localhost` or hardcoded IPs in API calls | Fix before proceeding — use env vars |
| TestID coordination | If `testids_missing` is non-empty, delegate to `frontend-expert` to add them before re-running E2E tests | Do not proceed until testIDs are in place |

---

#### tdd-micro-test-runner

| Gate | Pass condition | Action on fail |
|---|---|---|
| Required fields | `status`, `tests_written`, `scaffold_files`, `test_command` all present | BLOCKED — re-run agent with same input |
| Status | `status` == `PASS` | BLOCKED — surface error to user, do not proceed to implementation |
| Minimum test count | `tests_written` contains ≥ 2 entries | BLOCKED — re-run agent instructing it to write more tests |
| Edge case coverage | At least 1 test name contains `invalid`, `missing`, `empty`, `none`, `error`, or `boundary` (case-insensitive) | BLOCKED — re-run agent instructing it to add edge case tests |
| Executable command | `test_command` starts with `pytest` or `python -m pytest` | BLOCKED — correct the command before proceeding |

#### terraform-engineer

| Gate | Pass condition | Action on fail |
|---|---|---|
| Required fields | `status`, `files_changed`, `resources_affected`, `validation` all present | BLOCKED — re-run agent with same input |
| Status | `status` == `COMPLETE` | BLOCKED — surface error to user |
| Format | `validation` shows `fmt ✅` | BLOCKED — run `terraform fmt`, re-validate, re-check |
| Syntax | `validation` shows `validate ✅` | BLOCKED — fix syntax errors before proceeding |
| No unintended destroys | `plan` summary does not contain `destroy` unless task explicitly requires destruction | Surface to user for confirmation before proceeding |

#### terraform-tester

| Gate | Pass condition | Action on fail |
|---|---|---|
| Required fields | `status`, `total_tests`, `passed`, `failed` all present | BLOCKED — re-run agent with same input |
| All tests pass | `failed` == `0` | BLOCKED — investigate `failed_details`, fix root cause, re-run |
| Minimum coverage | `total_tests` ≥ 3 | BLOCKED — re-run agent instructing it to add more test scenarios |
| Integration coverage | `integration_paths_tested` is non-empty | BLOCKED — re-run agent instructing it to add at least one integration test |

#### aws-architecture-specialist

| Gate | Pass condition | Action on fail |
|---|---|---|
| Required fields | `blast_radius`, `decision`, `implementation_steps`, `terraform_directives` all present | BLOCKED — re-run agent with same input |
| Terraform directives present | `terraform_directives` is non-empty | BLOCKED — an architectural decision without directives cannot be handed to terraform-engineer |
| High blast radius | `blast_radius` != `HIGH` | Pause — surface to user for explicit confirmation before proceeding to terraform-engineer |
| Agent state written | `.claude/agent-state.md` exists and contains an entry dated today | BLOCKED — instruct agent to write the state file before returning |

---

### Shared Agent State

Agents do not communicate directly. Use `.claude/agent-state.md` as a lightweight handoff file for architectural decisions.

**Write rule**: `aws-architecture-specialist` writes to this file after every run:
```
[aws-architecture-specialist → terraform-engineer | <date>]: <decision + terraform_directives, max 150 words>
```

**Read rule**: When constructing a `terraform-engineer` prompt where an architecture decision exists, include the relevant entry from `.claude/agent-state.md` as the `architecture_decision` input field.

**Reset rule**: At the start of each new major task, write `# [reset — <task name>]` as the first line of the file to mark prior decisions as stale.

---

### Agent Definitions

#### Frontend Engineer: frontend-expert

- **Trigger**: Before any change to files under `app/` — screens, components, navigation, auth context, or any Expo/React Native integration work.
- **Role**: Implements frontend changes following the react-native skill patterns (list performance, animations, navigation, UI, safe area). Reads current app code, applies changes, runs the linter, and updates `README.md` if the change affects documented app structure or auth flow. Does NOT change backend infrastructure — that is terraform-engineer's role.

---

#### Mobile Testing Specialist: mobile-testing-specialist

- **Trigger**: After `frontend-expert` completes an implementation (post-implementation verification), or when explicitly asked to test frontend behavior. Also triggered when the orchestrator's completion checklist requires frontend unit/E2E tests.
- **Role**: Owns all frontend testing — unit tests (React Testing Library for component-level) and E2E tests (Maestro flows for user-flow-level). Uses `mobile-mcp` tools for visual debugging when tests fail. Can add `testID` attributes to components but does NOT implement features. Coordinates with `frontend-expert` when testIDs are missing from components.
- **Skills used**: `react-testing-library` (unit), `maestro-e2e` (E2E), `react-native` (testID patterns)
- **Handoff from**: `frontend-expert` (post-implementation) or orchestrator (standalone test requests)
- **Handoff to**: `frontend-expert` (if testIDs need to be added to components)

---

#### Backend Microservices Tester: tdd-micro-test-runner

- **Trigger**: Once, before writing any backend microservice code — establishes red tests, a light scaffold, and green test execution. Do not call again after robust implementation; a separate agent handles post-implementation test hardening if needed.
- **Role**: Writes failing tests (RED), writes minimal scaffold (LIGHT REFACTOR), runs all tests to green (GREEN). Hands off to orchestrator for the robust implementation. Does not run after implementation is complete.

#### Terraform Specialist: terraform-engineer

- **Trigger**: Before changes to any infrastructure definition files (`.tf` files).
- **Role**: Reads affected module READMEs, plans the change (module vs environment scope, state implications), implements clean HCL, runs `terraform fmt` + `terraform validate` + `terraform plan`. Does NOT apply — that is done manually or by terraform-tester. Does NOT design the architecture — that is aws-architecture-specialist's role.

#### Terraform Testing Specialist: terraform-tester

- **Trigger**: After changes to infrastructure declarative definition files, or when explicitly requested to add tests to already-existing files.
- **Role**: Applies infrastructure via `terraform apply`, writes and immediately executes integration test scenarios against LocalStack. Asserts resource existence, configuration alignment, output correctness, and cross-component integration paths. Writing tests without executing them is incomplete work.

#### AWS Specialist: aws-architecture-specialist

- **Trigger**: Before any change to the backend system architecture; always before terraform-engineer when the scope involves new AWS services, significant resource changes, or unknown blast radius.
- **Role**: Reads current Terraform modules and service code, assesses blast radius, designs the recommended architecture following AWS Well-Architected principles, produces concrete Terraform directives for terraform-engineer, and writes the decision to `.claude/agent-state.md`. Does NOT write Terraform code — that is terraform-engineer's role.

---

## Project Overview

**Bubble** — a React Native/Expo social media app ("your inner circle, unfiltered") backed by 5 FastAPI microservices running on LocalStack ECS, with DynamoDB persistence, Cognito auth, S3 media storage, and API Gateway routing. Everything runs locally via LocalStack Pro; there is no live AWS deployment in dev.

---

## Commands

### Frontend (Expo)

```bash
npm install          # install dependencies
npm run start        # auto-syncs .env.local, then starts Expo dev server
npm run ios          # auto-syncs .env.local, then iOS simulator
npm run android      # auto-syncs .env.local, then Android emulator
npm run sync-env     # manually re-sync .env.local from terraform outputs (if needed)
npm run lint         # ESLint via expo lint
```

> Always use `npm run <platform>` — never `expo run:<platform>` directly. The auto-sync step is essential and is skipped by the bare expo command.

### Microservice Unit Tests

Tests use `moto` to mock AWS — no LocalStack required.

```bash
cd microservices/test
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# Run all tests
pytest

# Run a single service's tests
pytest test_user_service.py
pytest test_chat_service.py

# Run a single test
pytest test_user_service.py::TestRegister::test_register_success -v
```

### Infrastructure (Terraform + LocalStack)

LocalStack **must** be running before `terraform apply`. Container must be named `localstack-main`.

```bash
cd terraform/environments/dev
terraform init
terraform plan
terraform apply
```

`terraform apply` always: builds Docker images for all 5 microservices, provisions all AWS resources (including `google_auth_lambda`), re-seeds all DynamoDB tables, re-seeds the Cognito test user, regenerates `.env.local`, and automatically redeploys the API Gateway stage to register `/auth/google`. **No manual import or targeted apply is needed.**

After apply, the frontend `.env.local` is auto-populated by `scripts/sync-frontend-env.sh` using the modern LocalStack URL format (`/_aws/execute-api/<id>/<stage>`). You can also read outputs directly:

```bash
terraform output cognito_client_id
terraform output api_gateway_url
```

---

## Architecture

### Request flow

```
Expo App → http://localhost:4566/rest (API Gateway)
              ├── Cognito authorizer validates Bearer JWT (all routes except /user/register and /user/media/profile-upload-url)
              └── HTTP_PROXY to ECS microservice on host.docker.internal:<port>
                      └── microservice → DynamoDB / S3 on http://host.docker.internal:4566
```

### Microservices

| Service | Port | Key routes |
|---|---|---|
| `user` | 3001 | register, profile, search, social graph, presigned S3 upload URL |
| `feed` | 3002 | main feed, search, like, comment |
| `newsletter` | 3003 | daily newsletter, friend selection, settings |
| `event` | 3004 | create event, get event details, media upload URL |
| `chat` | 3005 | send message, chat history |

Each microservice is a FastAPI app with two source files: `main.py` (routes) and `dynamo.py` (DynamoDB client). Environment variables configure table names, endpoints, and S3 bucket names — see the ECS task definitions in `terraform/environments/dev/main.tf`.

API Gateway routes are generated dynamically in `terraform/modules/apigateway/apigateway.tf` via a triple-nested `for_each` over a `local.routes` map.

### Frontend

Expo Router with file-based routing under `app/`. Entry point: `app/_layout.tsx`, which wraps everything in `<AuthProvider>` and guards navigation until auth state is resolved (uses `useRootNavigationState()` + `setTimeout(..., 0)` to avoid pre-mount navigation).

Auth state lives in `app/context/AuthContext.tsx`. Cognito SDK client points at `http://localhost:4566`. Sign-in uses `USER_PASSWORD_AUTH` flow. On `UserNotConfirmedException` (or LocalStack's variant — `NotAuthorizedException` with "UNCONFIRMED" in the message), the login screen shows a verification code UI.

Tabs: Home (daily plan feed), Feed (photo posts), Discover (event discovery), Chats, Create.

### DynamoDB schema

Single-table design with `PK` / `SK` composite keys. Key patterns:

| Entity | PK | SK |
|---|---|---|
| User profile | `USER#{user_id}` | `PROFILE` |
| Friendship | `USER#{user_id}` | `FRIEND#{friend_id}` |
| Daily plan | `USER#{user_id}` | `DAILYPLAN#{date}` |
| Event metadata | `EVENT#{event_id}` | `METADATA` |
| Event participant | `EVENT#{event_id}` | `PARTICIPANT#{user_id}` |
| Chat message | `CHAT#{chat_id}` | `MESSAGE#{timestamp}` |
| Notification | `USER#{user_id}` | `NOTIF#{timestamp}` |

Events table has one GSI: `EventScopeStartIndex` (for geo/time queries).

### Auth — Cognito seeded test user

The dev environment seeds a ready-to-use test user via `terraform/environments/dev/seed.tf`:
- **Email/username:** `test.user@example.com`
- **Password:** `TestPass123A`
- **DynamoDB user_id:** `999`

### Media storage

Two public-read S3 buckets: `user-media` and `event-media`. Microservices issue presigned PUT URLs for uploads. Public read URL pattern: `http://localhost:4566/<bucket>/<id>/<filename>`.

### Terraform structure

```
terraform/
├── environments/
│   ├── dev/          # LocalStack target — main entry point for development
│   │   ├── main.tf   # provider, ECS cluster, Docker builds, module orchestration
│   │   ├── seed.tf   # DynamoDB seeding + Cognito test user
│   │   └── frontend_env_sync.tf  # writes .env.local after apply
│   ├── ci/
│   └── prod/
└── modules/
    ├── dynamodb/     # table definitions
    ├── cognito/      # user pool + client (prevent_destroy = true)
    ├── apigateway/   # dynamic route generation
    ├── media_storage/ # S3 buckets with CORS + public read
    └── microservices/
        └── {user,feed,newsletter,event,chat}/  # ECS task + service (256 CPU / 512 MB)
```

The `null_resource.serialization_barrier` in `dev/main.tf` serializes all provisioners to prevent Terraform state file races.

### Test architecture

Unit tests in `microservices/test/` use `moto` to mock DynamoDB and S3 — no LocalStack needed. `conftest.py` provides `autouse` fixtures that spin up moto mocks and create all tables/buckets before each test. Each service fixture (`user_client`, `chat_client`, etc.) dynamically imports the service's FastAPI app into the test process by manipulating `sys.path` and force-reloading modules so moto patches take effect.

---

See ../walkthrough.md for additional details on the architecture

---

## Key Non-Obvious Behaviours

- **Seed runs on every `terraform apply`** — `timestamp()` as a trigger means `null_resource.seed_database` always re-executes. Do not rely on DynamoDB state surviving between applies.
- **API Gateway integration uses `host.docker.internal`** — ECS containers reach the host-published microservice ports via `host.docker.internal:<port>`, not `localhost`.
- **Cognito `prevent_destroy = true`** — the Cognito user pool is lifecycle-protected. Destroying it requires removing the lifecycle block first. This keeps the `cognito_client_id` stable across applies.
- **Public routes** — only `POST /user/register` and `POST /user/media/profile-upload-url` bypass the Cognito authorizer. All others require `Authorization: Bearer <access_token>`.
- **LocalStack Pro required** — the free tier does not support ECS Fargate, Cognito hosted UI, or the networking features used here.
- **Frontend `.env.local` is generated** — do not hand-edit it; it is overwritten on every `terraform apply` by `scripts/sync-frontend-env.sh`.