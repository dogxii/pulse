<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { X } from 'lucide-vue-next'
import { RouterLink } from 'vue-router'
import { comments, sessionCheck } from '../../services/api'
import { useAuthStore } from '../../stores/auth'
import { usePostsStore } from '../../stores/posts'
import type { Comment, Post } from '../../types'
import { stamp } from './media'

defineProps<{ now: number }>()
const auth = useAuthStore()
const feed = usePostsStore()
const dialog = ref<HTMLDialogElement>()
const list = ref<HTMLElement>()
const target = ref<Post>()
const replies = ref<Comment[]>([])
const inputs = ref<Record<string, string>>({})
const busy = ref(false)
const loading = ref(false)
const ready = ref(false)
const error = ref('')
let check: () => boolean
let version = 0
watch(
  () => auth.userId,
  () => {
    dialog.value?.close()
    inputs.value = {}
    version++
    busy.value = false
  }
)
async function load(post: Post) {
  const attempt = ++version
  loading.value = true
  ready.value = false
  error.value = ''
  replies.value = []
  try {
    const items = await comments.list(post.id)
    if (version !== attempt) return
    replies.value = items
    feed.updateCommentsCount(post.id, items.length)
    ready.value = true
  } catch (cause) {
    if (version === attempt)
      error.value = cause instanceof Error ? cause.message : '暂时无法读取回应。'
  } finally {
    if (version === attempt) loading.value = false
  }
}
async function open(post: Post) {
  if (busy.value) return
  target.value = post
  check = sessionCheck()
  void load(post)
  await nextTick()
  dialog.value?.showModal()
}
defineExpose({ open })
async function submit(remove?: Comment) {
  const post = target.value
  if (busy.value || !ready.value || !post || !auth.userId) return
  const text = inputs.value[post.id]?.trim()
  if (!remove && !text) return
  if (remove && !window.confirm('删除这条回应？')) return
  if (!check()) {
    error.value = '登录状态已变更，请重新登录。'
    return
  }
  error.value = ''
  busy.value = true
  const attempt = version
  try {
    if (remove) {
      await comments.delete(post.id, remove.id)
      if (version !== attempt) return
      replies.value = replies.value.filter(c => c.id !== remove.id)
    } else {
      const reply = await comments.create(post.id, text!)
      if (version !== attempt) return
      replies.value.unshift(reply)
      inputs.value[post.id] = ''
      if (list.value) list.value.scrollTop = 0
    }
    feed.updateCommentsCount(post.id, replies.value.length)
  } catch (cause) {
    if (version === attempt)
      error.value = cause instanceof Error ? cause.message : '操作未完成，请重试。'
  } finally {
    if (version === attempt) busy.value = false
  }
}
</script>

<template>
  <dialog
    id="thread"
    ref="dialog"
    aria-labelledby="threadTitle"
    @cancel="busy && $event.preventDefault()"
  >
    <form v-if="target" id="respond" @submit.prevent="submit()">
      <header>
        <h2 id="threadTitle">回应</h2>
        <button
          type="button"
          class="icon"
          :disabled="busy"
          aria-label="关闭"
          @click="dialog?.close()"
        >
          <i><X /></i>
        </button>
      </header>
      <div id="threadAuthor">
        {{ target.user?.username }}
        <RouterLink v-if="!busy" class="inline" :to="'/post/' + target.id" @click="dialog?.close()"
          >查看动态</RouterLink
        >
      </div>
      <div id="quoted">{{ target.content || '图片动态' }}</div>
      <section aria-label="全部回应" id="replies" ref="list" :aria-busy="loading">
        <p v-if="loading">正在读取回应…</p>
        <button v-else-if="!ready" class="inline" type="button" @click="load(target)">
          重新加载
        </button>
        <p v-else-if="!replies.length">还没有回应</p>
        <article v-for="comment in replies" :key="comment.id" class="reply">
          <small
            >{{ comment.user?.username }} ·
            <time :datetime="comment.created_at">{{ stamp(comment.created_at, now) }}</time></small
          >
          <p>{{ comment.content }}</p>
          <button
            v-if="auth.canModify(comment.user_id) || auth.isOwner(target.user_id)"
            type="button"
            :disabled="busy"
            aria-label="删除回应"
            @click="submit(comment)"
          >
            删除
          </button>
        </article>
      </section>
      <textarea
        v-if="auth.isLoggedIn"
        id="response"
        v-model="inputs[target.id]"
        :disabled="busy"
        aria-label="写下回应"
        placeholder="留一句话…"
        rows="2"
        maxlength="1000"
        autofocus
      />
      <p id="threadError" class="error" role="alert">{{ error }}</p>
      <footer v-if="auth.isLoggedIn">
        <span>所有人可见</span>
        <button
          type="submit"
          :disabled="busy || !ready || !inputs[target.id]?.trim()"
          class="button"
        >
          回应
        </button>
      </footer>
      <footer v-else>
        <RouterLink to="/login" class="inline" @click="dialog?.close()">登录后回应</RouterLink>
      </footer>
    </form>
  </dialog>
</template>
