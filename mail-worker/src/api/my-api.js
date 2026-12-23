import app from '../hono/hono';
import userService from '../service/user-service';
import userNotifyService from '../service/user-notify-service';
import contactService from '../service/contact-service';
import result from '../model/result';
import userContext from '../security/user-context';

app.get('/my/loginUserInfo', async (c) => {
	const user = await userService.loginUserInfo(c, userContext.getUserId(c));
	return c.json(result.ok(user));
});

// 个人收件提醒配置：登录用户自己配自己的 Bark / ntfy / Telegram / Webhook，
// 不走 /setting/set（那是管理员的系统设置），也不需要额外的权限点。
app.get('/my/notify', async (c) => {
	const channels = await userNotifyService.list(c, userContext.getUserId(c));
	return c.json(result.ok(channels));
});

app.put('/my/notify', async (c) => {
	const { channels } = await c.req.json();
	const saved = await userNotifyService.save(c, userContext.getUserId(c), channels);
	return c.json(result.ok(saved));
});

// 给单个通道发一条测试提醒：{ channel, config? }，config 不传就用已存的。
// 返回 { ok, error }，通道不通时把原因带回来，前端直接展示。
app.post('/my/notify/test', async (c) => {
	const { channel, config } = await c.req.json();
	const testResult = await userNotifyService.test(c, userContext.getUserId(c), channel, config);
	return c.json(result.ok(testResult));
});

// 写信时收件人联想：按输入在库里找联系人（往来邮件地址 + 站内用户），
// 返回 [{ email, name }]，按最近往来排序，最多 10 条。
app.get('/my/contacts', async (c) => {
	const list = await contactService.suggest(c, userContext.getUserId(c), c.req.query('q'));
	return c.json(result.ok(list));
});

app.put('/my/resetPassword', async (c) => {
	await userService.resetPassword(c, await c.req.json(), userContext.getUserId(c));
	return c.json(result.ok());
});

app.delete('/my/delete', async (c) => {
	await userService.delete(c, userContext.getUserId(c));
	return c.json(result.ok());
});


