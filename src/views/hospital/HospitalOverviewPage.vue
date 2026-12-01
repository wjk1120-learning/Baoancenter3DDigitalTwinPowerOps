<script setup lang="ts">
import {
  computed,
  nextTick,
  onActivated,
  onDeactivated,
  onUnmounted,
  ref,
  watch,
} from 'vue'
import { useRouter } from 'vue-router'
import { fetchEnergyToday } from '../../api/energy/energy'
import { fetchUnhandledEvents } from '../../api/event/event'
import { eventPushSocket } from '../../ws/eventPushSocket'
import EnergyOverviewPanel from '../../panels/EnergyOverviewPanel.vue'
import AlertPanel from '../../panels/AlertPanel.vue'
import HealthPanel from '../../panels/HealthPanel.vue'
import TransformerPanel from '../../panels/TransformerPanel.vue'
import SceneLoadBar from './SceneLoadBar.vue'
import BuildingInfoCard from './BuildingInfoCard.vue'
import FloorPanel from './FloorPanel.vue'
import FloorBoard from './FloorBoard.vue'
import { buildFloorCalloutItems, summarizeFloorAlarms } from './floorAlarmState'
import type { FloorAlarmSummary } from './floorAlarmState'
import { createCampusScene } from '../../three/campus/sceneManager'
import type { FloorAlarmCalloutInput } from '../../three/campus/sceneManager'
import { CAMPUS_BUILDINGS, CAMPUS_LAYOUT } from '../../config/campusConfig'
import type { AlertItem } from '../../api/hospital/types'

defineOptions({ name: 'HospitalOverviewPage' })

/**
 * 医院总览（4.6，福永 HospitalPage 同构，docs/3D园区二期方案.md）：
 * 中间 3D 园区铺底（Draco GLB 六栋 + 福永式环境），左右毛玻璃面板列悬浮贴边。
 * 园区引擎 = src/three/campus/（医院无关，楼栋/布局数据从 src/config/campusConfig 注入）。
 * 交互：hover 高亮 → 点楼聚焦（相机飞近+其它楼隐藏）→ 信息卡 + 楼层选择器（二期批2）
 * → 点楼层行/3D 楼层下钻（层聚焦蓝光 pop、其余层压暗）→ 一级返回（楼层态直接回全景）。
 * 联动：§2.1 十分钟轮询 → 楼名 kWh 标签；§3.11 全量未处理（5 分钟轮询 + WS 三消息
 * 防抖 2s）→ 告警楼层亮灯（红/琥珀呼吸）+ 楼层选择器行染色 + 看板明细（批3）三视图
 * 共用一份，亮灯/染色/明细口径一致；信息卡 WS 联动见 BuildingInfoCard。
 * 生命周期（DeviceDetailPage 同款，避免与配电房抢 WebGL）：失活彻底 dispose、
 * 激活重建（GLB 模板缓存模块级持久，重建只重摆位）。
 */

// ---- 3D 园区 ----
const sceneEl = ref<HTMLDivElement | null>(null)
const loadProgress = ref(0)
const sceneError = ref(false)
const selectedId = ref<number | null>(null)
const selectedName = ref('')
/** 楼层态（二期批2）：契约楼层键；null = 楼栋聚焦未选层 */
const selectedFloor = ref<string | null>(null)
/** 聚焦楼的楼层清单（引擎 getFloors：GLB 实际节点升序） */
const focusedFloors = ref<string[]>([])
/** §3.11 全量未处理原始列表（亮灯/选择器染色/看板批3 三视图共用一份） */
const unhandledAlerts = ref<AlertItem[]>([])
/** 全屏态（批3）：收起两侧面板看全屏 3D；亮灯楼层挂引线小卡。聚焦自动退出。 */
const fullscreen = ref(false)
/** 楼层选择器收起状态（告警看板随动左移） */
const panelCollapsed = ref(false)
let scene: {
  dispose(): void
  focusBuilding(id: number): void
  backToCampus(): void
  focusFloor(buildingId: number, floor: string): void
  backToBuilding(): void
  getFloors(buildingId: number): string[]
  setFloorAlarmCallouts(items: FloorAlarmCalloutInput[]): void
  setBuildingEnergy(kwhById: Map<number, number>): void
  setBuildingAlarms(alarms: { buildingId: number; floorKey: string; level: number }[]): void
} | null = null

