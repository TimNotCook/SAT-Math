# IP / Trade Dress Risk Register

Internal record of the three items flagged as A23 / A24 / A25: what was changed,
what was deliberately **not** changed, and the questions that need a lawyer.

Not legal advice. This file exists so that counsel gets facts, diffs and dates
instead of a verbal description.

Last reviewed: 2026-12-23.

---

## A24 — Verbatim copy of another product's on-screen directions (handled)

**What it was.** `app-ui.js` held a `DIRECTIONS` array reproducing, word for
word, the math-module instructions shown in a commercial test app, plus an
EXAMPLES table of accepted/rejected answer formats. Two source comments said so
in writing ("exact English copy", "exact formulas and stated facts from …").
Those comment lines were the worst part of the exposure: they turned an
arguable similarity into an admission.

**What has been done.**

| Item | Before | After |
| --- | --- | --- |
| `DIRECTIONS` sentences | verbatim transcript | rewritten sentence by sentence (2026-12-13); every rule kept — calculator allowed, formula sheet open, one right choice per MCQ, 5/6-character entry limit, truncate or round at the last slot, mixed number → improper fraction, no `%` / `,` / `$` |
| EXAMPLES table headers | `Answer / Acceptable ways to enter answer / Unacceptable: will NOT receive credit` | `Value / Entries accepted / Entries rejected` (2026-12-23) |
| source comments | "exact formulas and stated facts from …", "… 1:1 shell … reshapes the DOM into the … question screen" | neutral descriptions (2026-12-23) |
| quiz-page directions (`exam.js`) | close paraphrase of the same text | independently worded |
| `exam-core.js` constants header | "OFFICIAL PARAMETERS — \<publisher\>, Digital SAT Suite Test Specifications" | "TEST PARAMETERS — the publicly documented digital math format" |

**Deliberately not done: rewriting git history.** The old text still exists in
past commits and in already-deployed build artifacts. Purging it would need
`filter-repo` plus a force-push that breaks every fork, every open PR and the
Pages deployment trail — and it would destroy the clearest evidence that the
copy was removed promptly once identified. Keeping the remediation commit in
history is the better position. Counsel should confirm.

---

## A23 — Question bank reproduces real test items (open, highest exposure)

`data/questions.js` (and the built `data/bank/*` shards) store `stem` fields
that are verbatim published test questions, each with a `source` field naming
where it came from (`讲义 p9 #5`, `练习册 p5 #5`, …). This is by far the largest
volume of third-party expression on the site: dozens of items per unit, each a
complete protected work.

`about.html` / `terms.html` already state that questions are compiled from
public prep materials, remain the property of their rights holders, that the
site claims no copyright in them, and give a takedown route (GitHub private
advisory). Those statements reduce the "knowing infringement" picture but do
**not** make the copying authorized.

Nothing was changed here in this pass: replacing the bank is a content project,
not a patch, and silently rewriting stems would break answers, hints and
grading. This is a decision for counsel plus a product call.

**Options, cheapest first**

1. Keep as is, rely on the existing disclaimer + takedown route + no
   "official / 真题" marketing language. Risk stays, but the record is honest.
2. Stop shipping stems in the public repo: build the bank from a private source
   and publish only built artifacts, so the raw corpus is not browsable.
3. Replace high-risk batches (recent, clearly identifiable items) with
   originally written questions on the same skill; keep older/generic ones.
4. Full replacement with original items. Correct but expensive.

---

## A25 — Trade dress / branding (partly handled)

Contributing factors found and their status:

- `app-ui.js` embedded `https://www.desmos.com/testing/collegeboard/graphing`
  — the vendor's **exam-only** build, licensed to testing organizations.
  Embedding it from a third-party site breaches the vendor's terms regardless
  of copyright. **Changed (2026-12-23)** to the public
  `https://www.desmos.com/calculator` and `https://www.desmos.com/scientific`;
  the offline fallback pad is unchanged.
- Comments describing the UI as a "1:1 shell" of another product's screen —
  **neutralised (2026-12-23)**.
- Layout cues (header + tool row + clock + answer card) that follow timed-test
  conventions. Layout conventions themselves are largely functional, which is
  why this is the weakest of the three claims — but combined with branding it
  raises a confusion argument.

Existing safeguards in the repo: `about.html`, `404.html`, `exam.html`
(`.mock-legal`), `terms.html` §2, `README.md` all disclaim affiliation and
endorsement; `terms.html` states "SAT" is used only to describe the exam type;
`AGENTS.md` forbids calling content "真题" or "官方".

---

## Regression guard

`test/legal-hygiene.test.js` now fails the build if any of the following comes
back: the exam-only Desmos path (`desmos.com/testing/`), the verbatim EXAMPLES
table headers, or an admission-style comment ("exact copy", "exact formulas",
"1:1 shell") in shipped sources.

---

## The three questions worth paying for

1. **A24 after remediation.** Verbatim copy of a competitor's in-app
   instructions, source comments admitting it, live for months on a public
   site, removed on 2026-12-13 / 2026-12-23. What is the realistic
   statutory-damages exposure under 17 U.S.C. §504(c), and does leaving the old
   text in git history (rather than force-pushing it away) hurt or help?
2. **A23 question bank.** Reproducing published test items verbatim, stored in
   a public GitHub repo with per-item source citations. Does the public repo
   change the analysis (distribution, DMCA §512 safe harbour, willful-ness)?
   Is a proactive takedown of a batch advisable, or does that itself constitute
   an admission? What is the minimum viable remediation a court would treat as
   good faith?
3. **A25 trade dress.** Functional layout vs protectable trade dress for a
   timed-test screen; where the line sits for "SAT Math" as a product name
   under nominative fair use; and whether the current disclaimer placement
   (footer + about + terms) is prominent enough, or needs a visible banner on
   the practice/test pages.

---

## Takedown route (already live)

Rights holders can file through
`https://github.com/TimNotCook/SAT-Math/security/advisories/new` (private) or
the issue tracker; `terms.html` promises removal after verification. Keep that
promise fast — a prompt removal is the single most valuable fact if this ever
gets tested.
