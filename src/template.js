import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn.js'
import relativeTime from 'dayjs/plugin/relativeTime.js'
import { CDN_PREFIX, SUPPORTED_LANG } from './constant.js'
import { escapeHTML, titleOf } from './helper.js'

import utc from 'dayjs/plugin/utc.js'

dayjs.extend(utc)
dayjs.extend(relativeTime)

const SWITCHER = (text, open, className = '', disabled = false) => `
<span class="opt-desc">${text}</span>
<label class="opt-switcher ${className}">
  <input type="checkbox" aria-label="${text}" ${disabled ? 'disabled' : ''} ${open ? 'checked' : ''}>
  <span class="slider round"></span>
</label>
`
const FOOTER = ({ lang, isEdit, updateAt, pw, mode, share }) => `
    <div class="footer">
        ${isEdit ? `
            <div class="opt">
                <a href="/list" style="color:#326cca;margin-right:10px">${lang === 'zh' ? '列表' : 'List'}</a>
                <button class="opt-button opt-pw">${pw ? SUPPORTED_LANG[lang].changePW : SUPPORTED_LANG[lang].setPW}</button>
                ${SWITCHER('Markdown', mode === 'md', 'opt-mode')}
                ${SWITCHER(lang === 'zh' ? '分享' : 'Share', !!pw || share === true, 'opt-share', !!pw)}
                <button id="share-link">${SUPPORTED_LANG[lang].readLink}</button>
            </div>
            ` : ''
    }
        ${isEdit ? '<button id="remove" class="opt-button" hidden>删除笔记</button><span id="status" role="status"></span>' : ''}
        <a class="github-link" title="Github" target="_blank" href="https://github.com/s0urcelab/serverless-cloud-notepad" rel="noreferrer">
            <svg viewBox="64 64 896 896" focusable="false" data-icon="github" width="1em" height="1em" fill="currentColor" aria-hidden="true"><path d="M511.6 76.3C264.3 76.2 64 276.4 64 523.5 64 718.9 189.3 885 363.8 946c23.5 5.9 19.9-10.8 19.9-22.2v-77.5c-135.7 15.9-141.2-73.9-150.3-88.9C215 726 171.5 718 184.5 703c30.9-15.9 62.4 4 98.9 57.9 26.4 39.1 77.9 32.5 104 26 5.7-23.5 17.9-44.5 34.7-60.8-140.6-25.2-199.2-111-199.2-213 0-49.5 16.3-95 48.3-131.7-20.4-60.5 1.9-112.3 4.9-120 58.1-5.2 118.5 41.6 123.2 45.3 33-8.9 70.7-13.6 112.9-13.6 42.4 0 80.2 4.9 113.5 13.9 11.3-8.6 67.3-48.8 121.3-43.9 2.9 7.7 24.7 58.3 5.5 118 32.4 36.8 48.9 82.7 48.9 132.3 0 102.2-59 188.1-200 212.9a127.5 127.5 0 0138.1 91v112.5c.8 9 0 17.9 15 17.9 177.1-59.7 304.6-227 304.6-424.1 0-247.2-200.4-447.3-447.5-447.3z"></path></svg>
        </a>
        ${updateAt ? `<span class="last-modified">${SUPPORTED_LANG[lang].lastModified} ${dayjs.unix(updateAt).locale(lang === 'zh' ? 'zh-cn' : 'en').fromNow()}</span>` : ''}
    </div>
`
const MODAL = lang => `
<div class="modal share-modal">
    <div class="modal-mask"></div>
    <div class="modal-content">
        <span class="close-btn">x</span>
        <div class="modal-body">
            <input type="text" readonly value="" />
            <button class="opt-button">${SUPPORTED_LANG[lang].copy}</button>
        </div>
    </div>
</div>
`
const HTML = ({ lang, title, content, ext = {}, tips, isEdit }) => `
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8" />
    <meta http-equiv="X-UA-Compatible" content="IE=edge">
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHTML(title)} — Cloud Notepad</title>
    <link href="${CDN_PREFIX}/favicon.ico" rel="shortcut icon" type="image/ico" />
    <link href="${CDN_PREFIX}/css/app.css" rel="stylesheet" media="screen" />
</head>
<body data-view="${isEdit ? 'edit' : tips ? 'error' : 'share'}">
    <div class="note-container">
        <div class="stack">
            <div class="layer_1">
                <div class="layer_2">
                    <div class="layer_3">
                        ${tips ? `<div class="tips">${tips}</div>` : ''}
                        <textarea readonly id="contents" class="contents ${isEdit ? '' : 'hide'}" spellcheck="true" placeholder="${SUPPORTED_LANG[lang].emptyPH}">
${escapeHTML(content)}</textarea>
                        ${(isEdit && ext.mode === 'md') ? '<div class="divide-line"></div>' : ''}
                        ${tips || (isEdit && ext.mode !== 'md') ? '' : `<div id="preview-${ext.mode === 'md' ? 'md' : 'plain'}" class="contents"></div>`}
                    </div>
                </div>
            </div>
        </div>
    </div>
    <style>@media(max-width:650px){.footer{padding:0 8px;flex-wrap:wrap;height:auto;gap:5px}.opt{flex-wrap:wrap;row-gap:5px}.github-link,.last-modified{display:none}.opt-desc{margin-left:6px}.note-container{padding:18px 14px 0}}</style>
    <div id="loading"></div>
    ${isEdit ? MODAL(lang) : ''}
    ${FOOTER({ ...ext, isEdit, lang })}
    ${ext.mode === 'md' ? `<script src="${CDN_PREFIX}/js/purify.min.js"></script>` : ''}
    ${ext.mode === 'md' ? `<script src="${CDN_PREFIX}/js/marked.min.js"></script>` : ''}
    <script src="${CDN_PREFIX}/js/clip.js"></script>
    <script src="${CDN_PREFIX}/js/app.js"></script>
</body>
</html>
`

