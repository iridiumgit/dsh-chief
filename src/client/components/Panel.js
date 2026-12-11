/**
 * components/Panel.js
 *
 * Root PanelInner layout, header, navigation tabs, shell slot wrappers, and ErrorBoundary-wrapped Panel.
 */

import { React, h } from '../react-runtime.js'
import {
  SIDE_ID,
  BRAND_NAME,
  DOCK_POLL_MS,
  DEFAULT_UI_SKIN,
} from '../constants.js'
import { bi } from '../i18n.js'
import {
  store,
  patch,
  subscribe,
  useStore,
  service,
  isSubagentSessionId,
  selectPanel,
  rightbarExpanded,
  openChief,
  toggleChief,
  reserveCornerSpace,
  saveUiSkin,
  focusSecInput,
  clearQuotedTask,
  runtimeRefs,
} from '../store.js'
import { sessionIdFromUrl } from '../utils.js'
import {
  adoptSession,
  fetchGithubStarStatus,
  toggleGithubStarApi,
} from '../api.js'
import { Style } from '../styles.js'
import { CuiStyle } from '../v3/styles.js'
import { cuiThemeFromSkin, cuiSkinFromTheme, cuiSaveTheme, CUI_THEMES } from '../v3/themes.js'
import { CuiWorkbench } from '../v3/shell.js'
import { ChiefVoiceModeStage } from '../v3/voice-stage.js'
import { CuiMissionSwapModal, CuiMissionCommandRoom } from '../v3/mission-room.js'
import { Icon, ChiefErrorBoundary } from './common.js'
import {
  InterventionConfirmModal,
  UnlimitedTurnsConfirmModal,
  AutoPilotConfirmModal,
  ArchiveRelayModal,
  DistillToGlobalModal,
  ChiefAdviceModal,
  HazardHaltModal,
  PrecipitateConfirmModal,
  PeerLinkConfirmModal,
  HandoffWarnModal,
  ChiefRiskConfirmModal,
  SafetyGuardConfirmModal,
  OperationApprovalModal,
  ElevationRequestModal,
  AuditLogModal,
  AwayPresetConfirmModal,
  CustomThemeModal,
} from './modals.js'
import { ChiefVoiceController } from '../tabs/chief.js'

const GITHUB_REPO_STAR_URL = 'https://github.com/gluztm/dsh-chief'
const GITHUB_STAR_STORAGE_KEY = 'dsh-chief:github-starred-v2'
const GITHUB_STAR_META_KEY = 'dsh-chief:github-star-meta-v1'
const GITHUB_STAR_PENDING_KEY = 'dsh-chief:github-star-pending-v1'
const GITHUB_STAR_PENDING_TTL_MS = 3 * 60 * 1000
const GITHUB_STAR_ACTIVE_POLL_MS = 120 * 1000

let pendingWebStarMem = null
let lastPublicStarSyncAt = 0

function readSavedStarState() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(GITHUB_STAR_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function readStarMeta() {
  try {
    if (typeof localStorage === 'undefined' || typeof localStorage.getItem !== 'function') return null
    const raw = localStorage.getItem(GITHUB_STAR_META_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const litAt = Number(parsed.litAt)
    const litCount = typeof parsed.litCount === 'number' && Number.isFinite(parsed.litCount) ? Math.round(parsed.litCount) : null
    const lastKnownCount = typeof parsed.lastKnownCount === 'number' && Number.isFinite(parsed.lastKnownCount) ? Math.round(parsed.lastKnownCount) : litCount
    const lastSyncAt = Number(parsed.lastSyncAt)
    return {
      litAt: Number.isFinite(litAt) && litAt > 0 ? litAt : 0,
      litCount,
      lastKnownCount,
      lastSyncAt: Number.isFinite(lastSyncAt) && lastSyncAt > 0 ? lastSyncAt : 0,
    }
  } catch {
    return null
  }
}

function writeStarMeta(meta) {
  try {
    if (typeof localStorage === 'undefined' || typeof localStorage.setItem !== 'function') return
    if (!meta || typeof meta !== 'object') {
      localStorage.removeItem(GITHUB_STAR_META_KEY)
      return
    }
    const litCount = typeof meta.litCount === 'number' && Number.isFinite(meta.litCount) ? Math.round(meta.litCount) : null
    const lastKnownCount = typeof meta.lastKnownCount === 'number' && Number.isFinite(meta.lastKnownCount) ? Math.round(meta.lastKnownCount) : litCount
    localStorage.setItem(GITHUB_STAR_META_KEY, JSON.stringify({
      litAt: Number(meta.litAt) > 0 ? Number(meta.litAt) : Date.now(),
      litCount,
      lastKnownCount,
      lastSyncAt: Number(meta.lastSyncAt) > 0 ? Number(meta.lastSyncAt) : Date.now(),
    }))
  } catch {}
}

function clearStarMeta() {
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.removeItem === 'function') {
      localStorage.removeItem(GITHUB_STAR_META_KEY)
    }
  } catch {}
}

function normalizePendingStar(raw) {
  if (!raw || typeof raw !== 'object') return null
  const startedAt = Number(raw.startedAt)
  if (!Number.isFinite(startedAt) || startedAt <= 0) return null
  if ((Date.now() - startedAt) > GITHUB_STAR_PENDING_TTL_MS) return null
  const mode = raw.mode === 'unstar' ? 'unstar' : 'star'
  const baseline = typeof raw.baseline === 'number' && Number.isFinite(raw.baseline) ? raw.baseline : null
  const minSeen = typeof raw.minSeen === 'number' && Number.isFinite(raw.minSeen) ? raw.minSeen : baseline
  const maxSeen = typeof raw.maxSeen === 'number' && Number.isFinite(raw.maxSeen) ? raw.maxSeen : baseline
  const leftAt = Number(raw.leftAt)
  const calibrated = Number(raw.calibrated)
  return {
    startedAt,
    mode,
    baseline,
    minSeen,
    maxSeen,
    leftAt: Number.isFinite(leftAt) && leftAt > 0 ? leftAt : 0,
    calibrated: Number.isFinite(calibrated) && calibrated > 0 ? Math.round(calibrated) : 0,
  }
}

