/** 前端数据刷新节奏（集中配置） */

/** WS 超过此时间无推送 → 触发 REST 兜底（防抖：触发后重置计时） */
export const WS_STALE_MS = 90_000

/** WS 断线后先给重连留宽限：短暂断线恢复则不降级，持续断线才 REST 兜底（兜底按 WS_STALE_MS 节流） */
export const WS_DISCONNECT_GRACE_MS = 20_000

/** WS 健康检查轮询间隔 */
export const WS_HEALTH_CHECK_MS = 30_000
