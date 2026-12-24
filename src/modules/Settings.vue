<script setup lang="ts">
import { useDirectory } from '../design/navigation'
import SchoolFields from './proposals/SchoolFields.vue'
import { schoolDefaults } from './proposals/college'
import AboutStudio from './AboutStudio.vue'
import ModelSettings from './proposals/ModelSettings.vue'
import { computed, ref, watch } from 'vue'
import ThemePreview from '../ui/ThemePreview.vue'
import { Search, Keyboard, Info, Building2, UserRound, GitBranch, Sparkles } from 'lucide-vue-next'
import { PanelsTopLeft } from 'lucide-vue-next'

import { RouterLink, useRouter, useRoute } from 'vue-router'
import {
  ArrowRight,
  Cloud,
  Database,
  FileText,
  ImageUp,
  LogIn,
  LogOut,
  Monitor,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-vue-next'
import { useWorkspace } from '../store'
import type { Settings } from '../types'
import { sharedApi, sharedRoleLabels } from '../shared'
import Dialog from '../ui/Dialog.vue'

const router = useRouter()
const route = useRoute()

const store = useWorkspace()
const applicant = ref(store.settings.applicant || '')
const department = ref(store.settings.department || '')
const studio = ref(store.settings.studio)
const school = ref(store.settings.school)
const busy = ref(false)

const error = ref('')
const logoError = ref('')
const logoBusy = ref(false)
const fileInput = ref<HTMLInputElement>()

const serverUrl = ref(store.settings.serverUrl)
const authMode = ref<'login' | 'register'>('login')
const username = ref('')
const displayName = ref('')
const password = ref('')
const role = ref<'member' | 'teacher'>('member')
const authBusy = ref(false)
const authError = ref('')
const syncBusy = ref(false)
const syncInfo = ref('')
const syncError = ref('')
const showGuide = ref(false)

const themeOptions: Record<Settings['theme'], string> = { light: '浅色', dark: '深色', system: '跟随系统' }
const themes = computed(() => Object.entries(themeOptions) as [Settings['theme'], string][])
const courseTemplates=ref((store.settings.courseTemplates||[]).map(c=>({...c})))
const purchaseForm = ref({ ...schoolDefaults, ...store.settings.purchaseForm })

watch(
  () => store.settings.studio,
  (value) => (studio.value = value),
)
watch(
  () => store.settings.school,
  (value) => (school.value = value),
)
watch(
  () => store.settings.serverUrl,
  (value) => (serverUrl.value = value),
)

async function apply(patch: Partial<Settings>, done = '设置已保存') {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await store.changeSettings(patch)
    store.message(done)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    busy.value = false
  }
}

async function saveTemplates() {
  if (busy.value) return
  const templates = courseTemplates.value.filter((c) => Object.values(c).some((v) => v.trim()))
  await apply({
    purchaseForm: { ...purchaseForm.value },
    courseTemplates: templates.map((c) => ({ ...c })),
  }, '申购模板已保存')
  if (!error.value) courseTemplates.value = templates
}

function saveIdentity() {
  const name = studio.value.trim()
  if (!name) {
    error.value = '工作室名称不能为空'
    return
  }
  void apply({ studio: name, school: school.value.trim() }, '学校与工作室信息已保存')
}

function pickLogo() {
  if (store.settings.demo) {
    store.message('退出演示后即可配置 Logo')
    return
  }
  logoError.value = ''
  fileInput.value?.click()
}

