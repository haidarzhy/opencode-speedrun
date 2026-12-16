export const WINDOW_CSS = `
.xb-hud-wrap {
  display: flex;
  justify-content: center;
  padding: 2px 10px 6px;
  pointer-events: none;
}
.xb-hud {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: center;
  gap: 4px 9px;
  max-width: 100%;
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid rgba(151, 201, 61, 0.3);
  background: rgba(18, 24, 18, 0.94);
  color: #eef3ea;
  font: 500 11.5px/1.3 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);
}
.xb-hud.xb-paused { border-color: rgba(226, 163, 51, 0.55); }
.xb-hud.xb-offline { opacity: 0.72; }
.xb-brand {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.1em;
  color: #c9e7a4;
}
.xb-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #9aa69a;
  display: inline-block;
}
.xb-dot.xb-on { background: #97c93d; box-shadow: 0 0 0 2px rgba(151, 201, 61, 0.16); }
.xb-dot.xb-busy { background: #e2a333; animation: xb-pulse 1s ease-in-out infinite; }
.xb-dot.xb-err { background: #e07a6e; }
@keyframes xb-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
.xb-mode {
  padding: 2px 7px;
  border-radius: 999px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 9px;
  font-weight: 800;
  letter-spacing: 0.08em;
  background: #2a3628;
  color: #dff0c8;
}
.xb-mode.xb-mode-answer { background: #7a4a00; color: #ffe4b5; }
.xb-mode.xb-mode-switcher { background: #1e4b6b; color: #d9edff; }
.xb-mode.xb-mode-dictating { background: #134d68; color: #d9f2ff; }
.xb-mode.xb-mode-paused { background: #5b3a10; color: #ffdfaa; }
.xb-mode.xb-mode-offline { background: #333b33; color: #b9c3b6; }
.xb-hint { color: #b6c2b1; white-space: nowrap; }
.xb-hint b { color: #f3f7ee; font-weight: 700; }
.xb-hint + .xb-hint::before { content: "·"; margin-right: 7px; color: #657363; }
.xb-pending {
  padding: 2px 7px;
  border-radius: 999px;
  background: #b56c00;
  color: #fff5e2;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 9px;
  font-weight: 800;
  letter-spacing: 0.06em;
}
.xb-answer {
  display: flex;
  flex-direction: column;
  gap: 11px;
  min-width: min(520px, 62vw);
  font: 500 13px/1.45 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  color: var(--text, #1d241c);
}
.xb-answer-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  opacity: 0.62;
}
.xb-question-title { font-size: 16px; font-weight: 720; line-height: 1.3; letter-spacing: -0.01em; }
.xb-question-desc { margin-top: -5px; opacity: 0.72; font-size: 13px; line-height: 1.45; white-space: pre-wrap; }
.xb-options { display: flex; flex-direction: column; gap: 7px; }
.xb-option {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 11px;
  border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
  border-radius: 6px;
  background: transparent;
  cursor: pointer;
  text-align: left;
  transition: border-color 0.12s ease, background 0.12s ease;
}
.xb-option.xb-active {
  border-color: #3f972f;
  background: color-mix(in srgb, #3f972f 9%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, #3f972f 30%, transparent);
}
.xb-option.xb-checked { background: color-mix(in srgb, #3f972f 14%, transparent); }
.xb-mark {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  margin-top: 1px;
  border: 1.5px solid currentColor;
  border-radius: 50%;
  opacity: 0.6;
  font-size: 11px;
  font-weight: 800;
  line-height: 1;
}
.xb-mark.xb-square { border-radius: 4px; }
.xb-mark.xb-on { opacity: 1; border-color: #2f8622; background: #2f8622; color: #fff; }
.xb-option-body { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1; }
.xb-option-label { font-weight: 640; font-size: 13px; line-height: 1.35; }
.xb-option-desc { opacity: 0.68; font-size: 12px; line-height: 1.4; }
.xb-custom-input {
  width: 100%;
  margin-top: 4px;
  padding: 6px 8px;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  border-radius: 4px;
  background: color-mix(in srgb, currentColor 4%, transparent);
  color: inherit;
  font: 500 13px/1.35 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  outline: none;
}
.xb-custom-input:focus { border-color: #3f972f; box-shadow: 0 0 0 1px #3f972f; }
.xb-custom-input::placeholder { color: currentColor; opacity: 0.45; }
.xb-answer-error { color: #b4382b; font-size: 12px; font-weight: 600; }
.xb-answer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 14px;
  font-size: 11.5px;
  line-height: 1.4;
  opacity: 0.82;
}
.xb-answer-keys { display: flex; flex-wrap: wrap; gap: 4px 10px; }
.xb-key {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
.xb-key kbd {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  padding: 1px 5px;
  border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
  border-bottom-width: 2px;
  border-radius: 4px;
  font: 700 9.5px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.xb-answer-actions { display: flex; gap: 7px; }
.xb-btn {
  padding: 5px 10px;
  border: 1px solid color-mix(in srgb, currentColor 24%, transparent);
  border-radius: 5px;
  background: transparent;
  color: inherit;
  font: 650 11.5px/1.2 ui-sans-serif, system-ui, sans-serif;
  cursor: pointer;
}
.xb-btn.xb-primary { background: #2f8622; border-color: #2f8622; color: #fff; }
.xb-btn:disabled { opacity: 0.5; cursor: default; }
.xb-switcher { display: flex; flex-direction: column; gap: 5px; min-width: min(460px, 58vw); }
.xb-switch-row {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  font: 550 13px/1.35 ui-sans-serif, system-ui, sans-serif;
}
.xb-switch-row.xb-active { border-color: #3f972f; background: color-mix(in srgb, #3f972f 10%, transparent); }
.xb-switch-index {
  flex: none;
  width: 20px;
  font: 700 10px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  opacity: 0.55;
}
.xb-switch-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.xb-switch-current {
  flex: none;
  padding: 1px 6px;
  border-radius: 99px;
  background: color-mix(in srgb, #3f972f 18%, transparent);
  color: #2f7c24;
  font: 700 9px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: 0.05em;
}
`
