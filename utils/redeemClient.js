/**
 * 三游戏兑换码：码源抓取与兑换请求。
 *
 * 移植自 xhh-TL（cchanlan）的 utils/redeemClient.js（提交 4ae715d + 23eae30）。
 * 兑换网关与冷却移植自 xhh-TL-modules 兑换2.1.9（42b427d9）。
 * 保留本地官方码源、mysReq 与直连/WARP 路由；代理建隧道也纳入全程超时。
 *
 * 码源只有官方一处：米游社官方账号的前瞻直播帖 → act_id → miyolive 拿 code_ver → refreshCode。
 * 上游原本还接 db.hashblen.com/codes，那是国际服汇总（STARRAILGIFT / ZENLESSGIFT 这类英文常驻码），
 * 国服用不上，已整条移除；自动兑换只认官方前瞻源（23eae30 的修正）。
 *
 * 国服兑换码原神与星铁早就改用中文了（如「坏灭肇始之时」），所以码的合法字符必须含汉字：
 * 只按 [A-Z0-9] 过滤会把真码全部丢掉，表现成「永远取不到码」。
 */
import mysReq from './mysReq.js'

export const GAMES = {
  gs: { biz: 'hk4e_cn', host: 'https://hk4e-api.mihoyo.com', name: '原神', source: 'genshin', official: '75276539', gid: 2 },
  sr: { biz: 'hkrpg_cn', host: 'https://hkrpg-api.mihoyo.com', fallbackHosts: ['https://public-operation-hkrpg.mihoyo.com'], name: '星铁', source: 'hsr', official: '80823548', gid: 6 },
  zzz: { biz: 'nap_cn', host: 'https://public-operation-nap.mihoyo.com', name: '绝区零', source: 'zzz', official: '152039148', gid: 8 },
  // 星布谷地只有网页兑换接口，没有官方前瞻直播码源（official 留空 → 自动兑换不下发码）
  xbgd: { biz: 'hyg_cn', host: 'https://hyg-sdk.mihoyo.com', name: '星布谷地', source: 'xbgd', official: '', gid: 10 },
}

/** 兑换码状态保留 7 天：足够覆盖一个版本的码，又不会把 redis 撑大 */
export const SEEN_TTL = 7 * 24 * 3600

/** 这些返回码代表「这个号对这个码已经有结论」，不必再试 */
export const TERMINAL = new Set([0, -2001, -2003, -2017, -2018])

/** 常驻码（新手礼包之类）不进「近期收录」列表，否则每次都被当成新码兑一遍 */
const PERMANENT_CODES = new Set(['GENSHINGIFT', 'STARRAILGIFT', 'ZENLESSGIFT'])

/** 国服码：中文（原神/星铁现状）或英文数字（旧码与国际服） */
const CODE_RE = /^[\u4e00-\u9fa5A-Za-z0-9]{2,64}$/

export const MESSAGES = {
  0: '兑换成功，奖励请到游戏内邮箱领取',
  '-2001': '兑换码已过期',
  '-2003': '无效的兑换码',
  '-2016': '兑换冷却中，请稍后再试',
  '-2017': '该兑换码已被使用',
  '-2018': '该兑换码已被使用',
  '-1071': '请发送 #扫码登录 后再试',
  '-1033': '请发送 #扫码登录 后再试',
  '-1035': '请稍后再试',
  '-100': '请发送 #扫码登录 后再试',
}

/** 星布谷地前缀对齐社区插件 Petitopia/Planet-Plugin 的 rulePrefix：p / P / planet（大小写） / #星布谷地 / #星布 / #杏鲍菇 */
const XBGD_PREFIX = '(?:[pP](?![A-Za-z])|[pP][lL][aA][nN][eE][tT](?![A-Za-z])|#?(?:星布谷地|星布|杏鲍菇))'
/**
 * #使用兑换码 / *使用兑换码 / %使用兑换码
 * #原神使用兑换码 …（TRSS loader 会把 *x/%x 改写成 #星铁x/#绝区零x，见项目 AGENTS.md）
 */
