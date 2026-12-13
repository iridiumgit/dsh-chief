/**
 * constants.js
 *
 * Static UI labels, permission meta, tab descriptors, and shared client constants.
 */

export const API = 'api/dsh-chief'

export const SIDE_ID = 'dsh-chief'

export const BRAND_NAME = 'DSH 参谋长'

export const EXPECTED_BACKEND_BUILD = '3.0.0'

export const CHIEF_PERMISSION_LABELS = {
  advisor: 'L0 · 顾问模式',
  assistant: 'L1 · 助手模式',
  strategist: 'L2 · 参谋模式',
  chief: 'L3 · 参谋长模式',
}

export const INTERVENTION_TIER_DESC = {
  advisor: 'L0 顾问档：只读分析并给建议，不改项目文件、看板或档案。',
  assistant: 'L1 助手档：含 L0 能力，可整理记忆、档案与看板，不改代码不插话。',
  strategist: 'L2 参谋档：含 L1 能力，改文件、递话和压缩前均先弹窗确认。',
  chief: 'L3 参谋长档：含 L2 能力，可自主推进、纠偏、压缩与断线恢复，带防死循环保护。',
}

export const RUN_MODE_OPTIONS = [
  { key: 'off', label: '关停', shortLabel: '关停', hint: '静默待命，仅在你主动提问或操作时响应。' },
  { key: 'patrol', label: '巡检', shortLabel: '巡检', hint: '平时静默不花额度，仅在报错、断线或拦截时介入。' },
  { key: 'managed', label: '托管', shortLabel: '托管', hint: '持续跟进，空闲超时或达到用量上限时停止。' },
]

export const THINKING_EFFORT_OPTIONS = [
  { key: 'auto', label: '自适应', shortLabel: '自动', badge: '自动换挡', hint: '按任务难度自动调节思考深度。' },
  { key: 'off', label: '关闭思考', shortLabel: '关', badge: '关闭思考', hint: '不做深度思考，直出结果最快。' },
  { key: 'low', label: '低强度', shortLabel: '低', badge: '低思考', hint: '常规检查与简单问答。' },
  { key: 'medium', label: '中强度', shortLabel: '中', badge: '中思考', hint: '日常编码、推理与复盘。' },
  { key: 'high', label: '高强度', shortLabel: '高', badge: '高思考', hint: '复杂排障、设拦截规则与强介入。' },
  { key: 'xhigh', label: '极高强度', shortLabel: '极高', badge: '极高思考', hint: '多规则冲突、重大故障与深度分析。' },
]

export const STATUSES = ['todo', 'doing', 'blocked', 'done']

export const STATUS_LABEL = { todo: '待推进', doing: '推进中', blocked: '受阻', done: '已完成' }

export const STATUS_BADGE = { todo: '○ 待推进', doing: '推进中', blocked: '⚠ 受阻', done: '✓ 已完成' }

export const STATUS_HEX = {
  todo: '#8e8e93',
  doing: '#0a84ff',
  blocked: '#ff453a',
  done: '#30d158',
}

export const STATUS_BG = {
  todo: 'rgba(142, 142, 147, 0.16)',
  doing: 'rgba(10, 132, 255, 0.16)',
  blocked: 'rgba(255, 69, 58, 0.18)',
  done: 'rgba(48, 209, 88, 0.15)',
}

// Legacy 6-key registry preserved for v1.6 contract tests; v3 top-level nav uses CUI_PRIMARY_NAV in v3/shell.js (incl. missions).
export const TABS = [
  { key: 'chief', label: '主页' },
  { key: 'tasks', label: '任务' },
  { key: 'team', label: '团队' },
  { key: 'peers', label: '协同' },
  { key: 'archive', label: '资料' },
  { key: 'extmem', label: '记忆' },
  { key: 'boundaries', label: '边界' },
]

export const RELAY_MODES = [
  { key: 'steer', label: '插话', hint: '对方正在干活时，下一步立刻插进去提醒。' },
  { key: 'followup', label: '递话', hint: '排在当前话后面发，对方空闲时直接唤醒。' },
  { key: 'silent', label: '备忘', hint: '先放到收件箱里，不打断也不叫醒对方。' },
]

export const BOUND_LISTS = [
  { field: 'allowed', label: '必须做', dot: 'var(--dnb-sage, #63d1b0)' },
  { field: 'forbidden', label: '不要做', dot: 'var(--dnb-coral, #f28b88)' },
  { field: 'notes', label: '注意', dot: 'var(--dnb-amber, #f3be6d)' },
]

