// PDF Desk — everything runs locally in the browser. No file or data is ever sent anywhere.
const PDFJS = './vendor/pdfjs/';   // pdf.js build, fonts and cmaps (self-hosted)
const LOCAL_ASSETS = true;         // fetch pdf.js fonts/cmaps from this site
const pdfjsLib = await import(PDFJS + 'build/pdf.min.mjs');
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(PDFJS + 'build/pdf.worker.min.mjs', location.href).href;
const DOC_OPTS = { isEvalSupported: false, enableXfa: false, ...(LOCAL_ASSETS ? {
  standardFontDataUrl: new URL(PDFJS + 'standard_fonts/', location.href).href,
  cMapUrl: new URL(PDFJS + 'cmaps/', location.href).href, cMapPacked: true } : {}) };

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = v => Math.max(0, Math.min(1, v));
const COLORS = ['#1d6fd8', '#e03131', '#f59f00', '#0ca678', '#7048e8', '#d6336c', '#1098ad', '#e8590c'];
const FF = { sans: 'Helvetica,Arial,sans-serif', serif: '"Times New Roman",Times,serif', mono: '"Courier New",Courier,monospace' };
const BL = { sans: .94, serif: .94, mono: .87 };   // baseline offset (× size) for line-height 1.2
const PDFF = { sans: ['Helvetica', 'HelveticaBold'], serif: ['TimesRoman', 'TimesRomanBold'], mono: ['Courier', 'CourierBold'] };
const S = { srcs: { blank: { id: 'blank', kind: 'blank', name: 'Blank page', color: '#adb5bd' } }, imgs: {}, pages: [], sel: new Set(), hist: [], fut: [], last: null };
let nid = 1, nsrc = 0, nimg = 0, E = null, drag = null, dragIds = null;
const T = { tool: 'text', size: 14, font: 'sans', bold: false, col: { text: '#111111', cover: '#ffffff', hi: '#ffe066' } };
const grid = $('#grid');

let tt; function toast(m, ms = 3200) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, ms) }
const vis = pg => ((pg.irot + pg.rot) % 180) ? [pg.oh, pg.ow] : [pg.ow, pg.oh];
const key = pg => pg.rot + '|' + JSON.stringify(pg.ann);
const snap = () => S.pages.map(p => ({ ...p, ann: p.ann.map(a => ({ ...a })) }));
function push() { S.hist.push(snap()); if (S.hist.length > 60) S.hist.shift(); S.fut = [] }
function undo() { if (!S.hist.length) return; S.fut.push(snap()); S.pages = S.hist.pop(); prune(); render() }
function redo() { if (!S.fut.length) return; S.hist.push(snap()); S.pages = S.fut.pop(); prune(); render() }
function prune() { const ids = new Set(S.pages.map(p => p.id)); for (const id of [...S.sel]) if (!ids.has(id)) S.sel.delete(id) }
const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src });

// Read an image file; keep JPEG/PNG bytes as they are, convert other formats to PNG.
async function readImage(f) {
  const el = await loadImg(URL.createObjectURL(f)); let bytes = await f.arrayBuffer(), mime = f.type;
  if (mime !== 'image/jpeg' && mime !== 'image/png') {
    const c = document.createElement('canvas'); c.width = el.naturalWidth; c.height = el.naturalHeight; c.getContext('2d').drawImage(el, 0, 0);
    bytes = await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer(); mime = 'image/png';
  }
  return { el, bytes, mime };
}

