<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { NButton, NForm, NFormItem, NInput, NSelect, NSpace } from 'naive-ui'
import {
  addAlarmBuildingMapping,
  deleteAlarmBuildingMapping,
  getAlarmBuildingMappings,
  updateAlarmBuildingMapping,
  type AlarmBuildingMappingConfig,
} from '../../../api/configuration/configuration'
import ConfigActionButton from './ConfigActionButton.vue'
import ConfigTable from './ConfigTable.vue'
import ConfigDialog from './ConfigDialog.vue'
import { useConfigList, useConfigMutation } from '../composables/useConfiguration'
import { useEnergyChoices } from '../composables/useEnergyChoices'

/** §5.37-5.40 告警楼栋映射（管理编号 BZ-{代码}-xF 的代码→楼栋事实源，告警位置解析即时生效） */
const { rows, loading, error: listError, reload } = useConfigList<AlarmBuildingMappingConfig>(getAlarmBuildingMappings)
const { saving, error, writable, submit } = useConfigMutation(reload)
// 楼栋下拉只在新增/编辑弹窗里用：进板块不预拉，首次打开弹窗才拉（空列表/失败下次打开重试）
const { buildings, buildingOptions } = useEnergyChoices({ immediate: false })
const selected = ref<AlarmBuildingMappingConfig | null>(null)
const mode = ref<'add' | 'edit' | 'delete' | null>(null)
const buildingCode = ref('')
const buildingId = ref<number | null>(null)

function ensureBuildingOptions() {
  if (buildings.rows.value.length || buildings.loading.value) return
  void buildings.reload()
}

function open(next: 'add' | 'edit' | 'delete', row?: AlarmBuildingMappingConfig) {
  selected.value = row ?? null
  buildingCode.value = row?.buildingCode ?? ''
  buildingId.value = row?.buildingId ?? null
  error.value = ''
  if (next !== 'delete') ensureBuildingOptions()
  mode.value = next
}

async function save() {
  const row = selected.value
  if (mode.value === 'delete' && row) {
    if (await submit(() => deleteAlarmBuildingMapping(row.id))) mode.value = null
    return
  }
  const code = buildingCode.value.trim()
  if (!code) {
    error.value = '请输入楼栋代码'
    return
  }
  // §5.38 与告警位置解析正则同口径：大写字母开头的大写字母数字（maxlength 已限 16 字符）
  if (!/^[A-Z][A-Z0-9]*$/.test(code)) {
    error.value = '楼栋代码须为大写字母开头的大写字母数字（如 ZY / MZ1）'
    return
  }
  if (!buildingId.value) {
    error.value = '请选择映射楼栋'
    return
  }
  // §5.39 两字段必填全量提交；改代码为自身当前值后端按幂等成功处理
  const body = { buildingCode: code, buildingId: buildingId.value! }
  if (await submit(() => (row ? updateAlarmBuildingMapping(row.id, body) : addAlarmBuildingMapping(body)))) {
    mode.value = null
  }
}

onMounted(reload)
</script>

<template>
  <div>
    <ConfigTable
      title="楼栋映射列表"
      :headers="['ID', '楼栋代码', '映射楼栋']"
      :rows="rows" :row-key="(row) => row.id"
      :cells="(row) => [row.id, row.buildingCode, row.buildingName]"
      :loading="loading" :error="listError" :actions="writable" @reload="reload"
    >
      <template #toolbar>
        <NButton @click="reload">刷新</NButton>
        <NButton v-if="writable" type="primary" @click="open('add')">新增</NButton>
      </template>
      <template #actions="{ row }">
        <NSpace justify="center">
          <ConfigActionButton tone="primary" @click="open('edit', row)">编辑</ConfigActionButton>
          <ConfigActionButton tone="danger" @click="open('delete', row)">删除</ConfigActionButton>
        </NSpace>
      </template>
    </ConfigTable>
    <ConfigDialog
      :show="mode !== null" :saving="saving" :error="error" :danger="mode === 'delete'"
      :title="mode === 'delete' ? '确认删除' : mode === 'edit' ? '编辑楼栋映射' : '新增楼栋映射'"
      @close="mode = null" @submit="save"
    >
      <template v-if="mode === 'delete'">
        <p>确认删除「{{ selected?.buildingCode }} → {{ selected?.buildingName ?? '已删楼栋' }}」映射？该代码已被管理编号占用时后端会拒绝；删除成功后相关编号的告警位置将解析不出楼栋。</p>
      </template>
      <NForm v-else @submit.prevent="save">
        <NFormItem label="楼栋代码" required>
          <NInput v-model:value="buildingCode" :maxlength="16" placeholder="管理编号 BZ-{代码}-xF 中的代码，如 ZY / MZ1" />
        </NFormItem>
        <NFormItem label="映射楼栋" required>
          <NSelect
            v-model:value="buildingId" filterable :loading="buildings.loading.value"
            :options="buildingOptions" placeholder="选择楼栋字典中的楼栋"
          />
        </NFormItem>
      </NForm>
    </ConfigDialog>
  </div>
</template>
