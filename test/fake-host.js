// 浏览器里的假宿主：文件存在内存里，界面零件画个大概。只给 test/web.mjs 用；真零件在 test/ui.cjs 里跑。
window.makeHost = (seed = {}) => {
  const enc = new TextEncoder(), fs = new Map(Object.entries(seed)), store = new Map(), H = { fs, store, views: {}, types: [], cmds: {}, notes: [], opened: [], fail: {}, locale: 'zh', commits: 0, log: [] }
  const sha = async (b) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('')
  const locale = new Set(), events = new Set()
  H.root = '/v'; H.rename = (from, to) => { for (const k of [...fs.keys()]) if (k === from || k.startsWith(from + '/')) { fs.set(to + k.slice(from.length), fs.get(k)); fs.delete(k) } H.emit([{ kind: 'rename', from, path: to }]) }; H.emit = (e) => events.forEach((f) => f(e)); H.setLocale = (l) => { H.locale = l; locale.forEach((f) => f(l)) }
  H.text = (p) => fs.has(p) ? new TextDecoder().decode(fs.get(p)) : null; H.put = (p, s) => fs.set(p, typeof s === 'string' ? enc.encode(s) : s)
  const layer = { readText: async (p) => store.has(p) ? new TextDecoder().decode(store.get(p)) : null, readBytes: async (p) => store.get(p) ?? null, write: async (p, d) => { store.set(p, typeof d === 'string' ? enc.encode(d) : d) }, url: () => null }
  const txt = (x) => typeof x === 'function' ? x() : x && typeof x === 'object' ? x[H.locale] : x
  const el = (tag, cls, s) => { const n = document.createElement(tag); if (cls) n.className = cls; if (s) n.textContent = s; return n }
  const open = {}, slot = (id) => document.querySelector(`[data-slot="${id}"]`)
  H.mount = (id, where) => { H.unmount(where); const s = slot(where); open[where] = H.views[id].mount(s, {}) ?? (() => {}); s.dataset.view = id }
  H.unmount = (where) => { open[where]?.(); delete open[where]; if (slot(where)) { slot(where).replaceChildren(); delete slot(where).dataset.view } }
  H.openFile = (p) => { H.opened.push(p); const t = H.types.find((x) => x.extensions.some((e) => p.toLowerCase().endsWith(e))); if (!t) return; H.unmount('main'); open.main = t.mount(slot('main'), { filePath: p }); slot('main').dataset.view = p }
  H.ctx = {
    app: {
      vaultKind: 'local', vaultRoot: () => H.noVault ? null : H.root, workFolder: () => 'Plugins/books', listFiles: async () => [...fs.keys()].filter((p) => !p.split('/').pop().startsWith('.') && !p.endsWith('.md')),
      readBytes: async (p) => fs.get(p) ?? null, stat: async (p) => fs.has(p) ? { kind: 'file', size: fs.get(p).length, mtime: 1 } : null,
      readVersioned: async (p) => { if (H.fail[p]) return { ok: false, reason: H.fail[p] }; const b = fs.get(p); return b ? { ok: true, bytes: b, version: await sha(b), docId: 'd' } : { ok: false, reason: 'missing' } },
      commitBytes: async (p, b, o) => { H.commits++; await H.before?.(p); const cur = fs.get(p), v = cur ? await sha(cur) : null; if (v !== o.expected) return { ok: false, reason: 'version-mismatch', current: v }; fs.set(p, new Uint8Array(b)); return { ok: true, version: await sha(b) } },
      openFile: (p) => H.openFile(p), openNote: (p) => H.opened.push(p), trash: async (p) => { fs.delete(p); H.emit([{ kind: 'delete', path: p }]) }, reveal() {}, onVaultEvent: (f) => { events.add(f); return () => events.delete(f) }, motion: () => ({ reduce: true }),
    },
    storage: { ...layer, vault: () => layer },
    ui: {
      icon: () => document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
      contextMenu: (a, b, c) => { const items = Array.isArray(b) ? b : c; document.querySelector('.fk-menu')?.remove(); const m = el('div', 'fk-menu'); for (const i of items) { if (!i.label) continue; const x = el('button', '', txt(i.label)); x.disabled = !!i.disabled; if (i.checked) x.dataset.on = ''; x.onclick = () => { m.remove(); i.run() }; m.append(x) } document.body.append(m) },
      confirm: async (o) => { H.log.push(['confirm', txt(o.title), txt(o.body)]); return !!H.yes },
      openDialog: (o) => { const d = el('div', 'fk-dialog'); d.append(el('h2', '', txt(o.title))); const body = el('div'); d.append(body); o.mount?.(body); const close = () => { d.remove(); o.onClose?.() }; for (const a of o.actions ?? []) { const x = el('button', '', txt(a.label)); x.onclick = async () => { if (await a.run?.() !== false) close() }; d.append(x) } document.body.append(d); return { close } },
      popover: (anchor, o) => { document.querySelector('.fk-pop')?.remove(); const p = el('div', 'fk-pop'); document.body.append(p); const off = o.mount(p); return { update() {}, dispose() { off?.(); p.remove(); o.onClose?.() } } },
      mountControl: (host, c) => { const draw = () => { host.replaceChildren(...c.options.map((o) => { const x = el('button', 'fk-seg', txt(o.label)); if (o.value === c.value) x.dataset.on = ''; x.onclick = () => { c.value = o.value; draw(); c.onChange(o.value) }; return x })) }; draw(); return { update(p) { Object.assign(c, p); draw() }, dispose() { host.replaceChildren() } } },
      mountEmptyState: (host, o) => { const e = el('div', 'empty-state'); e.append(el('b', '', txt(o.title)), el('p', '', txt(o.line) ?? '')); if (o.action) { const x = el('button', 'btn', txt(o.action.label)); x.onclick = o.action.run; e.append(x) } host.append(e); return { dispose() { e.remove() } } },
      mountSelectionBar: (root, o) => { let tools = o.tools ?? [], bar = null; const hide = () => { bar?.remove(); bar = null }; return { show(s) { hide(); bar = el('div', 'fk-bar'); bar.style.cssText = `position:fixed;left:${s.rect.left}px;top:${s.rect.bottom + 6}px`; H.sel = { text: s.text, rect: s.rect }; for (const t of tools) { const x = el('button', '', t.title); x.dataset.id = t.id; x.onclick = () => t.run({ text: s.text }); bar.append(x) } document.body.append(bar) }, hide, update(p) { if (p.tools) tools = p.tools }, dispose: hide } },
    },
    registerView: (v) => { H.views[v.id] = v }, registerFileType: (t) => { H.types.push(t); return true }, registerCommand: (c) => { H.cmds[c.id] = c },
    openView: (id, o) => H.mount(id, o?.location ?? 'main'), addStyle: (css) => { const s = el('style'); s.textContent = css; document.head.append(s) },
    notify: (m, o) => H.notes.push({ m, ...o }), getLocale: () => H.locale, subscribeLocale: (f) => { locale.add(f); return () => locale.delete(f) },
    loadData: async () => H.data ?? null, saveData: async (d) => { H.data = JSON.parse(JSON.stringify(d)) },
  }
  return H
}
