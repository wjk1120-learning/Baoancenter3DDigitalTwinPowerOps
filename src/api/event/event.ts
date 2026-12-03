/**
 * 事件接口（§3 事件管理模块，契约唯一依据 = docs/BZ-Hospital-API.md）。
 * 当前范围：3.1 today 全量 / 3.2 grouped 聚合 / 3.4 stats 统计 / 3.10 handle
 * / 今日等级分布（契约无「今日×等级」现成接口，由 3.1 真实计数归并）。
 * 另含设备历史(3.3)、箱柜分级(3.5)、楼栋告警数(3.7/3.8) 与未处理列表(3.11) 接口；
 * 映射纯函数见 ./mappers。实现不参考福永 api 层代码（仅结构对照）。
 */
import { bzGet, bzPost, DATA_FETCH_TIMEOUT_MS } from '../../utils/http'
import type { AlertEventLevel, AlertItem } from '../hospital/types'
import type {
  BuildingDailyAlarm,
  DeviceEventGroup,
  EventBrief,
  EventInfo,
  EventLevelStats,
  EventStatsResult,
  EventStatsVo,
  SuperDeviceAlarmStats,
} from './types'
import {
  briefToEventInfo,
  coerceEventBrief,
  coerceEventInfo,
  mapEventInfoToAlert,
  normalizeEventLevel,
} from './mappers'

/** CET 统一请求：信封解包/GET 闪断重试由 utils/http 拦截器处理；silent 后台拉取失败不弹窗 */
async function eventGet<T>(path: string): Promise<T> {
  return bzGet<T>(path, undefined, { timeout: DATA_FETCH_TIMEOUT_MS, silent: true })
}

/** 3.1 今日告警全量 → EventInfo[]（今日等级分布专用；v5.9.2 起契约取消分页，
 *  List<EventBrief> 直返，一次请求即全量。面板用的 AlertItem 版见 fetchTodayAlerts） */
async function fetchTodayEventInfos(): Promise<EventInfo[]> {
  const data = await eventGet<EventBrief[] | null>('/event/today')
  return (Array.isArray(data) ? data : [])
    .map((raw) => {
      const brief = coerceEventBrief(raw)
      if (brief) return briefToEventInfo(brief)
      return coerceEventInfo(raw)
    })
    .filter((e): e is EventInfo => e != null)
}

/** 3.1 今日告警全量 → AlertItem[]（医院总览告警面板专用：WS 断线重连/单条推送后的
 *  全量对齐数据源；v5.9.2 起契约取消分页，List<EventBrief> 直返按时间倒序） */
export async function fetchTodayAlerts(): Promise<AlertItem[]> {
  const data = await eventGet<EventBrief[] | null>('/event/today')
  const items: AlertItem[] = []
  for (const raw of Array.isArray(data) ? data : []) {
    const brief = coerceEventBrief(raw)
    const info = brief ? briefToEventInfo(brief) : coerceEventInfo(raw)
    if (info) items.push(mapEventInfoToAlert(info))
  }
  return items
}

async function loadEventGrouped(level?: number): Promise<DeviceEventGroup[]> {
  const path =
    level != null ? `/event/grouped?level=${normalizeEventLevel(level)}` : '/event/grouped'
  return ((await eventGet<unknown[]>(path)) ?? [])
    .map(normalizeDeviceEventGroup)
    .filter((g): g is DeviceEventGroup => g != null)
}

/** 3.2 按设备聚合查询全量告警（可按等级过滤；v3.43 起 3.4 /grouped/level 合并进此处）。
 *  前端不缓存（2026-11-25 用户拍板）：数据新鲜度由后端 Redis 兜，页面手动刷新即真请求 */
export async function fetchEventGrouped(level?: number): Promise<DeviceEventGroup[]> {
  return loadEventGrouped(level)
}

/** 按事件等级拉取设备聚合列表（= fetchEventGrouped 带 level，语义别名供页面用） */
export async function fetchEventGroupedByLevel(eventLevel: number): Promise<DeviceEventGroup[]> {
  return loadEventGrouped(normalizeEventLevel(eventLevel))
}