export const COMMAND_REG = `^\\s*(?:([#*%])(?:(原神|星铁|绝区零))?|(${XBGD_PREFIX}))(使用兑换码|兑换码使用|自动兑换码)([\\s\\S]*)$`

export function parseCommand(msg) {
  const m = String(msg || '').match(new RegExp(COMMAND_REG))
  if (!m) return null
  const game = ({ 原神: 'gs', 星铁: 'sr', 绝区零: 'zzz' })[m[2]] || ({ '#': 'gs', '*': 'sr', '%': 'zzz' })[m[1]] || (m[3] ? 'xbgd' : '')
  if (!game) return null
  const arg = m[5].trim()
  if (m[4] === '自动兑换码') {
    const action = !arg || arg === '开启' ? 'on' : arg === '关闭' ? 'off' : arg === '状态' ? 'status' : 'usage'
    return { game, action }
  }
  const codes = arg ? [...new Set(arg.toUpperCase().split(/[\s,，;；]+/))] : null
  if (codes && (codes.length > 20 || codes.some(c => !CODE_RE.test(c)))) return { game, action: 'usage' }
  return { game, action: 'redeem', codes }
}

/** 兑换请求直连；只有连接/超时故障换 WARP。HTTP 错误交给主备网关处理，
 *  尤其不能在 429 后经可能回退直连的桥反复撞同一入口。 */
const REDEEM_HOSTS = new Set(Object.values(GAMES).flatMap(g => [g.host, ...(g.fallbackHosts || [])]).map(host => new URL(host).hostname))
const WARP_PROXY = process.env.XHH_WARP_PROXY || 'http://127.0.0.1:8118'
const REDEEM_TIMEOUT = 25000
const requestError = (kind, message, details = {}) => Object.assign(new Error(message), { kind, ...details })
function retryAfterMs(value) {
  if (value == null || String(value).trim() === '') return 60000
  const seconds = Number(value)
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now()
  return Number.isFinite(delay) && delay > 0 ? Math.min(24 * 3600000, delay) : 60000
}
function networkError(error, signal) {
  if (signal?.aborted || ['AbortError', 'TimeoutError'].includes(error?.name)) return requestError('timeout', '接口请求超时')
  return error.kind ? error : requestError('network', error?.message || '接口连接失败')
}
function responseError(status, headers) {
  return requestError('http', `HTTP ${status}`, {
    status, retryAfter: status === 429 ? retryAfterMs(headers?.get?.('retry-after') ?? headers?.['retry-after']) : 0,
  })
}
function checkJson(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw requestError('invalid', '接口返回格式异常')
  return data
}
async function directJson(url, { method = 'GET', headers, body } = {}) {
  const signal = AbortSignal.timeout(REDEEM_TIMEOUT)
  try {
    const res = await fetch(url, { method, headers, body, signal, redirect: 'error' })
    if (!res.ok) {
      res.body?.cancel?.().catch(() => {})
      throw responseError(res.status, res.headers)
    }
    let data
    try { data = await res.json() }
    catch (error) {
      if (signal.aborted || ['AbortError', 'TimeoutError'].includes(error.name)) throw error
      throw requestError('invalid', '接口返回的内容不是有效 JSON')
    }
    return checkJson(data)
  } catch (error) { throw networkError(error, signal) }
}

