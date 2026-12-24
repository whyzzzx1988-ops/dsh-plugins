# Desktop client appearance patches

Read this when an external plugin modifies the DSH Desktop client's appearance —
composer or toolbar layout, skins, CSS overrides — or when such a patch must be
verified after a hot reload. Complete [contract discovery](contract-discovery.md)
and read [client-extensions.md](client-extensions.md) first; the version and
client-bundle contract rules still apply.

## Evidence-first loop

1. **Anchor the defect in the user's screenshot.** Record which state is shown
   — docked composer in an existing conversation vs. hero composer in a new
   conversation — the observed window width, which controls are misplaced, and
   where the user says they belong. Do not infer the state from the
   conversation title; a screenshot of a conversation shows a docked input bar
   even when the open question is about the hero card.
2. **Gather both layers before editing.**
   - Host structure: read the host component's source markup and CSS module
     (for example by extracting the packaged host app/module) to learn the real
     row and group wrappers, hashed class names, and default flex/wrap behavior.
     Hashed class names are version-specific, so anchor selectors on stable
     structure, existing data attributes, or attribute selectors instead of
     copying a hash into a new rule.
   - Installed skin and appearance plugins: read the compiled client JS/CSS of
     every skin or plugin that injects rules into the same container. The
     displacement may come from their reflow rule or from your own previous
     patch, not only from the host.
   - Your previous patch version: diff the rules shipped earlier to find the
     exact declaration (fixed `order`, `flex: 0 0 100%` full-width lock, forced
     wrap direction) that moved the control.
3. **Make a minimal adaptive fix in the external plugin.** Preserve the host's
   grouping and wrap as a whole only when space runs out — for example reset
   the moved group's `order` to `0`, size it with `flex: 0 1 auto`, and allow
   `flex-wrap: wrap` on the row instead of pinning one group to a full-width
   row. Do not hard-code pixel positions or a single button's coordinates;
   keep the patch scoped to the plugin's own style injection.
4. **Keep the rollback path.** Save a timestamped copy of the previous client
   file before editing (for example `client.js.bak-<date>`) and record the
   one-line restore command. Name the backup in the completion report.

## Evidence layers are independent

Do not let one layer stand in for another:

| Evidence | Proves | Does not prove |
| --- | --- | --- |
| Syntax check (`node --check`) | File parses | Rule is correct, loaded, or effective |
| Hot-reload or refresh call returned | Call was accepted | New code reached the page |
| Refresh log new entry | That reload path ran | Client hot-swap executed if it logs elsewhere |
| Runtime screenshot of the real page | Layout in that state | Other states (for example hero) or future upgrades |

An unchanged or missing refresh-log entry is not proof the client patch failed:
the hot-replacement path may write a different log or none. Conversely, a log
entry does not prove the page layout changed. Close the loop with a runtime
screenshot of the exact state that had the defect and, where the user must act
(for example opening a new conversation to reach hero), ask the user to confirm
acceptance. Only actual page confirmation plus user acceptance counts as
effective.

## Verification and closure

1. State the verification target in the screenshot: the same composer state the
   defect was reported in, and explicitly name states that remain untested.
2. Confirm the screenshot shows every control restored to the intended group and
   the trailing controls uncompressed — not merely that the page loaded.
3. On user acceptance, update the plugin's README or description from the old
   behavior to the current one, and restate the rollback file. A document that
   still describes the previous forced-row layout misleads the next update.
4. In the final report, separate verified states from unverified boundaries
   (for example hero with a long draft) and never claim full completion from a
   partial screenshot.

## Pitfalls seen in practice

- Blindly re-patching one button's position without reading the host row
  structure and installed skin rules; the real cause was the previous patch's
  own `order` plus full-width lock separating the trailing control.
- Taking the hot-reload call's return or a stale refresh log as proof the new
  build is live.
- Using a docked-composer screenshot as evidence for a hero-card fix.
- Leaving the README on the old layout description after changing the rule.
- No backup, so a failed attempt cannot be reverted quickly.

Case parameters such as plugin directory, class hashes, window width, and
control labels are illustrative only; rediscover them for the current DSH
version.