// The saved file takes the name of the first file added, unless the user has typed their own name.
let nameTyped = false;
function autoName(f) { if (nameTyped) return; $('#fname').value = f.name.replace(/\.[^.]+$/, '') + '.pdf' }
async function addFiles(files) {
  let added = 0; const wasEmpty = !S.pages.length;
  for (const f of files) {
    const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    try {
      const id = 's' + (++nsrc), color = COLORS[(nsrc - 1) % COLORS.length];
      if (isPdf) {
        const buf = await f.arrayBuffer();
        const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf.slice(0)), ...DOC_OPTS }).promise;
        const pages = [];
        for (let i = 0; i < doc.numPages; i++) { const p = await doc.getPage(i + 1), v = p.getViewport({ scale: 1, rotation: 0 }); pages.push({ id: 'p' + (nid++), src: id, idx: i, ow: v.width, oh: v.height, irot: p.rotate || 0, rot: 0, ann: [] }) }
        if (!added) push();
        S.srcs[id] = { id, kind: 'pdf', name: f.name, bytes: buf, doc, color }; S.pages.push(...pages); if (wasEmpty && !added) autoName(f); added++;
      } else if (/^image\//.test(f.type)) {
        const im = await readImage(f);
        if (!added) push();
        S.srcs[id] = { id, kind: 'img', name: f.name, ...im, color };
        S.pages.push({ id: 'p' + (nid++), src: id, idx: 0, ow: im.el.naturalWidth * .75, oh: im.el.naturalHeight * .75, irot: 0, rot: 0, ann: [] }); if (wasEmpty && !added) autoName(f); added++;
      } else toast(`${f.name} isn't a PDF or image, so it was skipped`);
    } catch (e) { console.error(e); toast(e && e.name === 'PasswordException' ? `${f.name} is password-protected and can't be opened here` : `Couldn't open ${f.name}`, 4500) }
  }
  render();
}

function drawAnn(x, a, cw, ch, sc) {
  x.globalAlpha = a.op ?? 1; x.fillStyle = a.color;
  if (a.t === 'rect') x.fillRect(a.x * cw, a.y * ch, a.w * cw, a.h * ch);
  else if (a.t === 'img') { const im = S.imgs[a.ref]; if (im) x.drawImage(im.el, a.x * cw, a.y * ch, a.w * cw, a.h * ch) }
  else { const fs = a.size * sc, f = a.f || 'sans'; x.font = `${a.b ? 'bold ' : ''}${fs}px ${FF[f]}`; x.textBaseline = 'alphabetic'; a.text.split('\n').forEach((l, i) => x.fillText(l, a.x * cw, a.y * ch + fs * (BL[f] + 1.2 * i))) }
  x.globalAlpha = 1;
}
async function drawPage(pg, tw, withAnn) {
  const tot = (pg.irot + pg.rot) % 360, [vw, vh] = vis(pg), sc = tw / vw, s = S.srcs[pg.src];
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(vw * sc)); c.height = Math.max(1, Math.round(vh * sc));
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  if (s.kind === 'pdf') { const p = await s.doc.getPage(pg.idx + 1); await p.render({ canvasContext: x, viewport: p.getViewport({ scale: sc, rotation: tot }) }).promise }
  else if (s.kind === 'img') { x.save(); x.translate(c.width / 2, c.height / 2); x.rotate(tot * Math.PI / 180); const w = pg.ow * sc, h = pg.oh * sc; x.drawImage(s.el, -w / 2, -h / 2, w, h); x.restore() }
  if (withAnn) for (const a of pg.ann) drawAnn(x, a, c.width, c.height, sc);
  return c;
}

// Thumbnails render one at a time in the background.
const want = new Set(); let busy = false;
function queue() { for (const pg of S.pages) if (pg._tk !== key(pg)) want.add(pg.id); if (!busy) pump() }
async function pump() {
  busy = true;
  while (want.size) {
    const id = want.values().next().value; want.delete(id);
    const pg = S.pages.find(p => p.id === id); if (!pg) continue; const k = key(pg); if (pg._tk === k) continue;
    try {
      const c = await drawPage(pg, 300, true); pg._t = c.toDataURL('image/jpeg', .82); pg._tk = k;
      for (const p of S.pages) if (p.src === pg.src && p.idx === pg.idx && key(p) === k) { p._t = pg._t; p._tk = k }
      grid.querySelectorAll('.card').forEach(el => { const p = S.pages.find(q => q.id === el.dataset.id); if (p && p._tk === key(p)) el.querySelector('img').src = p._t })
    } catch (e) { console.error(e); pg._tk = k }
  }
  busy = false;
}

