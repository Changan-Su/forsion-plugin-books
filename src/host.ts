// 宿主注入的 ctx，只声明用到的。带 ? 的在旧宿主上可能没有，用前先探测。完整契约见 Forsion-Genesis/desktop/frontend/src/amadeus/plugins/types.ts。
export type PText = string | (() => string) | { zh: string; en: string }
export type Rect = { left: number; right: number; top: number; bottom: number }
export interface MenuItem { label: PText; run(): void; icon?: string; checked?: boolean; disabled?: boolean; danger?: boolean; shortcut?: string }
export type MenuEntry = MenuItem | { separator: true } | { section: PText }
export type DocRead = { ok: true; bytes: Uint8Array; version: string; docId?: string } | { ok: false; reason: 'missing' | 'no-vault' | 'unreadable' | 'unsupported'; error?: string }
export type DocCommit = { ok: true; version: string; docId?: string } | { ok: false; reason: string; current?: string | null }
/** 字段名是宿主定的 kind（types.ts 的 PluginVaultEvent）。 */
export interface VaultEvent { kind: 'create' | 'delete' | 'rename' | 'modify' | 'vault'; path?: string; from?: string; folder?: boolean }
export interface HostApp {
  readBytes(path: string): Promise<Uint8Array | null>
  readVersioned(path: string): Promise<DocRead>
  commitBytes(path: string, bytes: Uint8Array, o: { expected: string | null; docId?: string }): Promise<DocCommit>
  listFiles(): Promise<string[]>
  stat(path: string): Promise<{ kind: 'file' | 'folder'; size: number; mtime: number } | null>
  workFolder(): string
  openFile(path: string): void
  openNote(path: string, o?: { heading?: string; newTab?: boolean }): void
  openSettings?(target: string): void
  vaultRoot(): string | null
  vaultKind?: 'local' | 'online'
  trash?(path: string): Promise<void>
  reveal?(path: string): void
  onVaultEvent?(cb: (e: VaultEvent[]) => void): () => void
  watchFile?(path: string, cb: () => void): () => void
  motion?(): { reduce: boolean }
}
export interface Layer {
  readText(p: string): Promise<string | null>
  readBytes(p: string): Promise<Uint8Array | null>
  write(p: string, d: string | Uint8Array): Promise<void>
  url(p: string): string | null
}
export interface SelBar { show(s: { text: string; rect: Rect; getRect?: () => Rect | null }): void; hide(): void; update(o: { tools?: SelTool[] }): void; dispose(): void }
export interface SelTool { id: string; title: string; icon?: string; color?: string; run(s: { text: string }): void }
export interface Control { update(p: { value?: string; options?: { value: string; label: PText }[]; disabled?: boolean }): void; dispose(): void }
export interface ViewCtx { onLayout?(cb: (l: { width: number; height: number; visible: boolean; phase: string }) => void): () => void }
export interface HostUi {
  icon(name: string, o?: { size?: number }): SVGSVGElement | null
  contextMenu(x: number, y: number, items: MenuEntry[]): unknown
  contextMenu(at: { anchor: HTMLElement; align?: 'start' | 'end' }, items: MenuEntry[]): unknown
  confirm(o: { title: PText; body?: PText; ok?: PText; cancel?: PText; danger?: boolean }): Promise<boolean>
  openDialog(o: { title: PText; body?: PText; mount?(el: HTMLElement): void | (() => void); actions?: { label: PText; primary?: boolean; danger?: boolean; run?(): void | boolean | Promise<void | boolean> }[]; onClose?(): void }): { close(): void }
  popover(anchor: HTMLElement, o: { mount(el: HTMLElement): void | (() => void); side?: 'bottom' | 'top'; align?: 'start' | 'end'; label?: PText; onClose?(): void }): { update(): void; dispose(): void }
  mountControl(el: HTMLElement, c: { type: 'segmented' | 'select'; value: string; options: { value: string; label: PText; icon?: string }[]; onChange(v: string): void; label?: PText }): Control
  mountEmptyState(el: HTMLElement, o: { icon?: string; title: PText; line?: PText; action?: { label: PText; icon?: string; run(): void } }): { dispose(): void }
  mountSelectionBar(root: HTMLElement, o: { view?: string; tools?: SelTool[]; watch?: boolean; source?(): { title?: string; path?: string; page?: number } }): SelBar
  attachTooltip?(el: HTMLElement, text: string): { dispose(): void }
}
export interface Host {
  app: HostApp
  ui: HostUi
  storage?: Layer & { vault(): Layer | null }
  registerView(v: { id: string; title: PText; icon?: string; singleton?: boolean; layout?: { minWidth?: number; preferredWidth?: number }; mount(el: HTMLElement, view?: ViewCtx): (() => void) | void }): void
  registerFileType(t: { id: string; extensions: string[]; icon?: string; title?: string; mount(el: HTMLElement, f: { filePath: string }): (() => void | Promise<void>) | void }): boolean | void
  registerCommand(c: { id: string; title: string | (() => string); run(): void; keywords?: string }): void
  openView(id: string, o?: { location?: 'main' | 'left' | 'right' }): void
  closeView?(id: string, o?: { collapse?: boolean }): void
  addStyle(css: string): unknown
  notify?(m: string, o?: { level?: 'info' | 'success' | 'warning' | 'error'; title?: string; key?: string; action?: { label: string; run(): void } }): void
  getLocale?(): 'zh' | 'en'
  subscribeLocale?(cb: (l: 'zh' | 'en') => void): () => void
  loadData<T>(): Promise<T | null>
  saveData(v: unknown): Promise<void>
}
declare global { const ctx: Host }
