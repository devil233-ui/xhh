/**
 * 原神（官服）协议登录：临时登录游戏读取原石 / 创世结晶 / 纠缠之缘 / 相遇之缘 / 无主的星辉。
 *
 * 流程与官方客户端一致：
 *   1. 用已保存的 stoken 走米哈游 SDK 扫码链路换 combo_token
 *   2. query_cur_region 取区服信息与网关票据（gate ticket）
 *   3. 与游戏网关 KCP 握手 → GetPlayerTokenReq → GetPlayerTokenRsp（换会话密钥）
 *   4. PlayerLoginReq → 收 PlayerDataNotify / PlayerStoreNotify，读出货币与物品
 *
 * 登录会让同账号正在玩的会话掉线，调用方必须先让用户确认。
 */
import crypto from 'node:crypto'
import dgram from 'node:dgram'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { __internals } from './srAuthkey.js'

const { encode, parse, ec2b, Mt64 } = __internals

/** 当前适配的游戏版本（大版本更新后要同步这几项） */
const VERSION = 'CNRELWin7.3.0'
const CLIENT_VERSION = 'CNRELWin7.3.0_R50170760_S50181778_D50196918'
const DISPATCH_SEED = '84d849f9e107a4a9'
const DISPATCH_KEY = `-----BEGIN ENCRYPTED PRIVATE KEY-----
MIIFNTBfBgkqhkiG9w0BBQ0wUjAxBgkqhkiG9w0BBQwwJAQQr1o+jUhDEyqTvz/t
3h7i7AICCAAwDAYIKoZIhvcNAgkFADAdBglghkgBZQMEASoEEN9joB38c/6YV89t
e9AGISIEggTQCyw/BLN7td6g6LQ8vn7sbhm8d215x1/qtONKW24EMs4p9G6aZ04A
YXxl6k6zGpBwcIP4KQHgXZ4QLMLCo3yk38Wyhkz2eHTx+YMGNOkLNIYG2O9QgY6v
n8Y4tbp5jx4Q8iZ5PBX1XenmNXviMckmoGwwnN75zCKJCskKZDv86V8P8Twh328p
Y5ZS2ZwpSXT9Y2IoCheZ9Mc37XXjrpxGNDaPNDYxIKtqHI0cbV+M70ZBJQ+RW8Rd
Grl7BL/Ky+AnsSbLkCKKVWrnVXdAlXgp34HQrYHPnmb0oGKU7w2UeBLC2eIrvq3K
QIRf/mz02Le+5PEPcreB7GyQA7dPvEOqY2WegsnidLcDhmxPc/y7Xs/AMCe3d4pU
Sz0hiGGP5ElRSuAjiu6tCUkTIBHUY7JR4CB6Z5SDnJGVLpONrr8meHKC+U5vqTUf
RPpYeNjJv7LMEgUvivys/eGSwCT0Bq+E/gxyLwzre7LI8W5KtHs1ulbvOGhptW+o
avZanxP8wSCSc/ckH7Wac1qtDDXetywvhzHIKu3ooPxuP02fXSbxvSmYsoEa5Ueh
1sWca/6J744l994lPL6FjgtSJ/SuMmZefjdbOYQt0MGNAbndSU414ueabhFgdUu+
/gqM/ztKBkKTP4EITzBq+l1EUJtGg26RVYsTZLqDx+kiemT7VlnPdPEPkZa4PLXW
nPWD5abPWoq5CE1NJLlgfx8mfy4iTqxc9m3NypLwFOEP87A35MZ55DZgZ5YOQa7F
T8X+tWLU96EBsq7VQPmdvT8oTgNVXx0yoGYUwzQuzej1mfQeUsM2VjVh5T05yyuf
ZVyXx5RsuxN8/mDP9obKDPMeteLntA3cUIUu2pcdxg65PeQ4MCcvnsJZfdEUDSZx
EoIK2rVAx1Wz4ELAlR+eLSNMinN0Xl9SzXnKhC+ZrobcnMeCYp9sB9LxtiLsYby7
/mFoInSM0Mtvl/+cgaGKdsnjgEb0zkLqNQhvpXaZnEielCuOnscT30TJWLl3Dqh0
DyYZ11AgzuS1/FXX4X8fJw9OUU1R8lqaQqT9yMH3hmBk79ejQfIphMyUkPC8gZ2v
GiXTvC5VsH7tKxmoI/bS0MfSLpV4QsRf4AS/hEHu+iphLLsRmUzTJS3W+qxQxsOa
QZzHHDitedkfZSxLck5amZOHWBGMF20eb4qUaq1tYZ3gVZGeB8Y3TzWYujtlSKYH
fZ9NBCiW8GgwFRTMyjs1QIghWhMKj+/Mq+jI5ZZr0fGN06/HoSCZ4o7gO+8yXUM/
qUYml61pX+rip81hVn+DTJGhTwQON0HhbSqjJRlTPpaxr2H0dTm1hehjQCTO6KUn
nS9MSYIu4e3J98sXwei6MjqiSf7izoTu2tt/3supivIlXNGlmPC92L7aShXG9JFp
NY6lLdNbLKa1c5IPnwt953m+dypliwyCBX/7Ele2qty/49ktv9s7sR4vPcnTJUNI
pNeGEGnAY5FE54QyLfYiznR2C/siZihN/q/hIvjgHkmVQO94XUy+nTCm0OO1tyFd
l39JkUHlr3TVvf+C8rhLKxuNq35Oa9RD2wZJ68r/tbU7mznKWf1c7Pj1zA6gq4Gf
myAkxixwspq/K2TSy/gOlZja1HtO7qLrWXeNW2FgPZeTvURNuurvmto=
-----END ENCRYPTED PRIVATE KEY-----
`
/** 解 GetPlayerTokenRsp 253 字段（服务端随机种子）用的客户端私钥 */
const CLIENT_KEY = `-----BEGIN RSA PRIVATE KEY-----
MIIEpAIBAAKCAQEAyaxqjPJP5+Innfv5IdfQqY/ftS++lnDRe3EczNkIjESWXhHS
OljEw9b9C+/BtF+fO9QZL7Z742y06eIdvsMPQKdGflB26+9OZ8AF4SpXDn3aVWGr
8+9qpB7BELRZI/Ph2FlFL4cobCzMHunncW8zTfMId48+fgHkAzCjRl5rC6XT0Yge
6+eKpXmF+hr0vGYWiTzqPzTABl44WZo3rw0yurZTzkrmRE4kR2VzkjY/rBnQAbFK
KFUKsUozjCXvSag4l461wDkhmmyivpNkK5cAxuDbsmC39iqagMt9438fajLVvYOv
pVs9ci5tiLcbBtfB4Rf/QVAkqtTm86Z0O3e7DwIDAQABAoIBAQCyma226vTW35LE
N5zXWuAg+hhcxk6bvofWMUMXKvGF/0vHPTMXlvuSkDeDNa4vBivneRthBNPMgb3q
DuTWxrogQMOOI8ZdhY3DFexfDvcQD2anDJuSqSmg9Nd36q+yxk3xIoXB5Ilo23dd
vTnJXHhsBNovv7zRLO134cAHFqDoKzt5EEHre0skUcn6HjHOek6c53jvpKr5LSrr
iwx5gMuY/7ZSIUDo9WGY70qbQFGY6bOlX9x8uNjcFF+7SztEVQ+vhJ/+7EvwqaJr
ysweo0l91TKM9WaMuwoucKeceVWuynEw6GGTw8UTLtltekLGe6bS8YxY8fVwnKkT
RwJYwAJRAoGBAP2rhcfOA+1Ja37hUHKebfp9rHsex4+pGyt3Kdu7WdqOn4sexmya
BuiHQcUchPDVla/ruQZ20+8LHgzBDo0m8sY7gpf715UV9NSVIRD0wu26SKRklOFz
J4HBOwU9hBGLSnRUJzyvVlt5O7E9hAv61SCrvWBEcow2YnKNQLwvjMVJAoGBAMuG
oSb3A/ulqtp2zpxVAclYe/bSItZZTOUWP6Vb4hOiHxIJ0n1H9ap6grOYkJ/Yn4gg
yYzKm/noF1wXP7Rj/xOahnvMkzhGdmOabvE9LH5HwQTWxBBWTkZzgBbYtbg+J5MT
cKqJaychSRjJj+xX+d90rtlSu/c27chlSRKAHXWXAoGAFTcIHDq9l1XBmL3tRXi8
h+uExlM/q2MgM5VmucrEbAPrke4D+Ec1drMBLCQDdkTWnPzg34qGlQJgA/8NYX61
ZSDK/j0AvaY1cKX8OvfNaaZftuf2j5ha4H4xmnGXnwQAORRkp62eUk4kUOFtLrdO
pcnXL7rpvZI6z4vCszpi0okCgYEAp3lZEl8g/+oK9UneKfYpSi1tlGTGFevVwozU
QpWhKta1CnraogycsnOtKWvZVi9C1xljwF7YioPY9QaMfTvroY3+K9DjM+OHd96U
fB4Chsc0pW60V10te/t+403f+oPqvLO6ehop+kEBjUwPCkQ6cQ3q8xmJYpvofoYZ
4wdZNnECgYBwG8Vrv7Z+kX9Zuh1FvcRoY57bYLU0cWW92SA3Nvi8pZOIEaLHrQyZ
pvvaLIicR1m9+KsOAmii7ru0zL7KsrGW+5migQsaDi4gzahKQpad/R7MLKi/L53r
Ymo0aZKARLHW82GbomQ0zxdRoo9vaqfGNpXkxyyt3k3GGDunmrskYw==
-----END RSA PRIVATE KEY-----`
/** 客户端随机种子（crk 密文对应的明文种子，随客户端版本固定） */
const CLIENT_SEED = 0x00273d5a004e7ab4n
/** 客户端随机密钥密文（GetPlayerTokenReq 1333 字段），随客户端版本固定 */
const CLIENT_RAND_KEY = 'gAD4vQF6jw21IsnZlqzNTkJl4awQCxX+iukVwkusj2z6u2HMqRqwQVoLssebe9kiHa+Wk22UV1o2fQbIAYjY52DZQTdZ4MkvFCF4TJZ/xQ2JzAphdgJZ7nXQvJJ9xqR/uqOFqXxQBZLOxLfsnyh8PhWkrrovcm8LaYQh6VEbOAWZjXI/8I7ZmDVnFzsqoYOMZBK6+COJpLuqYJpBtB7NFCyugbSoTibvlcCuUImXqA6Rq3wZSRgm5RUQS2Ts1DQK6fS+oirm5hRmhedNAm12YCMDLhlCct1qqZLqqjufqfJOtAR0DoH6H3YPljb1mLYrkK8YrYqlVGy+YY+ayba47Q=='
/** PlayerLoginReq 模板（抓包得到，登录时只替换 token 与版本哈希） */
const LOGIN_TEMPLATE = Buffer.from('CgZQQ1VTRVIaHldpbmRvd3MgMTEgICgxMC4wLjI2MjAwKSA2NGJpdCLYA29wZXJhdGluZ1N5c3RlbTpXaW5kb3dzIDExICAoMTAuMC4yNjIwMCkgNjRiaXQmZGV2aWNlTW9kZWw6SmlndWFuZ1BybyBTZXJpZXMgR001QVIwTyAoTUVDSFJFVk8pJmdyYXBoaWNzRGV2aWNlTmFtZTpOVklESUEgR2VGb3JjZSBSVFggNDA2MCBMYXB0b3AgR1BVJmdyYXBoaWNzRGV2aWNlVHlwZTpEaXJlY3QzRDExJmdyYXBoaWNzRGV2aWNlVmVuZG9yOk5WSURJQSZncmFwaGljc0RldmljZVZlcnNpb246RGlyZWN0M0QgMTEuMCBbbGV2ZWwgMTEuMV0sIERpc2NyZXRlIEdQVSwgRHJpdmVyOiAzMi4wLjE2LjIxNDcgKERhdGU6IDIwMjYtMTEtMjgpJmdyYXBoaWNzTWVtb3J5U2l6ZTo3OTU2JnByb2Nlc3NvckNvdW50OjE2JnByb2Nlc3NvckZyZXF1ZW5jeToyNjg4JnByb2Nlc3NvclR5cGU6MTJ0aCBHZW4gSW50ZWwoUikgQ29yZShUTSkgaTctMTI2NTBIJnN5c3RlbU1lbW9yeVNpemU6MTYxMjImcGxhdGZvcm1kZXRhaWw6V2luU1QoATADQit2Ml8wMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwWAJiNWE3OWFjYTdiMDQzZjRiOTMyODQ2ZDU2MTBhYzQwOTYzYzY4YzBjOGQxNzcyMDUyMDkzOTA0citDTlJFTFdpbjcuMy4wX1I1MDE3MDc2MF9TNTAxODE3NzhfRDUwMTk2OTE4ihsNQ05SRUxXaW43LjMuMLg9tuP3F8pJDTM4ZDgxNjc3ZGNiMjGKWSBarDi3520rTVpgd371QdhHu7fhIQxZpK+kQ16bKHHYDYJdHFEvV3FLMVBZczVPajZRR055WExkK09IdnE0ST2qbDp7ImhrNGVfY24iOnsidWFwYyI6IiJ9LCJoeXAiOnsidWFwYyI6Il83ZTk2YzkzNTEyMjIyNjMzIn194nAgM2FlMjlmZjMzYjM2YzM1NDAwZDg4ZmYyODM1OTQ1NzSqckNiOGQxODUxZDEwZmQyMWRmNDBiNTMyYTFmMWMxYjI5YjA0ZjMxMmRkNDA0ZmRkYjk3ZWFlNzA4NWNjMzVjODJjMTJmgnUJNDkwMDQ5ODY1snoGCIAUEKALon0KaHlwX21paG95b7h+AQ==', 'base64')