function initScene() {
  if (!sceneEl.value || scene) return
  sceneError.value = false
  loadProgress.value = 0
  try {
    scene = createCampusScene(sceneEl.value, {
      buildings: CAMPUS_BUILDINGS,
      layout: CAMPUS_LAYOUT,
      onProgress: (done, total) => (loadProgress.value = done / total),
      onPick: (pick) => {
        if (pick.kind === 'building' && pick.buildingId != null) {
          const cfg = CAMPUS_BUILDINGS.find((b) => b.id === pick.buildingId)
          if (!cfg) return
          fullscreen.value = false // 聚焦自动退出全屏（拍板口径）
          selectedId.value = cfg.id
          selectedName.value = cfg.name
          selectedFloor.value = null
          scene?.focusBuilding(cfg.id)
          focusedFloors.value = scene?.getFloors(cfg.id) ?? []
        } else if (
          pick.kind === 'floor' &&
          pick.buildingId != null &&
          pick.floor != null &&
          pick.buildingId === selectedId.value
        ) {
          // 楼栋聚焦态点 3D 楼层 → 下钻（与选择器行同一入口）
          selectFloor(pick.floor)
        } else {
          clearSelection()
        }
      },
    })
  } catch (err) {
    console.warn('[HospitalOverview] 3D 场景初始化失败', err)
    sceneError.value = true
  }
}

/** 选层（选择器行 / 3D 楼层点击）：相机下钻 + 信息卡切楼层模式（选择器自动收起） */
function selectFloor(floor: string) {
  if (selectedId.value == null) return
  selectedFloor.value = floor
  scene?.focusFloor(selectedId.value, floor)
}

/** 一级返回（楼层态也直接回全景）：楼层卡缩消 + 选择器/楼层视觉还原 + 相机回全景 */
function clearSelection() {
  selectedId.value = null
  selectedFloor.value = null
  selectedName.value = ''
  focusedFloors.value = []
  scene?.backToCampus()
}

const onKeydown = (ev: KeyboardEvent) => {
  if (ev.key !== 'Escape') return
  // Esc 优先级：聚焦/楼层态先回全景；否则全屏态退全屏
  if (selectedId.value != null) clearSelection()
  else if (fullscreen.value) fullscreen.value = false
}

/** 全屏态告警引线卡（福永 floorCallouts 同机制）：只在全景全屏态整组喂引擎重建。
 *  圆点由引擎 CSS2D 每帧自投影（挂楼立面世界锚点），页面不再算任何屏幕坐标。 */
function syncFloorCallouts() {
  scene?.setFloorAlarmCallouts(
    fullscreen.value && selectedId.value == null
      ? buildFloorCalloutItems(unhandledAlerts.value)
      : [],
  )
}
watch([fullscreen, selectedId], syncFloorCallouts)

// ---- 数据联动：楼名 kWh + 告警楼层亮灯/染色 ----
const NAME_TO_ID = new Map(CAMPUS_BUILDINGS.map((b) => [b.name, b.id]))

/** §2.1 → 楼名 kWh（10 分钟轮询；楼名键 → buildingId 映射）。
 *  成功但某楼无统计行（滚动滞后/未配置，阶段6 后用户口径：空≠故障）→ 该楼按 0 展示；
 *  接口失败保持旧标签不清空 */
async function refreshEnergy() {
  if (!scene) return
  const today = await fetchEnergyToday().catch(() => null)
  if (!today) return
  const kwhById = new Map<number, number>()
  for (const b of CAMPUS_BUILDINGS) kwhById.set(b.id, 0)
  for (const [name, stat] of Object.entries(today.buildingStats)) {
    const id = NAME_TO_ID.get(name)
    if (id != null) kwhById.set(id, stat.energyKwh)
  }
  scene.setBuildingEnergy(kwhById)
}