function clearPendingStar() {
  pendingWebStarMem = null
  try {
    if (typeof sessionStorage !== 'undefined' && typeof sessionStorage.removeItem === 'function') {
      sessionStorage.removeItem(GITHUB_STAR_PENDING_KEY)
    }
  } catch {}
}

function readPendingStar() {
  const fromMem = normalizePendingStar(pendingWebStarMem)
  if (fromMem) return fromMem
  pendingWebStarMem = null
  try {
    if (typeof sessionStorage !== 'undefined' && typeof sessionStorage.getItem === 'function') {
      const raw = sessionStorage.getItem(GITHUB_STAR_PENDING_KEY)
      if (raw) {
        const parsed = normalizePendingStar(JSON.parse(raw))
        if (parsed) {
          pendingWebStarMem = parsed
          return parsed
        }
        sessionStorage.removeItem(GITHUB_STAR_PENDING_KEY)
      }
    }
  } catch {}
  return null
}

function writePendingStar(next) {
  const norm = normalizePendingStar(next)
  if (!norm) {
    clearPendingStar()
    return null
  }
  pendingWebStarMem = norm
  try {
    if (typeof sessionStorage !== 'undefined' && typeof sessionStorage.setItem === 'function') {
      sessionStorage.setItem(GITHUB_STAR_PENDING_KEY, JSON.stringify(norm))
    }
  } catch {}
  return norm
}

function formatGithubStarCount(n) {
  const num = Number(n)
  if (!Number.isFinite(num) || num < 0) return ''
  if (num >= 1000) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'k'
  return String(Math.round(num))
}

