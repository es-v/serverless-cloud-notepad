import test from 'node:test'
import assert from 'node:assert/strict'
import worker from './src/index.js'
import { saltPw } from './src/helper.js'

function setup() {
    const calls = []
    function namespace(name) {
        const entries = new Map()
        return {
            entries,
            async getWithMetadata(key) {
                calls.push(name + '.read')
                return structuredClone(entries.get(key) || { value: null, metadata: null })
            },
            async get(key) { return (await this.getWithMetadata(key)).value },
            async put(key, value, options) {
                calls.push(name + '.write')
                entries.set(key, structuredClone({ value, metadata: options?.metadata }))
            },
            async delete(key) {
                calls.push(name + '.delete')
                entries.delete(key)
            },
            async list() {
                calls.push(name + '.list')
                return { list_complete: true, keys: Array.from(entries, ([name, item]) => ({ name, metadata: item.metadata })) }
            },
        }
    }
    const limit = { limit: async () => ({ success: true }) }
    const env = { NOTES: namespace('notes'), LOGIN_LIMIT: limit, READ_LIMIT: limit,
        ADMIN_PASSWORD: crypto.randomUUID(), SCN_SECRET: crypto.randomUUID(), SCN_SALT: crypto.randomUUID() }
    const origin = 'https://notes.test'
    const cookies = new Map()
    async function send(path, data, guest = false, source = origin) {
        const cookie = guest ? '' : [...cookies.values()].join('; ')
        const body = data instanceof URLSearchParams ? data : JSON.stringify(data)
        const response = await worker.fetch(new Request(origin + path, {
            method: data ? 'POST' : 'GET', headers: { origin: source, cookie }, body,
        }), env)
        for (const c of response.headers.getSetCookie()) cookies.set(c.split('=')[0], c.split(';')[0])
        return response
    }
    const login = async () => assert.equal((await send('/_admin/login', { passwd: env.ADMIN_PASSWORD })).status, 200)
    return { calls, env, send, login }
}

test('未认证、无效分享、登录失败不访问 KV', async () => {
    const { send, calls, env } = setup()
    for (const url of ['/list', '/note', '/favicon.ico']) {
        assert.equal((await send(url)).status, 401)
    }
    assert.equal((await send('/note', new URLSearchParams())).status, 401)
    assert.equal((await send('/_admin/login', { passwd: 'bad' })).status, 401)
    assert.equal((await send('/share/' + 'a'.repeat(32))).status, 404)
    env.READ_LIMIT = { limit: async () => ({ success: false }) }
    assert.equal((await send('/share/note.md')).status, 429)
    delete env.ADMIN_PASSWORD
    assert.equal((await send('/list')).status, 503)
    assert.deepEqual(calls, [])
})

test('模板变量未替换时拒绝登录和读取', async () => {
    for (const key of ['ADMIN_PASSWORD', 'SCN_SECRET', 'SCN_SALT']) {
        const { env, send, calls } = setup()
        env[key] = '<' + key + '>'
        assert.equal((await send('/_admin/login', { passwd: env.ADMIN_PASSWORD })).status, 503)
        assert.equal((await send('/share/own.md')).status, 503)
        assert.deepEqual(calls, [])
    }
})

test('空表单、空白、跨站请求和未确认删除都不碰 KV，不存在的笔记不删除', async () => {
    const { send, calls, login } = setup()
    await login()
    for (const input of [{}, { t: '' }, { t: '   ' }]) {
        assert.equal((await send('/abc', new URLSearchParams(input))).status, 400)
    }
    assert.equal((await send('/abc/delete', {})).status, 400)
    assert.equal((await send('/abc/delete', { confirm: true }, false, 'https://other.test')).status, 403)
    assert.deepEqual(calls, [])
    await send('/abc/delete', { confirm: true })
    assert.deepEqual(calls, ['notes.read'])
})

