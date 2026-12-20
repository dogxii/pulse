<script setup lang="ts">
import {
  computed,
  nextTick,
  onActivated,
  onDeactivated,
  onMounted,
  onUnmounted,
  ref,
  watch,
} from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import {
  ArrowUp,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Heart,
  House,
  Image as Photo,
  Images,
  Moon,
  Pencil,
  RefreshCw,
  Search,
  Sun,
  UserRound,
  X,
} from 'lucide-vue-next'
import { useAuthStore } from '../stores/auth'
import { usePostsStore } from '../stores/posts'
import { useDarkMode } from '../composables/useDarkMode'
import { sessionCheck } from '../services/api'
import type { Post, User } from '../types'
import Avatar from '../components/feed/Avatar.vue'
import FeedEntry from '../components/feed/FeedEntry.vue'
import FeedCalendar from '../components/feed/FeedCalendar.vue'
import Composer from '../components/feed/Composer.vue'
import Discussion from '../components/feed/Discussion.vue'
import PhotoViewer from '../components/feed/PhotoViewer.vue'
import { dayKey, dayText, mediaImage } from '../components/feed/media'
import '../components/feed/feed.css'

const tabs = [
  { id: 'all', name: '动态', title: '最新动态', icon: House },
  { id: 'image', name: '图片', title: '图片', icon: Images },
  { id: 'liked', name: '喜欢', title: '我喜欢的', icon: Heart },
  { id: 'mine', name: '我的', title: '我的动态', icon: UserRound },
] as const
type Tab = (typeof tabs)[number]['id']
const auth = useAuthStore()
const feed = usePostsStore()
const router = useRouter()
const { isDark, setTheme } = useDarkMode()
const dark = ref(isDark())
const preference = window.matchMedia('(prefers-color-scheme: dark)')
const view = ref<Tab>('all')
const author = ref<User>()
const day = ref('')
const now = ref(Date.now())
const query = ref('')
const searching = ref(false)
const searchInput = ref<HTMLInputElement>()
const searchButton = ref<HTMLButtonElement>()
const panel = ref<HTMLElement>()
const calendar = ref<InstanceType<typeof FeedCalendar>>()
const composer = ref<InstanceType<typeof Composer>>()
const discussion = ref<InstanceType<typeof Discussion>>()
const viewer = ref<InstanceType<typeof PhotoViewer>>()
const erase = ref<HTMLDialogElement>()
const selected = ref<Post>()
const pending = ref('')
const deleting = ref(false)
const message = ref('')
const reveal = ref('')
const recent = ref('')
const draft = ref('')
const liking = ref(new Set<string>())
let clock: number | undefined
let noticeTimer: number | undefined
let eraseTimer: number | undefined
let session: () => boolean = () => false