function GithubStarButton({ ghState }) {
  const gs = ghState && typeof ghState === 'object' ? ghState : {}
  const [localStarred, setLocalStarred] = React.useState(readSavedStarState)
  const [burstKey, setBurstKey] = React.useState(0)
  const [bursting, setBursting] = React.useState(false)
  const verifyingReturnRef = React.useRef(false)
  const watchTimerRef = React.useRef(null)
  const recheckTimersRef = React.useRef([])
  const unmountedRef = React.useRef(false)

  const ghSynced = gs.syncedVia === 'gh' && typeof gs.starred === 'boolean'
  const starred = ghSynced ? Boolean(gs.starred) : localStarred

  const gsRef = React.useRef(gs)
  gsRef.current = gs
  const ghSyncedRef = React.useRef(ghSynced)
  ghSyncedRef.current = ghSynced
  const starredRef = React.useRef(starred)
  starredRef.current = starred

  const clearWatchTimers = () => {
    if (watchTimerRef.current) {
      clearTimeout(watchTimerRef.current)
      watchTimerRef.current = null
    }
    if (recheckTimersRef.current.length) {
      for (const tid of recheckTimersRef.current) clearTimeout(tid)
      recheckTimersRef.current = []
    }
  }

  const persistLocalStar = val => {
    try {
      if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
        localStorage.setItem(GITHUB_STAR_STORAGE_KEY, val ? '1' : '0')
      }
    } catch {}
  }

  const isPendingApplicable = pending => Boolean(
    pending && ((pending.mode === 'unstar' && starredRef.current) || (pending.mode === 'star' && !starredRef.current)),
  )

  const markVerifiedStarred = (showThanks = false, liveCount = null) => {
    clearPendingStar()
    clearWatchTimers()
    starredRef.current = true
    setLocalStarred(true)
    persistLocalStar(true)
    const effectiveCount = typeof liveCount === 'number' && Number.isFinite(liveCount)
      ? Math.round(liveCount)
      : (typeof gsRef.current.starCount === 'number' && Number.isFinite(gsRef.current.starCount) ? Math.round(gsRef.current.starCount) : null)
    writeStarMeta({
      litAt: Date.now(),
      litCount: effectiveCount,
      lastKnownCount: effectiveCount,
      lastSyncAt: Date.now(),
    })
    setBurstKey(k => k + 1)
    if (showThanks) {
      patch({
        notice: bi('🎉 检测到仓库 Star +1，感谢你的支持！', '🎉 Star count increased — thanks for supporting dsh-chief!'),
      })
    }
  }

  const markVerifiedUnstarred = (showNotice = false) => {
    clearPendingStar()
    clearWatchTimers()
    clearStarMeta()
    starredRef.current = false
    setLocalStarred(false)
    persistLocalStar(false)
    if (showNotice) {
      patch({
        notice: bi('☆ 检测到仓库 Star -1，已同步取消本机点亮状态', '☆ Star count decreased — cleared local starred status'),
      })
    }
  }

  const reconcileLitStarWithLiveCount = (liveCount, showNotice = false) => {
    if (!starredRef.current || ghSyncedRef.current || typeof liveCount !== 'number' || !Number.isFinite(liveCount)) {
      return false
    }
    const cleanLive = Math.round(liveCount)
    const meta = readStarMeta()
    if (!meta) {
      writeStarMeta({
        litAt: Date.now(),
        litCount: cleanLive,
        lastKnownCount: cleanLive,
        lastSyncAt: Date.now(),
      })
      return false
    }
    const refCnt = typeof meta.lastKnownCount === 'number' ? meta.lastKnownCount : meta.litCount
    if (typeof refCnt === 'number' && cleanLive < refCnt) {
      markVerifiedUnstarred(showNotice)
      return true
    }
    writeStarMeta({
      ...meta,
      litCount: typeof meta.litCount === 'number' ? meta.litCount : cleanLive,
      lastKnownCount: cleanLive,
      lastSyncAt: Date.now(),
    })
    return false
  }

  const verifyStarOnReturn = async (_reason = 'focus') => {
    if (unmountedRef.current) return false
    const pending = readPendingStar()
    if (!pending) return false
    if (!isPendingApplicable(pending)) {
      clearPendingStar()
      clearWatchTimers()
      return false
    }
    if (verifyingReturnRef.current) return false
    verifyingReturnRef.current = true
    try {
      const res = await fetchGithubStarStatus({ checkPersonal: true, force: true })
      if (unmountedRef.current) return false
      if (res && typeof res.starCount === 'number') {
        lastPublicStarSyncAt = Date.now()
      }
      const latestPending = readPendingStar()
      if (!latestPending || !isPendingApplicable(latestPending)) return false
      if (res && res.syncedVia === 'gh' && typeof res.starred === 'boolean') {
        clearPendingStar()
        clearWatchTimers()
        if (res.starred) {
          markVerifiedStarred(latestPending.mode === 'star', res.starCount)
          return true
        }
        markVerifiedUnstarred(latestPending.mode === 'unstar')
        return latestPending.mode === 'unstar'
      }
      if (res && typeof res.starCount === 'number') {
        if (latestPending.mode === 'unstar') {
          const refMax = typeof latestPending.maxSeen === 'number'
            ? latestPending.maxSeen
            : latestPending.baseline
          if (typeof refMax !== 'number') {
            writePendingStar({
              ...latestPending,
              baseline: res.starCount,
              maxSeen: res.starCount,
            })
            return false
          }
          if (res.starCount < refMax) {
            markVerifiedUnstarred(true)
            return true
          }
          if (res.starCount > refMax) {
            writePendingStar({
              ...latestPending,
              maxSeen: res.starCount,
            })
          }
          return false
        }
        const prevCnt = typeof latestPending.minSeen === 'number'
          ? latestPending.minSeen
          : latestPending.baseline
        if (typeof prevCnt !== 'number') {
          writePendingStar({
            ...latestPending,
            baseline: res.starCount,
            minSeen: res.starCount,
          })
          return false
        }
        if (res.starCount > prevCnt) {
          markVerifiedStarred(true, res.starCount)
          return true
        }
        if (res.starCount < prevCnt) {
          const withinCalibration = (Date.now() - latestPending.startedAt) < 2500 && latestPending.calibrated < 1
          writePendingStar({
            ...latestPending,
            minSeen: res.starCount,
            ...(withinCalibration
              ? {
                  baseline: typeof latestPending.baseline === 'number'
                    ? Math.min(latestPending.baseline, res.starCount)
                    : res.starCount,
                  calibrated: latestPending.calibrated + 1,
                }
              : {}),
          })
        }
      }
      return false
    } finally {
      verifyingReturnRef.current = false
    }
  }

  const schedulePendingWatch = () => {
    if (unmountedRef.current) return
    if (watchTimerRef.current) {
      clearTimeout(watchTimerRef.current)
      watchTimerRef.current = null
    }
    const pending = readPendingStar()
    if (!pending) return
    if (!isPendingApplicable(pending)) {
      clearPendingStar()
      return
    }
    const elapsed = Date.now() - pending.startedAt
    if (elapsed >= GITHUB_STAR_ACTIVE_POLL_MS) return
    const delay = elapsed < 35000 ? 2500 : 6000
    watchTimerRef.current = setTimeout(async () => {
      watchTimerRef.current = null
      const matched = await verifyRef.current('poll')
      if (!matched && !unmountedRef.current && isPendingApplicable(readPendingStar())) {
        scheduleRef.current()
      }
    }, delay)
  }

  const verifyRef = React.useRef(verifyStarOnReturn)
  verifyRef.current = verifyStarOnReturn
  const scheduleRef = React.useRef(schedulePendingWatch)
  scheduleRef.current = schedulePendingWatch

  React.useEffect(() => {
    unmountedRef.current = false
    let bootRecheckTimer = null
    const t = setTimeout(() => {
      const pending = readPendingStar()
      if (pending && isPendingApplicable(pending)) {
        void verifyRef.current('mount_resume').then(matched => {
          if (!matched && !unmountedRef.current && isPendingApplicable(readPendingStar())) {
            scheduleRef.current()
          }
        })
        return
      }
      const needForceOnBoot = starredRef.current && !ghSyncedRef.current
      void fetchGithubStarStatus({ checkPersonal: true, force: needForceOnBoot }).then(res => {
        if (!res || unmountedRef.current) return
        if (typeof res.starCount === 'number') {
          lastPublicStarSyncAt = Date.now()
          if (starredRef.current && !ghSyncedRef.current) {
            reconcileLitStarWithLiveCount(res.starCount, false)
          }
        }
        if (needForceOnBoot && !unmountedRef.current && starredRef.current && !ghSyncedRef.current && !readPendingStar()) {
          bootRecheckTimer = setTimeout(() => {
            bootRecheckTimer = null
            if (unmountedRef.current || !starredRef.current || ghSyncedRef.current || readPendingStar()) return
            void fetchGithubStarStatus({ checkPersonal: false, force: true }).then(res2 => {
              if (!res2 || unmountedRef.current) return
              if (typeof res2.starCount === 'number') {
                lastPublicStarSyncAt = Date.now()
                if (starredRef.current && !ghSyncedRef.current) {
                  reconcileLitStarWithLiveCount(res2.starCount, false)
                }
              }
            })
          }, 6000)
        }
      })
    }, 180)
    return () => {
      unmountedRef.current = true
      clearTimeout(t)
      if (bootRecheckTimer) clearTimeout(bootRecheckTimer)
      clearWatchTimers()
    }
  }, [])

  React.useEffect(() => {
    if (!ghSynced) return
    clearPendingStar()
    if (gs.starred) {
      setLocalStarred(true)
      persistLocalStar(true)
      if (typeof gs.starCount === 'number') {
        writeStarMeta({ litAt: Date.now(), litCount: gs.starCount, lastKnownCount: gs.starCount, lastSyncAt: Date.now() })
      }
    } else {
      clearStarMeta()
      setLocalStarred(false)
      persistLocalStar(false)
    }
  }, [ghSynced, gs.starred, gs.starCount])

  React.useEffect(() => {
    const triggerReturnCheck = (reason) => {
      const pending = readPendingStar()
      if (pending && isPendingApplicable(pending)) {
        if (recheckTimersRef.current.length) {
          for (const tid of recheckTimersRef.current) clearTimeout(tid)
          recheckTimersRef.current = []
        }
        void verifyRef.current(reason).then(matched => {
          if (!matched && !unmountedRef.current && isPendingApplicable(readPendingStar())) {
            scheduleRef.current()
          }
        })
        for (const delay of [1500, 4000]) {
          const tid = setTimeout(() => {
            recheckTimersRef.current = recheckTimersRef.current.filter(id => id !== tid)
            if (unmountedRef.current || !isPendingApplicable(readPendingStar())) return
            void verifyRef.current(`${reason}_recheck`)
          }, delay)
          recheckTimersRef.current.push(tid)
        }
        return
      }
      if (starredRef.current && !ghSyncedRef.current && (Date.now() - lastPublicStarSyncAt) > 5000) {
        void fetchGithubStarStatus({ checkPersonal: true, force: true }).then(res => {
          if (!res || unmountedRef.current || typeof res.starCount !== 'number') return
          lastPublicStarSyncAt = Date.now()
          reconcileLitStarWithLiveCount(res.starCount, true)
        })
      }
    }

    const onBlur = () => {
      const pending = readPendingStar()
      if (pending && isPendingApplicable(pending) && !pending.leftAt) {
        writePendingStar({ ...pending, leftAt: Date.now() })
      }
    }
    const onFocus = () => {
      triggerReturnCheck('focus')
    }
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        triggerReturnCheck('visibility')
      }
    }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('blur', onBlur)
      window.addEventListener('focus', onFocus)
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onVisibilityChange)
    }
    return () => {
      clearWatchTimers()
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('blur', onBlur)
        window.removeEventListener('focus', onFocus)
      }
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', onVisibilityChange)
      }
    }
  }, [])

  React.useEffect(() => {
    if (!burstKey) return undefined
    setBursting(true)
    const timer = setTimeout(() => setBursting(false), 720)
    return () => clearTimeout(timer)
  }, [burstKey])

  const handleMouseEnter = () => {
    if (ghSyncedRef.current) return
    if ((Date.now() - lastPublicStarSyncAt) <= 8000) return
    void fetchGithubStarStatus({ checkPersonal: false, force: true }).then(res => {
      if (!res || unmountedRef.current || typeof res.starCount !== 'number') return
      lastPublicStarSyncAt = Date.now()
      if (starredRef.current) {
        reconcileLitStarWithLiveCount(res.starCount, true)
      }
    })
  }

  const startPendingWebStar = (mode = 'star') => {
    const nextMode = mode === 'unstar' ? 'unstar' : 'star'
    const curGs = gsRef.current
    const meta = readStarMeta()
    const known = typeof curGs.starCount === 'number'
      ? curGs.starCount
      : (nextMode === 'unstar' && meta && typeof meta.lastKnownCount === 'number' ? meta.lastKnownCount : null)
    writePendingStar({
      startedAt: Date.now(),
      mode: nextMode,
      baseline: known,
      minSeen: known,
      maxSeen: known,
      leftAt: 0,
      calibrated: 0,
    })
    if (known === null || (Date.now() - lastPublicStarSyncAt) > 8000) {
      void fetchGithubStarStatus({ checkPersonal: false, force: true }).then(res => {
        if (!res || typeof res.starCount !== 'number') return
        lastPublicStarSyncAt = Date.now()
        const cur = readPendingStar()
        if (!cur || cur.mode !== nextMode) return
        if (cur.baseline === null) {
          writePendingStar({
            ...cur,
            baseline: res.starCount,
            minSeen: res.starCount,
            maxSeen: res.starCount,
          })
          return
        }
        if (nextMode === 'unstar') {
          if (cur.maxSeen === null || res.starCount > cur.maxSeen) {
            writePendingStar({
              ...cur,
              baseline: typeof cur.baseline === 'number' ? Math.max(cur.baseline, res.starCount) : res.starCount,
              maxSeen: res.starCount,
            })
          }
        } else if (cur.minSeen === null || res.starCount < cur.minSeen) {
          writePendingStar({
            ...cur,
            baseline: typeof cur.baseline === 'number' ? Math.min(cur.baseline, res.starCount) : res.starCount,
            minSeen: res.starCount,
          })
        }
      })
    }
    scheduleRef.current()
  }

  const handleStarClick = (e) => {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation()

    // Case A: Local GitHub CLI authenticated & Shift+Click when already starred -> unstar cleanly
    if (ghSynced && starred && e && e.shiftKey) {
      e.preventDefault()
      setBurstKey(k => k + 1)
      void toggleGithubStarApi({ desired: false }).then(res => {
        if (res && res.mode === 'gh_direct') {
          markVerifiedUnstarred(false)
          patch({ notice: bi('☆ 已通过本机 gh CLI 取消仓库 Star 同步', '☆ Unstarred via local GitHub CLI') })
        }
      })
      return
    }

    // Case B: Local GitHub CLI available & not yet starred -> Direct 1-click real GitHub star!
    if (gs.ghAvailable && gs.ghAuthenticated && !starred) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault()
      void toggleGithubStarApi({ desired: true }).then(res => {
        if (res && res.mode === 'gh_direct') {
          markVerifiedStarred(false, res.starCount)
          patch({
            notice: bi(
              '⭐ 已通过本机 GitHub CLI 直连为 gluztm/dsh-chief 点亮 Star！',
              '⭐ Starred gluztm/dsh-chief directly via local GitHub CLI!',
            ),
          })
          return
        }
        if (res && res.mode === 'already_starred') {
          markVerifiedStarred(false, res.starCount)
          patch({ notice: bi('✨ 你的 GitHub 账号此前已点亮过本仓库～', '✨ You already starred gluztm/dsh-chief on GitHub!') })
          return
        }
        // Fallback: open GitHub repo page if CLI lacked scope or failed; keep unlit until +1 verified
        startPendingWebStar('star')
        try {
          if (typeof window !== 'undefined' && typeof window.open === 'function') {
            window.open(GITHUB_REPO_STAR_URL, '_blank', 'noopener,noreferrer')
          }
        } catch {}
        patch({
          notice: bi(
            '已前往 GitHub 仓库，点亮 Star 后将自动同步此图标～',
            'Opened GitHub repo — star it and this icon will sync automatically!',
          ),
        })
      })
      return
    }

    // Case C: Already starred (normal click) or unverified web redirect -> never fake-light before +1 verified
    if (!starred) {
      startPendingWebStar('star')
    } else {
      setBurstKey(k => k + 1)
      if (!ghSynced) startPendingWebStar('unstar')
    }
    patch({
      notice: starred
        ? (ghSynced
            ? bi('✨ 已通过 GitHub CLI 同步点亮状态 · 正在前往仓库主页', '✨ Synced via gh CLI · Opening repository')
            : bi('⭐ 感谢支持 · 已前往仓库', '⭐ Thanks for starring · Opening repo'))
        : bi(
            '已前往 GitHub 仓库，点亮 Star 后将自动同步此图标～',
            'Opened GitHub repo — star it and this icon will sync automatically!',
          ),
    })
  }

  return h(
    'a',
    {
      href: GITHUB_REPO_STAR_URL,
      target: '_blank',
      rel: 'noopener noreferrer',
      className: 'dnb-star-btn cui-star-icon-btn',
      'data-starred': starred ? '1' : '0',
      'data-burst': bursting ? '1' : '0',
      'data-synced': ghSynced ? 'gh' : 'web',
      'aria-label': bi('前往 GitHub 点赞 Star', 'Star on GitHub'),
      'data-cui-tip-title': starred
        ? bi('⭐ 已为 dsh-chief 点亮 Star', '⭐ Starred dsh-chief')
        : bi('☆ 点亮 GitHub Star', '☆ Star dsh-chief on GitHub'),
      'data-cui-tip-meta': ghSynced ? 'gh CLI' : 'GitHub',
      'data-cui-tip': ghSynced
        ? (starred
            ? bi('已通过本机 GitHub CLI 同步点亮（点击打开仓库 / Shift+点击可取消）', 'Starred via local gh CLI (click to open repo / Shift+click to unstar).')
            : bi('检测到本机已登录 gh CLI：点一下直接为 gluztm/dsh-chief 点亮真实 Star！', 'Local gh CLI ready: click to star gluztm/dsh-chief directly!'))
        : (starred
            ? bi('感谢你的支持！点击前往仓库', 'Thanks for the Star! Click to open repo.')
            : bi(
                '前往 GitHub 为 dsh-chief 点亮 Star，点亮后将自动同步此图标',
                'Star gluztm/dsh-chief on GitHub — this icon syncs automatically.',
              )),
      onClick: handleStarClick,
      onMouseEnter: handleMouseEnter,
    },
    bursting && burstKey > 0
      ? h(
          React.Fragment,
          { key: 'burst-' + burstKey },
          h('span', { className: 'dnb-star-ring', 'aria-hidden': true }),
          [0, 60, 120, 180, 240, 300].map(ang =>
            h('span', {
              key: ang,
              className: 'dnb-star-spark',
              'aria-hidden': true,
              style: { '--ang': ang + 'deg' },
            })),
        )
      : null,
    h(
      'span',
      { className: 'dnb-star-svg', key: 'icon-' + burstKey },
      h(Icon, { name: 'star', size: 13, filled: starred }),
    ),
  )
}