test('原始编码键、未知元数据、特殊字符保留，重复内容不写入，退出后失效', async () => {
    const { send, calls, login, env } = setup()
    await login()
    const key = encodeURIComponent('笔记')
    env.NOTES.entries.set(key, { value: 'old', metadata: { extra: 42 } })
    const text = '</textarea><script>bad()</script>'
    for (let i = 0; i < 2; i++) await send('/' + key, new URLSearchParams({ t: text }))
    assert.deepEqual(calls, ['notes.read', 'notes.write', 'notes.read'])
    assert.equal(env.NOTES.entries.get(key).metadata.extra, 42)
    assert.match(await (await send('/' + key)).text(), /&lt;\/textarea&gt;/)
    assert.ok((await (await send('/list')).text()).includes('href="/' + key + '"'))
    await send('/_admin/logout', {})
    assert.equal((await send('/list')).status, 401)
})

test('普通笔记保存后自动公开，无需开启，删除后返回 404', async () => {
    const { send, login, env, calls } = setup()
    await login()
    for (const key of ['own', encodeURIComponent('中文 笔记'), 'file.md']) {
        const path = '/' + key
        const url = '/share/' + key + '.md'
        await send(path, new URLSearchParams({ t: '# Heading' }))
        const start = calls.length
        const page = await (await send(url, undefined, true)).text()
        assert.deepEqual(calls.slice(start), ['notes.read'])
        assert.match(page, /id="preview-md"/)
        assert.match(page, /# Heading/)
        assert.doesNotMatch(page, /opt-pw|opt-share/)
        assert.equal(env.NOTES.entries.get(key).metadata.mode, undefined)
        assert.equal((await send(path + '/setting', { share: true })).status, 400)
        await send(path + '/delete', { confirm: true })
        assert.equal((await send(url, undefined, true)).status, 404)
    }
    env.NOTES.entries.set('old', { value: 'already public', metadata: { share: false } })
    assert.match(await (await send('/share/old.md', undefined, true)).text(), /already public/)
})

test('访客输入笔记密码后只能阅读指定笔记，不能编辑或导出', async () => {
    const { send, env, login } = setup()
    const url = '/share/abc.md'
    const metadata = { pw: saltPw('old', env), share: true }
    env.NOTES.entries.set('abc', { value: 'private-body', metadata })
    env.NOTES.entries.set('other', { value: 'other-body', metadata })
    const locked = await (await send(url)).text()
    assert.match(locked, /id="unlock"/)
    assert.doesNotMatch(locked, /private-body/)
    assert.equal((await send(url + '/auth', { passwd: 'bad' })).status, 403)
    assert.equal((await send(url + '/auth', { passwd: 'old' })).status, 200)
    assert.match(await (await send(url)).text(), /private-body/)
    assert.doesNotMatch(await (await send('/share/other.md')).text(), /other-body/)
    assert.equal((await send('/list')).status, 401)
    assert.equal((await send('/abc/export', {})).status, 401)
    assert.equal((await send('/abc', new URLSearchParams({ t: 'changed' }))).status, 401)
    await login()
    assert.equal((await send('/abc/delete', { confirm: true })).status, 403)
    assert.equal((await send('/abc/export', {})).status, 403)
    assert.equal((await send('/abc/auth', { passwd: 'old' })).status, 200)
    assert.match(await (await send('/abc')).text(), /private-body/)
    await send('/abc/pw', { passwd: 'new' })
    assert.doesNotMatch(await (await send(url)).text(), /private-body/)
    assert.equal((await send(url + '/auth', { passwd: 'old' })).status, 403)
    await send('/abc/pw', { passwd: '' })
    assert.match(await (await send(url, undefined, true)).text(), /private-body/)
})

test('只读解锁限流和跨站拦截均在 KV 查询前执行', async () => {
    const { send, env, calls } = setup()
    const auth = '/share/abc.md/auth'
    assert.equal((await send(auth, { passwd: 'bad' }, true, 'https://other.test')).status, 403)
    env.LOGIN_LIMIT = { limit: async () => ({ success: false }) }
    assert.equal((await send(auth, { passwd: 'bad' })).status, 429)
    assert.deepEqual(calls, [])
})