const SDK_UA = 'Mozilla/5.0 (Linux; Android 12) Mobile miHoYoBBS/2.86.0'
const SDK_SIGN_KEY = 'd0d3a7342df2026a70f650b907800111'

const PROP_PRIMOGEM = 10015
const PROP_CRYSTAL = 10025
const ITEM_STARLITTER = 221
const ITEM_STARDUST = 222
const ITEM_INTERTWINED = 223
const ITEM_ACQUAINT = 224

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CFG_FILE = path.join(ROOT, 'data', 'gs_authkey', 'config.json')

/** 当前生效的版本串与 dispatch 参数；大版本更新时由 refreshGsConfig 自动刷新并写回缓存 */
const cfg = {
  version: VERSION,
  clientVersion: CLIENT_VERSION,
  dispatchSeed: DISPATCH_SEED,
  dispatchKey: DISPATCH_KEY,
  dispatchUrl: '',
}
try {
  const saved = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'))
  for (const k of Object.keys(cfg)) if (typeof saved?.[k] === 'string' && saved[k]) cfg[k] = saved[k]
} catch {}

const sleep = ms => new Promise(r => setTimeout(r, ms))
const xor = (buf, key) => {
  const out = Buffer.from(buf)
  for (let i = 0; i < out.length; i++) out[i] ^= key[i % key.length]
  return out
}

