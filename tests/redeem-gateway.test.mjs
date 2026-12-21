import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import crypto from 'node:crypto'
import net from 'node:net'
import https from 'node:https'
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
// 行为基准：xhh-TL-modules@42b427d9；隔离生产账号/Redis/网络。
const { HttpsProxyAgent } = createRequire(new URL('../package.json', import.meta.url))('https-proxy-agent')
const sourceRoot = new URL(process.env.XHH_REDEEM_SOURCE_ROOT || '../', import.meta.url)
const read = name => fs.readFileSync(new URL(name, sourceRoot), 'utf8')
  .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm, '').replace(/export /g, '')
  .replace(/import\('https-proxy-agent'\)/g, 'Promise.resolve({ HttpsProxyAgent: globalThis.HttpsProxyAgent })')
  .replace(/import\('node:https'\)/g, 'Promise.resolve(globalThis.https)')
const client = read('utils/redeemClient.js')
const source = client + '\n' + read('apps/redeemCodes.js') + '\n({redeemCode,redeemCodes,requestJson})'
const SUBS = 'xhh:ycdk:auto:subs', SEEN = 'xhh:ycdk:seen'
const primary = 'hkrpg-api.mihoyo.com', fallback = 'public-operation-hkrpg.mihoyo.com'
function harness(responses = [], options = {}) {
  let now = 100000, enabled = true
  const requests = [], waits = [], values = new Map(), hashes = new Map(), proxyCalls = []
  const hash = key => { if (!hashes.has(key)) hashes.set(key, new Map()); return hashes.get(key) }
  const game = options.game || 'sr', biz = { gs: 'hk4e_cn', sr: 'hkrpg_cn', zzz: 'nap_cn' }[game]
  const accounts = options.accounts || [{ uid: '100000001', ltuid: '101', ck: 'account_id=101;cookie_token=fixture;' }]
  const fetch = async (url, request) => {
    const u = new URL(url)
    if (u.pathname.includes('getUserGameRoles')) return { ok: true, json: async () => ({ retcode: 0, data: { list: accounts.map(a => ({ game_biz: biz, game_uid: a.uid, region: 'fixture_region' })) } }) }
    requests.push({ url: u, request }); options.onExchange?.(h)
    const r = responses.shift() ?? { retcode: 0 }
    if (r.throw) throw r.throw
    return { ok: !r.status || r.status < 400, status: r.status || 200, headers: { get: name => r.headers?.[name] ?? null },
      json: async () => { if (r.jsonError) throw r.jsonError; return r.body ?? { retcode: r.retcode ?? 0, message: 'fixture' } } }
  }
  const context = vm.createContext({ URL, URLSearchParams, AbortController, AbortSignal, Buffer, crypto, process,
    Date: class extends Date { static now() { return now } }, setTimeout() { return 1 }, clearTimeout() {},
    sleep: async delay => { waits.push(delay); now += delay; options.onWait?.(h) }, fetch, mysReq: fetch,
    HttpsProxyAgent: class { destroy() {} }, https: { request(url) {
      proxyCalls.push(new URL(url).host)
      const req = new EventEmitter(); req.end = () => queueMicrotask(() => req.emit('error', options.proxyError || new Error('fixture proxy unavailable')))
      req.write = () => {}; req.destroy = () => {}; return req
    } },
    plugin: class { constructor(o) { Object.assign(this, o) } }, pluginPriority: (_k, value) => value,
    config: () => ({ redeem: enabled }), NoteUser: { create: async () => ({ mysUsers: {} }) },
    cookiePart: (s, k) => new RegExp('(?:^|;)\\s*' + k + '=([^;]+)').exec(s)?.[1] || '',
    findStokenEntry: () => null, stokenToCookie: async () => '', logger: { info() {}, warn() {}, error() {} },
    redis: { get: async k => values.get(k), set: async (k, v, o) => { if (o?.NX && values.has(k)) return null; values.set(k, v); return 'OK' },
      eval: async (_, { keys, arguments: a }) => { if (values.get(keys[0]) === a[0]) values.delete(keys[0]) },
      hGet: async (k, f) => hash(k).get(f), hSet: async (k, f, v) => hash(k).set(f, v), hGetAll: async k => Object.fromEntries(hash(k)) },
  }, { importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER })
  const api = vm.runInContext(source, context)
  const key = JSON.stringify(['bot', 'caller', game]), raw = JSON.stringify({ game, qq: 'caller', bot: 'bot' })
  const h = { api, requests, proxyCalls, waits, values, accounts, game, advance: ms => now += ms,
    disable: () => enabled = false, unsubscribe: () => hash(SUBS).delete(key),
    loseLock: () => { for (const k of values.keys()) if (k.includes(':lock:')) values.set(k, 'another-owner') },
    direct: code => api.redeemCode(game, { game_uid: '100000001', region: 'fixture_region' }, 'cookie-fixture', code || 'CODEA'),
    exchange: async (codes = ['CODEA', 'CODEB'], subscribe = false) => {
      if (subscribe) hash(SUBS).set(key, raw)
      return new api.redeemCodes().exchange({ game, qq: 'caller', accounts, codes, subscription: subscribe ? { key, raw } : null })
    } }
  return h
}
for (const game of ['gs', 'sr', 'zzz']) test('三游戏保留角色中文码网页请求头且禁止重定向 ' + game, async () => {
  const h = harness([], { game }); assert.equal((await h.direct('中文CODE')).retcode, 0); assert.equal(h.requests.length, 1)
  const { url, request } = h.requests[0]
  assert.equal(url.searchParams.get('uid'), '100000001'); assert.equal(url.searchParams.get('region'), 'fixture_region')
  assert.equal(url.searchParams.get('cdkey'), '中文CODE'); assert.equal(request.headers.Cookie, 'cookie-fixture')
  assert.ok(request.headers['User-Agent']); assert.equal(request.redirect, 'error'); assert.ok(request.signal)
})
for (const retcode of [-2003, -2017, -2001, -1033, -1035, -100, -2016, 999]) test('业务结果不切换重兑 ' + retcode, async () => {
  const h = harness([{ retcode }]); assert.equal((await h.direct()).retcode, retcode); assert.equal(h.requests.length, 1); assert.equal(h.proxyCalls.length, 0)
})
test('429切备用后跳过冷却入口，到期恢复主入口', async () => {
  const h = harness([{ status: 429 }]); await h.direct(); await h.direct('CODEB'); h.advance(59000); await h.direct('CODEC'); h.advance(1001); await h.direct('CODED')
  assert.deepEqual(h.requests.map(x => x.url.host), [primary, fallback, fallback, fallback, primary]); assert.equal(h.proxyCalls.length, 0)
})
for (const [label, value, delay] of [['秒数', '120', 120000], ['日期', new Date(190000).toUTCString(), 90000], ['非法', 'invalid', 60000], ['零', '0', 60000], ['负数', '-1', 60000]]) test('Retry-After冷却 ' + label, async () => {
  const h = harness([{ status: 429, headers: { 'retry-after': value } }]); await h.direct(); h.advance(delay - 1); await h.direct(); h.advance(2); await h.direct()
  assert.deepEqual(h.requests.map(x => x.url.host), [primary, fallback, fallback, primary])
})
for (const r of [{ status: 503 }, { jsonError: new SyntaxError('not json') }, { throw: new Error('reset') }, { throw: Object.assign(new Error('abort'), { name: 'AbortError' }) }, { body: { message: 'missing retcode' } }, { body: [] }]) test('非业务异常切备用 ' + JSON.stringify(r), async () => {
  const h = harness([r]); assert.equal((await h.direct()).retcode, 0); assert.deepEqual(h.requests.map(x => x.url.host), [primary, fallback])
})
test('全网关429明确报错且冷却时不发请求', async () => {
  const h = harness([{ status: 429 }, { status: 429 }]); await assert.rejects(h.direct(), e => e.code === 'REDEEM_GATEWAY' && /HTTP 429/.test(e.message))
  await assert.rejects(h.direct(), /HTTP 429/); assert.equal(h.requests.length, 2); assert.equal(h.proxyCalls.length, 0)
})
for (const [r, message] of [[{ status: 503 }, /HTTP 503/], [{ jsonError: new SyntaxError('not json') }, /返回异常/], [{ throw: new Error('reset') }, /连接失败/], [{ throw: Object.assign(new Error('abort'), { name: 'AbortError' }) }, /超时/]]) test('全部网关故障分类 ' + message, async () => {
  const h = harness([r, r], { proxyError: r.throw }); await assert.rejects(h.direct(), e => e.code === 'REDEEM_GATEWAY' && message.test(e.message))
})
test('全网关故障暂停所有账号后续码，不计次数且解锁', async () => {
  const accounts = [{ uid: '100000001', ltuid: '101', ck: 'account_id=101;cookie_token=fixture;' }, { uid: '100000002', ltuid: '101', ck: 'account_id=101;cookie_token=fixture;' }]
  const h = harness([{ status: 429 }, { status: 429 }], { accounts }); const lines = await h.exchange()
  assert.equal(h.requests.length, 2); assert.equal(lines.length, 1); assert.match(lines[0], /HTTP 429.*本批兑换已暂停/)
  assert.equal([...h.values.keys()].filter(k => /:CODE[AB]$/.test(k)).length, 0); assert.equal([...h.values.keys()].some(k => k.includes(':lock:')), false)
})
test('网络失败不累计业务次数，下轮自动仍可成功', async () => {
  const h = harness([{ throw: new Error('reset') }, { throw: new Error('reset') }, { retcode: 0 }]); await h.exchange(['CODEA'], true); await h.exchange(['CODEA'], true)
  assert.equal(h.requests.length, 3); const state = JSON.parse(h.values.get(`${SEEN}:sr:100000001:CODEA`)); assert.equal(state.done, true); assert.equal(state.attempts, 1)
})
test('旧纯网络失败恢复，已成功与业务失败上限保留', async () => {
  const h = harness(); h.values.set(`${SEEN}:sr:100000001:CODEA`, JSON.stringify({ done: false, attempts: 3, retcode: null }))
  h.values.set(`${SEEN}:sr:100000001:CODEB`, JSON.stringify({ done: true, attempts: 1, retcode: 0 }))
  h.values.set(`${SEEN}:sr:100000001:CODEC`, JSON.stringify({ done: false, attempts: 3, retcode: 999 }))
  await h.exchange(['CODEA', 'CODEB', 'CODEC'], true); assert.deepEqual(h.requests.map(x => x.url.searchParams.get('cdkey')), ['CODEA'])
  assert.equal(JSON.parse(h.values.get(`${SEEN}:sr:100000001:CODEA`)).attempts, 1)
})
test('-2016等待后仅重试一次，成功继续且只计一轮', async () => {
  const h = harness([{ retcode: -2016 }, { retcode: 0 }, { retcode: 0 }]); const lines = await h.exchange()
  assert.deepEqual(h.requests.map(x => x.url.searchParams.get('cdkey')), ['CODEA', 'CODEA', 'CODEB']); assert.deepEqual(h.waits, [6500, 6500]); assert.equal(lines.length, 2)
  assert.equal(JSON.parse(h.values.get(`${SEEN}:sr:100000001:CODEA`)).attempts, 1)
})
test('-2016持续时请求两次且停止后续码', async () => {
  const h = harness([{ retcode: -2016 }, { retcode: -2016 }]); const lines = await h.exchange(); assert.equal(h.requests.length, 2); assert.equal(lines.length, 1); assert.match(lines[0], /兑换冷却中/)
})
for (const [name, action] of [['取消订阅', h => h.unsubscribe()], ['关闭模块', h => h.disable()], ['锁失效', h => h.loseLock()]]) test('冷却期间' + name + '停止重试', async () => {
  const h = harness([{ retcode: -2016 }], { onWait: action }); await h.exchange(['CODEA', 'CODEB'], true); assert.equal(h.requests.length, 1)
  if (name === '锁失效') assert.equal([...h.values.values()].includes('another-owner'), true)
})
test('本机真实CONNECT黑洞按预算取消且回收连接', { timeout: 2500 }, async () => {
  const sockets = new Set()
  let accepted = 0, connects = 0, closed = 0
  const server = net.createServer(s => {
    accepted++; sockets.add(s)
    let header = '', observed = false
    s.on('data', chunk => {
      header += chunk.toString()
      if (!observed && header.startsWith('CONNECT ') && header.includes('\r\n\r\n')) { observed = true; connects++ }
    })
    s.on('close', () => { sockets.delete(s); closed++ })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const context = vm.createContext({ URL, URLSearchParams, AbortController, AbortSignal, Buffer, setTimeout, clearTimeout, https, HttpsProxyAgent, process, logger: {},
      mysReq: async () => { throw new Error('unexpected mysReq') }, fetch: async () => { throw new Error('fixture reset') } },
    { importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER })
    const code = client.replace(/const REDEEM_TIMEOUT = 25000/, 'const REDEEM_TIMEOUT = 80')
      .replace(/const WARP_PROXY = .*$/m, `const WARP_PROXY = 'http://127.0.0.1:${server.address().port}'`)
    const api = vm.runInContext(code + '\n({requestJson})', context)
    const start = performance.now()
    let deadline
    try {
      await assert.rejects(Promise.race([
        api.requestJson('https://public-operation-hkrpg.mihoyo.com/common/apicdkey/api/webExchangeCdkey'),
        new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('探针强制结束：CONNECT握手超出预算')), 500) }),
      ]), /请求超时|timeout/i)
    } finally { clearTimeout(deadline) }
    assert.ok(performance.now() - start < 1200)
    assert.equal(accepted, 1, '必须真实连接代理')
    assert.equal(connects, 1, '必须实际发送 CONNECT，避免空转假绿')
    await new Promise(resolve => setTimeout(resolve, 30)); assert.equal(sockets.size, 0, '代理连接未回收')
    assert.equal(closed, accepted, '全部已接入连接须关闭')
  } finally { for (const socket of sockets) socket.destroy(); await new Promise(resolve => server.close(resolve)) }
})
