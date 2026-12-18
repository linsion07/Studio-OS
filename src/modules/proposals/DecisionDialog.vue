<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import Dialog from '../../ui/Dialog.vue'
import { useWorkspace } from '../../store'
import { assetCategories, quantityText } from '../../types'
import type { SharedUser } from '../../shared'
import { useProposalRepository } from './repository'
import {
  budget,
  money,
  type Change,
  type InboundItem,
  type Material,
  type Proposal,
  type ReviewDecision,
  type SchoolResult,
} from './api'

export type Action =
  | 'invite'
  | 'removeInvite'
  | 'respondInvite'
  | 'confirm'
  | 'submit'
  | 'review'
  | 'recordSchool'
  | 'start'
  | 'accept'
  | 'archive'
  | 'archiveTopic'

const props = defineProps<{ action: Action; proposal: Proposal; busy: boolean; error: string }>()
const emit = defineEmits<{ close: []; apply: [change: Change] }>()
const store = useWorkspace()
const repo = useProposalRepository()
const remote = computed(() => Boolean(store.session))
const titles: Record<Action, string> = {
  invite: '邀请一名同学协作',
  removeInvite: '撤销协作关系',
  respondInvite: '响应协作邀请',
  confirm: '确认当前版本',
  submit: '提交负责人老师审批',
  review: '登记老师审批意见',
  recordSchool: '登记学校审批结果',
  start: '开始采购执行',
  accept: '到货验收与资产入库',
  archive: '完成并归档',
  archiveTopic: '归档采购话题',
}

const name = ref('')
const accountId = ref('')
const accept = ref(true)
const decision = ref<ReviewDecision>('approve')
const result = ref<SchoolResult>('approved')
const note = ref('')
const reference = ref('')
const today = new Date()
const date = ref(new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().slice(0, 10))
const localError = ref('')
const inviteUsers = ref<SharedUser[]>([])
const inviteLoading = ref(false)

interface AcceptRow {
  materialIndex: number
  material: Material
  mode: 'new' | 'increment' | 'skip'
  assetId: string
  name: string
  category: string
  location: string
  quantity: number
}
const acceptRows = ref<AcceptRow[]>([])

const categoryDefaults: Record<string, string> = {
  设备工具: '工具',
  板材与结构件: '板材',
  实验耗材: '耗材',
  软件与数据: '代码仓库',
  办公与文档: '技术文档',
}
function defaultCategory() {
  const topic = props.proposal.content.category
  if (assetCategories.includes(topic)) return topic
  return categoryDefaults[topic] || '耗材'
}

onMounted(async () => {
  if (props.action === 'accept') {
    const category = defaultCategory()
    acceptRows.value = props.proposal.content.materials
      .map((material, materialIndex) => ({ material, materialIndex }))
      .filter(({ material }) => !material.alternative)
      .map(({ material, materialIndex }) => ({
        materialIndex,
        material,
        mode: 'new' as const,
        assetId: '',
        name: material.name,
        category,
        location: '',
        quantity: material.quantityMilli / 1000,
      }))
  }
  if (props.action === 'invite' && remote.value && repo.value.users) {
    inviteLoading.value = true
    localError.value = ''
    try {
      const users = await repo.value.users('', 'member')
      inviteUsers.value = users.filter(
        (user) =>
          user.id !== store.session?.user.id &&
          user.id !== props.proposal.authorId &&
          user.id !== props.proposal.teacherId &&
          user.displayName !== props.proposal.author,
      )
    } catch (cause) {
      localError.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
      inviteLoading.value = false
    }
  }
})

