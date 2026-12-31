# Changelog

## 0.8.0 — 2026-12-31

- Add an opt-in local debug log (`debugLog`, default off). When enabled, each transcription handled by SayPrompt records whether each pipeline stage succeeded, timing, character counts, recognizer and model ids, outcome codes and panel actions (recognition, optimization, fidelity repair, length compression, panel ready, confirm/dismiss, re-optimize). Records never contain transcript text, optimized text, audio, conversation content or settings, are stored only in this browser under `voice-prompt-optimizer:debug-log:v1`, and are capped at 100 records / 100,000 characters. Settings → Global materials → Debug log shows the records, the switch, export JSON and a two-step clear.
- Rewrite README "Privacy and data" around an explicit **data sent to the model** list: automatic transcription optimization (including fidelity/length repair inputs), re-optimizing the full current text, current-session analysis, the 5 most recent chats and local voice samples. Clarify that re-optimizing sends the whole current draft when it is plain text.
- Add two-step clear controls for locally stored session notes and the conversation glossary cache (Global materials → Voice samples → Local session notes and analysis cache). Voice samples, the global prompt, the glossary and the debug log are untouched.
- Add a visible degradation notice at the top of the settings page when the completion panel bridge cannot attach to the current DSH Voice input interface or when the authenticated Host routes do not answer. It names what still works (official transcription, optimization, manual sending) and what may fail (re-optimize, session notes, glossary analysis).
- Extend the local data budget with a 100,000-character debug-log quota; the five per-key quotas still sum to a fixed total (now 1,600,000 characters) and excess is trimmed oldest-first on write and load.
- Fix session-context pairing for quick consecutive transcriptions: the Host now keeps a bounded FIFO queue of contexts synced by the Client instead of one global slot. An empty context also consumes its own slot, so a transcription with no session notes no longer clears or steals another session's context; stale entries older than 60 seconds are dropped and the queue is capped at 16 entries. Each SayPrompt transcription still consumes exactly one entry in order and no context crosses into a later transcription.
- Add tests for debug trace validation, local debug-log caps/append/export/clear, Host debug metadata (on by default off, no text), bridge stripping and stage recording, settings debug tab/clear controls, degradation notice, session-cache clearing, and the status route's optional `debugLog` flag. Update README, locale descriptions, upgrade checklist and package version.

## 0.7.0 — 2026-12-31

- Add a low-touch **Original** action to the completion panel when the optimized text differs from the pre-optimization text. It expands inline to show the pre-optimization text (after glossary replacement and optional local filler cleanup) and can restore it with one click; re-optimization does not move this baseline. The text is carried by transient `saypromptCompletion` metadata, which the browser bridge strips before the official Voice input sees the result.
- Upgrade fidelity validation from "fall back immediately" to one targeted repair pass: when a protected number, URL, e-mail, path or filename is missing, the same configured model is asked once to restore the missing pieces; if they are still missing or the repair answer is unusable, the pre-optimization text is kept. A successful repair shows a quiet green line with the restored count, and a failed repair shows the missing count in the existing error slot.
- Add an internal relative length guard: rewrites longer than `min(maxOutputChars, max(200, source × 2.5))` get one compression pass; still-too-long results fall back to the pre-optimization text. Fidelity repair and length compression each add at most one model call, only when triggered, and share the existing `timeoutMs` budget.
- Protect structured composer drafts: when the official draft contains reference chips, attachments or a command chip (reported through the official InputState metadata), the completion panel shows and edits only the inserted transcript. The bridge records the pre-insertion snapshot and insertion span, verifies the before/after draft change, and writes changes back through the official `input.actions.insertText` range replacement instead of replacing the whole draft with `setDraft`. If the span cannot be verified or the API is unavailable, the panel degrades to read-only with a quiet hint and keeps sending through the official draft. A stale structured range reports a dedicated "draft changed" error.
- Add optional local filler-word cleanup (`cleanFillers`, default off, one checkbox in Basic settings). It removes only standalone sentence-initial / post-punctuation Chinese fillers (`嗯/呃/唔`) and English `um/uh/erm` before the model call, and still applies when the model falls back; it does not call a model, add storage or use the network. Mid-sentence or meaning-bearing words such as 「那个」 are left untouched.
- Add focused tests for filler cleanup, fidelity repair success/fallback, relative length compression/fallback, completion metadata stripping and before-text display, structured span mapping/replacement/read-only/stale-range fallback, and the new panel/settings UI. Update README, upgrade checklist and package locale metadata.
- Reorganize the completion flow into small modules without changing behavior: `publish-contract.ts` (shared types), `draft-edit.ts` (pure structured-draft detection and detect/clipboard span mapping), `error-keys.ts` (pure localized-key mapping), `publish-dialog.ts` (React completion view) and `rewrite-policy.ts` (relative length policy). The bridge and optimizer now depend on pure helpers rather than view code.

