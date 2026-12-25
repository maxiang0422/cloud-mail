import orm from '../entity/orm';
import { att } from '../entity/att';
import { inArray } from 'drizzle-orm';
import BizError from '../error/biz-error';
import constant from '../const/constant';
import kvConst from '../const/kv-const';
import fileUtils from '../utils/file-utils';
import { v4 as uuidv4 } from 'uuid';

// ============================================================================
// 附件直传 R2（分片上传）
// ----------------------------------------------------------------------------
// 背景：以前附件是前端转 base64、塞进发信 JSON 一次性发给 Worker，
// 文件先落 KV（R2 没绑定时的回退存储，单个值上限 25MB），
// base64 还要膨胀约 1/3，实际单个文件到 18MB 左右就到顶了。
// 现在改成：浏览器把文件切成 8MB 一片，分片直传 R2（multipart），
// 发信时只传附件引用 {key, filename, size}，Worker 不再经手文件内容。
// 前置条件：wrangler.toml 绑定了 R2（binding 名 r2）。没绑定时 init 直接报错，
// 老的 base64 路径仍可用（走 KV/S3，带原来的大小上限）。
// 孤儿对象：上传完成但一直没发出去的附件，D1 里没有记录，
// 由定时任务清理（见 cleanupStaleUploads，7 天宽限期，草稿里的附件也在内）。
// ============================================================================

export const MAX_ATT_SIZE = 100 * 1024 * 1024; // 单个附件上限 100MB（站内互发）
export const ATT_CHUNK_SIZE = 8 * 1024 * 1024; // 每片 8MB（R2 要求除最后一片外每片 >= 5MB）
const PENDING_TTL_SECONDS = 24 * 3600; // 未完成的上传记录在 KV 里保留 24 小时
const ORPHAN_GRACE_MS = 7 * 24 * 3600 * 1000; // 孤儿对象宽限期 7 天（草稿里的附件也算在内）

// 站外发信渠道的整封大小上限（编码后算）：Cloudflare 25MiB，Resend 40MiB。
export const CF_EXTERNAL_LIMIT = 25 * 1024 * 1024;
export const RESEND_EXTERNAL_LIMIT = 40 * 1024 * 1024;

// 文件按 chunkSize 切片，返回每片的序号和字节范围（供前端 slice 和单测）。
export function splitIntoParts(size, chunkSize = ATT_CHUNK_SIZE) {
	const parts = [];
	const count = Math.max(1, Math.ceil(size / chunkSize));
	for (let i = 0; i < count; i++) {
		parts.push({
			partNumber: i + 1,
			start: i * chunkSize,
			end: Math.min(size, (i + 1) * chunkSize),
		});
	}
	return parts;
}

export function isValidUploadSize(size) {
	return Number.isFinite(size) && size > 0 && size <= MAX_ATT_SIZE;
}

export function buildUploadKey(filename) {
	return constant.ATTACHMENT_PREFIX + uuidv4().replace(/-/g, '') + fileUtils.getExtFileName(filename);
}

function pendingKvKey(uploadKey) {
	return kvConst.ATT_UPLOAD + uploadKey;
}

function requireR2(c) {
	if (!c.env.r2) {
		throw new BizError('附件直传需要绑定 R2 存储桶，请先在 wrangler.toml 里配置 [[r2_buckets]] 并创建同名 bucket');
	}
	return c.env.r2;
}

async function loadPending(c, uploadKey, userId) {
	const raw = await c.env.kv.get(pendingKvKey(uploadKey));
	if (!raw) {
		throw new BizError('上传会话已过期，请重新添加附件');
	}
	const state = JSON.parse(raw);
	if (state.userId !== userId) {
		throw new BizError('无权操作这个上传会话');
	}
	return state;
}

async function savePending(c, uploadKey, state) {
	await c.env.kv.put(pendingKvKey(uploadKey), JSON.stringify(state), { expirationTtl: PENDING_TTL_SECONDS });
}