const IC = { rot: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>', dup: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>', del: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>' };
const ico = n => `<svg class="i" viewBox="0 0 24 24">${IC[n]}</svg>`;
function chrome() {
  const n = S.pages.length;
  $('#empty').hidden = n > 0; $('#bar').hidden = n === 0; $('#save').disabled = n === 0;
  const files = new Set(S.pages.map(p => p.src).filter(s => s !== 'blank')).size;
  $('#info').innerHTML = S.sel.size ? `<strong>${S.sel.size} selected</strong> of ${n} pages` : `<strong>${n} page${n === 1 ? '' : 's'}</strong> from ${files} file${files === 1 ? '' : 's'} · click to select, drag to reorder`;
  document.querySelectorAll('#bar button').forEach(b => { if (!('any' in b.dataset)) b.disabled = !S.sel.size });
  $('#bar [data-b=undo]').disabled = !S.hist.length; $('#bar [data-b=redo]').disabled = !S.fut.length;
}
function updSel() { chrome(); grid.querySelectorAll('.card').forEach(el => el.classList.toggle('on', S.sel.has(el.dataset.id))) }
function render() {
  chrome();
  grid.innerHTML = S.pages.map((pg, i) => {
    const s = S.srcs[pg.src], [w, h] = vis(pg), ok = pg._tk === key(pg);
    return `<div class="card${S.sel.has(pg.id) ? ' on' : ''}" role="listitem" tabindex="0" draggable="true" data-id="${pg.id}" aria-label="Page ${i + 1}">
      <div class="sheet" style="aspect-ratio:${w.toFixed(1)}/${h.toFixed(1)}"><img alt="" ${ok && pg._t ? `src="${pg._t}"` : ''}><span class="num">${i + 1}</span>${pg.ann.length ? '<span class="tag">edited</span>' : ''}</div>
      <div class="meta"><i style="background:${s.color}"></i><span>${esc(s.name)}${s.kind === 'pdf' ? ' · p' + (pg.idx + 1) : ''}</span></div>
      <div class="acts"><button data-a="rot" title="Rotate" aria-label="Rotate page ${i + 1}">${ico('rot')}</button><button data-a="edit" title="Edit" aria-label="Edit page ${i + 1}">${ico('edit')}</button><button data-a="dup" title="Duplicate" aria-label="Duplicate page ${i + 1}">${ico('dup')}</button><button data-a="del" title="Delete" aria-label="Delete page ${i + 1}">${ico('del')}</button></div></div>`
  }).join('');
  queue();
}

// Rotating a page carries its additions along: boxes turn with the page; text and pictures stay upright.
function rotAnn(p, cw) {
  const [W, H] = vis(p);
  p.ann = p.ann.map(n => {
    if (n.t === 'rect') return cw ? { ...n, x: clamp(1 - n.y - n.h), y: n.x, w: n.h, h: n.w } : { ...n, x: n.y, y: clamp(1 - n.x - n.w), w: n.h, h: n.w };
    if (n.t === 'img') {
      const w = n.w * W / H, h = n.h * H / W, cx = n.x + n.w / 2, cy = n.y + n.h / 2, [nx, ny] = cw ? [1 - cy, cx] : [cy, 1 - cx];
      return { ...n, w, h, x: clamp(nx - w / 2), y: clamp(ny - h / 2) };
    }
    return cw ? { ...n, x: clamp(1 - n.y - .03), y: n.x } : { ...n, x: n.y, y: clamp(1 - n.x - .03) };
  });
}
const idx = id => S.pages.findIndex(p => p.id === id);
const selected = () => S.pages.filter(p => S.sel.has(p.id));
const clone = p => ({ ...p, id: 'p' + (nid++), ann: p.ann.map(a => ({ ...a })) });
function act(a, ids) {
  const set = new Set(ids);
  if (a === 'rl' || a === 'rr' || a === 'rot') { push(); const cw = a !== 'rl'; for (const p of S.pages) if (set.has(p.id)) { rotAnn(p, cw); p.rot = (p.rot + (cw ? 90 : 270)) % 360 } }
  else if (a === 'del') { push(); S.pages = S.pages.filter(p => !set.has(p.id)); ids.forEach(i => S.sel.delete(i)); toast(`Deleted ${ids.length} page${ids.length > 1 ? 's' : ''} · Ctrl+Z to undo`) }
  else if (a === 'dup') { push(); const out = []; for (const p of S.pages) { out.push(p); if (set.has(p.id)) out.push(clone(p)) } S.pages = out }
  else if (a === 'ml' || a === 'mr') {
    push(); const L = S.pages;
    if (a === 'ml') { for (let i = 1; i < L.length; i++) if (set.has(L[i].id) && !set.has(L[i - 1].id)) [L[i - 1], L[i]] = [L[i], L[i - 1]] }
    else { for (let i = L.length - 2; i >= 0; i--) if (set.has(L[i].id) && !set.has(L[i + 1].id)) [L[i + 1], L[i]] = [L[i], L[i + 1]] }
  }
  else if (a === 'blank') {
    push(); const at = ids.length ? Math.max(...ids.map(idx)) : S.pages.length - 1, ref = S.pages[at], [w, h] = ref ? vis(ref) : [612, 792];
    const p = { id: 'p' + (nid++), src: 'blank', idx: 0, ow: w, oh: h, irot: 0, rot: 0, ann: [] }; S.pages.splice(at + 1, 0, p); S.sel = new Set([p.id]);
  }
  else if (a === 'edit') { openEd(ids[0]); return }
  render();
}

grid.addEventListener('click', e => {
  const card = e.target.closest('.card'); if (!card) return; const id = card.dataset.id, b = e.target.closest('button[data-a]');
  if (b) { act(b.dataset.a, [id]); return }
  if (e.shiftKey && S.last && idx(S.last) > -1) { const [a, z] = [idx(S.last), idx(id)].sort((m, n) => m - n); for (let i = a; i <= z; i++) S.sel.add(S.pages[i].id) }
  else S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id);
  S.last = id; updSel();
});
grid.addEventListener('dblclick', e => { const c = e.target.closest('.card'); if (c && !e.target.closest('button')) openEd(c.dataset.id) });
grid.addEventListener('keydown', e => { const c = e.target.closest('.card'); if (c && e.target === c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); c.click() } });
grid.addEventListener('dragstart', e => { const c = e.target.closest('.card'); if (!c) return; const id = c.dataset.id; dragIds = S.sel.has(id) ? selected().map(p => p.id) : [id]; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); dragIds.forEach(i => grid.querySelector(`[data-id="${i}"]`)?.classList.add('dragging')) });
const clearMarks = () => grid.querySelectorAll('.before,.after').forEach(el => el.classList.remove('before', 'after'));
grid.addEventListener('dragover', e => { if (!dragIds) return; const c = e.target.closest('.card'); e.preventDefault(); clearMarks(); if (!c) return; const r = c.getBoundingClientRect(); c.classList.add(e.clientX < r.left + r.width / 2 ? 'before' : 'after') });
grid.addEventListener('drop', e => {
  if (!dragIds) return; e.preventDefault(); e.stopPropagation();
  const c = grid.querySelector('.before,.after'); clearMarks();
  if (c && !dragIds.includes(c.dataset.id)) {
    push(); const after = c.classList.contains('after'), mv = S.pages.filter(p => dragIds.includes(p.id)), rest = S.pages.filter(p => !dragIds.includes(p.id));
    rest.splice(rest.findIndex(p => p.id === c.dataset.id) + (after ? 1 : 0), 0, ...mv); S.pages = rest;
  }
  dragIds = null; render();
});
grid.addEventListener('dragend', () => { dragIds = null; clearMarks(); grid.querySelectorAll('.dragging').forEach(el => el.classList.remove('dragging')) });