export const Edit = data => HTML({ isEdit: true, ...data })
export const Share = data => HTML({ ...data, ext: { ...data.ext, mode: 'md' } })
export const Page404 = data => HTML({ tips: SUPPORTED_LANG[data.lang].tip404, ...data })

const panel = (title, body) => `<!DOCTYPE html>
<html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — Cloud Notepad</title><link rel="stylesheet" href="/assets/css/app.css">
<style>
main{max-width:740px;margin:10vh auto;padding:26px;background:white;color:#343a45;border-radius:5px}
form{display:grid;gap:16px;max-width:320px;margin:auto;padding:28px 0}
input,button.opt-button{padding:10px;font-size:15px}input{border:1px solid #ccd4de;border-radius:4px;min-width:0}
a{color:#276aca;text-decoration:none}table{width:100%;border-collapse:collapse;margin:18px 0}
td,th{text-align:left;padding:12px 4px;border-bottom:1px solid #eee;overflow-wrap:anywhere}
nav{display:flex;gap:14px;align-items:center;flex-wrap:wrap}nav input{flex:1}
</style></head><body><main class="stack">${body}</main><script src="/assets/js/app.js"></script></body></html>`

const passwordForm = (label, id) => panel(label, `<form id="${id}">
    <strong>Cloud Notepad</strong>
    <label for="password">${label}</label>
    <input id="password" type="password" required autofocus autocomplete="current-password">
    <button class="opt-button">进入</button><span role="alert"></span>
</form>`)
export const Login = () => passwordForm('管理员密码', 'login')
export const NeedPasswd = () => passwordForm('笔记密码', 'unlock')

export function List({ keys, list_complete, cursor }) {
    keys.sort((a, b) => (b.metadata?.updateAt || 0) - (a.metadata?.updateAt || 0))
    const rows = keys.map(({ name, metadata }) => {
        const time = metadata?.updateAt
        const url = '/' + name.replace(/[\\/?#]/g, encodeURIComponent)
        return `<tr><td><a href="/edit${escapeHTML(url)}">${escapeHTML(titleOf(name))}</a></td>
            <td><a href="${escapeHTML(url)}" target="_blank" rel="noopener">${metadata?.pw ? '凭密码阅读' : metadata?.share === true ? '公开阅读' : '仅管理员'}</a></td>
            <td>${time ? dayjs.unix(Number(time)).utcOffset(480).format('YYYY-MM-DD HH:mm:ss') : '—'}</td></tr>`
    })
    return panel('笔记列表', `<nav><strong>笔记列表</strong><input type="search" placeholder="搜索本页笔记">
        <a href="/">新建笔记</a><button class="opt-button" id="export">导出本页</button><button class="opt-button" id="logout">退出</button></nav>
        <table><thead><tr><th>笔记</th><th>只读链接</th><th>修改时间（北京时间）</th></tr></thead>
        <tbody>${rows.join('')}</tbody></table>${keys.length ? '' : '暂无笔记'}
        ${list_complete ? '' : '<a href="/list?cursor=' + encodeURIComponent(cursor) + '">下一页</a>'}`)
}