/** 同一个 AbortSignal 同时绑定请求和代理 TCP/TLS 连接，覆盖 CONNECT 尚无响应的阶段。 */
async function warpJson(url, { method = 'GET', headers, body } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REDEEM_TIMEOUT)
  let agent
  try {
    const [{ HttpsProxyAgent }, https] = await Promise.all([import('https-proxy-agent'), import('node:https')])
    if (controller.signal.aborted) throw requestError('timeout', '接口请求超时')
    agent = new HttpsProxyAgent(WARP_PROXY, { signal: controller.signal })
    return await new Promise((resolve, reject) => {
      const req = https.request(url, { method, headers, agent, signal: controller.signal }, res => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          const error = responseError(res.statusCode, res.headers)
          res.destroy()
          reject(error)
          return
        }
        let buf = ''
        let bytes = 0
        res.setEncoding('utf8')
        res.on('data', chunk => {
          bytes += Buffer.byteLength(chunk)
          if (bytes > 2 * 1024 * 1024) {
            req.destroy(requestError('invalid', '接口响应过大'))
            return
          }
          buf += chunk
        })
        res.on('error', reject)
        res.on('aborted', () => reject(requestError('network', '接口连接中断')))
        res.on('end', () => {
          try {
            let data
            try { data = JSON.parse(buf) }
            catch (_) { throw requestError('invalid', '接口返回的内容不是有效 JSON') }
            resolve(checkJson(data))
          } catch (error) { reject(error) }
        })
      })
      req.on('error', reject)
      if (body !== undefined && body !== null) req.write(body)
      req.end()
    })
  } catch (error) { throw networkError(error, controller.signal) }
  finally {
    clearTimeout(timer)
    // 成功、拒绝 CONNECT、半途断流都取消未完成的底层连接。
    controller.abort()
    agent?.destroy()
  }
}

/** 官方码源与角色查询沿用 mysReq；兑换网关直连加有限 WARP 兜底。 */
export async function requestJson(url, options = {}) {
  const host = new URL(url).hostname
  if (REDEEM_HOSTS.has(host)) {
    try { return await directJson(url, options) }
    catch (error) {
      if (!['network', 'timeout'].includes(error.kind)) throw error
      globalThis.logger?.warn?.(`[xhh][兑换码] ${host} 直连失败（${error.message}），改走 WARP 出口重试一次`)
      try { return await warpJson(url, options) }
      catch (second) {
        throw Object.assign(new Error(`${host} 直连失败（${error.message}），WARP 也失败（${second.message}）`), {
          kind: second.kind, status: second.status, retryAfter: second.retryAfter,
        })
      }
    }
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)
  try {
    let res
    try {
      res = await mysReq(url, { ...options, signal: controller.signal })
    } catch (err) {
      // 超时/abort 的 err.message 只有「请求已取消」，带上域名才定位得到是哪个接口
      throw new Error(`${host} ${err?.message || err}`)
    }
    if (!res?.ok) throw new Error(`${host} HTTP ${res?.status}`)
    const data = await res.json()
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(`${host} 接口返回格式异常`)
    return data
  } finally {
    clearTimeout(timer)
  }
}

function check(data) {
  if (data.retcode !== 0) throw new Error(`接口返回 retcode=${data.retcode}`)
  return data.data
}

/** 只要最近 7 天内新增的码：更早的基本都过期了，还占冷却 */
function recent(time, now) {
  const t = Number(time)
  return Number.isFinite(t) && t > 0 && t <= now + 300 && t >= now - SEEN_TTL
}

export function normalizeCodes(rows, now = Math.floor(Date.now() / 1000)) {
  const codes = new Map()
  for (const row of rows || []) {
    const code = String(row?.code || '').trim().toUpperCase()
    if (!CODE_RE.test(code) || PERMANENT_CODES.has(code) || !recent(row.added_at, now)) continue
    if (!codes.has(code)) codes.set(code, { code, added_at: Number(row.added_at) })
  }
  return [...codes.values()]
}

const cache = new Map()

function cached(key, fn) {
  const old = cache.get(key)
  if (old && old.until > Date.now()) return old.promise
  const entry = { until: Date.now() + 5 * 60000 }
  entry.promise = fn().catch(err => {
    if (cache.get(key) === entry) cache.delete(key)
    throw err
  })
  cache.set(key, entry)
  return entry.promise
}

/**
 * 官方前瞻直播码：先找官方号最近的前瞻帖里的 act_id，
 * 找不到再从米游社首页导航兜底，最后查 miyolive 是否开播（remain>0 表示还没放码）。
 */
