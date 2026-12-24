import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

const md5 = text => createHash('md5').update(text).digest('hex')
// 保留旧笔记密码格式，管理员使用独立的密码和会话。
export const saltPw = (password, env) => md5(md5(password) + '+' + env.SCN_SALT)

export function equal(a, b) {
    const hash = value => createHash('sha256').update(value).digest()
    return timingSafeEqual(hash(a), hash(b))
}

function signature(env, scope, expires) {
    return createHmac('sha256', env.SCN_SECRET)
        .update(JSON.stringify([env.ADMIN_PASSWORD, scope, expires])).digest('hex')
}

export function session(request, env, scope = 'admin') {
    const name = scope === 'admin' ? 'admin' : scope[0] === 'reader' ? 'reader' : 'note'
    const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
    const cookie = request.headers.get('Cookie') || ''
    const token = cookie.split(';').map(s => s.trim()).find(s => s.startsWith(name + '='))
    const [, expires, mac] = token?.match(/=(\d+)\.([a-f0-9]{64})$/) || []
    return {
        valid: Number(expires) > Date.now() && equal(mac, signature(env, scope, expires)),
        issue(seconds = 604800) {
            const end = String(Date.now() + seconds * 1000)
            const value = seconds ? end + '.' + signature(env, scope, end) : ''
            return name + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + seconds + secure
        },
    }
}

export function json(err = 0, data, cookie) {
    const headers = cookie ? { 'Set-Cookie': cookie } : {}
    return Response.json(err ? { err, msg: data } : { err, data }, { status: err || 200, headers })
}

export const html = (body, status = 200) => new Response(body, {
    status, headers: { 'Content-Type': 'text/html;charset=UTF-8' },
})

export const escapeHTML = value => String(value ?? '').replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

export function titleOf(path) {
    try { return decodeURIComponent(path) } catch { return path }
}
