"use strict";
const C = window.CONFIG;
const $ = s => document.querySelector(s);
const form = $("#ticket"), dlg = $("#dlg");
const KEY = "gh-ticketing:" + location.pathname;
const DONE = C.doneStatuses || ["Resolved", "Closed"];
const TYPES = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };
const MAX_SIZE = 5 * 1024 * 1024;
const FIELDS = ["title", "description", "category", "priority", "status", "assignee", "dueDate", "progress"];
let pending = []; // gambar yang belum diunggah
const imageCache = new Map(); // sha -> blob URL
let session = null, user = "", tickets = [], current = null;
const cache = new Map(); // sha -> isi tiket

// ---------- GitHub API ----------
async function api(path, options = {}) {
  const res = await fetch("https://api.github.com" + path, {
    ...options,
    cache: "no-store",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: "Bearer " + session.token,
      "X-GitHub-Api-Version": "2022-11-28"
    }
  });
  if (res.ok) return res.json();
  const body = await res.json().catch(() => ({}));
  const hint = {
    401: "Token salah atau kedaluwarsa.",
    403: "Akses ditolak atau batas API tercapai. Cek izin Contents: Read and write.",
    404: "Tidak ditemukan. Cek nama repo dan akses token."
  }[res.status];
  const err = new Error(hint || body.message || "Error " + res.status);
  err.status = res.status;
  throw err;
}
const repoPath = () => `/repos/${encodeURIComponent(session.owner)}/${encodeURIComponent(session.repo)}`;
const filePath = id => `${repoPath()}/contents/${C.folder}/${id}.json`;
const encode = obj => btoa(Array.from(new TextEncoder().encode(JSON.stringify(obj, null, 2)), b => String.fromCharCode(b)).join(""));
const decode = b64 => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), c => c.charCodeAt(0))));

// ---------- Database ----------
async function listFiles() {
  try {
    const items = await api(`${repoPath()}/contents/${C.folder}`);
    return items.filter(f => f.type === "file" && f.name.endsWith(".json"));
  } catch (e) {
    if (e.status === 404) return []; // folder belum ada: database kosong
    throw e;
  }
}
async function loadAll() {
  const files = await listFiles();
  const result = [];
  let broken = 0;
  for (let i = 0; i < files.length; i += 8) {
    await Promise.all(files.slice(i, i + 8).map(async f => {
      try {
        if (!cache.has(f.sha)) cache.set(f.sha, decode((await api(`${repoPath()}/git/blobs/${f.sha}`)).content));
        result.push(cache.get(f.sha));
      } catch (e) {
        if (e instanceof SyntaxError) broken++; else throw e;
      }
    }));
  }
  tickets = result.sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }));
  return broken;
}
const put = (id, data, message, sha) =>
  api(filePath(id), { method: "PUT", body: JSON.stringify({ message, content: encode(data), sha }) });

async function createTicket(fields) {
  const numbers = (await listFiles()).map(f => Number((f.name.match(/(\d+)\.json$/) || [])[1]) || 0);
  let n = Math.max(0, ...numbers) + 1;
  for (let attempt = 0; attempt < 5; attempt++, n++) {
    const id = `${C.prefix}-${String(n).padStart(4, "0")}`;
    const now = new Date().toISOString();
    const t = { id, ...fields, createdBy: user, createdAt: now, updatedAt: now, comments: [] };
    try { await put(id, t, `${id}: dibuat oleh ${user}`); return t; }
    catch (e) { if (e.status !== 422 && e.status !== 409) throw e; } // ID sudah dipakai
  }
  throw new Error("Gagal membuat ID tiket. Coba lagi.");
}
// Selalu ambil versi terbaru, lalu terapkan hanya perubahan kita.
async function updateTicket(id, changes, { comment, note, attachment } = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const file = await api(filePath(id));
    const t = decode(file.content);
    Object.assign(t, changes);
    t.updatedAt = new Date().toISOString();
    const stamp = { by: user, at: t.updatedAt };
    if (comment) (t.comments ||= []).push({ ...stamp, text: comment });
    if (note || "progress" in changes) (t.progressLog ||= []).push({ ...stamp, percent: Number(t.progress || 0), text: note || "" });
    if (attachment) (t.attachments ||= []).push(attachment);
    try { await put(id, t, `${id}: diperbarui oleh ${user}`, file.sha); return t; }
    catch (e) { if (e.status !== 409) throw e; }
  }
  throw new Error("Tiket sedang diubah orang lain. Coba simpan lagi.");
}