async function official(game) {
  const g = GAMES[game]
  if (!g?.official) return []
  const posts = check(await requestJson(`https://bbs-api.mihoyo.com/painter/api/user_instant/list?offset=0&size=20&uid=${g.official}`))
  if (!Array.isArray(posts?.list)) throw new Error('官方帖子结构异常')
  const now = Math.floor(Date.now() / 1000)
  let act = ''
  let created = 0
  for (const item of posts.list) {
    const post = item?.post?.post
    if (!recent(post?.created_at, now)) continue
    const id = String(post.structured_content || '').match(/act_id=([a-zA-Z0-9]+)/)?.[1]
    if (id && Number(post.created_at) > created) {
      act = id
      created = Number(post.created_at)
    }
  }
  if (!act) {
    const nav = check(await requestJson(`https://bbs-api.miyoushe.com/apihub/api/home/new?gids=${g.gid}&parts=1%2C3%2C4`))
    const item = nav?.navigator?.find(x => /前瞻|特别节目/.test(x.name || '') && /act_id=/.test(x.app_path || ''))
    act = item?.app_path?.match(/act_id=([a-zA-Z0-9]+)/)?.[1]
  }
  if (!act) return []
  const headers = { 'x-rpc-act_id': act }
  const live = check(await requestJson('https://api-takumi.mihoyo.com/event/miyolive/index', { headers }))?.live
  if (!live) throw new Error('官方直播结构异常')
  if (Number(live.remain) > 0) return []
  const q = new URLSearchParams({ version: String(live.code_ver), time: String(now) })
  const data = check(await requestJson(`https://api-takumi-static.mihoyo.com/event/miyolive/refreshCode?${q}`, { headers }))
  if (!Array.isArray(data?.code_list)) throw new Error('官方码表结构异常')
  return normalizeCodes(data.code_list.map(x => ({ code: x.code, added_at: Number(x.to_get_time) || created })), now)
}

/** 自动兑换只允许官方前瞻源；独立缓存，不回退社区或手动取码结果。 */
export async function getAutoCodes(game) {
  return cached('auto-live:' + game, () => official(game))
}

export async function getCodes(game) {
  return cached(`codes:${game}`, async () => {
    let rows
    try {
      rows = await official(game)
    } catch (err) {
      globalThis.logger?.warn?.(`[xhh][兑换码] ${game}/官方码源失败: ${err.message}`)
      throw err
    }
    return normalizeCodes(rows)
  })
}

/** 用 ck 查该账号在这款游戏下的角色（兑换要 region + game_uid） */
export async function getRoles(game, ck) {
  const data = await requestJson(`https://api-takumi.mihoyo.com/binding/api/getUserGameRolesByCookie?game_biz=${GAMES[game].biz}`, { headers: { Cookie: ck } })
  if (data.retcode !== 0) return { retcode: data.retcode, roles: [] }
  if (!Array.isArray(data.data?.list)) throw new Error('绑定角色结构异常')
  return { retcode: 0, roles: data.data.list.filter(r => r.game_biz === GAMES[game].biz && r.game_uid && r.region) }
}

// 沿用已验证的网页请求头；主备网关使用同一角色与凭据。
const webHeaders = ck => ({
  Cookie: ck,
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36',
  Referer: 'https://webstatic.mihoyo.com/',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'zh-CN,zh;q=0.9',
})

// 协议兑换只认 authkey，不带 Cookie。
const protocolHeaders = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36',
  Referer: 'https://webstatic.mihoyo.com/',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'zh-CN,zh;q=0.9',
}

