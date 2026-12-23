import orm from '../entity/orm';
import email from '../entity/email';
import user from '../entity/user';
import { desc, sql } from 'drizzle-orm';
import { isDel } from '../const/entity-const';
import { escapeLikePattern, mergeContacts } from './contact-suggest';

// 写信时收件人联想：按输入在库里找联系人，防止输错地址。
//
// 以前只有浏览器本地那份发件记录（writerStore.sendRecipientRecord）：
// 换个浏览器、换台电脑就没了，别人发来的地址也联想不到。
// 这里直接查库，三个来源按最近往来排序：
//   1. 我发过的收件人（email.to_email / to_name）
//   2. 给我发过邮件的人（email.send_email / name）
//   3. 本站注册用户（user.email），站内互发不用猜地址
// 只返回地址和名字，不含邮件内容；q 为空不查。

const ROW_LIMIT = 30;

const contactService = {
	async suggest(c, userId, rawQuery) {
		const q = String(rawQuery || '').trim().toLowerCase().slice(0, 64);
		if (!q) {
			return [];
		}
		const pattern = `%${escapeLikePattern(q)}%`;
		const [sent, received, siteUsers] = await Promise.all([
			orm(c).select({ email: email.toEmail, name: email.toName, createTime: email.createTime })
				.from(email)
				.where(sql`${email.userId} = ${userId} AND (${email.toEmail} LIKE ${pattern} ESCAPE '\\' OR ${email.toName} LIKE ${pattern} ESCAPE '\\')`)
				.orderBy(desc(email.createTime)).limit(ROW_LIMIT).all(),
			orm(c).select({ email: email.sendEmail, name: email.name, createTime: email.createTime })
				.from(email)
				.where(sql`${email.userId} = ${userId} AND (${email.sendEmail} LIKE ${pattern} ESCAPE '\\' OR ${email.name} LIKE ${pattern} ESCAPE '\\')`)
				.orderBy(desc(email.createTime)).limit(ROW_LIMIT).all(),
			orm(c).select({ email: user.email })
				.from(user)
				.where(sql`${user.email} LIKE ${pattern} ESCAPE '\\' AND ${user.userId} != ${userId} AND ${user.isDel} = ${isDel.NORMAL}`)
				.limit(ROW_LIMIT).all()
		]);
		return mergeContacts(sent, received, siteUsers);
	}
};

export default contactService;
