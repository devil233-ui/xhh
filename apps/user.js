import mysReq from '../utils/mysReq.js';
import {
    mhy,
    yaml,
    QR,
    sleep,
    reply_recallMsg,
    recallMsg,
    makeForwardMsg,
    api,
    config,
    pluginPriority
} from "#xhh";
import YAML from "yaml";
import fs from "fs";
import moment from "moment";
import {
    Restart
} from "../../other/restart.js";
// 凭据换取（通行证三件套 → cookie_token/ltoken），与 system/mhy.js、兑换码共用同一实现
import { exchangeStoken, passRequestHeaders } from "../utils/ckRefresh.js";
import { buildScanCookie, updateExistingStokenEntries } from "../utils/scanLoginFallback.js";

const BH3_LEGACY_REGIONS = ["android01", "ios01", "pc01", "bb01", "yyb01", "hun01", "hun02"];

function isBh3Role(entry = {}) {
    if (entry.game_biz) return entry.game_biz === "bh3_cn";
    return BH3_LEGACY_REGIONS.includes(entry.region || "");
}

export class user extends plugin {
    constructor(e) {
        super({
            name: "[小花火]user",
            dsc: "",
            event: "message",
            handler: [
                {
                    key: "mys.req.err",
                    fn: "mysReqErrHandler",
                },
            ],
            priority: pluginPriority("user", -666),
            rule: [
                {
                    reg: "^#?(删除|绑定)*设备(.*)$",
                    fnc: "fp",
                },
                {
                    reg: "^#?扫码(登录|绑定|登陆)$",
                    fnc: "sm",
                },
                {
                    reg: "^#?(绑定)?设备(绑定)?帮助$",
                    fnc: "help",
                },
                {
                    reg: "^#?删除stoken$",
                    fnc: "del",
                },
                {
                    reg: "^#?刷新(cookie|ck)$",
                    fnc: "refresh_ck",
                },
                {
                    reg: "^#*(小花火|xhh)开启设备(绑定)?$",
                    fnc: "kq",
                },
                {
                    reg: "^#*解码(余额)*$",
                    fnc: "yue",
                }
            ],
        });
    }

    async kq(e) {
        if (!e.isMaster) return false
        let path = "./plugins/xhh/config/config.yaml";
        fs.cpSync("./plugins/xhh/system/checkCode/gs.txt", "./plugins/genshin/model/mys/mysInfo.js")
        fs.cpSync("./plugins/xhh/system/checkCode/sr.txt", "./plugins/StarRail-plugin/runtime/MysSRApi.js")
        await yaml.set(path, "bdsb", true);
        await e.reply("开启设备完成，执行重启！")
        new Restart(this.e).restart();
    }



