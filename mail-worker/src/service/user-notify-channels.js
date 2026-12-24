import domainUtils from '../utils/domain-uitls';
import BizError from '../error/biz-error';
import { isValidAesKey } from './user-notify-crypto';

// 注意：这里不用 ../const/entity-const（它 import 了 verify-record-service，
// 会把 drizzle 等依赖链带进来），所以通道名和开关值在这里各写一份，
// 必须和 entity-const.js 里的 notifyConst 保持一致：0 = 开启，1 = 关闭。

// 个人提醒通道的纯逻辑（校验、归一化、脱敏、提醒文案）：不依赖数据库和网络，
// 可以单独用 node --test 测。带副作用的发送逻辑在 user-notify-service.js 里。

const MASK = '******';
export const NOTIFY_MASK = MASK;

export const NOTIFY_CHANNELS = ['bark', 'ntfy', 'telegram', 'webhook', 'notifyme'];
export const NOTIFY_STATUS = { OPEN: 0, CLOSE: 1 };

// 各通道配置里算密钥的字段：读接口只返回脱敏后的值，前端留空或原样提交都表示“不改”。
const SECRET_FIELDS = {
	bark: ['key', 'encryptKey'],
	ntfy: ['token'],
	telegram: [],
	webhook: ['secret'],
	// NotifyMe 的 uuid 就是推送凭证，拿到它就能往这个用户推消息，按密钥脱敏；
	// encryptKey 是加密推送的密钥，同样不能明文回显。
	notifyme: ['uuid', 'encryptKey']
};

function maskValue(value) {
	if (!value) {
		return '';
	}
	return String(value).slice(0, 4) + MASK;
}

export function maskConfig(channel, config) {
	const masked = { ...(config || {}) };
	for (const field of SECRET_FIELDS[channel] || []) {
		if (masked[field]) {
			masked[field] = maskValue(masked[field]);
		}
	}
	return masked;
}

// 把前端提交的配置和库里已存的合并：密钥字段留空或带着 ****** 提交时保留旧值。
export function unmaskConfig(channel, incoming, stored) {
	const merged = { ...(stored || {}), ...(incoming || {}) };
	for (const field of SECRET_FIELDS[channel] || []) {
		const value = incoming?.[field];
		if (value === undefined || value === '' || String(value).includes(MASK)) {
			if (stored?.[field]) {
				merged[field] = stored[field];
			} else {
				delete merged[field];
			}
		}
	}
	return merged;
}

export function parseConfig(value) {
	if (!value) {
		return {};
	}
	try {
		const parsed = JSON.parse(value);
		return parsed && typeof parsed === 'object' ? parsed : {};
	} catch {
		return {};
	}
}

function normalizeServerUrl(value, fallback) {
	const raw = String(value || '').trim();
	if (!raw) {
		return fallback;
	}
	const url = domainUtils.toOssDomain(raw);
	return url.endsWith('/') ? url.slice(0, -1) : url;
}

function isHttpUrl(value) {
	try {
		const url = new URL(value);
		return url.protocol === 'http:' || url.protocol === 'https:';
	} catch {
		return false;
	}
}

function isIpHost(value) {
	try {
		const host = new URL(value).hostname;
		return /^\d+\.\d+\.\d+\.\d+$/.test(host) || host === 'localhost';
	} catch {
		return false;
	}
}

