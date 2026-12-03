# Baoancenter3DDigitalTwinPowerOps

宝安中心医院 3D 孪生电力运维平台。以福永项目（../Fuyong3DDigitalTwinPowerOps）为蓝本**参照式重写**：结构照搬、债务清偿、每层与旧项目对拍验证。

## 技术栈

Vue 3（`<script setup>` + TypeScript）+ Vite + vue-router + Pinia；3D 用 three.js；UI 用 naive-ui；图表用 ECharts；视频用 ezuikit-js；接口用 axios；单测 vitest；代码检查 eslint + prettier。

## 页面

| 路由 | 页面 | 说明 |
|---|---|---|
| `/hospital` | 医院总览 | 3D 园区 + 两侧面板（告警 / 能耗 / 健康度 / 主要设备） |
| `/power-room` | 配电房 | 3D 配电房：总览 → 点柜聚焦 → 开关看板 |
| `/alert` | 告警中心 | 按设备聚合的告警列表、KPI、统计图 |
| `/device` | 设备管理 | 箱柜 / 设备台账、测点曲线 |
| `/device-detail` | 设备详情 | 子页面（从箱柜行「详情」/ 配电房点柜进入） |
| `/defect` | 缺陷管理 | 缺陷记录与设备列表 |
| `/monitor` | 环境监控 | 摄像头墙、抓拍、回放 |
| `/configuration` | 配置中心 | 楼栋 / 通道 / 设备 / 箱柜 / 配电房 / 设备类型 / 监控配置 / 电能参数 / 楼栋映射 / 健康度模板 / 楼栋能耗统计 / 楼层能耗统计 |
| `/training` | 培训平台 | 占位页 |
| — | 运维平台 | 外链，不在本工程路由内 |

## 目录结构

```text
src/
├─ main.ts / App.vue         # 入口（App = naive 主题 + 顶栏 + 页内标签 + keep-alive 路由视图，1920×1080 等比缩放）
├─ assets/logo.png           # 顶栏 logo（暂用福永图占位，待替换）
├─ styles/                   # theme.css 全局样式 + 设计令牌；naiveTheme.ts naive-ui 主题
├─ api/                      # 后端接口层，按模块分目录（auth / device / energy / event / operation / ezviz / health / configuration / cet）
├─ bootstrap/                # 启动前登录引导（票据交换）
├─ components/               # 跨模块组件（TopBar / PageTabs / MessageBridge / 告警详情弹窗与抽屉 / CameraPlayer …）
├─ config/                   # 导航、认证、园区楼栋、图表配色、健康度分级、刷新节奏
├─ panels/                   # 医院总览的面板（告警 / 能耗总览 / 健康度 / 变压器）与图表基座 BaseChart
├─ router/index.ts           # 路由表（与 config/navConfig 同源）+ 登录守卫
├─ store/                    # Pinia store（pageTabs 页内标签）
├─ three/                    # 3D 引擎
│  ├─ campus/                #   园区：楼栋 GLB 加载、场景管理、地面、天空
│  ├─ device-detail/         #   设备详情单柜特写
│  └─ power-room/            #   配电房：摆柜布局、聚焦构图、柜体模型、母线光路
├─ utils/                    # http 客户端、会话、权限、消息、离线标记等
├─ ws/                       # 事件推送 WebSocket 及健康监测
└─ views/                    # 页面模块（hospital / power-room / alert-center / device-management /
                                device-detail / defect-management / environment-monitor / configuration / placeholder）
```

模块私有的东西一律先进自己的模块目录；3D 引擎集中在 `src/three/`，页面模块通过 import 使用。

## 目录与命名约定

- views 模块：模块根只放 `XxxPage.vue`，私有组件进 `components/`，ts 逻辑（composable / 纯函数）进 `composables/`，静态数据进 `data/`
- 目录：kebab-case（`power-room/`、`three/`、`data/`）
- Vue 组件：PascalCase（`PowerRoomPage.vue`、`CategoryPanel.vue`）
- 引擎/工具 ts 模块：camelCase（`layout.ts`、`powerRoom.ts`）
- 配置 JSON：kebab-case（`power-rooms.json`）

## 常用命令

```bash
npm run dev           # 开发服务器（5251，被占则自动顺延端口）
npm run build         # 类型检查（vue-tsc）+ 构建，产物在 dist/
npm run preview       # 预览构建产物
npm test              # 单元测试（vitest；用例在 tests/，该目录不进 git，仅本机有）
npm run lint          # ESLint（只检查 src/）
npm run format        # Prettier 格式化
npm run check         # 配电房摆柜配置校验（柜号唯一 / 模型枚举 / 编号正则）
npm run convert       # 采集表 Excel → power-rooms.json（脚本在 scripts/，不进 git，仅本机有）
npm run gen:template  # 重新生成空白采集表（需本机 python + openpyxl；脚本同上）
```

## 本地开发

- 访问路径带前缀 `/baozhongTwin/`（vite base），路由与资源路径都随它走
- 需要登录态：没有 token 时整页跳认证中心登录页。`.env.development` 配 `VITE_AUTH_LOGIN_URL` / `VITE_OPERATIONS_URL`，以及三个开发代理目标（数据后端 `/bz-hospital` 重写为 `/BZ`、认证中心 `/auth`、WebSocket `/ws`）；上线打包用 `.env.production`
- 调试页：`src/tests/*DebugPage.vue`（不进 git）在开发模式自动注册为 `/tests/<短横线名>`，如 `PowerRoomDebugPage.vue` → `/tests/power-room`

## 重写期的验证方式（历史）

旧项目 = 标准答案。三层对拍，逐层证明可替代：

1. 数学对拍：布局算法输出坐标与旧 computeCircuitLayout 逐位一致
2. 渲染对拍：同模型同角度截图肉眼比对
3. 功能对拍：按旧项目 8 个页面功能清单逐项验收

## 注意

- 不进 git 的目录（见 .gitignore）：`docs/`、`scripts/`（个别早期文件已入库，如 check-power-rooms.mjs）、`tests/`、`src/tests/`、`*.tsbuildinfo`；克隆后需自行恢复
- `public/models/` 下的 GLB 模型随仓库提交（楼栋、柜体，以及楼栋压缩前原件 `_raw/`），体积较大；它们都在 `public/` 下，构建时会原样进入 `dist/`
- 接口契约文档：`docs/BZ-Hospital-API.md`（docs/ 不进 git）
- 配电房模块接入新医院的清单见 `src/views/power-room/reuse.md`