function genKey(seed) {
  const a = new Mt64(seed).next()
  const m = new Mt64(a)
  m.next()
  const out = Buffer.alloc(4096)
  for (let i = 0; i < 512; i++) out.writeBigUInt64BE(m.next(), i * 8)
  return out
}

function frame(op, seq, ts, body) {
  const head = encode(3, BigInt(seq), 6, BigInt(ts))
  const b = Buffer.alloc(10 + head.length + body.length + 2)
  b.writeInt16BE(0x4567, 0)
  b.writeInt16BE(op, 2)
  b.writeInt16BE(head.length, 4)
  b.writeInt32BE(body.length, 6)
  head.copy(b, 10)
  body.copy(b, 10 + head.length)
  b.writeInt16BE(-30293, 10 + head.length + body.length)
  return b
}

function segment(hi, lo, cmd, frg, ts, sn, una, data) {
  const b = Buffer.alloc(32 + data.length)
  b.writeUInt32LE(hi >>> 0, 0)
  b.writeUInt32LE(lo >>> 0, 4)
  b[8] = cmd
  b[9] = frg
  b.writeUInt16LE(256, 10)
  b.writeUInt32LE(ts >>> 0, 12)
  b.writeUInt32LE(sn >>> 0, 16)
  b.writeUInt32LE(una >>> 0, 20)
  b.writeUInt32LE(data.length, 24)
  b.writeUInt32LE(0, 28)
  data.copy(b, 32)
  return b
}