export const BOUND_CAP = 20

/* ------------------------------------------------------------------ store */

export const GENERIC_OWNERS = new Set(['', 'agent', 'lead', 'user', 'operator', 'chief', 'main', 'root'])

export const SEC_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

export const SEC_MAX_IMAGES = 4

export const SESSION_PALETTE = [
  { dot: '#3b82f6', bg: 'rgba(59,130,246,0.12)', border: 'rgba(59,130,246,0.38)', text: '#60a5fa', label: '蓝' },
  { dot: '#10b981', bg: 'rgba(16,185,129,0.12)', border: 'rgba(16,185,129,0.38)', text: '#34d399', label: '绿' },
  { dot: '#f59e0b', bg: 'rgba(245,158,11,0.12)', border: 'rgba(245,158,11,0.38)', text: '#fbbf24', label: '橙' },
  { dot: '#a855f7', bg: 'rgba(168,85,247,0.12)', border: 'rgba(168,85,247,0.38)', text: '#c084fc', label: '紫' },
  { dot: '#ec4899', bg: 'rgba(236,72,153,0.12)', border: 'rgba(236,72,153,0.38)', text: '#f472b6', label: '粉' },
  { dot: '#06b6d4', bg: 'rgba(6,182,212,0.12)', border: 'rgba(6,182,212,0.38)', text: '#22d3ee', label: '青' },
]

export const PAPERCLIP_META = {
  gold: {
    color: '#ffe033',
    pinStroke: '#ffe44d',
    glow: 'drop-shadow(0 0 3.5px rgba(255, 224, 51, 0.62))',
    bg: 'rgba(255, 224, 51, 0.17)',
    border: 'rgba(255, 224, 51, 0.56)',
    label: '核心（重要）',
    short: '核心',
    tip: '核心资料，优先留桌面（点一下切换重要度）',
  },
  silver: {
    color: '#cbd5e1',
    pinStroke: '#cbd5e1',
    glow: 'none',
    bg: 'rgba(203, 213, 225, 0.13)',
    border: 'rgba(203, 213, 225, 0.38)',
    label: '常用（日常）',
    short: '常用',
    tip: '常用记录和资料（点一下切换重要度）',
  },
  copper: {
    color: '#9a583b',
    pinStroke: '#7c4329',
    glow: 'none',
    bg: 'rgba(124, 67, 41, 0.18)',
    border: 'rgba(124, 67, 41, 0.44)',
    label: '已过时（备查）',
    short: '归档',
    tip: '已过时或旧档，空间不足先撤（点一下切换重要度）',
  },
}

export const FOLDER_EAR_TAG = {
  coords: 'COORDS · 坐标',
  incidents: 'CASE · 实录',
  contracts: 'SPEC · 契约',
  ops: 'OPS · 运维',
  plans: 'PLAN · 蓝图',
  inbox: 'INBOX · 待分拣',
}

export const SIX_GOAL_ROWS_META = [
  { key: '总目标', shortKey: '总目标', role: 'goal', aliases: ['总目标'], color: 'var(--dnb-text)', bg: 'transparent' },
  { key: '当前推进目标', shortKey: '当前推进', role: 'progress', aliases: ['当前推进目标', '当前推进'], color: 'var(--dnb-text-3)', bg: 'transparent' },
  { key: '受阻目标', shortKey: '当前受阻', role: 'blocked', aliases: ['受阻目标', '卡点', '受阻'], color: 'var(--dnb-coral, #f28b88)', bg: 'var(--dnb-coral-soft, rgba(242, 139, 136, 0.13))' },
  { key: '需要什么', shortKey: '还需补齐', role: 'need', aliases: ['需要什么', '尚需条件'], color: 'var(--dnb-text-3)', bg: 'transparent' },
  { key: '用户需要提供什么', shortKey: '需你确认', role: 'userNeed', aliases: ['用户需要提供什么', '用户需要提供', '需用户提供'], color: 'var(--dnb-amber, #f3be6d)', bg: 'var(--dnb-amber-soft, rgba(243, 190, 109, 0.14))' },
  { key: '参谋长建议', shortKey: '行动建议', role: 'advice', aliases: ['行动建议', '建议', '助手建议', '助手的建议', '参谋长建议', '参谋长的建议', '参谋建议'], color: 'var(--dnb-accent)', bg: 'var(--dnb-accent-soft, rgba(159, 142, 255, 0.14))' },
]

export const DOCK_POLL_MS = 600