function normalizeDeviceEventGroup(raw: unknown): DeviceEventGroup | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const events = Array.isArray(o.events)
    ? o.events
        .map((raw) => {
          const brief = coerceEventBrief(raw)
          if (brief) return briefToEventInfo(brief)
          return coerceEventInfo(raw)
        })
        .filter((e): e is EventInfo => e != null)
    : []
  const latestTimeStr =
    events.reduce((best, e) => ((e.timeStr || '') > best ? e.timeStr : best), '') ||
    formatTsMs(Number(o.latestTsMs ?? 0))
  return {
    deviceName: String(o.deviceName ?? ''),
    deviceId: String(o.deviceId ?? ''),
    count: Number(o.count ?? events.length) || 0,
    latestTsMs: Number(o.latestTsMs ?? 0),
    latestTimeStr,
    highestLevel: Number(o.highestLevel ?? 3),
    events,
  }
}

function formatTsMs(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return ''
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/** 3.10 标记事件已处理（POST /event/{eventId}/handle）；成功后服务端刷新缓存并 WS 推送 */
export async function handleEvent(eventId: string): Promise<boolean> {
  const id = String(eventId || '').trim()
  if (!id) return false
  const data = await bzPost<boolean>(`/event/${encodeURIComponent(id)}/handle`, undefined, {
    timeout: DATA_FETCH_TIMEOUT_MS,
  })
  return data === true
}

function normalizeEventStatsVo(raw: unknown): EventStatsVo {
  // §3.6 契约字段（camelCase，handleRate 无告警时为 0.00）；不做大小写兜底
  const o = (raw ?? {}) as Record<string, unknown>
  const num = (key: string): number => {
    const n = Number(o[key])
    return Number.isFinite(n) ? n : 0
  }
  const handleRate = Number(o.handleRate)
  return {
    totalAlarmCount: num('totalAlarmCount'),
    todayAlarmCount: num('todayAlarmCount'),
    unhandledAlarmCount: num('unhandledAlarmCount'),
    handleRate: Number.isFinite(handleRate) ? handleRate : undefined,
    urgentCount: num('urgentCount'),
    criticalCount: num('criticalCount'),
    normalCount: num('normalCount'),
    infoCount: num('infoCount'),
    cacheTs: num('cacheTs') || undefined,
    error: String(o.error ?? '') || undefined,
  }
}

function mapEventStats(vo: EventStatsVo): EventStatsResult {
  return {
    day: new Date().toISOString().slice(0, 10),
    totalEvents: Number(vo.totalAlarmCount) || 0,
    unhandledEvents: Number(vo.unhandledAlarmCount) || 0,
    todayAlarmCount: Number(vo.todayAlarmCount) || 0,
    handleRate: Number.isFinite(vo.handleRate) ? Number(vo.handleRate) : undefined,
    urgentCount: Number(vo.urgentCount) || 0,
    criticalCount: Number(vo.criticalCount) || 0,
    levelDistribution: {
      '1': Number(vo.urgentCount) || 0,
      '2': Number(vo.criticalCount) || 0,
      '3': Number(vo.normalCount) || 0,
      '4': Number(vo.infoCount) || 0,
    },
    typeDistribution: {},
    cacheTs: Number(vo.cacheTs) || undefined,
    error: vo.error ? String(vo.error) : undefined,
  }
}

/** 3.4 分级统计（前端不缓存，同 fetchEventGrouped 口径） */
export async function fetchEventStats(): Promise<EventStatsResult> {
  return mapEventStats(normalizeEventStatsVo(await eventGet<unknown>('/event/stats')))
}

/** §3.3 按设备查询历史告警（GET /event/devices/{deviceId}/events，按时间降序） */
export async function fetchDeviceHistoryEvents(deviceId: number): Promise<EventBrief[]> {
  if (!deviceId) return []
  const data = await eventGet<unknown[]>(`/event/devices/${deviceId}/events`)
  return (data ?? []).map(coerceEventBrief).filter((e): e is EventBrief => e != null)
}

/** §3.7 楼栋当前告警数（GET /event/buildings/{buildingId}/current-count → Long；
 *  该楼全部测点设备未处理（handle_status=0）告警数，无设备/无告警返回 0。
 *  floor 可选：按楼层筛选（G/数字/负数，契约口径；不传 = 整栋）。
 *  医院总览 3D 楼栋/楼层信息卡「当前告警」数据源。 */
export async function fetchBuildingCurrentAlarmCount(buildingId: number, floor?: string): Promise<number> {
  if (!buildingId) return 0
  const q = floor ? `?floor=${encodeURIComponent(floor)}` : ''
  const data = await eventGet<unknown>(`/event/buildings/${buildingId}/current-count${q}`)
  return Number(data) || 0
}

/** §3.8 楼栋近 7 日每日告警数（GET /event/buildings/{buildingId}/daily-counts；
 *  2026-11-18 后端口径变更：不含今天，截至昨日共 7 个完整日、无告警日补 0、按日期升序，
 *  全部事件口径；floor 可选，口径同 §3.7）。
 *  医院总览 3D 楼栋/楼层信息卡「近 7 日每日告警」趋势数据源。 */
export async function fetchBuildingDailyAlarms(buildingId: number, floor?: string): Promise<BuildingDailyAlarm[]> {
  if (!buildingId) return []
  const q = floor ? `?floor=${encodeURIComponent(floor)}` : ''
  const data = await eventGet<BuildingDailyAlarm[]>(`/event/buildings/${buildingId}/daily-counts${q}`)
  return Array.isArray(data) ? data : []
}

/** §3.11 查询未处理事件列表（GET /event/unhandled：全量未处理 handle_status=0，
 *  ts_ms 降序，结构同 §3.1 EventBrief，不限今日）。
 *  3D 园区告警链统一数据源——楼层亮灯/选择器染色/告警看板明细共用，「未处理=活着=亮灯」
 *  口径（2026-11-19 拍板；替代 §3.1 在 3D 链路的位置，昨日未处理同样可见）。 */
export async function fetchUnhandledEvents(): Promise<AlertItem[]> {
  const data = await eventGet<EventBrief[] | null>('/event/unhandled')
  const items: AlertItem[] = []
  for (const raw of Array.isArray(data) ? data : []) {
    const brief = coerceEventBrief(raw)
    const info = brief ? briefToEventInfo(brief) : coerceEventInfo(raw)
    if (info) items.push(mapEventInfoToAlert(info))
  }
  return items
}

/** §3.5 箱柜分等级历史告警统计。失败返回 null（调用方显示「统计不可用」，
 *  2026-11-25 阶段6 用户拍板：不用全 0 冒充真实统计） */
export async function fetchSuperDeviceLevelCounts(superId: number): Promise<SuperDeviceAlarmStats | null> {
  if (!superId) return null
  try {
    return normalizeSuperDeviceAlarmStats(
      await eventGet<unknown>(`/event/super-devices/${superId}/level-counts`),
    )
  } catch {
    return null
  }
}

/** §3.5 五字段归一（total 缺失时回退为四级合计） */
export function normalizeSuperDeviceAlarmStats(raw: unknown): SuperDeviceAlarmStats {
  const o = (raw ?? {}) as Record<string, unknown>
  const num = (key: string): number => {
    const n = Number(o[key])
    return Number.isFinite(n) ? n : 0
  }
  const stats: SuperDeviceAlarmStats = {
    totalAlarmCount: num('totalAlarmCount'),
    urgentCount: num('urgentCount'),
    criticalCount: num('criticalCount'),
    normalCount: num('normalCount'),
    infoCount: num('infoCount'),
  }
  if (!stats.totalAlarmCount) {
    stats.totalAlarmCount =
      stats.urgentCount + stats.criticalCount + stats.normalCount + stats.infoCount
  }
  return stats
}

/** 箱柜分等级统计 → 四级行（固定顺序，缺级补 0） */
export function toEventLevelStats(stats: SuperDeviceAlarmStats): EventLevelStats[] {
  return [
    { eventLevel: 1, count: stats.urgentCount },
    { eventLevel: 2, count: stats.criticalCount },
    { eventLevel: 3, count: stats.normalCount },
    { eventLevel: 4, count: stats.infoCount },
  ]
}

/** 今日告警等级分布（§3.1 真实计数归并） */
export interface TodayLevelDistribution {
  /** 今日告警总条数（实际拉到的行数） */
  total: number
  /** 按契约四级计数：1紧急 2严重 3一般 4提醒 */
  counts: Record<AlertEventLevel, number>
}

/**
 * 今日等级分布：§3.1 全量拉取后按 eventLevel 计数（契约无「今日×等级」现成接口）。
 * 前端不缓存（2026-11-25 用户拍板）。拉取失败返回 null（调用方显示「—」，不假 0）。
 */
export async function fetchTodayLevelDistribution(): Promise<TodayLevelDistribution | null> {
  try {
    const rows = await fetchTodayEventInfos()
    const counts: Record<AlertEventLevel, number> = { 1: 0, 2: 0, 3: 0, 4: 0 }
    for (const r of rows) {
      const lv = Number(r.eventLevel)
      if (lv >= 1 && lv <= 4) counts[lv as AlertEventLevel] += 1
    }
    return { total: rows.length, counts }
  } catch {
    return null
  }
}
