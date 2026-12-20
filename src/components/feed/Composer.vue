<script setup lang="ts">
import { computed, nextTick, onUnmounted, reactive, ref, watch } from 'vue'
import { Eye, Globe, Image as Photo, Pencil, X } from 'lucide-vue-next'
import type { Post, User } from '../../types'
import { APIError, posts, sessionCheck, uploads } from '../../services/api'
import MarkdownRenderer from '../MarkdownRenderer.vue'
import Avatar from './Avatar.vue'
import { attachment, mediaImage } from './media'

type PhotoItem = { url: string; alt: string; file?: File; local?: string }
type Draft = {
  id: string
  original?: Pick<Post, 'content' | 'images'>
  text: string
  pictures: PhotoItem[]
  session: () => boolean
  conflict: boolean
}
const props = defineProps<{ user: User | null }>()
const emit = defineEmits<{ saved: [post: Post, created: boolean]; draft: [value: string] }>()
const dialog = ref<HTMLDialogElement>()
const body = ref<HTMLTextAreaElement>()
const picker = ref<HTMLInputElement>()
const altField = ref<HTMLInputElement>()
const preview = ref(false)
const selected = ref(-1)
const error = ref('')
const busy = ref(false)
const drafts = reactive(new Map<string, Draft>())
const current = ref('')
const draft = computed(() => drafts.get(current.value))
const photo = computed(() => draft.value?.pictures[selected.value])
const valid = computed(
  () =>
    draft.value &&
    (draft.value.text.trim() || draft.value.pictures.length) &&
    draft.value.text.trim().length <= 5000 &&
    !busy.value
)
watch(
  () => {
    const fresh = drafts.get('')
    return fresh?.text.trim() || (fresh?.pictures.length ? '图片草稿' : '')
  },
  label => emit('draft', label)
)