/** §3.11 全量未处理 → 原始列表留 ref（选择器染色/看板明细共用）+ level 1/2 过滤喂 3D
 *  亮灯。驱动：WS 三消息统一防抖 2s 重拉（today_events 整表替换/event 增量/handled 灭灯
 *  都收敛为"全量重建"）+ 5 分钟轮询兜底 + 处理成功立即重拉（批3 接）。
 *  「未处理=活着=亮灯」口径：不限今日，昨日未处理同样亮灯（2026-11-19 拍板）。 */
async function refreshBuildingAlarms() {
  if (!scene) return
  // 拉取失败：环境胶囊转异常（alarmLinkBroken），旧告警数据保留不清空灭灯
  const alerts = await fetchUnhandledEvents().catch(() => null)
  if (alerts == null) {
    alarmLinkBroken.value = true
    return
  }
  alarmLinkBroken.value = false
  unhandledAlerts.value = alerts
  const alarms: { buildingId: number; floorKey: string; level: number }[] = []
  for (const a of alerts) {
    if (a.status !== 'pending') continue
    const lv = a.eventLevel
    if (lv !== 1 && lv !== 2) continue
    for (const loc of a.locations ?? []) {
      alarms.push({ buildingId: loc.building, floorKey: loc.floor, level: lv })
    }
  }
  scene.setBuildingAlarms(alarms)
  // 数据变化 → 引线卡 payload 重建（引擎内 CSS2D 投影，无屏幕坐标）
  syncFloorCallouts()
}

let energyTimer: number | null = null
let unhandledTimer: number | null = null
let alarmDebounce: number | null = null
let eventPushSocketOff: (() => void)[] = []

/** 定时器与 WS 订阅（幂等）；初始数据拉取在 initScene 之后单独触发 */
function startLinkages() {
  if (energyTimer == null) {
    energyTimer = window.setInterval(() => void refreshEnergy(), 10 * 60 * 1000)
  }
  if (unhandledTimer == null) {
    unhandledTimer = window.setInterval(() => void refreshBuildingAlarms(), 5 * 60 * 1000)
  }
  if (eventPushSocketOff.length === 0) {
    const debounced = () => {
      if (alarmDebounce != null) window.clearTimeout(alarmDebounce)
      alarmDebounce = window.setTimeout(() => void refreshBuildingAlarms(), 2000)
    }
    eventPushSocketOff = [
      eventPushSocket.onTodayList(debounced),
      eventPushSocket.onSingle(debounced),
      eventPushSocket.onHandled(debounced),
    ]
  }
}

function stopLinkages() {
  if (energyTimer != null) {
    window.clearInterval(energyTimer)
    energyTimer = null
  }
  if (unhandledTimer != null) {
    window.clearInterval(unhandledTimer)
    unhandledTimer = null
  }
  if (alarmDebounce != null) {
    window.clearTimeout(alarmDebounce)
    alarmDebounce = null
  }
  for (const off of eventPushSocketOff) off()
  eventPushSocketOff = []
}

function disposeScene() {
  scene?.dispose()
  scene = null
}

/** 场景就绪后的首拉（染色/亮灯）+ 启动轮询与 WS——必须在 initScene 之后 */
async function startSceneLinkages() {
  initScene()
  await nextTick()
  await refreshEnergy()
  await refreshBuildingAlarms()
  startLinkages()
}

/* 首次进入的数据链路统一走 onActivated（keep-alive 下首次挂载必紧跟 activated）：
 * onMounted 不再调 startSceneLinkages，否则 §2.1/§3.11 首进双发（2026-12-01 实测） */