const title = computed(() =>
  author.value ? author.value.username + ' 的动态' : tabs.find(t => t.id === view.value)?.title
)
const busy = computed(() => feed.isLoading || feed.isLoadingMore)
const source = computed(() => feed.posts.filter(p => p.id !== pending.value))
const members = computed(() => {
  const authors = new Map<string, { user: User; count: number }>()
  for (const post of source.value) {
    if (!post.user) continue
    const member = authors.get(post.user_id) ?? { user: post.user, count: 0 }
    member.count++
    authors.set(post.user_id, member)
  }
  return [...authors.values()].sort((a, b) => b.count - a.count).slice(0, 5)
})
const scope = computed(() => {
  const keywords = query.value.toLowerCase().trim().split(/\s+/).filter(Boolean)
  return source.value.filter(p => {
    if (author.value && p.user_id !== author.value.id) return false
    if (view.value === 'mine' && !auth.isOwner(p.user_id)) return false
    if (view.value === 'image' && !p.images?.length) return false
    if (view.value === 'liked' && (!auth.userId || !p.likes.includes(auth.userId))) return false
    if (!keywords.length) return true
    const text = [
      p.user?.username,
      p.content,
      ...(p.images || []).map(path => mediaImage(path).alt),
    ]
      .join(' ')
      .toLowerCase()
    return keywords.every(word => text.includes(word))
  })
})
const postDay = (post: Post) => dayKey(new Date(post.created_at))
const activity = computed(() => {
  const counts = new Map<string, number>()
  for (const post of scope.value) {
    const key = postDay(post)
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return counts
})
const dates = computed(() => [...activity.value.keys()].sort())
const before = computed(() => dates.value.filter(key => key < day.value).pop())
const after = computed(() => dates.value.find(key => key > day.value))
const shown = computed(() =>
  day.value ? scope.value.filter(p => postDay(p) === day.value) : scope.value
)
const blank = computed(() => {
  if (query.value.trim()) return '没有找到相关动态'
  if (day.value) return '当天没有动态'
  if (view.value === 'image') return '还没有图片动态'
  if (view.value === 'liked') return '还没有喜欢的动态'
  if (author.value || view.value === 'mine') return '还没有发布动态'
  return '还没有动态'
})
const filtered = computed(
  () => !!(query.value || author.value || day.value || view.value !== 'all')
)

function notify(text: string, id = '') {
  window.clearTimeout(noticeTimer)
  message.value = text
  reveal.value = id
  noticeTimer = window.setTimeout(
    () => {
      message.value = ''
      reveal.value = ''
    },
    id ? 7000 : 3000
  )
}
function changeTheme() {
  dark.value = !isDark()
  setTheme(dark.value ? 'dark' : 'light')
}
function top() {
  window.scrollTo({ top: 0, behavior: 'instant' })
}
function signOut() {
  if (draft.value && !window.confirm('退出后会清除本页的草稿，继续吗？')) return
  auth.logout()
}
function signedIn() {
  if (!auth.isInitialized) return false
  if (!auth.userId || !session()) {
    void router.push('/login')
    return false
  }
  return true
}
function select(tab: Tab, person?: User) {
  if ((tab === 'mine' || tab === 'liked') && !signedIn()) return
  view.value = tab
  author.value = person
  day.value = query.value = ''
  searching.value = false
  top()
}
function pick(key = '') {
  day.value = key
  top()
}
async function search(open: boolean) {
  searching.value = open
  if (!open) query.value = ''
  await nextTick()
  if (open) {
    top()
    searchInput.value?.focus()
  } else searchButton.value?.focus({ preventScroll: true })
}
function write(post?: Post, attach = false) {
  if (signedIn()) void composer.value?.open(post, attach)
}
function photo(post: Post, index: number) {
  if (view.value !== 'image') return viewer.value?.open(post.images || [], index)
  const start = shown.value.findIndex(p => p.id === post.id)
  const offset = shown.value.slice(0, start).reduce((n, p) => n + (p.images?.length ?? 0), 0)
  void viewer.value?.open(
    shown.value.flatMap(p => p.images || []),
    offset + index
  )
}
async function like(post: Post, index: number) {
  if (liking.value.has(post.id) || !signedIn() || !auth.userId) return
  liking.value.add(post.id)
  try {
    await feed.toggleLike(post.id, auth.userId)
    if (view.value === 'liked' && !shown.value.includes(post)) {
      await nextTick()
      const hearts = panel.value?.querySelectorAll<HTMLButtonElement>('.heart')
      const target =
        hearts?.[Math.min(index, hearts.length - 1)] || document.getElementById('reset')
      target?.focus({ preventScroll: true })
    }
  } catch (cause) {
    notify(cause instanceof Error ? cause.message : '喜欢状态未更新。')
  } finally {
    liking.value.delete(post.id)
  }
}
function updateCount(delta: number) {
  if (auth.currentUser)
    auth.updateUserLocally({ post_count: Math.max(0, auth.currentUser.post_count + delta) })
}
async function focusEntry(id: string) {
  recent.value = ''
  await nextTick()
  recent.value = id
  const item = panel.value?.querySelector<HTMLElement>('[data-id="' + CSS.escape(id) + '"]')
  item?.focus({ preventScroll: true })
  item?.scrollIntoView({ block: 'nearest' })
}
function saved(post: Post, created: boolean) {
  if (created) {
    feed.addPost(post)
    updateCount(1)
  } else feed.updatePost(post)
  const visible = shown.value.some(p => p.id === post.id)
  notify(created ? '已发布' : '已保存', visible ? '' : post.id)
  if (visible) void focusEntry(post.id)
}
function showNew() {
  const id = reveal.value
  select('all')
  message.value = ''
  void focusEntry(id)
}
function confirmErase(post: Post) {
  if (!signedIn()) return
  if (pending.value) return notify('上一条动态正在删除，请稍候。')
  selected.value = post
  erase.value?.showModal()
}
function undo() {
  if (deleting.value) return
  window.clearTimeout(eraseTimer)
  const id = pending.value
  pending.value = ''
  if (id) void focusEntry(id)
}
function scheduleErase() {
  const post = selected.value
  if (!post || pending.value || !signedIn()) return
  erase.value?.close()
  pending.value = post.id
  const check = session
  eraseTimer = window.setTimeout(async () => {
    deleting.value = true
    try {
      if (!check()) throw new Error('登录状态已变更，未删除动态。')
      await feed.deletePost(post.id)
      if (auth.isOwner(post.user_id) && check()) updateCount(-1)
      notify('已删除动态')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : '删除失败，请重试。')
    } finally {
      deleting.value = false
      pending.value = ''
    }
  }, 5000)
}
function shortcut(event: KeyboardEvent) {
  if (
    event.isComposing ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.defaultPrevented ||
    document.querySelector('dialog[open], .fixed.z-9999') ||
    (event.target as Element)?.closest('input, textarea, [contenteditable=true]')
  )
    return
  if (event.key === '/') {
    event.preventDefault()
    void search(true)
  } else if (event.key.toLowerCase() === 'n' && !event.repeat) {
    event.preventDefault()
    write()
  } else if (event.key === 'Escape' && searching.value) void search(false)
}
function tick() {
  now.value = Date.now()
  dark.value = isDark()
}
function stop() {
  window.clearInterval(clock)
  window.removeEventListener('keydown', shortcut)
  preference.removeEventListener('change', tick)
  document.removeEventListener('visibilitychange', tick)
}
watch(
  () => auth.userId,
  () => {
    session = sessionCheck()
    if (view.value === 'mine' || view.value === 'liked') select('all')
  }
)
onMounted(async () => {
  if (!feed.isCacheValid) void feed.fetchPosts()
  await auth.initialize()
  session = sessionCheck()
})
onActivated(() => {
  tick()
  clock = window.setInterval(tick, 60000)
  window.addEventListener('keydown', shortcut)
  preference.addEventListener('change', tick)
  document.addEventListener('visibilitychange', tick)
})
onDeactivated(stop)
onUnmounted(() => {
  stop()
  window.clearTimeout(noticeTimer)
  window.clearTimeout(eraseTimer)
})
</script>

