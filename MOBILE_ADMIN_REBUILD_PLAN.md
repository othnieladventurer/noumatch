# NouMatch mobile admin reconstruction plan

## Goal and scope

Keep the admin as a desktop web application, but make every primary screen answer a question about the mobile product: who joined, who is active, whether discovery leads to conversations, whether people are safe, and whether the app is healthy. The public website and its SEO are outside the primary admin experience. Existing report cases, users, and audit history remain available during the transition.

The default scope is mobile activity. Every metric must state its period, timezone, source, and whether it is measured or estimated. Use Haiti time for operational day boundaries and show the selected timezone in the UI. Do not relabel old web and mobile data as historical mobile activity.

## What exists today

- The admin has users, reports and cases, flagged messages, support conversations, likes, passes, matches, impressions, ranking analysis, email notifications, and a waitlist.
- The API has `User.last_activity`, `DiscoveryDeck`, `ProfileImpression`, likes, passes, matches, conversations, messages, reports, blocks, and case activity logs. These are useful server records for the new dashboard.
- The current dashboard's DAU is inferred from login, impression, like, and message records. It is not a count of mobile app opens. The admin's `app` user filter currently means non-staff accounts, not verified mobile clients.
- The mobile app does not yet send a consistent app-open/session, screen, app-version, platform, error, or push-outcome event stream. Existing impression analytics can fall back to synthetic like/pass data. A new dashboard must label these gaps rather than show invented precision.
- Some ban endpoints simply set `is_active=False`; case activity is logged, but there is no consistent reason, duration, actor, and reversal record for every account restriction.

## New information architecture

| Area | Main questions and actions | Source / work needed |
| --- | --- | --- |
| **Overview** | How many mobile users opened the app today? Where do people stop between registration, discovery, match, and conversation? What needs staff attention now? | New mobile sessions/events plus authoritative server records. One alert and queue panel. |
| **Members** | Find a person; see verification, profile completion, recent activity, discovery usage, interactions, reports, and account state. | Rebuild current user list/detail. Filter by active, restricted, reported, verified, platform, version, and last seen. |
| **Safety queue** | Triage reports, flagged messages, photo/bio review, repeat offenders, and urgent cases. Assign owner, record evidence, decide, and follow up. | Consolidate existing reports, case assignments, flagged messages, and support links. |
| **Discovery** | Are 20 initial profiles sufficient? How many users view, decide, unlock batches, reach 40, or run out of eligible profiles? Is exposure balanced? | `DiscoveryDeck`, impressions, likes/passes/superlikes; add durable unlock and decision events where missing. |
| **Matches & conversations** | Do matches produce first messages and replies? Where does the conversation funnel fail? | Matches and conversation timestamps; aggregate counts by cohort without exposing message bodies by default. |
| **App health** | Which app versions/platforms are active? Are startup, API, image, and notification failures increasing? | Add mobile version/platform and error telemetry; integrate crash reporting if available. |
| **Communications** | Handle support and manage user notifications. Did a push or in-app message send, deliver, and open? | Keep support and email tools; add mobile notification outcomes before claiming delivery metrics. |
| **Admin settings** | Manage discovery/like limits and staff access safely. Who changed what? | Server-owned configuration, role permissions, and audit history. |

### Overview layout

Use a clear desktop shell with a compact sidebar, search, environment label, date range, and last-updated time. The first row shows measured mobile active users, newly verified members, engaged discoverers, matches that reached a conversation, and open critical safety cases. Below it: a registration-to-conversation funnel, a 14/30-day activity trend, a discovery batch panel, and a prioritized safety queue. Every card opens a filtered detail view. Charts need labels and comparisons; empty, loading, error, and stale-data states must be explicit.

## Metric definitions and instrumentation

1. **Mobile active user:** distinct authenticated user with a mobile `app_open` or foreground session in the period. Do not use `last_login` as a substitute. Record platform, OS, app version/build, session ID, event time, and environment. Distinguish Expo Go/development traffic from release builds.
2. **Activation funnel:** registration started -> OTP verified -> profile ready -> first discovery view -> first decision -> first match -> first message -> first reply. Show counts and conversion for the same signup cohort; do not divide unrelated daily totals.
3. **Discovery:** initial 20 assigned, profiles actually viewed, distinct decisions, number of 5-profile unlocks, profiles assigned up to 40, users blocked at a threshold, users with no eligible profiles, and like-cap usage. Keep grid/list as a dimension, not two separate user totals.
4. **Connection quality:** matches per active discoverer, share of matches with a first message, share with a reply, median time to first message/reply, and seven-day conversation continuation. Count user messages, excluding admin/support/system traffic.
5. **Safety:** new/open/overdue reports, time to first review and resolution, repeat reports, restrictions issued/reversed, and appeals. Blocks are a signal, not proof of misconduct.
6. **Health:** crash-free sessions and error rate by version/platform, API failure rate and latency for critical mobile endpoints, image upload failure, and push delivery/open rate only where delivery/open receipts exist.

