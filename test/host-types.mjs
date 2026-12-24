/** 用 Genesis 自己的 tsconfig 编译 host-types.ts。GENESIS_DESKTOP=<desktop 检出> node test/host-types.mjs */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const HERE = path.dirname(fileURLToPath(import.meta.url)), DESK = path.resolve(process.env.GENESIS_DESKTOP || path.join(HERE, '../../../Forsion-Genesis/desktop'))
const base = path.join(DESK, 'tsconfig.json'), cfg = path.join(HERE, '../.raw/tsconfig.host.json')
fs.mkdirSync(path.dirname(cfg), { recursive: true })
fs.writeFileSync(cfg, JSON.stringify({ extends: base, compilerOptions: { noEmit: true, composite: false, incremental: false, skipLibCheck: true, rootDir: '/', typeRoots: [path.join(DESK, 'node_modules/@types')] }, include: [], files: [path.join(HERE, 'host-types.ts')] }))
// 用本仓的 tsc：Genesis 那边装的包名和入口不一样。
const r = spawnSync(path.join(HERE, '../node_modules/.bin/tsc'), ['-p', cfg, '--listFiles'], { encoding: 'utf8', maxBuffer: 1 << 28 }), out = r.stdout ?? ''
if (!out.includes('amadeus/plugins/types.ts')) { console.log('没跑起来：没读到宿主的 types.ts\n' + (r.stderr || out).slice(0, 600)); process.exit(1) }
const mine = out.split('\n').filter((l) => /error TS/.test(l) && /host-types\.ts|src\/host\.ts/.test(l))
console.log(mine.join('\n') || '和宿主的类型对得上'); process.exit(mine.length ? 1 : 0)