let dz = 0; const isFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', e => { if (isFiles(e)) { dz++; $('#drop').hidden = false } });
addEventListener('dragleave', e => { if (isFiles(e) && --dz <= 0) { dz = 0; $('#drop').hidden = true } });
addEventListener('dragover', e => { if (isFiles(e)) e.preventDefault() });
addEventListener('drop', e => { if (!isFiles(e)) return; e.preventDefault(); dz = 0; $('#drop').hidden = true; if (E) addImage(e.dataTransfer.files[0]); else addFiles([...e.dataTransfer.files]) });

$('#add').onclick = $('#add2').onclick = () => $('#file').click();
$('#file').onchange = e => { addFiles([...e.target.files]); e.target.value = '' };
$('#bar').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const a = b.dataset.b, ids = selected().map(p => p.id);
  if (a === 'all') { S.sel = S.sel.size === S.pages.length ? new Set() : new Set(S.pages.map(p => p.id)); updSel() }
  else if (a === 'undo') undo(); else if (a === 'redo') redo();
  else if (a === 'ext') save(selected(), $('#fname').value.replace(/\.pdf$/i, '') + '-selected.pdf');
  else act(a, ids);
});
$('#save').onclick = () => save(S.pages, $('#fname').value);
$('#fname').addEventListener('input', () => nameTyped = true);
$('#fname').addEventListener('change', e => { let v = e.target.value.trim() || 'merged'; if (!/\.pdf$/i.test(v)) v += '.pdf'; e.target.value = v });

