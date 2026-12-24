---
name: dsh-plan-mode-state-reconciliation
description: "Detects and handles a contradiction between an approved plan and the host's live plan-mode state by freezing all writes, doing only read-only checks, and reporting the blocker when exit_plan_mode cannot establish an executable mode. Use when a plan was just approved but the host still says plan mode is active, exit_plan_mode returns 'only available in plan mode', or it is unclear whether plan execution is allowed."
---

# DSH Plan-Mode State Reconciliation

An approved plan authorizes its content; it does not prove which host mode is active now. When the host’s mode signal and the mode-transition tool disagree, stop before any mutating action, gather evidence without changing the workspace, and report the blocker. Do not guess which signal is stale and do not work around the mode gate.

## Steps

1. **Freeze before the first side effect.** Before the next tool call, check whether it would edit, create, delete, rename, format, generate code, install dependencies, compile, build, run tests that emit artifacts, deploy, or otherwise change files or external state. If yes, do not call it. Do not claim the approved plan has entered execution. A read-only check is allowed; an in-memory “dry run” is not a reason to bypass the gate.

2. **Record both conflicting observations verbatim.** Capture:
   - The host or system notice that says the session is still in plan mode, with its location in the turn and its exact wording or close paraphrase.
   - The `exit_plan_mode` call and its failure text, including `only available in plan mode`.
   - Any earlier success such as “Plan approved — plan mode exited” as history, not as proof of the current state.

   The claim “plan mode is active” and the claim “this is not plan mode” are both reports about the host. Neither automatically wins; call the state **unreconciled** unless an authoritative signal resolves them.

3. **Do not retry blindly or force a transition.** Record the failed `exit_plan_mode` result once; do not loop on the same call expecting a different result. If the host exposes a documented read-only mode-status check, use it and record its result. Do not invent a status command, toggle internal flags, or call unrelated tools to force an exit. If the status check still conflicts with the host notice, keep the freeze in place.

4. **Perform bounded read-only review only.** Use read-only inspection tools to check facts in the approved plan that affect the next implementation decision. Record which files or symbols were inspected and what was actually observed. Separate confirmed facts from inferences. Do not fix even an obvious small defect found during review; report it as a finding for after recovery. Do not touch unrelated existing changes or untracked files.

5. **Deliver an inline blocker report.** Reply with the current status, the two pieces of conflict evidence, what this round actually did, what it did not do, and the condition for resuming. Keep the report in the response; do not save it to a file, issue tracker, or other persistent store while writes are frozen. Use this shape:

   ```markdown
   ## Plan execution blocked: host mode is inconsistent

   **Status:** The plan is approved, but execution has not resumed because the live mode cannot be confirmed.

   **Conflict evidence**
   - Host signal: “<where the notice appeared and its wording that plan mode is active>”.
   - Tool result: `exit_plan_mode` returned “<exact error, e.g. only available in plan mode>”.
   - Earlier event: “<approval text>” was recorded earlier and is not treated as the current mode.

   **This round**
   - Performed only read-only checks: <list what was inspected and the useful findings>.
   - Did not modify any files, did not start a build or compilation, and did not deploy or change external state.
   - Did not begin implementation of the approved plan.

   **Why work stopped**
   <One sentence explaining that continuing would risk writing while the host may still be in plan mode.>

   **Recovery condition**
   <State what consistent host mode must be established; implementation starts only after the host confirms execution is allowed or the mode transition succeeds.>
   ```

   Only claim “no files changed” and “no build run” if that is true for this round; if an earlier side effect occurred before the conflict was noticed, disclose it explicitly rather than repeating the blanket statement.

6. **Resume only after the state is reconciled.** Wait for an authoritative result such as the host confirming plan mode is exited and execution is allowed, or `exit_plan_mode` succeeding under a valid plan-mode state. A changed reminder alone while the tool still contradicts it is not reconciliation. Ask the user or operator to restore a consistent session state if needed. After recovery, re-read the current workspace because read-only review may be stale, then continue the approved plan from its first unfinished step. Keep its scope; newly found defects do not silently expand it. If the contradiction returns, freeze again and repeat this procedure.

## Pitfalls

- **Treating approval as a permanent state change.** A success message can be followed by a host reminder that plan mode is active again. Re-evaluate the live signals instead of relying on the earlier approval.
- **Treating the tool error as conclusive.** “Only available in plan mode” suggests the tool believes the session is not in plan mode, but that does not erase the host’s contrary notice. Report both; do not silently choose either side.
- **Probing by attempting work.** Editing a file, running a build, or launching a deployment to “see whether it is allowed” creates the very side effect the freeze is meant to prevent. Do not use failure as a mode test.
- **Using another write path.** Shell redirection, patches, formatters, generators, or report-file writes are still writes. A read-only mode does not authorize them because the tool gate is confusing.
- **Repeating the transition call.** A retry loop adds no evidence and can obscure the point where the inconsistency first appeared.
- **Claiming execution or completion.** “The plan was approved” is accurate; “the plan is now being executed” is not while the conflict remains. Do not present proposed fixes as applied changes.
- **Cleaning or reverting unrelated work.** Do not delete existing untracked probe files or revert changes merely because they are unrelated to the plan; leave the workspace as found.
- **Overstating read-only findings.** Static observations are provisional until implementation and tests are permitted. Do not report them as compiled, tested, or fixed.

## Verification

Before sending the response, confirm:

- No mutating tool call was made after the conflict was detected.
- No compile, build, deployment, or artifact-producing test was started this round.
- The report quotes both sides of the contradiction and does not declare either one authoritative without evidence.
- The report states that only read-only checks were done, no files were edited, and no compilation was run—or accurately discloses any earlier exception.
- The approved plan is described as paused, not executing or complete.
- The report links each finding to an inspected file or symbol and keeps inferences labeled.
- The recovery condition and what may resume afterward are explicit; if the state is still unresolved, the turn ends with the blocker and no execution work.