function apply() {
  localError.value = ''
  const type = props.action
  switch (type) {
    case 'invite': {
      if (remote.value) {
        const target = inviteUsers.value.find((user) => user.id === accountId.value)
        if (!target) {
          localError.value = '请选择要邀请的同学'
          return
        }
        return emit('apply', { type, name: target.displayName, accountId: target.id })
      }
      if (!name.value.trim()) {
        localError.value = '请输入伙伴姓名'
        return
      }
      return emit('apply', { type, name: name.value.trim() })
    }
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
    case 'accept': {
      const items: InboundItem[] = []
      for (const row of acceptRows.value) {
        if (row.mode === 'increment' && !row.assetId) {
          localError.value = `请为「${row.material.name}」选择要增加库存的资产`
          return
        }
        if (row.mode === 'new' && !row.name.trim()) {
          localError.value = `请填写「${row.material.name}」的资产名称`
          return
        }
        if (row.mode !== 'skip' && !(row.quantity > 0)) {
          localError.value = `请核对「${row.material.name}」的入库数量`
          return
        }
        items.push({
          materialIndex: row.materialIndex,
          mode: row.mode,
          assetId: row.mode === 'increment' ? row.assetId : '',
          name: row.mode === 'new' ? row.name.trim() : '',
          category: row.mode === 'new' ? row.category : '',
          location: row.mode === 'new' ? row.location.trim() : '',
          quantityMilli: row.mode === 'skip' ? 0 : Math.round(row.quantity * 1000),
        })
      }
      return emit('apply', { type, note: note.value, items })
    }
    case 'archive':
      if (!note.value.trim()) {
        localError.value = '请填写执行与验收记录'
        return
      }
      return emit('apply', { type, note: note.value })
    case 'archiveTopic':
      return emit('apply', { type })
    default:
      return emit('apply', { type })
  }
}
const submitLabel = computed(() => {
  if (props.busy) return '正在处理…'
  switch (props.action) {
    case 'review':
      return '提交审批意见'
    case 'recordSchool':
      return '保存登记'
    case 'respondInvite':
      return '确认回复'
    case 'accept':
      return '确认验收并入库'
    case 'submit':
      return '确认提交并锁定版本'
    case 'archiveTopic':
      return '确认归档话题'
    default:
      return titles[props.action]
  }
})
</script>