const md5hex = s => crypto.createHash('md5').update(s, 'utf8').digest('hex')
const sdkDs = () => {
  const t = Math.floor(Date.now() / 1000)
  const r = Math.floor(Math.random() * 100000) + 100001
  return `${t},${r},${md5hex(`salt=6s25p5ox5y14umn1p61aqyyvbvvl3lrt&t=${t}&r=${r}`)}`
}
const sdkSign = (obj, key) => crypto.createHmac('sha256', key).update(Object.keys(obj).sort().map(k => `${k}=${obj[k]}`).join('&'), 'utf8').digest('hex')

async function postJson(url, body, headers) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': SDK_UA, ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  })
  const text = await res.text()
  try { return JSON.parse(text) } catch { return { raw: text.slice(0, 200) } }
}

/** 用 stoken 走 SDK 扫码链路换 combo_token（与官方客户端登录同一个 SDK 入口） */
export async function gsComboToken(cred, log = () => {}) {
  const { stoken, mid, stuid } = cred
  const appId = 4
  const device = crypto.randomBytes(16).toString('hex')
  const deviceId = crypto.randomBytes(16).toString('hex')
  const fp = crypto.randomBytes(7).toString('hex').slice(0, 13)
  const pandaHeaders = {
    'x-rpc-game_biz': 'hk4e_cn', 'x-rpc-language': 'zh-cn', 'x-rpc-device_id': device,
    'x-rpc-device_fp': fp, 'x-rpc-app_id': 'c90mr1bwo2rk', 'x-rpc-client_type': '3', 'x-rpc-sdk_version': '2.53.0.196',
  }
  const f = await postJson('https://hk4e-sdk.mihoyo.com/hk4e_cn/combo/panda/qrcode/fetch', { app_id: appId, device }, pandaHeaders)
  if (!f?.data?.url) throw new Error(`原神登录 SDK 建码失败（${f?.retcode ?? f?.raw ?? '无响应'}）`)
  const ticket = new URL(f.data.url).searchParams.get('ticket')
  const sc = await postJson('https://hk4e-sdk.mihoyo.com/hk4e_cn/combo/panda/qrcode/scan', {
    passport_app_id: 'bll8iq97cem8', ticket, app_id: appId, device: deviceId, ts: Math.floor(Date.now() / 1000),
  }, pandaHeaders)
  if (!sc?.data?.passport_qr_url) throw new Error(`原神登录 SDK 扫码失败（${sc?.retcode ?? '无响应'}）`)
  const tk = new URL(sc.data.passport_qr_url).searchParams.get('tk')
  const ph = {
    'x-rpc-app_version': '2.86.0', 'x-rpc-client_type': '2', 'x-rpc-sdk_version': '2.35.0',
    'x-rpc-device_id': deviceId, 'x-rpc-app_id': 'bll8iq97cem8', 'User-Agent': SDK_UA,
    Referer: 'https://app.mihoyo.com', Cookie: `stoken=${stoken}; stuid=${stuid}; mid=${mid};`,
    'x-rpc-sys_version': '12', 'x-rpc-channel': 'xiaomi', 'x-rpc-device_name': 'Xiaomi 2206123SC',
    'x-rpc-device_model': '2206123SC', DS: sdkDs(),
  }
  await postJson('https://passport-api.mihoyo.com/account/ma-cn-passport/app/scanQRLogin', { ticket: tk, token_types: [1] }, ph)
  await postJson('https://passport-api.mihoyo.com/account/ma-cn-passport/app/confirmQRLogin', { ticket: tk, token_types: [1] }, ph)
  let q
  for (let i = 0; i < 12; i++) {
    q = await postJson('https://hk4e-sdk.mihoyo.com/hk4e_cn/combo/panda/qrcode/query', { app_id: appId, device, ticket }, pandaHeaders)
    if (q?.data?.payload?.raw) break
    await sleep(700)
  }
  let raw = q?.data?.payload?.raw
  if (!raw) throw new Error('原神登录 SDK 查询登录状态超时')
  if (typeof raw === 'string') raw = JSON.parse(raw)
  const granterBody = { data: JSON.stringify({ uid: stuid, guest: false, token: raw.token }), app_id: appId, channel_id: 1, device }
  granterBody.sign = sdkSign(granterBody, SDK_SIGN_KEY)
  const g = await postJson('https://hk4e-sdk.mihoyo.com/hk4e_cn/combo/granter/login/v2/login', granterBody, { 'x-rpc-client_type': '3', 'x-rpc-game_biz': 'hk4e_cn' })
  if (Number(g?.retcode) !== 0) throw new Error(`原神登录 SDK 换取登录凭证失败（${g?.retcode ?? '无响应'}）`)
  log('combo_token 已获取')
  return { comboToken: g.data.combo_token, aid: stuid }
}

