import type { Post } from "./types";

type Body = Pick<Post, "content" | "images">;

export function isSnapshot(value: unknown): value is Body {
	if (!value || typeof value !== "object") return false;
	const { content, images } = value as Partial<Body>;
	return typeof content === "string" &&
		(images === undefined || (Array.isArray(images) && images.every(item => typeof item === "string")));
}

// POST and PATCH share image, size and empty-state rules. Absent fields
// on PATCH keep the previous value. [] removes the final attachment.
export function postBody(value: unknown, previous?: Post): Body | string {
	if (!value || typeof value !== "object" || Array.isArray(value)) return "无效的动态";
	const input = value as Partial<Body>;
	const content = input.content === undefined ? previous?.content ?? "" : input.content;
	const images = input.images === undefined ? previous?.images ?? [] : input.images;
	if (typeof content !== "string") return "内容必须是字符串";
	if (!Array.isArray(images) || images.length > 4) return "每篇动态最多 4 张图片";
	if (input.images !== undefined && images.some(img =>
		typeof img !== "string" || img.length > 2400 ||
		!/^\/api\/uploads\/\d{4}\/[a-z0-9_-]+\.[a-z0-9]+(?:#alt=[^\s]*)?$/i.test(img)
	)) return "图片地址无效，请重新上传";
	const text = content.trim();
	if (!text && !images.length) return "请填写内容或添加图片";
	if (text.length > 5000) return "内容超过 5000 字符";
	return { content: text, images };
}
