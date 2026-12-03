import { AUTH_CENTER_LOGIN_URL } from '../config/authConfig'
import { clearAuthSession } from './session'

let redirecting = false

/** 清会话后整页跳运维平台登录页（无本地提示页） */
export function redirectUnauthorized(): void {
  clearAuthSession()
  if (redirecting) return
  // 未配置登录地址时不做整页跳转（否则会 replace 到空地址）
  if (!AUTH_CENTER_LOGIN_URL) return
  redirecting = true
  window.location.replace(AUTH_CENTER_LOGIN_URL)
}
