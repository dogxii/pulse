<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { Copy, Heart, MessageCircle, Pencil, Trash2 } from 'lucide-vue-next'
import type { Post } from '../../types'
import { useAuthStore } from '../../stores/auth'
import MarkdownRenderer from '../MarkdownRenderer.vue'
import Avatar from './Avatar.vue'
import { dayKey, dayText, mediaImage, stamp } from './media'

const props = defineProps<{
  post: Post
  now: number
  first: boolean
  liking: boolean
}>()
const emit = defineEmits<{
  author: []
  pick: [date: string]
  enlarge: [index: number]
  like: []
  discuss: []
  edit: []
  remove: []
  notify: [message: string]
}>()
const auth = useAuthStore()
const name = computed(() => props.post.user?.username || '已注销用户')
const day = computed(() => dayKey(new Date(props.post.created_at)))
const images = computed(() => props.post.images?.map(mediaImage) || [])
const liked = computed(() => !!auth.userId && props.post.likes.includes(auth.userId))
const likeLabel = computed(() => {
  const action = liked.value ? '取消喜欢' : '喜欢'
  const count = props.post.likes.length
  return count ? action + '，' + count + ' 人喜欢' : action
})
const long = computed(
  () => props.post.content.length > 350 || props.post.content.split('\n').length > 7
)
const expanded = ref(false)
const content = ref<HTMLElement>()
const toggle = ref<HTMLButtonElement>()
async function expand() {
  expanded.value = !expanded.value
  await nextTick()
  toggle.value?.scrollIntoView({ block: 'nearest' })
}
async function copy() {
  try {
    await navigator.clipboard.writeText(props.post.content)
    emit('notify', '已复制正文')
  } catch {
    expanded.value = true
    await nextTick()
    if (!content.value) return
    const range = document.createRange()
    range.selectNodeContents(content.value)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    emit('notify', '已选中正文，请手动复制')
  }
}
</script>

<template>
  <article
    class="post"
    :data-id="post.id"
    tabindex="-1"
    :aria-label="name + ' ' + dayText(day) + ' 的动态'"
  >
    <header>
      <button class="author" :title="'查看 ' + name + ' 的动态'" @click="emit('author')">
        <Avatar :src="post.user?.avatar_url" /><strong>{{ name }}</strong>
      </button>
      <button class="when" :title="dayText(day) + '，查看当天的动态'" @click="emit('pick', day)">
        <time :datetime="post.created_at">{{ stamp(post.created_at, now) }}</time>
      </button>
    </header>
    <div
      v-if="post.content"
      ref="content"
      class="rich"
      :class="{ cut: long && !expanded }"
      :inert="long && !expanded"
    >
      <MarkdownRenderer :content="post.content" />
    </div>
    <button v-if="long" ref="toggle" class="expand" :aria-expanded="expanded" @click="expand">
      {{ expanded ? '收起' : '展开全文' }}
    </button>
    <div v-if="images.length" class="gallery">
      <button
        v-for="(item, i) in images"
        :key="i"
        :aria-label="'查看大图，' + (item.alt || '图片 ' + (i + 1))"
        @click="emit('enlarge', i)"
      >
        <img
          :src="item.url"
          :loading="first ? 'eager' : 'lazy'"
          :alt="item.alt || '动态图片 ' + (i + 1)"
        />
      </button>
    </div>
    <footer>
      <button
        :aria-pressed="liked"
        :disabled="liking"
        :aria-label="likeLabel"
        class="heart"
        @click="emit('like')"
      >
        <i><Heart :fill="liked ? 'currentColor' : 'none'" /></i
        ><span v-if="post.likes.length">{{ post.likes.length }}</span>
      </button>
      <button
        class="comment"
        :aria-label="post.comments_count ? '回应，' + post.comments_count + ' 条' : '回应'"
        aria-haspopup="dialog"
        @click="emit('discuss')"
      >
        <i><MessageCircle /></i><span v-if="post.comments_count">{{ post.comments_count }}</span>
      </button>
      <button v-if="post.content" class="copy" aria-label="复制正文" title="复制正文" @click="copy">
        <i><Copy /></i>
      </button>
      <button
        v-if="auth.isOwner(post.user_id)"
        class="edit"
        aria-label="编辑动态"
        title="编辑动态"
        @click="emit('edit')"
      >
        <i><Pencil /></i>
      </button>
      <button
        v-if="auth.canModify(post.user_id)"
        class="remove"
        aria-label="删除动态"
        title="删除动态"
        @click="emit('remove')"
      >
        <i><Trash2 /></i>
      </button>
    </footer>
  </article>
</template>
