import orm from '../entity/orm';
import user from '../entity/user';
import userNotifyChannel from '../entity/user-notify-channel';
import settingService from './setting-service';
import webhookService from './webhook-service';
import emailMsgTemplate from '../template/email-msg';
import jwtUtils from '../utils/jwt-utils';
import domainUtils from '../utils/domain-uitls';
import BizError from '../error/biz-error';
import { eq, sql } from 'drizzle-orm';
import { notifyConst } from '../const/entity-const';
import {
	NOTIFY_CHANNELS,
	validateChannelConfig,
	buildNotifyContent,
	buildNotifyMePayload,
	maskConfig,
	unmaskConfig,
	parseConfig,
	isNoSuchTableError
} from './user-notify-channels';
import { encryptAesCbcBase64, randomAsciiIv } from './user-notify-crypto';

// 个人收件提醒：用户在个人设置页自己配 Bark / ntfy / Telegram / Webhook / NotifyMe，
// 收到属于自己的邮件时按他开的通道推送。推送失败只记日志，绝不能影响收信。
//
// 与全局转发的区别：全局 Telegram / Webhook 在 setting 表里全站一份、管理员配；
// 这里是 user_notify_channel 表里每人一份、用户自己配。两个触发点都会调这里：
//   1. mail-worker/src/email/email.js（外部邮件经 Cloudflare 收进来）
//   2. email-service.forwardOnSiteEmail（站内互发）
//
// 开关沿用项目约定：0 = 开启，1 = 关闭。

const FETCH_TIMEOUT_MS = 8000;

function clickUrl(setting) {
	if (setting?.customDomain) {
		return domainUtils.toOssDomain(setting.customDomain);
	}
	// 没配自定义域名时用第一个邮件域名（domainList 里是 '@domain' 的形式）。
	const first = (setting?.domainList || [])
		.map(item => String(item || '').replace(/^@/, '').trim())
		.find(Boolean);
	return first ? `https://${first}` : '';
}

async function fetchJson(url, options) {
	const res = await fetch(url, {
		...options,
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
	});
	if (!res.ok) {
		throw new Error(`status: ${res.status} response: ${(await res.text()).slice(0, 200)}`);
	}
	return res;
}

// Bark 推送服务器是全局的：管理员在系统设置里配（setting.barkServer），
// 为空时用官方 https://api.day.app；用户配置里只有自己的 key。
function barkServerUrl(setting) {
	const raw = String(setting?.barkServer || '').trim();
	if (!raw) {
		return 'https://api.day.app';
	}
	const url = domainUtils.toOssDomain(raw);
	return url.endsWith('/') ? url.slice(0, -1) : url;
}

async function sendBark(config, title, body, url, server) {
	const payload = { device_key: config.key };
	if (config.encryptKey) {
		// 加密推送（Bark 官方文档）：把推送参数拼成 JSON，用 App 里配的密钥 AES-CBC 加密，
		// 密文放 ciphertext，随机 IV 放 iv；服务器和 APNs 都看不到明文。
		const inner = { title, body, sound: 'newsflash' };
		if (url) {
			inner.url = url;
		}
		const iv = randomAsciiIv();
		payload.ciphertext = await encryptAesCbcBase64(config.encryptKey, iv, JSON.stringify(inner));
		payload.iv = iv;
	} else {
		payload.title = title;
		payload.body = body;
		payload.sound = 'newsflash';
		if (url) {
			payload.url = url;
		}
	}
	await fetchJson(`${server}/push`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(payload)
	});
}

async function sendNtfy(config, title, body, url) {
	// 用 JSON 体发到服务器根地址，避免标题里的中文放进 HTTP 头会报错。
	const payload = {
		topic: config.topic,
		title,
		message: body,
		priority: config.priority,
		tags: ['incoming_mail']
	};
	if (url) {
		payload.click = url;
	}
	const headers = { 'Content-Type': 'application/json' };
	if (config.token) {
		headers.Authorization = `Bearer ${config.token}`;
	}
	await fetchJson(config.server, {
		method: 'POST',
		headers,
		body: JSON.stringify(payload)
	});
}

