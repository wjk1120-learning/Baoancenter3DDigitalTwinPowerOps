<script setup lang="ts">
// 批量导入箱柜弹窗（§5.20/§5.21，宝中 2026-11-30 新增契约）：箱柜板块工具栏「批量导入」进入。
// 契约：整批不入库——任一行校验失败全部不落库，响应恒 code=1（importedCount=0 + failures
// 行级错误清单），清单就地展示、弹窗不关，修好文件原地重传；全部成功 toast 后关窗，
// 父面板经 @imported 重拉列表。文件级错误（空文件/非 xlsx/缺表头/超限）code=0 走红条。
import { ref, watch } from 'vue'
import { NAlert, NButton } from 'naive-ui'
import {
  downloadCabinetImportTemplate,
  importCabinets,
  type CabinetImportFailure,
} from '../../../api/configuration/inventory'
import { configError } from '../composables/useConfiguration'
import { globalMessage } from '../../../utils/message'
import ConfigDialog from './ConfigDialog.vue'

const props = defineProps<{ show: boolean }>()
const emit = defineEmits<{ 'update:show': [value: boolean]; imported: [] }>()

const MAX_FILE_MB = 5
const file = ref<File | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const downloading = ref(false)
const saving = ref(false)
const error = ref('')
const failures = ref<CabinetImportFailure[]>([])

watch(
  () => props.show,
  (show) => {
    if (show) {
      // 每次打开重置：上次的文件与错误清单不带入新一轮
      file.value = null
      failures.value = []
      error.value = ''
    }
  },
)

function close() {
  emit('update:show', false)
}

function onPickFile(e: Event) {
  const input = e.target as HTMLInputElement
  const picked = input.files?.[0] ?? null
  input.value = '' // 清空原生值，允许重复选择同一个文件
  error.value = ''
  failures.value = []
  if (!picked) return
  if (!picked.name.toLowerCase().endsWith('.xlsx')) {
    error.value = '请上传 .xlsx 文件'
    return
  }
  if (picked.size > MAX_FILE_MB * 1024 * 1024) {
    error.value = `文件超过 ${MAX_FILE_MB}MB 大小限制，请拆分后分批导入`
    return
  }
  file.value = picked
}

async function downloadTemplate() {
  if (downloading.value) return
  downloading.value = true
  try {
    const blob = await downloadCabinetImportTemplate()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = '箱柜批量导入模板.xlsx'
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) {
    error.value = configError(e)
  } finally {
    downloading.value = false
  }
}

async function doImport() {
  const picked = file.value
  if (!picked || saving.value) return
  saving.value = true
  error.value = ''
  failures.value = []
  try {
    const result = await importCabinets(picked)
    if (result.importedCount > 0) {
      globalMessage()?.success(`成功导入 ${result.importedCount} 台箱柜`)
      emit('imported')
      close()
      return
    }
    // 整批未入库：行级错误清单就地展示，弹窗保持打开
    failures.value = result.failures
    if (!result.failures.length) {
      error.value = '导入未生效：没有可入库的数据行'
    }
  } catch (e) {
    // 文件级错误（code=0）：空文件/缺表头/超 1000 行/超大小等
    error.value = configError(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <ConfigDialog
    :show="show"
    title="批量导入箱柜"
    :saving="saving"
    :error="error"
    action="开始导入"
    :disabled="!file"
    @close="close"
    @submit="doImport"
  >
    <p class="import-hint">
      按模板填写：箱柜名称 / 设备编号 / 楼栋名称 / 设备类型名称 / 投运日期；单次最多 1000 行、文件不超过 5MB。
    </p>
    <div class="import-template">
      <NButton text type="primary" :loading="downloading" @click="downloadTemplate">
        下载空白模板
      </NButton>
    </div>
    <div class="import-file">
      <button type="button" class="import-file__pick" :disabled="saving" @click="fileInput?.click()">
        选择文件
      </button>
      <span v-if="file" class="import-file__name">{{ file.name }}</span>
      <span v-else class="import-file__empty">未选择文件</span>
      <input
        ref="fileInput"
        class="import-file__input"
        type="file"
        accept=".xlsx"
        :disabled="saving"
        @change="onPickFile"
      />
    </div>
    <NAlert v-if="failures.length" class="import-failures" type="error" title="整批未入库，请修复后重新上传">
      <div class="import-failures__list">
        <div v-for="failure in failures" :key="failure.row">第 {{ failure.row }} 行：{{ failure.message }}</div>
      </div>
    </NAlert>
  </ConfigDialog>
</template>

<style scoped>
.import-hint {
  margin: 0 0 8px;
  color: #5d7189;
  font-size: 13px;
  line-height: 1.6;
}

.import-template {
  margin-bottom: 16px;
}

.import-file {
  display: flex;
  gap: 10px;
  align-items: center;
}

.import-file__pick {
  padding: 7px 16px;
  border: 1px solid var(--primary-100, #d6e8f7);
  border-radius: 8px;
  background: var(--primary-50, #eaf3fb);
  color: var(--primary-700);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition:
    color 0.15s,
    border-color 0.15s,
    background 0.15s;
}

.import-file__pick:hover {
  color: var(--primary);
  border-color: var(--primary-300, #7fb0e8);
}

.import-file__pick:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.import-file__name {
  color: var(--text, #33485f);
  font-size: 13px;
}

.import-file__empty {
  color: #98a6b8;
  font-size: 13px;
}

.import-file__input {
  display: none;
}

.import-failures {
  margin-top: 16px;
}

.import-failures__list {
  max-height: 180px;
  overflow-y: auto;
  font-size: 13px;
  line-height: 1.7;
}
</style>