function dispose(item: PhotoItem) {
  if (item.local) URL.revokeObjectURL(item.local)
}
function reset() {
  dialog.value?.close()
  for (const row of drafts.values()) row.pictures.forEach(dispose)
  drafts.clear()
}
onUnmounted(reset)
watch(() => props.user?.id, reset)
function discard() {
  const row = draft.value
  if (!row || busy.value) return
  if ((row.text || row.pictures.length) && !window.confirm('放弃这份草稿？')) return
  row.pictures.forEach(dispose)
  drafts.delete(row.id)
  dialog.value?.close()
}
async function open(post?: Post, attach = false) {
  if (!props.user || busy.value) return
  current.value = post?.id || ''
  if (!draft.value) {
    drafts.set(current.value, {
      id: current.value,
      text: post?.content || '',
      pictures: post?.images?.map(mediaImage) ?? [],
      original: post && { content: post.content, images: post.images?.slice() },
      conflict: false,
      session: sessionCheck(),
    })
  }
  error.value = draft.value?.conflict ? '原动态已改变。可以另发新动态，或放弃草稿后刷新。' : ''
  selected.value = -1
  preview.value = false
  await nextTick()
  dialog.value?.showModal()
  body.value?.focus()
  if (attach && (draft.value?.pictures.length ?? 0) < 4) picker.value?.click()
}
defineExpose({ open })
function add(files: FileList | null | undefined) {
  const row = draft.value
  if (!row || busy.value || !files?.length) return
  const group = Array.from(files)
  if (picker.value) picker.value.value = ''
  if (row.pictures.length + group.length > 4) {
    error.value = '每条动态最多 4 张图片。'
    return
  }
  if (
    group.some(
      file =>
        !/^image\/(jpeg|png|gif|webp|avif)$/.test(file.type) ||
        !file.size ||
        file.size > 5 * 1024 * 1024
    )
  ) {
    error.value = '请选择不超过 5 MB 的 JPG、PNG、GIF、WebP 或 AVIF 图片。'
    return
  }
  error.value = ''
  for (const file of group)
    row.pictures.push({ file, local: URL.createObjectURL(file), url: '', alt: '' })
}
function paste(event: ClipboardEvent) {
  if (event.clipboardData?.files.length) {
    event.preventDefault()
    add(event.clipboardData.files)
  }
}
function remove(index: number) {
  if (busy.value) return
  const [item] = draft.value!.pictures.splice(index, 1)
  if (item) dispose(item)
  selected.value = -1
  error.value = ''
}
async function describe(index: number) {
  selected.value = selected.value === index ? -1 : index
  await nextTick()
  altField.value?.focus()
}
function shortcut(event: KeyboardEvent) {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) {
    event.preventDefault()
    void send()
  }
}
async function send(asNew = false) {
  const row = draft.value
  if (!row || !valid.value || !props.user || (row.conflict && !asNew)) return
  const created = asNew || !row.id
  const check = () => {
    if (!row.session() || draft.value !== row)
      throw new Error('登录状态已变更，请重新登录后再发布。')
  }
  busy.value = true
  error.value = ''
  try {
    for (const picture of row.pictures) {
      check()
      if (!picture.url && picture.file) picture.url = (await uploads.uploadImage(picture.file)).url
    }
    check()
    const data = {
      content: row.text.trim(),
      images: row.pictures.map(pic => attachment(pic.url, pic.alt)),
    }
    const post = created
      ? await posts.create(data)
      : await posts.update(row.id, { ...data, original: row.original })
    if (row !== draft.value) return
    row.pictures.forEach(dispose)
    drafts.delete(row.id)
    dialog.value?.close()
    emit('saved', post, created)
  } catch (cause) {
    if (cause instanceof APIError && !created && [404, 409].includes(cause.status))
      row.conflict = true
    error.value = cause instanceof Error ? cause.message : '发布未完成，请重试。'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <dialog
    id="editor"
    ref="dialog"
    aria-labelledby="title"
    @cancel="busy && $event.preventDefault()"
  >
    <form
      v-if="draft && user"
      id="form"
      @submit.prevent="send()"
      @keydown="shortcut"
      @dragover.prevent
      @drop.prevent="add($event.dataTransfer?.files)"
      @paste="paste"
    >
      <header>
        <h2 id="title">{{ draft.id ? '编辑动态' : '写一条' }}</h2>
        <button
          type="button"
          class="icon"
          aria-label="关闭并保留当前草稿"
          :disabled="busy"
          @click="dialog?.close()"
        >
          <i><X /></i>
        </button>
      </header>
      <div class="composerUser">
        <Avatar :src="user.avatar_url" />{{ user.username }}
        <button type="button" class="discard" :disabled="busy" @click="discard">放弃草稿</button>
      </div>
      <div class="compose">
        <textarea
          v-show="!preview"
          id="body"
          ref="body"
          v-model="draft.text"
          :disabled="busy"
          placeholder="现在想到什么了？"
          aria-label="动态正文，支持 Markdown"
          rows="5"
          autofocus
        />
        <MarkdownRenderer
          v-if="preview"
          id="preview"
          class="rich"
          tabindex="0"
          :content="draft.text"
          aria-label="Markdown 预览"
        />
        <div v-if="draft.pictures.length" id="files">
          <figure v-for="(item, index) in draft.pictures" :key="index">
            <img :src="item.local || item.url" :alt="item.alt || '图片 ' + (index + 1)" />
            <button
              type="button"
              :aria-label="'移除图片 ' + (index + 1)"
              class="icon"
              :disabled="busy"
              @click="remove(index)"
            >
              <i><X /></i>
            </button>
            <button
              type="button"
              class="describe"
              :aria-expanded="selected === index"
              :disabled="busy"
              @click="describe(index)"
            >
              {{ item.alt ? '已描述' : '描述' }}
            </button>
          </figure>
        </div>
        <label v-if="photo" id="description"
          ><span>第 {{ selected + 1 }} 张图片的说明</span>
          <input
            id="alt"
            ref="altField"
            v-model="photo.alt"
            :disabled="busy"
            maxlength="200"
            placeholder="描述画面的内容…"
            autocomplete="off"
            @keydown.enter.prevent
          />
        </label>
      </div>
      <div class="tools">
        <input
          id="upload"
          ref="picker"
          type="file"
          hidden
          accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
          multiple
          @change="add(picker?.files)"
        />
        <button
          class="icon"
          id="add"
          type="button"
          aria-label="添加图片"
          title="最多 4 张，每张至多 5 MB"
          :disabled="busy || draft.pictures.length >= 4"
          @click="picker?.click()"
        >
          <i><Photo /></i>
        </button>
        <button
          type="button"
          id="show"
          :aria-pressed="preview"
          title="Markdown 预览"
          @click="preview = !preview"
        >
          <i><Pencil v-if="preview" /><Eye v-else /></i>{{ preview ? '编辑' : '预览' }}
        </button>
        <span id="count" :class="{ bad: draft.text.trim().length > 5000 }"
          >{{ draft.text.length }} / 5000</span
        >
      </div>
      <p id="error" class="error" role="alert">{{ error }}</p>
      <footer>
        <span
          ><i><Globe /></i>所有人可见</span
        >
        <button
          v-if="draft.conflict"
          id="saveCopy"
          type="button"
          :disabled="!valid"
          @click="send(true)"
        >
          另发为新动态
        </button>
        <button
          v-else
          id="send"
          aria-keyshortcuts="Meta+Enter Control+Enter"
          type="submit"
          :disabled="!valid"
          class="button"
        >
          {{ busy ? '提交中…' : draft.id ? '保存' : '发布' }}
        </button>
      </footer>
    </form>
  </dialog>
</template>
