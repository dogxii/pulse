// 前端 API 服务
// 封装 fetch 请求，与 Cloudflare Functions 后端交互

import type { Comment, Post, User } from "../types";

// API 响应类型
interface APIResponse<T = unknown> {
	success: boolean;
	data?: T;
	error?: string;
}

// 分页响应类型
interface PaginatedResponse<T> {
	items: T[];
	total: number;
	page: number;
	limit: number;
	has_more: boolean;
}

// 点赞响应类型
interface LikeResponse {
	liked: boolean;
	likes_count: number;
	likes: string[];
}

// 上传响应类型
interface UploadResponse {
	url: string;
	filename: string;
	size: number;
	type: string;
}

// 删除响应类型
interface DeleteResponse {
	deleted: boolean;
}

// Token 数据结构
interface TokenData {
	token: string;
	expiresAt: number; // Unix timestamp in milliseconds
}

// API 配置
const API_BASE = "/api";

// Token 存储键名
const TOKEN_KEY = "pulse_auth_token";

// Token 有效期（15天，单位毫秒）
const TOKEN_EXPIRY_DURATION = 15 * 24 * 60 * 60 * 1000;

/**
 * 获取存储的认证令牌
 */
function getToken(): string | null {
	if (typeof window === "undefined") return null;

	try {
		const tokenDataStr = localStorage.getItem(TOKEN_KEY);
		if (!tokenDataStr) return null;
		const tokenData: TokenData = JSON.parse(tokenDataStr);
		// 检查是否过期
		if (tokenData.expiresAt > Date.now()) {
			return tokenData.token;
		}
		// 已过期，清除
		localStorage.removeItem(TOKEN_KEY);
		return null;
	} catch {
		// Invalid or unavailable storage cannot establish an identity.
		return null;
	}
}

/**
 * 设置认证令牌（带过期时间）
 */
export function setToken(token: string): void {
	if (typeof window === "undefined") return;

	const tokenData: TokenData = {
		token,
		expiresAt: Date.now() + TOKEN_EXPIRY_DURATION,
	};

	localStorage.setItem(TOKEN_KEY, JSON.stringify(tokenData));
	tabToken = token;
}

/**
 * 刷新 Token 过期时间（延长有效期）
 * 在用户活跃时调用，保持登录状态
 */
export function refreshTokenExpiry(): void {
	if (typeof window === "undefined") return;

	try {
		const tokenDataStr = localStorage.getItem(TOKEN_KEY);
		if (!tokenDataStr) return;
		const tokenData: TokenData = JSON.parse(tokenDataStr);
		if (tokenData.token !== tabToken) return;
		// 只有当 token 未过期时才刷新
		if (tokenData.expiresAt > Date.now()) {
			tokenData.expiresAt = Date.now() + TOKEN_EXPIRY_DURATION;
			localStorage.setItem(TOKEN_KEY, JSON.stringify(tokenData));
		}
	} catch {
		// 忽略解析错误
	}
}

/**
 * 移除认证令牌
 */
export function removeToken(): void {
	if (typeof window === "undefined") return;
	if (getToken() !== tabToken) return;
	tabToken = null;
	try { localStorage.removeItem(TOKEN_KEY); } catch { /* storage unavailable */ }
}

/**
 * 检查是否已认证（且未过期）
 */
export function isAuthenticated(): boolean {
	return !!getToken();
}

/**
 * 获取 Token 剩余有效时间（毫秒）
 * 返回 0 表示已过期或未登录
 */
export function getTokenRemainingTime(): number {
	if (typeof window === "undefined") return 0;

	try {
		const tokenDataStr = localStorage.getItem(TOKEN_KEY);
		if (!tokenDataStr) return 0;
		const tokenData: TokenData = JSON.parse(tokenDataStr);
		const remaining = tokenData.expiresAt - Date.now();
		return remaining > 0 ? remaining : 0;
	} catch {
		return 0;
	}
}

/**
 * 解析响应内容，处理 JSON 和非 JSON 响应
 */
async function parseResponse<T>(response: Response): Promise<T> {
	const contentType = response.headers.get("content-type") || "";

	// 检查是否为 JSON 响应
	if (!contentType.includes("application/json")) {
		// 非 JSON 响应（如 HTML 错误页面）
		const text = await response.text();

		// 检测是否为 HTML 响应（本地开发时 Vite 可能返回 index.html）
		if (text.startsWith("<!") || text.startsWith("<html")) {
			throw new APIError(
				"API 端点不可用，请确保后端服务已启动（使用 wrangler pages dev）",
				503,
			);
		}

		throw new APIError(`非预期的响应格式: ${text.substring(0, 100)}`, 500);
	}

	return response.json() as Promise<T>;
}

/**
 * 通用 fetch 封装，自动携带认证令牌
 */