    fp(e) {
        if (!config().bdsb) return false
        if (e.msg.includes("删除")) return this.Delete(e);
        let msg = e.msg.replace(/绑定|设备|#/g, "");
        let info;
        try {
            info = JSON.parse(msg);
        } catch (err) {
            return false;
        }
        if (e.isGroup) {
            // e.reply('请私聊绑定设备'
            recallMsg(e);
        }
        return mhy.shebei(e, info);
    }

    async help(e) {
        if (!config().bdsb) return false
        const msg = [
            "[注意点]",
            "1.绑定设备主要是解决查询米游社报的异常问题，我通过模拟你的常用设备访问米游社获取fp设备指纹参数，用于后续查询米游社时使用",
            "2.如果你不信任我，请不要使用此功能\n",
            "[绑定设备]",
            "方法一（仅适用于部分安卓设备）：",
            "1. 使用常用米游社手机下载下面链接的APK文件（复制到浏览器打开），并安装",
            "https://e-e.lanzouw.com/isfXD2f00v6f",
            "密码:xhh",
            "2. 打开app后点击按钮复制设备信息(注意:oaid不能全是0，也不能出现error)",
            "3. 发送：设备（+设备信息）",
            "-------------------------------",
            "方法二(不会抓包就别试了)：",
            "1. 使用抓包软件抓取常用手机的米游社APP请求",
            "2. 在请求头内找到【x-rpc-device_id】和【x-rpc-device_fp】",
            "3. 自行构造如下格式的信息：",
            "   {\"device_id\": \"x-rpc-device_id的内容\", \"device_fp\": \"x-rpc-device_fp的内容\"}",
            "4. 发送：设备（+构造的设备信息）",
            "-------------------------------",
            "[删除设备]",
            "发送 删除设备 即可",
        ].join("\n");
        e.reply(await makeForwardMsg(e, msg));
    }

    async sm(e) {
        if (!config().sm) return false;
        let CD = config().sm_cd || 0;
        let now_time = moment(new Date()).format("YYYY-MM-DD HH:mm:ss");
        const last_time = await redis.get(`xhh_sm:${e.user_id}_CD`);
        if (last_time && !e.isMaster) {
            const seconds = moment(now_time).diff(moment(last_time), "seconds");
            e.reply(
                "扫码登录CD中，请不要重复触发！剩余时间：" + (CD - seconds) + "秒",
                true
            );
            return true;
        }

        // 扫码走 APP 端二维码（ma-cn-passport/app/*）。依据上游 xiaoyao-cvs-plugin
        // 2026-11-20 提交 5597b32b：确认登录时响应里直接给 tokens（stoken/ltoken/token_type），
        // 再拿通行证三件套去 passport-api 换 cookie_token（utils/ckRefresh.js exchangeStoken）。
        // 网页端（web/*）只回 Set-Cookie，没有 cookie_token 的账号兜不住，不再是主路。
        let url = "https://passport-api.mihoyo.com/account/ma-cn-passport/app/createQRLogin"; //获取二维码
        // const app_id = 2;
        /**
        1 《崩坏3》
        2 《未定事件簿》
        4 《原神》
        7 《崩坏学园2》
        8 《崩坏：星穹铁道》
        12 《绝区零》
         * 
         */

        let headers = mhy.getHeaders(e);
        // 二维码两端点用上游同源的 app pass 头组（含 app_id / device_id / DS）；
        // GameRoles 仍用 mhy.getHeaders(e) 这套（绑定后 Cookie 由下面填上）。
        const qrHeaders = passRequestHeaders();

        let body = {
            // app_id: app_id,
            // device: headers['x-rpc-device_id'],
        };
        let res;
        try {
            res = await mysReq(url, {
                method: "POST",
                headers: qrHeaders,
                body: JSON.stringify(body),
            }).then(res => res.json());
        } catch (err) {
            logger.error(`[xhh][sm] 获取二维码异常: ${err?.message || err}`);
            return e.reply("二维码获取失败，请稍后再试", true);
        }
        if (!res?.data?.url) {
            logger.error(`[xhh][sm] 二维码返回异常: ${JSON.stringify(res)}`);
            return e.reply(`二维码获取失败：${res?.message || res?.retcode || "未知原因"}`, true);
        }

        const sm_url = res.data.url;
        // 建码响应有时不给 ticket，要从二维码地址里取（上游同样先取 data.ticket、取不到再解析 url）
        let ticket = res.data.ticket;
        if (!ticket) {
            try {
                ticket = new URL(sm_url).searchParams.get("ticket") || "";
            } catch {
                ticket = "";
            }
        }
        if (!ticket) {
            logger.error(`[xhh][sm] 未解析到 ticket，url 前缀: ${String(sm_url).slice(0, 60)}`);
            return e.reply("二维码获取失败：未能解析到 ticket", true);
        }

        let img = segment.image(
            (await QR.toDataURL(sm_url)).replace(
                "data:image/png;base64,",
                "base64://"
            )
        );

        const re = await reply_recallMsg(
            e,
            [
                "请在3分钟内使用手机米游社扫码登录",
                img,
                "谁触发谁扫码,请不要帮别人绑定自己的米游社！！！",
            ],
            180,
            true
        );
        if (re.data?.message_id) re.message_id = re.data.message_id;
        await sleep(2000);

        url = "https://passport-api.mihoyo.com/account/ma-cn-passport/app/queryQRLoginStatus"; //查询二维码状态
        body = {ticket};
        let zt;
        now_time = moment(new Date()).format("YYYY-MM-DD HH:mm:ss");
        await redis.set(`xhh_sm:${e.user_id}_CD`, now_time, {
            EX: CD
        }); //进入CD


        let rawRes;
        // 3 分钟窗口，与外面「请在3分钟内…」的提示和 180 秒撤回保持一致
        for (var n = 1; n <= 180; n++) {
            await sleep(1000);
            try {
                rawRes = await mysReq(url, {
                    method: "POST",
                    headers: qrHeaders,
                    body: JSON.stringify(body),
                });
                res = await rawRes.json();
            } catch (err) {
                logger.error(`[xhh][sm] 查询二维码状态异常: ${err?.message || err}`);
                return e.reply("二维码状态查询失败，请稍后再试", true);
            }
            // retcode 非 0 不一定就是过期：风控（-3503）、二维码失效（-3501）都走这条，
            // 把服务端原话带给用户，别再一律报"已过期"。
            if (res?.retcode != 0) {
                logger.error(`[xhh][sm] 查询二维码状态失败 retcode:${res?.retcode} ${res?.message || ""}`);
                return e.reply(`扫码登录失败：${res?.message || "二维码已过期"}`, true);
            }
            if (res.data.status == "Init") continue;
            if (res.data.status == "Scanned" && !zt) {
                zt = true;
                recallMsg(e, re.message_id);
                e.reply("二维码已被扫，请确认登录~", true);
            }
            if (res.data.status == "Confirmed") {

                // 上游做法：tokens 按 name / token_type 认（1=stoken 2=ltoken 4=cookie_token），
                // 认不到就别拿 tokens[0] 顶替——那会把 ltoken 当 stoken 用。
                const tokens = Array.isArray(res.data.tokens) ? res.data.tokens : [];
                const pickToken = (names, type) => {
                    const hit = tokens.find(
                        i => i?.token && (names.includes(i.name) || Number(i.token_type) === type)
                    );
                    return hit?.token || "";
                };
                const SToken = pickToken(["stoken_v2", "stoken"], 1);
                const tokenLtoken = pickToken(["ltoken_v2", "ltoken"], 2);
                const stuid =
                    res.data.user_info?.aid ||
                    res.data.user_info?.uid ||
                    res.data.user_info?.account_id;
                const mid = res.data.user_info?.mid;

                if (!SToken || !stuid) {
                    logger.error(`[xhh][sm] 扫码返回信息不完整 retcode:${res?.retcode} tokens:${tokens.length}`);
                    return e.reply("扫码登录返回信息不完整，未能获取 stoken", true);
                }

                // 网页端/部分场景的响应头还会带 Set-Cookie，作为兜底认一次
                const setCookies = (typeof rawRes?.headers?.getSetCookie === "function"
                    ? rawRes.headers.getSetCookie()
                    : []).map(i => String(i).split(";")[0]);
                const pickCookie = (name) => {
                    const hit = setCookies.find(i => i.startsWith(name + "="));
                    return hit ? hit.slice(name.length + 1) : "";
                };

                // 用通行证三件套换 cookie_token（+ 响应里没给的 ltoken）
                const ex = await exchangeStoken({ stuid, stoken: SToken, mid });
                const cookieToken = ex.cookieToken || pickCookie("cookie_token");
                const ltokenFinal = tokenLtoken || ex.ltoken || pickCookie("ltoken");
                const ltuidFinal = stuid || pickCookie("ltuid") || pickCookie("account_id");
                logger.mark(
                    `[xhh][sm] 换票结果 cookie=${ex.retcodes.cookieToken} ltoken=${ex.retcodes.ltoken} ` +
                    `tokens:${tokens.map(i => i.token_type ?? i.name).join(",") || "(空)"}`
                );

                let sendMsg = [];
                let ltoken = "";
                if (!cookieToken || !ltokenFinal) {
                    logger.error(`[xhh][sm] 换取ck失败 cookie=${ex.retcodes.cookieToken} ltoken=${ex.retcodes.ltoken}`);
                    return e.reply(
                        `获取ck失败：扫码成功但凭据换取被拒（cookie:${ex.retcodes.cookieToken} ltoken:${ex.retcodes.ltoken}），请稍后重试`,
                        true
                    );
                }
                if (!e.no_reply) e.no_reply = e.reply;
                e.reply = msg => { sendMsg.push(msg); };
                e.msg = buildScanCookie({ ltoken: ltokenFinal, ltuid: ltuidFinal, cookieToken });
                headers.Cookie = e.msg;
                try {
                    const userck = (await import(`file://${process.cwd()}/plugins/genshin/model/user.js`)).default;
                    e.ck = e.msg;
                    await new userck(e).bing();
                } catch (err) {
                    logger.error(`[xhh][sm] CK 入库失败: ${err?.message || err}`);
                }
                ltoken = ltokenFinal;
                if (SToken && stuid && mid && ltoken) {
                    // 角色列表走 Cookie 版：getUserGameRolesByStoken 对 app 端拿到的 v2 stoken
                    // 恒回 -10001 invalid request（2026-11-21 实测），而 byCookie 不传 game_biz
                    // 就能一次列出全部游戏角色，且只认 Cookie、不需要 DS。
                    let rolesRes = {};
                    try {
                        const rolesHttp = await mysReq(
                            "https://api-takumi.mihoyo.com/binding/api/getUserGameRolesByCookie",
                            {
                                method: "GET",
                                headers: { Cookie: e.msg },
                                signal: AbortSignal.timeout(15000)
                            }
                        );
                        rolesRes = await rolesHttp.json();
                        logger.mark(`[xhh][sm] 角色列表响应 http=${rolesHttp?.status ?? "unknown"} ok=${Boolean(rolesHttp?.ok)} retcode=${rolesRes?.retcode ?? "missing"} dataList=${Array.isArray(rolesRes?.data?.list)}`);
                    } catch (err) {
                        logger.error(`[xhh][sm] 拉取角色列表异常: ${err?.message || err}`);
                    }
                    const roleList = Array.isArray(rolesRes?.data?.list) ? rolesRes.data.list : [];
                    let data_ = {};
                    /*
                    hk4e_cn国服原神
                    hkrpg_cn国服星铁
                    nap_cn国服绝区零
                    bh3_cn国服崩坏3
                    */
                    const game_list = [ "hk4e_cn", "hkrpg_cn", "nap_cn", "bh3_cn" ];
                    if (!roleList.length) {
                        logger.error(
                            `[xhh][sm] 角色列表为空 retcode:${rolesRes?.retcode} messagePresent=${Boolean(rolesRes?.message)}`
                        );
                        // 角色查询暂时失败时，保留已有角色记录并更新同一通行证的新凭据，
                        // 避免下一次 #刷新ck 继续使用已经失效的旧 stoken。
                        const stokenPath = `./plugins/xhh/data/Stoken/${e.user_id}.yaml`;
                        const existing = fs.existsSync(stokenPath) ? (yaml.get(stokenPath) || {}) : {};
                        const updated = updateExistingStokenEntries(existing, {
                            stuid, stoken: SToken, mid, ltoken,
                        });
                        if (updated) {
                            await this.process_files(stokenPath, existing);
                            logger.mark(`[xhh][sm] 角色列表未取到，已更新该通行证已有stoken记录`);
                        } else {
                            logger.warn(`[xhh][sm] 角色列表未取到且无匹配旧角色记录，未写入无法关联的stoken`);
                        }
                        sendMsg.push(
                            `ck 已保存，但没拉到角色列表（retcode:${rolesRes?.retcode ?? "网络异常"}），` +
                            `稍后发「#刷新ck」可重试`
                        );
                    }
                    roleList.map(v => {
                        if (game_list.includes(v.game_biz)) {
                            data_[v.game_uid] = {
                                uid: v.game_uid,
                                stuid: stuid,
                                stoken: SToken,
                                ck_stoken: `stuid=${stuid};stoken=${SToken};mid=${mid};`,
                                mid: mid,
                                ltoken: ltoken,
                                region_name: v.region_name,
                                region: v.region,
                            };
                        }
                    });
                    let yaml_url = `./plugins/xhh/data/Stoken/${e.user_id}.yaml`;
                    await this.process_files(yaml_url, data_);
                    const yaml_path = "./plugins/xiaoyao-cvs-plugin/data/yaml/";
                    if (fs.existsSync(yaml_path)) { //fs.mkdirSync(yaml_path, { recursive: true });
                        yaml_url = `${yaml_path}${e.user_id}.yaml`;
                        for (let k in data_) {
                            data_[k]["userId"] = Number(e.user_id);
                            data_[k]["is_sign"] = true;
                        }
                        await this.process_files(yaml_url, data_);
                    }
                    const bh3BindInfo = await this.prepareBh3BindInfo(e, data_);
                    if (bh3BindInfo) sendMsg.push(bh3BindInfo);
                }
                if (e.no_reply) e.reply = e.no_reply;
                if (sendMsg.length < 2) e.reply(sendMsg)
                else e.reply(await makeForwardMsg(e, sendMsg));
                break;
            }
        }
        return true;
    }

    //删除设备
    async Delete(e) {
        const path = `./plugins/xhh/data/fp/${e.user_id}.yaml`;
        if (!fs.existsSync(path)) return e.reply("你没有绑定过设备", true);
        fs.unlinkSync(path);
        //ZZZ-Plugin???
        const ltuid = e.user.getMysUser("zzz").ltuid
        await redis.del(`ZZZ:DEVICE_FP:${ltuid}:FP`);
        await redis.del(`ZZZ:DEVICE_FP:${ltuid}:ID`);
        e.reply("删除成功!", true);
        return true;
    }

    //删除stoken
    del(e) {
        const path = `./plugins/xhh/data/Stoken/${e.user_id}.yaml`;
        const path2 = `./plugins/xiaoyao-cvs-plugin/data/yaml/${e.user_id}.yaml`;
        if (!fs.existsSync(path) && !fs.existsSync(path2)) {
            return e.reply("你没有绑定过stoken", true);
        }
        if (fs.existsSync(path2)) fs.unlinkSync(path2);
        if (fs.existsSync(path)) fs.unlinkSync(path);
        e.reply("删除成功!", true);
        return true;
    }

    //刷新ck
    async refresh_ck(e) {
        let msgs = [],
            kg;
        let data_ = await mhy.getSToken(e);
        if (!data_) return e.reply("未绑定米游社，请发送[扫码绑定]", true);
        const path = `./plugins/xhh/data/Stoken/${e.user_id}.yaml`;
        let data;
        if (!Array.isArray(data_)) data = yaml.get(path);
        else ((data = data_[1]), (data_ = data_[0]));
        for (let k in data_) {
            const [ SToken, ck ] = data_[k];
            const headers = mhy.getHeaders(e, ck);
            const {
                sendMsg,
                ltoken
            } = await mhy.refresh_cookies(
                e,
                headers,
                SToken,
                k
            );
            if (ltoken && data) {
                for (let m in data) {
                    if (data[m].stoken == SToken) {
                        data[m].ltoken = ltoken;
                        kg = 1;
                    }
                }
            }
            msgs.push(...sendMsg);
        }
        if (kg) fs.writeFileSync(path, YAML.stringify(data), "utf-8");
        if (e.no_reply) e.reply = e.no_reply;
        msgs.map((v, i) => {
            if (typeof msgs[i] === "string") msgs[i] = msgs[i].replace(/绑定Cookie/g, "刷新Cookie");
        })
        if (msgs.length < 2) e.reply(msgs)
        else e.reply(await makeForwardMsg(e, msgs));
    }

    async process_files(yaml_url, data_) {
        if (!fs.existsSync(yaml_url)) {
            fs.writeFileSync(yaml_url, YAML.stringify(data_), "utf-8");
        } else {
            const _data_ = await yaml.get(yaml_url);
            for (let k in data_) {
                if (_data_[k]?.hasOwnProperty("is_sign"))
                    data_[k]["is_sign"] = _data_[k].is_sign;
                _data_[k] = data_[k];
            }
            fs.writeFileSync(yaml_url, YAML.stringify(_data_), "utf-8");
        }
    }

    async prepareBh3BindInfo(e, data_ = {}) {
        const accounts = Object.entries(data_)
            .filter(([, value]) => isBh3Role(value))
            .map(([uid, value]) => ({
                uid,
                region: value.region || "",
                name: value.region_name || value.region || "未知服务器",
            }));
        if (!accounts.length) return "";

        const current = await redis.get(`xhh:bh3_uid:${e.user_id}`);
        let defaultText = "";
        if (!current) {
            const first = accounts[0];
            await redis.set(`xhh:bh3_uid:${e.user_id}`, first.uid);
            await redis.set(`xhh:bh3_region:${e.user_id}`, first.region);
            defaultText = `\n已自动设为默认水晶查询UID：${first.uid}（${first.name}）`;
        }
        const list = accounts.map((item, index) => `${index + 1}. ${item.uid}（${item.name}）`).join("\n");
        return `已绑定崩坏3账号：\n${list}${defaultText}\n如需切换默认水晶查询账号，请发送 #切换水晶uid`;
    }

    async mysReqErrHandler(e, args, reject) {
        if (!config().bdsb) return reject();
        let {
            data,
            mysApi,
            type
        } = args;
        if (![ 1034, 10035, 10041, 5003 ].includes(Number(args?.res?.retcode))) {
            return reject();
        }
        if (e.mysReq) return await mysApi.getData(type, data);

        mysApi.getUrl = (...args) => this.getUrl.apply(mysApi, args)

        const yaml_url = `./plugins/xhh/data/fp/${e.user_id}.yaml`;
        if (fs.existsSync(yaml_url)) {
            let data_ = fs.readFileSync(yaml_url, "utf-8");
            data_ = YAML.parse(data_);
            let fp;
            if (data_.fp) fp = data_.fp;
            if (!fp) return reject();
            if (data?.headers) {
                data.headers["x-rpc-device_fp"] = fp;
            } else {
                if (!data) data = {};
                data.headers = {
                    "x-rpc-device_fp": fp
                };
            }
            data.headers["x-rpc-device_id"] = data_.device_id
            if (!e.deviceFp) e.reply(`米游社访问异常,正在调用QQ：${e.user_id}常用设备重试米游社......`)
            e.deviceFp = true
        } else if ([ 1034, 10035 ].includes(Number(args?.res?.retcode))) {
            if (!config().Verification_API_KEY) return reject()
            let create = await mysApi.getData("createVerification")
            if (!create || create.retcode !== 0) return reject();
            let verify = await this.ManualVerify(e, create.data)
            if (!verify) {
                if (e.isGroup) {
                    Bot.pickGroup(e.group_id).sendMsg("自动解码失败！🥀")
                } else {
                    Bot.pickFriend(e.user_id).sendMsg("自动解码失败！🥀")
                }
                e.mysReq = true
                return reject();
            }
            let submit = await mysApi.getData("verifyVerification", verify)
            if (!submit || submit.retcode !== 0) return reject();
            e.mysReq = true
            await sleep(2000)
        } else return reject();

        let res = await mysApi.getData(type, data);
        if (![ 1034, 5003, 10035, 10041 ].includes(Number(res?.retcode))) {
            logger.mark(`[[xhh]mys重试成功][uid:${mysApi.uid}][qq:${e.user_id}]`)
            return res;
        }
        return reject();
    }

    getUrl(type, data = {}) {
        let urlMap = {
            ...this.apiTool.getUrlMap({
                ...data,
                deviceId: this.device
            }),
            createVerification: {
                url: "https://bbs-api.miyoushe.com/misc/wapi/createVerification",
                query: "gids=2&is_high=false"
            },
            verifyVerification: {
                url: "https://bbs-api.miyoushe.com/misc/wapi/verifyVerification",
                body: data
            }
        }
        if (!urlMap[type]) return false


        let {
            url,
            query = "",
            body = ""
        } = urlMap[type]

        if (query) url += `?${query}`
        if (body) body = JSON.stringify(body)

        let headers = this.getHeaders(query, body)
        if (this.isSr) headers["x-rpc-challenge_game"] = "6"
        if (this.game == "zzz") headers["x-rpc-challenge_game"] = "8"

        return {
            url,
            headers,
            body
        }
    }

    async yz(e, game, headers) {
        if (!config().Verification_API_KEY) return false
        //获取headers
        if (!headers) headers = mhy.getHeaders(e, e.user.getMysUser().ck)
        headers["x-rpc-client_type"] = 5
        headers.DS = mhy.getDs2("gids=2&is_high=false", "", 4)
        headers["x-rpc-challenge_game"] = game == "zzz" ? "8" : game == "sr" ? "6" : "2"

        let data = {
            headers,
            type: "createVerification"
        }

        let res = await api(e, data);
        if (!res || res.retcode !== 0) return false

        let body = await this.ManualVerify(e, res.data)

        if (!body) {
            e.reply("自动解码失败！")
            return false
        }
        body = JSON.stringify(body)
        headers.DS = mhy.getDs2("", body, 4)

        data = {
            headers,
            type: "verifyVerification",
            body
        }

        res = await api(e, data);
        if (!res || res.retcode !== 0) {
            e.reply("自动解码失败！🥀")
            return false
        }
        return true
    }


    async ManualVerify(e, data) {
        if (!data.gt) return false

        e.reply("查询该账号的米游社时遇到验证码，正在尝试解开🍀")

        const API_KEY = config().Verification_API_KEY
        const MAX_RETRIES = 8
        const INITIAL_DELAY = 3000
        const RETRY_DELAY = 1000
        const BASE_URL = "http://api.ttocr.com/api"

        // 第一步：创建识别请求
        const recognizeRes = await mysReq(`${BASE_URL}/recognize`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                appkey: API_KEY,
                gt: data.gt,
                challenge: data.challenge,
                itemid: 388,
                referer: "https://webstatic.mihoyo.com"
            })
        }).then(res => res.json())

        if (!recognizeRes.resultid) return false

        // 第二步：轮询结果
        const requestOptions = {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                appkey: API_KEY,
                resultid: recognizeRes.resultid
            })
        }

        let result
        let retries = 0

        await sleep(INITIAL_DELAY)

        while (retries < MAX_RETRIES) {
            result = await mysReq(`${BASE_URL}/results?appkey=${API_KEY}&resultid=${recognizeRes.resultid}`, requestOptions)
                .then(res => res.json())

            if (result?.status !== 2) break

            await sleep(RETRY_DELAY)
            retries++
        }

        // 处理成功结果
        if (result?.data && result.status === 1) {
            const msg = `自动解码成功☘️,用时：${result.time / 1000}秒\n将在2秒后重试！`
            if (e.isGroup) {
                Bot.pickGroup(e.group_id).sendMsg(msg)
            } else {
                Bot.pickFriend(e.user_id).sendMsg(msg)
            }

            return {
                geetest_challenge: result.data.challenge,
                geetest_validate: result.data.validate,
                geetest_seccode: `${result.data.validate}|jordan`
            }
        }

        return false
    }

    async yue(e) {
        if (!config().Verification_API_KEY) return false
        let url = "http://api.ttocr.com/api/points?appkey=" + config().Verification_API_KEY
        let data = await (await mysReq(url)).json()
        if (data.msg == "查询成功" && data.points) return e.reply(`剩余可用次数：约${Math.floor(data.points / 10)}次`)
        else return e.reply(data.msg)
    }

}