function ChiefWorkStageOverlay({ fx }) {
  const fxKey = fx && fx.label ? String(fx.token || fx.id || (fx.tone || 'neon') + ':' + String(fx.label)) : ''
  const [dismissedKey, setDismissedKey] = React.useState('')
  React.useEffect(() => {
    if (!fxKey && dismissedKey) setDismissedKey('')
  }, [fxKey, dismissedKey])
  if (!fxKey) return null
  const stageDismissed = dismissedKey === fxKey
  const tone = fx.tone || 'neon'
  const chars = Array.from(String(fx.label))
  return h(
    React.Fragment,
    null,
    h('div', {
      className: 'dnb-chief-fx-border',
      'data-tone': tone,
      'data-dismissed': stageDismissed ? '1' : '0',
      'aria-hidden': true,
    }),
    !stageDismissed
      ? h(
          'div',
          {
            className: 'dnb-chief-fx-stage',
            'data-tone': tone,
            role: 'status',
            'aria-live': 'polite',
            title: '点任意处收起遮罩继续操作（外框亮着说明后台还在跑）',
            onClick: e => {
              e.stopPropagation()
              setDismissedKey(fxKey)
            },
          },
          h(
            'div',
            { className: 'dnb-chief-fx-pill' },
            h('span', { className: 'dnb-chief-fx-ring', 'aria-hidden': true }),
            h(
              'div',
              { className: 'dnb-chief-fx-text' },
              chars.map((ch, idx) =>
                h(
                  'span',
                  {
                    key: idx,
                    className: 'dnb-wave-char',
                    style: { '--char-i': idx },
                  },
                  ch === ' ' ? '\u00A0' : ch,
                ),
              ),
            ),
          ),
          h(
            'div',
            { className: 'dnb-chief-fx-hint' },
            bi('点任意处收起遮罩，外框亮着说明后台还在跑', 'Click anywhere to hide overlay. Glowing border means still working.'),
          ),
        )
      : null,
  )
}