<template>
  <Dialog :title="titles[action]" :busy="busy" :wide="action === 'accept'" @close="emit('close')">
    <form @submit.prevent="apply">
      <fieldset class="dialog-body" :disabled="busy">
        <div class="detail-label">
          <b>{{ proposal.content.title }}</b>
          <small>
            {{ proposal.applicationNo || proposal.id }} · 第 {{ proposal.revision }} 版 · 申请预算 ¥{{
              money(budget(proposal.content))
            }}
          </small>
        </div>
        <template v-if="action === 'invite'">
          <template v-if="remote">
            <label class="field">
              邀请已注册同学
              <select v-model="accountId" autofocus :disabled="inviteLoading">
                <option value="">{{ inviteLoading ? '正在读取成员…' : '请选择普通成员' }}</option>
                <option v-for="user in inviteUsers" :key="user.id" :value="user.id">
                  {{ user.displayName }}（@{{ user.username }}）
                </option>
              </select>
            </label>
            <small>通过共享服务发送邀请；对方登录后接受或拒绝，接受后可共同编辑、评论与确认。</small>
            <small v-if="!inviteLoading && !inviteUsers.length">暂无可邀请的普通成员，请对方先在系统设置中注册账号。</small>
          </template>
          <template v-else>
            <label class="field">伙伴姓名<input v-model="name" maxlength="50" autofocus required /></label>
            <small>本机演练：邀请仅登记在此电脑，需切换到「协作者」角色响应，不代表真实多人协作。真实协作请登录共享服务。</small>
          </template>
        </template>
        <p v-else-if="action === 'removeInvite'">
          撤销与 {{ proposal.partner?.name }} 的协作关系将清除当前版本的确认。历史讨论仍可查看。
        </p>
        <label v-else-if="action === 'respondInvite'" class="field">
          {{ proposal.partner?.name }} 的回复
          <select v-model="accept">
            <option :value="true">接受邀请，参与协作</option>
            <option :value="false">拒绝邀请</option>
          </select>
        </label>
        <p v-else-if="action === 'confirm'">
          请核对方案说明、选材与预算。确认后若再次修改方案，需要重新确认本版。
        </p>
        <p v-else-if="action === 'submit'">
          提交后将锁定第 {{ proposal.revision }} 版并交由 {{ proposal.teacher }} 审批。审批退回后可继续修改并重新提交，每次提交与审批记录都会保留。
        </p>
        <p v-else-if="action === 'archiveTopic'">
          归档后采购话题将从编辑与申报流程中移出，可在「已归档」筛选查看，历史版本与时间轴保留。
        </p>
        <template v-else-if="action === 'review'">
          <label class="field">
            审批决定
            <select v-model="decision">
              <option value="approve">通过</option>
              <option value="return">退回修改</option>
              <option value="reject">驳回</option>
            </select>
          </label>
          <label class="field">
            审批意见
            <textarea
              v-model="note"
              rows="4"
              :required="decision !== 'approve'"
              maxlength="1600"
              placeholder="退回或驳回时请说明原因与修改要求。"
            ></textarea>
          </label>
          <small v-if="decision === 'reject'">驳回后流程结束，需要修改时请选择「退回修改」。</small>
          <small v-if="decision === 'approve'">通过后将以第 {{ proposal.revision }} 版锁定内容生成正式采购申请 PDF。</small>
        </template>
        <template v-else-if="action === 'recordSchool'">
          <label class="field">
            学校结果
            <select v-model="result">
              <option value="approved">批准</option>
              <option value="returned">退回补正</option>
              <option value="rejected">未批准</option>
            </select>
          </label>
          <div class="form-grid">
            <label class="field">
              结果日期
              <input v-model="date" type="date" min="1900-01-01" :max="new Date().toLocaleDateString('sv-SE')" required />
            </label>
            <label class="field">
              批复编号
              <input v-model="reference" maxlength="180" placeholder="选填" />
            </label>
          </div>
          <label class="field">
            批复意见或登记依据
            <textarea v-model="note" rows="3" maxlength="1600" required placeholder="依据学校实际批复手动登记。"></textarea>
          </label>
          <small>平台外学校审批结果由申请人或负责老师手动登记；退回补正将重新进入修改、确认与申报流程。</small>
        </template>
        <template v-else-if="action === 'accept'">
          <p class="small">
            请为每项采用材料选择入库方式：生成新的资产档案、增加现有资产库存，或暂不入库。备选商品不会入库；同一话题同一材料不能重复入库。
          </p>
          <div class="accept-table-wrap">
            <table class="accept-table">
              <thead>
                <tr>
                  <th>采用材料</th>
                  <th>入库方式</th>
                  <th>资产名称 / 目标资产</th>
                  <th>分类 / 存放位置</th>
                  <th>数量</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in acceptRows" :key="row.materialIndex">
                  <td>
                    <b>{{ row.material.name }}</b>
                    <small class="accept-spec">
                      {{ [row.material.specification, row.material.model].filter(Boolean).join(' · ') || '无规格型号' }} ·
                      采购 {{ quantityText(row.material.quantityMilli) }} {{ row.material.unit }}
                    </small>
                  </td>
                  <td>
                    <select v-model="row.mode" :aria-label="row.material.name + ' 入库方式'">
                      <option value="new">新建资产档案</option>
                      <option value="increment">增加现有资产库存</option>
                      <option value="skip">暂不入库</option>
                    </select>
                  </td>
                  <td>
                    <template v-if="row.mode === 'new'">
                      <input v-model="row.name" maxlength="140" :aria-label="row.material.name + ' 资产名称'" placeholder="资产名称" />
                    </template>
                    <template v-else-if="row.mode === 'increment'">
                      <select v-model="row.assetId" :aria-label="row.material.name + ' 目标资产'">
                        <option value="">选择现有资产</option>
                        <option v-for="asset in store.assets" :key="asset.id" :value="asset.id">
                          {{ asset.assetNo }} · {{ asset.name }}（库存 {{ quantityText(asset.quantityMilli) }} {{ asset.unit }}）
                        </option>
                      </select>
                    </template>
                    <small v-else>验收记录仍会保留，不写入资产库。</small>
                  </td>
                  <td>
                    <template v-if="row.mode === 'new'">
                      <select v-model="row.category" :aria-label="row.material.name + ' 资产分类'">
                        <option v-for="category in assetCategories" :key="category">{{ category }}</option>
                      </select>
                      <input v-model="row.location" maxlength="500" :aria-label="row.material.name + ' 存放位置'" placeholder="存放位置（选填）" />
                    </template>
                    <small v-else>—</small>
                  </td>
                  <td>
                    <div v-if="row.mode !== 'skip'" class="accept-qty">
                      <input
                        v-model.number="row.quantity"
                        type="number"
                        min="0.001"
                        max="10000"
                        step="0.001"
                        :aria-label="row.material.name + ' 入库数量'"
                      />
                      <small>{{ row.material.unit }}</small>
                    </div>
                    <small v-else>—</small>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="!acceptRows.length" class="small">本话题没有采用材料，可直接确认验收。</p>
          <label class="field">
            验收说明
            <textarea v-model="note" rows="3" maxlength="1600" placeholder="记录到货情况、验收结论或差异说明（选填）。"></textarea>
          </label>
          <small v-if="remote">共享服务保存验收与流程记录；入库后的资产档案将写入当前登录设备的本机资产库。</small>
        </template>
        <template v-else-if="action === 'archive'">
          <label class="field">
            执行与验收记录
            <textarea
              v-model="note"
              rows="4"
              maxlength="1600"
              required
              placeholder="记录采购结果、实付金额、入库情况与归档位置等。"
            ></textarea>
          </label>
          <small>归档后，本采购话题及其时间轴将转为只读。</small>
        </template>
        <p v-else-if="action === 'start'">确认学校已批准，开始执行选材采购与到货验收。</p>
        <p v-if="localError" class="error" role="alert">{{ localError }}</p>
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
          {{ submitLabel }}
        </button>
      </footer>
    </form>
  </Dialog>
</template>
