// 只做类型核对：src/host.ts 是手抄的，这里拿宿主真的声明比一遍，字段名抄错当场报错。用 npm run check:host 跑（要有 Genesis 检出）。
import type { PluginAppApi } from '@/amadeus/plugins/types'
import type { DocCommit, DocRead, HostApp, VaultEvent } from '../src/host'
type Events = Parameters<Parameters<NonNullable<PluginAppApi['onVaultEvent']>>[0]>[0]
type Got<K extends keyof PluginAppApi> = NonNullable<PluginAppApi[K]> extends (...a: never[]) => infer R ? Awaited<R> : never
export const events = (e: Events): VaultEvent[] => [...e]
export const read = (r: Got<'readVersioned'>): DocRead => r
export const commit = (r: Got<'commitBytes'>): DocCommit => r
export type Reasons = Extract<Got<'commitBytes'>, { ok: false }>['reason']
export const known: Record<'version-mismatch' | 'verify-failed', Reasons> = { 'version-mismatch': 'version-mismatch', 'verify-failed': 'verify-failed' }
// 宿主把这些都标成可选（网页、手机、旧版本没有）；清单里的最低版本和「只限桌面」保证有，usable() 再探一遍写口。
export const app = (a: Required<PluginAppApi>): Pick<HostApp, 'openFile' | 'openNote' | 'vaultRoot' | 'vaultKind' | 'workFolder' | 'listFiles' | 'stat' | 'readBytes' | 'trash' | 'reveal' | 'onVaultEvent' | 'watchFile'> => a
