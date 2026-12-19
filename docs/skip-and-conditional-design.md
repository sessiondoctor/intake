# Skip and conditional questions: design

Phase: build. Branch feature/skip-and-conditional.

## Requirements
1. A question that only applies after an earlier answer is hidden until that answer says so.
2. Every question except business_name has "Skip, this does not apply". A skipped question drops its rule; no default is applied.

## Data model
- Question gets an optional field showIf: { question, includes } or { question, equals }.
  - includes: the earlier answer is a list (multi) and holds the value.
  - equals: the earlier answer is a single value (choice, scenario) and is that value.
  - The earlier question must come before the gated one in the pack (a test checks this).
- Skipped state: a list of question ids, stored beside answers. It is not an answer and not a default.
- Three states per question:
  - hidden: showIf is not met, or the question it depends on is hidden or skipped.
  - skipped: the owner chose skip. Still part of the flow so the owner can undo it.
  - answered or unanswered: as today. A blank shown number question still uses its default (10 percent, and so on).
- Hidden answers are kept in storage and in memory. They are ignored (never deleted), so a changed mind restores them.

## Pure functions
- src/logic/visibility.ts
  - conditionMet(showIf, activeAnswers)
  - visibleQuestions(questions, answers, skipped): questions not hidden, in order
  - activeAnswers(questions, answers, skipped): answers minus every hidden or skipped question
  - omittedIds(questions, answers, skipped): hidden plus skipped ids
  - settleStep(visible, questions, step): nearest visible index for a saved step
  - nextStep, prevStep: neighbours among visible questions
  - skippedSummary: the skipped questions the review screen lists (hidden ones are not listed)
- src/logic/saved.ts: parseSaved(raw, questions): old shape { answers, step } loads unchanged (skipped is empty); the new shape adds skipped. Junk gives empty state. No migration, nothing lost.
- src/logic/rules.ts: withoutRules(rules, ids) removes rules by id.
- src/packs/ruleMap.ts: for each pack, the rule ids a question feeds. A skipped or hidden question drops these rules.
- src/packs/compile.ts: compileFor(pack, answers, skipped) and profileFor(pack, answers, skipped). Packs themselves stay unchanged apart from showIf.

## Why a rule map
The packs compile rules from answers. An absent answer often means a default rule (a number defaults to 10; many "never" questions add a rule unless the answer says ok). Removing the answer is therefore not enough: the default would return. The map names the rules each question feeds, and they are removed after compile. A blank shown number question is not omitted, so its default still applies.
Tests pin the map against the real packs: every question whose answer changes a rule must be listed, and every listed rule must exist.

## Navigation, progress, review
- Interview works on visibleQuestions: "Question n of m", the progress bar, Back and Next all use that list. step stays an index into the full question list, so saved progress keeps its meaning.
- Landing "Continue" shows when there are answers or skipped questions.
- Review (Results) lists skipped questions: "Skipped: this rule is not applied". Hidden questions are not listed.
- Handoff: Exit sends the rules and profile from compileFor and profileFor, so a skipped or hidden rule is simply absent.

## Required
Only business_name (the profile name is required by the control plane and the handoff). Nothing else is required for a valid workspace.

## Control plane (read only check)
sessiondoctor-api src/packs.ts mapRules only maps rules that are present and confirmed or adjusted. An omitted rule gives no facts rule and no default; no error. onboard.ts accepts any list of up to 100 rules, including none.

## Storage
Same key (storeKey(pack)). Shape { answers, step, skipped? }. Old saved progress loads unchanged.
