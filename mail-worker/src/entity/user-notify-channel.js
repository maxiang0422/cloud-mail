import { sqliteTable, text, integer, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

// 个人收件提醒通道：一个用户可配多个通道，一行一个通道。
// status 沿用项目里的开关约定：0 = 开启，1 = 关闭（与 tgBotStatus / webhookStatus 一致）。
// config 是 JSON 字符串，各通道的字段见 user-notify-service.js 的 CHANNEL_CONFIG：
//   bark:     { server, key }
//   ntfy:     { server, topic, token }
//   telegram: { chatId }
//   webhook:  { url, secret, retry }
const userNotifyChannel = sqliteTable('user_notify_channel', {
	channelId: integer('channel_id').primaryKey({ autoIncrement: true }),
	userId: integer('user_id').notNull(),
	channel: text('channel').notNull(),
	status: integer('status').default(1).notNull(),
	config: text('config').default('{}').notNull(),
	createTime: text('create_time').default(sql`CURRENT_TIMESTAMP`),
	updateTime: text('update_time')
}, (table) => [
	uniqueIndex('idx_user_notify_channel_user_channel').on(table.userId, table.channel)
]);
export default userNotifyChannel
