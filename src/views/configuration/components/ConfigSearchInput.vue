<script setup lang="ts">
// 配置中心列表搜索框（§5.13 设备名称 / §5.15 箱柜名称模糊检索共用）：
// 输入停 300ms 才发 search（同编辑设备弹窗 §5.19 联想的防抖惯例），清空立即发空串（= 不过滤）；
// 关键字去首尾空格，与上次相同不重发（防重复刷新）。
import { onScopeDispose, ref, watch } from 'vue'
import { NInput } from 'naive-ui'

defineProps<{ placeholder: string }>()
const emit = defineEmits<{ search: [keyword: string] }>()

const keyword = ref('')
let timer: number | null = null
let lastEmitted = ''

watch(keyword, (value) => {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  const query = value.trim()
  if (!query) {
    if (lastEmitted !== '') {
      lastEmitted = ''
      emit('search', '')
    }
    return
  }
  timer = window.setTimeout(() => {
    timer = null
    if (query !== lastEmitted) {
      lastEmitted = query
      emit('search', query)
    }
  }, 300)
})

onScopeDispose(() => {
  if (timer !== null) clearTimeout(timer)
})
</script>

<template>
  <NInput
    v-model:value="keyword"
    class="config-search"
    clearable
    :placeholder="placeholder"
  />
</template>

<style scoped>
.config-search {
  width: 220px;
}
</style>
