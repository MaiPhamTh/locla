/**
 * Draws the Kismet app icon and writes the PNG sizes the web manifest needs.
 *   bun scripts/make-icons.ts
 * The PNGs are committed, so this only has to run when the artwork changes.
 */
import { Resvg } from '@resvg/resvg-js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../public', import.meta.url))

/** The envelope artwork on a 512 x 512 canvas. `scale` shrinks it to fit a maskable icon's safe zone. */
function icon({ rounded, scale }: { rounded: boolean; scale: number }): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <rect width="512" height="512" ${rounded ? 'rx="112"' : ''} fill="#DE2F39"/>
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <rect x="96" y="170" width="320" height="210" rx="28" fill="#9E1822"/>
    <rect x="140" y="128" width="232" height="176" rx="18" fill="#FFE17A"/>
    <path d="M96 198 L256 312 L416 198 L416 352 Q416 380 388 380 L124 380 Q96 380 96 352 Z" fill="#F2555B"/>
    <circle cx="256" cy="300" r="38" fill="#FFCF3E" stroke="#FFF1BF" stroke-width="8"/>
    <path d="M256 270 L267 291 L290 300 L267 309 L256 330 L245 309 L222 300 L245 291 Z" fill="#9E1822"/>
  </g>
</svg>
`
}

function png(svg: string, size: number): Uint8Array {
  return new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng()
}

mkdirSync(resolve(root, 'icons'), { recursive: true })
const rounded = icon({ rounded: true, scale: 1 })
const square = icon({ rounded: false, scale: 0.85 })

writeFileSync(resolve(root, 'icon.svg'), rounded)
writeFileSync(resolve(root, 'icons/icon-192.png'), png(rounded, 192))
writeFileSync(resolve(root, 'icons/icon-512.png'), png(rounded, 512))
writeFileSync(resolve(root, 'icons/icon-maskable-512.png'), png(square, 512))
writeFileSync(resolve(root, 'icons/apple-touch-icon.png'), png(icon({ rounded: false, scale: 1 }), 180))
console.log('Wrote public/icon.svg and public/icons/*.png')
