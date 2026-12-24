import { copyFileSync, mkdirSync } from 'node:fs'

const assets = 'dist/assets'
for (const dir of ['css', 'img', 'js']) mkdirSync(assets + '/' + dir, { recursive: true })
for (const file of ['favicon.ico', 'css/app.css', 'img/loading.gif', 'js/app.js', 'js/clip.js']) {
    copyFileSync('static/' + file, assets + '/' + file)
}
copyFileSync('node_modules/marked/lib/marked.umd.js', assets + '/js/marked.min.js')
copyFileSync('node_modules/dompurify/dist/purify.min.js', assets + '/js/purify.min.js')
