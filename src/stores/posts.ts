// Pinia 帖子状态仓库
// 帖子缓存和乐观更新支持

import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { posts as postsApi } from "../services/api";
import type { Post } from "../types";

// 缓存过期时间（5分钟）
const CACHE_TTL = 5 * 60 * 1000;

interface CachedPost {
	post: Post;
	timestamp: number;
}

export const usePostsStore = defineStore("posts", () => {
	// ========== 状态 ==========

	// 帖子列表
	const posts = ref<Post[]>([]);
	// 单个帖子缓存 (id -> cached post)
	const postCache = ref<Map<string, CachedPost>>(new Map());
	// 分页信息
	const currentPage = ref(1);
	const hasMore = ref(false);
	// 加载状态
	const isLoading = ref(false);
	const isLoadingMore = ref(false);
	// 错误信息
	const error = ref<string | null>(null);
	// 最后更新时间
	const lastUpdated = ref<number>(0);
	const failedAppend = ref(false);
	const pendingLikes = new Set<string>();
	// A refresh may resolve after a publish, edit, reaction or confirmed deletion.
	// Protect just those entries, for the lifetime of that list request.
	let activeRead: Set<string> | undefined;

	// ========== Getters ==========

	// 获取缓存的帖子
	const getCachedPost = computed(() => {
		return (id: string): Post | null => {
			const cached = postCache.value.get(id);
			if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
				return cached.post;
			}
			return null;
		};
	});

	// 检查缓存是否有效
	const isCacheValid = computed(() => {
		return Date.now() - lastUpdated.value < CACHE_TTL;
	});

	// ========== Actions ==========

	/**
	 * 设置帖子到缓存
	 */
	function setCachedPost(post: Post): void {
		postCache.value.set(post.id, {
			post,
			timestamp: Date.now(),
		});
	}

	/**
	 * 批量设置帖子到缓存
	 */
	function setCachedPosts(postList: Post[]): void {
		for (const post of postList) {
			setCachedPost(post);
		}
	}

	/**
	 * 从缓存中获取帖子（如果存在且未过期）
	 */
	function getFromCache(id: string): Post | null {
		const cached = postCache.value.get(id);
		if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
			return cached.post;
		}
		// 清除过期缓存
		if (cached) {
			postCache.value.delete(id);
		}
		return null;
	}

	/**
	 * 获取帖子列表
	 */
	async function fetchPosts(
		page: number = 1,
		append: boolean = false,
	): Promise<void> {
		const changed = new Set(pendingLikes);
		activeRead = changed;
		isLoading.value = !append;
		isLoadingMore.value = append;
		error.value = null;

		try {
			const response = await postsApi.list({ page, limit: 20 });

			if (changed !== activeRead) return;
			const fresh = response.items.filter(post => !changed.has(post.id));
			if (append) {
				const present = new Set(posts.value.map(post => post.id));
				posts.value.push(...fresh.filter(post => !present.has(post.id)));
			} else {
				const local = posts.value.filter(post => changed.has(post.id));
				posts.value = local.length
					? [...local, ...fresh].sort((a, b) => b.created_at.localeCompare(a.created_at))
					: fresh;
			}
			setCachedPosts(posts.value);

			currentPage.value = response.page;
			hasMore.value = response.has_more;
			lastUpdated.value = Date.now();
		} catch (e) {
			if (changed !== activeRead) return;
			failedAppend.value = append;
			console.error("获取帖子列表失败:", e);
			error.value = e instanceof Error ? e.message : "加载帖子失败";
		} finally {
			if (changed === activeRead) {
				activeRead = undefined;
				isLoading.value = false;
				isLoadingMore.value = false;
			}
		}
	}

	/**
	 * 加载更多帖子
	 */
	async function loadMore(): Promise<void> {
		if (isLoading.value || isLoadingMore.value || !hasMore.value) return;
		await fetchPosts(currentPage.value + 1, true);
	}

	/**
	 * 获取单个帖子（优先从缓存）
	 */
	async function fetchPost(id: string): Promise<Post> {
		// 先检查缓存
		const cached = getFromCache(id);
		if (cached) {
			return cached;
		}

		// 从服务器获取
		const post = await postsApi.get(id);
		setCachedPost(post);
		return post;
	}

	/**
	 * 乐观更新点赞状态
	 * @returns 回滚函数（如果需要撤销）
	 */
	function optimisticToggleLike(postId: string, userId: string): () => void {
		// The feed and detail caches often point at the same reactive post.
		const targets = new Set([
			posts.value.find((p) => p.id === postId),
			postCache.value.get(postId)?.post,
		]);
		const previous = new Map<Post, string[]>();
		for (const post of targets) {
			if (!post) continue;
			previous.set(post, post.likes);
			post.likes = post.likes.includes(userId)
				? post.likes.filter((id) => id !== userId)
				: [...post.likes, userId];
		}
		return () => {
			for (const [post, likes] of previous) post.likes = likes;
		};
	}

	/**
	 * 切换点赞（带乐观更新）
	 */
	async function toggleLike(postId: string, userId: string): Promise<void> {
		if (pendingLikes.has(postId)) return;
		pendingLikes.add(postId);
		activeRead?.add(postId);
		const rollback = optimisticToggleLike(postId, userId);

		try {
			// 发送请求
			const result = await postsApi.toggleLike(postId);

			updatePostLikes(postId, result.likes);
		} catch (e) {
			// 发生错误，回滚
			console.error("点赞切换失败:", e);
			rollback();
			throw e;
		} finally {
			pendingLikes.delete(postId);
		}
	}

	/**
	 * 更新帖子的点赞状态（从服务器同步）
	 */
	function updatePostLikes(postId: string, likes: string[]): void {
		activeRead?.add(postId);
		// 更新列表
		const postIndex = posts.value.findIndex((p) => p.id === postId);
		if (postIndex !== -1 && posts.value[postIndex]) {
			posts.value[postIndex].likes = likes;
		}

		// 更新缓存
		const cachedPost = postCache.value.get(postId);
		if (cachedPost) {
			cachedPost.post.likes = likes;
		}
	}

	/**
	 * 删除帖子
	 */
	async function deletePost(postId: string): Promise<void> {
		await postsApi.delete(postId);
		activeRead?.add(postId);

		// 从列表中移除
		posts.value = posts.value.filter((p) => p.id !== postId);

		// 从缓存中移除
		postCache.value.delete(postId);
		// Offset pagination shifts after a deletion. Re-read the affected page
		// on the next request and de-duplicate to avoid skipping an entry.
		if (hasMore.value) currentPage.value = Math.min(currentPage.value, Math.floor(posts.value.length / 20));
	}

	/**
	 * 添加新帖子到列表顶部
	 */
	function addPost(post: Post): void {
		activeRead?.add(post.id);
		posts.value = [post, ...posts.value.filter((row) => row.id !== post.id)];
		setCachedPost(post);
	}

	/**
	 * 更新帖子
	 */
	function updatePost(updatedPost: Post): void {
		activeRead?.add(updatedPost.id);
		const index = posts.value.findIndex((p) => p.id === updatedPost.id);
		if (index !== -1) {
			posts.value[index] = updatedPost;
		}
		setCachedPost(updatedPost);
	}

	/**
	 * 更新帖子评论数
	 */
	function updateCommentsCount(postId: string, count: number): void {
		activeRead?.add(postId);
		const postIndex = posts.value.findIndex((p) => p.id === postId);
		if (postIndex !== -1 && posts.value[postIndex]) {
			posts.value[postIndex].comments_count = count;
		}

		const cachedPost = postCache.value.get(postId);
		if (cachedPost) {
			cachedPost.post.comments_count = count;
		}
	}

	/**
	 * 清除所有缓存
	 */
	function clearCache(): void {
		activeRead = undefined;
		isLoading.value = isLoadingMore.value = false;
		postCache.value.clear();
		posts.value = [];
		currentPage.value = 1;
		hasMore.value = false;
		lastUpdated.value = 0;
	}

	/**
	 * 刷新帖子列表
	 */
	async function refresh(): Promise<void> {
		await fetchPosts(1, false);
	}

	return {
		// 状态
		posts,
		currentPage,
		hasMore,
		isLoading,
		isLoadingMore,
		error,
		lastUpdated,
		failedAppend,

		// Getters
		getCachedPost,
		isCacheValid,

		// Actions
		fetchPosts,
		loadMore,
		fetchPost,
		toggleLike,
		updatePostLikes,
		deletePost,
		addPost,
		updatePost,
		updateCommentsCount,
		clearCache,
		refresh,
		getFromCache,
		setCachedPost,
	};
});

export default usePostsStore;