async function sendTelegram(source, config, email, setting) {
	const tgBotToken = setting?.tgBotToken;
	if (!tgBotToken) {
		throw new Error('管理员未配置 Telegram 机器人 token');
	}
	if (setting?.tgBotStatus !== undefined && setting.tgBotStatus !== notifyConst.status.OPEN) {
		throw new Error('管理员已关闭 Telegram 机器人');
	}

	const inlineKeyboard = [];
	const siteUrl = clickUrl(setting);
	if (siteUrl && email.emailId) {
		const jwtToken = await jwtUtils.generateToken(source, { emailId: email.emailId });
		inlineKeyboard.push([
			{ text: 'View', web_app: { url: `${siteUrl}/api/telegram/getEmail/${jwtToken}` } }
		]);
	}
	if (email.code) {
		inlineKeyboard.push([
			{ text: email.code, copy_text: { text: email.code } }
		]);
	}

	const body = {
		chat_id: config.chatId,
		parse_mode: 'HTML',
		text: emailMsgTemplate(email, setting?.tgMsgTo || 'show', setting?.tgMsgFrom || 'only-name', setting?.tgMsgText || 'hide')
	};
	if (inlineKeyboard.length > 0) {
		body.reply_markup = { inline_keyboard: inlineKeyboard };
	}

	await fetchJson(`https://api.telegram.org/bot${tgBotToken}/sendMessage`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body)
	});
}

async function sendWebhook(source, config, email) {
	// 与全局 Webhook 共用同一种 payload 格式（见 webhook-service.js）。
	await webhookService.sendEmail(source, email, config.url, config.retry, config.secret);
}

async function sendNotifyMe(config, title, body, url) {
	let finalTitle = title;
	let finalBody = body;
	let encrypted = null;
	if (config.encryptKey) {
		// 加密推送（NotifyMe 官方文档）：AES/CBC/PKCS5Padding，只加密标题和正文，
		// 每条消息一个随机 IV；App 用设置里的 AesKey 解密。
		const iv = randomAsciiIv();
		finalTitle = await encryptAesCbcBase64(config.encryptKey, iv, title);
		finalBody = await encryptAesCbcBase64(config.encryptKey, iv, body);
		encrypted = { iv };
	}
	const payload = buildNotifyMePayload(config, finalTitle, finalBody, url, encrypted);
	const res = await fetch(config.server, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(payload),
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
	});
	if (!res.ok) {
		throw new Error(`status: ${res.status} response: ${(await res.text()).slice(0, 200)}`);
	}
	// POST 接口的返回不保证有 isSuccess，只有明确写了 false 才算失败。
	const data = await res.json().catch(() => null);
	if (data && data.isSuccess === false) {
		throw new Error(`NotifyMe 返回失败: ${JSON.stringify(data)?.slice(0, 200)}`);
	}
}

async function sendOne(source, channel, config, email, setting) {
	const { title, body } = buildNotifyContent(email);
	const url = clickUrl(setting);

	if (channel === notifyConst.channel.BARK) {
		await sendBark(config, title, body, url, barkServerUrl(setting));
		return;
	}
	if (channel === notifyConst.channel.NTFY) {
		await sendNtfy(config, title, body, url);
		return;
	}
	if (channel === notifyConst.channel.TELEGRAM) {
		await sendTelegram(source, config, email, setting);
		return;
	}
	if (channel === notifyConst.channel.WEBHOOK) {
		await sendWebhook(source, config, email);
		return;
	}
	if (channel === notifyConst.channel.NOTIFYME) {
		await sendNotifyMe(config, title, body, url);
		return;
	}
	throw new Error('未知的提醒通道');
}

function defaultChannelList() {
	return NOTIFY_CHANNELS.map(channel => ({
		channel,
		status: notifyConst.status.CLOSE,
		config: validateChannelConfig(channel, {}, false)
	}));
}