## 0.6.0 — 2026-12-30

- Add a browser-local glossary analysis cache. Recent-conversation analysis now stores each conversation's content fingerprint, summary and suggestions under `voice-prompt-optimizer:session-glossary-cache:v1`, reuses unchanged conversations without calling the model, and sends only new or content-changed conversations (still analyzed in batches per conversation). Sessions that succeed with no suggestions are cached too; failed sessions are not cached and retry on the next click.
- Make voice-sample glossary suggestions incremental. Samples are fingerprinted under `voice-prompt-optimizer:sample-glossary-cache:v1`; only new or content-changed samples are sent to the model (a changed `finalText` counts as changed content), and cached pending suggestions are passed to the model to avoid duplicates and merged into the result. Clearing voice samples also clears this cache.
- Show a short status line after each analysis with how many conversations or samples were reused from the local cache and how many were newly analyzed, and mention the cache in the settings hints and README.
- Cache records contain only content fingerprints, summaries and glossary suggestions — never raw conversation text or sample text — and stay in the current browser profile. README privacy and limits are updated accordingly.
- Add fixed per-key localStorage quotas totaling 1,500,000 characters: voice samples 800,000 (max 300 records), session profiles 400,000 (max 50 profiles, summary capped at 600 characters), session glossary cache 200,000 and sample glossary cache 100,000. Writes keep the newest data and drop the oldest first; existing oversized data is normalized once when the plugin loads. Storage quota failures remain non-fatal.

## 0.5.1 — 2026-12-30

- Rewrite the README as a shorter, task-oriented guide: add explicit steps for opening SayPrompt settings, separate everyday usage from global materials and privacy, and condense configuration and known limitations.
- Simplify the plugin description shown in DSH and the marketplace entry, and trim verbose in-app hints without changing behavior.
- Add one visible notice at the top of the SayPrompt settings page stating that prompt processing and optimization (including re-optimization, session notes and glossary suggestions) call the configured model and consume API tokens.

## 0.5.0 — 2026-12-30

