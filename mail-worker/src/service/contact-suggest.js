// 收件人联想里的纯逻辑（不依赖 drizzle，方便本地单测）。
// 服务端的查询在 contact-service.js 里，这里只放拼 pattern 和合并去重。

// LIKE 里的 % _ \ 是通配符/转义符，先转义再拼 pattern，
// 否则输入 "a_b" 会把 "aXb" 也匹配进来。
export function escapeLikePattern(q) {
	return q.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

// 把三路结果按地址去重合并：往来记录按最近时间在前，
// 同一个地址只留一条，名字优先取非空的；站内用户补在后面。
export function mergeContacts(sent, received, siteUsers, limit = 10) {
	const byEmail = new Map();
	const history = [...sent, ...received]
		.filter(row => row.email)
		.sort((a, b) => String(b.createTime || '').localeCompare(String(a.createTime || '')));
	for (const row of history) {
		const key = row.email.trim().toLowerCase();
		if (!key) {
			continue;
		}
		const existing = byEmail.get(key);
		if (!existing) {
			byEmail.set(key, { email: row.email.trim(), name: row.name || '' });
		} else if (!existing.name && row.name) {
			// 同一个地址只留一条（按最近时间排），名字取非空的那个。
			existing.name = row.name;
		}
	}
	for (const row of siteUsers) {
		const key = String(row.email || '').trim().toLowerCase();
		if (!key || byEmail.has(key)) {
			continue;
		}
		byEmail.set(key, { email: row.email.trim(), name: '' });
	}
	return [...byEmail.values()].slice(0, limit);
}