const userNotifyService = {

	// 读当前用户的全部通道配置，密钥字段脱敏后返回。
	async list(c, userId) {
		let rows = [];
		try {
			rows = await orm(c).select().from(userNotifyChannel)
				.where(eq(userNotifyChannel.userId, userId)).all();
		} catch (e) {
			// 表还没迁移出来（旧库）时不报错，前端仍能正常显示四个关闭的通道。
			if (isNoSuchTableError(e)) {
				return defaultChannelList();
			}
			throw e;
		}

		const byChannel = new Map(rows.map(row => [row.channel, row]));
		return NOTIFY_CHANNELS.map(channel => {
			const row = byChannel.get(channel);
			const config = row ? parseConfig(row.config) : {};
			return {
				channel,
				status: row ? row.status : notifyConst.status.CLOSE,
				config: maskConfig(channel, validateChannelConfig(channel, config, false))
			};
		});
	},

	// 保存当前用户的通道配置：只写提交里出现的通道，密钥留空或带 ****** 时保留旧值。
	async save(c, userId, channels) {
		if (!Array.isArray(channels)) {
			throw new BizError('参数不正确');
		}

		// 注意：这里必须读库里的原始配置来合并，不能用 list() 的返回值，
		// list() 里的密钥是脱敏过的（带 ******），拿它当旧值会把掩码存进去。
		let storedRows = [];
		try {
			storedRows = await orm(c).select().from(userNotifyChannel)
				.where(eq(userNotifyChannel.userId, userId)).all();
		} catch (e) {
			if (!isNoSuchTableError(e)) {
				throw e;
			}
		}
		const storedConfigByChannel = new Map(
			storedRows.map(row => [row.channel, parseConfig(row.config)])
		);

		for (const item of channels) {
			if (!NOTIFY_CHANNELS.includes(item.channel)) {
				throw new BizError('未知的提醒通道');
			}
			if (item.status !== notifyConst.status.OPEN && item.status !== notifyConst.status.CLOSE) {
				throw new BizError('参数不正确');
			}
			const merged = unmaskConfig(item.channel, item.config, storedConfigByChannel.get(item.channel) || {});
			const normalized = validateChannelConfig(item.channel, merged, item.status === notifyConst.status.OPEN);
			await orm(c).insert(userNotifyChannel).values({
				userId,
				channel: item.channel,
				status: item.status,
				config: JSON.stringify(normalized)
			}).onConflictDoUpdate({
				target: [userNotifyChannel.userId, userNotifyChannel.channel],
				set: {
					status: item.status,
					config: JSON.stringify(normalized),
					updateTime: sql`CURRENT_TIMESTAMP`
				}
			}).run();
		}

		return this.list(c, userId);
	},

	// 给单个通道发一条测试提醒，返回 { ok, error }，失败时不抛错，由前端展示原因。
	async test(c, userId, channel, configInput) {
		if (!NOTIFY_CHANNELS.includes(channel)) {
			return { ok: false, error: '未知的提醒通道' };
		}

		const userRow = await orm(c).select().from(user)
			.where(eq(user.userId, userId)).get();
		if (!userRow) {
			return { ok: false, error: '用户不存在' };
		}

		let storedConfig = {};
		try {
			const row = await orm(c).select().from(userNotifyChannel)
				.where(eq(userNotifyChannel.userId, userId)).all()
				.then(rows => rows.find(item => item.channel === channel));
			storedConfig = parseConfig(row?.config);
		} catch (e) {
			if (!isNoSuchTableError(e)) {
				throw e;
			}
		}

		const config = validateChannelConfig(channel, unmaskConfig(channel, configInput, storedConfig), true);
		let setting = null;
		try {
			setting = await settingService.query(c);
		} catch {
			setting = null;
		}

		const testEmail = {
			emailId: 0,
			sendEmail: 'notify@test.cloud-mail',
			name: 'Cloud Mail',
			toEmail: userRow.email,
			toName: '',
			subject: '测试提醒',
			text: '这是一条收件提醒测试，说明该通道已接通。',
			content: '',
			code: '',
			createTime: new Date().toISOString().slice(0, 19).replace('T', ' ')
		};

		try {
			await sendOne(c, channel, config, testEmail, setting);
			return { ok: true };
		} catch (e) {
			return { ok: false, error: e.message || '发送失败' };
		}
	},

	// 收信后调一次：只推给邮件所属用户（userId 为 0 的无人收件不推），
	// 各通道并行发、各自失败互不影响，整体永不抛错。
	async notifyUser(source, emailRow) {
		if (!emailRow?.userId) {
			return;
		}

		const env = source?.env || source;
		if (!env?.db) {
			return;
		}

		let rows = [];
		try {
			rows = await orm({ env }).select().from(userNotifyChannel)
				.where(eq(userNotifyChannel.userId, emailRow.userId)).all();
		} catch (e) {
			console.error('读取个人提醒配置失败:', e.message);
			return;
		}

		const enabled = rows.filter(row => row.status === notifyConst.status.OPEN);
		if (enabled.length === 0) {
			return;
		}

		let setting = null;
		try {
			setting = await settingService.query({ env });
		} catch (e) {
			console.error('读取系统配置失败，个人提醒跳过 Telegram:', e.message);
		}

		await Promise.allSettled(enabled.map(async row => {
			try {
				const config = validateChannelConfig(row.channel, parseConfig(row.config), true);
				await sendOne({ env }, row.channel, config, emailRow, setting);
			} catch (e) {
				console.error(`个人提醒发送失败 channel=${row.channel}:`, e.message);
			}
		}));
	},

	// 收信触发点的包一层：挂到 waitUntil 上，不阻塞收信流程。
	notifyUserMail(source, emailRow, ctx) {
		let executionCtx = ctx;
		if (!executionCtx) {
			try {
				executionCtx = source?.executionCtx;
			} catch {
				executionCtx = undefined;
			}
		}

		const task = this.notifyUser(source, emailRow).catch(e => {
			console.error('个人提醒失败:', e.message);
		});

		if (executionCtx && typeof executionCtx.waitUntil === 'function') {
			executionCtx.waitUntil(task);
		} else {
			void task;
		}
	}

};

export default userNotifyService;
