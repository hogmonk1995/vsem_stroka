const STYLE_ID = 'vsemstroka-vue-styles'

const CSS = `
.vsemstroka-terminal {
  position: relative;
  box-sizing: border-box;
  background: #0f1419;
  color: #e6e6e6;
  font-family: ui-monospace, "Cascadia Mono", "SF Mono", Consolas, "Microsoft YaHei", monospace;
  font-size: 14px;
  line-height: 1.45;
  padding: 12px;
  border-radius: 8px;
  overflow: auto;
  white-space: pre;
  tab-size: 4;
  user-select: text;
}
.vsemstroka-terminal:focus-within { outline: 1px solid #00d7af; }
.vsemstroka-screen { white-space: pre; }
.vsemstroka-screen .vs-row { min-height: 1.45em; white-space: pre; }
.vsemstroka-screen .vs-cursor { animation: vsemstroka-blink 1s step-end infinite; }
.vsemstroka-input {
  position: absolute;
  top: 0;
  left: 0;
  width: 1px;
  height: 1px;
  opacity: 0;
  border: 0;
  padding: 0;
  resize: none;
  overflow: hidden;
}
@keyframes vsemstroka-blink { 50% { opacity: 0.35; } }
`
const BOTTOM_CSS = `
.vs-bottom { display: flex; flex-direction: column; }
.vs-bottom .vsemstroka-screen { flex: 1; }
.vs-bottom-bar {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 8px;
  padding: 8px 12px;
  border: 1px solid #2d333b;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.04);
}
.vs-bottom-bar:focus-within { border-color: #00d7af; }
.vs-bottom-prompt { color: #00d7af; font-weight: 700; flex-shrink: 0; line-height: 1.45; }
.vs-bottom-input {
  flex: 1;
  background: transparent;
  border: 0;
  outline: none;
  resize: none;
  color: inherit;
  font: inherit;
  line-height: 1.45;
  overflow: hidden;
  white-space: pre;
}
.vs-bottom-input::placeholder { color: #6e7681; opacity: 1; }
.vs-bottom-suggestions {
  position: absolute;
  bottom: calc(100% + 6px);
  left: 0;
  right: 0;
  max-height: 220px;
  overflow: auto;
  padding: 6px 0;
  border: 1px solid #2d333b;
  border-radius: 8px;
  background: #161b22;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  z-index: 10;
}
.vs-bottom-suggestions .vs-suggest-header,
.vs-bottom-suggestions .vs-suggest-footer {
  padding: 2px 12px;
  color: #6e7681;
  font-size: 12px;
}
.vs-bottom-suggestions .vs-suggest-item {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 3px 12px;
  cursor: pointer;
  color: #adbac7;
}
.vs-bottom-suggestions .vs-suggest-item.active {
  background: rgba(0, 215, 175, 0.12);
  color: #00d7af;
  font-weight: 700;
}
.vs-bottom-suggestions .vs-suggest-hint { color: #6e7681; font-size: 12px; }
.vs-bottom-suggestions .vs-suggest-loading,
.vs-bottom-suggestions .vs-suggest-empty {
  padding: 3px 12px;
  color: #6e7681;
  font-style: italic;
}
.vs-bottom-suggestions .vs-suggest-loading { animation: vsemstroka-blink 1s step-end infinite; }
.vs-cascader-columns { display: flex; }
.vs-cascader-column {
  min-width: 140px;
  max-height: 200px;
  overflow: auto;
  padding: 4px 0;
  border-right: 1px solid #2d333b;
}
.vs-cascader-column:last-child { border-right: 0; }
.vs-cascader-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 3px 12px;
  cursor: pointer;
  color: #adbac7;
  white-space: nowrap;
}
.vs-cascader-item.active {
  background: rgba(0, 215, 175, 0.12);
  color: #00d7af;
  font-weight: 700;
}
.vs-cascader-arrow { color: #6e7681; margin-left: 8px; }
.vs-rate-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  font-size: 20px;
  line-height: 1.2;
}
.vs-rate-star { cursor: pointer; transition: transform 0.1s; }
.vs-rate-star:hover { transform: scale(1.15); }
.vs-rate-caption { color: #e6a23c; font-size: 13px; margin-left: 8px; }
.vs-rate-score { color: #e6a23c; font-weight: 700; font-size: 14px; margin-left: 8px; }
.vs-rate-draft { color: #5fafff; font-size: 13px; margin-left: 8px; }
.vs-slider-value { padding: 6px 12px 0; color: #5fafff; font-weight: 700; }
.vs-slider-track {
  position: relative;
  height: 6px;
  margin: 10px 12px;
  border-radius: 3px;
  background: #2d333b;
  cursor: pointer;
}
.vs-slider-fill {
  position: absolute;
  top: 0;
  bottom: 0;
  border-radius: 3px;
  background: #00d7af;
}
.vs-slider-handle {
  position: absolute;
  top: 50%;
  width: 16px;
  height: 16px;
  border: 2px solid #00d7af;
  border-radius: 50%;
  background: #161b22;
  transform: translate(-50%, -50%);
  cursor: grab;
  transition: transform 0.1s;
  z-index: 1;
}
.vs-slider-handle.active {
  transform: translate(-50%, -50%) scale(1.2);
  box-shadow: 0 0 0 4px rgba(0, 215, 175, 0.2);
}
.vs-slider-draft { padding: 0 12px; color: #5fafff; font-size: 13px; }
.vs-slider-error { padding: 0 12px; color: #ff5f5f; font-size: 13px; }
`

/** Inject the component stylesheet once into document head (no CSS import required). */
export function ensureStyles(doc: Document = document, css: string = defaultCss()): void {
  if (doc.getElementById(STYLE_ID)) return
  const style = doc.createElement('style')
  style.id = STYLE_ID
  style.textContent = css
  doc.head.appendChild(style)
}

/** The full default stylesheet (base + bottom-mode + prompt components). */
export function defaultCss(): string {
  return CSS + BOTTOM_CSS
}

/**
 * Build a customized stylesheet: overrides are appended after the default CSS,
 * so later rules win at equal specificity. Pass an empty array for the
 * unmodified default stylesheet.
 */
export function cssWith(overrides: string[]): string {
  return defaultCss() + '\n' + overrides.join('\n')
}