/** 区服发现：拿区服密钥（ec2b）、网关票据、网关地址，以及客户端版本串要用的 R/S/D 号 */
async function queryCurRegion(aid, conf = cfg) {
  const key = crypto.createPrivateKey({ key: conf.dispatchKey, passphrase: conf.dispatchSeed })
  const tpl = conf.dispatchUrl || `https://cngfdispatch.yuanshen.com/query_cur_region?version={1}&lang=2&platform=3&binary=1&time=482&channel_id=1&sub_channel_id=1&account_type=1&dispatchSeed={2}&key_id=4`
  let url = tpl.replace('{1}', conf.version).replace('{2}', conf.dispatchSeed)
  if (!/[?&]key_id=/.test(url)) url += '&key_id=4'
  url += `&aid=${aid}`
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'UnityPlayer/2017.4.30f1 (UnityWebRequest/1.0, libcurl/7.51.0-DEV)',
      Accept: '*/*', 'Content-Type': 'application/x-www-form-urlencoded', 'x-unity-version': '2017.4.30f1',
    },
    signal: AbortSignal.timeout(15000),
  })
  const text = await res.text()
  let json
  try { json = JSON.parse(text) } catch { throw new Error(`原神区服接口返回异常（HTTP ${res.status}）`) }
  if (!json?.content) throw new Error(`原神区服接口失败（${json?.retcode ?? '无内容'}）`)
  const size = key.asymmetricKeyDetails.modulusLength / 8
  const raw = Buffer.from(json.content, 'base64')
  const parts = []
  for (let i = 0; i < raw.length; i += size) {
    parts.push(crypto.privateDecrypt({ key, padding: crypto.constants.RSA_PKCS1_PADDING }, raw.subarray(i, i + size)))
  }
  const fields = parse(Buffer.concat(parts))
  const csk = fields.find(x => x.id === 11)?.bytes
  const ticket = fields.find(x => x.id === 14)?.bytes?.toString('utf8')
  const ri = parse(fields.find(x => x.id === 3).bytes)
  const host = ri.find(x => x.id === 1)?.bytes?.toString('utf8')
  const port = Number(ri.find(x => x.id === 2)?.number || 0)
  if (!csk || !ticket || !host || !port) throw new Error('原神区服信息缺少关键字段')
  // 客户端版本串 = 版本_R资源版本_S静默数据版本_D数据版本，三处都在区服响应里
  let clientVersion = ''
  try {
    const rv = ri.find(x => x.id === 22)?.bytes
    const resVersion = rv ? Number(parse(rv).find(x => x.id === 1)?.number || 0) : 0
    const dataVersion = Number(ri.find(x => x.id === 14)?.number || 0)
    const silenceVersion = Number(ri.find(x => x.id === 18)?.number || 0)
    if (resVersion && dataVersion && silenceVersion) clientVersion = `${conf.version}_R${resVersion}_S${silenceVersion}_D${dataVersion}`
  } catch {}
  return { csk, ticket, host, port, clientVersion }
}

/** Starward 静态资源：按版本给出 dispatch 种子与（加密的）私钥，比 Collapse 元数据更新得勤 */
const STARWARD_CFG = 'https://starward-static.scighost.com/game-assets/genshin/cutscene/cutscene.zh-cn.json'

