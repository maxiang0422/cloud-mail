import http from '@/axios/index.js';

export function settingSet(setting) {
    return http.put('/setting/set', setting)
}

export function settingQuery() {
    return http.get('/setting/query')
}

export function websiteConfig() {
    return http.get('/setting/websiteConfig')
}

export function setBackground(background) {
    // axios 全局没配超时，请求一直不回来时保存按钮会永远转圈；给 60 秒兜底，超时走拦截器的超时提示。
    return http.put('/setting/setBackground',{background},{timeout: 60000})
}

export function deleteBackground() {
    return http.delete('/setting/deleteBackground')
}

export function setBlackList(params) {
    return http.put('/setting/setBlacklist', params)
}