/**
 * src/client/v3/styles.js — V3 四套独立前端组件视觉系统聚合门面 ('.cui-*')
 */

import { React, h } from '../react-runtime.js'
import { expandLightThemeSelectors, ensureHeadStyleTag } from '../styles/theme.js'
import { CSS_CUI_SHELL_BASE } from './styles/shell-base.js'
import { CSS_CUI_SWITCHER_BASE } from './styles/switcher-base.js'
import { CSS_CUI_LINEN } from './styles/linen.js'
import { CSS_CUI_GLASS } from './styles/glass.js'
import { CSS_CUI_PRISM } from './styles/prism.js'
import { CSS_CUI_CLASS } from './styles/class-theme.js'
import { CSS_CUI_INTERACTIONS } from './styles/interactions.js'
import { CSS_CUI_PAGES } from './pages-styles.js'
import { CSS_CUI_TEAM } from './styles/team.js'

export const CSS_CUI_V3 = [
  CSS_CUI_SHELL_BASE,
  CSS_CUI_SWITCHER_BASE,
  CSS_CUI_LINEN,
  CSS_CUI_GLASS,
  CSS_CUI_PRISM,
  CSS_CUI_CLASS,
  CSS_CUI_INTERACTIONS,
  CSS_CUI_TEAM,
].join('\n')

const CUI_RESOLVED_CSS = expandLightThemeSelectors(CSS_CUI_V3 + '\n' + CSS_CUI_PAGES)

export const CuiStyle = (typeof React.memo === 'function' ? React.memo : (fn) => fn)(function CuiStyle() {
  const mountedInHead = ensureHeadStyleTag('dnb-chief-v3-style', 'data-cui', '3', CUI_RESOLVED_CSS)
  React.useEffect(() => {
    ensureHeadStyleTag('dnb-chief-v3-style', 'data-cui', '3', CUI_RESOLVED_CSS)
  }, [])
  return mountedInHead ? null : h('style', { 'data-cui': '3' }, CUI_RESOLVED_CSS)
})