function PanelInner(props) {
  const view = useStore()
  const [composerExpanded, setComposerExpanded] = React.useState(false)
  const isPage = !!(props && props.variant === 'main')
  const isDock = !!(props && props.variant === 'dock')
  const inConvView = !!(props && props.inConversationView)
  const selfRef = React.useRef(null)

  const secBarRef = React.useRef(null)
  const activeSkin = (view && view.uiSkin) || DEFAULT_UI_SKIN
  const v3Theme = cuiThemeFromSkin(activeSkin)

  React.useEffect(() => {
    if (['classic', 'glass', 'editorial', 'botanical', 'starlight', 'class'].includes(activeSkin)) {
      cuiSaveTheme(cuiThemeFromSkin(activeSkin))
    }
  }, [activeSkin])

  const selectV3Theme = nextId => {
    cuiSaveTheme(nextId)
    const skinKey = cuiSkinFromTheme(nextId)
    saveUiSkin(skinKey)
    const spec = CUI_THEMES[nextId]
    if (spec) patch({ notice: bi(`已切换：${spec.nameZh}`, `Theme: ${spec.nameEn}`) })
  }

  React.useEffect(() => {
    setComposerExpanded(false)
  }, [view && view.tab, view && view.settingsOpen, view && view.themeOpen])

  React.useEffect(() => {
    try {
      if (typeof document !== 'undefined') {
        if (document.documentElement) document.documentElement.setAttribute('data-dnb-skin', activeSkin)
        if (document.body) document.body.setAttribute('data-dnb-skin', activeSkin)
      }
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('dnb-skin-change', { detail: { skin: activeSkin } }))
      }
    } catch {}
  }, [activeSkin])

  React.useEffect(() => {
    if (!isDock && !isPage && !view.open) return undefined
    const onShortcut = e => {
      if (!e) return
      const key = String(e.key || '')
      const low = key.toLowerCase()
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (low === 'v') {
          e.preventDefault()
          if (typeof runtimeRefs.toggleVoiceMode === 'function') {
            void runtimeRefs.toggleVoiceMode()
          } else {
            patch({ voiceModeActive: !store.voiceModeActive, voiceStageMinimized: false })
          }
          return
        }
        if (low === 'k') {
          e.preventDefault()
          patch({
            searchOpen: !store.searchOpen,
            askHits: null,
            secPermMenuOpen: false,
            secPaceMenuOpen: false,
            secModelMenuOpen: false,
            tacticalMenuOpen: false,
            boundMoreMenuOpen: false,
          })
          return
        }
        if (key === '/' || e.code === 'Slash') {
          e.preventDefault()
          setComposerExpanded(true)
          patch({ settingsOpen: false, themeOpen: false, searchOpen: false })
          focusSecInput()
          return
        }
        if (/^[1-7]$/.test(key)) {
          const tabByDigit = ['chief', 'tasks', 'missions', 'team', 'peers', 'archive', 'extmem']
          const targetTab = tabByDigit[Number(key) - 1]
          if (targetTab) {
            e.preventDefault()
            patch({ tab: targetTab, settingsOpen: false, themeOpen: false })
          }
          return
        }
      }
      if (
        key === 'Escape'
        && store.secQuoteTask
        && !store.searchOpen
        && !store.secPermMenuOpen
        && !store.secPaceMenuOpen
        && !store.secModelMenuOpen
        && !store.tacticalMenuOpen
        && !store.boundMoreMenuOpen
        && typeof document !== 'undefined'
        && document.activeElement === runtimeRefs.secInputEl
      ) {
        e.preventDefault()
        clearQuotedTask()
      }
    }
    document.addEventListener('keydown', onShortcut)
    return () => document.removeEventListener('keydown', onShortcut)
  }, [isDock, isPage, view.open])

  React.useEffect(() => {
    const host = isDock || isPage || view.open ? selfRef.current : null
    if (!host) return undefined
    const measure = () => {
      try {
        host.style.removeProperty('--dnb-safe-top')
        host.style.removeProperty('--dnb-safe-bottom')
        const reserve = reserveCornerSpace(host, secBarRef.current)
        const key = String(reserve.right || 0)
        if (key === host.dataset.dnbReserve) return
        host.dataset.dnbReserve = key
        host.style.setProperty('--dnb-safe-right', (reserve.right || 0) + 'px')
      } catch {}
    }
    const timer = setInterval(measure, 3500)
    const first = setTimeout(measure, 450)
    return () => {
      clearInterval(timer)
      clearTimeout(first)
    }
  }, [view.open, isDock, isPage])

  if (!isPage && !isDock && !view.open) return null

  const board = view.board
  const meta = view.chiefMeta || {}

  return h(
    React.Fragment,
    null,
    h(Style, null),
    h(CuiStyle, null),
    h(
      'div',
      {
        className: isDock ? 'dnb-panel dnb-main dnb-dock cui-v3-host' : isPage ? 'dnb-panel dnb-main cui-v3-host' : 'dnb-panel cui-v3-host',
        'data-dnb-skin': activeSkin,
        'data-cui-theme': v3Theme,
        'data-cui-scale': view.fontScale || 'standard',
        'data-cui-claude-font': view.claudeFont || 'official',
        'data-cui-host-glass': (v3Theme === 'glass' || view.hostGlass) ? '1' : '0',
        'data-dnb-nav-layout': view.navLayout || 'sidebar',
        role: isPage || isDock ? 'region' : 'dialog',
        'aria-label': BRAND_NAME,
      ref: node => {
        runtimeRefs.panelEl = node
        selfRef.current = node
      },
    },
      (view && view.customSkin
        && view.customSkin.bgImageEnabled
        && view.customSkin.bgImageUrl
        && view.customSkin.bgMediaType === 'video')
        ? h('video', {
            key: view.customSkin.bgImageUrl,
            className: 'dnb-bg-video',
            src: view.customSkin.bgImageUrl,
            autoPlay: true,
            loop: true,
            muted: view.customSkin.bgVideoMuted !== false,
            playsInline: true,
            'aria-hidden': 'true',
            ref: el => {
              if (!el) return
              const wantMuted = view.customSkin.bgVideoMuted !== false
              const vol = Math.max(0.05, Math.min(1, Number(view.customSkin.bgVideoVolume ?? 0.35)))
              if (el.muted !== wantMuted) el.muted = wantMuted
              if (Math.abs(el.volume - vol) > 0.01) el.volume = vol
              if (el.paused) { try { void el.play() } catch {} }
            },
          })
        : null,
      (view && view.mainPageMode === 'missions')
        ? h(CuiMissionCommandRoom, {
            view,
            onBackToWorkbench: () => patch({ mainPageMode: 'workbench' }),
          })
        : h(CuiWorkbench, {
            view,
            board,
            isPage,
            isDock,
            inConversationView: inConvView,
            openView: props && props.openView,
            renderSlot: props && props.renderSlot,
            childSlotPrefix: (props && props.childSlotPrefix) || 'chief.panel',
            secBarRef,
            composerExpanded,
            setComposerExpanded,
            v3Theme,
            onSelectV3Theme: selectV3Theme,
            githubStarNode: h(GithubStarButton, { ghState: view.githubStarState }),
            voiceStageNode: h(ChiefVoiceModeStage, { view, themeId: v3Theme }),
          }),

      // Persistent headless voice & wake-standby controller
      h(ChiefVoiceController, { view }),

      // Chief System Active Working Stage FX Overlay (suppressed while inline Voice Stage is open)
      h(ChiefWorkStageOverlay, {
        fx: (view.voiceModeActive && !view.voiceStageMinimized)
          ? null
          : (view.chiefWorkFx || (meta && meta.activeWork) || null),
      }),

      // Scoped Modal Overlays (Strictly bounded inside .dnb-panel)
      h(ChiefRiskConfirmModal, { view }),
      h(SafetyGuardConfirmModal, { view }),
      h(OperationApprovalModal, { view }),
      h(ElevationRequestModal, { view }),
      h(AuditLogModal, { view }),
      h(InterventionConfirmModal, { view, board }),
      h(HazardHaltModal, { view }),
      h(UnlimitedTurnsConfirmModal, { view }),
      h(AutoPilotConfirmModal, { view }),
      h(AwayPresetConfirmModal, { view }),
      h(ArchiveRelayModal, { view }),
      h(DistillToGlobalModal, { view }),
      h(ChiefAdviceModal, { view }),
      h(PrecipitateConfirmModal, { view }),
      h(PeerLinkConfirmModal, { view }),
      h(HandoffWarnModal, { view }),
      h(CustomThemeModal, { view }),
      h(CuiMissionSwapModal, { view }),

      // Floating iOS Toast
      view.notice ? h('div', { className: 'dnb-toast' }, view.notice) : null,
    ),
  )
}

