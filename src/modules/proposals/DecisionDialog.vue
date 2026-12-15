<script setup lang="ts">
import { computed, ref } from 'vue'
import Dialog from '../../ui/Dialog.vue'
import { useWorkspace } from '../../store'
import { budget, money, type Change, type Proposal, type ReviewDecision, type SchoolResult } from './api'

export type Action =
  | 'invite'
  | 'removeInvite'
  | 'respondInvite'
  | 'confirm'
  | 'submit'
  | 'review'
  | 'recordSchool'
  | 'updateLinks'
  | 'start'
  | 'archive'
const props = defineProps<{ action: Action; proposal: Proposal; busy: boolean; error: string }>()
const emit = defineEmits<{ close: []; apply: [change: Change] }>()
const store = useWorkspace()
const titles: Record<Action, string> = {
  invite: '邀请一名伙伴',
  removeInvite: '撤销协作关系',
  respondInvite: '响应协作邀请',
  confirm: '确认当前版本',
  submit: '提交负责人老师',
  review: '登记老师审批意见',
  recordSchool: '登记学校审批结果',
  updateLinks: '关联执行记录',
  start: '开始执行',
  archive: '完成并归档',
}
const name = ref('')
const accept = ref(true)
const decision = ref<ReviewDecision>('approve')
const result = ref<SchoolResult>('approved')
const note = ref('')
const reference = ref('')
const today = new Date()
const date = ref(new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10))
const links = ref({ ...props.proposal.links })
const tasks = computed(() => store.tasks.filter((t) => t.projectId === links.value.projectId))
const assets = computed(() =>
  store.assets.filter((a) => a.projectId === links.value.projectId && a.category === '实体资产'),
)
function clearLinks() {
  links.value.taskId = ''
  links.value.assetId = ''
}
function apply() {
  const type = props.action
  switch (type) {
    case 'invite':
      return emit('apply', { type, name: name.value.trim() })
    case 'respondInvite':
      return emit('apply', { type, accept: accept.value })
    case 'review':
      return emit('apply', { type, decision: decision.value, note: note.value })
    case 'recordSchool':
      return emit('apply', {
        type,
        result: result.value,
        note: note.value,
        reference: reference.value,
        decisionDate: date.value,
      })
    case 'archive':
      return emit('apply', { type, note: note.value })
    case 'updateLinks':
      return emit('apply', { type, links: { ...links.value } })
    default:
      return emit('apply', { type })
  }
}
</script>

<template>
  <Dialog :title="titles[action]" :busy="busy" @close="emit('close')">
    <form @submit.prevent="apply">
      <fieldset class="dialog-body" :disabled="busy">
        <div class="detail-label">
          <b>{{ proposal.content.title }}</b
          ><small>第 {{ proposal.revision }} 版 · 申请预算 ¥{{ money(budget(proposal.content)) }}</small>
        </div>
        <template v-if="action === 'invite'">
          <label class="field">伙伴姓名<input v-model="name" maxlength="50" autofocus required /></label>
          <small>邀请登记在本机。伙伴可在这台电脑上切换为协作者并响应。</small>
        </template>
        <p v-else-if="action === 'removeInvite'">
          撤销与 {{ proposal.partner?.name }} 的协作关系将清除当前版本的确认。历史讨论仍可查看。
        </p>
        <label v-else-if="action === 'respondInvite'" class="field"
          >{{ proposal.partner?.name }} 的回复
          <select v-model="accept">
            <option :value="true">接受邀请</option>
            <option :value="false">婉拒邀请</option>
          </select>
        </label>
        <p v-else-if="action === 'confirm'">请核对申请说明、选材与预算。后续修改会清除本版确认。</p>
        <p v-else-if="action === 'submit'">
          提交后将锁定第 {{ proposal.revision }} 版，由 {{ proposal.teacher }} 审批。退回后可继续修改。
        </p>
        <template v-else-if="action === 'review'">
          <label class="field"
            >审批决定<select v-model="decision">
              <option value="approve">通过</option>
              <option value="return">退回修改</option>
              <option value="reject">驳回</option>
            </select></label
          >
          <label class="field"
            >审批意见<textarea
              v-model="note"
              rows="4"
              :required="decision !== 'approve'"
              maxlength="1600"
              placeholder="退回或驳回时请说明原因。"
            ></textarea>
          </label>
          <small v-if="decision === 'reject'">驳回后流程结束。需要修改时请选择「退回修改」。</small>
        </template>
        <template v-else-if="action === 'recordSchool'">
          <label class="field"
            >学校结果<select v-model="result">
              <option value="approved">批准</option>
              <option value="returned">退回补正</option>
              <option value="rejected">未批准</option>
            </select></label
          >
          <div class="form-grid">
            <label class="field"
              >结果日期<input
                v-model="date"
                type="date"
                min="1900-01-01"
                :max="new Date().toLocaleDateString('sv-SE')"
                required
            /></label>
            <label class="field"
              >批复编号<input v-model="reference" maxlength="180" placeholder="选填"
            /></label>
          </div>
          <label class="field"
            >批复意见或登记依据<textarea v-model="note" rows="3" maxlength="1600" required></textarea>
          </label>
          <small>依据学校实际批复手动登记。退回补正将重新进入修改与确认流程。</small>
        </template>
        <template v-else-if="action === 'updateLinks'">
          <label class="field"
            >执行项目<select
              v-model="links.projectId"
              @change="clearLinks"
            >
              <option value="">独立记录</option>
              <option v-for="p in store.projects" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select></label
          >
          <label class="field"
            >执行待办<select v-model="links.taskId">
              <option value="">暂未关联</option>
              <option v-for="t in tasks" :key="t.id" :value="t.id">{{ t.name }}</option>
            </select></label
          >
          <label class="field"
            >实体资产<select v-model="links.assetId">
              <option value="">暂未关联</option>
              <option v-for="a in assets" :key="a.id" :value="a.id">{{ a.name }}</option>
            </select></label
          >
          <small>从待办事项和资产库选择同一项目的记录。实体物品请使用「实体资产」分类。</small>
          <label class="field"
            >NAS 归档路径<input
              v-model.trim="links.nasPath"
              maxlength="500"
              placeholder="设备名称 / 共享文件夹 / 归档目录"
          /></label>
          <small>导出时可选择 Windows 已映射的 NAS 共享目录，再在此登记文件位置。</small>
        </template>
        <p v-else-if="action === 'start'">确认学校已批准，开始执行选材采购与验收。</p>
        <template v-else-if="action === 'archive'">
          <label class="field"
            >执行与验收记录<textarea
              v-model="note"
              rows="4"
              maxlength="1600"
              required
              placeholder="记录采购结果、实付金额和归档位置等。"
            ></textarea>
          </label>
          <small>归档后，提案和执行关联将转为只读。</small>
        </template>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
      </fieldset>
      <footer class="dialog-actions">
        <button type="button" class="button" :disabled="busy" @click="emit('close')">取消</button>
        <button
          class="button"
          :class="
            action === 'removeInvite' || (action === 'review' && decision === 'reject') ? 'danger' : 'primary'
          "
          :disabled="busy"
        >
          {{
            busy
              ? '正在处理…'
              : action === 'review'
                ? '提交审批意见'
                : action === 'recordSchool'
                  ? '保存登记'
                  : action === 'updateLinks'
                    ? '保存关联'
                    : action === 'respondInvite'
                      ? '确认回复'
                      : titles[action]
          }}
        </button>
      </footer>
    </form>
  </Dialog>
</template>