async function starwardConfigs() {
  const r = await fetch(STARWARD_CFG, { signal: AbortSignal.timeout(15000) })
  if (!r.ok) throw new Error(`Starward 配置请求失败（HTTP ${r.status}）`)
  const json = await r.json()
  const d = json?.dispatch || {}
  const ver = k => String(k).replace(/^CNRELWin/, '').split('.').map(Number)
  return Object.keys(d)
    .filter(k => k.startsWith('CNRELWin') && d[k]?.dispatchSeed && d[k]?.dispatcherKey)
    .sort((a, b) => {
      const x = ver(a), y = ver(b)
      for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0)
      return 0
    })
    .map(k => ({ version: k, dispatchSeed: d[k].dispatchSeed, dispatchKey: d[k].dispatcherKey, dispatchUrl: '' }))
}

/** Collapse 启动器元数据：兜底来源（版本号沿用当前，只换种子与私钥） */
const COLLAPSE_BASE = 'https://raw.githubusercontent.com/CollapseLauncher/CollapseLauncher-ReleaseRepo/main/metadata/v3/stable'
const COLLAPSE_MAGIC = 7310310183885631299n

function collapseUnwrap(raw, key, bitSize = 0) {
  const flags = raw.readBigInt64LE(8)
  const comp = Number(flags & 0xffn)
  const enc = Number((flags >> 8n) & 0xffn)
  let payload = raw.subarray(32)
  if (enc) {
    const chunks = []
    for (let off = 0; off < payload.length; off += bitSize) {
      chunks.push(crypto.privateDecrypt({ key, padding: crypto.constants.RSA_PKCS1_PADDING }, payload.subarray(off, off + bitSize)))
    }
    payload = Buffer.concat(chunks)
  }
  if (comp === 0) return payload
  if (comp === 1) return zlib.brotliDecompressSync(payload)
  throw new Error(`不支持的压缩方式（${comp}）`)
}

/** Collapse 给的是 XML 私钥，转成 PEM 才能和别处统一 */
function xmlKeyToPem(xml) {
  const get = t => (xml.match(new RegExp(`<${t}>(.*?)</${t}>`)) || [])[1]
  const b64u = s => Buffer.from(s, 'base64').toString('base64url')
  const jwk = {
    kty: 'RSA', n: b64u(get('Modulus')), e: b64u(get('Exponent')), d: b64u(get('D')),
    p: b64u(get('P')), q: b64u(get('Q')), dp: b64u(get('DP')), dq: b64u(get('DQ')), qi: b64u(get('InverseQ')),
  }
  return crypto.createPrivateKey({ key: jwk, format: 'jwk' }).export({ type: 'pkcs1', format: 'pem' })
}

async function collapseConfig() {
  const get = async url => {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!r.ok) throw new Error(`启动器元数据请求失败（HTTP ${r.status}）`)
    return r.json()
  }
  const master = await get(`${COLLAPSE_BASE}/config_master.json`)
  const bitSize = Number(master.BitSize)
  const rawKey = Buffer.from(master.Key, 'base64')
  const isMagic = rawKey.length >= 32 && rawKey.readBigInt64LE(0) === COLLAPSE_MAGIC
  const masterKey = crypto.createPrivateKey({ key: isMagic ? collapseUnwrap(rawKey) : rawKey, format: 'der', type: 'pkcs1' })
  const stamp = await get(`${COLLAPSE_BASE}/stamp.json`)
  const entry = stamp.find(x => x.GameName === 'Genshin Impact' && x.GameRegion === 'Mainland China' && x.MetadataType === 'PresetConfigV2')
  if (!entry) throw new Error('启动器元数据里没有原神国服配置')
  const json = await get(`${COLLAPSE_BASE}/${entry.MetadataPath}`)
  const val = k => {
    const v = json[k]
    if (typeof v !== 'string') return v
    if (v.startsWith('Q29sbGFwc2U')) return collapseUnwrap(Buffer.from(v, 'base64'), masterKey, bitSize).toString('utf8')
    return v
  }
  let key = val('DispatcherKey')
  if (typeof key === 'string' && key.trimStart().startsWith('<')) key = xmlKeyToPem(key)
  return { dispatchUrl: val('GameDispatchURL'), dispatchSeed: val('ProtoDispatchKey'), dispatchKey: key }
}

/** 拉最新 dispatch 参数并探测可用版本；成功后写回 cfg 与缓存文件 */
async function refreshGsConfig(aid, log = () => {}) {
  const candidates = []
  try {
    candidates.push(...await starwardConfigs())
  } catch (e) {
    log(`读取 Starward 配置失败: ${e.message}`)
  }
  try {
    const meta = await collapseConfig()
    if (meta.dispatchSeed && meta.dispatchKey) {
      candidates.push({ version: cfg.version, dispatchSeed: meta.dispatchSeed, dispatchKey: meta.dispatchKey, dispatchUrl: meta.dispatchUrl || '' })
    }
  } catch {}
  for (const c of candidates) {
    try {
      const r = await queryCurRegion(aid, { ...cfg, ...c })
      cfg.version = c.version
      if (r.clientVersion) cfg.clientVersion = r.clientVersion
      cfg.dispatchSeed = c.dispatchSeed
      cfg.dispatchKey = c.dispatchKey
      if (c.dispatchUrl) cfg.dispatchUrl = c.dispatchUrl
      try {
        fs.mkdirSync(path.dirname(CFG_FILE), { recursive: true })
        fs.writeFileSync(CFG_FILE, JSON.stringify(cfg, null, 2))
      } catch {}
      log(`原神版本信息已同步到 ${cfg.version}`)
      return true
    } catch {}
  }
  return false
}