- Add opt-in, local-only voice sample recording (`recordSamples`, off by default). When enabled under **SayPrompt settings → Global materials → Voice samples**, this browser stores each transcription's raw ASR text, initial SayPrompt-optimized text, optimization outcome/fallback code, and the user message actually sent (via official session events, with panel confirm as a fallback). Nothing is uploaded, logged, or appended to session events.
- Add the **Global materials** settings category with three tabs: **Global prompt**, **Glossary**, and **Voice samples**. The extra global prompt and Glossary are edited as drafts and saved explicitly (the built-in default prompt is shown read-only and always active); glossary entries are structured editable rows with validation (both columns required and different, at most 100 entries / 4000 characters), suggestions are selectable and only chosen entries are added to the draft, and the Voice samples tab shows record count, character count, last-recorded time, JSON export (`sayprompt-voice-samples/v1`), and two-step clear. Records live in `localStorage` under `voice-prompt-optimizer:samples:v1`, capped at 300 entries / about 1.5 million serialized characters, dropping the oldest first.
- The Host attaches raw/optimization metadata to a transcription result only when recording is enabled; the Client bridge strips that metadata before returning the result to the official Voice input.
- Change glossary suggestions into a checkbox-style selectable list. All suggestions start unselected; clicking an entry selects it and clicking again deselects it. **Apply selected (N)** is disabled until at least one entry is chosen and only adds the selected entries to the glossary draft (the user still presses **Save glossary** to persist). Large suggestion lists scroll inside a fixed-height area instead of stretching the page.
- Clarify what "Global prompt" means in Settings → Global materials → Global prompt. Because the built-in default prompt is selected by the Optimization style (Prompt or Light edit) and is always active, the tab now shows the currently effective built-in prompt, its style, a read-only view of its full text and a shortcut to change the style. The editable field is renamed **Extra global prompt (optional)**; an empty field states that only the built-in default prompt is used, and saving appends to it without replacing the built-in rules.
- Add a proactive **Suggest from the 5 most recent chats** action to the Glossary tab, alongside suggestions from local voice samples. A new owner-only `POST /api/voice-prompt-optimizer/glossary-from-sessions` route reads all valid turns of up to the 5 most recent valid human conversations through `sessionQuery.listSessions()` / `readSession()` (skipping blank and `origin: subagent` sessions) without truncating conversation text, splits them into sequential batches of about 12000 characters while keeping every character, and asks the configured optimization model once per batch only when the user clicks the button. Each analysis call gets at least a 60-second timeout budget (or a larger configured `timeoutMs`), session history reads happen in small concurrent batches, and suggestions from completed batches are merged and deduplicated while excluding existing glossary sources and targets. If some batches fail, completed suggestions are still shown with a `partial` flag and a localized warning; the analysis can be cancelled. Suggestions are shown as a scrollable checkbox-style list; the user selects entries and presses **Apply selected (N)**, then **Save glossary** to persist them.
- Slim down the completion panel to focus on the current transcription: title, editable text, **Re-optimize text**, a small **Session notes** chip with a configured/unconfigured status dot, and the fixed **Not now / Confirm & send** footer. Session organization and global glossary/sample management are no longer embedded in the main panel.
- Add a separate non-modal **Current session notes** dialog opened from the chip. It shows saved session notes in `Outline / Terms / Prompt` tabs, labels itself "This session only" with a configured/unconfigured badge, and offers **Organize this session / Regenerate** plus **Apply to this session**. Generated results are previewed in tabs and are saved only when applied. Closing the dialog or pressing Escape returns to the completion panel without losing edited text; Escape closes only the topmost layer.
- Session notes read all valid user/assistant text turns of the current session (through Host `sessionQuery.readSession(sessionId)` or the live session, up to the latest 200 messages / 120,000 characters), generate a session-only `outline`, `terms` list and `prompt` through the configured optimization model, save the applied profile per `sessionId` in local storage (`voice-prompt-optimizer:session-prompts:v1`, up to 50 sessions) and sync it to the Host. Subsequent transcriptions and re-optimizations in that session include the session prompt after the global prompt and send the outline/terms as `<session_context>`; the global `globalPrompt` and glossary are never modified.
- Glossary suggestions analyze up to 30 recent local voice samples for new `from => to` entries, capping each field at 4000 characters and the request at 120000 characters (newest samples first) to match Host validation. Applying selected suggestions only adds them to the glossary draft; nothing is written to `glossary` until **Save glossary**. Analysis failure shows a localized error and keeps the draft and saved config unchanged.
- Replace the old `learn` apply route with settings-form saves: remove `POST /api/voice-prompt-optimizer/apply-learn`, its client API and the Host `configEditor` write path. Keep owner-only `status`, `reoptimize`, `learn` (local-sample suggestions), `glossary-from-sessions` (batched recent-conversation suggestions), `session-prompt` (whole-session analysis) and `session-context` (per-transcription session context sync) routes.
- Remove the deprecated optional conversation-context picker: `contextEnhancement` config, the selectable history list, the "re-optimize with selected context" action, and the `messages` field in re-optimize requests are gone. Whole-session notes and session prompts now cover using conversation context.
- Localize the new settings tabs, validation and analysis states, and session notes dialog; add tests for explicit global saves, structured glossary editing, checkbox selection, batched conversation glossary and partial-batch states, sample stats/clear/cancel, session dialog tabs, preview/apply/sync, Escape layering and the slimmed main panel. Keep tests independent of a real microphone or network.
- Update README, locale metadata, upgrade checklist, shared styles, tests, and package version.

## 0.4.0 — 2026-12-29

- Change the completed-transcription dialog from a full-screen modal into a non-blocking floating panel anchored to the top-right corner. There is no backdrop/mask and the rest of the page stays clickable, so the official composer, microphone, attachments, references, and commands remain usable while the panel is open; the Tab focus trap is removed and the transcribing state no longer steals focus.
- Sync the panel textarea with the official composer draft in both directions: edits write back to the draft on blur without submitting or closing, external draft changes update the panel unless its textarea is focused, and an empty official draft (for example after the official send) closes the panel.
- Continue recording directly through the official microphone while the panel is open; new transcripts merge into the official draft and the panel shows the updated combined text once ready.
- Keep the panel above the official composer card by measuring `[data-composer-card]` (preferring the entry matching `data-composer-session`) and re-measuring on window and composer size changes, so tall panels or growing drafts never cover the official input; fall back to a compact top-right panel capped at about half the viewport height when the composer cannot be located.
- Turn the action buttons into a fixed footer outside the scrollable body, so **Confirm & send** / **Not now** (and **Hide** while transcribing) stay visible even when the panel content overflows; compact the conversation-context list to an ~88px scroll area, lower the textarea minimum height, and tighten spacing to keep the panel small.
- Scope Escape handling to the panel so Esc in the official composer is no longer intercepted; restore focus only when focus is still in the panel or body.
- Update README, locale metadata, upgrade checklist, tests, and package version.

## 0.3.0 — 2026-12-28

