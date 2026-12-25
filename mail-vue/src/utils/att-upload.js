// 附件直传 R2：浏览器把文件切成片，分片传给 Worker，Worker 再分片写进 R2。
// 发信时只传附件引用 {key, filename, size, contentType}，不再传 base64 内容。
// 这样单个附件能到 100MB（站内互发），也不再受 KV 25MB 的限制。
//
// 进度说明：fetch 没有上传进度事件，所以分片上传改用 XMLHttpRequest，
// 用 xhr.upload.onprogress 按已发字节实时回调；整体进度 = 已完成片 + 当前片已发比例。
// 这样小文件（只有一片）也不会一直停在 0%，而是随着流量走。

export const MAX_ATT_SIZE = 100 * 1024 * 1024 // 单个附件上限 100MB（站内互发）
const CHUNK_SIZE = 8 * 1024 * 1024 // 每片 8MB（和后端 ATT_CHUNK_SIZE 保持一致）

// VITE_BASE_URL 本身已以 /api 结尾（release 是 '/api'，dev/remote 是 '.../api'），
// 所以下面拼路径时不要再加 /api，否则请求会变成 /api/api/att/... 没有路由。
// import.meta.env 在 Node 单测里不存在，做个防御，Vite 构建时会原样替换成环境值。
const baseUrl = ((import.meta.env && import.meta.env.VITE_BASE_URL) || '').replace(/\/$/, '')

function authHeaders() {
  return { Authorization: `${localStorage.getItem('token')}` }
}

async function apiJson(url, options) {
  const res = await fetch(url, options)
  const data = await res.json().catch(() => ({}))
  if (data.code !== 200) {
    throw new Error(data.message || '请求失败')
  }
  return data.data
}

// 一片用 XHR 发：只有 XHR 有上传进度事件，fetch 只能等整片传完才知道。
// onPartProgress(frac)：当前片已发比例，0~1。
function uploadPartXhr(uploadKey, partNumber, blob, onPartProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${baseUrl}/att/upload/part`)
    xhr.setRequestHeader('Authorization', `${localStorage.getItem('token')}`)
    xhr.setRequestHeader('x-upload-key', uploadKey)
    xhr.setRequestHeader('x-part-number', String(partNumber))
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    if (xhr.upload && typeof onPartProgress === 'function') {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) {
          onPartProgress(Math.min(1, e.loaded / e.total))
        }
      }
    }
    xhr.onload = () => {
      let data = {}
      try { data = JSON.parse(xhr.responseText) } catch { /* 非 JSON 按失败处理 */ }
      if (xhr.status >= 200 && xhr.status < 300 && data.code === 200) {
        resolve(data.data)
      } else {
        reject(new Error((data && data.message) || '请求失败'))
      }
    }
    xhr.onerror = () => reject(new Error('请求失败'))
    xhr.send(blob)
  })
}

// 每片失败重试一次（网络抖动常见），重试还失败就把错误抛给调用方。
// 重试时当前片的进度会从 0 重新走，整体进度会短暂回落，这是正常的。
async function uploadPartWithRetry(uploadKey, partNumber, blob, onPartProgress) {
  let lastError
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await uploadPartXhr(uploadKey, partNumber, blob, onPartProgress)
    } catch (e) {
      lastError = e
    }
  }
  throw lastError
}

export async function uploadAttachment(file, onProgress) {
  const init = await apiJson(`${baseUrl}/att/upload/init`, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: file.name,
      size: file.size,
      mimeType: file.type || 'application/octet-stream',
    }),
  })
  const { uploadKey, chunkSize } = init
  const totalParts = Math.max(1, Math.ceil(file.size / chunkSize))
  try {
    for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
      const start = (partNumber - 1) * chunkSize
      const end = Math.min(file.size, partNumber * chunkSize)
      await uploadPartWithRetry(uploadKey, partNumber, file.slice(start, end), (frac) => {
        // 整体进度 = 已完成片数 + 当前片已发比例，再除以总片数。
        const overall = ((partNumber - 1) + frac) / totalParts
        onProgress && onProgress(Math.round(overall * 100))
      })
      onProgress && onProgress(Math.round((partNumber / totalParts) * 100))
    }
    const ref = await apiJson(`${baseUrl}/att/upload/complete`, {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ uploadKey }),
    })
    return {
      key: ref.key,
      filename: ref.filename,
      size: ref.size,
      contentType: file.type || ref.mimeType || 'application/octet-stream',
    }
  } catch (e) {
    // 传一半失败了，让后端把没传完的 multipart 取消掉，别占着 R2。
    apiJson(`${baseUrl}/att/upload/abort`, {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ uploadKey }),
    }).catch(() => {})
    throw e
  }
}