async function readLogo(file: File) {
  logoError.value = ''
  if (!file.type.startsWith('image/')) {
    logoError.value = '请选择 PNG、JPG、SVG 等图片文件'
    return
  }
  if (file.size > 4 * 1024 * 1024) {
    logoError.value = 'Logo 文件不能超过 4 MB'
    return
  }
  logoBusy.value = true
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error('读取 Logo 文件失败'))
      reader.readAsDataURL(file)
    })
    let output = dataUrl
    {
      const image = await new Promise<HTMLImageElement>((resolve, reject) => {
        const element = new Image()
        element.onload = () => resolve(element)
        element.onerror = () => reject(new Error('无法解析该图片文件'))
        element.src = dataUrl
      })
      const max = 512
      const scale = Math.min(1, max / Math.max(image.width, image.height))
      const width = Math.max(1, Math.round(image.width * scale))
      const height = Math.max(1, Math.round(image.height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('无法处理图片')
      context.drawImage(image, 0, 0, width, height)
      output = canvas.toDataURL('image/png')
    }
    if (output.length > 200_000) throw new Error('Logo 图片过大，请使用更小的图片')
    await apply({ logo: output }, 'Logo 已更新')
  } catch (cause) {
    logoError.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    logoBusy.value = false
    if (fileInput.value) fileInput.value.value = ''
  }
}

function removeLogo() {
  void apply({ logo: '' }, 'Logo 已移除')
}

async function submitAuth() {
  if (authBusy.value) return
  const url = serverUrl.value.trim()
  const name = username.value.trim()
  if (!url) {
    authError.value = '请输入共享服务地址'
    return
  }
  if (!name) {
    authError.value = '请输入账号名'
    return
  }
  if (authMode.value === 'register' && !displayName.value.trim()) {
    authError.value = '请输入显示名称'
    return
  }
  if (!password.value) {
    authError.value = '请输入密码'
    return
  }
  if (authMode.value === 'register' && password.value.length < 8) {
    authError.value = '密码至少 8 位，建议包含字母与数字'
    return
  }
  authBusy.value = true
  authError.value = ''
  syncInfo.value = ''
  syncError.value = ''
  try {
    if (authMode.value === 'login') {
      const user = await store.login(url, name, password.value)
      store.message(`已登录共享服务：${user.displayName}（${sharedRoleLabels[user.role] ?? user.role}）`)
    } else {
      const user = await store.register(url, {
        username: name,
        displayName: displayName.value.trim(),
        password: password.value,
        role: role.value,
      })
      store.message(`注册成功并已登录：${user.displayName}（${sharedRoleLabels[user.role] ?? user.role}）`)
    }
    password.value = ''
  } catch (cause) {
    authError.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    authBusy.value = false
  }
}

function logout() {
  store.logout()
  syncInfo.value = ''
  syncError.value = ''
  store.message('已退出共享服务，当前为本机模式（非多人协作）')
}

async function testSync() {
  if (!store.session || syncBusy.value) return
  syncBusy.value = true
  syncError.value = ''
  syncInfo.value = ''
  try {
    const result = await sharedApi.sync(store.session.baseUrl, store.session.token, null)
    syncInfo.value = `同步游标 ${result.cursor} · 自游标以来变更 ${result.changedIds.length} 个话题（账号权限内）`
  } catch (cause) {
    syncError.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    syncBusy.value = false
  }
}

async function toggleDemo(next: boolean) {
  if (next) {
    logout()
    await apply({ demo: true }, '已进入演示模式（示例数据）')
  } else {
    await apply({ demo: false }, '已返回本地工作区')
  }
}

