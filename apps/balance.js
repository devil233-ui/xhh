/**
 * 余额查询（星铁星琼 / 原神原石）。
 *
 * 米游社没有余额接口，只能临时登录游戏读取（utils/srAuthkey.js、utils/gsAuthkey.js 的协议登录）。
 * 登录可能把同账号正在玩的会话顶下线，所以手动查询先要用户确认，确认后才真正登录。
 */
import { config, pluginPriority } from '#xhh'
import NoteUser from '../../genshin/model/mys/NoteUser.js'
import { findStokenEntry, cookiePart } from '../utils/ckRefresh.js'
import { getSrBalance } from '../utils/srAuthkey.js'
import { getGsBalance } from '../utils/gsAuthkey.js'

/** 待确认的余额查询：key = xhh:balance:confirm:<bot>:<qq>:<群|private> */
const CONFIRM = 'xhh:balance:confirm'
/** 确认有效期（秒） */
const CONFIRM_TTL = 120

const ASK_REG = '^#*\\s*(?:星琼|星铁|星穹铁道|崩铁)\\s*(?:余额|查询)\\s*$'
const GS_REG = '^#*\\s*(?:原神|原石)\\s*(?:余额|查询)\\s*$'
const OK_REG = '^#*\\s*确认查询\\s*$'

const quoteEnabled = () => {
  try {
    return config().reply_quote !== false
  } catch {
    return true
  }
}

/** 收集该 QQ 名下的星铁官服账号（与兑换码同一套数据来源） */
function collectAccounts(user, game) {
  const mysUsers = user?.mysUsers || {}
  const accounts = new Map()
  for (const [ltuid, mys] of Object.entries(mysUsers)) {
    for (const raw of mys?.uids?.[game] || []) {
      const uid = String(raw)
      if (!/^\d+$/.test(uid) || !ltuid) continue
      if (accounts.has(uid)) continue
      accounts.set(uid, { uid, ltuid: String(ltuid), ck: mys.ck || '' })
    }
  }
  return [...accounts.values()]
}

export class balance extends plugin {
  constructor() {
    super({
      name: '[小花火]余额查询',
      dsc: '查询星铁星琼 / 原神原石余额（会临时登录游戏）',
      event: 'message',
      priority: pluginPriority('balance', -100),
      rule: [
        { reg: ASK_REG, fnc: 'ask' },
        { reg: GS_REG, fnc: 'gsAsk' },
        { reg: OK_REG, fnc: 'confirm' },
      ],
    })
  }

  confirmKey(e) {
    return `${CONFIRM}:${String(e.self_id || e.bot?.uin || '')}:${String(e.user_id)}:${e.isGroup ? String(e.group_id) : 'private'}`
  }

  async userOf(e) {
    if (e?.user?.mysUsers) return e.user
    const id = String(e?.user_id || '')
    if (!id) return null
    try {
      return await NoteUser.create(id)
    } catch (err) {
      logger.warn(`[xhh][余额] 读取用户 ${id} 失败: ${err.message}`)
      return null
    }
  }

  /** 星铁协议登录要用的 stoken 凭据（只读本地 Stoken 文件，不登录游戏） */
  srCredential(qq, account) {
    const { uid, ltuid } = account
    for (const probe of [uid, ltuid]) {
      const entry = findStokenEntry(qq, probe)
      if (!entry) continue
      const stuid = String(entry.stuid || entry.ltuid || cookiePart(entry.ck_stoken || '', 'stuid') || '')
      if (stuid && stuid !== ltuid) continue
      const stoken = String(entry.stoken || cookiePart(entry.ck_stoken || '', 'stoken') || '')
      const mid = String(entry.mid || cookiePart(entry.ck_stoken || '', 'mid') || '')
      if (stuid && stoken && mid) return { stuid, stoken, mid }
    }
    return null
  }

  async ask(e) {
    const reply = msg => e.reply(msg, quoteEnabled())
    const user = await this.userOf(e)
    const accounts = user ? collectAccounts(user, 'sr') : []
    if (!accounts.length) {
      await reply('请先发送 #扫码登录 绑定星铁账号后再试')
      return true
    }
    await redis.set(this.confirmKey(e), JSON.stringify({ game: 'sr', uids: accounts.map(a => a.uid) }), { EX: CONFIRM_TTL })
    await reply('查询星琼余额需要临时登录游戏，可能把正在玩的同账号顶下线。\n确认请回复「确认查询」（2 分钟内有效）')
    return true
  }

  async gsAsk(e) {
    const reply = msg => e.reply(msg, quoteEnabled())
    const user = await this.userOf(e)
    const accounts = user ? collectAccounts(user, 'gs') : []
    if (!accounts.length) {
      await reply('请先发送 #扫码登录 绑定原神账号后再试')
      return true
    }
    await redis.set(this.confirmKey(e), JSON.stringify({ game: 'gs', uids: accounts.map(a => a.uid) }), { EX: CONFIRM_TTL })
    await reply('查询原石余额需要临时登录游戏，可能把正在玩的同账号顶下线。\n确认请回复「确认查询」（2 分钟内有效）')
    return true
  }

  async confirm(e) {
    const key = this.confirmKey(e)
    const raw = await redis.get(key)
    if (!raw) return false
    await redis.del(key)
    let pending
    try {
      pending = JSON.parse(raw)
    } catch {
      return false
    }
    const reply = msg => e.reply(msg, quoteEnabled())
    const user = await this.userOf(e)
    const accounts = user ? collectAccounts(user, pending.game) : []
    const lines = []
    const gameName = pending.game === 'gs' ? '原神' : '星铁'
    for (const account of accounts) {
      const { uid, ltuid } = account
      if (ltuid.slice(0, 1) === '5' || uid.slice(0, 1) === '5') {
        lines.push(`${gameName} ${uid}：B服账号暂不支持协议登录`)
        continue
      }
      const cred = this.srCredential(String(e.user_id), account)
      if (!cred) {
        lines.push(`${gameName} ${uid}：缺少登录凭据，请发送 #扫码登录 重新绑定`)
        continue
      }
      if (pending.game === 'gs') {
        try {
          const res = await getGsBalance({ ...cred, uid, logger, onStep: step => logger.debug(`[xhh][余额] ${uid} ${step}`) })
          lines.push(
            `原神 ${uid} 余额\n原石：${res.primogems}\n创世结晶：${res.crystals}\n纠缠之缘：${res.intertwined}\n相遇之缘：${res.acquaint}\n无主的星辉：${res.starglitter}`,
          )
        } catch (err) {
          logger.warn(`[xhh][余额] ${uid} 查询失败: ${err.message}`)
          lines.push(`原神 ${uid}：查询失败（${err.message}）`)
        }
        continue
      }
      try {
        const res = await getSrBalance({
          ...cred,
          uid,
          region: 'prod_gf_cn',
          logger,
          onStep: step => logger.debug(`[xhh][余额] ${uid} ${step}`),
        })
        lines.push(
          `星铁 ${uid} 余额\n星琼：${res.jade}\n古老梦华：${res.shard}\n星轨通票：${res.pass}\n星轨专票：${res.specialPass}\n未熄的星芒：${res.starLight}\n未熄的余烬：${res.embers}`,
        )
      } catch (err) {
        logger.warn(`[xhh][余额] ${uid} 查询失败: ${err.message}`)
        lines.push(`星铁 ${uid}：查询失败（${err.message}）`)
      }
    }
    if (!lines.length) {
      await reply(`没有可查询的${gameName}账号，请先发送 #扫码登录 绑定`)
      return true
    }
    await reply(lines.join('\n\n'))
    return true
  }
}