// ---------- building the PDF ----------
const hex = h => PDFLib.rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
async function build(list) {
  const { PDFDocument, StandardFonts, degrees } = PDFLib, out = await PDFDocument.create(), fonts = {}, libs = {}, imgs = {};
  const font = async (f, b) => { const n = PDFF[f || 'sans'][b ? 1 : 0]; return fonts[n] ??= await out.embedFont(StandardFonts[n]) };
  const clean = (t, fo) => [...t].map(ch => { try { fo.encodeText(ch); return ch } catch { return '?' } }).join('');
  const embedImg = async (k, im) => imgs[k] ??= im.mime === 'image/jpeg' ? await out.embedJpg(im.bytes) : await out.embedPng(im.bytes);
  for (const pg of list) {
    const s = S.srcs[pg.src], tot = (pg.irot + pg.rot) % 360;
    if (s.kind === 'pdf' && !libs[s.id]) libs[s.id] = await PDFDocument.load(s.bytes.slice(0), { ignoreEncryption: true });
    if (s.kind === 'pdf' && !pg.ann.length) { const [cp] = await out.copyPages(libs[s.id], [pg.idx]); cp.setRotation(degrees(tot)); out.addPage(cp); continue }
    const [W, H] = vis(pg), np = out.addPage([W, H]); let base = null;
    if (s.kind === 'pdf') { const sp = libs[s.id].getPage(pg.idx), cb = sp.getCropBox(); base = await out.embedPage(sp, { left: cb.x, bottom: cb.y, right: cb.x + cb.width, top: cb.y + cb.height }) }
    else if (s.kind === 'img') base = await embedImg('src:' + s.id, s);
    if (base) { const w = pg.ow, h = pg.oh, [x, y] = { 0: [0, 0], 90: [0, w], 180: [w, h], 270: [h, 0] }[tot], o = { x, y, width: w, height: h, rotate: degrees(-tot) }; s.kind === 'pdf' ? np.drawPage(base, o) : np.drawImage(base, o) }
    for (const a of pg.ann) {
      if (a.t === 'rect') np.drawRectangle({ x: a.x * W, y: H - (a.y + a.h) * H, width: a.w * W, height: a.h * H, color: hex(a.color), opacity: a.op ?? 1 });
      else if (a.t === 'img') { const im = S.imgs[a.ref]; if (im) np.drawImage(await embedImg(a.ref, im), { x: a.x * W, y: H - (a.y + a.h) * H, width: a.w * W, height: a.h * H }) }
      else { const fo = await font(a.f, a.b), f = a.f || 'sans'; a.text.split('\n').forEach((l, i) => { if (l) np.drawText(clean(l, fo), { x: a.x * W, y: H - a.y * H - a.size * (BL[f] + 1.2 * i), size: a.size, font: fo, color: hex(a.color) }) }) }
    }
  }
  return out.save();
}
let saving = false;
async function save(list, name) {
  if (!list.length || saving) return; saving = true; toast('Building your PDF…', 60000);
  try {
    const blob = new Blob([await build(list)], { type: 'application/pdf' });
    if (window.claude && claude.use) {   // only when running as a Claude artifact
      const d = await claude.use('downloads');
      if (!d) { toast('Saving isn\'t available in this view. Open this page on claude.ai or in a browser to save.', 6000); return }
      try { await d.save({ filename: name, data: blob }); toast(`Saved ${name} (${list.length} page${list.length > 1 ? 's' : ''})`) }
      catch (e) { toast(e && e.code === 'declined' ? 'Save cancelled' : e && e.code === 'host_unavailable' ? 'This app can\'t save files. Open the page in a browser to save.' : 'Couldn\'t save: ' + ((e && (e.message || e.code)) || 'unknown error'), 6000) }
    } else {
      const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 60000); toast(`Saved ${name}`);
    }
  } catch (e) { console.error(e); toast('Couldn\'t build the PDF: ' + (e.message || e), 6000) }
  finally { saving = false }
}

