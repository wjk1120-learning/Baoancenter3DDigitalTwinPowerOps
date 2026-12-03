import type { AlertLocation } from '../event/types'

/** CET 事件等级：1紧急 2严重 3一般 4提醒 */
export type AlertEventLevel = 1 | 2 | 3 | 4

/** 告警粗粒度等级（后端事件等级归并：error=紧急，其余为 warn） */
export type AlertLevel = 'warn' | 'error'

/** 告警条目 */
export interface AlertItem {
  id: string
  time: string
  device: string
  content: string
  /** 粗粒度：error=紧急，其余为 warn（3D/看板兼容） */
  level: AlertLevel
  /** 四级等级，缺省时按 level 回退 */
  eventLevel?: AlertEventLevel
  system: string
  /** 告警处理状态（pending 未处理 / done 已处理，处理入口见 §3.10 handleEvent） */
  status: 'pending' | 'processing' | 'done'
  /** CET 设备 ID（EventBrief 已无此字段，WS EventInfo 仍可能有） */
  deviceId?: string
  /** 告警位置列表（doc v3.57 起替代 superDeviceName/building/floor；无可解析条目为 null） */
  locations?: AlertLocation[] | null
  /** CET handleStatus：0 未处理 / 1 已处理 */
  handleStatus?: number
}

/** 告警详情附图（预留；当前 CET 告警详情不下发，界面未展示） */
export interface AlertPhoto {
  url: string
  caption: string
  kind?: 'cabinet' | 'infrared'
}

export interface AlertDetail {
  id: string
  recordId: string
  source: string
  updateTime: string
  deviceName: string
  /** CET deviceId */
  deviceId?: string
  alarmTime: string
  reportTime: string
  eventType: string
  eventLevel: '紧急' | '严重' | '一般' | '提醒'
  eventLevelNum?: AlertEventLevel
  description: string
  opinion: string
  status: AlertItem['status']
  /** CET handleStatus：0 未处理 / 1 已处理 */
  handleStatus?: number
  handler: string
  handleTime: string
  imageLink: string
  photos: AlertPhoto[]
  caoliaoRecordId: string
  location?: string
  photoDirect?: boolean
}

export interface HistoryAlertRow {
  id: string
  time: string
  content: string
  level: AlertItem['level']
  status: AlertItem['status']
  eventLevel?: AlertEventLevel
}
