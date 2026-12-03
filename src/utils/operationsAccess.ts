// TODO: 福永此处入参是 api/auth/types 的 AuthUserInfo，可考虑把 NavUser 换回 AuthUserInfo
// （TopBar 已传 readAuthUser() 的会话用户，结构上兼容，换不换不影响行为）。
/** 最小用户形状：只有权限判定需要的字段（AuthUserInfo 的结构子集） */
export interface NavUser {
  /** 认证中心用户等级：0=管理员、1=普通员工、2=外部人员 */
  userLevel?: number
}

/** 外部人员等级（认证中心 4.1 UserInfo.userLevel） */
export const EXTERNAL_USER_LEVEL = 2

/**
 * 内部人员判定（userLevel !== 2）：页面内按身份显隐的功能（如环境监控的台账管理
 * 按钮）统一走这里；管理员 / 普通员工、以及用户信息缺失时视为内部（同款兜底口径）。
 */
export function isInternalStaff(user: NavUser | null): boolean {
  return user?.userLevel !== EXTERNAL_USER_LEVEL
}

/**
 * 运维平台入口权限：外部人员没有运维平台权限，顶部下拉不展示「运维平台」。
 * 管理员 / 普通员工、以及用户信息缺失时保持可见（福永 operationsAccess.ts 同款规则）。
 */
export function canAccessOperationsPlatform(user: NavUser | null): boolean {
  return isInternalStaff(user)
}

/**
 * 配置中心入口权限：外部人员不可见不可进（福永 operationsAccess.ts 同款；
 * 路由兜底见 router/index.ts beforeEach）。写操作按钮的按层级显隐另见
 * views/configuration/composables/useConfiguration.ts 的 canWriteConfiguration。
 */
export function canAccessConfigurationCenter(user: NavUser | null): boolean {
  return isInternalStaff(user)
}
