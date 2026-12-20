import { describe, expect, test } from 'bun:test'
import { isSnapshot, postBody } from '../functions/_shared/post-body'
import { attachment, mediaImage } from '../src/components/feed/media'
import type { Post } from '../functions/_shared/types'

const path = '/api/uploads/2025/06f7e599-9b64-4796-b5cf-46584573d72f.webp'
const previous: Post = {
  id: 'test',
  user_id: 'person',
  content: '正文',
  images: [path],
  likes: [],
  comments_count: 0,
  created_at: '2025-12-27T13:00:00Z',
}

describe('Pulse post contract', () => {
  test('image-only posts round-trip with a text alternative and an unchanged storage path', () => {
    const alt = '星空 ✦ / 球场 #1 🌃'
    const image = attachment(path, alt)
    expect(mediaImage(image)).toEqual({ url: path, alt })
    expect(new URL(image, 'https://example.test').pathname).toEqual(path)
    expect(postBody({ images: [image] })).toEqual({ content: '', images: [image] })
    expect(postBody({ content: '', images: [] }, previous)).toBeString()
  })
  test('a text-only edit keeps the original pictures and explicit removal clears them', () => {
    expect(postBody({ content: '  改写  ' }, previous)).toEqual({ content: '改写', images: [path] })
    expect(postBody({ images: [] }, previous)).toEqual({ content: previous.content, images: [] })
    expect(previous.images).toEqual([path])
    expect(mediaImage(path)).toEqual({ url: path, alt: '' })
    expect(attachment(path, '  ')).toBe(path)
  })
  test('invalid attachments cannot overwrite an existing post', () => {
    for (const images of [
      null,
      path,
      [null],
      [path, path, path, path, path],
      ['../file'],
      ['/api/uploads/2024/../a.jpg'],
      ['https://example.test/external.png'],
    ]) {
      expect(postBody({ images }, previous)).toBeString()
    }
    expect(postBody({ images: Array(4).fill(path) })).toBeObject()
  })
  test('text and snapshot validation use the same representation as the API', () => {
    expect(postBody({ content: 'a'.repeat(5000) })).toBeObject()
    for (const content of [true, [], 42, null, 'a'.repeat(5001), '   ']) {
      expect(postBody({ content })).toBeString()
    }
    expect(isSnapshot({ content: 'original' })).toBe(true)
    expect(isSnapshot({ content: '', images: [path] })).toBe(true)
    expect(isSnapshot({ content: 'original', images: [1] })).toBe(false)
    expect(isSnapshot({})).toBe(false)
  })
  test('badly encoded descriptions do not break a list or an edit', () => {
    expect(mediaImage(path + '#alt=%E0').alt).toBe('')
    expect(mediaImage(attachment(path, '\uD800')).alt).toBe('\uFFFD')
  })
})