async function fetchAPI<T>(
	endpoint: string,
	options: RequestInit = {},
): Promise<T> {
	const url = `${API_BASE}${endpoint}`;
	const token = requestToken();

	const headers: Record<string, string> = {
		...((options.headers as Record<string, string>) || {}),
	};

	// 如果存在令牌，添加认证头
	if (token) {
		headers["Authorization"] = `Bearer ${token}`;
		// 每次 API 请求时刷新 token 过期时间（用户活跃）
		refreshTokenExpiry();
	}

	// 如果是 JSON 请求体，添加 Content-Type
	if (options.body && typeof options.body === "string") {
		headers["Content-Type"] = "application/json";
	}

	let response: Response;

	try {
		response = await fetch(url, {
			...options,
			headers,
		});
	} catch {
		// 网络错误或请求被阻止
		throw new APIError("网络请求失败，请检查网络连接或后端服务是否运行", 0);
	}

	// 处理非 2xx 响应
	if (!response.ok) {
		try {
			const errorData = await parseResponse<APIResponse>(response);
			throw new APIError(
				errorData.error || `HTTP ${response.status}: ${response.statusText}`,
				response.status,
			);
		} catch (e) {
			if (e instanceof APIError) throw e;
			throw new APIError(
				`HTTP ${response.status}: ${response.statusText}`,
				response.status,
			);
		}
	}

	return parseResponse<T>(response);
}

/**
 * 自定义 API 错误类
 */
export class APIError extends Error {
	status: number;

	constructor(message: string, status: number) {
		super(message);
		this.name = "APIError";
		this.status = status;
	}
}

// A sign-in in another tab must not silently change who performs a write.
let tabToken = getToken();
function requestToken() {
	const token = getToken();
	if (token && token !== tabToken) throw new APIError("账号已变更，请刷新页面后重试。", 401);
	return token;
}

// Requests use the current browser session. Bind an editor to the session
// that opened it, including the gap between an R2 upload and publication.
export function sessionCheck() {
	const original = getToken();
	return () => !!original && original === tabToken && getToken() === original;
}

// ============ 认证 API ============

export const auth = {
	/**
	 * 获取 GitHub OAuth 登录 URL（会重定向到 GitHub）
	 */
	getLoginUrl(): string {
		return `${API_BASE}/auth/github`;
	},

	/**
	 * 重定向到 GitHub OAuth 登录
	 */
	login(): void {
		window.location.href = auth.getLoginUrl();
	},

	/**
	 * 获取当前已认证的用户信息
	 */
	async me(): Promise<User> {
		const response = await fetchAPI<APIResponse<User>>("/auth/me");
		if (!response.success || !response.data) {
			throw new APIError(response.error || "获取用户信息失败", 401);
		}
		return response.data;
	},

	/**
	 * 登出（仅客户端操作 - 移除令牌）
	 */
	logout(): void {
		removeToken();
	},
};

// ============ 帖子 API ============

export const posts = {
	/**
	 * 获取帖子列表（分页）
	 */
	async list(
		options: { page?: number; limit?: number } = {},
	): Promise<PaginatedResponse<Post>> {
		const params = new URLSearchParams();
		if (options.page) params.set("page", options.page.toString());
		if (options.limit) params.set("limit", options.limit.toString());

		const query = params.toString();
		const endpoint = query ? `/posts?${query}` : "/posts";

		return fetchAPI<PaginatedResponse<Post>>(endpoint);
	},

	/**
	 * 通过 ID 获取单个帖子
	 */
	async get(id: string): Promise<Post> {
		const response = await fetchAPI<APIResponse<Post>>(`/posts/${id}`);
		if (!response.success || !response.data) {
			throw new APIError(response.error || "帖子不存在", 404);
		}
		return response.data;
	},

	/**
	 * 创建新帖子
	 */
	async create(data: { content: string; images?: string[] }): Promise<Post> {
		const response = await fetchAPI<APIResponse<Post>>("/posts", {
			method: "POST",
			body: JSON.stringify(data),
		});
		if (!response.success || !response.data) {
			throw new APIError(response.error || "创建帖子失败", 400);
		}
		return response.data;
	},

	/**
	 * 更新帖子
	 */
	async update(
		id: string,
		data: { content: string; images?: string[]; original?: Pick<Post, "content" | "images"> },
	): Promise<Post> {
		const response = await fetchAPI<APIResponse<Post>>(`/posts/${id}`, {
			method: "PATCH",
			body: JSON.stringify(data),
		});
		if (!response.success || !response.data) {
			throw new APIError(response.error || "更新帖子失败", 400);
		}
		return response.data;
	},

	/**
	 * 删除帖子
	 */
	async delete(id: string): Promise<void> {
		const response = await fetchAPI<APIResponse<{ deleted: boolean }>>(
			`/posts/${id}`,
			{ method: "DELETE" },
		);
		if (!response.success) {
			throw new APIError(response.error || "删除帖子失败", 400);
		}
	},

	/**
	 * 切换帖子的点赞状态
	 */
	async toggleLike(id: string): Promise<LikeResponse> {
		const response = await fetchAPI<APIResponse<LikeResponse>>(
			`/posts/${id}/like`,
			{ method: "POST" },
		);
		if (!response.success || !response.data) {
			throw new APIError(response.error || "切换点赞失败", 400);
		}
		return response.data;
	},
};

