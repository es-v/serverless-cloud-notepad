import { Edit, Share, NeedPasswd, Page404, Login, List } from './template.js'
import { equal, html, json, saltPw, session, titleOf } from './helper.js'

const randomId = () => crypto.randomUUID().replaceAll('-', '')
const missing = lang => html(Page404({ lang, title: '404' }), 404)
const invalid = () => json(400, '请求参数不正确')

function unlock(access, password, hash, env, seconds) {
    if (!hash || !equal(saltPw(password, env), hash)) return json(403, '笔记密码错误')
    return json(0, null, access.issue(seconds))
}

async function handle(request, env) {
    const url = new URL(request.url)
    const route = url.pathname
    const lang = /\bzh\b/i.test(request.headers.get('Accept-Language')) ? 'zh' : 'en'
    const post = request.method === 'POST'
    const ip = request.headers.get('CF-Connecting-IP') || 'local'
    if (route.startsWith('/assets/')) return env.ASSETS.fetch(request)
    if (route === '/robots.txt') return new Response('User-agent: *\nDisallow: /')
    if (!post && request.method !== 'GET') return new Response(null, { status: 405 })
    if (post && request.headers.get('Origin') !== url.origin) return json(403, '请求来源无效')

    const required = ['ADMIN_PASSWORD', 'SCN_SECRET', 'SCN_SALT']
    if (required.some(key => !env[key]?.trim() || env[key] === '<' + key + '>')) {
        return json(503, '请配置 ADMIN_PASSWORD、SCN_SECRET 和 SCN_SALT')
    }
    const admin = session(request, env)
    const loginRequired = () => post ? json(401, '请重新登录') : html(Login(), 401)
    // 阅读入口直接使用原始键名，验证笔记密码的接口与编辑接口分离。
    const reader = post ? route.match(/^\/_read\/([^/]+)\/auth$/) : route.match(/^\/([^/]+)\/?$/)
    if (reader && reader[1] !== 'list') {
        const key = reader[1]
        if (key.length > 512 || key === 'robots.txt') return missing(lang)
        const limiter = post ? env.LOGIN_LIMIT : env.READ_LIMIT
        if (!(await limiter.limit({ key: ip })).success) return json(429, '访问过于频繁，请稍后再试')
        const input = post ? await request.json().catch(() => null) : null
        if (post && typeof input?.passwd !== 'string') return invalid()
        const { value, metadata } = await env.NOTES.getWithMetadata(key)
        if (value === null) return post ? json(404, '笔记不存在') : missing(lang)
        if (metadata?.pw) {
            const access = session(request, env, ['reader', key, metadata.pw])
            if (post) return unlock(access, input.passwd, metadata.pw, env, 3600)
            if (!access.valid) return html(NeedPasswd())
        } else {
            if (post) return invalid()
            if (metadata?.share !== true && !admin.valid) return loginRequired()
        }
        return html(Share({ lang, title: titleOf(key), content: value, ext: metadata || {} }))
    }
    if (route.startsWith('/share/')) return missing(lang)

    if (post && route === '/_admin/login') {
        if (!(await env.LOGIN_LIMIT.limit({ key: ip })).success) return json(429, '尝试过多，请稍后再试')
        const input = await request.json().catch(() => null)
        if (typeof input?.passwd !== 'string' || !equal(input.passwd, env.ADMIN_PASSWORD)) {
            return json(401, '管理员密码错误')
        }
        return json(0, null, admin.issue())
    }
    if (!admin.valid) return loginRequired()
    if (post && route === '/_admin/logout') {
        const res = json(0, null, admin.issue(0))
        res.headers.append('Set-Cookie', session(request, env, 'logout').issue(0))
        res.headers.append('Set-Cookie', session(request, env, ['reader']).issue(0))
        return res
    }
    if (!post && route === '/') {
        return new Response(null, { status: 302, headers: { Location: '/edit/' + randomId().slice(0, 12) } })
    }
    if (!post && (route === '/list' || route === '/list/')) {
        const cursor = url.searchParams.get('cursor') || undefined
        const result = await env.NOTES.list({ limit: 100, cursor })
        return html(List(result))
    }

    const match = route.match(/^\/edit\/([^/]+)(?:\/(auth|pw|setting|delete|export))?\/?$/)
    if (!match || (!post && match[2]) || ['list', 'robots.txt'].includes(match[1])) return missing(lang)
    const [, path, action] = match
    if (path.length > 512) return invalid()
    let data
    if (post) {
        if (!action) {
            const form = await request.formData().catch(() => null)
            const text = form?.get('t')
            if (typeof text !== 'string' || !text.trim() || form.getAll('t').length !== 1) return invalid()
            data = { text }
        } else {
            data = await request.json().catch(() => null)
            if (action === 'delete' && data?.confirm !== true) return invalid()
            if (action === 'setting') {
                const mode = ['plain', 'md'].includes(data?.mode)
                const share = typeof data?.share === 'boolean'
                if (mode === share) return invalid()
            }
            if (action === 'auth' || action === 'pw') {
                if (typeof data?.passwd !== 'string') return invalid()
                if (!(await env.LOGIN_LIMIT.limit({ key: ip })).success) return json(429, '尝试过多')
            }
        }
    }

    const { value, metadata } = await env.NOTES.getWithMetadata(path)
    const meta = metadata || {}
    const note = session(request, env, ['note', path, meta.pw])
    const page = { lang, title: titleOf(path) }
    if (action === 'auth') return unlock(note, data.passwd, meta.pw, env)
    if (meta.pw && !note.valid) return post ? json(403, '请解锁笔记') : html(NeedPasswd(page))
    if (!post) return html(Edit({ ...page, content: value, ext: meta }))

    // 只在下次正常写入时清理旧字段，不为迁移额外读写 KV。
    delete meta.shareId
    delete meta.shareFormat
    const save = () => env.NOTES.put(path, value ?? '', { metadata: meta })
    switch (action) {
        case 'export':
            if (value === null) return json(404, '笔记不存在')
            return json(0, { path, value, mode: meta.mode || 'plain', updateAt: meta.updateAt })
        case 'delete':
            if (value === null) return json()
            await env.NOTES.delete(path)
            break
        case 'pw': {
            const pw = data.passwd ? saltPw(data.passwd, env) : undefined
            if (meta.pw !== pw) {
                meta.pw = pw
                // 设密时按密码分享，移除密码后恢复私有。
                meta.share = Boolean(pw)
                await save()
            }
            return json(0, null, session(request, env, ['note', path, pw]).issue(pw ? 604800 : 0))
        }
        case 'setting':
            if (typeof data.share === 'boolean') {
                if (meta.pw) return json(409, '已设密的笔记自动凭密码分享')
                if (data.share && !value?.trim()) return json(400, '请先保存笔记内容')
                if (data.share !== (meta.share === true)) {
                    meta.share = data.share
                    await save()
                }
            } else if (data.mode !== (meta.mode || 'plain')) {
                meta.mode = data.mode
                await save()
            }
            break
        default:
            if (value !== data.text) {
                meta.updateAt = Math.floor(Date.now() / 1000)
                await env.NOTES.put(path, data.text, { metadata: meta })
            }
    }
    return json()
}

export default {
    async fetch(request, env) {
        let response
        try {
            response = await handle(request, env)
        } catch (error) {
            console.error('Worker request failed', error.name)
            response = json(503, '操作失败，请检查 KV 配额或稍后重试')
        }
        if (new URL(request.url).pathname.startsWith('/assets/')) return response
        response.headers.set('Cache-Control', 'private, no-store')
        response.headers.set('Referrer-Policy', 'no-referrer')
        response.headers.set('X-Content-Type-Options', 'nosniff')
        response.headers.set('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        return response
    },
}
