# Project agent memory

This file is the project's committed home for project-intrinsic agent knowledge: build, test, release, architecture, and sharp-edge notes that should travel with the code.

- Add durable project-specific notes here as they are discovered through real work.

## Implementation conventions

- One copy of each component, helper, constant and validator, across all apps. Before writing one, grep `packages/ui`, `packages/shared` and the other apps for what it does, not only its name, and check the installed libraries. At the second use, move it in the same PR: components and hooks to `packages/ui`, helpers, constants and rules to `packages/shared`, both without feature or app names, and point every use at it. Code with one use stays in its feature folder.
- Build screens only from the components in `packages/ui/src/components`, headings, boxes, notes and empty states included. Make your own only when the interface demands something the library cannot do, and put it in the library if another screen could use it.
- Every library component works on phones: at 320 and 390 px nothing scrolls sideways or is cut off on either side, touch targets are at least 44 px and inputs use 16 px text. Fix a phone problem in the component, not on the page.
- Forms use the fields in `packages/ui/src/components/form-fields.tsx`: `TextField`, `SelectField` and the others, and `LabeledField` around any other control. Values edited in place use `inline-fields.tsx`, `field-editor.tsx` and `detail-row.tsx` beside it.
- Use the supported APIs of installed libraries: Zod for validation, TanStack React Form for frontend form state, and date-fns with explicit timezone support for calendar calculations. Date and semester helpers live in `packages/shared/time`.
- Use bounded queries and batches as data grows. Prefer small, clear modules over speculative abstractions.
- Backend functions import `query`, `mutation` and ctx types from `convex/functions.ts`, which hides deleted rows. Delete with `softDelete()` plus a rule in `convex/deletions/registry.ts` so the user can undo it; `deletions/guard.test.ts` lists the hard deletes that are allowed.
- Verify behavior through executable tests, including relevant edge cases and integration boundaries, before pushing changes.

## Naming

Existing names in the repo are not a model, because some of them break these rules.

- A value, type or component is a domain noun (`teamLeader`, `CaseHeader`). A function is a verb plus object (`buildLoginUrl`, `getLastDay`). A boolean starts with is, has or can.
- No name reads as a sentence, a clause or a cut-off phrase. Leave out articles, pronouns and subject plus verb: `teamLeader`, not `theLeaderOf`, and `ownPreference`, not `theirOwnPreference`. Five words at most.
- End on a noun. No name ends in of, and no function ends in another preposition: `getFolder`, not `folderOf`, and `createTheme`, not `themeFor`. Lookup maps (`budgetBySemester`), timestamps (`closedAt`) and idioms (`signIn`, `groupBy`) are fine.
- Write names in English. Norwegian domain nouns stay, such as `prikk`.

## Checks

An override in `biome.json` replaces a rule's options instead of adding to them.

## Colors and text sizes

The apps and packages only use color tokens from `packages/ui/src/styles/globals.css` or the app's own `globals.css`, never fixed palette classes such as `bg-zinc-100`. Text sizes come from the Tailwind scale and `text-caption`, never `text-[13px]`. `apps/bifrost/src/app/contrast.test.ts` fails on either in any app or package, or on an unreadable Bifrost or shared class list. Fix the class instead of adding an exception, and put the text color in the same class list as a colored background.

## Dependency updates

External dependencies used by multiple workspace packages share exact versions in the catalog in `pnpm-workspace.yaml`. Use `"catalog:"` in their dependency and peer declarations; update the catalog and regenerate `pnpm-lock.yaml` together. React overrides also reference the catalog. Dependabot supports catalogs; keep coupled React, Tiptap and Vitest updates grouped for both version and security updates.

## Copy conventions

Norwegian copy never contains an em-dash. Use a comma, a colon or a full stop. Biome does not check `packages/ui`: follow the rules in `biome.json` by hand there.

Student-facing copy lives with the feature that owns it. For the Hugin event feedback form the questions are data: default fields in `packages/shared/feedback/default-fields.ts` and validation rules and messages in `packages/shared/feedback/validation.ts`, rendered by `apps/hugin/src/components/feedback/`; edit there rather than inline in components.

## Maintaining this file

Keep this file for knowledge useful to almost every future agent session in this project.
Do not repeat what the codebase already shows; point to the authoritative file or command instead.
Prefer rewriting or pruning existing entries over appending new ones.
When updating this file, preserve this bar for all agents and keep entries concise.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