// ============ 用户 API ============

export const users = {
	/**
	 * 获取所有用户列表
	 */
	async list(): Promise<User[]> {
		const response = await fetchAPI<APIResponse<User[]>>("/users");
		if (!response.success || !response.data) {
			throw new APIError(response.error || "获取用户列表失败", 400);
		}
		return response.data;
	},

	/**
	 * 通过 ID 或用户名获取用户
	 */
	async get(idOrUsername: string): Promise<User> {
		const response = await fetchAPI<APIResponse<User>>(
			`/users/${encodeURIComponent(idOrUsername)}`,
		);
		if (!response.success || !response.data) {
			throw new APIError(response.error || "用户不存在", 404);
		}
		return response.data;
	},

	/**
	 * 更新当前用户的资料
	 */
	async updateProfile(id: string, data: { bio?: string }): Promise<User> {
		const response = await fetchAPI<APIResponse<User>>(`/users/${id}`, {
			method: "PATCH",
			body: JSON.stringify(data),
		});
		if (!response.success || !response.data) {
			throw new APIError(response.error || "更新资料失败", 400);
		}
		return response.data;
	},
};

// ============ 上传 API ============

export const uploads = {
	/**
	 * 上传图片文件
	 */
	async uploadImage(file: File): Promise<UploadResponse> {
		const formData = new FormData();
		formData.append("file", file);

		const token = requestToken();
		const headers: Record<string, string> = {};
		if (token) {
			headers["Authorization"] = `Bearer ${token}`;
			// 刷新 token 过期时间
			refreshTokenExpiry();
		}

		const response = await fetch(`${API_BASE}/uploads`, {
			method: "POST",
			headers,
			body: formData,
		});

		if (!response.ok) {
			const contentType = response.headers.get("content-type") || "";
			if (contentType.includes("application/json")) {
				const errorData = (await response
					.json()
					.catch(() => ({}))) as APIResponse;
				throw new APIError(
					errorData.error || `上传失败: ${response.statusText}`,
					response.status,
				);
			} else {
				throw new APIError(`上传失败: ${response.statusText}`, response.status);
			}
		}

		const contentType = response.headers.get("content-type") || "";
		if (!contentType.includes("application/json")) {
			throw new APIError("上传响应格式错误", 500);
		}

		const result = (await response.json()) as APIResponse<UploadResponse>;
		if (!result.success || !result.data) {
			throw new APIError(result.error || "上传失败", 400);
		}

		return result.data;
	},

	/**
	 * 获取已上传文件的 URL
	 */
	getUrl(year: string, filename: string): string {
		return `${API_BASE}/uploads/${year}/${filename}`;
	},
};

// ============ 评论 API ============

export const comments = {
	/**
	 * 获取帖子的评论列表
	 */
	async list(postId: string): Promise<Comment[]> {
		const response = await fetchAPI<APIResponse<Comment[]>>(
			`/posts/${postId}/comments`,
		);
		if (!response.success || !response.data) {
			throw new APIError(response.error || "获取评论列表失败", 400);
		}
		return response.data;
	},

	/**
	 * 创建新评论
	 */
	async create(postId: string, content: string): Promise<Comment> {
		const response = await fetchAPI<APIResponse<Comment>>(
			`/posts/${postId}/comments`,
			{
				method: "POST",
				body: JSON.stringify({ content }),
			},
		);
		if (!response.success || !response.data) {
			throw new APIError(response.error || "创建评论失败", 400);
		}
		return response.data;
	},

	/**
	 * 删除评论
	 */
	async delete(postId: string, commentId: string): Promise<void> {
		const response = await fetchAPI<APIResponse<DeleteResponse>>(
			`/posts/${postId}/comments/${commentId}`,
			{ method: "DELETE" },
		);
		if (!response.success) {
			throw new APIError(response.error || "删除评论失败", 400);
		}
	},
};

// 默认导出所有 API 模块
export default {
	auth,
	posts,
	users,
	uploads,
	comments,
	setToken,
	removeToken,
	isAuthenticated,
	refreshTokenExpiry,
	getTokenRemainingTime,
	APIError,
};
