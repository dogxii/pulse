<script setup lang="ts">
import { computed, ref, nextTick } from 'vue'
import { ChevronLeft, ChevronRight, X } from 'lucide-vue-next'
import { mediaImage } from './media'

const dialog = ref<HTMLDialogElement>()
const images = ref<string[]>([])
const index = ref(0)
const failed = ref(false)
const image = computed(() => mediaImage(images.value[index.value] || ''))
let touch: number | undefined
async function open(paths: string[], current: number) {
  images.value = paths.slice()
  index.value = current
  failed.value = false
  await nextTick()
  dialog.value?.showModal()
}
defineExpose({ open })
function move(step: number) {
  if (images.value.length < 2) return
  failed.value = false
  index.value = (index.value + step + images.value.length) % images.value.length
}
function swipe(event: TouchEvent) {
  const end = event.changedTouches[0]?.clientX
  if (touch !== undefined && end !== undefined && Math.abs(end - touch) > 48)
    move(touch > end ? 1 : -1)
  touch = undefined
}
</script>

<template>
  <dialog
    id="viewer"
    ref="dialog"
    aria-label="照片大图"
    @click.self="dialog?.close()"
    @keydown.left.prevent="move(-1)"
    @keydown.right.prevent="move(1)"
    @close="images = []"
  >
    <button data-close type="button" aria-label="关闭大图" class="icon" @click="dialog?.close()">
      <i><X /></i>
    </button>
    <button
      v-if="images.length > 1"
      type="button"
      class="icon"
      aria-label="上一张图片"
      id="previous"
      @click="move(-1)"
    >
      <i><ChevronLeft /></i>
    </button>
    <p v-if="failed" role="alert">图片未能载入</p>
    <img
      v-else-if="image.url"
      id="full"
      :key="index"
      :src="image.url"
      :alt="image.alt || '动态图片 ' + (index + 1)"
      @error="failed = true"
      @touchstart="touch = $event.touches.length === 1 ? $event.touches[0]?.clientX : undefined"
      @touchend="swipe"
    />
    <button
      v-if="images.length > 1"
      type="button"
      class="icon"
      aria-label="下一张图片"
      id="next"
      @click="move(1)"
    >
      <i><ChevronRight /></i>
    </button>
    <div id="caption" aria-live="polite">
      {{ image.alt }} {{ images.length > 1 ? index + 1 + ' / ' + images.length : '' }}
    </div>
  </dialog>
</template>