// ---------- page editor ----------
const Lr = $('#layer'), HINT = {
  select: 'Click an item to select it, drag to move it, drag the blue dot to resize. Delete removes it.',
  text: 'Click anywhere on the page to add text. Drag existing text to move it.',
  img: 'Choose a picture, logo or signature. Drag to move it, drag the blue dot to resize.',
  cover: 'Drag a box over anything you want to hide. White covers by default; pick any colour.',
  hi: 'Drag across text to highlight it.'
};
const ck = a => a.t === 'text' ? 'text' : a.t === 'img' ? null : a.op < 1 ? 'hi' : 'cover';
function syncOpts() {
  const a = E && E.sel, txt = a ? a.t === 'text' : T.tool === 'text' || T.tool === 'select';
  $('#txtopts').hidden = !txt; $('#col').parentElement.hidden = a ? a.t === 'img' : T.tool === 'img';
  $('#font').value = a && a.t === 'text' ? (a.f || 'sans') : T.font; $('#size').value = String(a && a.t === 'text' ? a.size : T.size);
  $('#bold').setAttribute('aria-pressed', String(a && a.t === 'text' ? !!a.b : T.bold));
  $('#col').value = a && a.color ? a.color : T.col[T.tool === 'select' ? 'text' : T.tool] || '#111111';
  $('#adel').disabled = !a;
}
function setTool(t) {
  T.tool = t; document.querySelectorAll('#tools button').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === t));
  Lr.dataset.tool = t; $('#hint').textContent = HINT[t]; syncOpts();
}
async function openEd(id) {
  const pg = S.pages.find(p => p.id === id); if (!pg) return;
  E = { pg, sel: null, before: JSON.stringify(pg.ann), snap: snap() };
  $('#ed').hidden = false; setTool(T.tool === 'img' ? 'select' : T.tool);
  const i = idx(id); $('#pgl').textContent = `Page ${i + 1} of ${S.pages.length}`; $('#prev').disabled = i === 0; $('#next').disabled = i === S.pages.length - 1;
  await layoutEd();
}
function closeEd(stay) {
  if (!E) return; drawLayer();
  if (JSON.stringify(E.pg.ann) !== E.before) { S.hist.push(E.snap); S.fut = [] }
  E = null; if (!stay) $('#ed').hidden = true; render();
}
async function layoutEd() {
  if (!E) return; const st = $('#stage'), [vw, vh] = vis(E.pg), sc = Math.max(.1, Math.min((st.clientWidth - 32) / vw, (st.clientHeight - 32) / vh)), P = $('#paper');
  E.sc = sc; P.style.width = vw * sc + 'px'; P.style.height = vh * sc + 'px'; drawLayer();
  const tok = E.tok = {}, c = await drawPage(E.pg, vw * sc * (devicePixelRatio || 1), false);
  if (E && E.tok === tok) P.querySelector('canvas').replaceWith(c);
}
const elOf = a => Lr.querySelector(`[data-i="${E.pg.ann.indexOf(a)}"]`);
function place(el, a) {
  el.style.left = a.x * 100 + '%'; el.style.top = a.y * 100 + '%';
  if (a.t === 'text') { el.style.color = a.color; el.style.fontSize = a.size * E.sc + 'px'; el.style.fontFamily = FF[a.f || 'sans']; el.style.fontWeight = a.b ? '700' : '400' }
  else { el.style.width = a.w * 100 + '%'; el.style.height = a.h * 100 + '%'; if (a.t === 'rect') { el.style.background = a.color; el.style.opacity = a.op } }
}
function drawLayer(keep) {
  if (!E) return; E.pg.ann = E.pg.ann.filter(a => a.t !== 'text' || a.text.trim() || a === keep);
  if (E.sel && !E.pg.ann.includes(E.sel)) E.sel = null;
  Lr.innerHTML = E.pg.ann.map((a, i) => a.t === 'text' ? `<div class="an txt" data-i="${i}" contenteditable="plaintext-only" spellcheck="false"></div>` : `<div class="an${a.t === 'img' ? ' pic' : ''}" data-i="${i}"></div>`).join('');
  Lr.querySelectorAll('.an').forEach(el => {
    const a = E.pg.ann[+el.dataset.i];
    if (a.t === 'text') el.textContent = a.text;
    else if (a.t === 'img' && S.imgs[a.ref]) { const im = document.createElement('img'); im.src = S.imgs[a.ref].url; im.alt = ''; im.draggable = false; el.append(im) }
    place(el, a);
  });
  selA(E.sel);
}
function selA(a) {
  E.sel = a; Lr.querySelectorAll('.hd').forEach(h => h.remove());
  Lr.querySelectorAll('.an').forEach(el => { const on = E.pg.ann[+el.dataset.i] === a; el.classList.toggle('sel', on); if (on && a.t !== 'text') { const h = document.createElement('div'); h.className = 'hd'; el.append(h) } });
  syncOpts();
}
function caretEnd(el) { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r) }
async function addImage(f) {
  if (!E || !f || !/^image\//.test(f.type)) return;
  try {
    const im = await readImage(f), ref = 'i' + (++nimg); im.url = im.el.src; S.imgs[ref] = im;
    const [W, H] = vis(E.pg), iw = im.el.naturalWidth, ih = im.el.naturalHeight;
    let w = Math.min(.4, iw * .75 / W), h = w * W / H * ih / iw; if (h > .6) { w *= .6 / h; h = .6 }
    const a = { t: 'img', ref, x: (1 - w) / 2, y: (1 - h) / 2, w, h };
    E.pg.ann.push(a); E.sel = a; setTool('select'); drawLayer();
  } catch (e) { console.error(e); toast(`Couldn't read ${f.name}`) }
}
Lr.addEventListener('pointerdown', e => {
  if (!E || e.button > 0) return; const r = Lr.getBoundingClientRect(), fx = clamp((e.clientX - r.left) / r.width), fy = clamp((e.clientY - r.top) / r.height), el = e.target.closest('.an');
  const sx = e.clientX, sy = e.clientY;
  if (e.target.classList.contains('hd')) {          // resize
    e.preventDefault(); const a = E.sel, ow = a.w, oh = a.h, ratio = a.h / a.w;
    drag = { mv: ev => { const w = Math.max(.01, Math.min(1 - a.x, ow + (ev.clientX - sx) / r.width)); a.w = w; a.h = a.t === 'img' ? Math.min(w * ratio, 1 - a.y) : Math.max(.005, Math.min(1 - a.y, oh + (ev.clientY - sy) / r.height)); if (a.t === 'img') a.w = a.h / ratio; place(el, a) }, up: () => { } };
  } else if (el) {                                    // select / move
    const a = E.pg.ann[+el.dataset.i]; if (document.activeElement === el) return;
    e.preventDefault(); selA(a); const ox = a.x, oy = a.y; let moved = false;
    drag = { mv: ev => { if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 3) moved = true; if (moved) { a.x = clamp(ox + (ev.clientX - sx) / r.width); a.y = clamp(oy + (ev.clientY - sy) / r.height); place(el, a) } }, up: () => { if (!moved && a.t === 'text') { el.focus(); caretEnd(el) } } };
  } else if (T.tool === 'text') {
    e.preventDefault(); const a = { t: 'text', x: fx, y: Math.max(0, fy - .012), size: T.size, f: T.font, b: T.bold, color: T.col.text, text: '' };
    E.pg.ann.push(a); E.sel = a; drawLayer(a); elOf(a).focus(); return;
  } else if (T.tool === 'cover' || T.tool === 'hi') {
    e.preventDefault(); if (document.activeElement && Lr.contains(document.activeElement)) document.activeElement.blur();
    const a = { t: 'rect', x: fx, y: fy, w: 0, h: 0, color: T.col[T.tool], op: T.tool === 'hi' ? .4 : 1 }; E.pg.ann.push(a); drawLayer(); const n = elOf(a);
    drag = {
      mv: ev => { const x2 = clamp((ev.clientX - r.left) / r.width), y2 = clamp((ev.clientY - r.top) / r.height); a.x = Math.min(fx, x2); a.y = Math.min(fy, y2); a.w = Math.abs(x2 - fx); a.h = Math.abs(y2 - fy); place(n, a) },
      up: () => { if (a.w < .006 || a.h < .006) { E.pg.ann.splice(E.pg.ann.indexOf(a), 1); drawLayer() } else selA(a) }
    };
  } else if (T.tool === 'img') { $('#imgf').click(); return }
  else { selA(null); if (document.activeElement && Lr.contains(document.activeElement)) document.activeElement.blur() }
  if (drag) Lr.setPointerCapture(e.pointerId);
});
Lr.addEventListener('pointermove', e => { if (drag) drag.mv(e) });
const endDrag = () => { if (drag) { const d = drag; drag = null; d.up() } };
Lr.addEventListener('pointerup', endDrag); Lr.addEventListener('pointercancel', endDrag);
Lr.addEventListener('input', e => { const el = e.target.closest('.an'); if (el && E) E.pg.ann[+el.dataset.i].text = el.innerText.replace(/\n+$/, '') });
Lr.addEventListener('focusout', e => { const el = e.target.closest('.an.txt'); if (el && E) { const a = E.pg.ann[+el.dataset.i]; if (a && !a.text.trim()) setTimeout(() => drawLayer(), 0) } });
Lr.addEventListener('paste', e => { if (!e.target.closest('.an.txt')) return; e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')) });
$('#tools').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (E && E.sel) selA(null); setTool(b.dataset.t); if (b.dataset.t === 'img') $('#imgf').click() });
$('#imgf').onchange = e => { addImage(e.target.files[0]); e.target.value = '' };
const upd = fn => { if (E && E.sel && E.sel.t === 'text') { fn(E.sel); const el = elOf(E.sel); if (el) place(el, E.sel) } };
$('#col').addEventListener('input', e => { const v = e.target.value; if (E && E.sel) { E.sel.color = v; const k = ck(E.sel); if (k) T.col[k] = v; const el = elOf(E.sel); if (el) place(el, E.sel) } else if (T.col[T.tool]) T.col[T.tool] = v; else T.col.text = v });
$('#size').addEventListener('change', e => { T.size = +e.target.value; upd(a => a.size = T.size) });
$('#font').addEventListener('change', e => { T.font = e.target.value; upd(a => a.f = T.font) });
$('#bold').addEventListener('click', () => { T.bold = !(E && E.sel && E.sel.t === 'text' ? E.sel.b : T.bold); upd(a => a.b = T.bold); syncOpts() });
function delA() { if (!E || !E.sel) return; E.pg.ann.splice(E.pg.ann.indexOf(E.sel), 1); E.sel = null; drawLayer() }
$('#adel').onclick = delA;
$('#done').onclick = () => closeEd();
const go = d => { if (!E) return; const i = idx(E.pg.id) + d; if (i < 0 || i >= S.pages.length) return; const id = S.pages[i].id; closeEd(true); openEd(id) };
$('#prev').onclick = () => go(-1); $('#next').onclick = () => go(1);
let rt; const roStage = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { if (E && !Lr.contains(document.activeElement)) layoutEd() }, 150) }); roStage.observe($('#stage'));