// 网关冷却在本进程的账号/手动/自动任务间共用，到期后恢复原优先级。
const gatewayCooldowns = new Map()
const exchangeHosts = g => [g.host, ...(g.fallbackHosts || [])]
function gatewayError(failures) {
  const limited = failures.filter(error => error.status === 429)
  const kinds = new Set(failures.map(error => error.kind))
  let message = '兑换网关暂不可用，请稍后再试'
  if (limited.length === failures.length) message = '兑换网关限流（HTTP 429），请稍后再试'
  else if (limited.length) message = '兑换网关暂不可用（部分网关限流 HTTP 429），请稍后再试'
  else if (kinds.size === 1) {
    if (kinds.has('timeout')) message = '兑换请求超时，请稍后再试'
    else if (kinds.has('network')) message = '兑换网关连接失败，请稍后再试'
    else if (kinds.has('invalid')) message = '兑换接口返回异常，请稍后再试'
    else if (kinds.has('http')) message = `兑换服务暂不可用（HTTP ${failures[0].status}），请稍后再试`
  }
  return Object.assign(new Error(message), { code: 'REDEEM_GATEWAY', failures })
}
/** 星铁协议兑换：authkey 由游戏登录会话签发，走 exchangeCdkey；网页 webExchangeCdkey 已全局限流 429。 */
async function redeemSrByAuthkey(role, authkey, code, gameVersion) {
  const host = GAMES.sr.fallbackHosts[0]
  if ((gatewayCooldowns.get(host) || 0) > Date.now()) throw gatewayError([{ kind: 'http', status: 429 }])
  const q = new URLSearchParams({
    sign_type: '2', auth_appid: 'apicdkey', authkey_ver: '1',
    cdkey: code, lang: 'zh-cn', device_type: 'pc',
    game_version: gameVersion || 'CNPRODWin4.8.0', plat_type: 'pc',
    game_biz: GAMES.sr.biz, authkey,
  })
  try {
    const data = await requestJson(`${host}/common/apicdkey/api/exchangeCdkey?${q}`, { headers: protocolHeaders })
    if (!Number.isFinite(data.retcode)) throw requestError('invalid', '兑换结果缺少数值 retcode')
    globalThis.logger?.info?.(`[xhh][兑换码] ${role.game_uid}/${code} exchangeCdkey retcode=${data.retcode} message=${String(data.message || '').slice(0, 200)}`)
    return { retcode: data.retcode, msg: MESSAGES[data.retcode] || '兑换失败，请稍后再试' }
  } catch (error) {
    if (error.status === 429) gatewayCooldowns.set(host, Date.now() + error.retryAfter)
    globalThis.logger?.warn?.(`[xhh][兑换码] 星铁 ${host} exchangeCdkey 不可用：${error.message}`)
    throw gatewayError([{ kind: error.kind || 'network', status: error.status }])
  }
}

export async function redeemCode(game, role, ck, code, auth = null) {
  if (game === 'sr' && auth?.authkey) return redeemSrByAuthkey(role, auth.authkey, code, auth.version)
  const g = GAMES[game]
  const q = new URLSearchParams({ uid: String(role.game_uid), region: role.region, cdkey: code, game_biz: g.biz, lang: 'zh-cn' })
  const failures = []
  for (const host of exchangeHosts(g)) {
    if ((gatewayCooldowns.get(host) || 0) > Date.now()) {
      failures.push({ kind: 'http', status: 429 })
      continue
    }
    try {
      const data = await requestJson(`${host}/common/apicdkey/api/webExchangeCdkey?${q}`, { headers: webHeaders(ck) })
      if (!Number.isFinite(data.retcode)) throw requestError('invalid', '兑换结果缺少数值 retcode')
      // 数值业务结果即本次兑换的结论，成功、已用及登录异常都不能再换网关重兑。
      globalThis.logger?.info?.(`[xhh][兑换码] ${game}/${role.game_uid}/${code} @${host} retcode=${data.retcode} message=${String(data.message || '').slice(0,200)}`)
      return { retcode: data.retcode, msg: MESSAGES[data.retcode] || '兑换失败，请稍后再试' }
    } catch (error) {
      if (error.status === 429) gatewayCooldowns.set(host, Date.now() + error.retryAfter)
      failures.push({ kind: error.kind || 'network', status: error.status })
      globalThis.logger?.warn?.(`[xhh][兑换码] ${game} ${host} 不可用：${error.message}`)
    }
  }
  throw gatewayError(failures)
}
