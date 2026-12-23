---
name: flintslabs-motion
description: Select, tune or implement one of ten FlintsLabs Motion Playground patterns by number, name or UI state. Use for ปรับจังหวะ, ลูกเล่นปุ่ม, แท็บ, กราฟ, loading, and reduced-motion alternatives.
---

# FlintsLabs Motion

Read the [local catalog](../../references/motion-patterns.json). Match the displayed ID 01–10, accepting 3 as 03, or match the supplied name. If name and number conflict, clarify. When no number is given, choose the smallest useful pattern based on the user action. If none fits, explain why. Keep references offline unless the user explicitly requests research.

1. Identify the trigger, authoritative state, transition, interruption and end state. For a review or question return the recommendation without changing files.
2. Treat demoMs and demoCurve as preview settings. If asked to reproduce a specific preview speed, divide demoMs by the speed multiplier. For repeated controls start with existing tokens or try 120–220 ms. Never delay task completion for an animation.
3. For implementation reuse native controls and existing components. Keep focus and hit areas stable. Prefer CSS transitions for simple feedback. Cancel obsolete callbacks and reverse from the visible state when interrupted. Preserve the destination project's visual language.
4. For 03 show indeterminate activity if progress is unknown. Do not invent percentages. Guard duplicate submissions, recover from errors and wait for real success. For 08 distinguish a planned route from actual travel.
5. Implement the catalog's reduced alternative, including preference changes during playback. Preserve text, values and announcements when motion is disabled. Run the pattern-specific check plus keyboard and narrow-screen checks where possible.

Return the chosen ID, rationale, timing, reduced state and verification evidence. Distinguish proposed settings from measured performance. The inspiration URLs identify sources only. Do not copy their implementations, load third-party assets or install external tools.