// ---------- Lampiran ----------
const toBase64 = file => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(",")[1]);
  reader.onerror = () => reject(new Error("Gagal membaca file."));
  reader.readAsDataURL(file);
});
async function uploadImage(id, file) {
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${TYPES[file.type]}`;
  const res = await api(`${repoPath()}/contents/attachments/${id}/${unique}`, {
    method: "PUT",
    body: JSON.stringify({ message: `${id}: lampiran dari ${user}`, content: await toBase64(file) })
  });
  return { name: file.name, type: file.type, sha: res.content.sha, path: res.content.path, by: user, at: new Date().toISOString() };
}
async function imageUrl(a) {
  if (!imageCache.has(a.sha)) {
    const blob = await api(`${repoPath()}/git/blobs/${a.sha}`);
    const bytes = Uint8Array.from(atob(blob.content.replace(/\s/g, "")), c => c.charCodeAt(0));
    imageCache.set(a.sha, URL.createObjectURL(new Blob([bytes], { type: TYPES[a.type] ? a.type : "image/png" })));
  }
  return imageCache.get(a.sha);
}
function showAttachments(list) {
  $("#attachments").replaceChildren(...list.map(a => {
    const figure = el("figure"), img = el("img"), caption = el("figcaption", a.name);
    img.alt = a.name;
    img.onclick = () => figure.classList.toggle("zoom");
    figure.append(img, caption);
    imageUrl(a).then(url => { img.src = url; }, e => { caption.textContent = `${a.name}: ${e.message}`; });
    return figure;
  }));
}
function addFiles(files) {
  const rejected = [];
  for (const file of files) {
    if (TYPES[file.type] && file.size <= MAX_SIZE) pending.push(file);
    else rejected.push(file.name);
  }
  $("#dlgMsg").textContent = rejected.length ? `Ditolak (harus gambar, maks 5 MB): ${rejected.join(", ")}` : "";
  showPending();
}
function showPending() {
  $("#pending").replaceChildren(...pending.map(file => {
    const li = el("li", `${file.name} (${Math.ceil(file.size / 1024)} KB), diunggah saat Simpan `);
    const remove = el("button", "Hapus");
    remove.type = "button";
    remove.onclick = () => { pending = pending.filter(f => f !== file); showPending(); };
    li.append(remove);
    return li;
  }));
}

// ---------- Tampilan ----------
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function options(select, values, all) {
  select.replaceChildren(...(all ? [new Option(all, "")] : []), ...values.map(v => new Option(v, v)));
}
const when = iso => new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
const notify = text => { $("#msg").textContent = text; };

const today = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD waktu lokal
const isOverdue = t => Boolean(t.dueDate) && t.dueDate < today() && !DONE.includes(t.status);
const dateText = d => d ? new Date(d + "T00:00").toLocaleDateString("id-ID", { dateStyle: "medium" }) : "-";

function render() {
  const q = $("#q").value.toLowerCase(), s = $("#fStatus").value, p = $("#fPriority").value;
  const shown = tickets.filter(t =>
    (!s || t.status === s) && (!p || t.priority === p) &&
    `${t.id} ${t.title} ${t.assignee} ${t.description}`.toLowerCase().includes(q));
  $("#stats").replaceChildren(...C.statuses.map(status => {
    const box = el("div", undefined, "stat");
    box.append(el("strong", tickets.filter(t => t.status === status).length), el("span", status));
    return box;
  }));
  const late = el("div", undefined, "stat late");
  late.append(el("strong", tickets.filter(isOverdue).length), el("span", "Terlambat"));
  $("#stats").append(late);
  $("#rows").replaceChildren(...shown.map(t => {
    const tr = el("tr");
    const open = el("button", t.id, "link");
    open.onclick = () => openDialog(t);
    const first = el("td");
    first.append(open);
    tr.append(first, ...[t.title, t.category, t.priority, t.status, t.assignee || "-", dateText(t.dueDate), `${t.progress || 0}%`, when(t.updatedAt)].map(v => el("td", v)));
    if (isOverdue(t)) {
      tr.children[6].className = "late";
      tr.children[6].textContent += " (terlambat)";
    }
    tr.children[3].className = "p-" + t.priority;
    return tr;
  }));
  if (!shown.length) {
    const td = el("td", tickets.length ? "Tidak ada tiket yang cocok." : "Belum ada tiket.");
    td.colSpan = 9;
    const tr = el("tr");
    tr.append(td);
    $("#rows").append(tr);
  }
}
function openDialog(t) {
  current = t;
  form.reset();
  $("#dlgMsg").textContent = "";
  $("#dlgTitle").textContent = t ? t.id : "Tiket baru";
  $("#meta").textContent = t ? `Dibuat ${t.createdBy}, ${when(t.createdAt)}` : "";
  const values = t || { category: C.categories[0], priority: "Medium", status: C.statuses[0] };
  for (const name of FIELDS) form.elements[name].value = values[name] || (name === "progress" ? 0 : "");
  $("#pct").textContent = `${form.elements.progress.value}%`;
  $("#progressLog").replaceChildren(...[...(t?.progressLog || [])].reverse().map(p => {
    const li = el("li");
    li.append(el("small", `${p.percent}% | ${p.by}, ${when(p.at)}`), el("div", p.text));
    return li;
  }));
  pending = [];
  showPending();
  showAttachments(t?.attachments || []);
  $("#commentBox").hidden = !t;
  $("#comments").replaceChildren(...(t?.comments || []).map(c => {
    const li = el("li");
    li.append(el("small", `${c.by}, ${when(c.at)}`), el("div", c.text));
    return li;
  }));
  if (!dlg.open) dlg.showModal();
}
function keep(saved) {
  tickets = [saved, ...tickets.filter(t => t.id !== saved.id)]
    .sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }));
  render();
}
form.onsubmit = async e => {
  e.preventDefault();
  const fields = {};
  for (const name of FIELDS) {
    const value = form.elements[name].value.trim();
    const old = String(current?.[name] || (name === "progress" ? 0 : "")).trim();
    // Saat edit, kirim hanya kolom yang diubah agar tidak menimpa perubahan orang lain.
    if (!current || value !== old) fields[name] = name === "progress" ? Number(value) : value;
  }
  const comment = form.elements.comment.value.trim();
  const note = form.elements.progressNote.value.trim();
  if (current && !comment && !note && !pending.length && !Object.keys(fields).length) return dlg.close();
  $("#save").disabled = true;
  $("#dlgMsg").textContent = "Menyimpan...";
  try {
    let saved = current;
    if (!current) {
      saved = await createTicket(fields);
      keep(saved);
      if (note || fields.progress) saved = await (current = saved, updateTicket(saved.id, { progress: fields.progress }, { note }));
    } else if (comment || note || Object.keys(fields).length) {
      saved = await updateTicket(current.id, fields, { comment, note });
    }
    current = saved; // jika unggah gagal, Simpan lagi tidak membuat tiket ganda
    keep(saved);
    form.elements.comment.value = form.elements.progressNote.value = "";
    while (pending.length) {
      $("#dlgMsg").textContent = `Mengunggah ${pending[0].name}...`;
      const attachment = await uploadImage(saved.id, pending[0]);
      saved = current = await updateTicket(saved.id, {}, { attachment });
      pending.shift();
      showPending();
      keep(saved);
    }
    dlg.close();
    notify(saved.id + " tersimpan.");
  } catch (err) {
    $("#dlgMsg").textContent = (current ? `${current.id} sudah tersimpan, sisanya gagal: ` : "") + err.message;
  } finally {
    $("#save").disabled = false;
  }
};

function exportCsv() {
  const cols = ["id", "title", "description", "category", "priority", "status", "assignee", "dueDate", "progress", "createdBy", "createdAt", "updatedAt"];
  const cell = v => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // cegah formula injection di Excel
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [cols.join(","), ...tickets.map(t => cols.map(c => cell(t[c])).join(","))].join("\r\n");
  const a = el("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
  a.download = "tiket.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- Sesi ----------
async function reload() {
  notify("Memuat...");
  try {
    const broken = await loadAll();
    render();
    notify(broken ? `${broken} file tiket rusak dan dilewati.` : "");
  } catch (e) { notify(e.message); }
}
async function connect(data, remember) {
  session = data;
  notify("Menghubungkan...");
  try {
    const repo = await api(repoPath());
    user = (await api("/user")).login;
    if (remember !== undefined) (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(data));
    $("#login").hidden = true;
    $("#app").hidden = false;
    $("#logout").hidden = false;
    $("#who").textContent = `${user} @ ${repo.full_name}${repo.private ? "" : " (PERINGATAN: repo publik)"}`;
    await reload();
  } catch (e) {
    $("#login").hidden = false;
    notify(e.message);
  }
}
$("#login").onsubmit = e => {
  e.preventDefault();
  const f = e.target.elements;
  connect({ owner: f.owner.value.trim(), repo: f.repo.value.trim(), token: f.token.value.trim() }, f.remember.checked);
};
$("#logout").onclick = () => { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); location.reload(); };
form.elements.progress.oninput = e => { $("#pct").textContent = `${e.target.value}%`; };
form.elements.files.onchange = e => { addFiles(e.target.files); e.target.value = ""; };
dlg.addEventListener("paste", e => {
  const files = [...e.clipboardData.files];
  if (files.length) { e.preventDefault(); addFiles(files); }
});
$("#new").onclick = () => openDialog(null);
$("#close").onclick = () => dlg.close();
$("#refresh").onclick = reload;
$("#export").onclick = exportCsv;
$("#q").oninput = $("#fStatus").onchange = $("#fPriority").onchange = render;

options(form.elements.category, C.categories);
options(form.elements.priority, C.priorities);
options(form.elements.status, C.statuses);
options($("#fStatus"), C.statuses, "Semua status");
options($("#fPriority"), C.priorities, "Semua prioritas");
$("#login").elements.owner.value = C.owner;
$("#login").elements.repo.value = C.repo;

const stored = sessionStorage.getItem(KEY) || localStorage.getItem(KEY);
if (stored) connect(JSON.parse(stored)); else $("#login").hidden = false;
