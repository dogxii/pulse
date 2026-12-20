// Keep the original URL-array format. The fragment never reaches R2.
export function mediaImage(path: string) {
  const [url = '', encoded = ''] = path.split('#alt=', 2)
  let alt = ''
  try {
    alt = decodeURIComponent(encoded)
  } catch {
    alt = ''
  }
  return { url, alt }
}

export function attachment(url: string, description: string) {
  const alt = description.trim().replace(/[\uD800-\uDFFF]/gu, '\uFFFD')
  return alt ? url + '#alt=' + encodeURIComponent(alt) : url
}

export const dayKey = (date: Date) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
export function dayText(key: string) {
  const day = new Date(key + 'T12:00:00')
  return day.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })
}

export function stamp(time: string, now: number) {
  const date = new Date(time)
  const diff = Math.floor((now - date.getTime()) / 60000)
  if (diff >= 0 && diff < 60) return diff < 1 ? '刚刚' : diff + ' 分钟前'
  if (diff >= 60 && diff < 720) return Math.floor(diff / 60) + ' 小时前'
  const today = new Date(now)
  const day = date.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' as const }
  return date.toLocaleString('zh-CN', {
    ...day,
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