const attUploadService = {

	// 初始化一次分片上传：校验大小、建 R2 multipart、把会话记到 KV。
	// 返回 uploadKey（后续三步都靠它认领）和 key（最终的 R2 对象名）。
	async initUpload(c, params, userId) {
		const r2 = requireR2(c);
		const filename = String(params.filename || '').trim();
		const size = Number(params.size);
		const mimeType = String(params.mimeType || 'application/octet-stream');
		if (!filename) {
			throw new BizError('文件名不能为空');
		}
		if (!isValidUploadSize(size)) {
			throw new BizError(`单个附件不能超过 ${MAX_ATT_SIZE / 1024 / 1024}MB`);
		}
		const key = buildUploadKey(filename);
		const uploadKey = uuidv4().replace(/-/g, '');
		const multipart = await r2.createMultipartUpload(key, {
			httpMetadata: {
				contentType: mimeType,
				contentDisposition: `attachment;filename=${filename}`
			}
		});
		const state = {
			key, filename, size, mimeType,
			r2UploadId: multipart.uploadId,
			userId, parts: {}, createdAt: Date.now()
		};
		await savePending(c, uploadKey, state);
		return { uploadKey, key, chunkSize: ATT_CHUNK_SIZE };
	},

	// 上传一片：body 就是这一片的二进制内容，序号从 1 开始。
	async uploadPart(c, uploadKey, partNumber, body, userId) {
		const r2 = requireR2(c);
		partNumber = Number(partNumber);
		if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) {
			throw new BizError('分片序号不正确');
		}
		const state = await loadPending(c, uploadKey, userId);
		if (!body || body.byteLength === 0) {
			throw new BizError('分片内容为空');
		}
		const part = await r2.resumeMultipartUpload(state.key, state.r2UploadId).uploadPart(partNumber, body);
		state.parts[partNumber] = part.etag;
		await savePending(c, uploadKey, state);
		return { partNumber, etag: part.etag };
	},

	// 全部片传完后合并：R2 校验片齐了才合并，缺片会直接报错。
	// 合并完删掉 KV 会话，返回给前端的附件引用（发信时只传这个，不再传文件内容）。
	async completeUpload(c, uploadKey, userId) {
		const r2 = requireR2(c);
		const state = await loadPending(c, uploadKey, userId);
		const uploadedParts = Object.keys(state.parts)
			.map(n => ({ partNumber: Number(n), etag: state.parts[n] }))
			.sort((a, b) => a.partNumber - b.partNumber);
		if (uploadedParts.length === 0) {
			throw new BizError('还没有上传任何分片');
		}
		const expected = splitIntoParts(state.size).length;
		if (uploadedParts.length !== expected) {
			throw new BizError(`分片不完整（已传 ${uploadedParts.length}/${expected} 片），请重新上传`);
		}
		await r2.resumeMultipartUpload(state.key, state.r2UploadId).complete(uploadedParts);
		await c.env.kv.delete(pendingKvKey(uploadKey));
		return { key: state.key, filename: state.filename, size: state.size, mimeType: state.mimeType };
	},

	// 取消一次上传：中止 R2 multipart，删掉 KV 会话（已传的片由 R2 回收）。
	async abortUpload(c, uploadKey, userId) {
		const r2 = requireR2(c);
		const state = await loadPending(c, uploadKey, userId);
		try {
			await r2.resumeMultipartUpload(state.key, state.r2UploadId).abort();
		} catch (e) {
			// 会话过期、multipart 已合并等情况不必报错，删 KV 记录即可。
		}
		await c.env.kv.delete(pendingKvKey(uploadKey));
		return true;
	},

	// 定时清理（每小时跑一次）：
	// 1) KV 里超过 24 小时的未完成上传：中止对应的 R2 multipart；
	// 2) R2 里 attachments/ 前缀下、D1 没有记录、且上传超过 7 天的孤儿对象：
	//    上传完成但一直没发出去的附件（包括在草稿里放了 7 天以上的）会被删掉，
	//    发出去的附件都有 D1 记录，不会动。
	async cleanupStaleUploads(c) {
		if (!c.env.r2 || !c.env.kv) {
			return;
		}
		const now = Date.now();

		// 1) 未完成的上传会话
		try {
			const listed = await c.env.kv.list({ prefix: kvConst.ATT_UPLOAD });
			for (const item of listed.keys || []) {
				const raw = await c.env.kv.get(item.name);
				if (!raw) {
					continue;
				}
				let state;
				try {
					state = JSON.parse(raw);
				} catch {
					await c.env.kv.delete(item.name);
					continue;
				}
				if (now - Number(state.createdAt || 0) > PENDING_TTL_SECONDS * 1000) {
					try {
						await c.env.r2.resumeMultipartUpload(state.key, state.r2UploadId).abort();
					} catch (e) {}
					await c.env.kv.delete(item.name);
				}
			}
		} catch (e) {
			console.error('清理未完成上传失败：', e);
		}

		// 2) 孤儿对象（每轮最多检查 1000 个，避免一次跑太久）
		try {
			let cursor;
			let checked = 0;
			do {
				const page = await c.env.r2.list({ prefix: constant.ATTACHMENT_PREFIX, limit: 100, cursor });
				const objects = page.objects || [];
				if (objects.length > 0) {
					const keys = objects.map(o => o.key);
					const rows = await orm(c).select({ key: att.key }).from(att).where(inArray(att.key, keys)).all();
					const known = new Set(rows.map(r => r.key));
					for (const obj of objects) {
						if (known.has(obj.key)) {
							continue;
						}
						if (now - new Date(obj.uploaded).getTime() > ORPHAN_GRACE_MS) {
							await c.env.r2.delete(obj.key);
						}
					}
					checked += objects.length;
				}
				cursor = page.truncated ? page.cursor : undefined;
			} while (cursor && checked < 1000);
		} catch (e) {
			console.error('清理孤儿附件失败：', e);
		}
	},
};

// 站外发送的大小守卫（纯函数，可单测）：
// totalRaw 是附件原始大小合计（正文内嵌图也算），按 base64 膨胀 4/3 折算后
// 和渠道的整封上限比。超了返回 { exceeded: true, limitMiB }，由 send() 提前报错，
// 而不是等渠道拒收才看到看不懂的错误。
export function checkExternalAttLimit(totalRaw, useCloudflareEmail) {
	const encoded = Math.ceil(totalRaw * 4 / 3);
	const limit = useCloudflareEmail ? CF_EXTERNAL_LIMIT : RESEND_EXTERNAL_LIMIT;
	return {
		exceeded: encoded > limit,
		limitMiB: limit / 1024 / 1024
	};
}

export default attUploadService;