/** 看板全量快照轮询间隔。载荷约 400KB，降频以省服务端序列化开销；用户操作后由 refresh() 立即刷新。 */
export const BOARD_POLL_MS = 15000

/** 团队页快照轮询间隔。载荷为 view=team 子集（比全量轻），但团队页常驻打开，同样按 15s 兜底；首次挂载与用户操作仍即时。 */
export const TEAM_POLL_MS = 15000

export const DEFAULT_UI_SKIN = 'glass'

export const UI_SKIN_OPTIONS = [
  {
    key: 'classic',
    zh: '精密蓝图',
    en: 'Blueprint Craft',
    tagZh: '工程机能',
    tagEn: 'Engineering',
    descZh: '工程蓝图点阵画布 · 机械压痕景深 · 多语义状态灯与精密左轨',
    descEn: 'Blueprint dot-grid · recessed mechanical depth · semantic LEDs & dock rail',
    swatches: ['#2F7CF6', '#3BC868', '#F25C54'],
  },
  {
    key: 'editorial',
    zh: '温润纸感',
    en: 'Warm Paper',
    tagZh: '书卷编辑',
    tagEn: 'Editorial',
    descZh: '暖调羊皮纸与衬线混排 · 零外框书页阅读流与圆角悬浮输入卡',
    descEn: 'Warm parchment & serif/sans mix · borderless editorial flow & floating card',
    swatches: ['#D97757', '#D4B06D', '#8CA87E'],
  },
  {
    key: 'botanical',
    zh: '晨雾琉璃',
    en: 'Frosted Mist',
    tagZh: '云母玻璃',
    tagEn: 'Mica Glass',
    descZh: '悬浮云母毛玻璃三岛 · 细腻光雾通透层与高反差纯色交互',
    descEn: 'Floating frosted Mica islands · translucent depth & monochrome actions',
    swatches: ['#339CFF', '#FAFAFA', '#40C977'],
  },
  {
    key: 'starlight',
    zh: '星夜幻想',
    en: 'Starlight Prism',
    tagZh: '棱镜光谱',
    tagEn: 'Optical Prism',
    descZh: '零缝蚀刻便当矩阵 · 禅意晶石侧轨与四色光谱折光棱边',
    descEn: 'Zero-gap etched bento · zen glide rail & 4-stop prism refraction',
    swatches: ['#4C8DF6', '#9B72CB', '#D96570'],
  },
  {
    key: 'glass',
    zh: '精密蓝图',
    en: 'Blueprint Craft',
    tagZh: '默认起点',
    tagEn: 'Default',
    descZh: '工程蓝图点阵画布 · 机械压痕景深 · 多语义状态灯与精密左轨',
    descEn: 'Default blueprint engineering workbench',
    swatches: ['#2F7CF6', '#4BB8F0', '#3BC868'],
  },
  {
    key: 'class',
    zh: '经典纯粹',
    en: 'Classic Pure',
    tagZh: '标准基线',
    tagEn: 'Baseline',
    descZh: '零背景纹理 · 顶部分段切换 · 清晰边界卡片，回归清爽本色',
    descEn: 'Plain solid canvas · top segmented tabs · crisp bordered cards',
    swatches: ['#3B82F6', '#1E1F24', '#F4F6FA'],
  },
  {
    key: 'tide',
    community: true,
    zh: '潮汐蓝',
    en: 'Tide Blue',
    tagZh: '深海潮汐 (@iridiumgit)',
    tagEn: 'Deep Tide (@iridiumgit)',
    descZh: '深海蓝底与清透天蓝强调色，配薄荷绿与暖橙点缀（@iridiumgit 贡献）',
    descEn: 'Deep tide navy & sky blue with mint & amber accents (by @iridiumgit)',
    swatches: ['#7aaaf0', '#35c98b', '#f2bc68'],
    diySeed: {
      name: '潮汐蓝微调',
      accentHex: '#7aaaf0',
      secondaryHex: '#35c98b',
      warmHex: '#f2bc68',
      bgTintHex: '#0b1420',
      ambientGlow: true,
      radius: 'round',
      serifTitle: false,
    },
  },
  {
    key: 'custom',
    zh: '自定义 DIY',
    en: 'Custom DIY',
    tagZh: '壁纸背景 / 自由调色',
    tagEn: 'Wallpaper / Free palette',
    descZh: '导入图片自动提色，或让助手按你的想法 DIY 专属主题',
    descEn: 'Extract palette from an image or let Chief DIY your custom theme',
    swatches: ['#8b7cf6', '#5cc9a7', '#f0b868'],
  },
]