// 校验并归一化单个通道的配置；enabled 为 true 时必填项缺失会抛 BizError。
export function validateChannelConfig(channel, config, enabled) {
	const raw = { ...(config || {}) };

	if (channel === 'bark') {
		// Bark 只存用户自己的 key；推送服务器是全局的，由管理员在系统设置里配
		// （setting.barkServer，为空时用官方 https://api.day.app），不在这里校验。
		// encryptKey 是加密推送的密钥（Bark App → 推送加密里设置的那个）：
		// 填了就走加密推送（AES-CBC，密钥 16/24/32 字节），留空则明文推送。
		const normalized = {
			key: String(raw.key || '').trim(),
			encryptKey: String(raw.encryptKey || '').trim()
		};
		if (enabled && !/^[A-Za-z0-9_-]{8,64}$/.test(normalized.key)) {
			throw new BizError('Bark key 不正确，请在 Bark App 里复制');
		}
		if (normalized.encryptKey && !isValidAesKey(normalized.encryptKey)) {
			throw new BizError('Bark 加密密钥长度不对，应为 16、24 或 32 个字节（对应 AES-128/192/256），请与 Bark App 里设置的一致');
		}
		return normalized;
	}

	if (channel === 'ntfy') {
		const normalized = {
			server: normalizeServerUrl(raw.server, 'https://ntfy.sh'),
			topic: String(raw.topic || '').trim(),
			token: String(raw.token || '').trim(),
			priority: String(raw.priority || 'default').trim() || 'default'
		};
		if (!isHttpUrl(normalized.server)) {
			throw new BizError('ntfy 服务器地址不正确');
		}
		if (!['min', 'low', 'default', 'high', 'urgent'].includes(normalized.priority)) {
			normalized.priority = 'default';
		}
		if (enabled && !/^[A-Za-z0-9_-]{1,64}$/.test(normalized.topic)) {
			throw new BizError('ntfy topic 不正确，只能用字母、数字、- 和 _，且不要用能猜到的名字');
		}
		return normalized;
	}

	if (channel === 'telegram') {
		const normalized = {
			chatId: String(raw.chatId || '').trim()
		};
		if (enabled && !/^-?\d{5,20}$/.test(normalized.chatId)) {
			throw new BizError('Telegram chat_id 不正确，请先给机器人发 /start 再填写');
		}
		return normalized;
	}

	if (channel === 'notifyme') {
		// NotifyMe（https://notifyme.521933.xyz/quick_use + 进阶文档）：
		// POST {server}，体是 buildNotifyMePayload 拼的 JSON；server 默认为文档里的
		// https://notifyme-server.wzn556.top，自部署就填自己的地址。
		// encryptKey 是加密推送的密钥（NotifyMe App 设置里的 AesKey）：
		// 填了就只加密标题和正文（AES/CBC/PKCS5Padding），留空则明文推送。
		const normalized = {
			server: normalizeServerUrl(raw.server, 'https://notifyme-server.wzn556.top'),
			uuid: String(raw.uuid || '').trim(),
			group: String(raw.group || '').trim(),
			encryptKey: String(raw.encryptKey || '').trim()
		};
		if (!isHttpUrl(normalized.server)) {
			throw new BizError('NotifyMe 服务器地址不正确');
		}
		if (enabled && !/^[A-Za-z0-9_-]{8,64}$/.test(normalized.uuid)) {
			throw new BizError('NotifyMe UUID 不正确，请在 NotifyMe App 里复制');
		}
		if (normalized.group.length > 64) {
			throw new BizError('NotifyMe 分组名称太长');
		}
		if (normalized.encryptKey && !isValidAesKey(normalized.encryptKey)) {
			throw new BizError('NotifyMe 加密密钥（AesKey）长度不对，应为 16、24 或 32 个字节，请与 NotifyMe App 设置里的一致');
		}
		return normalized;
	}

	if (channel === 'webhook') {
		const retry = Number(raw.retry);
		const normalized = {
			url: raw.url ? domainUtils.toOssDomain(String(raw.url).trim()) : '',
			secret: String(raw.secret || ''),
			retry: Number.isSafeInteger(retry) && retry >= 0 && retry <= 5 ? retry : 0
		};
		if (enabled) {
			if (!normalized.url || !isHttpUrl(normalized.url)) {
				throw new BizError('Webhook 地址不正确');
			}
			if (isIpHost(normalized.url)) {
				throw new BizError('Webhook 不能使用 IP 地址，请填写域名');
			}
		}
		return normalized;
	}

	throw new BizError('未知的提醒通道');
}

// D1 报错经过 drizzle 包装后，主 message 是 "Failed query: select ... params: ..."，
// 真正的 "no such table" 藏在 cause 里；只查 message 会漏掉，两个地方都要查。
export function isNoSuchTableError(e) {
	const text = [e?.message, e?.cause?.message, e?.cause]
		.filter(Boolean).map(String).join(' ');
	return text.includes('no such table');
}

// 拼 NotifyMe 的 POST 请求体（官方进阶文档）：
// actionType "1" + action 填邮箱地址，点通知直接进邮箱；不填地址时 actionType "0"（只打开 NotifyMe）。
// encrypted 为 { iv } 时 title/body 已经是 AES-CBC 加密后的 base64，iv 一起发过去解密。
export function buildNotifyMePayload(config, title, body, url, encrypted) {
	const data = {
		title,
		body,
		group: config.group || '',
		bigText: false,
		id: '0',
		encryption: !!encrypted,
		invisible: false,
		actionType: url ? '1' : '0',
		action: url || ''
	};
	if (encrypted) {
		data.iv = encrypted.iv;
	}
	return {
		data: {
			uuid: config.uuid,
			ttl: 86400,
			priority: 'high',
			data
		}
	};
}

// 提醒内容只含发件人、主题和验证码，不含正文和附件，不往第三方推送服务送全文。
export function buildNotifyContent(email) {
	const title = email.subject || '新邮件';
	const lines = [
		`发件人：${email.name || ''}${email.sendEmail ? ` <${email.sendEmail}>` : ''}`,
		`收件人：${email.toEmail || ''}`,
		`主题：${email.subject || ''}`
	];
	if (email.code) {
		lines.push(`验证码：${email.code}`);
	}
	return { title, body: lines.join('\n').slice(0, 1000) };
}
