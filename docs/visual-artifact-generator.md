# Visual artifact generator

Piclaw can generate self-contained HTML pages, architecture diagrams, data
tables, diff reviews, and slide decks using its vendored JavaScript libraries
and a consistent visual-design profile.

The **`visual-artifact-generator` skill** and its reference assets provide
this capability.

## What it generates

| Command | Output |
|---|---|
| `generate-web-diagram` | Architecture/system diagrams, flowcharts, sequence, ER, state machines |
| `generate-data-table` | Styled HTML tables for comparisons, audits, matrices, status reports |
| `diff-review` | Visual before/after diff with architecture diagram, code review, decision log |
| `plan-review` | Plan-vs-codebase comparison with requirements matrix and risk assessment |
| `fact-check` | Document accuracy verification against actual code |
| `generate-slides` | Slide deck with keyboard navigation |
| `project-recap` | Mental-model snapshot for context switching |

## Vendored libraries

Generated artifacts use only Piclaw's vendored libraries. They do not depend
on external CDNs. See [vendored-widget-libraries.md](vendored-widget-libraries.md)
for the library reference.

| Library | Global | Use for |
|---|---|---|
| Pele | `piclawDiagrams` | Mermaid diagrams as sanitised, themeable SVG |
| ECharts 6.1 | `echarts` | Charts (bar, line, pie, heatmap, treemap, …) |
| D3 7.9 | `d3` | Custom SVG, force layouts |
| KaTeX | `katex` | Math typesetting |
| IBM Plex Sans | CSS `@font-face` | Body font (OFL 1.1) |
| JetBrains Mono NF | CSS `@font-face` | Code/mono font with Nerd Font glyphs (OFL 1.1) |

Timeline Mermaid fences and new HTML artifacts use the same local Pele bundle.

```html
<div id="diagram"></div>
<script src="/static/common/js/vendor/pele.js"></script>
<script>
  const { render, sanitize } = window.piclawDiagrams;
  document.getElementById("diagram").innerHTML = sanitize(render("flowchart LR\nA --> B"));
</script>
```

## Visual design profile

All generated artifacts follow the saved visual-design profile:

- **Style file:** `/workspace/.pi/skills/visual-design/SKILL.md`
- **Preference source:** `/workspace/notes/preferences/visual-design.md`

Key defaults are a clean functional style, minimal density, a theme-aware
neutral/grey palette with subtle accents, IBM Plex Sans for body text,
JetBrains Mono NF for code, and orthogonal diagram routing with rounded
corners.

## Attribution

The skill is adapted from
[nicobailon/visual-explainer](https://github.com/nicobailon/visual-explainer)
(MIT license) by Nico Bailon. The prompt workflow, anti-slop guidance, and
template conventions started from that project and were adapted to Piclaw's
vendored-library environment.

## Output location

Artifacts are written to `/workspace/.pi/artifacts/` by default and opened
via `open_workspace_file` or `attach_file`.

## Skill location

The full skill specification, commands, and references live under:

```
.pi/skills/visual-artifact-generator/
├── SKILL.md                          ← core skill
├── commands/                         ← prompt templates
│   ├── generate-web-diagram.md
│   ├── generate-data-table.md
│   ├── diff-review.md
│   ├── plan-review.md
│   ├── fact-check.md
│   ├── generate-slides.md
│   └── project-recap.md
├── references/
│   ├── libraries.md                  ← vendored library API
│   ├── css-patterns.md               ← theme, cards, grids, tables, animations
│   ├── responsive-nav.md             ← sticky TOC for multi-section pages
│   └── slide-patterns.md             ← slide deck structure and navigation
└── scripts/
```

## See also

- [Vendored widget libraries](vendored-widget-libraries.md) — full library reference, font paths, widget CSP
- [Architecture](architecture.md) — widget pane and dashboard widget surfaces
- [Tools and skills](tools-and-skills.md) — skill discovery and `/skill:` commands
