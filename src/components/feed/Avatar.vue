<script setup lang="ts">
import { ref, watch } from 'vue'
const props = defineProps<{ src?: string }>()
const failed = ref(false)
watch(
  () => props.src,
  () => {
    failed.value = false
  }
)
</script>

<template>
  <img
    class="avatar"
    width="40"
    height="40"
    alt=""
    :src="failed || !src ? '/guest.svg' : src"
    referrerpolicy="no-referrer"
    @error="failed = true"
  />
</template>