const query = ref('')
const groups = [
  {
    label: '个人偏好',
    items: [
      {
        key: 'appearance',
        label: '外观与动效',
        icon: Monitor,
        words: '浅色 深色 跟随系统 主题 桌面样式 经典 轻透 动画',
      },
      { key: 'profile', label: '个人资料', icon: UserRound, words: '本机 申请人 部门 姓名' },
      { key: 'shortcuts', label: '快捷键', icon: Keyboard, words: '键盘 搜索 快捷操作' },
    ],
  },
  {
    label: '工作空间',
    items: [
      { key: 'identity', label: '工作室信息', icon: Building2, words: '学校 名称 logo 标志' },
      { key: 'excel', label: '申报与 Excel', icon: FileText, words: '模板 耗材 课程 老师 专业 实验室 申购清单 xlsx' },
      { key: 'shared', label: '账号与协作', icon: Users, words: '共享服务器 登录 注册 同步 成员 密码 连接' },
    ],
  },
  {
    label: '服务与集成',
    items: [
      {
        key: 'model',
        label: 'Studio AI',
        icon: Sparkles,
        words:
          '模型 供应商 任务分配 识别 视觉 商品 Token 额度 费用 预算 密钥 API Key DeepSeek Kimi MiniMax Gemini OpenAI 通义 智谱 Ollama',
      },
      { key: 'github', label: 'GitHub', icon: GitBranch, words: '连接 监测 仓库 token 服务' },
    ],
  },
  {
    label: '系统',
    items: [
      { key: 'data', label: '数据与高级', icon: Database, words: '演示模式 开发者 组件预览 SQLite 存储' },
      { key: 'about', label: '关于 Studio OS', icon: Info, words: '版本 开发团队' },
    ],
  },
]
const sections = groups.flatMap((g) => g.items)
const page = computed(
  () =>
    sections.find(
      (i) => i.key === (['pdf','#pdf'].includes(String(route.params.section || route.hash)) ? 'excel' : route.params.section || (route.query.model ? 'model' : route.hash.slice(1))),
    ) || sections[0],
)
const results = computed(() =>
  sections.filter((i) => (i.label + ' ' + i.words).toLowerCase().includes(query.value.trim().toLowerCase())),
)
function go(key: string) {
  query.value = ''
  void router.push('/settings/' + key)
}
watch(
  () => route.fullPath,
  () => {
    query.value = ''
  },
)
watch([page, query], () => {
  error.value = ''
  document.getElementById('main')?.scrollTo(0, 0)
})
useDirectory(() =>
  groups.map((g) => ({
    label: g.label,
    rows: g.items.map((i) => ({ ...i, active: page.value === i && !query.value, run: () => go(i.key) })),
  })),
)
const shortcuts = [
  ['切换工作模块', 'Alt + 1 – 6'],
  ['搜索工作区', 'Ctrl + K'],
  ['展开或收起目录', 'Ctrl + B'],
  ['呼出 Studio AI', 'Ctrl + J'],
  ['导入剪贴板商品', 'Ctrl + Shift + V'],
  ['申报撤销 / 重做', 'Ctrl + Z / Ctrl + Y'],
  ['关闭弹窗', 'Esc'],
]
</script>
<template>
  <div class="page preferences">
    <header class="page-header">
      <h1>{{ query ? '搜索设置' : page.label }}</h1>
      <label class="search-input"
        ><Search /><input
          type="search"
          placeholder="搜索设置"
          v-model="query"
          @keydown.esc="query = ''"
          @keydown.enter="results.length && go(results[0].key)"
      /></label>
    </header>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <div class="panel" v-if="query">
      <button v-for="i in results" :key="i.key" class="row settings-row" @click="go(i.key)">
        <component :is="i.icon" :size="16" /><b class="grow">{{ i.label }}</b
        ><ArrowRight :size="16" />
      </button>
      <p class="panel-body" v-if="!results.length">未找到相关设置</p>
    </div>
    <div v-else class="settings-column fade" :key="page.key">
      <div id="appearance" v-if="page.key === 'appearance'">
        <h2>界面主题</h2>
        <div class="swatches">
          <ThemePreview
            v-for="[key, label] in themes"
            :key="key"
            :mode="key"
            :label="label"
            :selected="store.settings.theme === key"
            :disabled="busy"
            @click="apply({ theme: key })"
          />
        </div>
        <h2>桌面与交互</h2>
        <section class="panel">
          <div class="settings-row">
            <span class="detail-label"
              ><b>桌面样式</b><small>经典使用实色分栏，轻透为导航区加入柔和底色</small></span
            >
            <div class="seg" aria-label="桌面样式">
              <button
                v-for="style in ['classic', 'airy'] as const"
                :key="style"
                :aria-pressed="store.settings.appearance === style"
                :disabled="busy"
                @click="apply({ appearance: style })"
              >
                {{ style === 'classic' ? '经典' : '轻透' }}
              </button>
            </div>
          </div>
          <label class="settings-row">
            <span class="detail-label"
              ><b>界面动画</b><small>控制页面、数值过渡，并遵循系统减少动态效果设置</small></span
            >
            <input
              :checked="store.settings.motion"
              :disabled="busy"
              type="checkbox"
              role="switch"
              @change="apply({ motion: ($event.target as HTMLInputElement).checked })"
            />
          </label>
        </section>
      </div>
      <form
        class="panel dialog-body form-grid"
        v-else-if="page.key === 'profile'"
        @submit.prevent="apply({ applicant: applicant.trim(), department: department.trim() })"
      >
        <label class="field"
          >本机申请人<input v-model="applicant" maxlength="50" placeholder="共享模式自动使用账号姓名"
        /></label>
        <label class="field"
          >所属部门<input v-model="department" maxlength="60" placeholder="学院或社团"
        /></label>

        <div class="row wide">
          <button class="button primary" :disabled="busy">保存资料</button
          ><small>仅用于本机申报，共享模式使用账号姓名。</small>
        </div>
      </form>
      <section class="panel" v-else-if="page.key === 'shortcuts'">
        <div v-for="[title, key] in shortcuts" :key="title" class="settings-row">
          <span>{{ title }}</span><kbd>{{ key }}</kbd>
        </div>
      </section>
      <section id="identity" v-else-if="page.key === 'identity'" class="panel">
        <form class="dialog-body form-grid" @submit.prevent="saveIdentity">
          <label class="field">
            学校名称
            <input v-model="school" maxlength="80" placeholder="例如：XX 大学 XX 学院" />
          </label>
          <label class="field">
            工作室名称
            <input v-model="studio" maxlength="80" required placeholder="例如：创客工作室" />
          </label>
          <div class="field wide">
            <span class="field-label">Logo</span>
            <div class="logo-row">
              <div class="logo-preview">
                <img v-if="store.settings.logo" :src="store.settings.logo" alt="当前 Logo 预览" />
                <ImageUp v-else :size="20" />
              </div>
              <div class="detail-label grow">
                <b>{{ store.settings.logo ? '已配置 Logo' : '尚未配置 Logo' }}</b>
                <small>支持 PNG / JPG / SVG。学院 Excel 模板不使用 Logo。</small>
              </div>
              <input
                ref="fileInput"
                type="file"
                accept="image/png,image/jpeg,image/svg+xml,image/webp"
                hidden
                @change="
                  ($event.target as HTMLInputElement).files?.[0] &&
                  readLogo(($event.target as HTMLInputElement).files![0])
                "
              />
              <button type="button" class="button" :disabled="logoBusy || busy" @click="pickLogo">
                <ImageUp />{{ logoBusy ? '处理中…' : store.settings.logo ? '更换 Logo' : '上传 Logo' }}
              </button>
              <button
                v-if="store.settings.logo"
                type="button"
                class="button danger"
                :disabled="busy"
                @click="removeLogo"
              >
                <Trash2 />移除
              </button>
            </div>
            <p v-if="logoError" class="error" role="alert">{{ logoError }}</p>
          </div>
          <div class="wide row">
            <button class="button primary" :disabled="busy">保存学校与工作室信息</button>
            <span class="small muted">申购表头可在「申报与 Excel」中设置。</span>
          </div>
        </form>
      </section>
      <form v-else-if="page.key === 'excel'" class="panel dialog-body form-grid"
        @submit.prevent="saveTemplates">
        <div class="wide">
          <h2>学院耗材申购清单</h2>
          <small>附件 2 · Excel 工作簿 · 每项三行 · A4 横向</small>
        </div>
        <SchoolFields :form="purchaseForm" :presets="courseTemplates" />
        <small class="wide">每行可只填一项。保存后，申购时各字段可独立多选。专业不写入 Excel，其他多选值在同一格用顿号分隔。</small>
        <div class="wide row">
          <button class="button primary" :disabled="busy || !purchaseForm.heading.trim()">保存申购模板</button>
        </div>
      </form>
      <section v-else-if="page.key === 'shared'" id="shared" class="panel">
        <div class="panel-head">
          <div>
            <h2 class="row"><Users :size="16" />共享服务登录</h2>
            <small>登录后可邀请同学共同编辑申报。</small>
          </div>
          <span class="tag" :class="store.session ? 'good' : 'warn'">
            {{ store.session ? '已连接共享服务' : '本机模式' }}
          </span>
        </div>

        <div v-if="store.session" class="settings-row shared-account">
          <div class="row">
            <span class="avatar">{{ store.session.user.displayName.slice(0, 1) }}</span>
            <span class="detail-label">
              <b>{{ store.session.user.displayName }}（{{ store.session.user.username }}）</b>
              <small
                >{{ sharedRoleLabels[store.session.user.role] ?? store.session.user.role }} ·
                {{ store.session.baseUrl }}</small
              >
            </span>
          </div>
          <div class="row wrap">
            <button class="button" :disabled="syncBusy" @click="testSync"><RefreshCw />测试同步</button>
            <button class="button" @click="logout"><LogOut />退出登录</button>
          </div>
        </div>
        <div v-if="store.session" class="panel-body shared-auth-status">
          <p class="small muted">
            登录凭据仅保存在本次应用运行内存中，关闭应用后需重新登录；账号权限、邀请、评论、申报与通知均由共享服务校验和记录。
          </p>
          <p v-if="syncInfo" class="tag good sync-info">{{ syncInfo }}</p>
          <p v-if="syncError" class="error" role="alert">{{ syncError }}</p>
        </div>

        <form v-else class="dialog-body auth-form" @submit.prevent="submitAuth">
          <div class="auth-grid">
            <label class="field wide">
              共享服务地址
              <input
                v-model.trim="serverUrl"
                placeholder="例如 http://127.0.0.1:8765 或 https://studio.example"
                autocomplete="url"
              />
              <small>本机地址可使用 HTTP；远程部署需 HTTPS。服务端程序位于仓库 server/ 目录。</small>
            </label>
          </div>
          <div class="seg" aria-label="登录或注册">
            <button type="button" :aria-pressed="authMode === 'login'" @click="authMode = 'login'">
              <LogIn :size="14" />登录
            </button>
            <button type="button" :aria-pressed="authMode === 'register'" @click="authMode = 'register'">
              <UserPlus :size="14" />注册账号
            </button>
          </div>
          <div class="auth-grid">
            <label class="field">
              账号名
              <input
                v-model.trim="username"
                maxlength="40"
                autocomplete="username"
                placeholder="字母、数字、下划线"
                required
              />
            </label>
            <label v-if="authMode === 'register'" class="field">
              显示名称
              <input
                v-model.trim="displayName"
                maxlength="40"
                autocomplete="name"
                placeholder="真实姓名或昵称"
                required
              />
            </label>
            <label class="field">
              密码
              <input
                v-model="password"
                type="password"
                maxlength="128"
                :autocomplete="authMode === 'login' ? 'current-password' : 'new-password'"
                placeholder="至少 8 位"
                required
              />
            </label>
            <label v-if="authMode === 'register'" class="field">
              角色
              <select v-model="role">
                <option value="member">普通成员（可发起话题、邀请协作者、验收）</option>
                <option value="teacher">老师（旧版记录）</option>
              </select>
            </label>
          </div>
          <p v-if="authError" class="error" role="alert">{{ authError }}</p>
          <div class="row wrap">
            <button class="button primary" :disabled="authBusy">
              <Cloud />
              {{ authBusy ? '正在连接…' : authMode === 'login' ? '登录共享服务' : '注册并登录' }}
            </button>
            <button type="button" class="text-button" @click="showGuide = true">
              <FileText />如何部署共享服务
            </button>
            <span class="small muted grow">
              密码不会保存；登录后所有协作与申报操作都经过服务端权限校验。
            </span>
          </div>
        </form>
      </section>

      <template v-else-if="page.key === 'model'">
        <ModelSettings v-if="!store.settings.demo" />
        <p v-else>请先退出演示模式，再管理模型。</p>
      </template>
      <section class="panel" v-else-if="page.key === 'github'">
        <RouterLink :to="{ name: 'github' }" class="settings-row">
          <span class="detail-label"
            ><b>GitHub 连接</b><small>Token 保存在 Windows 凭据管理器，不写入数据库或日志</small></span
          >
          <ArrowRight :size="15" />
        </RouterLink>

        <div
          class="settings-row"
          v-for="c in store.connections.filter((c) => c.kind === 'github')"
          :key="c.id"
        >
          <b>{{ c.name }}</b><RouterLink class="text-button" to="/github">前往开发中心</RouterLink>
        </div>
      </section>
      <template v-else-if="page.key === 'data'">
        <section class="panel">
          <label class="settings-row">
            <span class="detail-label"
              ><b>演示模式</b
              ><small>使用示例资产与示例话题预览界面；不写入真实数据，不代表多人协作</small></span
            >
            <input
              :checked="store.settings.demo"
              :disabled="busy"
              type="checkbox"
              role="switch"
              @change="toggleDemo(($event.target as HTMLInputElement).checked)"
            />
          </label>
          <div class="settings-row">
            <span class="detail-label"
              ><b>本机数据</b
              ><small>SQLite 保存在应用数据目录，与安装目录分离；升级保留既有资产与记录</small></span
            >
            <span class="tag">SQLite · 迁移 v3</span>
          </div>
          <div class="settings-row">
            <span class="detail-label"
              ><b>本机模式说明</b
              ><small>未登录共享服务时，采购话题仅保存在本机，角色切换只用于演练</small></span
            >
            <span class="tag">{{ store.session ? '已登录' : '非多人协作' }}</span>
          </div>
          <div class="settings-row">
            <span class="detail-label"
              ><b>共享服务数据</b
              ><small>账号、话题、申报历史、评论与通知保存在服务端 SQLite，客户端按权限访问</small></span
            >
            <span class="tag">FastAPI</span>
          </div>
        </section>
        <details class="panel">
          <summary class="panel-body">开发者工具</summary>
          <RouterLink class="settings-row" to="/preview"
            ><span class="row"><PanelsTopLeft :size="16" />组件预览</span><ArrowRight :size="16"
          /></RouterLink>
        </details>
      </template>
      <AboutStudio v-else />
    </div>
    <Dialog v-if="showGuide" title="部署共享协作服务" wide @close="showGuide = false">
      <div class="dialog-body guide-body">
        <p>
          共享服务位于仓库 <code>server/</code> 目录，使用 FastAPI 与
          SQLite，提供真实的账号认证、角色权限验证、话题状态机、通知与同步接口。
        </p>
        <pre><code>cd server