/** 这些错误说明版本/协议参数可能过期，值得刷新后重试一次 */
function isVersionError(err) {
  const m = String(err?.message || '')
  return /原神区服|原神登录被拒绝|原神登录未返回会话密钥|原神登录成功但没有拿到余额数据|原神游戏网关连接超时/.test(m)
}

/** 读响应里的货币与物品（PlayerDataNotify / PlayerPropNotify / PlayerStoreNotify） */
function readProps(body, props) {
  for (const f of parse(body)) {
    if (f.id !== 2 && f.id !== 8) continue
    const m = parse(f.bytes)
    const k = Number(m.find(x => x.id === 1)?.number || 0)
    const pv = parse(m.find(x => x.id === 2).bytes)
    const type = Number(pv.find(x => x.id === 1)?.number || 0)
    const val = pv.find(x => x.id === 2 || x.id === 4 || x.id === 3)
    if (!val) continue
    props.set(k, type === 3 ? (val.bytes ? val.bytes.readFloatLE(0) : Number(val.number)) : Number(val.number))
  }
}

function readItems(body, items) {
  for (const f of parse(body)) {
    if (f.id !== 14) continue
    const it = parse(f.bytes)
    const id = Number(it.find(x => x.id === 1)?.number || 0)
    const det = it.find(x => x.id === 5 || x.id === 6)
    let cnt = 1
    if (det?.bytes) {
      try {
        const c = parse(det.bytes).find(x => x.id === 1)
        if (c) cnt = Number(c.number)
      } catch {}
    }
    if (id) items.set(id, (items.get(id) || 0) + cnt)
  }
}

/** 协议登录并读取余额 */
export async function getGsBalance(opt) {
  const { uid, logger = console, onStep = () => {} } = opt
  const cred = { stoken: opt.stoken, mid: opt.mid, stuid: opt.stuid }
  if (!cred.stoken || !cred.mid || !cred.stuid) throw new Error('缺少原神登录凭据，请发送 #扫码登录 重新绑定')

  const { comboToken, aid } = await gsComboToken(cred, onStep)
  const run = () => loginAndRead({ comboToken, aid, uid, logger, onStep })
  try {
    return await run()
  } catch (err) {
    if (!isVersionError(err)) throw err
    // 版本或 dispatch 参数可能已过期：自动同步一次再重试
    onStep('原神版本信息可能已更新，正在自动同步…')
    let ok = false
    try { ok = await refreshGsConfig(aid, onStep) } catch (e) { logger.warn(`[xhh][原神余额] 自动同步版本失败: ${e.message}`) }
    if (!ok) throw err
    return await run()
  }
}