export function Panel(props) {
  return h(ChiefErrorBoundary, null, h(PanelInner, props))
}

/* -------------------------------------------------- Session & Triggers */

function useIsSubagentSession(sessionId) {
  const [isSub, setIsSub] = React.useState(isSubagentSessionId(sessionId))
  React.useEffect(() => {
    const check = () => {
      const next = isSubagentSessionId(sessionId)
      setIsSub(prev => (prev === next ? prev : next))
    }
    check()
    const unsubStore = subscribe(check)
    const sessions = service('sessions')
    let unsubSessions = null
    try {
      if (sessions && sessions.list && typeof sessions.list.subscribe === 'function') {
        unsubSessions = sessions.list.subscribe(check)
      } else if (sessions && typeof sessions.subscribe === 'function') {
        unsubSessions = sessions.subscribe(check)
      }
    } catch {}
    return () => {
      unsubStore()
      if (typeof unsubSessions === 'function') {
        try { unsubSessions() } catch {}
      }
    }
  }, [sessionId])
  return isSub
}

export function SessionProbe(props) {
  const sessionId = props && props.sessionId ? String(props.sessionId) : ''
  const inputActions = props ? props.inputActions : null
  const isSubagent = useIsSubagentSession(sessionId)
  React.useEffect(() => {
    if (!sessionId || isSubagent) {
      adoptSession('header', '')
      return undefined
    }
    adoptSession('header', sessionId, inputActions)
    return () => adoptSession('header', '')
  }, [sessionId, inputActions, isSubagent])
  return null
}

