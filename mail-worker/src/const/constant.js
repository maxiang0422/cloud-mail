const constant = {
	TOKEN_HEADER: 'Authorization',
	JWT_UID: 'user_id:',
	JWT_TOKEN: 'token:',
	TOKEN_EXPIRE: 60 * 60 * 24 * 30,
	// Bump this number to invalidate every existing login token.
	AUTH_GEN: 1,
	// 每次加数据库迁移都要 +1，否则线上 KV 里缓存的还是旧版本号，
	// settingService.query() 就不会跑 dbInit.init()，新表/新列永远建不出来。
	// v3_7DB（user_notify_channel 表 + setting.bark_server 列）就是因此漏跑的。
	SETTING_VERSION: 301,
	ATTACHMENT_PREFIX: 'attachments/',
	BACKGROUND_PREFIX: 'static/background/',
	ADMIN_ROLE: {
		name: 'admin',
		sendCount: 0,
		sendType: 'count',
		accountCount: 0
	}
}

export default constant
