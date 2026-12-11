export const CSS_CUI_TEAM = `
  .cui-team { container: chief-team / inline-size; display: grid; min-width: 0; gap: 12px; color: var(--cui-text); }
  .cui-team-workspace { display: grid; align-items: start; gap: 12px; min-width: 0; }
  .cui-team-overview, .cui-team-records-pane { min-width: 0; }
  .cui-team-records-pane { scroll-margin-block-start: 8px; }
  .cui-team-records-pane .dnb-acc-title { overflow-wrap: anywhere; }
  .cui-team-overview .dnb-acc-body, .cui-team-records-body { display: grid; gap: 10px; }
  @container chief-team (min-width: 850px) {
    .cui-team-workspace { grid-template-columns: minmax(300px, 1fr) minmax(0, 2fr); }
    .cui-team-workspace .cui-team-roster { grid-template-columns: minmax(0, 320px); }
    .cui-team-overview .cui-team-roster { max-height: 62dvh; overflow-y: auto; }
    .cui-team-records-pane .dnb-acc-body { max-height: 62dvh; overflow-y: auto; }
  }
  .cui-team-box { display: grid; gap: 10px; padding: 12px; border: 1px solid var(--cui-border); border-radius: var(--cui-btn-radius); }
  .cui-team h3, .cui-team h4, .cui-team p, .cui-team dl, .cui-team dd { margin: 0; }
  .cui-team ul, .cui-team ol { list-style: none; margin: 0; padding: 0; }
  .cui-team-row, .cui-team-actions, .cui-team-instances { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .cui-team-row { justify-content: space-between; }
  .cui-team-mode { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
  .cui-team-mode .cui-seg-btn { position: relative; height: 26px; white-space: nowrap; }
  .cui-team-mode .cui-seg-btn input { position: absolute; width: 1px; height: 1px; margin: 0; opacity: 0; }
  .cui-team-mode .cui-seg-btn:has(input:focus-visible) { outline: 2px solid var(--cui-accent); outline-offset: 1px; }
  .cui-team-mode .cui-seg-btn:has(input:disabled) { opacity: .55; cursor: default; }
  .cui-team-mode, .cui-team-formation-preset { min-width: 0; max-width: 100%; }
  .cui-team-formation-preset .cui-team-field { min-width: 0; }
  .cui-team-roster, .cui-team-details-list { display: grid; gap: 8px; }
  .cui-team-roster { grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr)); align-items: start; }
  .cui-team-member { min-width: 0; width: 100%; max-width: 320px; justify-self: start; box-sizing: border-box; }
  @container chief-team (max-width: 520px) {
    .cui-team-roster { grid-template-columns: minmax(0, 320px); justify-content: center; }
  }
  .cui-team-member .cui-card-title { min-width: 0; white-space: normal; overflow-wrap: anywhere; }
  .cui-team-member-config { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: 6px; min-width: 0; }
  .cui-team-config { display: flex; flex-wrap: wrap; gap: 2px 8px; min-width: 0; font-size: 11px; overflow-wrap: anywhere; }
  .cui-team-config > span { min-width: 0; }
  .cui-team-member .cui-card-meta.cui-team-instances { display: flex; flex-wrap: wrap; gap: 5px; font-size: 11px; }
  .cui-team-instances .cui-btn { min-width: 0; height: auto; white-space: normal; overflow-wrap: anywhere; }
  button.cui-team-role-name { min-width: 0; height: auto; padding: 0; border: 0; background: none; box-shadow: none; color: var(--cui-text); text-align: start; cursor: pointer; }
  .cui-team-muted { color: var(--cui-muted); }
  .cui-team-error { color: var(--cui-red); }
  .cui-team-field { display: inline-flex; max-width: 100%; gap: 6px; align-items: center; }
  .cui-team-field span { flex-shrink: 0; }
  .cui-team-field .cui-well-select { min-width: 0; max-width: 100%; flex: 0 1 auto; }
  .cui-team-detail, .cui-team-records { display: grid; gap: 8px; padding-top: 8px; border-top: 1px solid var(--cui-border); }
  .cui-team-detail { cursor: auto; }
  .cui-team-detail > .cui-btn { justify-self: start; }
  .cui-team-meta { display: flex; flex-wrap: wrap; gap: 12px; }
  .cui-team-meta dt { color: var(--cui-muted); }
  .cui-team-text { overflow-wrap: anywhere; white-space: pre-wrap; }
  .cui-team-timeline > li { display: grid; gap: 5px; justify-items: start; padding: 7px 0; }
  .cui-team-timeline > li + li { border-top: 1px solid var(--cui-border); }
`
