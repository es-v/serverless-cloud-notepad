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
    for (const url of ['/list', '/edit/note', '/edit/abc']) {
        assert.equal((await send(url)).status, 401)
    }
    assert.equal((await send('/edit/note', new URLSearchParams())).status, 401)
    assert.equal((await send('/_admin/login', { passwd: 'bad' })).status, 401)
    assert.equal((await send('/share/' + 'a'.repeat(32))).status, 404)
    env.READ_LIMIT = { limit: async () => ({ success: false }) }
    assert.equal((await send('/note')).status, 429)
    delete env.ADMIN_PASSWORD
    assert.equal((await send('/list')).status, 503)
    assert.deepEqual(calls, [])
})

test('模板变量未替换时拒绝登录和读取', async () => {
    for (const key of ['ADMIN_PASSWORD', 'SCN_SECRET', 'SCN_SALT']) {
        const { env, send, calls } = setup()
        env[key] = '<' + key + '>'
        assert.equal((await send('/_admin/login', { passwd: env.ADMIN_PASSWORD })).status, 503)
        assert.equal((await send('/own')).status, 503)
        assert.deepEqual(calls, [])
    }
})

test('空表单、空白、跨站请求和未确认删除都不碰 KV，不存在的笔记不删除', async () => {
    const { send, calls, login } = setup()
    await login()
    for (const input of [{}, { t: '' }, { t: '   ' }]) {
        assert.equal((await send('/edit/abc', new URLSearchParams(input))).status, 400)
    }
    assert.equal((await send('/edit/abc/delete', {})).status, 400)
    assert.equal((await send('/edit/abc/delete', { confirm: true }, false, 'https://other.test')).status, 403)
    assert.deepEqual(calls, [])
    await send('/edit/abc/delete', { confirm: true })
    assert.deepEqual(calls, ['notes.read'])
})

test('原始编码键、未知元数据、特殊字符保留，重复内容不写入，退出后失效', async () => {
    const { send, calls, login, env } = setup()
    await login()
    const key = encodeURIComponent('笔记')
    env.NOTES.entries.set(key, { value: 'old', metadata: { extra: 42 } })
    const text = '</textarea><script>bad()</script>'
    for (let i = 0; i < 2; i++) await send('/edit/' + key, new URLSearchParams({ t: text }))
    assert.deepEqual(calls, ['notes.read', 'notes.write', 'notes.read'])
    assert.equal(env.NOTES.entries.get(key).metadata.extra, 42)
    assert.match(await (await send('/' + key)).text(), /&lt;\/textarea&gt;/)
    assert.ok((await (await send('/list')).text()).includes('href="/' + key + '"'))
    await send('/_admin/logout', {})
    assert.equal((await send('/list')).status, 401)
})

test('新建、编辑、只读、分享、撤销和删除使用同一个原始键', async () => {
    const { send, login, env } = setup()
    await login()
    assert.match((await send('/')).headers.get('location'), /^\/edit\/[a-f0-9]{12}$/)
    for (const key of ['own', encodeURIComponent('中文 笔记'), 'file.md', 'auth']) {
        const edit = '/edit/' + key
        const view = '/' + key
        const guest = () => send(view, undefined, true)
        assert.equal((await send(edit, undefined, true)).status, 401)
        assert.equal((await send(edit, new URLSearchParams({ t: '# Heading' }))).status, 200)
        assert.equal(env.NOTES.entries.get(key).value, '# Heading')
        const locked = await guest()
        assert.equal(locked.status, 401)
        assert.doesNotMatch(await locked.text(), /Heading/)
        assert.match(await (await send(view)).text(), /id="preview-md"/)
        assert.equal((await send(edit + '/setting', { share: true })).status, 200)
        await send(edit, new URLSearchParams({ t: '# Heading 2' }))
        const publicPage = await (await guest()).text()
        assert.match(publicPage, /id="preview-md"/)
        assert.match(publicPage, /Heading 2/)
        assert.doesNotMatch(publicPage, /opt-pw|opt-share/)
        assert.equal((await send('/share/' + key + '.md')).status, 404)
        assert.equal((await send(edit + '/setting', { share: false }, true)).status, 401)
        await send(edit + '/setting', { share: false })
        assert.equal((await guest()).status, 401)
        await send(edit + '/delete', { confirm: true })
        assert.equal((await guest()).status, 404)
    }
})

test('旧笔记按已有密码及分享标记读取，无标记默认私有', async () => {
    const { send, env } = setup()
    for (const [name, metadata] of [['old', null], ['off', { share: false }], ['public', { share: true }]]) {
        env.NOTES.entries.set(name, { value: 'original', metadata })
        assert.equal((await send('/' + name)).status, name === 'public' ? 200 : 401)
    }
    env.NOTES.entries.set('locked', { value: 'private-body', metadata: { pw: saltPw('old', env) } })
    assert.match(await (await send('/locked')).text(), /id="unlock"/)
    assert.equal((await send('/_read/locked/auth', { passwd: 'old' })).status, 200)
    assert.match(await (await send('/locked')).text(), /private-body/)
})

test('设置密码自动分享，读者不能编辑，改密使旧会话失效，清除密码后私有', async () => {
    const { send, env, login } = setup()
    const edit = '/edit/abc'
    const auth = '/_read/abc/auth'
    await login()
    await send(edit, new URLSearchParams({ t: 'private-body' }))
    await send(edit + '/pw', { passwd: 'old' })
    assert.equal(env.NOTES.entries.get('abc').metadata.share, true)
    await send('/_admin/logout', {})
    const locked = await (await send('/abc')).text()
    assert.match(locked, /id="unlock"/)
    assert.doesNotMatch(locked, /private-body/)
    assert.equal((await send(auth, { passwd: 'bad' })).status, 403)
    assert.equal((await send(auth, { passwd: 'old' })).status, 200)
    assert.match(await (await send('/abc')).text(), /private-body/)
    assert.equal((await send(edit)).status, 401)
    assert.equal((await send(edit + '/export', {})).status, 401)
    assert.equal((await send(edit, new URLSearchParams({ t: 'changed' }))).status, 401)
    await login()
    assert.equal((await send(edit + '/delete', { confirm: true })).status, 403)
    assert.equal((await send(edit + '/auth', { passwd: 'old' })).status, 200)
    assert.equal((await send(edit + '/setting', { share: false })).status, 409)
    await send(edit + '/pw', { passwd: 'new' })
    assert.doesNotMatch(await (await send('/abc')).text(), /private-body/)
    assert.equal((await send(auth, { passwd: 'old' })).status, 403)
    await send(edit + '/pw', { passwd: '' })
    assert.equal((await send('/abc', undefined, true)).status, 401)
    assert.match(await (await send('/abc')).text(), /private-body/)
})

test('只读解锁限流和跨站拦截均在 KV 查询前执行', async () => {
    const { send, env, calls } = setup()
    const auth = '/_read/abc/auth'
    assert.equal((await send(auth, { passwd: 'bad' }, true, 'https://other.test')).status, 403)
    env.LOGIN_LIMIT = { limit: async () => ({ success: false }) }
    assert.equal((await send(auth, { passwd: 'bad' })).status, 429)
    assert.deepEqual(calls, [])
})
