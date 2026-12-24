<template>
  <div class="settings-page">
    <el-scrollbar height="100%">
  <div class="box">
    <div class="container">
      <div class="title">{{$t('profile')}}</div>
      <div class="item setting-row">
        <div>{{$t('username')}}</div>
        <div>
          <span v-if="setNameShow" class="edit-name-input">
            <el-input v-model="accountName"  ></el-input>
            <span class="edit-name" @click="setName">
             {{$t('save')}}
            </span>
          </span>
          <span v-else class="user-name">
            <span >{{ userStore.user.name }}</span>
            <span class="edit-name" @click="showSetName">
             {{$t('change')}}
            </span>
          </span>
        </div>
      </div>
      <div class="item setting-row">
        <div>{{$t('emailAccount')}}</div>
        <div>{{ userStore.user.email }}</div>
      </div>
      <div class="item setting-row">
        <div>{{$t('password')}}</div>
        <div>
          <el-button type="primary" @click="pwdShow = true">{{$t('changePwdBtn')}}</el-button>
        </div>
      </div>
    </div>
    <div class="language">
      <div class="title">{{$t('language')}}</div>
      <div class="language-row setting-row">
        <div>{{$t('preferredLanguage')}}</div>
        <el-select
            :model-value="langSelect"
            class="language-select"
            placeholder="Select"
            @change="changeLang"
        >
          <el-option label="中文" value="zh" @pointerdown.prevent.stop="changeLang('zh')"/>
          <el-option label="English" value="en" @pointerdown.prevent.stop="changeLang('en')"/>
        </el-select>
      </div>
    </div>
    <div class="preference-item">
      <div class="title" id="theme-label">{{$t('themeStyle')}}</div>
      <ThemeSelector/>
    </div>
    <div class="preference-item">
      <div class="title">{{$t('noticeTitle')}}</div>
      <div class="language-row setting-row">
        <div>{{$t('noticeInfo')}}</div>
        <div>
          <el-button @click="uiStore.showNotice()">{{$t('viewNotice')}}</el-button>
        </div>
      </div>
    </div>
    <div class="preference-item">
      <div class="title">{{$t('mailNotify')}}</div>
      <div style="color: var(--regular-text-color);">
        {{$t('mailNotifyDesc')}}
      </div>
      <div class="notify-channel">
        <div class="notify-channel-head">
          <span class="notify-channel-name">Bark</span>
          <el-switch v-model="notifyChannels.bark.status" :active-value="0" :inactive-value="1"/>
        </div>
        <div class="notify-channel-desc">{{$t('barkDesc')}}</div>
        <el-input :placeholder="$t('barkKey')" v-model="notifyChannels.bark.config.key"/>
        <el-input :placeholder="$t('barkEncryptKey')" v-model="notifyChannels.bark.config.encryptKey"/>
        <div class="notify-channel-desc">{{$t('barkEncryptDesc')}}</div>
        <div class="notify-channel-actions">
          <el-button :loading="notifyTesting === 'bark'" @click="testNotify('bark')">{{$t('notifyTest')}}</el-button>
        </div>
      </div>
      <div class="notify-channel">
        <div class="notify-channel-head">
          <span class="notify-channel-name">ntfy</span>
          <el-switch v-model="notifyChannels.ntfy.status" :active-value="0" :inactive-value="1"/>
        </div>
        <div class="notify-channel-desc">{{$t('ntfyDesc')}}</div>
        <el-input :placeholder="$t('ntfyServer')" v-model="notifyChannels.ntfy.config.server"/>
        <el-input :placeholder="$t('ntfyTopic')" v-model="notifyChannels.ntfy.config.topic"/>
        <el-input :placeholder="$t('ntfyToken')" v-model="notifyChannels.ntfy.config.token"/>
        <div class="notify-channel-actions">
          <el-button :loading="notifyTesting === 'ntfy'" @click="testNotify('ntfy')">{{$t('notifyTest')}}</el-button>
        </div>
      </div>
      <div class="notify-channel">
        <div class="notify-channel-head">
          <span class="notify-channel-name">NotifyMe</span>
          <el-switch v-model="notifyChannels.notifyme.status" :active-value="0" :inactive-value="1"/>
        </div>
        <div class="notify-channel-desc">{{$t('notifyMeDesc')}}</div>
        <el-input :placeholder="$t('notifyMeServer')" v-model="notifyChannels.notifyme.config.server"/>
        <el-input :placeholder="$t('notifyMeUuid')" v-model="notifyChannels.notifyme.config.uuid"/>
        <el-input :placeholder="$t('notifyMeGroup')" v-model="notifyChannels.notifyme.config.group"/>
        <el-input :placeholder="$t('notifyMeEncryptKey')" v-model="notifyChannels.notifyme.config.encryptKey"/>
        <div class="notify-channel-desc">{{$t('notifyMeEncryptDesc')}}</div>
        <div class="notify-channel-actions">
          <el-button :loading="notifyTesting === 'notifyme'" @click="testNotify('notifyme')">{{$t('notifyTest')}}</el-button>
        </div>
      </div>
      <div class="notify-channel">
        <div class="notify-channel-head">
          <span class="notify-channel-name">Telegram</span>
          <el-switch v-model="notifyChannels.telegram.status" :active-value="0" :inactive-value="1"/>
        </div>
        <div class="notify-channel-desc">{{$t('tgChatIdDesc')}}</div>
        <el-input :placeholder="$t('tgChatId')" v-model="notifyChannels.telegram.config.chatId"/>
        <div class="notify-channel-actions">
          <el-button :loading="notifyTesting === 'telegram'" @click="testNotify('telegram')">{{$t('notifyTest')}}</el-button>
        </div>
      </div>
      <div class="notify-channel">
        <div class="notify-channel-head">
          <span class="notify-channel-name">Webhook</span>
          <el-switch v-model="notifyChannels.webhook.status" :active-value="0" :inactive-value="1"/>
        </div>
        <div class="notify-channel-desc">{{$t('webhookDesc')}}</div>
        <el-input :placeholder="$t('webhookUrl')" v-model="notifyChannels.webhook.config.url"/>
        <el-input :placeholder="$t('webhookSecret')" v-model="notifyChannels.webhook.config.secret"/>
        <div class="notify-channel-row">
          <span>{{ $t('webhookRetry') }}</span>
          <el-input-number v-model="notifyChannels.webhook.config.retry" :min="0" :max="5" controls-position="right"/>
        </div>
        <div class="notify-channel-actions">
          <el-button :loading="notifyTesting === 'webhook'" @click="testNotify('webhook')">{{$t('notifyTest')}}</el-button>
        </div>
      </div>
      <div>
        <el-button type="primary" :loading="notifyLoading" @click="saveNotify">{{$t('save')}}</el-button>
      </div>
    </div>
    <div class="del-email" v-perm="'my:delete'">
      <div class="title">{{$t('deleteUser')}}</div>
      <div style="color: var(--regular-text-color);">
        {{$t('delAccountMsg')}}
      </div>
      <div>
        <el-button type="primary" @click="deleteConfirm">{{$t('deleteUserBtn')}}</el-button>
      </div>
    </div>
    <el-dialog v-model="pwdShow" :title="$t('changePassword')" width="340">
      <div class="update-pwd">
        <el-input type="password" :placeholder="$t('newPassword')" v-model="form.password" autocomplete="off" @keyup.enter="submitPwd"/>
        <el-input type="password" :placeholder="$t('confirmPassword')" v-model="form.newPwd" autocomplete="off" @keyup.enter="submitPwd"/>
        <el-button type="primary" :loading="setPwdLoading" @click="submitPwd">{{$t('save')}}</el-button>
      </div>
    </el-dialog>
  </div>
    </el-scrollbar>
  </div>