onActivated(() => {
  window.addEventListener('keydown', onKeydown)
  fullscreen.value = false // keep-alive 复活复位全景态（拍板收口项）
  void startSceneLinkages()
})
onDeactivated(() => {
  window.removeEventListener('keydown', onKeydown)
  stopLinkages()
  disposeScene()
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  stopLinkages()
  disposeScene()
})

const router = useRouter()

/** 聚焦态：左右四面板淡出、信息卡淡入（福永聚焦收面板同款形态） */
const focused = computed(() => selectedId.value != null)

/** 院区环境异常（批3 收尾，2026-11-20 拍板=系统运行状态口径）：3D 场景加载失败
 *  或 §3.11 告警主链拉取失败 → 异常；其余一律正常——告警有无由右侧告警面板表达，
 *  这里只反映「环境/链路健康」（默认正常） */
const campusAbnormal = computed(() => sceneError.value || alarmLinkBroken.value)
/** §3.11 拉取失败标记（成功自愈翻回 false；失败保留旧告警数据不清空灭灯） */
const alarmLinkBroken = ref(false)

/** 状态胶囊文案：楼层聚焦 > 楼栋聚焦 > 院区环境（正常/异常） */
const statusText = computed(() => {
  if (selectedFloor.value != null) return '楼层聚焦'
  if (selectedId.value != null) return '楼栋聚焦'
  return campusAbnormal.value ? '院区环境异常' : '院区环境正常'
})

/** 状态胶囊点击：仅全景态进出全屏；聚焦态点击无效（2026-11-20 拍板） */
function toggleFullscreen() {
  if (focused.value) return
  fullscreen.value = !fullscreen.value
}

/** 聚焦楼的楼层告警分桶（选择器行染色/批3 看板与 3D 亮灯共用一份 §3.11 数据） */
const focusedAlarmMap = computed<Map<string, FloorAlarmSummary>>(() =>
  selectedId.value != null
    ? summarizeFloorAlarms(selectedId.value, unhandledAlerts.value)
    : new Map<string, FloorAlarmSummary>(),
)

/** 面板头图标（福永 PanelContainer registry 同款 path） */
const ICONS = {
  energy: 'M3 3h18v18H3zM3 9h18M9 21V9',
  transformer:
    'M12 9v-3m0 12v-3m3-3h3m-12 0h3M6.34 6.34l2.12 2.12m7.08 7.08 2.12 2.12M17.66 6.34l-2.12 2.12m-7.08 7.08 2.12 2.12M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  health: 'M22 12h-4l-3 8-4-16-3 8H2',
  alert: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
} as const
</script>

