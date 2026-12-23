<template>
  <div :class="accountShow && hasPerm('account:query') ? 'main-box-show' : 'main-box-hide'">
    <div :class="accountShow && hasPerm('account:query') ? 'block-show' : 'block-hide'" @click="uiStore.accountShow = false"></div>
    <account  :class="accountShow && hasPerm('account:query') ? 'show' : 'hide'" />
    <router-view class="main-view" v-slot="{ Component,route }">
      <keep-alive :include="['email','all-email','send','sys-setting','star','user','role','analysis','reg-key','draft']">
        <component :is="Component" :key="route.name"/>
      </keep-alive>
    </router-view>
  </div>
</template>
<script setup>
import account from '@/layout/account/index.vue'
import {useUiStore} from "@/store/ui.js";
import {useSettingStore} from "@/store/setting.js";
import {computed, onBeforeUnmount, onMounted, watch} from "vue";
import { useRoute } from 'vue-router'
import { hasPerm } from "@/perm/perm.js"

const settingStore = useSettingStore()
const uiStore = useUiStore();
const route = useRoute()
let  innerWidth =  window.innerWidth

let elNotification = null

const accountShow = computed(() => {
  return uiStore.accountShow && settingStore.settings.manyEmail === 0
})

watch(() => uiStore.changeNotice, () => {

  const settings = settingStore.settings

  let data = {
    notice: settings.notice,
    noticeWidth: settings.noticeWidth,
    noticeTitle: settings.noticeTitle,
    noticeContent: settings.noticeContent,
    noticeType: settings.noticeType,
    noticeDuration: settings.noticeDuration,
    noticePosition: settings.noticePosition,
    noticeOffset: settings.noticeOffset
  }

  showNotice(data)
})

watch(() => uiStore.changePreview, () => {
  showNotice(uiStore.previewData)
})

function showNotice(data) {

  if (data.notice === 1) {
    return;
  }

  if (elNotification) {
    elNotification.close()
  }

  const style = document.createElement('style');
  style.innerHTML = `
  .custom-notice.el-notification {
    --el-notification-width: min(${data.noticeWidth}px,calc(100% - 30px)) !important;
  }
  `;

  document.head.appendChild(style);

  elNotification = ElNotification({
    title: data.noticeTitle,
    message: `<div style="width: 100%;height: 100%;">${data.noticeContent}</div>`,
    type: data.noticeType === 'none' ? '' : data.noticeType,
    duration: data.noticeDuration,
    position: data.noticePosition,
    offset: data.noticeOffset,
    dangerouslyUseHTMLString: true,
    customClass: 'custom-notice'
  })
}

onMounted(() => {
  window.addEventListener('resize', handleResize)
  handleResize()
  showBootNotice()
})

// 公告每天只弹一次：打开邮箱网页（主页 / /inbox）时弹，站内切回 inbox 不重复，
// 当天已经弹过就不再弹；但公告内容一换，当天也要重新弹一次。
// layout 只在整页加载时挂载一次，站内跳转只换里面的子页面，不会重新挂载，
// 所以用它做触发点正好区分“打开页面”和“站内切回”。
// 记录存在浏览器本地（localStorage），按“当天日期 + 公告内容”记，
// 换浏览器/换电脑会再弹一次，这是本地记录的固有限制。
const NOTICE_SHOWN_KEY = 'noticeShown'

function noticeHash(title, content) {
  const text = `${title || ''}\n${content || ''}`
  let hash = 5381
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0
  }
  return hash.toString(36)
}

function noticeShownToday() {
  try {
    const record = JSON.parse(localStorage.getItem(NOTICE_SHOWN_KEY) || 'null')
    if (!record) {
      return false
    }
    const today = new Date()
    const dateKey = `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}`
    return record.date === dateKey && record.hash === noticeHash(settingStore.settings.noticeTitle, settingStore.settings.noticeContent)
  } catch (e) {
    return false
  }
}

function markNoticeShown() {
  try {
    const today = new Date()
    localStorage.setItem(NOTICE_SHOWN_KEY, JSON.stringify({
      date: `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}`,
      hash: noticeHash(settingStore.settings.noticeTitle, settingStore.settings.noticeContent)
    }))
  } catch (e) {
    // 本地存不了也不影响弹公告，只是下次打开可能重复弹。
  }
}

function showBootNotice() {
  if (uiStore.noticeShown || route.name !== 'email') {
    return
  }
  // 设置可能还没回来（登录时先跳页面、设置随后才到）：等 notice 字段出现再弹。
  if (settingStore.settings.notice === undefined) {
    const stop = watch(() => settingStore.settings.notice, (value) => {
      if (value !== undefined) {
        stop()
        showBootNotice()
      }
    })
    return
  }
  // 公告关掉了就不记，下次打开也不弹；当天已弹过且内容没变，也不弹。
  if (settingStore.settings.notice === 1 || noticeShownToday()) {
    return
  }
  uiStore.noticeShown = true
  markNoticeShown()
  uiStore.showNotice()
}

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize)
})

const handleResize = () => {
  if (['content','email','send'].includes(route.meta.name)) {
    if (innerWidth !==  window.innerWidth) {
      innerWidth = window.innerWidth;
      uiStore.accountShow = window.innerWidth >= 767;
    }
  }
}

</script>
<style lang="scss" scoped>

.block-show {
  position: fixed;
  @media (max-width: 767px) {
    position: absolute;
    right: 0;
    border: 0;
    height: 100%;
    width: 100%;
    background: #000000;
    opacity: 0.6;
    z-index: 10;
    transition: all 300ms;
  }
}

.block-hide {
  position: fixed;
  pointer-events: none;
  transition: all 300ms;
}

.show {
  transition: all 100ms;
  @media (max-width: 767px) {
    position: fixed;
    z-index: 100;
    width: 260px;
  }
}

.hide {
  transition: all 100ms;
  position: fixed;
  transform: translateX(-100%);
  opacity: 0;
  @media (max-width: 1024px) {
    width: 260px;
    z-index: 100;
  }
}


.main-box-show {
  display: grid;
  grid-template-columns: 260px  1fr;
  height: calc(100% - 60px);
  @media (max-width: 767px) {
    grid-template-columns: 1fr;
  }
}

.main-box-hide {
  display: grid;
  grid-template-columns: 1fr;
  height: calc(100% - 60px);
}


.main-view {
  background: var(--el-bg-color);
}


.navigation {
  height: 30px;
  border-bottom: solid 1px var(--el-menu-border-color);
  display: inline-flex;
  justify-items: center;
  align-items: center;
  width: 100%;
  .tag {
    background: var(--el-bg-color);
    margin-left: 5px;
  }
}
</style>