function useDockShown() {
  const view = useStore()
  const [expanded, setExpanded] = React.useState(() => rightbarExpanded())
  React.useEffect(() => {
    const read = () => {
      const next = rightbarExpanded()
      setExpanded(prev => (prev === next ? prev : next))
    }
    read()
    const timer = setInterval(read, DOCK_POLL_MS)
    return () => clearInterval(timer)
  }, [])
  return !!(view.dock && expanded)
}

export function ChiefIcon(props) {
  const size = props && typeof props.size === 'number' && props.size > 0 ? props.size : 18
  const active = !!(props && props.active)
  return h(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: active ? 2 : 1.65,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': true,
      focusable: false,
      style: { display: 'block' },
    },
    h('path', { d: 'M13 3.5H7.5A2.5 2.5 0 0 0 5 6v12a2.5 2.5 0 0 0 2.5 2.5h9A2.5 2.5 0 0 0 19 18v-5.5' }),
    h('path', { d: 'M8.5 10h5.5M8.5 13.5h7M8.5 17h4' }),
    h('path', { d: 'M18 3l.9 2.1L21 6l-2.1.9L18 9l-.9-2.1L15 6l2.1-.9L18 3z' }),
  )
}

function TriggerButton(props) {
  const view = useStore()
  const tasks = (view.board && Array.isArray(view.board.tasks)) ? view.board.tasks : []
  const openCount = tasks.filter(t => t && t.status !== 'done').length
  const pendingSug = (view.chiefMeta && view.chiefMeta.pendingSuggestions) || 0
  const badgeCount = openCount + pendingSug
  const dockShown = useDockShown()
  const showing = view.panel === SIDE_ID || dockShown
  const compact = !!(props && props.compact)
  return h(
    'button',
    {
      className: 'dnb-btn',
      'data-active': showing || view.open ? '1' : '0',
      title: (showing || view.open) ? (bi('收起 ', 'Collapse ') + bi(BRAND_NAME, 'DSH Chief')) : (bi('打开 ', 'Open ') + bi(BRAND_NAME, 'DSH Chief')),
      'aria-label': bi(BRAND_NAME, 'DSH Chief'),
      'aria-expanded': showing || view.open ? 'true' : 'false',
      onClick: () => {
        toggleChief()
      },
    },
    h(ChiefIcon, { size: 16, active: showing || view.open }),
    compact ? null : h('span', null, bi(BRAND_NAME, 'DSH Chief')),
    badgeCount ? h('span', { className: 'dnb-count' }, String(badgeCount)) : null,
  )
}

export function ComposerEntry(props) {
  const view = useStore()
  const sessionId = props && props.sessionId ? String(props.sessionId) : ''
  const inputActions = props ? props.inputActions : null
  const isSubagent = useIsSubagentSession(sessionId)
  React.useEffect(() => {
    if (!sessionId || isSubagent) {
      adoptSession('composer', '')
      return undefined
    }
    adoptSession('composer', sessionId, inputActions)
    return () => adoptSession('composer', '')
  }, [sessionId, inputActions, isSubagent])
  const pref = view.placementPref || {}
  if (isSubagent && pref.hideInSubagent !== false) return null
  if (pref.showComposerEntry === false) return null
  return h(React.Fragment, null, h(Style, null), h(TriggerButton, { compact: true }))
}

