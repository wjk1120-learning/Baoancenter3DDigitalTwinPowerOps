<script setup lang="ts">
/**
 * 大屏玻璃卡通用空态：淡蓝圆底描边图标 + 说明文字。
 * 用于图表/列表无数据的展示位（医疗白体系：muted 色不抢数据区视觉）。
 */
withDefaults(
  defineProps<{
    text: string
    /** check=无告警（一切正常）；chart=图表无数据 */
    icon?: 'check' | 'chart'
  }>(),
  { icon: 'chart' },
)
</script>

<template>
  <div class="empty-hint">
    <span class="eh-icon">
      <svg
        v-if="icon === 'check'"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M8.4 12.6l2.4 2.4 4.8-5.4" />
      </svg>
      <svg
        v-else
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M3 20h18" />
        <path d="M4 16l4.5-5.5 3.5 3 5-6.5" />
      </svg>
    </span>
    <span class="eh-text">{{ text }}</span>
  </div>
</template>

<style scoped>
.empty-hint {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--muted);
}
.eh-icon {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(43, 124, 227, 0.08);
  color: var(--muted);
}
.eh-icon svg {
  width: 20px;
  height: 20px;
}
.eh-text {
  font-size: 12px;
}
</style>