</template>
<script setup>
import {reactive, ref, defineOptions, onMounted} from 'vue'
import {resetPassword, userDelete, notifyQuery, notifySave, notifyTest} from "@/request/my.js";
import {useUserStore} from "@/store/user.js";
import router from "@/router/index.js";
import {accountSetName} from "@/request/account.js";
import {useAccountStore} from "@/store/account.js";
import {useI18n} from "vue-i18n";
import {useSettingStore} from "@/store/setting.js";
import {useUiStore} from "@/store/ui.js";
import ThemeSelector from "@/components/theme-selector/index.vue";

const { t } = useI18n()
const accountStore = useAccountStore()
const settingStore = useSettingStore()
const uiStore = useUiStore()
const userStore = useUserStore();
const setPwdLoading = ref(false)
const setNameShow = ref(false)
const accountName = ref(null)
const langSelect = ref(settingStore.lang)

// 个人收件提醒：status 0 = 开启、1 = 关闭（与系统设置里的开关约定一致）。
// 密钥字段从后端回来是脱敏过的（带 ******），原样提交或留空都表示不改。
const notifyChannels = reactive({
  bark: { status: 1, config: { key: '', encryptKey: '' } },
  ntfy: { status: 1, config: { server: 'https://ntfy.sh', topic: '', token: '' } },
  telegram: { status: 1, config: { chatId: '' } },
  notifyme: { status: 1, config: { server: 'https://notifyme-server.wzn556.top', uuid: '', group: '', encryptKey: '' } },
  webhook: { status: 1, config: { url: '', secret: '', retry: 0 } },
})
const notifyLoading = ref(false)
const notifyTesting = ref('')

function loadNotify() {
  notifyQuery().then(channels => {
    (channels || []).forEach(item => {
      if (notifyChannels[item.channel]) {
        notifyChannels[item.channel].status = item.status
        notifyChannels[item.channel].config = { ...notifyChannels[item.channel].config, ...(item.config || {}) }
      }
    })
  }).catch(() => {})
}

function saveNotify() {
  if (notifyLoading.value) return
  notifyLoading.value = true
  const channels = Object.entries(notifyChannels).map(([channel, item]) => ({
    channel,
    status: item.status,
    config: item.config,
  }))
  notifySave(channels).then(() => {
    ElMessage({
      message: t('saveSuccessMsg'),
      type: 'success',
      plain: true,
    })
    loadNotify()
  }).finally(() => {
    notifyLoading.value = false
  })
}

