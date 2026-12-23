# FlintsLabs Design

Two independent Codex skills with a local catalog of ten patterns. No external plugin, API key, paid service, MCP server or hook is required. [Motion Playground](https://motion.flintslabs.com/) is an optional visual preview.

## Install

If this marketplace is new to your machine, run `codex plugin marketplace add FlintsLabs/codex-marketplace --ref main`. For an existing installation run `codex plugin marketplace upgrade flintslabs`.

Run `codex plugin add flintslabs-design@flintslabs` and open a new thread. Choose the skill from the Codex skill picker.

## Try it

- `$flintslabs-ux-ui ตรวจหน้า Dashboard นี้บนมือถือ สรุปปัญหาที่กระทบผู้ใช้ก่อน ยังไม่แก้โค้ด`
- `$flintslabs-motion ใช้ 03 Save Progress กับปุ่มบันทึก รองรับการส่งซ้ำและลองใหม่เมื่อเกิดข้อผิดพลาด`
- `$flintslabs-motion Compare 04 Glide Tabs and 06 Search Morph for switching between reports. Recommend one without editing files.`

## Catalog

- 01 Prism Deck — Reveal related cards in a deck.
- 02 Orbit Loader — Wait for work with unknown progress.
- 03 Save Progress — Submit a change or upload.
- 04 Glide Tabs — Move between peer views.
- 05 Liquid Like — Toggle a favorite.
- 06 Search Morph — Expand a compact search control.
- 07 Signal Bars — Reveal comparable values in a chart.
- 08 Route Trace — Explain ordered stops in a route.
- 09 Daybreak — Indicate a binary setting.
- 10 Type Cascade — Introduce a short display headline.

Keep IDs aligned with the visible numbers in the Playground. The [local data](references/motion-patterns.json) contains preview settings, an accessible alternative, a check and an attribution link for each pattern.

## Reference Only

[External references](references/external-plugins.json) describe optional upstream capabilities. They never trigger installation or downloads. Tool names may vary by version. Check availability separately and review the upstream license, revision and permissions before choosing any integration. Do not include upstream code or prompts in this package.