async function loginAndRead({ comboToken, aid, uid, logger, onStep }) {
  const { csk, ticket, host, port, clientVersion } = await queryCurRegion(aid)
  onStep(`区服网关 ${host}:${port}`)
  const key0 = ec2b(csk)
  const clientKey = crypto.createPrivateKey(CLIENT_KEY)

  const sock = dgram.createSocket('udp4')
  await new Promise(r => sock.bind(0, r))
  let hi = 0, lo = 0, convReady = false
  let sessionKey = null
  let r362 = '', rtoken = ''
  const props = new Map()
  const items = new Map()
  const pending = new Map()
  let doneResolve
  const done = new Promise(r => { doneResolve = r })

  const sendSeg = (cmd, frg, sn, una, data) => sock.send(segment(hi, lo, cmd, frg, Date.now() & 0xffffffff, sn, una, data), port, host)

  const handle = t => {
    const op = t.readUInt16BE(2)
    const hl = t.readUInt16BE(4)
    const pl = t.readInt32BE(6)
    const body = t.subarray(10 + hl, 10 + hl + pl)
    if (op === 5855) {
      const f = parse(body)
      const ret = Number(f.find(x => x.id === 11)?.number ?? 0)
      if (ret !== 0 && ret !== 1n) throw new Error(`原神登录被拒绝（${ret}）`)
      r362 = f.find(x => x.id === 362)?.bytes?.toString('utf8') || ''
      rtoken = f.find(x => x.id === 12)?.bytes?.toString('utf8') || ''
      const e = f.find(x => x.id === 253)
      if (e) {
        const s = crypto.privateDecrypt({ key: clientKey, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(e.bytes.toString('utf8'), 'base64'))
        sessionKey = genKey(s.readBigUInt64BE() ^ CLIENT_SEED)
      }
    } else if (op === 28404 || op === 6427) {
      readProps(body, props)
    } else if (op === 28546) {
      readItems(body, items)
    }
  }

  const deliver = buf => {
    const d0 = xor(buf, key0)
    let t = null
    if (buf.length > 2 && d0.readUInt16BE(0) === 0x4567) t = d0
    else if (sessionKey) {
      const d1 = xor(buf, sessionKey)
      if (d1.length > 2 && d1.readUInt16BE(0) === 0x4567) t = d1
    }
    if (!t) return
    try { handle(t) } catch (err) { logger.warn(`[xhh][原神余额] 解析响应失败: ${err.message}`) }
  }

  // KCP 按 sn 顺序投递：一条消息由 sn 连续的 frg+1 个分片组成。必须从 nextSn 起按顺序拼，
  // 不能看到 frg=0 就当整条消息（背包通知上百片，尾片可能先到）。
  let nextSn = 0
  const drain = () => {
    for (;;) {
      const s0 = pending.get(nextSn)
      if (!s0) break
      const need = s0.frg
      let ok = true
      for (let i = 1; i <= need; i++) if (!pending.has(nextSn + i)) { ok = false; break }
      if (!ok) break
      const parts = []
      for (let i = 0; i <= need; i++) { parts.push(pending.get(nextSn + i).data); pending.delete(nextSn + i) }
      nextSn += need + 1
      deliver(Buffer.concat(parts))
    }
  }

  sock.on('message', msg => {
    if (!convReady) {
      if (msg.length === 20 && msg.readInt32BE(0) === 325) {
        hi = msg.readUInt32BE(4); lo = msg.readUInt32BE(8); convReady = true
      }
      return
    }
    let off = 0
    while (off + 32 <= msg.length) {
      const cmd = msg[off + 8], frg = msg[off + 9], sn = msg.readUInt32LE(off + 16), len = msg.readUInt32LE(off + 24)
      if (off + 32 + len > msg.length) break
      if (cmd === 81) {
        const data = Buffer.from(msg.subarray(off + 32, off + 32 + len))
        // 重传/重复的旧分片已经处理过了，不能再算一次
        if (sn >= nextSn) {
          pending.set(sn, { frg, data })
          drain()
        }
        // ACK 的 una 是「下一个期望的 sn」：乱序到达时如果填 sn+1，等于把中间没收到的分片也确认掉，服务端就不会重传
        sendSeg(82, 0, sn, nextSn, Buffer.alloc(0))
      }
      off += 32 + (cmd === 81 ? len : 0)
    }
    if (props.has(PROP_PRIMOGEM) && props.has(PROP_CRYSTAL) && items.size) doneResolve()
  })

  const hs = Buffer.alloc(20)
  hs.writeInt32BE(255, 0); hs.writeInt32BE(0, 4); hs.writeInt32BE(0, 8); hs.writeInt32BE(0x499602d2, 12); hs.writeInt32BE(-1, 16)
  for (let a = 0; a < 6 && !convReady; a++) { sock.send(hs, port, host); await sleep(700) }
  if (!convReady) { sock.close(); throw new Error('原神游戏网关连接超时') }

  const tokenBody = encode(2, String(aid), 6, 1, 8, 1, 9, 1, 12, 3, 15, comboToken, 282, 'csc', 340, 2, 892, 4, 1241, 1, 1256, 2, 1333, CLIENT_RAND_KEY, 1694, ticket, 1729, cfg.version)
  sendSeg(81, 0, 0, 0, xor(frame(9973, 1, Date.now(), tokenBody), key0))
  for (let i = 0; i < 40 && !sessionKey; i++) await sleep(200)
  if (!sessionKey) { sock.close(); throw new Error('原神登录未返回会话密钥') }

  const body = Buffer.from(LOGIN_TEMPLATE)
  const hash = crypto.createHash('sha1').update((clientVersion || cfg.clientVersion || CLIENT_VERSION) + r362 + 'mhy2020', 'ascii').digest('base64')
  const oldHash = Buffer.from('Q/WqK1PYs5Oj6QGNyXLd+OHvq4I=')
  const oldToken = 'v2_0000000000000000000000000000000000000000'
  const hi0 = body.indexOf(oldHash); if (hi0 >= 0) Buffer.from(hash).copy(body, hi0)
  if (rtoken && rtoken !== oldToken) {
    const ti = body.indexOf(Buffer.from(oldToken))
    if (ti >= 0 && rtoken.length === oldToken.length) Buffer.from(rtoken).copy(body, ti)
  }
  sendSeg(81, 0, 1, 1, xor(frame(27993, 2, Date.now(), body), sessionKey))
  await Promise.race([done, sleep(15000)])
  sock.close()

  if (!props.has(PROP_PRIMOGEM)) throw new Error('原神登录成功但没有拿到余额数据')
  const res = {
    uid: String(uid || ''),
    primogems: props.get(PROP_PRIMOGEM) || 0,
    crystals: props.get(PROP_CRYSTAL) || 0,
    intertwined: items.get(ITEM_INTERTWINED) || 0,
    acquaint: items.get(ITEM_ACQUAINT) || 0,
    starglitter: items.get(ITEM_STARLITTER) || 0,
    stardust: items.get(ITEM_STARDUST) || 0,
  }
  return res
}

/** 供自测/排查用的内部入口 */
export const __gsInternals = { cfg, collapseConfig, starwardConfigs, queryCurRegion, refreshGsConfig }
