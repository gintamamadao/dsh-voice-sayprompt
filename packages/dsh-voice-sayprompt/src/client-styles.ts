/** Styles shared by the SayPrompt settings section and completion overlays. */
export const CSS = `
.vpo-settings { color: var(--dsw-alias-label-primary); max-width: 760px; padding-bottom: 24px; font-size: 13px; line-height: 1.55; }
.vpo-settings h2 { font-size: 18px; line-height: 1.3; margin: 0 0 6px; font-weight: 600; }
.vpo-lead { color: var(--dsw-alias-label-secondary); margin: 0 0 16px; }
.vpo-usage-notice { margin: -6px 0 14px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; }
.vpo-card { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 14px 16px; margin: 12px 0; }
.vpo-card h3 { font-size: 14px; margin: 0 0 4px; font-weight: 600; }
.vpo-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
@media (max-width: 620px) { .vpo-grid { grid-template-columns: 1fr; } }
.vpo-field { display: flex; flex-direction: column; gap: 5px; margin: 8px 0 12px; }
.vpo-label { font-weight: 500; }
.vpo-hint { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.vpo-input, .vpo-textarea, .vpo-select { width: 100%; box-sizing: border-box; font: inherit; color: inherit; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); border-radius: 6px; padding: 6px 8px; }
.vpo-textarea { min-height: 72px; resize: vertical; }
.vpo-check { display: flex; align-items: flex-start; gap: 8px; margin: 8px 0 12px; }
.vpo-check input { accent-color: var(--dsw-alias-brand-primary); width: 16px; height: 16px; margin: 2px 0 0; flex: none; }
.vpo-notice { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); border-radius: 8px; padding: 8px 10px; margin: 8px 0; }
.vpo-settings .vpo-notice { position: sticky; top: 8px; z-index: 2; }
.vpo-ok { color: var(--dsw-alias-state-success-primary); }
.vpo-err { color: var(--dsw-alias-state-error-primary); }
.vpo-muted { color: var(--dsw-alias-state-idle-primary); }

.vpo-settings-tabs { display: flex; gap: 22px; margin: 0 0 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.vpo-settings-tab { position: relative; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 13px; font-weight: 500; padding: 8px 2px 10px; cursor: pointer; }
.vpo-settings-tab:hover { color: var(--dsw-alias-label-primary); }
.vpo-settings-tab.active { color: var(--dsw-alias-label-primary); font-weight: 600; }
.vpo-settings-tab.active::after { content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; border-radius: 2px 2px 0 0; background: var(--dsw-alias-brand-primary, #2563eb); }
.vpo-settings-tab:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 2px; }

.vpo-global-intro { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 0 0 12px; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
.vpo-scope-badge { display: inline-flex; align-items: center; gap: 6px; padding: 2px 9px; border-radius: 999px; background: rgba(22, 163, 74, .1); color: var(--dsw-alias-state-success-primary, #15803d); font-size: 11.5px; font-weight: 600; white-space: nowrap; }
.vpo-scope-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.vpo-global-tabs { display: flex; gap: 4px; padding: 3px; background: var(--dsw-alias-bg-layer-1, #f1f4f8); border-radius: 9px; width: fit-content; max-width: 100%; overflow-x: auto; margin-bottom: 12px; }
.vpo-global-tab { display: inline-flex; align-items: center; gap: 6px; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; font-weight: 600; padding: 6px 13px; border-radius: 7px; cursor: pointer; white-space: nowrap; }
.vpo-global-tab:hover { color: var(--dsw-alias-label-primary); }
.vpo-global-tab.active { background: var(--dsw-alias-bg-layer-2, #ffffff); color: var(--dsw-alias-label-primary); box-shadow: 0 1px 3px rgba(15, 23, 42, .1); }
.vpo-global-tab:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 1px; }
.vpo-count { display: inline-grid; place-items: center; min-width: 18px; height: 17px; padding: 0 5px; border-radius: 999px; background: rgba(100, 116, 139, .16); color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-weight: 650; }
.vpo-global-tab.active .vpo-count { background: rgba(37, 99, 235, .12); color: var(--dsw-alias-brand-primary, #2563eb); }
.vpo-global-pane { display: flex; flex-direction: column; gap: 10px; }
.vpo-global-field-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.vpo-global-field-head label { font-size: 12.5px; font-weight: 600; }
.vpo-default-prompt { display: flex; flex-direction: column; gap: 7px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.vpo-default-prompt-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.vpo-default-prompt-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12.5px; font-weight: 600; }
.vpo-default-prompt-tag { display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 999px; background: rgba(37, 99, 235, .1); color: var(--dsw-alias-brand-primary, #2563eb); font-size: 11px; font-weight: 600; }
.vpo-default-prompt-hint { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.5; }
.vpo-default-prompt summary { cursor: pointer; color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 500; user-select: none; }
.vpo-default-prompt summary:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 2px; border-radius: 3px; }
.vpo-default-prompt-text { margin: 8px 0 0; padding: 10px 12px; max-height: 180px; overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-primary); }
.vpo-global-prompt { min-height: 140px; resize: vertical; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; padding: 9px 11px; font: inherit; font-size: 13px; line-height: 1.65; color: inherit; width: 100%; box-sizing: border-box; }
.vpo-global-prompt:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: -1px; border-color: var(--dsw-alias-brand-primary, #2563eb); }
.vpo-global-meta { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.vpo-global-counter { color: var(--dsw-alias-label-secondary); font-size: 11.5px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.vpo-global-state { color: var(--dsw-alias-state-success-primary, #15803d); font-size: 11.5px; }
.vpo-global-state.is-dirty { color: var(--dsw-alias-state-warning-primary, #b45309); }
.vpo-global-footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l1); }
.vpo-global-footer-left, .vpo-global-footer-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.vpo-publish-btn { font: inherit; font-size: 13px; line-height: 20px; padding: 6px 14px; border-radius: 8px; cursor: pointer; border: 1px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-primary); }
.vpo-publish-btn:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, .06)); }
.vpo-publish-btn-primary { border-color: var(--dsw-alias-brand-primary, #2563eb); background: var(--dsw-alias-brand-primary, #2563eb); color: #ffffff; }
.vpo-publish-btn-primary:hover { background: var(--dsw-alias-brand-primary, #2563eb); filter: brightness(.95); }
.vpo-publish-btn-ghost { border-color: transparent; background: transparent; color: var(--dsw-alias-label-secondary); }
.vpo-publish-btn-ghost:hover { color: var(--dsw-alias-label-primary); }
.vpo-publish-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 2px; }
.vpo-publish-btn:disabled { cursor: not-allowed; opacity: .45; filter: none; }

.vpo-terms-labels, .vpo-term-row { display: grid; grid-template-columns: 1fr 22px 1fr 28px; align-items: center; gap: 8px; }
.vpo-terms-labels { color: var(--dsw-alias-label-secondary); font-size: 11px; }
.vpo-terms-labels span:nth-child(2) { text-align: center; }
.vpo-terms-list { display: flex; flex-direction: column; gap: 6px; max-height: 190px; overflow: auto; }
.vpo-term-input { width: 100%; box-sizing: border-box; height: 32px; padding: 0 9px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-base); color: inherit; font: inherit; font-size: 12.5px; }
.vpo-term-input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: -1px; border-color: var(--dsw-alias-brand-primary, #2563eb); }
.vpo-term-arrow { text-align: center; color: var(--dsw-alias-label-secondary); font-size: 13px; }
.vpo-icon-btn { display: inline-grid; place-items: center; width: 28px; height: 28px; border: 0; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary); font-size: 16px; line-height: 1; cursor: pointer; }
.vpo-icon-btn:hover { background: rgba(220, 38, 38, .1); color: var(--dsw-alias-state-error-primary, #dc2626); }
.vpo-icon-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 1px; }
.vpo-add-term { align-self: flex-start; height: 30px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; font-weight: 500; padding: 0 11px; cursor: pointer; }
.vpo-add-term:hover { border-color: var(--dsw-alias-brand-primary, #2563eb); color: var(--dsw-alias-brand-primary, #2563eb); }
.vpo-add-term:disabled { opacity: .45; cursor: not-allowed; }
.vpo-terms-empty { padding: 16px 12px; border: 1px dashed var(--dsw-alias-border-l1); border-radius: 9px; color: var(--dsw-alias-label-secondary); font-size: 12.5px; text-align: center; }
.vpo-suggestion { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 9px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.vpo-suggestion-body { display: flex; flex-direction: column; gap: 5px; min-width: 0; flex: 1 1 360px; }
.vpo-suggestion strong { display: block; margin-bottom: 3px; font-size: 12px; }
.vpo-suggestion-list { display: flex; flex-wrap: wrap; align-content: flex-start; gap: 6px; max-height: 190px; overflow: auto; padding: 2px; }
.vpo-suggestion-option { position: relative; display: inline-flex; align-items: flex-start; gap: 6px; padding: 4px 9px 4px 7px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 12px; font-weight: 500; line-height: 1.45; cursor: pointer; user-select: none; }
.vpo-suggestion-option:hover { border-color: var(--dsw-alias-brand-primary, #2563eb); }
.vpo-suggestion-option.is-selected { border-color: var(--dsw-alias-brand-primary, #2563eb); background: rgba(37, 99, 235, .08); }
.vpo-suggestion-option input { position: absolute; width: 1px; height: 1px; opacity: 0; margin: 0; pointer-events: none; }
.vpo-suggestion-option:has(input:disabled) { opacity: .55; cursor: not-allowed; }
.vpo-suggestion-checkbox { display: inline-grid; place-items: center; flex: none; width: 14px; height: 14px; margin-top: 2px; border: 1px solid var(--dsw-alias-border-l3, #9ca3af); border-radius: 4px; background: var(--dsw-alias-bg-base); box-sizing: border-box; }
.vpo-suggestion-option input:checked + .vpo-suggestion-checkbox { border-color: var(--dsw-alias-brand-primary, #2563eb); background: var(--dsw-alias-brand-primary, #2563eb); }
.vpo-suggestion-option input:checked + .vpo-suggestion-checkbox::after { content: ""; width: 7px; height: 4px; border-left: 1.8px solid #ffffff; border-bottom: 1.8px solid #ffffff; transform: rotate(-45deg) translate(1px, -1px); }
.vpo-suggestion-option input:focus-visible + .vpo-suggestion-checkbox { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 2px; }
.vpo-suggestion-option > span:last-child { overflow-wrap: anywhere; }
.vpo-suggestion-actions { display: flex; gap: 4px; align-items: center; flex-wrap: wrap; flex: none; }
.vpo-suggestion-summary { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.45; overflow-wrap: anywhere; }
.vpo-learn-partial { margin: 5px 0 0; color: var(--dsw-alias-state-warning-primary, #b45309); font-size: 11.5px; line-height: 1.45; }
.vpo-publish-inline-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-start; gap: 8px; margin-top: 2px; }

.vpo-samples-toggle-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; padding-bottom: 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.vpo-samples-toggle-row .vpo-label { display: block; font-size: 13px; font-weight: 600; margin: 0; }
.vpo-samples-toggle-row .vpo-hint { margin: 3px 0 0; max-width: 620px; line-height: 1.55; }
.vpo-switch { position: relative; display: inline-block; width: 40px; height: 22px; flex: none; margin-top: 1px; }
.vpo-switch input { opacity: 0; width: 0; height: 0; position: absolute; }
.vpo-switch-slider { position: absolute; inset: 0; border-radius: 999px; background: var(--dsw-alias-border-l2, #cbd5e1); cursor: pointer; transition: background .18s; }
.vpo-switch-slider::before { content: ""; position: absolute; left: 3px; top: 3px; width: 16px; height: 16px; border-radius: 50%; background: #ffffff; box-shadow: 0 1px 2px rgba(15, 23, 42, .25); transition: transform .18s; }
.vpo-switch input:checked + .vpo-switch-slider { background: var(--dsw-alias-brand-primary, #2563eb); }
.vpo-switch input:checked + .vpo-switch-slider::before { transform: translateX(18px); }
.vpo-switch input:disabled + .vpo-switch-slider { opacity: .45; cursor: not-allowed; }
.vpo-switch input:focus-visible + .vpo-switch-slider { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 2px; }
.vpo-samples-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.vpo-samples-stats.is-dim { opacity: .45; }
.vpo-stat { display: flex; flex-direction: column; gap: 1px; padding: 9px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.vpo-stat strong { font-size: 15px; font-weight: 650; font-variant-numeric: tabular-nums; }
.vpo-stat span { font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.vpo-privacy-line { margin: 0; padding: 9px 12px; border-radius: 9px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; }
.vpo-runtime-warning { margin: 8px 0; padding: 9px 12px; border: 1px solid var(--dsw-alias-state-warning-primary, #b45309); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); font-size: 12.5px; line-height: 1.55; }
.vpo-runtime-warning strong { display: block; margin-bottom: 2px; font-size: 13px; }
.vpo-runtime-warning p { margin: 0; }
.vpo-debug-stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.vpo-debug-stats.is-dim { opacity: .45; }
.vpo-debug-list { display: flex; flex-direction: column; gap: 6px; max-height: 320px; overflow: auto; }
.vpo-debug-entry { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; padding: 6px 9px; font-size: 12px; }
.vpo-debug-entry summary { cursor: pointer; color: var(--dsw-alias-label-secondary); }
.vpo-debug-stages { display: flex; flex-direction: column; gap: 4px; margin-top: 6px; }
.vpo-debug-stage { display: grid; grid-template-columns: 108px 48px 62px 1fr; gap: 6px; align-items: baseline; font-size: 11.5px; }
.vpo-debug-stage-name { font-weight: 600; }
.vpo-debug-ok { color: var(--dsw-alias-state-success-primary, #16a34a); }
.vpo-debug-bad { color: var(--dsw-alias-state-error-primary, #dc2626); }
.vpo-debug-detail { grid-column: 1 / -1; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.vpo-localdata-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l1); }
.vpo-localdata-row .vpo-label { display: block; font-size: 13px; font-weight: 600; }
.vpo-localdata-row .vpo-hint { margin: 3px 0 0; max-width: 620px; line-height: 1.55; }
.vpo-localdata-actions { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; flex: none; }

.vpo-publish-root { position: fixed; inset: 0; z-index: 1000; pointer-events: none; }
.vpo-publish-dialog { position: absolute; top: 64px; right: 16px; z-index: 1; display: flex; flex-direction: column; gap: 12px; width: min(460px, calc(100vw - 32px)); max-height: min(52vh, calc(100vh - 88px)); overflow: hidden; box-sizing: border-box; padding: 20px 20px 14px; border-radius: var(--dsw-radius-panel, 16px); background: var(--dsw-alias-bg-layer-2, #ffffff); box-shadow: var(--dsw-elevation-prominent, 0 12px 40px rgba(0,0,0,0.24)); color: var(--dsw-alias-label-primary); font-size: 14px; line-height: 1.55; outline: none; pointer-events: auto; }
.vpo-publish-body { display: flex; flex-direction: column; gap: 12px; min-height: 0; flex: 0 1 auto; overflow-y: auto; padding-right: 2px; }
.vpo-publish-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; }
.vpo-publish-hint { margin: 0; color: var(--dsw-alias-label-secondary); }
.vpo-publish-header { display: flex; align-items: center; gap: 6px; }
.vpo-publish-header .vpo-publish-title { flex: 1; }
.vpo-info-btn { flex: none; width: 16px; height: 16px; padding: 0; border: 1px solid var(--dsw-alias-border-l2); border-radius: 50%; background: transparent; color: var(--dsw-alias-label-secondary); font: 600 10px/14px system-ui; cursor: help; }
.vpo-info-btn:hover, .vpo-info-btn:focus-visible { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); }
.vpo-publish-summary { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.vpo-publish-progress { position: relative; height: 4px; overflow: hidden; border-radius: 999px; background: var(--dsw-alias-bg-layer-1, rgba(0,0,0,0.06)); }
.vpo-publish-progress::after { content: ''; position: absolute; top: 0; bottom: 0; left: -40%; width: 38%; border-radius: 999px; background: var(--dsw-alias-brand-primary, #2563eb); animation: vpo-publish-slide 1.1s ease-in-out infinite; }
@keyframes vpo-publish-slide { from { left: -40%; } to { left: 100%; } }
@media (prefers-reduced-motion: reduce) { .vpo-publish-progress::after { animation: none; left: 31%; } }
.vpo-publish-editor { box-sizing: border-box; width: 100%; min-height: 96px; max-height: 200px; resize: vertical; font: inherit; font-size: 14px; line-height: 1.55; color: var(--dsw-alias-label-primary); padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base, transparent); }
.vpo-publish-editor:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 1px; border-color: var(--dsw-alias-brand-primary, #2563eb); }
.vpo-publish-editor:disabled { opacity: .6; cursor: progress; }
.vpo-publish-error { margin: 0; color: var(--dsw-alias-state-error-primary); font-size: 13px; }
.vpo-publish-success { margin: 0; color: var(--dsw-alias-state-success-primary); font-size: 13px; }
.vpo-publish-text-actions { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.vpo-inline-link { border: 0; background: transparent; padding: 6px 4px; margin: 0; font: inherit; font-size: 12px; line-height: 20px; font-weight: 500; color: var(--dsw-alias-label-secondary); cursor: pointer; border-radius: 6px; text-decoration: underline; text-decoration-color: transparent; text-underline-offset: 3px; }
.vpo-inline-link:hover { color: var(--dsw-alias-label-primary); text-decoration-color: currentColor; }
.vpo-inline-link:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 2px; }
.vpo-inline-link-accent { color: var(--dsw-alias-brand-primary, #2563eb); font-weight: 600; }
.vpo-original-block { display: flex; flex-direction: column; gap: 5px; padding: 9px 11px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); }
.vpo-original-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.vpo-original-label { font-size: 11.5px; font-weight: 600; letter-spacing: .02em; color: var(--dsw-alias-label-secondary); }
.vpo-original-text { margin: 0; font-size: 12.5px; line-height: 1.55; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; overflow-wrap: anywhere; max-height: 78px; overflow: auto; }
.vpo-scope-hint { margin: -5px 0 0; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.5; }
.vpo-publish-actions { display: flex; flex: none; justify-content: flex-end; gap: 8px; padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l1); background: inherit; }
.vpo-session-chip { display: inline-flex; align-items: center; gap: 7px; flex: none; padding: 4px 11px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 999px; background: var(--dsw-alias-bg-layer-1, transparent); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 18px; font-weight: 600; cursor: pointer; }
.vpo-session-chip:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,0.06)); }
.vpo-session-chip:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 2px; }
.vpo-session-chip:disabled { opacity: .45; cursor: not-allowed; }
.vpo-session-chip-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-label-tertiary, #94a3b8); box-shadow: 0 0 0 3px rgba(148, 163, 184, .14); flex: none; }
.vpo-session-chip-dot.is-configured { background: var(--dsw-alias-state-success-primary, #16a34a); box-shadow: 0 0 0 3px rgba(22, 163, 74, .14); }

.vpo-session-dialog { position: absolute; top: 64px; right: 16px; z-index: 2; display: flex; flex-direction: column; width: min(600px, calc(100vw - 32px)); max-height: min(80vh, calc(100vh - 88px)); overflow: hidden; box-sizing: border-box; border-radius: var(--dsw-radius-panel, 16px); background: var(--dsw-alias-bg-layer-2, #ffffff); box-shadow: var(--dsw-elevation-prominent, 0 12px 40px rgba(0,0,0,0.24)); color: var(--dsw-alias-label-primary); font-size: 14px; line-height: 1.55; outline: none; pointer-events: auto; }
.vpo-session-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 16px 20px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.vpo-session-title-wrap { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.vpo-session-eyebrow { color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 1.4; }
.vpo-session-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.vpo-session-badge { display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 999px; font-size: 11px; line-height: 18px; font-weight: 600; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); border: 1px solid var(--dsw-alias-border-l1); }
.vpo-session-badge.is-configured { background: rgba(22, 163, 74, .1); color: var(--dsw-alias-state-success-primary, #15803d); border-color: rgba(22, 163, 74, .25); }
.vpo-session-body { display: flex; flex-direction: column; gap: 8px; min-height: 0; flex: 1 1 auto; overflow-y: auto; padding: 12px 20px 0; }
.vpo-session-preview-note { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.vpo-session-tabs { display: flex; gap: 3px; padding: 3px; background: var(--dsw-alias-bg-layer-1, #f1f4f8); border-radius: 9px; width: fit-content; max-width: 100%; }
.vpo-session-tab { border: 0; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; font-weight: 600; padding: 4px 12px; border-radius: 7px; cursor: pointer; white-space: nowrap; }
.vpo-session-tab:hover { color: var(--dsw-alias-label-primary); }
.vpo-session-tab.active { background: var(--dsw-alias-bg-layer-2, #ffffff); color: var(--dsw-alias-label-primary); box-shadow: 0 1px 3px rgba(15, 23, 42, .1); }
.vpo-session-tab:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #2563eb); outline-offset: 1px; }
.vpo-session-panel { min-height: 170px; max-height: min(240px, 34vh); overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 12px 14px; background: var(--dsw-alias-bg-base, transparent); }
.vpo-session-panel h3 { margin: 0 0 6px; font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.vpo-session-panel ol, .vpo-session-panel ul { margin: 0; padding-left: 19px; }
.vpo-session-panel li { margin: 3px 0; font-size: 13px; }
.vpo-session-text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; font-size: 13px; line-height: 1.6; }
.vpo-session-empty { margin: 0; padding: 22px 16px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 10px; color: var(--dsw-alias-label-secondary); font-size: 13px; text-align: center; line-height: 1.6; }
.vpo-session-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 12px 20px 16px; }
.vpo-session-foot .vpo-publish-hint { font-size: 11px; }
.vpo-session-foot-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
@media (max-width: 620px) {
  .vpo-samples-stats { grid-template-columns: 1fr; }
  .vpo-settings-tabs { gap: 16px; }
  .vpo-session-head { padding: 14px 14px 10px; }
  .vpo-session-body { padding: 10px 14px 0; }
  .vpo-session-foot { padding: 10px 14px 14px; }
}
`
