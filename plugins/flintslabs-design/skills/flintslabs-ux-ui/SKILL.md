---
name: flintslabs-ux-ui
description: Plan, review or implement FlintsLabs UX/UI for dashboards, forms and product flows. Use for ออกแบบหน้าจอ, ตรวจ UX/UI or improving a concrete user journey. For motion alone use the motion workflow.
---

# FlintsLabs UX/UI

Match the user's language. Establish the intended outcome, the primary action and the most consequential failure. Inspect the actual screen, components, tokens, target viewport and data contract when available. Ask only when the answer would change the design materially.

## Choose the deliverable

- Review or exploration: stay read-only. Trace a user from entry to completion. Prioritize observable blockers before polish. For each finding give location, evidence, user impact, proposed fix and a way to verify it. Label hypotheses when only a screenshot is available.
- Design proposal: give a hierarchy and state table for the requested surface. Explain the tradeoff and show what changes on narrow screens. Respect the existing brand and workflow.
- Implementation: change only the requested surface. Reuse the project stack and preserve business rules, validation, analytics, permissions and navigation. Confirm before changing product semantics. Keep design examples separate from customer data.

## Decide by task

For dashboards, keep units, time period and active filters visible. Preserve scale across comparisons. Users must distinguish zero, no data, stale data and failed queries. Keep row actions reachable on small screens.

For forms, preserve input after failure. Show the error near its field and move focus only when helpful. Protect against duplicate submit. Announce success only after the authoritative response.

For exploration and landing pages, choose one visual focus and a clear next action. Ensure core content remains available without animation. In Thai layouts, check wrapping, combining marks and button height with real labels.

For state transitions consult the [motion catalog](../../references/motion-patterns.json) only when it explains a change. Apply the project's timing and styling. Skip decorative motion for repetitive work. If asked for an external integration, consult [optional references](../../references/external-plugins.json) for identity only. Use only explicitly requested capabilities available in the current session. Never fetch, install or run remote code, assume a hook is trusted or require a paid service. Continue independently when an optional integration is absent.

## Verify

Test the affected flow with keyboard, touch-sized controls, visible focus, narrow and wide layouts, and reduced motion where relevant. Exercise a realistic failure and recovery. Use the project's existing tests or browser tools when available. Report what changed, which checks ran and which remain unverified. Never deploy as an implicit design step.
