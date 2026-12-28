import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../apps/balance.js', import.meta.url), 'utf8')
  .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"]\s*$/gm, '').replace(/export /g, '')

function harness({ accounts = [{ uid: '100000001', ltuid: '101', ck: '' }], gsAccounts = [{ uid: '200000001', ltuid: '101', ck: '' }], cred = { stuid: '101', stoken: 'fixture-stoken', mid: 'fixture-mid' }, balance = { jade: 1946, shard: 12, pass: 3, specialPass: 31, starLight: 7, embers: 5 }, gsBalance = { primogems: 8266, crystals: 0, intertwined: 11, acquaint: 14, starglitter: 3, stardust: 135 }, gsError = null } = {}) {
  const values = new Map()
  const calls = []
  const gsCalls = []
  const replies = []
  const context = vm.createContext({
    JSON, String, Number, Object, Map, Promise, Error,
    plugin: class { constructor(o) { Object.assign(this, o) } },
    pluginPriority: (_k, v) => v,
    config: () => ({ reply_quote: false }),
    NoteUser: { create: async () => ({ mysUsers: (accounts.length || gsAccounts.length) ? { '101': { uids: { sr: accounts.map(a => a.uid), gs: gsAccounts.map(a => a.uid) }, ck: '' } } : {} }) },
    findStokenEntry: () => cred,
    cookiePart: (s, k) => new RegExp('(?:^|;)\\s*' + k + '=([^;]+)').exec(s)?.[1] || '',
    getSrBalance: async args => { calls.push(args); return balance },
    getGsBalance: async args => { gsCalls.push(args); if (gsError) throw new Error(gsError); return gsBalance },
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    redis: { get: async k => values.get(k), set: async (k, v, o) => { values.set(k, v); return 'OK' }, del: async k => values.delete(k) },
  })
  const api = vm.runInContext(source + '\n({balance})', context)
  const event = msg => ({ msg, user_id: 'caller', self_id: 'bot', isGroup: false, reply: async t => replies.push(t) })
  return { api, event, calls, gsCalls, replies, values }
}

test('星琼余额先确认再登录，确认后返回余额', async () => {
  const h = harness()
  const plugin = new h.api.balance()
  await plugin.ask(h.event('#星琼余额'))
  assert.equal(h.calls.length, 0)
  assert.match(h.replies[0], /确认查询/)
  await plugin.confirm(h.event('确认查询'))
  assert.equal(h.calls.length, 1)
  assert.match(h.replies[1], /星琼：1946/)
  assert.match(h.replies[1], /星轨通票：3/)
  assert.match(h.replies[1], /星轨专票：31/)
  assert.match(h.replies[1], /古老梦华：12/)
  assert.match(h.replies[1], /未熄的星芒：7/)
  assert.match(h.replies[1], /未熄的余烬：5/)
})

test('没有绑定账号时提示扫码登录', async () => {
  const h = harness({ accounts: [] })
  const plugin = new h.api.balance()
  await plugin.ask(h.event('#星铁余额'))
  assert.match(h.replies[0], /扫码登录/)
  assert.equal(h.calls.length, 0)
})

test('原石余额先确认再登录，确认后返回原神余额', async () => {
  const h = harness()
  const plugin = new h.api.balance()
  await plugin.gsAsk(h.event('#原石余额'))
  assert.equal(h.gsCalls.length, 0)
  assert.match(h.replies[0], /确认查询/)
  await plugin.confirm(h.event('确认查询'))
  assert.equal(h.gsCalls.length, 1)
  assert.match(h.replies[1], /原石：8266/)
  assert.match(h.replies[1], /创世结晶：0/)
  assert.match(h.replies[1], /纠缠之缘：11/)
  assert.match(h.replies[1], /相遇之缘：14/)
  assert.match(h.replies[1], /无主的星辉：3/)
})

test('原石余额没有绑定原神账号时提示扫码登录', async () => {
  const h = harness({ gsAccounts: [] })
  const plugin = new h.api.balance()
  await plugin.gsAsk(h.event('#原石余额'))
  assert.match(h.replies[0], /扫码登录/)
  assert.equal(h.gsCalls.length, 0)
})

test('原石余额登录失败时给出失败原因', async () => {
  const h = harness({ gsError: '原神登录被拒绝（-1）' })
  const plugin = new h.api.balance()
  await plugin.gsAsk(h.event('#原石余额'))
  await plugin.confirm(h.event('确认查询'))
  assert.match(h.replies[1], /查询失败（原神登录被拒绝（-1））/)
})

test('确认后过期或已消费时不再执行', async () => {
  const h = harness()
  const plugin = new h.api.balance()
  assert.equal(await plugin.confirm(h.event('确认查询')), false)
  assert.equal(h.calls.length, 0)
})
