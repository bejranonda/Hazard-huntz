# Lessons learned

What building v1.0.0 taught us, recorded so that the next person or AI assistant doesn't learn it twice. The work was the research, the build and the move to this repository, all done on 6 Oct 2026. Each lesson gives:

- what happened
- what to do from now on
- where the rule is enforced or written down

These are the lessons. The rules themselves live in [GUIDELINES.md](GUIDELINES.md), the open problems in [KNOWN_ISSUES.md](KNOWN_ISSUES.md), and the planned work in [ROADMAP.md](ROADMAP.md). When you learn something new, add it here in the same format.

**Contents:**

- [A. Product and audience](#a-product-and-audience)
- [B. Safety content and research](#b-safety-content-and-research)
- [C. Engineering and platform](#c-engineering-and-platform)
- [D. Testing and verification](#d-testing-and-verification)
- [E. Process, documentation and git](#e-process-documentation-and-git)
- [F. Working in an AI sandbox](#f-working-in-an-ai-sandbox)

---

## A. Product and audience

**A1. Design for the people who forward, not only the people who play.**

- *What happened:* The research showed that older relatives mostly forward bright greeting-style pictures (about 04:00–06:30 and before bed). Many of them will never open a game.
- *Do this:* make every shareable object useful on its own: big text, the help numbers, and no need to tap the link. The 1080×1920 checklists and the result card are designed this way.
- *Encoded in:* `cards.js`, `checklists.json`, [04-launch-kit.md](04-launch-kit.md), [KNOWLEDGE §14](KNOWLEDGE.md#14-audience-and-virality-research).

**A2. Comparison needs a shared puzzle.**

- *What happened:* Wordle spread because everyone got the same puzzle and could share a spoiler-free grid.
- *Do this:* keep the daily house identical for everyone (seeded by the Bangkok date). Challenge links rebuild the exact house; never randomise per player.
- *Encoded in:* `rng.js`, `house.js`, `util.js → bangkokDateKey`, unit tests.

**A3. Shame stops sharing.**

- *What happened:* a share is self-presentation. A low score with a mocking title doesn't get forwarded.
- *Do this:* make rank titles flattering at every level, call mistakes "learned" (orange !) rather than "failed", and give gentle feedback that explains the risk.
- *Encoded in:* `strings.json → rankPrepare/rankReturn`, `round.js` statuses, [GUIDELINES §3](GUIDELINES.md#3-thai-and-english-copy-and-tone).

**A4. Humour about the situation spreads; suffering as content backfires.**

- *What happened:* during the Sep 2026 floods, coping humour spread fastest. AI-generated flood images and mockery of victims or rescuers drew backlash, and politics was heated.
- *Do this:* aim the humour at mud, the rope that isn't a snake, and the gecko. Use no real or AI disaster images and no politics.
- *Encoded in:* [GUIDELINES §1](GUIDELINES.md#1-non-negotiables) and [§3](GUIDELINES.md#3-thai-and-english-copy-and-tone).

**A5. Corrections must be public.**

- *What happened:* a weather page lost trust by quietly editing a forecast.
- *Do this:* any change to safety advice gets an "UPDATE:" post. Sources are dated and shown in the game.
- *Encoded in:* [GUIDELINES §2.4](GUIDELINES.md#24-changing-advice-that-is-already-public).

## B. Safety content and research

**B1. Agency websites often refuse automated access.**

- *What happened:* disaster.go.th, anamai.moph.go.th, mea.or.th, bangkok.go.th, doeb.go.th and dpt.go.th all blocked automated checks.
- *Do this:* use the agency's statement as republished by กรมประชาสัมพันธ์, or a news report quoting the agency directly. Record which one in `sources.json → kind`, and leave the final check on the agency's own page to a person.
- *Encoded in:* `sources.json`, [KNOWN_ISSUES #9](KNOWN_ISSUES.md#9-agency-websites-blocked-automated-checks).

**B2. When sources disagree on a number, the number stays out.**

- *What happened:* sources gave different figures for sandbag fill (½ vs ⅓), bleach dilution, boiling time and soaked mattresses.
- *Do this:* never pick one figure. Leave it out of the game and write the conflict under *Flags* in [01-safety-content.md](01-safety-content.md).
- *Encoded in:* [GUIDELINES §2.2](GUIDELINES.md#22-numbers).

**B3. Check every hotline on its own.**

- *What happened:* 192 looked wrong (use 1784), and 199 was cited only by news reports. 1555 was verified through PRD, and 1323 (mental health) was added.
- *Do this:* re-check every number each season.
- *Encoded in:* `helplines.json` (with sources), and the build checks the number format.

**B4. Grade certainty instead of hiding it.**

- *What happened:* 9 items were official at their core but had one inferred or dated detail.
- *Do this:* mark them `partial` with a `verifyNote`, and treat the review as a launch task. Never ship `unverified`.
- *Encoded in:* the build's validation, [KNOWN_ISSUES #8](KNOWN_ISSUES.md#8-21-safety-items-are-only-partially-verified).

**B5. One source of truth for the game and the review table.**

- *What happened:* reviewers read the table, and players read the game.
- *Do this:* generate the table from `items.json` (`npm run docs`), so a correction can't drift between the two.
- *Encoded in:* `tools/build.mjs --docs`.

**B6. Guardrails beat completeness.**

- *What happened:* some sources cover electric-shock rescue steps and safe wading depths.
- *Do this:* keep them out anyway. The first shows an injured person, and the second is too close to drowning.
- *Encoded in:* [GUIDELINES §2.3](GUIDELINES.md#23-wrong-answers-and-feedback).

## C. Engineering and platform

**C1. The free plan's limits decide the architecture.**

- *What happened:* the brief asked for preview images drawn by a Pages Function. On the free plan that would get 10 ms of CPU per request and 100,000 requests a day, so a viral link would fail.
- *Do this:*
  - build static-first
  - keep Functions on `/api/*` only
  - pre-render the small, fixed set of previews (50 images: 25 Thai and 25 English)
- *Encoded in:* `_routes.json`, `tools/build.mjs`, [03-deploy.md](03-deploy.md#why-the-link-preview-images-are-pre-rendered).

**C2. In-app browsers are the main place people play.**

- *What happened:* each platform lacks something different:
  - Android WebView (LINE and Facebook on Android) has no `navigator.share`
  - iOS WKWebView (every iOS in-app browser) runs no service worker
  - downloads fail in most in-app browsers
  - `blob:` image URLs failed there
- *Do this:* design the fallback first:
  - our own share sheet
  - an image to press and hold, using a `data:` URL
  - LINE's `openExternalBrowser=1`
  - the game still works online when offline support is unavailable
- *Encoded in:* `share.js`, `util.js → inAppBrowser`, smoke checks with LINE and Facebook user agents.

**C3. Thai text needs its own handling.**

- *What happened:* Thai has no spaces between words, so wrapping on spaces breaks lines badly. Drawing an SVG `<img>` onto a canvas can taint it in some browsers and renders fonts and `use` badly.
- *Do this:*
  - wrap lines with `Intl.Segmenter('th')`
  - draw cards with the small `svgdraw.js` renderer
  - self-host Kanit subsets with the OFL file
- *Encoded in:* `cards.js`, `svgdraw.js`, `public/fonts/`.

**C4. A seeded house depends on the content.**

- *What happened:* the house comes from the seed and the current content. Adding, removing or disabling an item, or moving a slot, reshuffles today's house and breaks old challenge links.
- *Do this:* ship structural edits around midnight Bangkok time, and bump `houseVersion` only at the seasonal relaunch.
- *Encoded in:* [KNOWN_ISSUES #24](KNOWN_ISSUES.md#24-some-content-edits-reshuffle-todays-house-and-old-challenge-links), [GUIDELINES §2.4](GUIDELINES.md#24-changing-advice-that-is-already-public).

**C5. Game rules must match what the player sees.**

- *What happened:* the first flood rule used the bottom edge of each item. In the perspective art that felt wrong.
- *Do this:* an item floods when the drawn waterline reaches the sprite's centre. "Floor wet" is a separate threshold (`floorWetY`).
- *Encoded in:* `round.js`, unit tests.

**C6. Paint order is document order.**

- *What happened:* the lamp was drawn behind the wall, and the ground covered the steps. One class name with two meanings turned the whole result screen blue.
- *Do this:* after any art or CSS change, look at a screenshot. Give each class name one meaning only.
- *Encoded in:* [GUIDELINES §8](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit) (rules 4 and 7).

## D. Testing and verification

**D1. Measure the whole requirement, not the part you were thinking of.**

- *What happened:* the 44 px rule was tested only for items in the art, and they passed. At handoff, measuring *every* control found four problems:
  - the HUD and tabs at 40 px on short screens
  - "ทำไม?" at 35×40 px
  - source links 21–38 px tall
  - screenshot names that didn't match the docs
- *Do this:* turn each numeric requirement into an automated measurement of everything it covers.
- *Encoded in:* `tests/smoke.mjs → smallControls`, [APPROACH §7](APPROACH_AND_METHOD.md#7-measuring-instead-of-assuming).

**D2. Look at the screenshots.**

- *What happened:* several bugs were only visible in screenshots: the lamp behind the wall, the speech bubble covering items, the blue result screen, and a date overlapping the card's pill.
- *Do this:* refresh the screenshots with `npm run smoke -- --screens docs/screens` and actually look at them.
- *Encoded in:* [GUIDELINES §6](GUIDELINES.md#6-testing).

**D3. Headless browsers are not real phones.**

- *What happened:* user-agent tests in headless Chromium caught the logic of the fallbacks. They can't show real share sheets, long-press menus, link previews, notches or iOS audio.
- *Do this:* keep the real-phone matrix as a launch blocker until someone has run it.
- *Encoded in:* [06-test-checklist.md](06-test-checklist.md), [KNOWN_ISSUES #3](KNOWN_ISSUES.md#3-not-yet-tested-on-real-phones-or-real-in-app-browsers).

**D4. Measure numbers; don't guess them.**

- *What happened:* measuring found that 32% of houses have overlapping tap areas (worst case 45%), that phones 320 px wide get 38–43 px tap areas, and when each item floods.
- *Do this:* write a short probe and record the numbers in the docs. Turn a probe you'll reuse into a tool.
- *Encoded in:* `tools/probe.mjs` (`npm run probe`).

**D5. Check every claim in the docs against the code or a source while writing it.**

- *What happened:* first drafts of the handoff docs had errors that were fixed only by reading the code and data: what a unit test covered, the safety summaries for cans and tap water, and the Playwright version.
- *Do this:* treat a doc sentence like code. Open the file it describes before writing it.
- *Encoded in:* [GUIDELINES §8](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit) (rule 18).

**D6. Check a fresh clone before you push.**

- *What happened:* the build rewrites tracked files, and code can depend on untracked ones.
- *Do this:* in a fresh clone, `node tools/build.mjs` must leave `git status` clean, and the tests must pass.
- *Encoded in:* [GUIDELINES §7](GUIDELINES.md#7-git-and-releases).

**D7. `min-height` does nothing on an inline link.**

- *What happened:* the new `/learn` footer link reused the `.link` class (`min-height: 44px`) but measured 41 px. An `<a>` is inline, and the existing `.link` elements were all buttons.
- *Do this:* give link-styled anchors `display: inline-block`, and let the smoke test measure them.
- *Encoded in:* `public/css/app.css → a.link`, `tests/smoke.mjs → smallControls`.

**D8. Desktop browsers have Web Share too.**

- *What happened:* desktop Chrome on Windows has `navigator.share`, so the smoke test's Share tap opened the OS dialog and the in-page sheet never appeared. The cloud Chromium has no Web Share, so the problem never showed there.
- *Do this:* before calling a test failure a regression, run the same test on untouched `HEAD`. Remove platform APIs that change the code path the test asserts on.
- *Encoded in:* `tests/smoke.mjs → newPage()`.

## E. Process, documentation and git

**E1. Describe an action only after it has succeeded.**

- *What happened:* HANDOFF.md said the old branch "was reset to master" before the reset ran. The reset was then blocked, and a follow-up commit (`62346c1`) had to correct the docs.
- *Do this:* act, verify (for example with `git ls-remote` or the GitHub API), and only then write it down.
- *Encoded in:* [GUIDELINES §8](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit) (rule 16).

**E2. Prefer additive git operations; rewrite history only when the owner asks.**

- *What happened:* cleaning the game out of `carrier-vector-1988` took three attempts.
  1. Resetting the branch and force-pushing was denied by the permission system.
  2. A normal commit that deleted the folder (`8c08c06`) removed the files, but the branch was still "3 commits ahead of master", and GitHub kept offering "Compare & pull request".
  3. The owner asked again explicitly. Deleting the branch was refused by the session's git proxy (the remote hung up). A `--force-with-lease` push that pointed the branch at `master` (`7a9c196`) worked.
- *Do this:*
  - Use removal commits and reverts by default.
  - Rewrite history only on the owner's explicit request, with `--force-with-lease=<branch>:<expected sha>`, and check the result with `git ls-remote`.
  - In the sandbox, branch deletion goes through the GitHub web UI, done by the owner.
  - "Clean up" to an owner means GitHub no longer shows the branch as ahead, not just that the files are gone.
- *Encoded in:* [GUIDELINES §7](GUIDELINES.md#7-git-and-releases), [AGENTS.md §7](../AGENTS.md#7-environment-notes).

**E3. Moving code between repositories can keep its history.**

- *What happened:* the game moved from `carrier-vector-1988/baanrodmai/` to this repository's root, keeping its two commits.
- *Do this:* re-root the commits with `git commit-tree`, keeping the authors, dates and messages. Then add the changes on top.
- *Encoded in:* [APPROACH §12](APPROACH_AND_METHOD.md#12-moving-the-project-between-repositories).

**E4. Anchors break silently.**

- *What happened:* the docs cross-link about 190 places, many to headings, and renaming a heading breaks links without any error.
- *Do this:* run `npm run check:docs` after every doc edit.
- *Encoded in:* `tools/check-docs.mjs`, [GUIDELINES §8](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit) (rule 19).

**E5. Keep one place per kind of fact.**

| Kind | Place |
|---|---|
| Rules | [GUIDELINES.md](GUIDELINES.md) |
| Numbers and facts | [KNOWLEDGE.md](KNOWLEDGE.md) |
| Problems | [KNOWN_ISSUES.md](KNOWN_ISSUES.md) |
| Planned work | [ROADMAP.md](ROADMAP.md) |
| Current state | [HANDOFF.md](../HANDOFF.md) |
| History | [CHANGELOG.md](../CHANGELOG.md) |
| Lessons | this file |

- *Do this:* link to a fact rather than copying it, and update every affected file in the same commit.
- *Encoded in:* [AGENTS.md §4](../AGENTS.md#4-definition-of-done).

**E6. State assumptions instead of asking many questions.**

- *What happened:* the brief allowed up to three questions. None were needed. The two values only the owner knows became placeholders (`[DOMAIN]`, `[FORECAST_APP_URL]`), and every other choice was written down.
- *Do this:* the same, and keep the placeholders until the owner provides the values.
- *Encoded in:* [AGENTS.md §6](../AGENTS.md#6-how-the-owner-works).

**E7. Deviate from the spec in the open.**

- *What happened:* pre-rendering the previews instead of drawing them in a Function was a deliberate change from the brief.
- *Do this:* name any deviation, say why, and say where the reasoning is documented.
- *Encoded in:* [03-deploy.md](03-deploy.md#why-the-link-preview-images-are-pre-rendered), [APPROACH §6](APPROACH_AND_METHOD.md#6-designing-for-sharing).

**E16. A pointer you give the owner is a claim: open it before you write it.**

- *What happened:* the v1.22.1 report told the owner that row 91 of the phone checklist (arriving from ภัยรอบบ้าน) "is one of the phone checks in docs/11". docs/11's ten checks did not include it; the doc pass four days later found it.
- *Do this:* before writing "it's in X" or "see X", open X and find the line; name the row or quote it. If it isn't there, add it or say so.
- *Encoded in:* docs/11 check 7 (the 📍 link to riskaround.com); [APPROACH §55](APPROACH_AND_METHOD.md#55-a-doc-pass-after-a-release-v1221-19-dec-2026).

## F. Working in an AI sandbox

**F1. Point the tests at the installed Chromium.**

- *What happened:* `playwright-core` is locked at 1.63.0, which expects Chromium build 1243. The cloud image ships Chromium 141 at `/opt/pw-browsers/chromium`.
- *Do this:* run `CHROME_PATH=/opt/pw-browsers/chromium npm run smoke`. Don't download browsers there.
- *Encoded in:* [AGENTS.md §7](../AGENTS.md#7-environment-notes), [KNOWN_ISSUES #29](KNOWN_ISSUES.md#29-rendering-images-needs-a-matching-chromium).

**F2. Get assets from npm when GitHub downloads are blocked.**

- *What happened:* downloading the Kanit font from GitHub's raw file host was blocked, while the npm registry worked.
- *Do this:* use `npm pack @fontsource/kanit` and copy the Thai and Latin WOFF2 subsets.
- *Encoded in:* `public/fonts/` and its `OFL-Kanit.txt`.

**F3. Budget the web searches.**

- *What happened:* the shared search budget ran out partway through the research.
- *Do this:* plan the searches, run independent research in parallel (for example, by agency, platform and audience), confirm by fetching primary pages, and mark the rest **[unverified]**.
- *Encoded in:* [APPROACH §4](APPROACH_AND_METHOD.md#4-verifying-safety-facts).

**F4. Never work around a permission denial.**

- *What happened:* the sandbox denied reading the proxy's status page, and at first denied rewriting git history.
- *Do this:*
  - Take a safer route that is a different action, such as another source or an additive commit.
  - Otherwise stop and tell the owner what is needed.
  - Retry the denied action only after the owner explicitly asks for that outcome (see E2).
- *Encoded in:* [CLAUDE.md](../CLAUDE.md), [AGENTS.md §7](../AGENTS.md#7-environment-notes).

**F6. Cloudflare Pages must be able to see the repository.**

- *What happened:* creating the Git-connected Pages project through the API failed with code 8000012 ("linked to a repository that no longer exists") while the repository was private and the Cloudflare GitHub app could not see it. It worked once the owner made the repository public. Before that, the API token also lacked **Cloudflare Pages → Edit**.
- *Do this:* check the token with `wrangler pages project list` first. If creating the project fails with 8000012, ask the owner to give the Cloudflare GitHub app access to the repository. Don't fall back to direct upload, because a project can't switch between the two later.
- *Also:* the first deploy failed at the Function step with "You need to enable Analytics Engine" (the static files had uploaded fine). Creating the dataset `baanrodmai_events` with binding `EVENTS` in Workers → Analytics Engine fixed it. Right after the first successful deploy the domain still answered 522 for under a minute; retest before debugging.
- *Encoded in:* [03-deploy.md](03-deploy.md#the-live-setup).

**F7. On the owner's Windows machine the token lives in `.env`.**

- *What happened:* wrangler read `CLOUDFLARE_API_TOKEN` from `.env` by itself, but plain `curl` calls had no token and failed with "Invalid format for Authorization header".
- *Do this:* load it with `set -a; . ./.env; set +a` in the same shell command, and never print it. `.env` is git-ignored.
- *Encoded in:* this lesson.

**F6b. A green push is not a live site.**

- *What happened:* v1.1.0 was pushed with green CI, but the live site still served an old build because Cloudflare couldn't see the repository, until the owner granted access.
- *Do this:* after every push, check the live site for something that changed (here the version chip), not only the CI result.
- *Encoded in:* [AGENTS.md §1](../AGENTS.md#1-the-project-in-brief), [HANDOFF.md](../HANDOFF.md).

**C7. Don't let "international" take Thai away from Thai players.**

- *What happened:* a plain browser-language rule would switch many Thai players to English, because many Thais use English phone settings.
- *Do this:* default to Thai if any browser language is Thai **or** the clock is on Bangkok time; use English only otherwise. An explicit `/en/` link, `?lang=` or the toggle always wins.
- *Encoded in:* `content.js → guessLang`, the unit test "international: …", the smoke test's Thai/Bangkok default context.

**F8. Re-rendering images on a different Chromium changes every PNG.**

- *What happened:* rendering the new English previews also re-drew all Thai images with tiny pixel differences, because the sandbox's Chromium differs from the one used before.
- *Do this:* after `npm run images`, restore the images you didn't mean to change (`git checkout -- <paths>`), so commits only carry real changes.
- *Encoded in:* this lesson.

**C8. A language switch must reach every place the brand name is drawn.**

- *What happened:* v1.2.0 translated the page text and previews, but the big title, the result card and the preview images still drew the Thai wordmark; the owner spotted it in English mode.
- *Do this:* when adding a language, search for every hard-coded visible string (HTML, canvas drawing, tools) and check a screenshot of each screen in that language, including the cards and images.
- *Encoded in:* `strings.json → logoA/logoB`, `cards.js → logo`, the smoke check "English start screen shows the English wordmark".

**C9. Test the default path of the new audience, and time the first paint.**

- *What happened:* an English browser opening `/` sees the Thai page for about 0.9 s before the script switches to English and rewrites the address to `/en/`. It was found only by timing the wordmark text after load, not by any functional check.
- *Do this:* when a page changes language after load, measure what is on screen over time. Fix it at the server (redirect or separate HTML), not by hiding content.
- *Fixed in v1.3.1:* an inline script sends visitors from abroad to `/en/` before anything is drawn ([KNOWN_ISSUES F23](KNOWN_ISSUES.md#fixed)). Search bots are excluded, so the Thai page stays indexed.

**C11. Grow the content and the way to find it together.**

- *What happened:* v1.4.0 added three lessons on request (EM balls, diarrhoea, eye infections) and the owner asked to organise the knowledge for a better journey. A flat list of 43 lessons is hard to browse, and a collection that locks health answers would be wrong during a disease warning.
- *Do this:* give every lesson a topic, show progress per topic (fun), and keep every answer one tap away on `/learn` (safety). Put the topic in the news on the start screen, and take it down when the news fades (since v1.6.0 with an end date, so it goes by itself; see C16).
- *Encoded in:* `config.topics`, `config.featuredTopic`, GUIDELINES rules 39–42, smoke checks for the topic book and the featured card.

**C12. A placement can bring back a fixed bug.**

- *What happened:* the EM-ball puddle first went into the unused `drain-out` slot. The overlap probe jumped from 0% to 9% of houses (worst 22%), because that slot sits close to three floor slots. Moving it to `floor-big` brought it back to 0%.
- *Do this:* run `npm run probe` after any new item or slot, not only after slot edits.
- *Encoded in:* the definition of done in AGENTS.md (probe for slot or item changes).

**C10. Passing checks don't mean a screen looks right; look at it as a visitor.**

- *What happened:* in v1.3.0 all 45 smoke checks passed while the combo text ran off the right edge of the room and the challenge-target chip covered the gecko's speech bubble on a 320 px phone. A one-off visitor probe (Thai and English, a perfect round, a challenge win, the smallest phone) and its screenshots found both.
- *Do this:* after UI work, play the new paths as a visitor in both languages and on the smallest phone, and look at every screenshot. Turn what you find into a rule or a check.
- *Encoded in:* [GUIDELINES §8, rules 36–37](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); smoke checks for the target in the gauge and the replay order.

**F5. Ignore the "repository moved" notice.**

- *What happened:* the session's remote URL is lowercase (`hazard-huntz`), while the repository is named `Hazard-huntz`, so every push prints this notice.
- *Do this:* nothing. It is harmless.
- *Encoded in:* [AGENTS.md §7](../AGENTS.md#7-environment-notes).

**C13. Make the second thing generic before adding the third.**

- *What happened:* v1.5.0 added dust and fire to a game written for two flood modes. An inventory found about 30 places that assumed "prepare or return": three would crash on a new mode, several silently fell back to `prepare` (challenge links, cards, rounds), and five route patterns hard-coded `p|r`.
- *Do this:* first refactor to a registry with only the existing modes and prove nothing changed (244 flood houses compared byte for byte, all tests green), then add the new modes as data. Let the build fail on any missing per-mode string, round setting, checklist or start button.
- *Encoded in:* `config.json → modes`, `public/js/modes.js`, the per-mode checks in `tools/build.mjs`, [GUIDELINES §10](GUIDELINES.md#10-adding-a-hazard-mode).

**B7. News articles keep old numbers after the rules change.**

- *What happened:* a 2022 PPTV article quoting the Department of Health gives the PM2.5 colour ranges from before Thailand's 2023 change; a 2026 article uses the new thresholds (37.5 and 75 µg/m³).
- *Do this:* when two sources disagree on a number, teach what they share (the colour order, "red: at-risk groups stay in") and leave the number out. Note the disagreement in the source's `note`.
- *Encoded in:* `doh-mask-2565` note, [GUIDELINES rule 45](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), [KNOWN_ISSUES #46](KNOWN_ISSUES.md#46-dust-and-fire-advice-is-quoted-through-news-reports).

**B8. Some international pages can't be read by a fetch; find the plain-HTML twin.**

- *What happened:* NFPA's fire-safety pages render only with JavaScript, so the fetch returned just a title. The US Fire Administration publishes the same advice as plain HTML with a "last reviewed" date.
- *Do this:* don't cite a page you couldn't read. Look for another official body with the same advice, and record when you read it.
- *Encoded in:* `usfa-cooking-2569`, `usfa-alarm-2569`, [KNOWLEDGE §22.5](KNOWLEDGE.md#225-house-fire-sources-and-what-each-lesson-rests-on).

**C14. An effect that passes every check can still be invisible.**

- *What happened:* the first dust haze (tan at 55% opacity) was applied correctly, as the DOM showed, but on beige walls it looked like nothing had happened. Only the screenshots showed it.
- *Do this:* for any new visual effect, screenshot each room at the start, middle and end, and compare. Give a full-screen tint some texture (here, drifting specks) so it reads as the thing it shows.
- *Encoded in:* [GUIDELINES rule 46](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**C15. Test a deploy over the version people already have.**

- *What happened:* every check passed on a fresh browser, but the owner, whose browser had played v1.4.0, tapped the new dust mode and got the flood house. The service worker refreshed the page and content but kept the old code, and old code met new content. Fresh-profile tests can never see this.
- *Do this:* before a release that changes code and content together, install the previous release in a test browser, switch the server to the new build, and play the new feature on the first visit. Keep code and content on the same caching rule, and give the code a version it can check.
- *Encoded in:* `tools/sw.template.js` (network-first code), `js/version.js` and `refreshStaleApp()` in `main.js`, a smoke check, [GUIDELINES rule 48](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**D9. "It's on the page" is not "it's on the screen".**

- *What happened:* for five versions every smoke check passed while the result's share button, the main goal of the game, sat below the fold on every phone (738 px down on a 664 px LINE screen). The checks asked whether the button existed and was 44 px, never where it was.
- *Do this:* for each step of the funnel, measure the next button's position against the screen height on small and in-app sizes (320 × 460, 360 × 640, 390 × 664), and add a check for the ones that matter.
- *Encoded in:* three smoke checks (share button, LINE in the share sheet, challenge accept), [GUIDELINES rule 49](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), [KNOWLEDGE §23](KNOWLEDGE.md#23-the-visitor-funnel-measured-v152).

**C16. A manual switch needs an end date.**

- *What happened:* in mid-October the rain warning (`rainWarningActive`) and the news topic (`featuredTopic: "health"`) were switched on by hand. Neither had an end. Nobody would have noticed in December: the start screen would still have said "ฝนจะมาอีกระลอก", put the flood mode first and featured diseases after floods, in the middle of the dust season. No check would have caught it: the tests read the same config, and nothing compared the switches with the date.
- *Do this:* give every hand-set switch the last day it should show (`rainWarningUntil`, `featuredTopicUntil`, a Bangkok date, that day included), so a forgotten switch ends by itself. Let the build warn about a switch with no end date or a past one, and print what visitors see today.
- *Encoded in:* `switchOn()` and `recommend()` in `modes.js`, the build's checks and its `start` line, a unit test for the last day and the day after, [GUIDELINES rule 51](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), [KNOWN_ISSUES #44](KNOWN_ISSUES.md#44-the-featured-topic-is-switched-by-hand).

**D10. A test that reads the calendar fails by itself.**

- *What happened:* the smoke test ran on the real date with the live config. It expected the FloodWatch link, which is right only while a flood mode is recommended, and checked whatever `config.featuredTopic` said. Once the rain switch ended or the topic was switched off, it would have failed (and waited 30 s for a missing card) with nothing wrong in the game: only the calendar or the config had moved on. Faking the clock with Playwright's clock API was not an option, because it also fakes the timers and `requestAnimationFrame` that the rounds run on.
- *Do this:* pin the date a test runs on, and take the expected result from the same pure function the game uses, so the test and the game can't disagree about the rules. Shift only `Date` in the page (time keeps running). To check another season, run the test again with another date. Keep real-date problems (an expired switch) in the build, which runs on the real date.
- *Encoded in:* `SMOKE_DATE` and `pinDate()` in `tests/smoke.mjs`, `recommend()` in `modes.js`, [GUIDELINES rule 52](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), [KNOWN_ISSUES #53](KNOWN_ISSUES.md#53-the-smoke-test-runs-on-a-pinned-date).

**C17. What the game never uses doesn't belong in what it loads.**

- *What happened:* the carousel's frame text first went into `strings.json` and its drawing code into `cards.js`, both downloaded by every visitor before the start screen. The build's budget line went from 188 to 191 KB for words and code no player ever uses.
- *Do this:* read the budget line after every change. Put text for posts, tools or pages outside the game in its own file that the game doesn't fetch and the service worker doesn't precache, and put tool-only code in `tools/`.
- *Encoded in:* `public/content/carousel.json` (left out of the precache in `tools/build.mjs`), `tools/carousel-draw.mjs`, [GUIDELINES rule 53](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**B9. A viral infographic is a prompt, not a source.**

- *What happened:* the owner shared a Thai stockpiling infographic that was spreading on social media ("72 hours minimum, aim for 7 days", "eat old stock first", "when the power is out eat fridge → freezer → canned", "a manual can opener"). It named no agency. Checked claim by claim: the 3 days matched Thai agencies (PRD, ปภ., กรมอนามัย); the can opener, the fridge and freezer times and "replace what's expired" were found only at foreign agencies (Ready.gov, the US CDC, Tokyo); the 7 days were Tokyo's alone; and no agency gave the eating order or a 3–6-month check. The generic texts also turned out to say "every tip comes from Thai agencies", which these lessons would have made plainly false.
- *Do this:* keep what an agency backs, flag what only a foreign agency backs (⚠️, with the reason in `verifyNote` and on the carousel image), and drop the rest, however widely it is shared. Where the post's idea is right but has no source (an eating order), teach the sourced fact that leads to it (the fridge is lost at 4 hours, the freezer lasts 48). Then re-read every sentence that describes the game as a whole.
- *Encoded in:* the power-cut lessons and their `verifyNote`s, [KNOWLEDGE §27.2–27.3](KNOWLEDGE.md#273-what-was-left-out-and-why), [GUIDELINES rule 55](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), [KNOWN_ISSUES #55](KNOWN_ISSUES.md#55-the-power-cut-lessons-rest-largely-on-international-guidance).

**D11. A forced click can't see what covers the button.**

- *What happened:* from v1.0 the ‹ room arrow covered part of the item on the fridge: up to 23 % of `p-numbers` and later `f-call`, and 27 % of the new fridge in v1.7.0, at 390 × 760. A player who tapped that part turned the room instead. Every smoke check passed in every release from v1.0 to v1.6.1, because the test clicked items with Playwright's `force: true`, which skips the check that the element would receive the click. The tap-size checks measured each item, never what lay on top of it. It was found while building the power-cut mode, whose fridge uses the same slot.
- *Do this:* treat `force: true` as a known blind spot. For tap targets under floating controls, measure the overlap (the boxes of the overlay and of the item's hit area) or click without `force`, in every mode and room on the small screens people use. When the fix is moving a slot, keep its id so houses don't change, and re-run the probe, because a new height changes when water or smoke arrives.
- *Encoded in:* the smoke check "the room arrows cover at most 5% of any item's tap area (every mode, 3 houses, 390x760 and 360x640)", [GUIDELINES rule 54](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), [KNOWN_ISSUES F38](KNOWN_ISSUES.md#in-v170-19-oct-2026).

**E8. A probe run from the repository root ends up in a commit.**

- *What happened:* while building v1.7.0, a one-off layout probe was run from the repository root. It saved a screenshot of the start screen's mode names to `v16/names-360.png`, inside the repository, and `git add -A` committed it with the release (`32a2834`). It held no personal data; a removal commit took it out (`189a47c`). CI didn't notice and couldn't have: its "generated but not committed" step fails only on untracked files under `public/`, and once a stray file is committed it is tracked anyway.
- *Do this:* run one-off probes from the session scratchpad and write their output there, never under the repository. Before every commit, read `git status --short` and stage files by name, not with `git add -A`. Commit a probe only when it is reusable, as `tools/probe.mjs`.
- *Again in v1.9.0, caught before the commit:* a probe was started by its absolute path (`node /…/scratchpad/probe/x.mjs`) while the shell stood in the repository, and its relative output path (`v19/…png`) landed in the repository root. `git status --short` before staging showed it; it was moved out. Give probes absolute output paths, not relative ones.
- *A third time in v1.15.2, caught before the commit:* a screenshot script in the scratchpad wrote `th-plan.png` and three more with relative names while the shell stood in the repository, and the next look read the scratchpad's older copies, which made a fixed layout look unfixed for one round. `git status --short` showed the four files; they were moved to the scratchpad. **Write every probe's output to an absolute path,** and `cd` to the scratchpad in the same command that runs it.
- *Encoded in:* [AGENTS.md §7](../AGENTS.md#7-environment-notes) (scratch work), [CLAUDE.md](../CLAUDE.md), [GUIDELINES §7](GUIDELINES.md#7-git-and-releases) (before committing).

**D12. Test a card with the longest text it accepts.**

- *What happened:* the first version of the family plan card (v1.8.0) left out its sixth row when the entries were long. The picture still looked finished, so nothing told the family that a field, here their medicine, was missing from the card they would save on every phone. Short test entries never showed it.
- *Do this:* when a card draws text people type, fit it by shrinking the whole block together (here in steps of 6 %, never below 64 %, one line per value below 80 %) rather than dropping or silently cutting the last part. Then fill every field to its `maxlength`, in Thai and in English, and count what was drawn (a probe can wrap `CanvasRenderingContext2D.fillText` and compare the drawn lines with the input).
- *Encoded in:* `drawPlanCard()` in `public/js/kit.js`, [KNOWLEDGE §28.7](KNOWLEDGE.md#287-the-two-cards-1080--1350). The longest-input check was a one-off probe on 19 Oct 2026 (every row and character drawn); it is not in the smoke test yet.

**D13. Measure a sheet after it has finished sliding in.**

- *What happened:* on 19 Oct 2026 CI's smoke job failed once on a docs-only commit (`51defd8`): "checklist, help and about controls >= 44 px (สายด่วนนิรภัย 17: 44 px)". The About sheet's source links are laid out at exactly 44 px (`min-height: 44px`). The check measured them right after the sheet appeared, while its 0.22 s slide-in (`translateY`) was still running, and CI's Chrome 153 returned a height just under 44. The same code passed before and after; Chromium 141 in the cloud session never showed it over 15 openings.
- *Do this:* measure sizes once animations on the element being checked have ended, and allow only floating-point rounding (0.01 px), not a pixel. Print sizes with two decimals so a real 43.5 px control isn't shown as "44 px". A one-off red run on unchanged code is a timing bug to find, not a flake to re-run.
- *Encoded in:* `smallControls()` in `tests/smoke.mjs` (waits for `#sheet`'s animations, then flags anything under 43.99 px).

**E9. A sweep finds only what it searches for.**

- *What happened:* v1.5.0 wrote the start screen's tagline, "เกม 60 วิ ดูแลบ้านให้รอด จากน้ำท่วม ฝุ่น และไฟ" / "… from floods, dust and fire", and the manifest's description for three hazards. v1.7.0 added the power cut and, following [B9](#b-safety-content-and-research), re-read the texts that describe the whole game, but it searched them for "Thai agencies", the claim the new lessons made untrue, not for what the game covers. v1.8.0 added the home check. The tagline, which every visitor sees first and every generated page copies, and the manifest's description still described three hazards until the v1.8.1 visitor audit read them ([KNOWN_ISSUES F42](KNOWN_ISSUES.md#in-v181-19-oct-2026)).
- *Do this:* when a mode or a tool is added, list every place that says what the game is about and read each one in both languages: the tagline (`strings.json` and the static copy in `index.html`), `index.html`'s `<title>` and meta description, the manifest's name and description, the default preview texts and image, the About text, `/learn`'s title, description, heading and intro, `seo.en.llmsSummary` and the `llms.txt` lines, the JSON-LD `about` in `tools/build.mjs`, and `package.json → description`. Search for the old hazard list ("ฝุ่น และไฟ", "dust and fire") as well as for the new words, and look at the start screen as a visitor.
- *Encoded in:* [GUIDELINES rule 59](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit) and step 9 of [GUIDELINES §10](GUIDELINES.md#10-adding-a-hazard-mode).

**B10. Copy written from a source takes on the source's English.**

- *What happened:* the game's English is British: the flood lessons say "torch" (`p-torch`), "power cut" and "litres", and the home check "nappies". The power-cut lessons (v1.7.0) rest mostly on American pages, which say "Use flashlights, not candles, if you have a power outage" (US Fire Administration) and "Have flashlights for every household member" (Ready.gov), and their English followed those words: "flashlight" in `s-candle`, `s-torch` and `s-radio`, "power outage" in `s-candle`'s why, "flashlight" in the gecko's line, the checklist, the hazard page's description and the home check (v1.8.0), and the rank "Ready for Any Blackout". In the 🎒 topic list on `/en/learn`, "Torch and spare batteries" sat next to "A flashlight with flat batteries". The home check also said "house" in its title and "home" on its buttons. No check looks at word choice, and the English has had no native reader yet ([KNOWN_ISSUES #11](KNOWN_ISSUES.md#11-thai-and-english-copy-need-a-second-native-reader)); the v1.8.1 visitor audit, reading `/en/` screen by screen, found it ([F43, F44](KNOWN_ISSUES.md#in-v181-19-oct-2026)).
- *Do this:* quote a source in its own words in `sources.json → note`, then write the lesson in the game's English. Before a release, search the English text for the other variety's words ("flashlight", "outage", "blackout", "diaper", "liter", "color", "-ize") and for two names of one thing in a tool, and read the new English next to the old, for example the topic lists on `/en/learn`.
- *Encoded in:* [GUIDELINES rule 58](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit) and [§3](GUIDELINES.md#3-thai-and-english-copy-and-tone).

**A6. The product people need is the list, not the game.**

- *What happened:* for eight releases the start screen led with the game, and the checklists, the home check and the plan card were buttons beside it. On 19 Oct 2026 the owner reframed it: nobody knows which hazard comes next, trends start suddenly, people want to know what to prepare and what to do, and the game should help them remember, not stand between them and the answer ("It should not force everyone to play the game; it is a tool to help them"). An earthquake, a storm or a heatwave in the news had nothing in the app to send, because each hazard waited for a game mode, which takes art, slots and a probe.
- *Do this:* start from what a visitor needs in the next minute: what to do, what to keep, who does what, for any hazard. Ship that as a short sourced guide first; build a game for a hazard only when it adds memory, not access. Keep the tools on the first screen and accept that the game moves down. When a new topic is in the news, the answer is a guide and an alert, not a new mode.
- *Encoded in:* the start screen's hub and `config.json → guides` and `alert` ([KNOWLEDGE §29](KNOWLEDGE.md#29-tools-first-a-guide-for-every-hazard-v190)), [GUIDELINES rules 61–63](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit) and [§10](GUIDELINES.md#10-adding-a-hazard-mode) step 0, [KNOWN_ISSUES #61](KNOWN_ISSUES.md#61-the-game-card-is-below-the-first-screen-on-small-phones).

**B11. Sources disagree more than you expect, once you read them side by side.**

- *What happened:* researching the four new guides (v1.9.0), advice that "everyone knows" split the sources. In lightning, ปภ. says unplug everything and stop using phones; the US National Weather Service says don't unplug during a storm (you could be struck) and that mobile phones are fine indoors. After an earthquake, ปภ.'s 2025 statement says leave a tall building at once and กรมอนามัย ties it to strong shaking, while ปภ.'s 2019 statement and กรมทรัพยากรธรณี say leave after the shaking stops. In the heat, กรมอนามัย, WHO and the US CDC give different water amounts and different rules for fans and windows. Each looked settled when only one source was open.
- *Do this:* give every line at least two sources where you can, and read them against each other before writing the line. When they disagree, keep the part they share (storm #8: "don't use what is plugged in", which all of them say), leave the rest out, and write down why in the source's `note` and the guide's record of what was left out, so the next person doesn't add it back. Never pick the foreign or the Thai figure because it is shorter or newer.
- *Encoded in:* the `note`s of `ddpm-storm-2561`, `nws-lightning-indoors`, `doh-quake-2566`, `doh-elders-water-2565`, `who-heat`, `readygov-heat` and `cdc-heat-about`; [KNOWLEDGE §29.4](KNOWLEDGE.md#294-what-was-left-out-and-why); [GUIDELINES rule 62](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit) and [§2.2](GUIDELINES.md#22-numbers).

**D14. Measure where a line starts, not the bottom of what carries it.**

- *What happened:* the smoke check that a guide-only hazard page shows advice on the first screen at 320 × 460 (v1.9.0) first measured `getBoundingClientRect().bottom` of the first list item. On those pages each line carries its sources under it, one 44 px link per source, so the item's bottom sat far below the line's own text, and the check reported the first line off the first screen on pages where the line itself started on it. Whether the visitor sees advice depends on where the line begins, not on how long its sources run.
- *Do this:* decide what "visible" means for the visitor (here, the first line of advice starts on the first screen), and measure that point: the element's top plus one line (48 px). When an element can grow with content (sources, notes, translations), measuring its bottom tests the content's length, not the layout.
- *Encoded in:* the smoke check "hazard pages, /kit, /plan and /learn on 320x460: controls >= 44 px, the play button (or a guide's first line) on the first screen" in `tests/smoke.mjs` (`top + 48` on a guide-only page), [KNOWN_ISSUES F51](KNOWN_ISSUES.md#in-v190-19-oct-2026).

**D15. A remembered choice changes the page the next test opens.**

- *What happened:* the smoke check that an alert set to `storm` shows its card and opens the storm guide (v1.9.0) failed twice ("false false") with correct code. The page it opened before was `/en/checklist/heat`, the game remembers the visitor's language, so the start screen came up in English, and the check looked for the Thai name "พายุ ฟ้าผ่า".
- *Do this:* a test that follows a visitor through several pages in one browser carries what the visitor chose (language, ticks, answers, the safety book) from page to page, as a real visitor's browser does. Either start that check in a fresh context, or expect what that visitor would see (here, the card in either language), and say which in a comment. Test the visitor's path, not an imagined fresh page.
- *Encoded in:* the check "an alert set to "storm" shows its card, and the card opens the storm guide" in `tests/smoke.mjs` (accepts `guideStorm` in Thai or English, with the comment "the page before was English, and the language choice is remembered").
- *Since v1.9.1* an English page is no longer remembered, only a choice made with the language button or `?lang=` ([KNOWN_ISSUES F61](KNOWN_ISSUES.md#in-v191-19-oct-2026)): the visitor's own browser had the same problem as the test, and Thai links opened in English after one look at `/en/`.

**D16. A test stub kinder than the browser hides the bug.**

- *What happened:* from v1.0 to v1.9.0, sharing to LINE, Facebook or X sent the game's own tab away as well as opening the share page, so Back lost the result and the challenge back. `openExternal()` asked for `window.open(href, '_blank', 'noopener')` and fell back to `location.href` on `null`; by the HTML specification that call always returns `null`. No smoke check followed a share to LINE and then looked at the game's tab, and nothing in the tests returned `null` from `window.open` the way browsers do with `'noopener'`; the easy stub to write, one that returns a window, would have hidden the bug too. The v1.9.1 audit found it by sharing the way a person does ([KNOWN_ISSUES F55](KNOWN_ISSUES.md#in-v191-19-oct-2026)).
- *Do this:* make a stub return what the real API returns, read from the specification or a real browser, including the awkward cases (`null`, a rejected promise, a missing feature). Then prove the new check: run it against the code before the fix and watch it fail. The share check, with a stub that returns `null` for `'noopener'`, sent the tab to line.me with the old `share.js` and kept it with the new one.
- *Encoded in:* [GUIDELINES rules 66 and 74](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); the smoke check "sharing to LINE opens one new tab; this tab stays" in `tests/smoke.mjs`.

**D17. Measure the house people are playing this week.**

- *What happened:* the flood's water curve had not changed since v1.0, and the probe's table of when each item could flood looked fair. The v1.9.1 audit played the daily house of 18 Oct 2026, the one visitors were actually getting, and a careful player who read every tip lost the round at 15.9 s of game time with 5/10, every target under water by 26.8 s. Over 90 houses, it was the harshest; 32 % of all targets flooded before 20 s ([KNOWN_ISSUES F75](KNOWN_ISSUES.md#in-v191-19-oct-2026)).
- *Do this:* play today's house and this week's houses as a careful first-time player, not only a typical house or a table of per-item timings, and measure the spread over a few months of houses (first flood, how many targets go under before a player could reach their room). A range per item can look fair while one combination of slots is not.
- *Encoded in:* the unit test "flood pace: no target goes under in the first 20 s, and never all of them before 30 s" (120 days), [KNOWLEDGE §30.8](KNOWLEDGE.md#308-the-floods-pace).

**C18. A span added for typography inherits every "any span inside" rule.**

- *What happened:* v1.9.1 wraps Thai words that must not break in `<span class="nw">` (C19). Four old CSS rules matched any descendant span: `.quick-btn span:first-child` (the button's icon, 22 px), `.book-grid span` (a badge, `position: absolute`), `.stats span` (a pill) and `.alert-btn span:nth-child(2)`. The kept word "ช่วยเหลือ" in the "เบอร์ช่วยเหลือ" button came out at 22 px. The text was right, so a text check passed; it was found in our own review before release ([KNOWN_ISSUES F82](KNOWN_ISSUES.md#in-v191-19-oct-2026)).
- *Do this:* style an element by its class or as a direct child (`.quick-btn > span:first-child`), never "any span inside". When code adds wrapper elements to existing text, compare their computed style with the text around them (font size, position, display, padding, border), on every screen where the text appears.
- *Encoded in:* [GUIDELINES rule 72](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); the smoke check "kept Thai words look like the text around them (guide, start screen, safety book)", which fails with the v1.9.0 selectors.

**C19. Invisible characters inside Thai text change what the dictionary sees.**

- *What happened:* Thai words broke across lines ("กระ|จก", "ไฟ|ดับ"), because the browser's line breaker uses a dictionary that splits some compounds, and `word-break: keep-all` has no effect on Thai in Chromium. The first fix put a word joiner (U+2060) inside the broken words. It fixed one break and made two: the joiner splits the run of letters the dictionary reads, so it moved the break next to the word ("ขอ|งกรมอุตุฯ", "บ้า|นที่เสี่ยง"), and it would have put invisible characters into text people copy and search ([KNOWN_ISSUES F57](KNOWN_ISSUES.md#in-v191-19-oct-2026)).
- *Do this:* leave Thai text as it is and use markup: a `white-space: nowrap` span around the word. In a flex or grid container, wrap the whole line once, or each piece becomes a flex item and a gap opens. Check the result with a wrap dump of every line at 320 and 360 px, not one screenshot.
- *Encoded in:* `config.json → keepTogether`, `util.js → keepWordsIn`, the build's `keepHtml`, `cards.js → tokens()`; [GUIDELINES rule 68](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); [KNOWLEDGE §30.1](KNOWLEDGE.md#301-thai-words-that-must-not-break-keeptogether).

**C20. An SVG layer moved in from outside the picture may never be painted.**

- *What happened:* the fire mode's smoke was a tall rectangle that started above the room's viewBox and was moved down with a `transform` as the round went on. On 360 × 640, 375 × 667 and 320 × 460 it was never drawn, while the gecko said "ควันลงมาต่ำแล้ว!"; at 390 × 844, where most screenshots were taken, it was fine. Reproduced in headless Chromium ([KNOWN_ISSUES F58](KNOWN_ISSUES.md#in-v191-19-oct-2026)).
- *Do this:* change the geometry (the rectangle's `height`, the path's `d`) rather than only translating a shape that starts outside the visible area, and look at every threat layer at the smaller phone sizes, mid-round.
- *Encoded in:* `scene.js → setThreat()`; [GUIDELINES rule 73](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); the smoke check "fire: the smoke is drawn on a 360x640 screen".

**E10. Image re-renders produce pixel noise: compare pixels, commit only what you meant.**

- *What happened:* v1.9.1 re-rendered the pictures after the Thai line-break fix. `npm run images` rewrote many more files than the fix touched: the icons, the challenge previews `og/p*.png` and `og/r*.png` and one carousel page came back with different bytes but no visible change. Measured pixel by pixel, they were noise; the files whose Thai now wraps between words (three checklist pictures, seven carousel pages) and the renamed plan previews were real changes.
- *Do this:* after a render, compare old and new images by pixels (count the changed pixels and look at where they are), commit only the images that changed on purpose, and restore the rest with `git checkout -- <path>`, **by exact names**: restoring the noisy `og/p*.png` with a glob also restored `og/plan.png`, whose new text was a real change, and only the docs review caught it before the commit. This extends [F8](#f-working-in-an-ai-sandbox): noise comes not only from a different Chromium.
- *Encoded in:* [GUIDELINES §7](GUIDELINES.md#7-git-and-releases), release checklist step 3.

**E11. Audit the live site with several auditors at once, then check every claim before fixing.**

- *What happened:* for v1.9.1 three audit agents walked the live site in parallel, each with its own journey (the tools; the game and the share loop; the pages and previews), with analytics blocked so they wouldn't count as visitors. Between them they found the share bug, the back button, the fire smoke, the Thai breaks, the flood's pace and the pages' order, more than one walk had found. Not every claim held: one reported Cloudflare's beacon as a third-party script against the privacy rules; it was the owner's own Web Analytics, which the rules allow.
- *Do this:* split an audit by journey so auditors don't repeat each other, give each the same rules (sizes, languages, what counts as a finding, where to save screenshots), and have one lead re-check every finding before it becomes work: open the screenshot, read the code, reproduce the bug. Group the fixes for the owner (bugs, pages, game, content) and leave content that needs a native speaker for that review.
- *Encoded in:* [APPROACH §28](APPROACH_AND_METHOD.md#28-visitor-audit-2-three-auditors-in-parallel-v191), [ROADMAP N19](ROADMAP.md#n19-visitor-audit-2).

**D18. Fixing a tell can create the opposite tell: measure the distribution, not only the old symptom.**

- *What happened:* the right answer was the longest choice in 71 of 82 sets in Thai, so it could be picked without reading. Rewriting every wrong answer to be longer would have made the right one almost never the longest, and "never pick the longest" would have worked just as well. v1.9.2 counted where the right answer ranks by length (longest, middle, shortest) and left one drafted rewrite out in 14 sets, so that it is still the longest now and then, by a hair: Thai 17 / 40 / 25, English 16 / 37 / 29 ([KNOWN_ISSUES F83](KNOWN_ISSUES.md#in-v192-19-oct-2026)).
- *Also:* length wasn't the only tell. Each answer drew an icon for its kind of action, and the right one was the odd icon out in 26 of the 42 sets that had one, mostly because the wrong answers shared the clock of "leave it". The buttons now show ก ข ค ([F90](KNOWN_ISSUES.md#in-v192-19-oct-2026)).
- *Do this:* when a fix removes a pattern a player (or a test, or a search engine) can exploit, measure the whole distribution after the fix and ask what the new pattern is. Look at everything drawn on the choice, not only its words. Test a range, not a single limit.
- *Encoded in:* the unit test "the right answer is not given away by its length (KNOWN_ISSUES #66)" (the longest in 10–33 % of sets, never by a wide margin); [GUIDELINES rule 75](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**B12. Copy drafted by agents needs a read against each item's own facts.**

- *What happened:* three agents drafted the new wrong answers from one brief, and most drafts were good. One wasn't: `p-phone`'s draft said the battery was "still half full", while the item's context says 15 %. Read alone, the draft sounded fine; read next to the question the player sees, it contradicted it. Other drafts proposed shortening three right answers (`r-gas`, `r-tap`, `r-cupboard`), which would have reworded sourced advice; and one agent dropped its own draft for `s-plugs` ("leave them plugged in but switched off") because it was half right against Ready.gov's "turn off or disconnect" ([KNOWLEDGE §31.1](KNOWLEDGE.md#311-wrong-answers-that-dont-give-the-right-one-away)).
- *Do this:* have one person (the lead) read every draft beside its item's `context` and `feedback`, and the right answer's source; reject any change to a right answer; ask each drafter to flag a draft it isn't sure of rather than ship it.
- *Encoded in:* [APPROACH §29](APPROACH_AND_METHOD.md#29-answers-drafted-in-parallel-read-by-one-lead-v192), [GUIDELINES §2.3 and rule 75](GUIDELINES.md#23-wrong-answers-and-feedback).

**D19. A probe that edits the page must survive the app's own changes to it.**

- *What happened:* to see whether the longer answers fit, a scratch probe wrote every item's labels into the real choice sheet and measured it. Its first run said 6 Thai sheets needed scrolling; the truth was 1. The app's keep-together observer (`observeKeptWords`, v1.9.1) had wrapped kept Thai words of the earlier labels in spans, so the probe's later writes left old text behind and the sheets looked taller than they were.
- *Do this:* know what the app does to the page by itself (observers, timers, re-renders) before a probe changes it. Rebuild the element for each case, or let the app open it as a visitor would, and look at one result by eye before trusting a count.
- *Encoded in:* [KNOWLEDGE §31.7](KNOWLEDGE.md#317-choice-sheets-on-short-screens).

**D20. Run a new test file once before trusting its result.**

- *What happened:* v1.9.2 added smoke checks for the back button and the lettered answers. A second `const home` in `tests/smoke.mjs` made the whole file a `SyntaxError`, so not one check ran, old or new. The first run showed it, and the name was changed.
- *Do this:* after adding checks, run the file once and read the count it prints: it should be the old count plus the new checks (134 + 4 = 138 in v1.9.2). A file that doesn't parse runs nothing, and a check that never ran proves nothing; in CI or a script that hides the output, look for the count, not only the exit.
- *Encoded in:* [06-test-checklist](06-test-checklist.md#automated-run-before-every-release) (each run ends with its own count).

**C21. Read what the host adds to the page before writing a script policy.**

- *What happened:* v1.9.2 added security headers. A full Content Security Policy with `script-src 'self'` looks like the safe choice, but Cloudflare injects inline scripts into the pages it serves (the Web Analytics beacon and the zone's JavaScript detections), which such a policy would block, or allow only through hashes that Cloudflare can change at any time. So the policy covers framing, plugins, `<base>` and forms, and leaves scripts alone ([KNOWN_ISSUES F88](KNOWN_ISSUES.md#in-v192-19-oct-2026)).
- *Do this:* look at the live HTML (and its headers) before writing a header that limits what the page may load, and check the live headers again after the deploy. Prefer a smaller policy that can't break the site to a full one that breaks what the host adds.
- *Encoded in:* [GUIDELINES rule 76](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); the unit test "security headers: …", which fails on a `script-src`.

**C22. Edit a shared structure by id, not by position.**

- *What happened:* the build makes the English start page's JSON-LD by copying the Thai `@graph` and changing two nodes by their place in the list (`[0]` the website, `[1]` the game). v1.9.2 inserted the publisher at `[1]`, so on `/en/` the publisher got the game's English description and addresses, and the game kept the Thai ones. Nothing failed: the JSON was valid and the page looked the same. It was found in our own review of the built pages, before release ([KNOWN_ISSUES F91](KNOWN_ISSUES.md#in-v192-19-oct-2026)).
- *Do this:* when code changes an item in a list it didn't just build (graph nodes, config entries, table rows), find it by its id (`@id`, `id`), not its index; and after inserting into a shared structure, search for every place that reads it by position. Check generated output, not only that it parses.
- *Encoded in:* `tools/build.mjs` (the English game node found by `@id`); the unit test "structured data: one publisher, and each start page describes the app in its own language".

**A7. A number without its unit is two different answers.**

- *What happened:* dust today (v1.10.0) takes a reading from whatever app a family uses. Some apps show PM2.5 in µg/m³, others an AQI number, and the same figure lands in different colours: on Thailand's scale AQI 152 is orange and 152 µg/m³ is red. A tool that guessed the unit would have been wrong for half its users, in either direction, and the US AQI that many weather apps show is a third scale.
- *Do this:* ask which kind of number it is, in words people see in their app ("ตัวเลข PM2.5 (มคก./ลบ.ม.)" / "ตัวเลข AQI (แอปของไทย)" since v1.10.1), remember the answer, and name the scale on the result. Say what the bands are defined on (here the 24-hour average), send people with a foreign scale to the figure that has no ambiguity (PM2.5), and offer a way in that needs no number at all (the colour the app shows), first: since v1.10.1 the number waits behind "รู้ตัวเลข?" (A8).
- *Encoded in:* `kit.json → air.units`, `openAir()` in `kit.js`; [GUIDELINES rule 79](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); [KNOWN_ISSUES #75](KNOWN_ISSUES.md#75-the-dust-colours-are-for-the-24-hour-average-apps-often-show-hourly-readings).

**B13. For anything about safety, no rounding may make the answer look safer: decide on the exact figure, round only for reading.**

- *What happened:* the fridge tool (v1.10.0) shows how long the power has been off and how long the food has left. Rounded to the nearest minute both ways, a fridge with 29 min 40 s left would read "30 min": a little kinder than the truth. So v1.10.0 rounded the time off up and the time left down. That was safe, but the clock always moves on a little, so a count just started read "1 นาที", and a time just tapped "3 ชม. 59 นาที" for the fridge or "44 ชม. 59 นาที" for a full freezer. The owner, reading it, couldn't make sense of it (v1.10.1, [KNOWN_ISSUES F94](KNOWN_ISSUES.md#in-v1101-19-oct-2026)). The safe direction was in the wrong place: on the screen, where people read it as a mistake, instead of in the decision.
- *Do this:* keep the safe direction in the status, not in the display. Judge every status (✅ ⏳ ❌, a dust colour) on the exact figure, or on the figure rounded the way the source itself rounds it (the PCD notice: one decimal, half up), never on what the screen shows. Then round what the screen shows for reading ("ราว", to the nearest minute, whole hours from 3 hours), and check that wherever the display could flatter, the status can't (with 3 hours or more left the fridge is ✅ and ⏳ is two hours away). A pill split in two still counts as a whole one needed. Test the edges (15.04 and 15.05 µg/m³; a time tapped a moment ago).
- *Encoded in:* `fridgePlan()`, `medDays()` and `airLevel()` in `kitplan.js` (the decisions) and `span()` in `kit.js` (the display, rewritten in v1.10.1); [GUIDELINES rule 78](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); the unit tests of v1.10.0 and the smoke check "fridge: "3 ชม." → the fridge is nearly at 4 hours, about 1 hour left; a full freezer about 45 hours".

**B14. Two official sources can disagree: decide which is the main text, and say whose each line is.**

- *What happened:* for dust today, the PCD's notice in the Royal Gazette and the DOH's statement of the same year give the same five PM2.5 bands but different advice: at yellow the PCD tells everyone to spend less time on hard outdoor activity, the DOH to avoid outdoor activity; at red the PCD sends people with a chronic illness to a safe room, the DOH everyone. Both are Thai agencies and both are current, so "leave it out" (B2) would have left the tool with nothing to say ([KNOWN_ISSUES #76](KNOWN_ISSUES.md#76-the-pcd-and-the-doh-advise-differently-at-green-yellow-and-red)).
- *Do this:* pick a main text for a reason you can write down (the legal notice, the one Air4Thai follows, which separates the general public from people at risk); add the other agency's lines only where they add something, and name the agency on each such line, on screen and on the page; record the difference and the choice where a reviewer will find it. Numbers that differ still stay out (B2); wording that differs gets an owner.
- *Encoded in:* `kit.json → air.levels` (the DOH's two lines cite `doh-aqi-2566` and show "(กรมอนามัย)"); [GUIDELINES rule 81](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); [KNOWLEDGE §32.3](KNOWLEDGE.md#323-dust-today).

**C23. `Math.round` on a half hour jumps a whole step.**

- *What happened:* the fridge tool's + button (v1.10.0) first rounded the time off to the nearest hour and added one. From 3 h 30 min, `Math.round(3.5) + 1` gave 5 h, so one tap skipped the hour in which the fridge's 4 hours run out, and the half hour already counted was lost. It was found in testing, never live ([KNOWN_ISSUES F92](KNOWN_ISSUES.md#in-v1100-19-oct-2026)).
- *Do this:* a control that steps a value adds exactly its step to the value shown (3 h 30 min → 4 h 30 min), and clamps at the ends. Rounding is for display only (B13), never inside the value. Test a stepper from a value between steps, not only from a whole one.
- *Encoded in:* `shift()` in `openFridge()` (`kit.js`) and the smoke check "fridge: + adds an hour (4 h 30 min): …", until v1.10.1 replaced the stepper with time buttons, which set a time instead of moving one ([KNOWN_ISSUES F93](KNOWN_ISSUES.md#in-v1101-19-oct-2026), A8). The lesson stands for the next stepper.

**D21. Cross-check a calculator with an independent computation, not with its own function.**

- *What happened:* the unit tests of v1.10.0 call `airLevel()` and `fridgePlan()` and compare them with expected values, but a test written from the same reading of the source as the code shares its mistakes. So a scratch script was written apart from `kitplan.js`, from the sources alone (its own table of bands, its own rounding, its own hours), and compared with the app's answers: 35 of 35 dust readings (25 in µg/m³ on both sides of every edge, such as 15.04, 15.05, 37.55 and 75.05, and 10 AQI values) and 8 of 8 fridge times (0.5 to 48.5 h) agreed.
- *Do this:* for anything that turns numbers into advice, write the check from the source, not from the code: another table, another rounding, ideally another person or agent. Choose inputs on both sides of every edge and at the rounding points, and count the agreements. Keep the cases that matter as unit tests.
- *Encoded in:* the unit test "dust today: the PCD bands to the decimal, AQI too, and who gets which lines (v1.10.0)" (the edges, to the decimal); [GUIDELINES rule 78](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); [KNOWLEDGE §32.7](KNOWLEDGE.md#327-checks-tests-a-visitor-walk-and-an-independent-cross-check). The script itself was a one-off.

**D22. A screenshot taken during an animation looks like a broken overlay.**

- *What happened:* in the visitor walk of v1.10.0 one screenshot showed a calculator's sheet half see-through over the start screen, as if the overlay were broken. It had been taken while the sheet was still sliding and fading in (`sheet-in`, 0.22 s); taken after the animation, the same sheet was fine. The same timing had already made a size check fail once (D13).
- *Do this:* before judging a screenshot, wait for the element's animations to end (`element.getAnimations()`, then their `finished`), or turn motion off for the capture (`prefers-reduced-motion`). If a screenshot looks broken, take it again after the animation before calling it a bug.
- *Encoded in:* this lesson and [D13](#d-testing-and-verification); the walk's captures in [KNOWLEDGE §32.7](KNOWLEDGE.md#327-checks-tests-a-visitor-walk-and-an-independent-cross-check).

**D23. A test that presses Back must first wait for the entry Back undoes.**

- *What happened:* after the v1.10.1 push, CI's smoke job stopped at "the phone's back button closes a sheet": the start screen's button was gone, because Back had left the app for `about:blank`. It passed every time in the sandbox, on three dates. A sheet's history entry is added a task after the sheet opens (`settleHistory` in `ui.js`, deferred on purpose so that a sheet closing and another opening share one entry), and the test pressed Back the moment the sheet's tiles appeared; on a busy runner Back came first. Holding the app's zero-delay timers back 200 ms in a scratch probe reproduced it every time, and waiting for `history.state.brm` fixed it. A person can't press Back within one task of a tap, so the app was right and the test wasn't.
- *Do this:* before `goBack()`, wait for the state the app's Back handling needs (`history.state?.brm`), not for something on the page that appears earlier. When CI fails a check that passes locally, find what the test assumed about timing and reproduce it by delaying that step, rather than re-running and hoping.
- *Again in v1.11.0, the other way round:* the first season run of the smoke test on 5 Dec 2026 crashed before its summary with "page.goto: net::ERR_ABORTED at /?open=fridge", at the second visit to the fridge. Closing a sheet takes its history entry back a task later (`settleHistory` → `history.go(-1)`), and the test's next `page.goto` started in that gap, so the app's own step back aborted it. The same deferred entry as above, now on the way out. Wait for the entry to be gone (`!history.state?.brm`) before navigating away from a page whose sheet was just closed, as you wait for it to exist before pressing Back. No app change: a person doesn't type a new address within a task of closing a sheet.
- *Encoded in:* `tests/smoke.mjs`, section 13 (`waitForFunction(() => history.state?.brm === 1)` before the first Back) and, since v1.11.0, section 11b (`waitForFunction(() => !history.state?.brm)` before the second `page.goto` to `/?open=fridge`).

**A8. Right is not the same as clear: read every tool as a first-time older visitor.**

- *What happened:* the fridge tool of v1.10.0 passed 157 smoke checks, the build checked its hours against the CDC, and an independent script agreed with it on 8 of 8 times. Then the owner sent a screenshot of it and wrote: "I cannot understand, please review and validate the UI and UX, try to improve and use general simple language." It had started counting before the person said anything ("1 นาที"), offered two ways to set the time with no hint which to use, put three facts on every line (the time left, a condition, a clock time with a date), repeated the agency's long name under every row, and led with words like "ช่องธรรมดา" and "ระบบนับต่อให้เองแม้ปิดหน้านี้" ([KNOWN_ISSUES F93](KNOWN_ISSUES.md#in-v1101-19-oct-2026)). Tests prove that the answer is right, not that a person can find it and read it.
- *Do this:* before calling a tool done, open it as someone who has never seen it, an older relative on a 360 × 640 phone, in Thai, with nothing answered yet, and read it aloud. One question at a time, in taps; nothing started (no count, no stored answer) before the person asks; the answer as one word first, large, then one line; no jargon up front; the source said once, at the bottom. Put advice in plain words only if its meaning, its strength (reduce, limit, avoid, stop) and its source stay the same, and list any rewording a native reader might doubt. Then write the smoke checks for the taps a person really makes, starting with the screen before any answer.
- *Encoded in:* [GUIDELINES rule 82](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); `openFridge()` and `openAir()` in `kit.js`; the smoke checks "fridge: nothing is counted until a time is tapped (no "1 นาที" out of nowhere); 9 times to tap" and "dust: the five colours come first, on the first screen; the number is behind "รู้ตัวเลข?""; [KNOWLEDGE §32.10](KNOWLEDGE.md#3210-the-plain-words-pass-v1101); [APPROACH §31](APPROACH_AND_METHOD.md#31-a-plain-words-pass-after-the-owner-couldnt-read-a-tool-v1101).

**A9. The person who forwards is not the person who reads: design for the receiver, who gets a picture.**

- *What happened:* the audience research of 20 Oct 2026 ([07-audience.md](07-audience.md)) found that LINE is the channel almost every Thai adult online shares, that about one in three Thais over 60 is not online at all, that older people who are online forward pictures, dislike links and avoid frightening content, and that the person who forwards the app (an adult child in a city) is often not the one who needs it (a parent elsewhere). The same day, an auditor reading the app as an older relative in LINE's browser, with the text at 1.3×, found what a sender never notices: the advice for people at risk hidden behind ticks (F101), phone numbers with no names (F106), small print (F124), a plan share text that arrived without the plan (F112), and nothing saying the app is free and asks for nothing (F118).
- *Do this:* for every screen, card and text, ask what the receiver sees with no explanation: a picture that works alone (each number with whom it reaches, the agency, large text), advice for the reader's own group shown without a tick, a share text that is true without the picture, a trust line, a way to make the text larger. Count shares as a floor: a picture forwarded inside LINE never reaches the server.
- *Encoded in:* [GUIDELINES rules 85–87](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); the trust line and "ก+" ([KNOWLEDGE §33.11](KNOWLEDGE.md#3311-the-start-screen-the-alerts-date-the-trust-line-and-ก)); [07-audience §7–§10](07-audience.md#7-the-sharer-and-the-receiver); [KNOWN_ISSUES #84](KNOWN_ISSUES.md#84-ideas-from-the-audience-research-not-built-yet).

**B15. A chart row can be right in its country and wrong in ours.**

- *What happened:* the fridge tool's food lists (v1.11.0) come from FoodSafety.gov's power-outage chart, row by row. One row reads "Fish sauces, oyster sauce: Discard". Taken as it is, the tool would have told Thai families to throw out their น้ำปลา, which in Thailand sits in the cupboard, not the fridge; a Thai reader would stop trusting everything else on the screen. The opposite ("keep it") has no source either. Eggs raised the same doubt: the US charts throw them out after 4 hours, while Thai shops often sell eggs unrefrigerated (our observation, not a source).
- *Do this:* map each row to the local food and read every mapping as a local cook would. Leave out a row that doesn't fit, rather than stretching it or reversing it without a source; flag the doubtful mappings for a local reviewer; and say, under the list, what the sources say about everything else ("ของที่ไม่อยู่ในรายการ ไม่แน่ใจให้ทิ้ง"). Keep the left-out rows out with a test, so the next person doesn't add them back.
- *Encoded in:* [GUIDELINES rule 84](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); the unit test "power cut, food by food: the fridge's 4 hours decide when, each food's chart row decides what (v1.11.0)" (น้ำปลา, น้ำผลไม้, มะพร้าว, มายองเนส left out); [KNOWLEDGE §33.4](KNOWLEDGE.md#334-what-was-left-out-and-the-flags-for-the-reviewer); [KNOWN_ISSUES #79](KNOWN_ISSUES.md#79-the-fridges-food-lists-rest-on-us-charts).

**B16. A general rule from one agency can contradict a specific one from another: find the specific one, and show the condition first.**

- *What happened:* Ready.gov says that if the power is out for more than a day, medication that should be refrigerated should be discarded unless the label says otherwise. The fridge tool of v1.10.0 turned that into "❌ เกิน 1 วันแล้ว · Ready.gov แนะให้ทิ้ง" for every cold medicine, with the condition in a small note. The commonest cold medicine at home is insulin, and the US FDA's own page says opened or unopened insulin keeps out of the fridge for up to 28 days at 15–30 °C; its second page says a medicine someone can't do without may be used until it is replaced. Both visitor audits of v1.11.0 caught it ([KNOWN_ISSUES F96](KNOWN_ISSUES.md#in-v1110-20-oct-2026)). The tool was faithful to its one source, and the source was too general for the case most families have.
- *Do this:* when a source gives a rule for a whole class of things (medicine, food), look for the agency that speaks to the commonest case (insulin, the FDA) before turning the rule into a verdict; give the condition first and the action a person can take ("ดูฉลาก", "ถามเภสัชกร"); and never turn a conditional "discard" into the headline. Then search the rest of the content for the same line: the game's lesson `s-medcold` had quoted Ready.gov's "discard" since v1.7.0, in its `why` and in a wrong answer's feedback, and was found only while documenting the tool's fix; it was reworded in the same release ([KNOWN_ISSUES F128](KNOWN_ISSUES.md#in-v1110-20-oct-2026)), and published advice that changes gets an "UPDATE:" post.
- *Encoded in:* [GUIDELINES rule 83](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); the insulin card and `overAs: 'check'` in `kit.json → fridge.parts`; the unit test's "no medicine status word says throw it out"; the smoke check "fridge: after a day, other cold medicine says "check the label" (🔎), never "throw it out"; …".

**C24. A new class name can already mean something else.**

- *What happened:* the power-cut guide's new button (v1.11.0) was first given the class `guide-now`, which the guide picker already uses for its small "ช่วงนี้" badge (`position: absolute`, 12 px). The button took the badge's style. Found in our own review before release ([KNOWN_ISSUES F127](KNOWN_ISSUES.md#in-v1110-20-oct-2026)). C6 said "give each class name one meaning only" in v1.0; it still happened, because the name sounded right for both.
- *Do this:* before using a class name, search for it in the CSS and the scripts; name the new element for what it is (`guide-now-btn`); and look at a screenshot of the new element, since a text check passes either way.
- *Encoded in:* [GUIDELINES rule 89](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); `.guide-now-btn` in `app.css`.

**D24. When a tool answers item by item, cross-check every item at every edge.**

- *What happened:* food by food turned the fridge tool's few answers into many: each time, freezer size, part and food has its own verdict. A scratch script written from the charts and the agencies' pages, not from `kitplan.js` (its own table of verdicts per food, its own hours), ran 18 times from 0 to 72 hours, on both sides of every edge (3.99, 4 and 4.01 h; 23.9 and 24 h; 47.9 and 48 h), with a half and a full freezer, medicine and breast milk ticked: 1,368 agree, 0 disagree. Separately, the build's new check that every number in a part's texts is in its sources' title or note stopped on a real gap: the CDC note behind the frozen breast milk didn't contain its 48 and 24 hours, so the CDC FAQ's own words were added to it.
- *Do this:* count the cases a per-item tool really answers and check all of them from an independent table: every item, at every time that changes a verdict and on both sides of it, for every answer that changes the time. Let the build check every number in every line of text, not only the figures the code computes with.
- *Encoded in:* the unit test "power cut, food by food: …"; the build's fridge checks ([KNOWLEDGE §33.7](KNOWLEDGE.md#337-build-checks)); [KNOWLEDGE §33.16](KNOWLEDGE.md#3316-checks). The script itself was a one-off, like D21's.

**D25. After a smooth scroll, the test must wait before the next tap.**

- *What happened:* the fridge's answer is long since v1.11.0, so a tap on a time now scrolls the answer's start to the top of the sheet (`block: 'start'`, smoothly unless reduced motion is on). The smoke check's next tap, made while the sheet was still scrolling, failed; it was one of two failures on the way to 163 passing checks, and nothing was wrong with the app.
- *Do this:* after an action that starts a smooth scroll or an animation, wait for it to end before the next tap or measurement, as for a sheet's slide-in (D13, D22): wait for the scroll position to settle, or turn motion off in that test. The check now waits 700 ms after the tap; a wait on the scroll position would be sturdier.
- *Encoded in:* `tests/smoke.mjs`, section 11b (`waitForTimeout(700)`, "the answer scrolls into view smoothly").

**A10. "Research it yourself" turns questions into research and reviewer flags.**

- *What happened:* building v1.12.0–v1.13.0, the open questions (which heat levels are current, which chlorine dose, what to tell 1669, what a bag holds, whether a baby wears a mask) would once have gone to the owner. The owner wrote "Try to research to answer your questions yourself too." Each became a search for the agency's own words; where the sources disagreed (the tank's soak time) or no agency page could be read (the heat levels), the tool shows both or names its source, and the question went to the reviewer's list instead of the owner's inbox.
- *Do this:* ask the owner only what needs the owner (a decision, an account, a phone); research the rest, and write down what research can't settle as a flag for the right reviewer (a doctor, a pharmacist), with the sources found.
- *Encoded in:* [KNOWN_ISSUES #90–#92](KNOWN_ISSUES.md#90-heat-today-rests-on-news-reports-quoting-the-agencies); [ROADMAP L10](ROADMAP.md#l10-thai-review-of-the-dust-fire-and-power-cut-lessons) steps 7a and 7b.

**B17. A new source's id can already be taken.**

- *What happened:* v1.12.0 added eleven sources by merging a list into `sources.json`; one id, `ddpm-app-2569`, already existed, and the merge kept the old entry and dropped the new one without a word. Found before release: the new page's details went into the old entry's `note`, and the changelog's count was corrected to eleven.
- *Do this:* before adding sources, check every new id against the file and fail on a clash; compare the build's `sources` count with the number you meant to add; when the id is taken by the same page, extend its `note` instead.
- *Encoded in:* the release notes now give the count the build prints; the build already fails on an unknown source id, not on a clash, so the check is by hand.

**D26. A bug in a language the tests never use lives for releases.**

- *What happened:* from v1.8.0 to v1.13.0 the English home check said "1 people at home" for a household of one, and "(3 L × 1 people × 3 days)". Every smoke check ran in Thai, which has no plural, with three or four people; the English walk of v1.13.0's water tool found "About 1 days" and, behind it, the older bug (F130).
- *Do this:* walk every new tool in English as well as Thai, and test the smallest household (one person) and the smallest amounts (one day, one litre), where plurals and rounding break.
- *Encoded in:* [GUIDELINES rule 94](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); `one()` in `kit.js`; the smoke check "English: one person and 3 litres read "About 1 day" and "1 person at home"…".

**E12. A scripted splice needs an anchor that occurs once.**

- *What happened:* v1.13.0's build checks were inserted by a script after the line `const T = kitFile.tank;`. That line already stood earlier in `build.mjs`, so about 690 lines were copied in twice. It was found before the commit and repaired by keeping the text before the first copy and after the second.
- *Do this:* assert the anchor's count is 1 before a scripted replace; afterwards compare `git diff --stat` with the change you meant; prefer edits whose old text is unique by construction.
- *It happened again* in v1.13.1: a check inserted after a line inside a loop closed the loop early and left the loop's own lines outside it. It was caught by reading the spliced region before the build ran; read the lines around every scripted insertion, not only the count.
- *Encoded in:* [GUIDELINES rule 90](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**C25. The host can break a promise the code keeps.**

- *What happened:* the About text said "ไม่ใช้คุกกี้" ("no cookies"), and the app's code sets none. Visitor audit 4 found a `cf_clearance` cookie on `.autobahn.bot` all the same, set by Cloudflare's bot detection, a setting of the whole domain that the repository can't see ([KNOWN_ISSUES #93](KNOWN_ISSUES.md#93-cloudflares-bot-detection-sets-a-cookie)).
- *Do this:* check a privacy promise on the live site in a fresh browser (cookies, third-party scripts, requests), not only in the code; make the text true at once, and report a host setting to the owner instead of changing it.
- *Encoded in:* [GUIDELINES rule 96](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); the About text since v1.13.1.

**D27. Test the number people type, not the one the tool expects.**

- *What happened:* every check of the tank tool tapped a size button or typed "700". The English auditor typed "1.5", as a tank is often sold and counted in คิว, and got 2 ml of chlorine for what would be 1,500 litres, because the field kept only the digits (F151).
- *Do this:* for every typed field, try a decimal with a point and with a comma, a thousands separator, a unit people use instead (คิว, cubic metres), and a value too small or too large to be what the tool is for; the tool asks about the last kind instead of answering.
- *Encoded in:* [GUIDELINES rule 95](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); `typedNumber()` and the tank's question in `kit.js`; the smoke check "audit 4: … a tank of "1.5" asks about 1.5 คิว…".

**D28. Don't change the version while the smoke test runs.**

- *What happened:* v1.13.1's version was bumped in `config.json` while the 10 Apr 2027 smoke run was going, and before the build rewrote `js/version.js`. The app saw code and content from different releases, did what it should (`refreshStaleApp()` clears the caches and reloads once), and the download check counted every file twice: 558 KB against the 500 KB limit. One rebuild and a re-measure (289 KB, each file once) showed the cause; nothing in the app was wrong.
- *Do this:* bump the version, build, then run the smoke tests; never edit `public/` or the content while a run is going. When a size check fails, list what it counted before shrinking anything: a file counted twice is a reload, not weight.
- *Encoded in:* the order in [AGENTS §4](../AGENTS.md#4-definition-of-done) (build, then tests); this lesson.

**D29. Walk in through the other app's door, not your own.**

- *What happened:* v1.14.0's visitor walk started at this app's start screen and opened `/flood#during` and `/uv` from there; everything looked right. Walking in through ภัยรอบบ้าน's own links (from its live code) found four things the first walk couldn't: the UV level it points at was unmarked, a level's English lines ran together, "during" had no way in from the top of `/flood`, and three source links read "2026" (F170–F173).
- *Do this:* when another app links in, list its links from its live code and open each one as its readers do (its language, LINE's browser, the smallest phones); ask of each first screen whether it answers the link's words.
- *Encoded in:* [GUIDELINES rule 102](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), `tests/smoke.mjs` (arriving at `/uv#uv-protect`).

**D30. A card that truncates text can send someone to the wrong number.**

- *What happened:* the plan card drew each helpline's "whom it reaches" in at most two lines, so 1130's "ไฟดับ กทม. นนทบุรี สมุทรปราการ" lost its last province on the card people keep; a family in Samut Prakan could have called 1129. The copied text and the pages were whole, so no text test saw it. An independent visitor audit did.
- *Do this:* never `slice()` safety text to fit; shrink, then wrap. Look at every drawn card with its longest real label, and let an auditor who didn't build it walk the app.
- *Encoded in:* `cards.js → drawCalls()`, [GUIDELINES rule 104](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**B18. Before researching a data source, read what the owner's other project already learned.**

- *What happened:* asked how the app could show "the situation around my home", the first step was to read the owner's FloodWatch, which had read Thai agency APIs every ten minutes for weeks. Its sources document already said which endpoints work, which were refuted, which need a key, and each one's timezone and missing-value quirks; its fetch rules (never faster than the source, a 429 is an answer, raw responses archived, UTC) fitted this app with small changes. The live calls that followed then had to confirm and extend, not discover.
- *Do this:* start research with the owner's own projects and their records; copy their method, test their claims live again before relying on them, and keep what belongs to a private repository (its notes, hosts, egress, account details) out of this one.
- *Encoded in:* [APPROACH §35](APPROACH_AND_METHOD.md#35-open-data-learn-from-the-sister-project-then-test-every-source-live-research-21-oct-2026), [docs/08 §1](08-open-data.md#1-how-floodwatch-reads-open-data-and-what-to-reuse).

**B19. A feed's own labels can be wrong: a "Z" that is Bangkok time, a demo token that answers for another city.**

- *What happened:* GISTDA's PM2.5 reply sent at 19:20 UTC was stamped `2026-10-21T01:00Z`, which is Bangkok time with a "Z" on it; WAQI's demo token, asked for Bangkok, answered with Shanghai's data; GloFAS at a Chao Phraya point answered for a side cell (1.25 m³/s against about 1,430 observed). Each looked like a valid answer.
- *Do this:* check a live answer against something known (the clock at the time of the call, the city's name in the reply, an observed value) before writing a source down as usable, and write each source's time rule down with the evidence.
- *Encoded in:* [GUIDELINES rule 98](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), [docs/08 §4](08-open-data.md#4-pitfalls-any-reader-of-these-feeds-must-handle).

**B20. Before calling a source down, name the kind of failure.**

- *What happened:* five hosts had been written down as "not reachable" (⛔). Re-tested with DNS look-ups, they failed in five different ways: ONWR's area warning was a DNS failure at some resolvers (it resolves at Cloudflare's, and FloodWatch read it in October); `ndwc.go.th` no longer has a DNS record at all; Air4Thai's server sends a certificate chain without its Let's Encrypt intermediate (and its "mirror" is the same server); DDPM and data.go.th show Cloudflare bot checks or blocks; RID's and DWR's hosts time out from abroad. Each has a different answer: another resolver, drop it, add the public intermediate, never solve it, a Thai host.
- *Do this:* record the failure's kind (DNS, TLS, bot check, timeout from abroad, gone) with the time and host, look up DNS before blaming the network, and try once more later before writing a source off.
- *Encoded in:* [GUIDELINES rule 99](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), [docs/09 §9](09-server.md#9-hosts-that-failed-what-kind-of-failure).

**C26. Measure the precise method against the simple one before building it.**

- *What happened:* matching TMD's warning polygons against all 7,425 subdistrict centres looked like a way to tell a household "your subdistrict is inside today's warning" more precisely than by province. Measured, the 150 polygons were the 18 listed provinces' outlines: 1,379 of the 1,380 subdistricts inside them were in those provinces, and every difference was a coastline. The precise method would have cost a server, 138 ms a warning and a 3 KB file, to be slightly less accurate than comparing two province codes on the phone.
- *Do this:* before building a finer method, compute it once on real data next to the simplest key the source already gives, and keep the simple one unless the finer one changes answers.
- *Encoded in:* [GUIDELINES rule 99](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), [KNOWLEDGE §36.2](KNOWLEDGE.md#362-facts-to-reuse-when-it-is-built).

**A11. Know the owner's other apps before proposing a feature.**

- *What happened:* on 21 Oct 2026 this app's docs proposed "around my home" (N28) and a server to feed it (N29), with two research rounds behind them. The owner already had ภัยรอบบ้าน (Thai Risk) doing exactly that, at version 0.11 by 1 Nov, and it already copied this app's advice word for word. Nobody looked; the proposals were superseded on 1 Nov.
- *Do this:* before proposing a new product area, look for the owner's other apps (sites on the same domain, links into this app's pages, the repositories the owner can list) and ask which one owns it. A sister app that copies your content is a contract: write it down ([docs/10](10-family.md)).
- *Encoded in:* [GUIDELINES rules 100–101](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), [ROADMAP N28–N30](ROADMAP.md#n30-fit-with-the-family-v1140).

**B21. A brief's facts are inputs too.**

- *What happened:* the owner's brief of 1 Nov 2026 said "on 1 Nov 2026 TMD had no notice in force" and "WHO's advice tiers (UV index 3–7, 8–10, 11+)". TMD had issued a numbered notice at 15:50 that day (no CAP alert was in force after 08:00), and WHO gives one message from 8 up; 3–7, 8–10, 11+ is ภัยรอบบ้าน's grouping. The owner had said "do not need to believe all".
- *Do this:* check each factual claim in a brief against the source before building on it, say which held and which didn't, and act on what the source says; the principle of the ask usually survives a wrong example.
- *Encoded in:* [APPROACH §37](APPROACH_AND_METHOD.md#37-fitting-the-family-check-the-brief-then-source-what-the-sister-app-needs-v1140) step 1.

**B22. "Unreadable" needs a second look: a script page isn't a refusal.**

- *What happened:* in v1.14.0 rid.go.th was written off as "an empty script page", so RID's advice was cited through news reports. FloodWatch's review asked for the agencies' own documents; opened in a browser, rid.go.th's own news pages (28–30 Sep 2026) had every word needed. DDPM's site really did refuse (a Cloudflare challenge), and that was recorded, not worked around.
- *Do this:* before citing a news report for an agency, open the agency's page the way a reader does (a browser, not only `curl`), name the kind of failure if it still fails, and show the reader which sources are the agency's own and which are news.
- *Encoded in:* [GUIDELINES rule 103](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), [APPROACH §39](APPROACH_AND_METHOD.md#39-a-sister-apps-review-act-on-the-content-record-the-rest-v1142).

**B23. A question's premise is an input too: check it against the agency's own words.**

- *What happened:* ภัยรอบบ้าน asked whether to replace "lift things" with "move people away" for flash floods, because DDPM "usually" says the latter. DDPM's own flash-flood alert (20 Aug 2026) said to lift things; DMR is the agency that says to leave at the signs. Taking the premise as given would have dropped DDPM's own advice; ignoring it would have missed DMR's.
- *Do this:* before choosing an option a sister app offers, read the sources for its premise; answer with what each agency says, and add a field rather than rewrite a line another app checks.
- *Encoded in:* [APPROACH §40](APPROACH_AND_METHOD.md#40-a-sister-apps-question-about-a-line-check-its-premise-then-add-dont-rewrite-v1143), [GUIDELINES rule 101](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**C27. An end date fixes a forgotten switch, not a false one.**

- *What happened:* v1.6.0 gave the rain switch an end date (C16), so "ฝนจะมาอีกระลอก" would stop by itself on 30 Nov. It was still false somewhere every day it was on: one switch for a whole country can't know where rain is coming, and the season told everyone "the water has gone" for half the year.
- *Do this:* a line that states a current condition needs a source for the reader's place; without one, write a line that is true anywhere ("ถ้าน้ำมา บ้านเราพร้อมไหม?") and link the app that knows the place.
- *Encoded in:* [GUIDELINES rule 100](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit); the unit test on the gecko's lines; the build's error on `rainWarningActive`.

**B24. At a limit, say the limit is reached, not passed.**

- *What happened:* the fridge tool marked food "over" at exactly 4 hours (the CDC's limit, correctly) but said "เกิน 4 ชม.แล้ว", "more than 4 hours", which was false at the moment it first showed and read as if the reader was already late. Visitor audit 5 caught it (A11); the logic was right, the word wasn't.
- *Do this:* when a status starts at a limit (`left <= 0`), word it so it is true at the limit and after it: "ครบ 4 ชม.แล้ว" / "4 hours or more". Check each status word at the exact edge value, in both languages.
- *Encoded in:* `kit.json → fridge.parts[].say.over`, `tests/smoke.mjs` (tapping "4 ชม.").

**A12. A score saved before an answer reads as a verdict.**

- *What happened:* opening the home check saved a score of 0 before anything was ticked, so the start screen said "บ้านเราพร้อม 0%" to someone who had only looked. The owner's phone photo showed it; no test had looked at the tile after a first visit.
- *Do this:* show a score only once the reader has answered something; until then keep the tile's plain line. When the owner sends a screenshot, read every word on it as a first-time visitor would.
- *Encoded in:* `main.js` and `kit.js` (the tile shows the score when it is above 0), `tests/smoke.mjs` (the tile before and after one tick), [GUIDELINES rule 105](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**B25. A Thai read starts from the agency's own words.**

- *What happened:* asked to finish the Thai read of the shared flood and UV lines, the first drafts were the reader's own phrasing. The source notes already held the agencies' phrases ("ขอความช่วยเหลือ โทร 1784", "กระแสน้ำไหลเชี่ยว", "ใช้เวลาให้น้อยที่สุด", DMR's "น้ำในลำห้วยมีสีขุ่นข้น มีเสียงดังผิดปกติ"), and one draft change was wrong: "ผิวแพ้ง่าย" is the TMD's own sense, so it stayed.
- *Do this:* before rewording a sourced line, read its sources' notes and prefer their words; change only what reads unclear, and leave lines another app shows (a level's first line) alone unless they are wrong.
- *Encoded in:* [APPROACH §42](APPROACH_AND_METHOD.md#42-a-thai-read-the-owner-hands-over-v1151), [docs/10 §4](10-family.md#4-hand-back-to-ภัยรอบบ้าน-paste-into-a-thai-risk-session).

**C28. A reworded Thai line moves its break.**

- *What happened:* v1.15.1 lengthened the ภัยรอบบ้าน link's line ("น้ำ" → "น้ำท่วม", "ร้อน" → "อากาศร้อน"). The reworded `/flood` and `/uv` lines were looked at on a phone-sized screen, but this one wasn't, and on the owner's Android phone it wrapped inside "ที่เว็บ" ("…ทุกตำบล ที่ / เว็บ ภัยรอบบ้าน"). The smoke test passed: it checks words that must never break, not every phrase.
- *Do this:* after rewording any Thai line, read where it breaks at 320, 360, 393 and 412 px (a short script that reads each character's line top does it in seconds), and add a phrase that splits badly to `keepTogether`.
- *Encoded in:* `config.json → keepTogether` ("ที่เว็บ"), [GUIDELINES rule 105](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**C29. A phrase that can't wrap is a layout bug waiting for a smaller screen.**

- *What happened:* the pages' ⚠️ note was `white-space: nowrap` so that "· ⚠️" wouldn't start a line. The whole sentence then couldn't wrap: `/flood` scrolled 1 px sideways at 320 px for weeks (seen, and called "pre-existing"), and 75–130 px once the text was larger.
- *Do this:* keep together only a word or a symbol pair ("· ⚠️", `keepTogether`), never a phrase; when a screen scrolls sideways by even 1 px, find the element before moving on.
- *Encoded in:* [GUIDELINES rule 107](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), the unit test "text follows the phone".

**D31. A probe that measures during an animation measures the animation.**

- *What happened:* the first choice-sheet probe reported every sheet as scrolling by 0 px: it measured while the sheet was still sliding in. The next run, with a made-up heading, said 2 of 82. Only the run with the real heading and pill, after the animation, matched the recorded 20 of 82.
- *Do this:* finish animations (`getAnimations().forEach(a => a.finish())`) before measuring, build the probe from the app's own pieces, and trust it only once it reproduces a number already recorded.
- *Encoded in:* [APPROACH §44](APPROACH_AND_METHOD.md#44-reproduce-the-recorded-number-first-then-prove-no-change-v1160), the smoke check on `p-meds`.

**D32. A test runner that doesn't wait for async tests passes them unread.**

- *What happened:* the first QR test was `async` (it imported the decoder). `tests/run.mjs` calls each test without `await`, so the test was counted as passed before it ran; a failure would only have surfaced as a stray unhandled rejection.
- *Do this:* keep unit tests synchronous (`createRequire` for a CommonJS package), or make the runner await; and prove a new test can fail by breaking its input once (here, twenty runs removed from a code).
- *Encoded in:* the QR test in `tests/run.mjs`, [APPROACH §45](APPROACH_AND_METHOD.md#45-check-a-printed-artefact-as-paper-v1170).

**D33. Measure paper at the paper's width, and wait for what the code now waits for.**

- *What happened:* the first smoke run of v1.17.0 failed twice on every date. The new print-pack check measured each guide's height with print styles on but in the test's 390 px window, where lines wrap twice as often (328–385 mm "tall", while the real A4 PDF had one guide per page). And an older check counted `window.print()` calls straight after the tap, but since v1.17.0 the print waits for the QR image, so it counted 0.
- *Do this:* check printed output by printing it (`page.pdf()` on A4, count the pages), not by measuring a phone-sized layout; when code is made to wait on purpose, make its test wait for the same thing, never loosen the expectation.
- *Encoded in:* `tests/smoke.mjs` (the print pack check counts PDF pages; the guide print check waits for the call), [GUIDELINES rule 108](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**E13. When a rule changes, search the docs for the practice it replaced.**

- *What happened:* v1.14.0 made "this app states no live conditions" a rule (GUIDELINES rule 100), but the launch kit still ended its seasonal section with "set `forecastStatusUrl` and the recommended mode will follow live rain warnings", eight days later and with FloodWatch, the app it meant, closing.
- *Do this:* when a rule retires a practice, grep the docs for that practice's names (here `forecastStatusUrl`, "rain warning", "live") and rewrite or remove every place that still recommends it, in the same commit.
- *Encoded in:* [04-launch-kit §5](04-launch-kit.md#5-relaunch-every-rainy-season), [KNOWLEDGE §43](KNOWLEDGE.md#43-the-plan-remembers-who-needs-help-the-family-checked-from-live-code-v1171).

**E14. Put an edit with tricky quoting in a script file, not a one-line shell command.**

- *What happened:* on 10 Nov 2026 a `node -e '…'` command that inserted the parents' home strings into `kit.json` (Thai and English with apostrophes, written as `'` inside a single-quoted shell string) was refused by the session's safety check: it couldn't be sure how the shell would read the command, so it couldn't rule out a hidden removal. Nothing ran.
- *Do this:* write such an edit as a small script in the session scratchpad (`Write`, then `node /…/scratchpad/x.cjs`), with absolute paths, and run that. The script is easy to read before running, and has no shell quoting to misread. This is not a way around a refusal of the action itself: if the action is refused, stop and tell the owner ([AGENTS §7](../AGENTS.md#7-environment-notes)).
- *Encoded in:* this entry; the scripts for v1.18.0's docs and strings were written this way.

**D34. A size check that covers the pages must cover the sheets too.**

- *What happened:* v1.16.0 made text follow the phone's setting and added a smoke check at 150 %: the start screen and `/flood` didn't scroll sideways, and every page passed. Visitor audit 6 opened the sheets at the same sizes and found seven running off the side: heat today's worst level 54 px off a 320 px screen, dust today's English "Red" entirely off, the plan's boxes 20 px. A row of four buttons that fits at 100 % has no way to wrap.
- *Do this:* when a change applies everywhere (text size, a font, a breakpoint), list every surface it reaches (pages, sheets, the round, print) and measure each one; for a row of buttons, ask what happens when each button's longest word grows by half. Measure every element's right edge, not only the page's `scrollWidth`: a sheet scrolls inside itself.
- *Encoded in:* the smoke check "no tool sheet runs off the side at 320 px" (7 sheets, both languages), [GUIDELINES rule 110](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**C30. A regular expression written inside a template literal loses its backslashes.**

- *What happened:* the build writes `/print`'s inline script inside a JavaScript template literal. The LINE check was written as `/\bLine\//i`, and the template literal turned `\b` into a backspace character, so the generated page tested for a backspace and threw. The new smoke check (LINE's user agent sees "open in your browser") failed on the first run, before anything shipped.
- *Do this:* in code that generates code, avoid escapes (here `navigator.userAgent.includes(' Line/')`), or double them, and test the generated page's behaviour, not only the generator's source.
- *Encoded in:* `tools/build.mjs` (the print page's script), the smoke check for `/print` inside LINE.

**A13. A reader who asks for bigger text has told you what matters; don't answer by shrinking it.**

- *What happened:* at 125 % text the round's three answers ran below a 320 × 568 screen (53 of 82 English sheets). The quick fix was a smaller answer size at that width, which undoes the reader's own setting. Making room instead (the sheet takes the screen, the item's picture gives way, tighter gaps) took 53 down to 3 with the text at the size chosen.
- *Do this:* when large text overflows, remove what the reader needs least before touching what they asked for; if it still overflows, show that there is more and record the numbers.
- *Encoded in:* [GUIDELINES rule 111](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), the smoke check at 125 %.

**D35. Write the check from the claim, not from one example that looks good.**

- *What happened:* v1.18.2's claim was "at 125 % text, English choice sheets that scroll went from 53 of 82 to 3". The first smoke check for it opened one long English sheet and required it not to scroll; that sheet was one of the 3, and the check failed on all three dates. The push was waiting for the smoke runs, so nothing shipped.
- *Do this:* when the result is a count over a set, the check builds the set and asserts the count and the worst case (Thai 0; English at most 3, under 40 px). And keep holding the push for the full smoke run, even when the stop hook asks for it.
- *Encoded in:* the smoke check "every choice sheet at 320 x 568 keeps 20 px answers…", [APPROACH §49](APPROACH_AND_METHOD.md#49-measure-the-whole-set-before-and-after-and-say-what-still-doesnt-fit-v1182).

**E15. A CI step that downloads needs a time limit and a retry; a red run from it is not the code's.**

- *What happened:* on 11 Nov 2026 CI's Chromium install failed the browser job before any test ran, after the same checks had passed locally on all three dates. The session couldn't re-run it (403), and an empty commit to kick CI is not allowed. The first fix retried the whole install without reading the log (it wasn't available yet); the next run's log showed the real cause, Ubuntu's mirrors not resolving, and that the retry made it worse: `timeout` stopped `npx`, its `apt-get` kept the lock, and the next try failed on that lock.
- *Do this:* read the failing step's log before fixing it; if it isn't available, wait for it rather than guess. Separate what the run needs (the browser) from what is nice to have (fonts), make the second best-effort, kill whole process groups (`timeout -k`), and never retry a package manager blindly. Let a real fix be the push that re-runs CI. And know what the tests silently depend on: the hazard pages' layout checks depend on a system Thai font (Loma) that only that best-effort step installs; CI now warns when it is missing, and an outage that removes it is not chased with more pushes.
- *Encoded in:* `.github/workflows/ci.yml` ("Install Chromium for the pinned Playwright"), [KNOWN_ISSUES F226](KNOWN_ISSUES.md#in-v1182-11-nov-2026).

**D36. A check that passes only with the test machine's fonts is checking the machine.**

- *What happened:* the hazard pages named Kanit but never loaded it, so their Thai used the system's font. The layout checks were tuned on machines with Loma; when Ubuntu's mirrors failed and CI had no Thai font, two of them failed (F226). The product had the same flaw: on phones those pages looked unlike the app.
- *Do this:* when a check fails only on one machine, ask what the page takes from the machine, and make the page bring it (F227). Then prove it by taking it away: run the suite with the font hidden.
- *Encoded in:* [GUIDELINES rule 112](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), the unit test that every plain page carries the four `@font-face` rules.

**D37. When a check covers one example, it can't see the new one.**

- *What happened:* v1.16.0 checked one English choice sheet (the longest then, p-meds) at normal text; v1.18.2 checked every sheet, but only at 125 %. The new lesson's English heading made its sheet scroll by 42 px at 100 %, and no smoke check would have seen it; a scratch probe of every sheet at every size did.
- *Do this:* a check that holds a property for a set measures the whole set at every size it claims, including the default one; when you add to the set, the check covers the addition without anyone remembering to.
- *Encoded in:* the smoke check "text at 100 %: no choice sheet scrolls at 320 x 568" (every sheet, both languages), [GUIDELINES rule 114](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**B26. The tip is what people repeat; one person's symptom must not become everyone's test.**

- *What happened:* the heat mode's first draft of `h-stroke` described an uncle who was very hot, not sweating and confused, and its tip turned that into the rule: "ตัวร้อนจัด เหงื่อไม่ออก สับสน รีบโทร 1669". The DMS says early heatstroke can still come with sweat, and #90 had already recorded the same trap in the guide. The carousel then cut the "why" exactly where the caveat began.
- *Do this:* read the tip and the "why" as the sentence someone will forward; name only the signs the sources share and say where they differ; search KNOWN_ISSUES for the topic before writing; look at the carousel card, which keeps four lines.
- *Encoded in:* [GUIDELINES rule 115](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), [KNOWN_ISSUES F234](KNOWN_ISSUES.md#in-v1190-14-nov-2026).

**D38. A layer that is on is not a layer anyone can see.**

- *What happened:* the heat round's warm glare was wired correctly (the group's opacity rose with the clock), but at 0.5 × 0.55 it was about 0.2 orange: a screenshot at 17 seconds left looked like the start of the round.
- *Do this:* judge a visual effect from a screenshot late in the round, next to the mode it borrows from (dust peaks at about 0.54), not from the attribute that says it is on.
- *Encoded in:* [KNOWN_ISSUES F233](KNOWN_ISSUES.md#in-v1190-14-nov-2026), [APPROACH §52](APPROACH_AND_METHOD.md#52-turn-a-guide-into-a-game-mode-without-new-advice-v1190).

**D39. A test that uses a real name as "unknown" breaks the day the name becomes real.**

- *What happened:* the recommend test proved that unknown ids are ignored with `want: 'heat'`, a guide with no game; the heat mode made it fail.
- *Do this:* derive the "unknown" cases from the data (every guide that has no mode), and keep one id that can never exist.
- *Encoded in:* `tests/run.mjs → "the start screen recommends a mode, a topic and says why"`; and since v1.21.0 the smoke checks "/?mode=… (a guide with no game) is ignored" and "a guide with no game is shared without promising a game", which had named `quake` until it got a game.

**D40. "It fits" on one machine is "it fits by 7 px", and another machine wraps one more line.**

- *What happened:* the heat mode's English sheets passed every check here, then CI's smoke run found `h-stroke` scrolling by 17 px at 125 % text. Measured properly, most heat sheets had 4–13 px of room; CI's Chromium had wrapped one line more.
- *Do this:* measure the room a layout has left, not only whether it overflows, and leave at least a line of it on anything new near a limit.
- *Encoded in:* [GUIDELINES rule 111](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit), [KNOWN_ISSUES F236](KNOWN_ISSUES.md#in-v1190-14-nov-2026).

**B27. A decoy is safe only inside its own story.**

- *What happened:* every mode puts a potted plant out front as a decoy ("leave it"). In the storm mode it would have taught the opposite of `w-loose`, which says to put away anything the wind can blow about.
- *Do this:* when a mode borrows decoys, read each one as that hazard's reader would; if it could be a lesson there, it can't be a decoy.
- *Encoded in:* [GUIDELINES §10 step 6](GUIDELINES.md#10-adding-a-hazard-mode), [KNOWN_ISSUES F240](KNOWN_ISSUES.md#in-v1200-8-dec-2026). The quake mode (v1.21.0) hit it harder: books, the rice bin and the dishes on a high shelf, and the wall clock, were all lessons there, so every decoy had to change ([F242](KNOWN_ISSUES.md#in-v1210-9-dec-2026)).

**D41. A layout looked at in one language at one text size has not been looked at.**

- *What happened:* the eighth mode made seven small start cards; four to a row looked fine in Thai at normal text, and "Earthquake" ran outside its card in English and "แผ่นดินไหว" at 125 % text. No check measured the cards, and it was caught only because the owner asked "anything to improve?" before the push.
- *Do this:* when a set grows (one more card, tile or tab), measure every member in both languages at 100 %, 125 % and 150 % text, by a check that runs every time; a screenshot of the default case proves the default case.
- *Encoded in:* the smoke check "the small mode cards keep their names inside at 320 px…", [GUIDELINES §10 step 7](GUIDELINES.md#10-adding-a-hazard-mode), [KNOWN_ISSUES F244](KNOWN_ISSUES.md#in-v1210-9-dec-2026).

**C31. A `min-height` on a flex child takes away the floor that kept it whole.**

- *What happened:* `.modes` got a `min-height` to hold its space before the script ran. A flex child's default `min-height: auto` stops the column from shrinking it under its content; the explicit value replaced that, so at 125 % text in English the column squeezed the box and the card below covered the new row.
- *Do this:* a box in a flex column that gets a `min-height` also gets `flex-shrink: 0` (or keeps `auto`); test the tap at large text, where the content is tallest.
- *Encoded in:* `app.css → .modes`, the smoke check of the "more games" row at 125 % text, [GUIDELINES rule 116](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**D42. A check that lives in a scratch folder is a habit, not a check.**

- *What happened:* for three releases "no older mode's house changed" and "every sheet keeps a line of room" were scripts in the session's scratch folder, run because I remembered to. When the room script was at last pointed at every sheet, seven older English sheets were 4–9 px from scrolling.
- *Do this:* the second time a scratch probe decides whether a release is safe, move it into the repo as a test with a clear failure message; then run it over everything, not only the new work.
- *And at once:* the same check, on its first run on GitHub's machine, found `h-stroke` 10 px from the edge there (F249). A measurement is true of the machine that made it; let every machine you have run it.
- *Encoded in:* `tools/houses.mjs`, `tests/houses.json`, the smoke check "every choice sheet keeps a line of room", [GUIDELINES rules 111 and 116](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**D43. A margin with no name can't be acted on.**

- *What happened:* after F249 the room check passed on CI with "en 24 px" at 125 % text, exactly its threshold. It printed the least room but not the sheet, and here every English sheet had 31 px or more, so the sheet to shorten could not be found from this machine.
- *Do this:* a check that measures a margin prints the item with the least margin, and the next few, beside the number. When another machine disagrees with yours, act on the item it names.
- *Encoded in:* the smoke check's "closest at 125 %" list; it named `w-play` on its first CI run (F250). [GUIDELINES rule 111](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**D44. `process.exit()` straight after printing can cut the output short.**

- *What happened:* the smoke test printed a line per check and then called `process.exit()`. Read by a terminal or by CI that was fine; read through a pipe by a runner that had three tests feeding it at once, one test's report stopped partway, without its "passed, failed" line, while its exit code said all was well (F251).
- *Do this:* in a script whose output something else reads, write the report in one go and exit in the write's callback (or set `process.exitCode` and let the process end). In the reader, treat a missing summary as a failure, never as a pass.
- *Encoded in:* the end of `tests/smoke.mjs`; `tools/smoke-seasons.mjs` (a date with no count fails); [GUIDELINES §6](GUIDELINES.md#6-testing).

**D45. A redesign isn't seen until every way into the screen is.**

- *What happened:* the new start screen (v1.23.0) was shot at five widths, three text sizes and two languages, all as a newcomer opening `/`. A challenge link hides the gecko and the bubble, which had given the scene its height, so the logo and the tagline sat on top of the house, on the page most shared links open. It was found only by a last look at "what else shows this screen".
- *Do this:* before the first screenshot, list the states a screen can be in (new, returning, everything done, a challenge link, an alert, a link to one mode, "ก+", each season) and shoot them all; then hold the ones that matter with a check.
- *Encoded in:* the smoke check "the start picture…", which also opens a challenge link on two screens; [GUIDELINES rule 118](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**D46. Setting the root font size by script is not the reader's text size.**

- *What happened:* the first screenshots at "150 %" set `html { font-size: 24px }` from the test. Rem sizes grew, but media queries in `em` read the browser's own setting, so the layout for large text never came on and the tiles looked broken when they weren't.
- *Do this:* change the browser's default font size (`Page.setFontSizes` over the DevTools protocol), as the smoke test does. A picture that contradicts a passing check may be the picture's fault: compare how each sets the state.
- *Encoded in:* the smoke test's text-size checks; [KNOWLEDGE §41](KNOWLEDGE.md#41-text-that-follows-the-phone-v1160) names the call.

**D47. "The new version is live" was true for one file.**

- *What happened:* after the v1.23.0 push the check waited for the new `version.js` and then read seven pages; five were still old, and seconds later others were. The first thought was "propagation, wait". The better question was what a visitor gets in between: last release's page with this one's code, tested here, had no working button on the start screen (F256). Every release since the guard of v1.5.1 could have had a window like it.
The first write-up said the window lasted "about five minutes"; the files' own times said 45 seconds.
- *Do this:* when a check wobbles, ask who else sees the wobble, and measure it before writing its size down. Then reproduce that state on purpose (the old page, the new code) before calling it harmless.
- *Encoded in:* the smoke check "last release's page with this release's code…"; [GUIDELINES rule 120](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**D48. A test that loops over what a pattern finds must demand that it finds something.**

- *What happened:* v1.24.0 added one attribute to the pages' numbered lists. The test that checks their numbering looked for the old tag word for word, found no list, looped over nothing and passed. Reading the diff against the test's pattern showed it; the run never would have. A second test had the same hole.
- *Do this:* after `matchAll`, assert the count before the loop. When you change markup, search the tests for the markup you changed.
- *Encoded in:* both tests; [GUIDELINES rule 121](GUIDELINES.md#8-rules-that-come-from-bugs-we-already-hit).

**E17. Read every card that touches a task before building, not only the one you picked.**

- *What happened:* the review sheets were built as pages of the live site from L10's steps. L4, a card about the same review, says "Ask the owner before publishing it anywhere"; it turned up in a search for something else, after the pages were built and before anything was pushed. Pushing to `main` publishes twice: on the site and in the public repository.
- *Do this:* before building, search ROADMAP and HANDOFF for the thing's name ("review sheet") and read every hit. If a card asks for the owner's word, keep the work on a local branch, show it to the owner as files, and ask in so many words; a general "continue" doesn't answer a question that hasn't been asked.
- *Encoded in:* [ROADMAP L4 and L10](ROADMAP.md#l4-review-the-21-flagged-safety-items).

