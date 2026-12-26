const DEFAULT_LANG = 'en'
const SUPPORTED_LANG = {
    'en': {
        err: 'Error',
        enpw: 'Set a password to share with readers. Clear it to make this note private.',
        pwss: 'Password set successfully.',
        pwrs: 'Password removed successfully.',
    },
    'zh': {
        err: '出错了',
        enpw: '设置密码将自动凭密码分享，清除密码后仅管理员可读',
        pwss: '密码设置成功！',
        pwrs: '密码清除成功！',
    }
}

const getI18n = key => {
    const userLang = (navigator.language || navigator.userLanguage || DEFAULT_LANG).split('-')[0]
    const targetLang = Object.keys(SUPPORTED_LANG).find(l => l === userLang) || DEFAULT_LANG
    return SUPPORTED_LANG[targetLang][key]
}

const errHandle = (err) => {
    alert(`${getI18n('err')}: ${err}`)
}

const $ = selector => document.querySelector(selector)
const path = location.pathname.replace(/\/$/, '')

async function post(url, body) {
    const form = body instanceof URLSearchParams
    const response = await fetch(url, {
        method: 'POST',
        headers: form ? {} : { 'Content-Type': 'application/json' },
        body: form ? body : JSON.stringify(body),
    })
    const result = await response.json()
    if (!response.ok || result.err) throw new Error(result.msg || response.status)
    return result.data
}

const form = $('form')
if (form) {
    form.onsubmit = async event => {
        event.preventDefault()
        try {
            const auth = path.startsWith('/edit/') ? path + '/auth' : '/_read' + path + '/auth'
            await post(form.id === 'login' ? '/_admin/login' : auth, { passwd: $('#password').value })
            location.reload()
        } catch (error) {
            $('[role=alert]').textContent = error.message
        }
    }
}

if ($('#logout')) {
    $('#logout').onclick = () => post('/_admin/logout', {}).then(() => location.reload()).catch(errHandle)
    $('#export').onclick = async event => {
        const button = event.currentTarget
        const notes = []
        const skipped = []
        button.disabled = true
        try {
            for (const link of document.querySelectorAll('tbody tr:not([hidden]) td:first-child a')) {
                try {
                    notes.push(await post(link.pathname + '/export', {}))
                } catch (error) {
                    skipped.push(link.textContent + ' (' + error.message + ')')
                }
            }
            if (notes.length) {
                const download = document.createElement('a')
                download.href = URL.createObjectURL(new Blob([JSON.stringify(notes, null, 2)], { type: 'application/json' }))
                download.download = 'notepad-' + Date.now() + '.json'
                download.click()
                setTimeout(() => URL.revokeObjectURL(download.href), 30000)
            }
            if (skipped.length) alert('以下笔记未导出：\n' + skipped.join('\n'))
        } finally {
            button.disabled = false
        }
    }
    $('input[type=search]').oninput = event => {
        const term = event.target.value.toLowerCase()
        for (const row of document.querySelectorAll('tbody tr')) {
            row.hidden = !row.cells[0].textContent.toLowerCase().includes(term)
        }
    }
}

function preview(text) {
    if ($('#preview-plain')) $('#preview-plain').textContent = text
    if ($('#preview-md')) $('#preview-md').innerHTML = DOMPurify.sanitize(marked.parse(text), {
        USE_PROFILES: { html: true }, SANITIZE_NAMED_PROPS: true,
    })
}

if (document.body.dataset.view === 'share') preview($('#contents').value)
if (document.body.dataset.view === 'edit') edit()