<template>
  <div class="hospital">
    <!-- 3D 园区：canvas 容器铺底（z0），加载进度条与失败遮罩叠在其上 -->
    <div ref="sceneEl" class="scene-host" />
    <SceneLoadBar :progress="loadProgress" />
    <div v-if="sceneError" class="scene-error">
      <p>3D 院区加载失败（WebGL 不可用或模型异常）</p>
      <button type="button" @click="disposeScene(); initScene()">重试</button>
    </div>

    <!-- 楼层选择器（楼栋聚焦态左侧滑入；选层自动收起，× /Esc 一级返回全景） -->
    <Transition name="fp">
      <FloorPanel
        v-if="selectedId != null"
        :building-id="selectedId"
        :building-name="selectedName"
        :floors="focusedFloors"
        :alarms="focusedAlarmMap"
        :selected-floor="selectedFloor"
        @focus-floor="selectFloor"
        @collapsed-change="panelCollapsed = $event"
      />
    </Transition>

    <!-- 亮灯颜色图例（3D 区左上角=左面板右缘，2026-11-20）：红=紧急 / 琥珀=严重，
         与楼层亮灯同色系；全屏态面板滑出时随行滑到屏幕左上角；聚焦态隐藏
         （FloorPanel 从左侧滑入，行染色本身已带状态文字，避免重叠） -->
    <Transition name="lg">
      <div v-if="!focused" class="lamp-legend" :class="{ 'legend-out': fullscreen }">
        <span class="lg-row"><i class="lg-dot lg-warn" />严重告警</span>
        <span class="lg-row"><i class="lg-dot lg-error" />紧急告警</span>
      </div>
    </Transition>

    <!-- 楼层告警看板（选层后出现；处理按钮走 §3.10，级联语义；随选择器收起左移） -->
    <Transition name="fb">
      <FloorBoard
        v-if="selectedId != null && selectedFloor != null"
        :building-id="selectedId"
        :building-name="selectedName"
        :floor="selectedFloor"
        :alerts="unhandledAlerts"
        :panel-collapsed="panelCollapsed"
        @handled="() => void refreshBuildingAlarms()"
      />
    </Transition>

    <!-- 楼栋/楼层信息卡：楼栋⇄楼层 out-in 缩放过渡（层间切换同 key 热替换不重播）；
         × 关闭 / Esc 一级返回全景 -->
    <Transition name="bic" mode="out-in">
      <BuildingInfoCard
        v-if="selectedId != null"
        :key="selectedFloor != null ? 'floor' : selectedId"
        :building-id="selectedId"
        :building-name="selectedName"
        :floor="selectedFloor"
        @close="clearSelection"
      />
    </Transition>

    <!-- 中间状态胶囊（状态+全屏合一，批3 收尾）：全景态显示「院区环境正常/异常」
         （异常=系统运行状态：场景加载失败/告警主链断），点击进出全屏（隐藏/显示面板）
         ——全屏态亮灯楼层挂引线小卡；楼栋/楼层聚焦态只作状态指示、动作字隐藏且
         点击无效（2026-11-20 拍板） -->
    <div class="status-bar">
      <button
        type="button"
        class="status-tag"
        :class="{ abnormal: campusAbnormal, locked: focused }"
        @click="toggleFullscreen"
      >
        <span class="pulse-dot" />
        <span>{{ statusText }}</span>
        <!-- 聚焦态点击无效，动作提示字一并隐藏（2026-11-20 拍板） -->
        <span v-if="!focused" class="fs-label">{{ fullscreen ? '显示面板' : '隐藏面板' }}</span>
      </button>
    </div>

    <!-- 左侧浮动面板列（全屏态滑出屏幕） -->
    <aside
      class="side left"
      :class="{ 'side-hidden': focused, 'side-out': fullscreen && !focused }"
    >
      <section class="panel-block glass-card" :style="{ flex: 0.7 }">
        <div class="card-head">
          <span class="card-ico">
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="#fff"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path :d="ICONS.energy" />
            </svg>
          </span>
          <h3 class="card-title">能源运营总览</h3>
        </div>
        <div class="panel-body">
          <EnergyOverviewPanel />
        </div>
      </section>

      <section class="panel-block glass-card" :style="{ flex: 1.6 }">
        <div class="card-head">
          <span class="card-ico">
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="#fff"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path :d="ICONS.transformer" />
            </svg>
          </span>
          <h3 class="card-title">主要设备监测</h3>
        </div>
        <div class="panel-body">
          <TransformerPanel />
        </div>
      </section>
    </aside>

    <!-- 右侧浮动面板列（全屏态滑出屏幕） -->
    <aside
      class="side right"
      :class="{ 'side-hidden': focused, 'side-out': fullscreen && !focused }"
    >
      <section class="panel-block glass-card" :style="{ flex: 1 }">
        <div class="card-head">
          <span class="card-ico">
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="#fff"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path :d="ICONS.health" />
            </svg>
          </span>
          <h3 class="card-title">医院整体健康度</h3>
          <button type="button" class="card-sub" @click="router.push('/device')">更多 &gt;</button>
        </div>
        <div class="panel-body">
          <HealthPanel />
        </div>
      </section>

      <section class="panel-block glass-card" :style="{ flex: 2 }">
        <div class="card-head">
          <span class="card-ico">
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="#fff"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path :d="ICONS.alert" />
            </svg>
          </span>
          <h3 class="card-title">今日告警</h3>
        </div>
        <div class="panel-body">
          <AlertPanel />
        </div>
      </section>
    </aside>
  </div>
