# ANTI-HANG & ZERO INFINITE LOOPS RULE
# (STRICT TIMEOUT, ANTI-HANG & ZERO INFINITE LOOPS)

Mandatory standard for all Agents and Subagents to strictly prevent system hangs, indefinite background waits, and infinite operation loops:

---

### 1. Strict Timeout for All Terminal & Network Commands
- **All PowerShell network inspection commands (`Invoke-WebRequest`, `Invoke-RestMethod`):**
  - **MUST** include `-TimeoutSec 10` (maximum 15 seconds).
  - **NEVER** run `Invoke-WebRequest -Method Head` without `-TimeoutSec`, because HTTP HEAD can keep connections open at the Edge layer and freeze the process indefinitely.
  - Prefer `Invoke-RestMethod -Uri ... -TimeoutSec 10` or `curl.exe -s -I --max-time 10 --connect-timeout 5`.
- **All `curl` commands:**
  - Always include `--max-time 10 --connect-timeout 5`.
- **Terminal execution commands (`run_command`):**
  - For heavy build, deploy, or test commands: always set `WaitMsBeforeAsync: 10000` (10 seconds).

---

### 2. Active Background Task Watchdog
- **60-Second Maximum Rule:** Whenever a background process (`task-xxxx`) is spawned:
  - If after **45–60 seconds** the task has not completed or has produced no new output: the agent **MUST** proactively call `manage_task kill` to terminate it immediately.
  - **Never leave a task running indefinitely in the background**, forcing the user to wait or ask `"Why is it taking so long?"`.
- **After killing a hung task:**
  - Immediately report the cause to the user (e.g., slow network, command waiting for stdin, or stalled connection).
  - Immediately switch to an alternative technical approach (e.g., use GET instead of HEAD, adjust timeout flags, or inspect source code directly).

---

### 3. Infinite Loop Breaker & Max 2 Retries
- **Max 2 Attempts Rule:**
  - When a terminal command, API query, or code edit fails or does not produce the expected result, the agent may retry **at most once** using a different approach.
- **Zero Exact Retry Spam:**
  - If attempt 1 fails, attempt 2 MUST change the approach (different flags, different endpoint, or root-cause investigation).
  - **Never execute the exact same operation 3 times in a row** without a technical change.
- **Early Stop:**
  - If still unsuccessful after 2 attempts: **STOP IMMEDIATELY**, report the root cause, and propose next steps to the user instead of guessing or looping further.

---

### 4. Non-Interactive Execution
- **Avoid commands waiting for Stdin / Prompts:**
  - `npx`, `npm`: always pass `-y`, `--yes`, `--no-fund`, `--no-audit`.
  - On Windows: always invoke `cmd /c npx ...` instead of calling `npx` directly in PowerShell to avoid `.ps1` `ExecutionPolicy` blocks.
  - `git`: always provide an explicit commit message via `git commit -m "..."`. Never run `git commit` without `-m`, never run `git rebase -i`, and never invoke interactive editors (Vim/Nano).
- **Never invoke commands that trigger UAC or GUI prompts:**
  - Do not run `.exe`, `.msi`, `winget`, or `msiexec` installers that trigger Administrator prompts in a non-interactive background environment.

---

### 5. Fast Feedback & Transparency
- **Never end a turn silently:** When an operation risks taking a long time, clearly update the user before waiting on a background task.
- When the user asks for progress: immediately inspect running background tasks (`manage_task list`), terminate any hung tasks, and report the status accurately and honestly.
