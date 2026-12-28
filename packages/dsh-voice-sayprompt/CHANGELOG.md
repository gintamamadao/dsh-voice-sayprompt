# Changelog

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