python -m venv .venv
. .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8765</code></pre>
        <p class="small muted">
          首次启动会自动创建 SQLite 数据库。生产部署请置于 HTTPS
          反向代理之后，并配置强口令；界面只保存服务地址，登录 Token 仅驻留内存。
        </p>
        <p class="small muted">录入物资与报价，选择老师和课程，导出 Excel 交给老师。</p>
      </div>
      <footer class="dialog-actions">
        <button class="button primary" @click="showGuide = false">知道了</button>
      </footer>
    </Dialog>
  </div>
</template>

<style scoped>
.preferences {
  max-width: 944px;
  gap: 28px;
  padding-block: 12px 32px;
}
.preferences .settings-row {
  padding: 16px 20px;
}
.preferences button.settings-row {
  background: none;
  color: inherit;
  border: 0;
  border-bottom: 1px solid var(--line);
  width: 100%;
  text-align: left;
}
.preferences button.settings-row:hover {
  background: var(--subtle);
}
.preferences .search-input {
  width: min(225px, 44%);
}
.search-input:focus-within {
  outline: 2px solid var(--accent);
}
.swatches {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  margin: 12px -2px 32px;
}
#appearance .panel {
  margin-top: 12px;
}
.fade {
  animation: surface-in var(--sheet) var(--ease);
}
#shared {
  max-width: 720px;
}
summary {
  cursor: pointer;
}
.preferences .dialog-body {
  padding: 20px;
  gap: 18px;
}
@media (max-width: 920px) {
  .preferences {
    gap: 20px;
    padding-top: 0;
  }
  .swatches {
    gap: 10px;
  }
  .preferences .settings-row {
    padding: 12px;
  }
}
</style>
