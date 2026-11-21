import axios from 'axios'
import { ElMessage } from 'element-plus'
import router from '@/router'

const request = axios.create({
  baseURL: '/api',
  timeout: 60000
})

const REFRESH_KEY = 'share_refresh'

let lastError = ''
let lastErrorTime = 0
function showError(message) {
  const msg = message || '请求失败'
  const now = Date.now()
  if (msg === lastError && now - lastErrorTime < 2000) return
  lastError = msg
  lastErrorTime = now
  ElMessage.error(msg)
}

function isAuthCall(url) {
  const path = url || ''
  return path.includes('/auth/v1/login') || path.includes('/auth/v1/refresh') || path.includes('/auth/v1/captcha')
}

let refreshing = null

function refreshAccessToken() {
  const refreshToken = localStorage.getItem(REFRESH_KEY)
  if (!refreshToken) return Promise.reject(new Error('no refresh'))
  if (!refreshing) {
    refreshing = axios.post('/api/auth/v1/refresh', { refreshToken }, { timeout: 15000 })
      .then(async (res) => {
        const body = res.data
        if (!body || body.code !== 0 || !body.data?.accessToken) {
          throw new Error(body?.message || '刷新登录态失败')
        }
        const data = body.data
        localStorage.setItem('share_token', data.accessToken)
        if (data.refreshToken) localStorage.setItem(REFRESH_KEY, data.refreshToken)
        if (data.user) localStorage.setItem('share_user', JSON.stringify(data.user))
        if (data.permissions) localStorage.setItem('share_perms', JSON.stringify(data.permissions))
        const { useAuthStore } = await import('@/store/auth')
        const auth = useAuthStore()
        auth.token = data.accessToken
        if (data.user) auth.user = data.user
        if (data.permissions) auth.permissions = data.permissions
        return data.accessToken
      })
      .finally(() => {
        refreshing = null
      })
  }
  return refreshing
}

async function forceLogout() {
  localStorage.removeItem('share_token')
  localStorage.removeItem(REFRESH_KEY)
  try {
    const { useAuthStore } = await import('@/store/auth')
    const auth = useAuthStore()
    auth.token = ''
    auth.user = null
    auth.permissions = []
    auth.menus = []
    localStorage.removeItem('share_user')
    localStorage.removeItem('share_perms')
    localStorage.removeItem('share_menus')
  } catch (e) {
    // 存储清理失败不阻断跳转
  }
  if (router.currentRoute.value.path !== '/login') {
    router.push({ path: '/login', query: { redirect: router.currentRoute.value.fullPath } })
  }
  showError('登录已过期，请重新登录')
}

request.interceptors.request.use((config) => {
  const token = localStorage.getItem('share_token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

request.interceptors.response.use(
  (response) => {
    const body = response.data
    if (body instanceof Blob) {
      return body
    }
    if (body && typeof body === 'object' && 'code' in body) {
      if (body.code === 0) {
        return body
      }
      if (body.code === 40100 && !response.config?._retried && !response.config?.skipAuthRefresh) {
        response.config._retried = true
        return refreshAccessToken()
          .then((token) => {
            response.config.headers.Authorization = `Bearer ${token}`
            return request(response.config)
          })
          .catch(() => {
            forceLogout()
            return Promise.reject(new Error(body.message || '登录已过期'))
          })
      }
      showError(body.message || '请求失败')
      if (body.code === 40100) {
        forceLogout()
      }
      return Promise.reject(new Error(body.message || '请求失败'))
    }
    return body
  },
  async (error) => {
    const status = error.response?.status
    const code = error.response?.data?.code
    const original = error.config
    if ((status === 401 || code === 40100) && original && !original._retried && !original.skipAuthRefresh && !isAuthCall(original.url)) {
      original._retried = true
      try {
        const token = await refreshAccessToken()
        original.headers = original.headers || {}
        original.headers.Authorization = `Bearer ${token}`
        return request(original)
      } catch (e) {
        await forceLogout()
        return Promise.reject(error)
      }
    }
    if (status === 401 || code === 40100) {
      await forceLogout()
    } else {
      showError(error.response?.data?.message || error.message || '网络异常')
    }
    return Promise.reject(error)
  }
)

export default request
