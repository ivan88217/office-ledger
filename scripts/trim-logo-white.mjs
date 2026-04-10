import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const src = path.join(root, 'public', 'office-ledger-logo.png')

/**
 * 將「近白」與低不透明像素視為背景，取得非背景內容的 bounding box。
 * （一般 AI 輸出白邊與角落 RGB 不完全一致時，sharp.trim() 常無效。）
 */
function bboxNonWhite(data, width, height, channels) {
  const threshold = 247
  const isBg = (r, g, b, a) => {
    if (a < 128) return true
    return r >= threshold && g >= threshold && b >= threshold
  }

  let minX = width
  let minY = height
  let maxX = 0
  let maxY = 0

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]
      const a = data[i + 3]
      if (!isBg(r, g, b, a)) {
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
    }
  }

  if (minX > maxX) {
    throw new Error('找不到非白內容，請檢查圖檔')
  }

  return { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
const { left, top, width, height } = bboxNonWhite(
  data,
  info.width,
  info.height,
  info.channels,
)

const out = await sharp(src).extract({ left, top, width, height }).png().toBuffer()
fs.writeFileSync(src, out)

const after = await sharp(src).metadata()
console.log('Trimmed logo:', src)
console.log('  was:', info.width, 'x', info.height, '→ now:', after.width, 'x', after.height)