export const CHIEF_BRAND_EASTER_EGGS = {
  claude: {
    key: 'claude',
    label: 'Claude',
    skin: 'editorial',
    skinLabelZh: '温润纸感',
    skinLabelEn: 'Warm Paper',
    nicknames: ['小克', '克老师', '克总', '大小姐', '克宝', '克妹', '小螃蟹', 'Clawd', '克劳德', 'Claude'],
  },
  gpt: {
    key: 'gpt',
    label: 'GPT',
    skin: 'botanical',
    skinLabelZh: '晨雾琉璃',
    skinLabelEn: 'Frosted Mist',
    nicknames: ['小G', '白龙娘', 'G宝', '恰特', '小茶', 'GPT老师', 'GPT酱', 'Codex', 'ChatGPT', '小欧'],
  },
  gemini: {
    key: 'gemini',
    label: 'Gemini',
    skin: 'starlight',
    skinLabelZh: '星夜幻想',
    skinLabelEn: 'Starlight Prism',
    nicknames: ['哈基米', '极其猫', '故障极其猫', '小笨猫', '芥末泥', '双子星', '小Gem', '谷歌娘', '小基米', '星米', '杰米尼', 'Gemini'],
  },
  deepseek: {
    key: 'deepseek',
    label: 'DeepSeek',
    skin: 'classic',
    skinLabelZh: '精密蓝图',
    skinLabelEn: 'Blueprint Craft',
    nicknames: ['鲸鱼娘', '小鲸鱼', '小肥鲸', '大肥鱼', '哦鲸鲸', '小蓝鲸', 'D老师', '鲸宝', '深度君', 'DeepSeek'],
  },
}

export const COMPACT_MODES_META = {
  smart: {
    key: 'smart',
    labelZh: '✦ 智选压缩',
    labelEn: '✦ Smart Compact',
    shortDescZh: '事毕顺手压',
    shortDescEn: 'Compact on wrap-up',
    tipTitleZh: '✦ 智选压缩',
    tipTitleEn: '✦ Smart Compact',
    tipMetaZh: '活跃期热压 · L2/L3',
    tipMetaEn: 'Active · L2/L3',
    tipZh: '阶段完成后自动存档、压缩并收纳冷掉的子代理，免调阈值。',
    tipEn: 'Saves notes, compacts & archives idle subagents on wrap-up without threshold tuning.',
  },
  threshold: {
    key: 'threshold',
    labelZh: '📏 定额压缩',
    labelEn: '📏 Quota Compact',
    shortDescZh: '快满自动压',
    shortDescEn: 'At % / token cap',
    tipTitleZh: '📏 定额压缩',
    tipTitleEn: '📏 Quota Compact',
    tipMetaZh: '活跃期 · 固定阈值',
    tipMetaEn: 'Active · Fixed Cap',
    tipZh: '达到设定的比例或 Token 上限时，自动存档、压缩并收纳冷掉的子代理。',
    tipEn: 'Archives, compacts & retires idle subagents once usage hits your % or token cap.',
  },
  cold: {
    key: 'cold',
    labelZh: '🧊 隔夜冷压',
    labelEn: '🧊 Cold Resume',
    shortDescZh: '闲置提醒',
    shortDescEn: 'Idle reminder',
    tipTitleZh: '🧊 隔夜冷对话提醒',
    tipTitleEn: '🧊 Cold Chat Reminder',
    tipMetaZh: '平时隐形 · 变冷才提示',
    tipMetaEn: 'Hidden while warm · Reminds when cold',
    tipWhyZh: '对话变冷后再继续，会把全部上下文重读一遍，又贵又慢；点此先剪旧输出、归档冷掉的子代理再压缩，省钱且可上翻原文。',
    tipWhyEn: 'Resuming a cold cache re-reads all context (slow & costly). Prunes stale outputs, archives idle subagents & compacts (history stays readable).',
    tipHowZh: '仅在对话闲置变冷后轻提醒，不与智选/定额冲突；L3 如在设置中开启自动压缩才会到点静默执行。',
    tipHowEn: 'Reminds only after idle cooldown without conflicting with Smart/Quota; runs automatically only if enabled in Settings under L3.',
    tipZh: '对话变冷后再继续，会把全部上下文重读一遍，又贵又慢；仅在对话闲置变冷后轻提醒，点击会先剪旧输出、归档冷掉的子代理再压缩（原历史可上翻）。',
    tipEn: 'Resuming cold cache re-reads all context; reminds gently only when idle so you can prune stale outputs, archive idle subagents & compact.',
  },
}
