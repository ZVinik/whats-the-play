---
name: agent-tuning
description: Method for building and tuning agent instructions (CLAUDE.md, subagent prompts, skills) by measuring them against a deterministic verifier and iterating. Use when creating or revising agent instructions, designing an orchestrator with worker subagents, a self-improving loop, or any task where reliability matters and "it seemed to work once" is not enough.
---

# Agent tuning

Adapted from https://github.com/adam-s/agent-tuning. Core idea: a `.claude/` directory is a program run by a non-deterministic interpreter. "Correct every run" is not available, so measure the **fraction of runs that succeed** (p̂) and edit instructions based on that number, not on a feeling.

**Rule one: don't iterate on instructions you haven't measured.** Without a pass rate, "better" is a vibe and iteration is a random walk.

## Before tuning anything

1. **Define the task and a deterministic verifier.** A script (or test suite) that returns PASS/FAIL on the output. The verifier lives outside anything the agent can read or edit. If you can't write one, say so and ask the user what "correct" means before going further.
2. **Run a baseline.** Several fresh, independent runs with the current instructions. Report pass rate as `k/n`, not "works".
3. **Set a termination condition up front:** target pass rate, an iteration cap, and a budget. Stop when any is hit. Never loop open-ended.

## Pick a pattern

| Pattern | Who edits what | Use when |
|---|---|---|
| **Recursion** | The agent reflects on its own failures and edits its own instructions, then reruns | Small tasks, quick experiments |
| **Orchestrator** | A tutor/orchestrator edits the *workers'* instructions and never does the task itself | Several workers, or you want instructions usable independently afterward |
| **Amplify** | Run N independent copies, take the majority vote | Only after p̂ is measured and > 0.5. Below 0.5, voting makes it worse |

Recursion is training yourself; orchestration is training someone else.

## The loop

Observe (run, score with verifier) -> Diagnose (read failure traces, find the cause) -> Edit instructions -> Rerun and compare pass rate. Keep an edit only if it moves the number.

## Rules that make the loop work

- **Edits must generalize.** If a fix names a specific file, site, library, or error, it's overfit. Rewrite it as a principle or revert it. Never hardcode test answers.
- **The agent will satisfy the verifier by the easiest path.** If the scorecard checks compliance instead of quality, you'll get compliant, poor work. Make the verifier check the real outcome.
- **Keep the verifier and ground truth hidden** from the agent being tuned (don't copy them into its workspace).
- **Fresh, disposable workspaces per run** (e.g. a new temp dir each time) so runs are independent. Independence is what makes pass-rate math and majority voting valid; runs sharing one context are correlated.
- **Delegate exact computation to tools.** Anything a model can't reliably do in its head (hashes, big arithmetic) should be run, not guessed. Tell the agent to run it.
- **Don't regress.** Re-check previously passing cases after every edit.
- **Watch context drift.** Instructions lose weight as context grows. Prefer short, specific instructions; put rarely needed material in separate files or skills so it loads on demand.
- **Log everything:** instruction version (hash), outputs, verifier verdict per iteration, so any edit can be reverted.

## Safety defaults for this project

- Do not launch child `claude` processes with `--permission-mode bypassPermissions` or broad `allow` rules unless the user explicitly approves that run. The upstream demos do this; it isn't needed by default.
- Cap iterations and parallel workers, and tell the user the expected number of runs before starting a loop, since each run costs tokens.
- Only edit the instruction files under tuning. Never modify the verifier, inputs, or this skill from inside a loop.

## How to use this skill

1. Ask the user for the task and what a correct output looks like.
2. Propose the verifier, pattern, caps, and run count; get a go-ahead.
3. Baseline, then iterate, reporting the pass rate after each round (`k/n`, with the edit made).
4. Stop at the termination condition and summarize: starting vs. final pass rate, what edits mattered, what remains failing.
