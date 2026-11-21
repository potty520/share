<template>
  <el-dialog :model-value="modelValue" title="物化到物理表" width="560px" append-to-body @close="close">
    <el-form label-width="108px">
      <el-form-item label="目录资源">
        <el-input :model-value="resourceName" disabled />
      </el-form-item>
      <el-form-item label="目标数据源" required>
        <el-select v-model="form.sourceId" filterable placeholder="选择已启用的数据库" style="width: 100%">
          <el-option
            v-for="s in sources"
            :key="s.id"
            :label="`${s.sourceName || s.name}（${s.sourceType} / ${s.dbName || '-'}）`"
            :value="s.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="物理表名">
        <el-input v-model="form.tableName" maxlength="64" placeholder="留空则按资源编码生成，如 cat_ent_base" />
      </el-form-item>
      <el-form-item label="已存在时">
        <el-checkbox v-model="form.replace">删除后重建</el-checkbox>
      </el-form-item>
      <el-form-item label="样例数据">
        <el-checkbox v-model="form.withSample">写入一行数据项样例值</el-checkbox>
      </el-form-item>
      <el-alert type="info" :closable="false" show-icon title="按数据项字段名和类型建表，成功后回写目录挂接，不改变发布状态。" />
    </el-form>
    <template #footer>
      <el-button @click="close">取消</el-button>
      <el-button type="primary" :loading="saving" @click="submit">开始物化</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import request from '@/api/request'
import { listOf, pick } from '@/api/helpers'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  catalogId: { type: [Number, String], default: null },
  resourceName: { type: String, default: '' },
  defaultTable: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue', 'done'])

const DB_TYPES = ['MYSQL', 'ORACLE', 'POSTGRESQL', 'SQLSERVER', 'DM', 'HIVE', 'CLICKHOUSE']
const sources = ref([])
const saving = ref(false)
const form = reactive({ sourceId: null, tableName: '', replace: false, withSample: true })

watch(() => props.modelValue, (open) => {
  if (!open) return
  form.tableName = props.defaultTable || ''
  form.replace = false
  form.withSample = true
  loadSources()
})

async function loadSources() {
  try {
    const res = await request.get('/datasource/v1/sources', { params: { pageNum: 1, pageSize: 50, status: 'ENABLED' } })
    sources.value = listOf(res.data).filter((s) => DB_TYPES.includes(String(s.sourceType || '').toUpperCase()))
    if (!form.sourceId && sources.value.length) {
      const mysql = sources.value.find((s) => String(s.host) === '127.0.0.1' && String(s.dbName) === 'demo')
      form.sourceId = (mysql || sources.value[0]).id
    }
  } catch (e) {
    sources.value = []
  }
}

function close() {
  emit('update:modelValue', false)
}

async function submit() {
  if (!props.catalogId) return
  if (!form.sourceId) {
    ElMessage.warning('请选择目标数据源')
    return
  }
  saving.value = true
  try {
    const res = await request.post(`/catalog/v1/resources/${props.catalogId}/materialize`, {
      sourceId: form.sourceId,
      tableName: form.tableName || undefined,
      replace: form.replace,
      withSample: form.withSample
    })
    const data = res.data || {}
    ElMessage.success(`已物化到 ${pick(data, ['tableName'], '')}，写入 ${data.sampleRows || 0} 行样例`)
    emit('done', data)
    close()
  } catch (e) {
    // 统一错误提示
  } finally {
    saving.value = false
  }
}
</script>
