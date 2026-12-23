import http from '@/axios/index.js';

export function loginUserInfo() {
    return http.get('/my/loginUserInfo')
}

export function resetPassword(password) {
    return http.put('/my/resetPassword', {password})
}

export function userDelete() {
    return http.delete('/my/delete')
}

// 个人收件提醒（Bark / ntfy / Telegram / Webhook）：
// GET 返回 [{ channel, status, config }]，status 0 = 开启、1 = 关闭，
// 密钥字段是脱敏过的，提交时留空或原样返回都表示不改。
export function notifyQuery() {
    return http.get('/my/notify')
}

export function notifySave(channels) {
    return http.put('/my/notify', {channels})
}

// 给单个通道发一条测试提醒，config 不传就用已存的。
// 返回 { ok, error }，ok 为 false 时 error 是失败原因。
export function notifyTest(channel, config) {
    return http.post('/my/notify/test', {channel, config})
}

// 写信时收件人联想：按输入在库里找联系人（往来邮件地址 + 站内用户）。
// 返回 [{ email, name }]，按最近往来排序。
export function contactSuggest(q) {
    return http.get('/my/contacts', {params: {q}})
}