</template>

<style scoped>
.hospital {
  width: 100%;
  height: 100%;
  overflow: hidden;
  position: relative;
}
/* 3D 园区 canvas 容器：absolute 铺底；3D 初始化前露页面底色过渡 */
.scene-host {
  position: absolute;
  inset: 0;
  z-index: 0;
  background:
    radial-gradient(900px 520px at 50% 30%, rgba(76, 208, 232, 0.08), transparent 60%),
    linear-gradient(165deg, var(--bg-1), var(--bg-2));
}
.scene-error {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 16;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 18px 26px;
  border-radius: 14px;
  background: rgba(96, 24, 30, 0.72);
  border: 1px solid rgba(229, 72, 77, 0.55);
  color: #ffd9da;
  font-size: 14px;
}
.scene-error button {
  padding: 6px 22px;
  border-radius: 8px;
  border: 1px solid rgba(255, 217, 218, 0.7);
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
  font-size: 14px;
  cursor: pointer;
}

/* 左右浮动面板：毛玻璃浮层，绝对定位避开顶部栏（福永 .side 同款） */
.side {
  position: absolute;
  top: calc(var(--topbar-height) + 16px);
  bottom: 24px;
  width: 380px;
  z-index: 10;
  display: flex;
  flex-direction: column;
  gap: var(--gutter);
}
.side.left {
  left: 24px;
}
/* 聚焦态：面板淡出让位（pointer-events 同步关掉避免挡住信息卡点击）；
   全屏态：面板滑出屏幕（批3，transition 只动 transform/opacity——hallmark 底线） */
.side {
  transition:
    opacity 0.35s ease,
    transform 0.35s ease;
}
.side-hidden {
  opacity: 0;
  pointer-events: none;
}
.side-out {
  opacity: 0;
  pointer-events: none;
}
.side-out.side.left {
  transform: translateX(-110%);
}
.side-out.side.right {
  transform: translateX(110%);
}
.side.right {
  right: 24px;
}
.panel-block {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 18px var(--panel-padding) 16px;
}
.panel-body {
  flex: 1;
  min-height: 0;
  position: relative;
}

/* 中间状态栏（胶囊 + 全屏开关，顶部居中；批3 全屏收起两侧面板挂引线小卡） */
.status-bar {
  position: absolute;
  top: calc(var(--topbar-height) + 14px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 10px;
}
.status-tag {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 18px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.82);
  border: 1px solid rgba(255, 255, 255, 0.95);
  box-shadow: 0 8px 20px rgba(43, 108, 160, 0.12);
  font-size: 14px;
  font-family: inherit;
  font-weight: 600;
  color: var(--title);
  cursor: pointer;
  transition: background 0.15s ease;
}
.status-tag:hover {
  background: rgba(255, 255, 255, 0.95);
}
/* 聚焦态只作状态指示：点击无效（toggleFullscreen 守卫），光标与悬停反馈一并收起 */
.status-tag.locked {
  cursor: default;
}
.status-tag.locked:hover {
  background: rgba(255, 255, 255, 0.82);
}
/* 右侧全屏动作提示字（与状态文字用竖线分隔、主题蓝区分） */
.fs-label {
  margin-left: 2px;
  padding-left: 12px;
  border-left: 1px solid rgba(43, 124, 227, 0.28);
  color: var(--primary);
}
/* 存在未处理紧急/严重告警 → 呼吸点转红 */
.status-tag.abnormal .pulse-dot {
  background: var(--danger);
  box-shadow: 0 0 0 4px rgba(229, 72, 77, 0.16);
}
.status-tag:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 1px;
}
.pulse-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--primary);
  box-shadow: 0 0 0 4px rgba(43, 124, 227, 0.14);
}

