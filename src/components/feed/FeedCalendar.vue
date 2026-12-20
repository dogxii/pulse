<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-vue-next'
import { dayKey, dayText } from './media'

const props = defineProps<{
  activity: Map<string, number>
  day: string
  today: string
  partial: boolean
}>()
const emit = defineEmits<{ pick: [day: string] }>()
const week = ['一', '二', '三', '四', '五', '六', '日']
const month = ref<HTMLDialogElement>()
const cursor = ref('')
const over = ref('')
const latest = computed(() => [...props.activity.keys()].sort().pop() || props.today)
function date(key: string) {
  return new Date(key + 'T12:00:00')
}
function shift(key: string, n: number) {
  const day = date(key)
  day.setDate(day.getDate() + n)
  return dayKey(day)
}
function first(key: string) {
  return key.slice(0, 7) + '-01'
}
function monthName(key: string) {
  return date(key).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long' })
}
function days(from: string, count?: number) {
  const start = date(from)
  const length = count ?? new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()
  return Array.from({ length }, (_, i) => {
    const key = shift(from, i)
    const total = props.activity.get(key) ?? 0
    return {
      key,
      total,
      number: date(key).getDate(),
      label: dayText(key) + '，' + total + ' 条动态',
      column: i ? undefined : ((start.getDay() + 6) % 7) + 1,
    }
  })
}
const range = computed(() => {
  const start = shift(props.today, -29)
  const key = props.day || latest.value
  if (key < start) return { text: monthName(key), cells: days(first(key)) }
  return { text: '最近 30 天', cells: days(start, 30) }
})
const active = computed(() => over.value || props.day)
const total = computed(() =>
  active.value
    ? (props.activity.get(active.value) ?? 0)
    : range.value.cells.reduce((sum, item) => sum + item.total, 0)
)
const modalDays = computed(() => (cursor.value ? days(cursor.value) : []))
const startFocus = computed(
  () =>
    [props.day, latest.value, props.today].find(key => first(key) === cursor.value) || cursor.value
)
const chartFocus = computed(() => props.day || latest.value)

async function open() {
  cursor.value = first(props.day || latest.value)
  await nextTick()
  month.value?.showModal()
  month.value?.querySelector<HTMLButtonElement>('#monthDays [tabindex="0"]')?.focus()
}
defineExpose({ open })
function move(delta: number) {
  const d = date(cursor.value)
  d.setMonth(d.getMonth() + delta)
  cursor.value = dayKey(d)
}
function select(key: string) {
  over.value = ''
  month.value?.close()
  emit('pick', key)
}
function navigate(e: KeyboardEvent) {
  const el = e.target as HTMLButtonElement
  const items = Array.from(
    (e.currentTarget as Element).querySelectorAll<HTMLButtonElement>('button:enabled')
  )
  const ix = items.indexOf(el)
  if (ix < 0) return
  const positions: Record<string, number> = {
    ArrowLeft: ix - 1,
    ArrowRight: ix + 1,
    ArrowUp: ix - 7,
    ArrowDown: ix + 7,
    Home: 0,
    End: items.length - 1,
  }
  const index = positions[e.key]
  if (index === undefined) return
  e.preventDefault()
  const target = items[Math.max(0, Math.min(index, items.length - 1))]
  if (target) {
    for (const b of items) b.tabIndex = b === target ? 0 : -1
    target.focus()
  }
}
</script>

<template>
  <div id="calendar">
    <div class="period">
      <button
        id="monthToggle"
        type="button"
        aria-haspopup="dialog"
        title="按日期查看动态"
        @click="open"
      >
        <span id="range">{{ active ? dayText(active) : range.text }}</span
        ><i><ChevronDown /></i>
      </button>
      <span id="total"
        >{{ partial ? '已载入 ' : '' }}{{ total }} 条{{ partial ? '' : '动态' }}</span
      >
    </div>
    <div id="week" aria-hidden="true">
      <span v-for="name in week" :key="name">{{ name }}</span>
    </div>
    <div id="chart" role="group" aria-label="按日期查看动态" @keydown="navigate">
      <button
        v-for="d in range.cells"
        :key="d.key"
        :aria-label="d.label"
        :data-day="d.key"
        :aria-pressed="day === d.key"
        :aria-current="today === d.key ? 'date' : undefined"
        :tabindex="d.key === chartFocus ? 0 : -1"
        :style="{ gridColumnStart: d.column }"
        :data-level="Math.min(d.total, 3)"
        @click="select(day === d.key ? '' : d.key)"
        @pointerenter="over = d.key"
        @pointerleave="over = ''"
        @focus="over = d.key"
        @blur="over = ''"
      >
        {{ d.number }}
      </button>
    </div>
  </div>
  <dialog id="month" ref="month" aria-labelledby="monthTitle">
    <header>
      <h2 id="monthTitle">按日期查看</h2>
      <button type="button" class="icon" aria-label="关闭" @click="month?.close()">
        <i><X /></i>
      </button>
    </header>
    <div class="monthControls">
      <button class="icon" id="prevMonth" aria-label="上个月" @click="move(-1)">
        <i><ChevronLeft /></i>
      </button>
      <span id="monthName" aria-live="polite">{{ cursor && monthName(cursor) }}</span>
      <button
        class="icon"
        id="nextMonth"
        aria-label="下个月"
        :disabled="cursor >= first(today)"
        @click="move(1)"
      >
        <i><ChevronRight /></i>
      </button>
    </div>
    <div class="days" aria-hidden="true">
      <span v-for="name in week" :key="name">{{ name }}</span>
    </div>
    <div class="days" id="monthDays" role="group" aria-label="选择日期" @keydown="navigate">
      <button
        v-for="d in modalDays"
        :key="d.key"
        :aria-label="d.label"
        :data-day="d.key"
        :class="{ hasPosts: d.total }"
        :aria-current="today === d.key ? 'date' : undefined"
        :aria-pressed="day === d.key"
        :style="{ gridColumnStart: d.column }"
        :disabled="d.key > today"
        :tabindex="d.key === startFocus ? 0 : -1"
        @click="select(d.key)"
      >
        {{ d.number }}
      </button>
    </div>
    <footer>
      <span>{{ partial ? '圆点仅标出已加载的动态' : '圆点表示当天有动态' }}</span
      ><button id="allDays" @click="select('')">全部日期</button>
    </footer>
  </dialog>
</template>