Create a small allowlisted mobile event schema for app/session and funnel steps. Give events an idempotency key and server timestamp. Use existing database rows as the source of truth for likes, passes, matches, messages, bans, and reports; avoid duplicate client counts. Send only the event properties needed for aggregates, without message content, passwords, OTPs, or precise location. Index by event type, time, user, version, and environment. Build daily rollups and a retention policy before high-volume collection on SQLite. Start mobile-only history at the instrumentation release date and mark earlier periods as unavailable.

## Member and moderation workflows

- The member detail becomes a single timeline: signup/verification, profile edits, discovery decisions, matches, reports, restrictions, and support contact. Show counts first; require a case or explicit role to open sensitive conversation content.
- Replace overlapping ban/deactivate endpoints with one moderation action service. Support warning, temporary suspension, permanent ban, and reinstatement. Require reason, duration, case/evidence reference, actor, timestamp, and confirmation. Protect staff accounts and self-actions. Enforce restrictions at authentication and discovery endpoints and revoke active sessions when required.
- Record every admin mutation in a general audit log, including previous/new state and reversal links. Keep the existing case activity log and link it to the account action rather than duplicating free-text notes.
- Make the safety queue sortable by severity and age, with assignment, status, due time, and a clear next action. Preserve report evidence and an appeal/review path. Show sensitive content only to authorized moderators.
- Separate roles: analyst (aggregate read-only), support (assigned tickets), moderator (cases and restrictions), and superuser (configuration and staff). Enforce permissions in the API, not just the sidebar.

## Keep, merge, and retire

| Decision | Existing areas |
| --- | --- |
| **Keep and rebuild** | User management/detail, reports and report cases, flagged messages, support conversations, interactions, impressions. |
| **Merge** | Swipe stats, impressions, ranking, and performance into **Discovery**; matches and conversation totals into **Matches & conversations**; separate message pages into **Safety** or **Communications** based on purpose. |
| **Move to secondary tools** | Waitlist and email template management, if still used for mobile onboarding and notifications. |
| **Remove from primary navigation** | SEO/landing-page metrics, redundant total-user/active-today pages, raw ranking-score leaderboards, duplicated ban controls, and unrestricted browsing of private user conversations. |

Removing a page means removing its navigation and replacing any needed workflow first. Do not delete underlying records or API endpoints until their consumers and retention needs are checked.

## Delivery phases and acceptance gates

| Phase | Implementation | Done when |
| --- | --- | --- |
| **1. Baseline and contract** | Inventory current routes/endpoints; define mobile event names, metric formulas, timezone, source labels, roles, and page wireframes. Identify datasets that are web-only or mixed. | Every proposed metric has a numerator, denominator, source, and known data gap. Current moderation tasks have a destination in the new navigation. |
| **2. Instrument and secure** | Add mobile session/funnel events, app version/platform, error collection, server rollups, moderation action model/service, audit log, and role permissions. | A test mobile session appears in admin without being counted twice; actions persist across reload; ban/reinstate and permission tests pass. |
| **3. New shell and overview** | Build the new navigation, design tokens, responsive admin layout, overview APIs, filters, charts, drill-downs, and explicit loading/error states. | Overview numbers reconcile with source records for the same period and exclude development/test traffic by default. |
| **4. Operations** | Rebuild Members, Safety queue, member detail, support, and the action drawer. Migrate existing report cases and links in place. | Staff can complete a report-to-action workflow with an actor/reason audit trail and no loss of existing case history. |
| **5. Product intelligence** | Add Discovery, Matches & conversations, App health, and Communications pages. Add alert thresholds for safety backlog and app failures. | Unlock, decision, first-message, reply, and version/error metrics match sampled records; missing telemetry is visibly marked. |
| **6. Cleanup and release** | Remove obsolete navigation, retire duplicate APIs after usage checks, performance-test queries, and roll out to staging before production. | No broken admin deep links; role checks and audit tests pass; key pages load within the agreed budget on realistic data. |

## Recommended first build slice

Start with the new shell, **Overview**, **Members**, and **Safety queue**, backed by accurate mobile session tracking and the unified moderation audit. This gives staff immediate operational value. Discovery and conversation analytics follow once the app events and cohort definitions are trustworthy.