function edit() {
    const editor = $('#contents')
    const status = $('#status')
    const remove = $('#remove')
    const loading = $('#loading')
    const modal = $('.share-modal')
    let saved = editor.value
    let timer
    let queue = Promise.resolve()
    let nextWrite = 0
    preview(saved)
    editor.readOnly = false

    // 同一个 KV 键的保存和设置操作串行执行，给连续写入留出间隔。
    function enqueue(task) {
        const result = queue.then(async () => {
            if (nextWrite > Date.now()) await new Promise(resolve => setTimeout(resolve, nextWrite - Date.now()))
            loading.style.display = 'inline-block'
            try {
                await task()
            } finally {
                loading.style.display = 'none'
            }
        })
        queue = result.catch(error => {
            status.textContent = '操作失败，点击重试保存'
            errHandle(error.message)
        })
        return result
    }

    async function write(suffix, data) {
        const result = await post(path + suffix, data)
        nextWrite = Date.now() + 1100
        return result
    }

    async function flush() {
        if (editor.value !== saved) {
            if (!editor.value.trim()) throw new Error('请先恢复正文或确认删除')
            await save()
            await new Promise(resolve => setTimeout(resolve, 1100))
        }
    }

    async function save() {
        const text = editor.value
        if (!text.trim() || saved === text) return
        await write('', new URLSearchParams({ t: text }))
        saved = text
        status.textContent = editor.value === text ? '已保存' : '未保存'
    }

    editor.oninput = () => {
        preview(editor.value)
        clearTimeout(timer)
        remove.hidden = !!editor.value.trim() || !saved
        status.textContent = saved === editor.value ? '' : '未保存'
        if (editor.value.trim()) timer = setTimeout(() => enqueue(save), 1200)
    }
    status.onclick = () => enqueue(save)
    window.addEventListener('beforeunload', event => {
        if (editor.value !== saved) {
            event.preventDefault()
            event.returnValue = true
        }
    })
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && editor.value !== saved) enqueue(save)
    })
    remove.onclick = () => {
        if (!confirm('确定永久删除这篇笔记？只读链接也会失效。')) return
        enqueue(async () => {
            if (editor.value.trim()) return
            editor.readOnly = true
            try {
                await write('/delete', { confirm: true })
                saved = editor.value
                location.assign('/list')
            } finally {
                editor.readOnly = false
            }
        })
    }

    const share = $('.opt-share input')
    const passwordButton = $('.opt-pw')
    function updateSharing(locked) {
        share.disabled = locked
        if (locked) share.checked = true
        $('.opt-share').title = locked ? '已设置笔记密码，自动凭密码分享' : ''
    }
    updateSharing(share.disabled)
    passwordButton.onclick = () => {
        const password = prompt(getI18n('enpw'))
        if (password === null) return
        const passwd = password.trim()
        if (!passwd && !share.disabled) return
        const wasLocked = share.disabled
        passwordButton.disabled = share.disabled = true
        enqueue(async () => {
            try {
                await write('/pw', { passwd })
                share.checked = !!passwd
                updateSharing(!!passwd)
                passwordButton.textContent = passwd ? '修改密码' : '设置密码'
                alert(getI18n(passwd ? 'pwss' : 'pwrs'))
            } catch (error) {
                updateSharing(wasLocked)
                throw error
            } finally {
                passwordButton.disabled = false
            }
        })
    }
    $('#share-link').onclick = () => {
        $('.share-modal input').value = location.origin + path.slice('/edit'.length)
        modal.style.display = 'block'
    }
    share.onchange = () => {
        const checked = share.checked
        passwordButton.disabled = share.disabled = true
        enqueue(async () => {
            try {
                if (checked) await flush()
                await write('/setting', { share: checked })
                status.textContent = checked ? '已公开' : '仅管理员'
            } catch (error) {
                share.checked = !checked
                throw error
            } finally {
                passwordButton.disabled = share.disabled = false
            }
        })
    }
    const toggle = $('.opt-mode input')
    toggle.onchange = () => {
        const checked = toggle.checked
        toggle.disabled = true
        enqueue(async () => {
            try {
                await flush()
                await write('/setting', { mode: checked ? 'md' : 'plain' })
                if (editor.value === saved) location.reload()
                else status.textContent = '保存后刷新以切换模式'
            } catch (error) {
                toggle.checked = !checked
                throw error
            } finally {
                toggle.disabled = false
            }
        })
    }
    $('.close-btn').onclick = () => { modal.style.display = 'none' }
    $('.share-modal button').onclick = async () => {
        try {
            await clipboardCopy($('.share-modal input').value)
            modal.style.display = 'none'
        } catch (error) { errHandle(error) }
    }
}
