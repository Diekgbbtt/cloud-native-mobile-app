## ASE Social Media - Copilot Operating Instructions

These instructions are mandatory and must be followed strictly on every execution.

### 1) Mandatory Discovery Before Coding

Before writing or editing any code, always gather sufficient codebase knowledge.

- Read relevant README files for the changes end-to-end, not only snippets: one README per backend module and one terraform operational instructions, under terraform directory.
- Identify current behavior, contracts, and side effects.
- Validate assumptions against existing code and docs.
- Do not code until the affected flow is fully understood.

Definition of sufficient knowledge:

- You can explain the current behavior and why it exists.
- You can list impacted modules, data flow, and external dependencies.
- You can describe how the change will be validated.

### 2) Dependency Evaluation Before Design

Before proposing or implementing any design change, evaluate all application dependencies.

- Frontend and routing dependencies (Expo app and screens).
- Context/state dependencies (auth and shared state).
- Backend dependencies (microservices and their APIs).
- Infrastructure dependencies (Terraform modules, LocalStack/AWS resources).
- Data dependencies (DynamoDB schemas and seed data).

Output required before implementation:

- A short impact map listing upstream/downstream dependencies.
- Any compatibility risks and migration requirements.

### 3) Simplicity Rule

Always adopt the simplest approach that solves the requirement.

- Prefer minimal, local, low-risk changes.
- Reuse existing patterns before introducing new abstractions.
- Avoid speculative refactors or architecture expansion.
- If two solutions work, choose the one with less complexity.

### 4) Testing Is Required

Every code change must be tested.

- Add or update unit tests for changed behavior.
- Ensure tests cover success and failure paths when relevant.
- Do not treat implementation as complete without unit test validation.

### 5) End-to-End Validation Is Required

For meaningful app behavior changes, run end-to-end validation by deploying the Terraform-based dev environment.

- Deploy the full dev environment from `terraform/environments/dev`.
- Run/verify the affected end-to-end flows against deployed services.
- If failures occur, debug and fix before declaring completion.
- Document what was tested, outcomes, and any residual limitations.

### 6) Completion Checklist (Must Pass)

Before finalizing any task, verify all checks below are true.

- [ ] Codebase knowledge was gathered before edits.
- [ ] Dependencies were evaluated before design.
- [ ] The implemented solution is the simplest viable option.
- [ ] Unit tests were added/updated and executed.
- [ ] E2E testing was run in Terraform dev environment.
- [ ] Any failures were debugged and resolved, or clearly documented.
- [ ] Finally, any change to backend components must be reflected in the respective README.md, if it impacts any of the details written

Non-compliance with any checklist item means the task is not complete.