document.addEventListener('keydown', e => {
  const t = e.target, inField = t.closest && t.closest('input,select,textarea,[contenteditable]'), k = e.key.toLowerCase(), m = e.metaKey || e.ctrlKey;
  if (E) { if (e.key === 'Escape') { inField ? t.blur() : closeEd() } else if (!inField && (e.key === 'Delete' || e.key === 'Backspace') && E.sel) { e.preventDefault(); delA() } return }
  if (inField) return;
  if (m && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo() }
  else if (m && k === 'y') { e.preventDefault(); redo() }
  else if (m && k === 'a' && S.pages.length) { e.preventDefault(); S.sel = new Set(S.pages.map(p => p.id)); updSel() }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel.size) { e.preventDefault(); act('del', selected().map(p => p.id)) }
  else if (e.key === 'Escape' && S.sel.size) { S.sel.clear(); updSel() }
});

$('#demo').onclick = async () => {
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const mk = async (title, n, c) => {
    const d = await PDFDocument.create(), b = await d.embedFont(StandardFonts.HelveticaBold);
    for (let i = 1; i <= n; i++) {
      const p = d.addPage([612, 792]); p.drawRectangle({ x: 0, y: 712, width: 612, height: 80, color: c }); p.drawText(title, { x: 48, y: 742, size: 26, font: b, color: rgb(1, 1, 1) });
      p.drawText(`Page ${i} of ${n}`, { x: 48, y: 650, size: 40, font: b, color: rgb(.08, .09, .11) });
      for (let l = 0; l < 14; l++) p.drawRectangle({ x: 48, y: 590 - l * 30, width: 516 - ((l * 53) % 160), height: 10, color: rgb(.86, .87, .89) });
    }
    return new File([await d.save()], title + '.pdf', { type: 'application/pdf' });
  };
  await addFiles([await mk('Project plan', 3, rgb(.11, .43, .85)), await mk('Budget appendix', 2, rgb(.88, .19, .19))]);
};
if (!window.PDFLib) toast('The PDF engine didn\'t load. Reload the page.', 10000);
render();
