# Maylis Finance UI/UX changelog

## Design direction

A calm personal finance space for students and young professionals: warm white, forest green, sage, restrained lavender/sand account accents, generous spacing and clearly ranked financial numbers. A new M monogram and compact Maylis Finance wordmark replace a generic dashboard feel. The Auth story uses CSS/vector wallet cards, with no invented balances or decorative cryptocurrency motifs. System typography avoids third-party font requests. Movement is subtle, and reduced-motion preferences are honored.

## Information architecture

The four primary destinations are **Overview, Accounts, Activity, Settings**. Desktop uses a persistent sidebar; mobile uses a bottom bar with a central **Add** action. A skip link, named navigation landmarks and current-page markers support keyboard/screen-reader navigation. Budget remains a clearly deferred route and is removed from the primary navigation. Access pending/paused, profile recovery and onboarding appear before the finance workspace.

## Dashboard

- A high-emphasis wealth card shows current money across every owned account, including archived balances, and an explicit Jakarta as-of date.
- A separate period card explains change; new openings and corrections are identified separately from earned income/costs.
- Four cards separate income, spending, recorded interest and actual fees. Transfer principal is never drawn as earnings or spending.
- Real period spending powers the daily bars and category mix. The latter shows the top five categories; detailed activity remains searchable by category. Charts have empty states and accessible summary labels.
- Account previews, recent activity and quick entry sit beside an independently calculated starting/ending reconciliation. A disagreement is an error message, not a success badge.
- Expandable details retain recorded interest by account, fee components and internal cash movement totals. Filters include named periods and an explicit date range.

## Entry and account UX

Entry starts with three clear choices: Income, Expense and Transfer. Interest and bank fees are secondary options. Account choices include current balance, or masked amounts when privacy is on. Categories are scoped to entry type; custom category creation is optional and collapsed until needed. Amounts use raw decimal entry with immediate validation; unsupported signs/separators remain visible and invalid. Fee, booked date, note and a financial-effect preview make the saved effect explicit.

Save operations show a busy state, disable repeated submissions, retain retry identity and wait for refresh before success feedback. Database rejection text uses curated actionable messages; raw server failures are not exposed. A saved write with refresh failure is distinguished from a failed write.

Account cards show active and archived groups. Archive/restore preserve wealth. Destructive deletion explains that only unused accounts qualify and their opening contribution is removed. History-bearing opening values/type are read-only; a dedicated dated correction flow requires a reason and explains permanence. Account detail shows an explicit warning for inferred legacy opening dates.

## Completed journeys

- Branded login, registration, reset request and expired-link recovery, with inline errors and loading guards.
- First-account onboarding that actually creates the account and completes the profile only after success.
- Honest pending/paused access: team verification, refresh, copyable account reference and receipt/seller contact, plus a configurable support email. Registration does not claim activation.
- Activity search and filters query the complete dataset on the server, with cursor load-more behavior.
- Settings supports profile editing, password reset, display privacy, membership status and clear currency/timezone/manual-tracking information.
- Loading skeletons, distinct read errors with retry, and working empty-state actions replace unexplained blanks and fake zero balances.

## Mobile

Browser tests cover **320, 375, 390 and 430px** dashboards and entry dialogs, plus accounts/activity/settings at 320 and 390px. Bottom navigation targets are at least 44px high. Forms use 16px base input text and decimal keyboards; date inputs have bounded widths. Dialogs use the viewport height, scroll internally and retain reachable actions. At 320px the financial metric cards stack so long amounts stay readable. Layout checks assert no horizontal document or entry-dialog overflow for the tested fixtures.

These are Chromium viewport checks, not proof of every physical iOS/Android keyboard or browser. Device testing and Safari/Firefox remain release gates. Mobile screenshots are actual viewport captures; other screenshots show complete rendered screens. All fixture data is synthetic and lives exclusively in tests.

## Accessibility and privacy

Semantic labels, visible focus rings, named navigation, keyboard controls, Radix focus trapping, Escape handling and focus restoration are included. A browser test tabs inside a dialog and confirms focus returns to Add entry after Escape. Dialog close controls are 44px square. Loading/error/status text is available to assistive technology. Reduced motion is respected; live notification feedback is preserved.

Hide amounts consistently masks displayed money, notes and charts in overview, accounts, activity and details. Account/edit inputs deliberately remain visible and say so. The preference is per member on the browser; no financial records are stored by this setting. It is explicitly a display feature, not encryption, authorization or protection from browser developer tools.

A full assistive-technology/contrast audit is still a staging gate; the checked keyboard and mobile cases are documented evidence, not a blanket WCAG certification.