function testNotify(channel) {
  if (notifyTesting.value) return
  notifyTesting.value = channel
  notifyTest(channel, notifyChannels[channel].config).then(res => {
    if (res && res.ok) {
      ElMessage({
        message: t('notifyTestSent'),
        type: 'success',
        plain: true,
      })
    } else {
      ElMessage({
        message: t('notifyTestFailed') + (res?.error || ''),
        type: 'error',
        plain: true,
      })
    }
  }).finally(() => {
    notifyTesting.value = ''
  })
}

onMounted(loadNotify)

defineOptions({
  name: 'setting'
})

function showSetName() {
  accountName.value = userStore.user.name
  setNameShow.value = true
}

function setName() {

  if (!accountName.value) {
    ElMessage({
      message: t('emptyUserNameMsg'),
      type: 'error',
      plain: true,
    })
    return;
  }

  setNameShow.value = false
  let name = accountName.value

  if (name === userStore.user.name) {
    return
  }

  userStore.user.name = accountName.value

  accountSetName(userStore.user.account.accountId,name).then(() => {
    ElMessage({
      message: t('saveSuccessMsg'),
      type: 'success',
      plain: true,
    })

    accountStore.changeUserAccountName = name

  }).catch(() => {
    userStore.user.name = name
  })
}

function changeLang(lang) {
  let setting = {}
  try {
    setting = JSON.parse(localStorage.getItem('setting') || '{}')
  } catch (e) {
    setting = {}
  }
  localStorage.setItem('setting', JSON.stringify({...setting, lang}))
  window.location.reload()
}

const pwdShow = ref(false)
const form = reactive({
  password: '',
  newPwd: '',
})

const deleteConfirm = () => {
  ElMessageBox.confirm(t('delAccountConfirm'), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => {
    userDelete().then(() => {
      localStorage.removeItem('token');
      router.replace('/login');
      ElMessage({
        message: t('delSuccessMsg'),
        type: 'success',
        plain: true,
      })
    })
  })
}


function submitPwd() {

  if (setPwdLoading.value) return

  if (!form.password) {
    ElMessage({
      message: t('emptyPwdMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  if (form.password.length < 6) {
    ElMessage({
      message: t('pwdLengthMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  if (form.password !== form.newPwd) {
    ElMessage({
      message: t('confirmPwdFailMsg'),
      type: 'error',
      plain: true,
    })
    return
  }

  setPwdLoading.value = true
  resetPassword(form.password).then(() => {
    ElMessage({
      message: t('saveSuccessMsg'),
      type: 'success',
      plain: true,
    })
    pwdShow.value = false
    setPwdLoading.value = false
    form.password = ''
    form.newPwd = ''
  }).catch(() => {
    setPwdLoading.value = false
  })

}

</script>
<style scoped lang="scss">
.settings-page {
  height: 100%;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}

.box {
  padding: 40px 40px;

  @media (max-width: 767px) {
    padding: 30px 30px;
  }

  .update-pwd {
    display: flex;
    flex-direction: column;
    gap: 15px;
  }

  .title {
    font-size: 18px;
    font-weight: bold;
  }

  .container {
    font-size: 14px;
    display: grid;
    gap: 20px;
    margin-bottom: 40px;

    .item {
      position: relative;
      .user-name {
        display: grid;
        grid-template-columns: minmax(0, auto) max-content;
        justify-content: start;
        align-items: center;
        span:first-child {
          min-width: 0;
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
        }
      }

      .edit-name-input {
        position: absolute;
        bottom: -6px;
        .el-input {
          width: min(200px,calc(100vw - 222px));
        }
      }

      .edit-name {
        color: #4dabff;
        padding-left: 10px;
        white-space: nowrap;
        cursor: pointer;
      }

    }
  }

  .preference-item,
  .language {
    display: flex;
    flex-direction: column;
    gap: 20px;
    margin-bottom: 40px;
    align-items: flex-start;

  }

  .setting-row {
    width: 100%;
    display: grid;
    grid-template-columns: 120px 220px;
    align-items: center;
    column-gap: 110px;
    font-size: 14px;

    > div:first-child {
      font-weight: bold;
      min-width: 0;
      text-align: left;
    }

    > div:last-child {
      min-width: 0;
      overflow: hidden;
      text-align: left;
    }

    @media (max-width: 767px) {
      grid-template-columns: 120px minmax(0, 1fr);
      column-gap: 24px;
    }
  }

  .language-select {
    width: 110px;
    max-width: 100%;
  }

  .notify-channel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 16px;
    border: 1px solid var(--border-color, #e5e5e5);
    border-radius: 8px;
    max-width: 420px;
    width: 100%;

    .notify-channel-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .notify-channel-name {
      font-size: 15px;
      font-weight: bold;
    }

    .notify-channel-desc {
      font-size: 13px;
      color: var(--regular-text-color);
    }

    .notify-channel-row {
      display: flex;
      align-items: center;
      gap: 12px;
      font-size: 14px;
    }

    .notify-channel-actions {
      display: flex;
      justify-content: flex-end;
    }
  }

  .del-email {
    font-size: 14px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
}
</style>
