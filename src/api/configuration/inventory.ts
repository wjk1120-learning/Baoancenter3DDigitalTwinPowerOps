/**
 * 配置中心·通道/设备/箱柜接口（§5.9-5.21，照搬福永配置中心参考包；
 * 适配点：经 ./configuration 的 configGet/configPost 封装，无直接改动；
 * §5.13/§5.15 模糊搜索与 §5.20/§5.21 箱柜批量导入为宝中 2026-11-30 新增契约）。
 */
import { DATA_FETCH_TIMEOUT_MS } from '../../utils/http'
import { configGet, configGetBlob, configPost } from './configuration'

export interface ChannelConfig {
  channelId: number
  channelName: string
}

interface ChannelChangeResult extends ChannelConfig {
  refreshSubmitted?: boolean
  warnings?: string[]
}

export interface ChannelDeleteResult extends ChannelConfig {
  executed: boolean
  devices: { deviceId: number; deviceName: string }[]
  buildingDeviceRefs: number
  floorDeviceRefs: number
  alertLocationRefs: number
  warnings: string[]
}

/** §5.13 筛查类型；blocked-up 为前端筛选档名，请求时翻译为 block-up=true（固定仅返回停用设备） */
export type DeviceFilter = '' | 'unbound' | 'no-location' | 'blocked-up'

export interface DeviceConfig {
  channelId: number
  deviceId: number
  deviceName: string
  enabled: number
  superName: string | null
  locationNumbers: string[]
  warnings?: string[]
}

export interface CabinetBrief {
  id: number
  superName: string
}

export interface CabinetConfig extends CabinetBrief {
  buildingId: number | null
  buildingName: string | null
  /** §5.15 契约标 String 唯一；后端实际存在无编号柜（BUG-011），读侧允许 null 显示「—」 */
  deviceNumber: string | null
  deviceTypeId: number | null
  deviceTypeName: string | null
  commissionDate: string | null
  switchingId: number | null
  switchingName: string | null
  status: number
  health: number | null
  warnings?: string[]
}

export const getChannels = () => configGet<ChannelConfig[]>('/channels')
/** §5.13 设备列表：filter（筛查类型）+ block-up（停用档）+ keyword（设备名称模糊检索）AND 叠加；缺省/空白 = 不过滤 */
export const getDevices = (filter: DeviceFilter = '', keyword = '') => {
  const params: Record<string, unknown> = {}
  if (filter === 'blocked-up') params['block-up'] = true
  else if (filter) params.filter = filter
  const kw = keyword.trim()
  if (kw) params.keyword = kw
  return configGet<DeviceConfig[]>('/devices', Object.keys(params).length ? params : undefined)
}
/** §5.15 箱柜列表：keyword 箱柜名称模糊检索（仅匹配 super_name）与 deviceTypeId 柜型筛选 AND 叠加；空白/null = 不过滤 */
export const getCabinets = (keyword = '', deviceTypeId: number | null = null) => {
  const params: Record<string, unknown> = {}
  const kw = keyword.trim()
  if (kw) params.keyword = kw
  if (deviceTypeId != null) params.deviceTypeId = deviceTypeId
  return configGet<CabinetConfig[]>('/cabinets', Object.keys(params).length ? params : undefined)
}
export const searchCabinets = (keyword: string) =>
  configGet<CabinetBrief[]>('/cabinets/fuzzy-search', { keyword })

export function changeChannel(id: number | undefined, body: ChannelConfig) {
  return id == null
    ? configPost<ChannelChangeResult>('/channels', body)
    : configPost<ChannelChangeResult>(`/channels/${id}/rename`, { channelName: body.channelName })
}

export async function deleteChannel(id: number, confirm: boolean) {
  const result = await configPost<ChannelDeleteResult>(`/channels/${id}/delete`, { confirm })
  if (result?.channelId !== id || result.executed !== confirm) {
    throw new Error('通道删除接口返回了意外的操作状态，请刷新核对')
  }
  return result
}

export async function changeDevice(
  id: number,
  body: { superId?: number; locationNumbers?: string[]; enabled?: number },
) {
  // §5.14 修改设备：superId/locationNumbers/enabled 全部可选（缺省=不修改）；
  // enabled 是设备启停人工维护唯一入口（0=停用/1=启用），与绑定同一事务生效。
  const result = await configPost<DeviceConfig>(`/devices/${id}`, body)
  // BUG-016：写回显 locationNumbers 可能为 null（§5.14 契约标数组，待后端修正），
  // 归一化成 [] 供界面回填；列表接口（§5.13）不受影响。
  return { ...result, locationNumbers: result.locationNumbers ?? [] }
}

export type CabinetAdd = Omit<CabinetConfig, 'status' | 'health' | 'switchingId' | 'switchingName' | 'warnings'>

export interface CabinetFields {
  buildingId: number
  superName: string
  deviceNumber: string
  deviceTypeId: number
  commissionDate: string
  switchingId: number
}

export function changeCabinet(id: number | undefined, body: Partial<CabinetFields>) {
  return configPost<CabinetAdd & Partial<CabinetConfig>>(id == null ? '/cabinets' : `/cabinets/${id}/update`, body)
}

export interface CabinetImportFailure {
  /** Excel 实际行号（数据从第 2 行起） */
  row: number
  /** 错误原因（同行多问题以「；」并列） */
  message: string
}

export interface CabinetImport {
  /** 有效数据行数（不含表头与全空白行） */
  totalRows: number
  /** 实际入库行数（存在任一错误行时为 0——整批不入库） */
  importedCount: number
  failures: CabinetImportFailure[]
}

/** §5.20 批量导入箱柜（Excel 上传，multipart 参数 file；≤5MB、≤1000 行，任一行校验失败整批不入库）。
 * 响应恒 code=1，按 importedCount 判断是否入库、failures 渲染行级错误清单。 */
export function importCabinets(file: File) {
  const form = new FormData()
  form.append('file', file)
  // 1000 行解析入库可能超默认 8s，放宽到数据接口超时
  return configPost<CabinetImport>('/cabinets/import', form, { timeout: DATA_FETCH_TIMEOUT_MS })
}

/** §5.21 下载批量导入模板。JWT 仅在 Authorization 头，须 AJAX blob 下载（window.open 直链 401，同 §1.17 设备导出） */
export async function downloadCabinetImportTemplate(): Promise<Blob> {
  const blob = await configGetBlob('/cabinets/import-template')
  if (blob && typeof blob === 'object' && typeof blob.type === 'string' && blob.type.includes('json')) {
    // 失败时响应为 JSON BaseResult（code=0，如模板缺失），解析 msg 抛出
    const text = await blob.text()
    let msg = '模板下载失败'
    try {
      const parsed = JSON.parse(text) as { msg?: unknown }
      if (parsed && typeof parsed.msg === 'string' && parsed.msg.trim()) msg = parsed.msg.trim()
    } catch {
      /* JSON 解析失败按兜底文案抛出 */
    }
    throw new Error(msg)
  }
  return blob
}
