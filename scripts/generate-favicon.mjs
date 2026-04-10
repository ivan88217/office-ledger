import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import toIco from 'to-ico'

/** ICO 內嵌尺寸（to-ico 要求為固定邊長的 PNG） */
const SIZES = [16, 32, 48]

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const src = path.join(root, 'public', 'office-ledger-logo.png')
const out = path.join(root, 'public', 'favicon.ico')

/**
 * 等比例縮放後置於正方形畫布中央，避免 to-ico 內建 resize 把寬圖壓扁。
 */
async function squarePngBuffer(inputPath, size) {
  return sharp(inputPath)
    .resize(size, size, {
      fit: 'contain',
      position: 'centre',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer()
}

const pngBuffers = await Promise.all(SIZES.map((s) => squarePngBuffer(src, s)))
const ico = await toIco(pngBuffers)
fs.writeFileSync(out, ico)

console.log('Wrote', out, `(${SIZES.join(', ')}px, sharp contain、等比例置中)`)