/* 亮灯颜色图例（3D 区左上角=左面板右缘）：色值与引擎 applyAlarms 亮灯色一致
   （红 e53e3e / 琥珀 ed8936）；无卡片底、大圆点粗字直接浮在画面上（2026-11-20
   用户样图定稿：严重在上紧急在下）；圆点做灯珠体积感+白描边提蓝天对比，文字
   加白晕保可读；不挡 3D 拾取；聚焦态 v-if 隐藏；全屏态面板滑出时 left 过渡到
   屏幕左上角（0.35s 与面板同步） */
.lamp-legend {
  position: absolute;
  left: calc(24px + 380px + 24px);
  top: calc(var(--topbar-height) + 16px);
  z-index: 15;
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: 15px;
  font-weight: 700;
  color: var(--title);
  text-shadow: 0 1px 3px rgba(255, 255, 255, 0.75);
  pointer-events: none;
  transition:
    left 0.35s ease,
    opacity 0.22s ease;
}
.lamp-legend.legend-out {
  left: 24px;
}
.lg-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.lg-dot {
  flex: none;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  box-shadow:
    inset 0 -2px 3px rgba(0, 0, 0, 0.22),
    inset 0 1px 2px rgba(255, 255, 255, 0.45),
    0 0 0 2px rgba(255, 255, 255, 0.55);
}
/* 观感色（2026-11-20 用户要求取「闪到最亮」色）：5 帧连拍扫描亮灯带像素、按饱和度
   取最亮 12% 求均值——紧急洋红 #fb6b94（引擎本色 #d63760+光 #ff4777 叠加的峰值）、
   严重琥珀 #f5a623；亮灯呼吸中明暗会摆动，图例取峰值=最显眼时的色 */
.lg-error {
  background: #fb6b94;
}
.lg-warn {
  background: #f5a623;
}
.lg-enter-active,
.lg-leave-active {
  transition: opacity 0.22s ease;
}
.lg-enter-from,
.lg-leave-to {
  opacity: 0;
}

/* 信息卡过渡（Transition name=bic 作用在子组件根元素上，mode=out-in）：
   楼栋⇄楼层时原地缩小消失→出现（卡片定位占用 translateY(-50%)，缩放须带基准写）；
   层间切换不换 key 不重播 */
.bic-enter-active {
  transition:
    opacity 0.28s ease,
    transform 0.28s ease;
}
.bic-leave-active {
  transition:
    opacity 0.22s ease,
    transform 0.22s ease;
}
.bic-enter-from {
  opacity: 0;
  transform: translateY(-50%) scale(0.86);
}
.bic-leave-to {
  opacity: 0;
  transform: translateY(-50%) scale(0.86);
}
/* 楼层选择器从左滑入/滑出 */
.fp-enter-active {
  transition:
    opacity 0.3s ease,
    transform 0.3s ease;
}
.fp-leave-active {
  transition:
    opacity 0.25s ease,
    transform 0.25s ease;
}
.fp-enter-from,
.fp-leave-to {
  opacity: 0;
  transform: translateX(-24px);
}
/* 告警看板从左轻滑入（锚在收起条右缘，展开随动走自身 transform） */
.fb-enter-active {
  transition:
    opacity 0.3s ease,
    transform 0.3s ease;
}
.fb-leave-active {
  transition:
    opacity 0.22s ease,
    transform 0.22s ease;
}
.fb-enter-from,
.fb-leave-to {
  opacity: 0;
  transform: translateX(-16px);
}
/* 动效兜底：系统开启「减少动态效果」时只保留透明度过渡 */
@media (prefers-reduced-motion: reduce) {
  .bic-enter-active,
  .bic-leave-active,
  .fp-enter-active,
  .fp-leave-active,
  .fb-enter-active,
  .fb-leave-active,
  .side {
    transition: opacity 0.2s ease;
  }
  .bic-enter-from,
  .bic-leave-to {
    transform: translateY(-50%);
  }
  .fp-enter-from,
  .fp-leave-to,
  .fb-enter-from,
  .fb-leave-to,
  .side-out.side.left,
  .side-out.side.right {
    transform: none;
  }
}
</style>