- Improve the built-in `prompt` / `polish` instructions so the model can use the glossary and selected conversation messages to repair clearly misrecognized proper nouns, product/project names, technical terms, acronyms, and names without inventing new information.
- Add `globalPrompt` for a user-configured global optimization direction applied to every initial and context-aware pass.
- In the completed-transcription dialog, load recent user/assistant text messages from the current conversation, select one or more, and re-optimize the current text with them through an authenticated owner-only Host route. Only selected messages and the current text are sent; failures keep the current text and show a localized reason.
- When the composer draft already contains text, the completed-transcription dialog now shows the combined draft (existing input text plus the voice transcript); edits, re-optimization, confirm, and dismiss operate on that complete text instead of only the transcript.
- Pressing Enter in the completed-transcription dialog now sends the edited text immediately, including when focus is on the dialog itself; Shift+Enter inserts a newline and Ctrl/Cmd+Enter still confirms.
- Add a direct **Re-optimize text** action in the completed-transcription dialog that optimizes the entire displayed text (including pre-existing composer text plus the voice transcript) without requiring selected conversation context.
- Gate the completion dialog to transcriptions handled by SayPrompt while optimization is enabled: the Client checks the new owner-only status route and passes through official-recognizer transcriptions (and disabled optimization) without showing the dialog.
- Closing the completed-transcription dialog with **Not now** or Escape now writes any edited popup text back to the composer draft (without sending) before hiding; blank or unchanged edits leave the draft untouched.
- Update settings page fields, locale metadata, README, upgrade checklist, defaults, tests, and package version.

## 0.2.5 — 2026-12-28

- Refresh npm package metadata so the npmjs.com package page displays the packaged README. No functional changes.

## 0.2.4 — 2026-12-28

- Rename the package and repository to `dsh-voice-sayprompt` with the brand name **SayPrompt** (provider display name and settings page title updated; internal provider id stays `voice-prompt-optimizer` so existing config keeps working), and move the plugin into its own standalone pnpm workspace repository.
- Add npm publishing metadata: `repository`/`homepage`/`bugs`, `files`, `publishConfig`, and a `prepack` build so the published tarball ships prebuilt `dist/`.
- Update README install and development instructions for npm/plugin-market installation and the standalone workspace.

## 0.2.3 — 2026-12-27

- Make the completed-transcription dialog editable: the ready state now shows a focused `<textarea>` instead of read-only text, and **Confirm & send** submits the user-edited text through the official `conversation.input` facade.
- When the official Voice input already inserted the transcript into a draft with surrounding text, confirmation replaces only that transcript in the draft and keeps the prefix/suffix; if the draft is empty or no longer contains the transcript, the edited text becomes the draft.
- Trimmed-empty edited text disables the confirm button and is refused by the bridge; Ctrl/Cmd+Enter inside the editor also confirms.
- Hiding/Not now/Escape still close only the dialog and keep the draft; error states preserve the user's edits.
- Add tests for the bridge state machine and dialog UI.

## 0.2.2 — 2026-12-27

- Add a recording-finish confirmation flow on the Client: show a modal with an indeterminate progress state while the official speech recognition and prompt optimization run.
- When the official Voice input inserts the final transcript into the composer, the modal shows the resulting text and offers **Confirm & send** (submits the current composer draft through the official per-session input facade) or **Not now** (keeps the draft for editing/manual sending).
- The progress modal can be hidden with its button or Escape; hiding it leaves the official Voice input toolbar and draft behavior untouched.
- Add tests for the bridge state machine and modal UI.

## 0.2.1 — 2026-12-27

- Widen `engines.dsh` to accept DSH 0.4.0-rc.1 (as well as 0.3.0-rc.4).
- DSH 0.4.0-rc.1 left the `speechToText`, `llm`, `agentDefaultModel`, and settings APIs this plugin uses unchanged; no runtime code change was needed.

## 0.2.0 — 2026-12-20

- Add a DSH Settings page backed by the official `configForms` service and a volatile Config schema.
- Add `glossary` (one `wrong => preferred` per line) with literal local replacement before the model call.
- Add `fidelityCheck`: keep the source transcript if a number, URL, e-mail, path, or filename disappears.
- Expose `enabled`, `style`, model route, timeout, limits, glossary, and extra instructions in the settings page.
- Fix the provider label to be language-neutral (`Voice Prompt Optimizer`).
- Add tests for fidelity, glossary, config live-updates, and client settings registration.

## 0.1.0 — 2026-12-20

- Initial official-speech-provider wrapper with one prompt-optimization pass.
- Add the wrapper to the official speech-to-text autoOrder.
- Fall back to the raw transcript on model error, timeout, empty output, or overlong output.