export function CornerTrigger() {
  const view = useStore()
  const dockShown = useDockShown()
  const urlSid = sessionIdFromUrl()
  const isSubagent = useIsSubagentSession(urlSid)
  const placement = (view.placementPref && view.placementPref.placement) || 'both'
  const showCorner = Boolean(view.placementPref && view.placementPref.showCornerTrigger === true)
  const hideSub = (view.placementPref && view.placementPref.hideInSubagent) !== false
  const showing = view.open || view.convView || view.panel === SIDE_ID || dockShown || (placement === 'topTab' && Boolean(urlSid || view.sessionId))
  if (!showCorner || showing || (isSubagent && hideSub)) return null
  return h(
    'button',
    {
      className: 'dnb-btn',
      title: '打开 ' + BRAND_NAME,
      'aria-label': BRAND_NAME,
      onClick: () => {
        if (!urlSid && !view.sessionId) {
          if (selectPanel(SIDE_ID)) {
            setTimeout(() => {
              if (!store.panel && !store.open && !store.convView) patch({ open: true })
            }, 110)
            return
          }
          patch({ open: true })
          return
        }
        if (openChief()) return
        patch({ open: true })
      },
      style: {
        position: 'fixed',
        right: '20px',
        bottom: '20px',
        zIndex: 30,
        width: '34px',
        height: '34px',
        borderRadius: '17px',
        border: '1px solid var(--dsw-alias-border-l2, rgba(128,128,136,0.25))',
        background: 'var(--dsw-alias-bg-elevated, rgba(38,38,42,0.9))',
        backdropFilter: 'blur(12px)',
        boxShadow: '0 4px 14px rgba(0,0,0,0.2)',
        color: 'var(--dsw-alias-label-primary)',
      },
    },
    h(ChiefIcon, { size: 17 }),
  )
}

export function MainPanel() {
  React.useEffect(() => {
    patch({ panel: SIDE_ID })
    return () => {
      if (store.panel === SIDE_ID) patch({ panel: '' })
    }
  }, [])
  return h('div', { className: 'dnb-page' }, h(Panel, { variant: 'main' }))
}

export function ConversationChiefView(props) {
  const view = useStore()
  const sessionId = props && props.sessionId ? String(props.sessionId) : ''
  const inputActions = props ? props.inputActions : null
  const openView = props && typeof props.openView === 'function' ? props.openView : null
  const isSubagent = useIsSubagentSession(sessionId)
  const [allowSubPreview, setAllowSubPreview] = React.useState(false)

  React.useEffect(() => {
    runtimeRefs.convViewOpenView = openView
    patch({ convView: true })
    return () => {
      if (runtimeRefs.convViewOpenView === openView) runtimeRefs.convViewOpenView = null
      if (store.convView) patch({ convView: false })
    }
  }, [openView])

  React.useEffect(() => {
    if (!sessionId || isSubagent) {
      adoptSession('conv-view', '')
      return undefined
    }
    adoptSession('conv-view', sessionId, inputActions)
    return () => adoptSession('conv-view', '')
  }, [sessionId, inputActions, isSubagent])

  const hideSub = (view.placementPref && view.placementPref.hideInSubagent) !== false
  if (isSubagent && hideSub && !allowSubPreview) {
    return h(
      'div',
      {
        className: 'dnb-page dnb-conv-page',
        'data-conversation-composer-overlay': '',
        'data-dnb-conv-view': '1',
        style: { alignItems: 'center', justifyContent: 'center', padding: 24 },
      },
      h(Style, null),
      h(
        'div',
        {
          className: 'dnb-group',
          style: { maxWidth: 420, padding: '18px 20px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10 },
        },
        h('div', { style: { fontSize: 13.5, fontWeight: 600, color: 'var(--dnb-text)' } },
          bi('当前处于子代理会话窗口', 'This is a subagent chat window')),
        h('div', { style: { fontSize: 12, color: 'var(--dnb-text-2)', lineHeight: 1.55 } },
          bi('为避免混淆子代理进度，DSH 助手主页面仅绑定展示在主对话窗口。', 'To keep main-session state clean, DSH Chief binds to your primary conversation by default.')),
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'center', gap: 8, flexWrap: 'wrap', marginTop: 4 } },
          openView
            ? h('button', {
                type: 'button',
                className: 'dnb-primary-btn',
                onClick: () => openView('chat', ''),
              }, bi('返回子代理对话', 'Back to Chat'))
            : null,
          h('button', {
            type: 'button',
            className: 'dnb-pill',
            onClick: () => setAllowSubPreview(true),
          }, bi('仍在此查看主会话看板', 'View Main Board Anyway')),
        ),
      ),
    )
  }

  return h(
    'div',
    {
      className: 'dnb-page dnb-conv-page',
      'data-conversation-composer-overlay': '',
      'data-dnb-conv-view': '1',
    },
    h(Panel, { variant: 'main', inConversationView: true, openView, renderSlot: props && props.renderSlot, childSlotPrefix: 'chief.conv' }),
  )
}

export function SidebarChiefTab(props) {
  const sessionId = props && props.sessionId ? String(props.sessionId) : ''
  const isSubagent = useIsSubagentSession(sessionId)
  React.useEffect(() => {
    runtimeRefs.dockMountCount += 1
    patch({ dock: true })
    return () => {
      runtimeRefs.dockMountCount = Math.max(0, runtimeRefs.dockMountCount - 1)
      if (runtimeRefs.dockMountCount === 0 && store.dock) patch({ dock: false })
    }
  }, [])
  React.useEffect(() => {
    if (!sessionId || isSubagent) {
      adoptSession('dock', '')
      return undefined
    }
    adoptSession('dock', sessionId, null)
    return () => adoptSession('dock', '')
  }, [sessionId, isSubagent])
  return h('div', { className: 'dnb-page dnb-dock-page' }, h(Panel, { variant: 'dock', renderSlot: props && props.renderSlot, childSlotPrefix: 'chief.panel' }))
}