<template>
  <div class="pulse-home">
    <a id="skip" href="#feed">跳到动态</a>
    <div class="frame">
      <aside class="rail">
        <header class="brand">
          <a href="/" aria-label="Pulse 首页" @click.prevent="select('all')">
            <img src="/favicon.svg" width="37" height="37" alt="" />Pulse
          </a>
        </header>
        <nav aria-label="浏览动态">
          <button
            v-for="tab in tabs"
            :key="tab.id"
            :data-view="tab.id"
            :aria-pressed="view === tab.id"
            @click="select(tab.id)"
          >
            <i><component :is="tab.icon" /></i><span>{{ tab.name }}</span>
          </button>
          <button
            id="write"
            title="写一条  N"
            aria-keyshortcuts="N"
            class="button"
            :class="{ hasDraft: draft }"
            :disabled="!auth.isInitialized"
            :aria-haspopup="auth.isLoggedIn ? 'dialog' : undefined"
            @click="write()"
          >
            <i><Pencil /></i><span>{{ draft ? '继续写' : '写一条' }}</span>
          </button>
        </nav>
        <div class="bio">
          <Avatar :src="auth.currentUser?.avatar_url" />
          <div>
            <RouterLink :to="auth.username ? '/u/' + auth.username : '/login'">
              <b>{{ auth.username || '登录' }}</b>
              <p id="mode">{{ auth.username ? '个人主页' : '使用 GitHub' }}</p>
            </RouterLink>
          </div>
          <button
            id="modeButton"
            :aria-label="dark ? '切换到浅色' : '切换到深色'"
            class="icon"
            @click="changeTheme"
          >
            <i><Sun v-if="dark" /><Moon v-else /></i>
          </button>
        </div>
      </aside>
      <main class="journal">
        <header class="toolbar">
          <h1 id="heading" tabindex="-1">{{ title }}</h1>
          <div class="actions">
            <button
              id="refresh"
              :disabled="busy"
              title="刷新动态"
              aria-label="刷新动态"
              @click="feed.refresh()"
            >
              <span>{{ busy ? '加载中' : '刷新' }}</span
              ><i><RefreshCw /></i>
            </button>
            <button
              id="chartButton"
              class="icon"
              aria-label="按日期查看动态"
              aria-haspopup="dialog"
              @click="calendar?.open()"
            >
              <i><CalendarDays /></i>
            </button>
          </div>
        </header>
        <div :hidden="!searching" id="searchbox">
          <i><Search /></i>
          <input
            type="search"
            ref="searchInput"
            v-model="query"
            id="query"
            placeholder="搜索动态、作者和图片说明…"
            aria-label="搜索动态、作者和图片说明"
            @keydown.esc.prevent="search(false)"
          />
          <button id="endSearch" aria-label="关闭搜索" class="icon" @click="search(false)">
            <i><X /></i>
          </button>
        </div>
        <div v-if="day" id="dateFilter">
          <button
            class="icon"
            id="earlier"
            :disabled="!before"
            aria-label="上一个有动态的日期"
            @click="pick(before)"
          >
            <i><ChevronLeft /></i>
          </button>
          <button
            id="dayLabel"
            aria-label="换一个日期"
            aria-haspopup="dialog"
            @click="calendar?.open()"
          >
            <span>{{ dayText(day) }}</span
            ><i><ChevronDown /></i>
          </button>
          <button
            class="icon"
            id="later"
            :disabled="!after"
            aria-label="下一个有动态的日期"
            @click="pick(after)"
          >
            <i><ChevronRight /></i>
          </button>
          <button class="icon" id="noDay" aria-label="清除日期" @click="pick()">
            全部日期<i><X /></i>
          </button>
        </div>
        <div class="account-row" :hidden="!author && view !== 'mine'">
          <button id="showAll" :hidden="!author" @click="select('all')">
            <i><ChevronLeft /></i>所有作者
          </button>
          <RouterLink
            v-if="author || auth.username"
            :to="'/u/' + (author?.username || auth.username)"
            >个人主页</RouterLink
          >
          <template v-if="view === 'mine'">
            <RouterLink to="/new">完整编辑器</RouterLink>
            <RouterLink v-if="auth.isAdmin" to="/admin">管理</RouterLink>
            <button @click="signOut">退出登录</button>
          </template>
        </div>
        <p v-if="auth.error" class="error" role="alert">{{ auth.error }}</p>
        <p v-if="feed.error" id="problem" role="alert">
          {{ feed.error }}
          <button
            class="inline"
            :disabled="busy"
            @click="feed.failedAppend ? feed.loadMore() : feed.refresh()"
          >
            重试
          </button>
        </p>
        <div class="stream">
          <div v-if="!author && !day && !query && ['all', 'mine'].includes(view)" id="prompt">
            <Avatar :src="auth.currentUser?.avatar_url" />
            <button id="quick" :class="{ draft }" :disabled="!auth.isInitialized" @click="write()">
              {{ draft || (auth.isLoggedIn ? '有什么新鲜事？' : '登录后分享新动态') }}
            </button>
            <button
              id="quickPhoto"
              class="icon"
              aria-label="发图片"
              title="发图片"
              :disabled="!auth.isInitialized"
              @click="write(undefined, true)"
            >
              <i><Photo /></i>
            </button>
          </div>
          <div
            id="feed"
            ref="panel"
            :class="{ photos: view === 'image' && shown.length }"
            aria-label="动态时间线"
            role="feed"
            :aria-busy="busy"
            tabindex="-1"
          >
            <FeedEntry
              v-for="(post, i) in shown"
              :key="post.id"
              :post="post"
              :now="now"
              :first="i === 0"
              :aria-posinset="i + 1"
              :aria-setsize="feed.hasMore ? -1 : shown.length"
              :class="{ committed: recent === post.id }"
              :liking="liking.has(post.id)"
              @author="select('all', post.user)"
              @pick="pick"
              @like="like(post, i)"
              @enlarge="photo(post, $event)"
              @discuss="discussion?.open(post)"
              @notify="notify"
              @edit="write(post)"
              @remove="confirmErase(post)"
            />
          </div>
          <div v-if="!shown.length && !feed.error" id="nothing" role="status">
            <h2>{{ busy ? '正在加载动态…' : blank }}</h2>
            <button v-if="filtered && !busy" id="reset" @click="select('all')">查看全部动态</button>
          </div>
          <button
            v-if="feed.hasMore && !feed.error"
            id="more"
            :disabled="busy"
            @click="feed.loadMore()"
          >
            {{ feed.isLoadingMore ? '加载中…' : filtered ? '继续查找更早的动态' : '加载更多' }}
          </button>
          <button v-if="shown.length >= 5" id="top" @click="top">
            <i><ArrowUp /></i>回到开头
          </button>
        </div>
      </main>
      <aside class="aside" aria-label="查找动态">
        <button
          id="searchToggle"
          ref="searchButton"
          aria-keyshortcuts="/"
          aria-label="搜索动态"
          :aria-expanded="searching"
          aria-controls="searchbox"
          title="搜索  /"
          @click="search(!searching)"
        >
          <i><Search /></i><span>搜索动态</span><kbd aria-hidden="true">/</kbd>
        </button>
        <FeedCalendar
          ref="calendar"
          :activity="activity"
          :day="day"
          :today="dayKey(new Date(now))"
          :partial="feed.hasMore"
          @pick="pick"
        />
        <section v-if="members.length" id="members">
          <h2>活跃成员</h2>
          <div id="people">
            <button
              v-for="item in members"
              :key="item.user.id"
              class="person"
              :aria-pressed="item.user.id === author?.id"
              @click="select('all', author?.id === item.user.id ? undefined : item.user)"
            >
              <Avatar :src="item.user.avatar_url" /><b>{{ item.user.username }}</b
              ><span class="volume">{{ item.count }} 条</span>
            </button>
          </div>
        </section>
      </aside>
    </div>
    <Composer ref="composer" :user="auth.currentUser" @draft="draft = $event" @saved="saved" />
    <Discussion ref="discussion" :now="now" />
    <PhotoViewer ref="viewer" />
    <dialog ref="erase" id="erase" aria-labelledby="eraseTitle">
      <header>
        <h2 id="eraseTitle">删除这条动态？</h2>
        <button class="icon" aria-label="关闭" @click="erase?.close()">
          <i><X /></i>
        </button>
      </header>
      <p id="excerpt">{{ selected?.content.slice(0, 140) || '图片动态' }}</p>
      <footer>
        <button autofocus @click="erase?.close()">取消</button>
        <button id="confirm" class="button warning" @click="scheduleErase">删除</button>
      </footer>
    </dialog>
    <div id="status" role="status" :hidden="!pending && !message">
      <template v-if="pending">
        <span>{{ deleting ? '正在删除…' : '即将删除动态' }}</span
        ><button v-if="!deleting" id="undo" @click="undo">撤销</button>
      </template>
      <template v-else>
        <span>{{ message }}</span
        ><button v-if="reveal" @click="showNew">查看</button>
      </template>
    </div>
  </div>
</template>
