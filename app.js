const API = "https://minghsin-money-api.leekgame.workers.dev";
const $ = (id) => document.getElementById(id);
const fmt = (n) => (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("zh-TW");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let state = { people: [], transactions: [], claims: [], announcements: [], setup_required: false };
let sortByBalance = true;
let txType = "deduct"; // deduct | topup
let monthCursor = new Date(); monthCursor.setDate(1);
let detailPersonId = null;

const token = () => localStorage.getItem("mm_admin_token") || "";
const isAdmin = () => !!token();

async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token()) headers.Authorization = "Bearer " + token();
  const res = await fetch(API + path, { ...options, headers, cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "連線失敗，請稍後再試");
  return data;
}

async function loadState() {
  state = await api("/api/state");
  renderAll();
}

function setStatus(id, msg, kind = "") {
  const el = $(id); el.textContent = msg; el.className = "status " + kind;
}

/* ---------- home ---------- */
function renderHome() {
  const people = state.people.filter((p) => p.active);
  const total = people.reduce((s, p) => s + p.balance, 0);
  $("totalBalance").textContent = "$" + fmt(total);
  $("peopleCount").textContent = people.length + " 人";
  $("negativeCount").textContent = people.filter((p) => p.balance < 0).length + " 人";

  const q = $("searchInput").value.trim();
  let list = people.filter((p) => !q || p.name.includes(q));
  if (sortByBalance) list = [...list].sort((a, b) => a.balance - b.balance);
  $("sortBtn").textContent = sortByBalance ? "餘額低→高" : "原順序";

  $("peopleList").innerHTML = list.length ? list.map((p) => `
    <button type="button" class="person-card ${p.balance < 0 ? "negative" : p.balance < 200 ? "low" : ""}"
      data-person="${p.id}">
      <div class="name">${esc(p.name)}</div>
      <div class="balance">$${fmt(p.balance)}</div>
      <div class="meta">${p.balance < 0 ? "需要補錢" : p.balance < 200 ? "餘額偏低" : "餘額充足"}</div>
    </button>`).join("")
    : `<div class="empty">找不到這個人</div>`;
  document.querySelectorAll("[data-person]").forEach((el) =>
    el.addEventListener("click", () => openDetail(Number(el.dataset.person))));
}

/* ---------- detail ---------- */
function openDetail(personId) {
  detailPersonId = personId;
  const p = state.people.find((x) => x.id === personId);
  if (!p) return;
  $("detailName").textContent = p.name;
  const bal = $("detailBalance");
  bal.textContent = "餐費剩餘 $" + fmt(p.balance);
  bal.className = p.balance < 0 ? "negative" : "";
  const txs = state.transactions.filter((t) => t.person_id === personId);
  let running = 0;
  const rows = txs.map((t) => { running += t.amount; return { ...t, running }; }).reverse();
  $("detailList").innerHTML = rows.length ? rows.map((t) => `
    <div class="detail-row">
      <div>
        <div class="d-date">${esc(t.date)}</div>
        <div class="d-note">${t.amount > 0 ? "儲值" : "扣餐費"}${t.note ? "・" + esc(t.note) : ""}</div>
        ${isAdmin() ? `<div class="row-actions">
          <button type="button" data-edit="${t.id}">修改</button>
          <button type="button" class="del" data-del="${t.id}">刪除</button></div>` : ""}
      </div>
      <div>
        <div class="d-amount ${t.amount > 0 ? "pos" : "neg"}">${t.amount > 0 ? "+" : ""}${fmt(t.amount)}</div>
        <div class="d-running">餘額 $${fmt(t.running)}</div>
      </div>
    </div>`).join("")
    : `<div class="empty">還沒有紀錄</div>`;
  $("detailSheet").classList.remove("hidden");
  document.querySelectorAll("[data-del]").forEach((el) =>
    el.addEventListener("click", () => deleteTx(Number(el.dataset.del))));
  document.querySelectorAll("[data-edit]").forEach((el) =>
    el.addEventListener("click", () => editTx(Number(el.dataset.edit))));
}

async function deleteTx(id) {
  if (!confirm("確定刪除這筆紀錄？餘額會重新計算。")) return;
  try {
    await api("/api/transactions/" + id, { method: "DELETE" });
    await loadState(); openDetail(detailPersonId);
  } catch (e) { alert(e.message); }
}

let editingTxId = null;
function editTx(id) {
  const t = state.transactions.find((x) => x.id === id);
  if (!t) return;
  editingTxId = id;
  $("editAmount").value = t.amount;
  $("editDate").value = t.date;
  $("editNote").value = t.note || "";
  setStatus("editStatus", "");
  $("editBox").classList.remove("hidden");
  $("editBox").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function saveEditTx() {
  const amount = Number($("editAmount").value);
  if (!Number.isInteger(amount) || amount === 0) {
    setStatus("editStatus", "金額不正確", "error"); return;
  }
  try {
    await api("/api/transactions/" + editingTxId, {
      method: "PUT",
      body: JSON.stringify({ date: $("editDate").value, amount, note: $("editNote").value.trim() }),
    });
    $("editBox").classList.add("hidden");
    editingTxId = null;
    await loadState(); openDetail(detailPersonId);
  } catch (e) { setStatus("editStatus", e.message, "error"); }
}

/* ---------- month table ---------- */
function renderMonth() {
  const y = monthCursor.getFullYear(), m = monthCursor.getMonth();
  $("monthLabel").textContent = `${y} 年 ${m + 1} 月`;
  const days = new Date(y, m + 1, 0).getDate();
  const prefix = `${y}-${String(m + 1).padStart(2, "0")}-`;
  const byPersonDay = new Map();
  for (const t of state.transactions) {
    if (!t.date.startsWith(prefix)) continue;
    const key = t.person_id + "|" + Number(t.date.slice(8));
    byPersonDay.set(key, (byPersonDay.get(key) || 0) + t.amount);
  }
  $("monthHint").textContent = isAdmin()
    ? "紅色＝儲值　綠色＝扣餐費　點任一格可修改金額"
    : "紅色＝儲值　綠色＝扣餐費　左欄為目前總餘額";
  let html = "<tr><th>姓名</th><th>餐費剩餘</th>";
  for (let d = 1; d <= days; d++) html += `<th>${m + 1}/${d}</th>`;
  html += "</tr>";
  for (const p of state.people.filter((x) => x.active)) {
    html += `<tr><td>${esc(p.name)}</td><td class="balance-cell ${p.balance < 0 ? "pos" : ""}">${fmt(p.balance)}</td>`;
    for (let d = 1; d <= days; d++) {
      const v = byPersonDay.get(p.id + "|" + d) || 0;
      const date = prefix + String(d).padStart(2, "0");
      html += `<td class="${v > 0 ? "pos" : v < 0 ? "neg" : "zero"}${isAdmin() ? " editable" : ""}"
        data-cell-person="${p.id}" data-cell-date="${date}">${v === 0 ? 0 : fmt(v)}</td>`;
    }
    html += "</tr>";
  }
  // Bottom stats, same as the spreadsheet: total, daily remaining, daily change %.
  const opening = state.transactions
    .filter((t) => t.date < prefix + "01")
    .reduce((s, t) => s + t.amount, 0);
  const dailySum = new Array(days + 1).fill(0);
  for (const t of state.transactions) {
    if (t.date.startsWith(prefix)) dailySum[Number(t.date.slice(8))] += t.amount;
  }
  const total = state.people.filter((x) => x.active).reduce((s, p) => s + p.balance, 0);
  html += `<tr class="total-row"><td>總計</td><td class="balance-cell">${fmt(total)}</td>` +
    `<td colspan="${days}" class="banner"></td></tr>`;
  let cum = opening;
  let remainRow = `<tr class="stat-row"><td colspan="2">每日剩餘金額</td>`;
  let pctRow = `<tr class="stat-row"><td colspan="2">每日增減金額</td>`;
  for (let d = 1; d <= days; d++) {
    cum += dailySum[d];
    const diff = dailySum[d];
    remainRow += `<td>${fmt(cum)}</td>`;
    pctRow += `<td class="${diff > 0 ? "pos" : diff < 0 ? "neg" : "zero"}">${diff > 0 ? "+" : ""}${fmt(diff)}</td>`;
  }
  html += remainRow + "</tr>" + pctRow + "</tr>";
  $("monthTable").innerHTML = html;
  if (isAdmin()) {
    document.querySelectorAll("[data-cell-person]").forEach((el) =>
      el.addEventListener("click", () =>
        openCellEditor(Number(el.dataset.cellPerson), el.dataset.cellDate)));
  }
}

/* ---------- month cell editor (admin only) ---------- */
let cellCtx = null; // { personId, date, editingId }
let cellType = "deduct";

function setCellType(type) {
  cellType = type;
  $("cellTypeDeduct").classList.toggle("active", type === "deduct");
  $("cellTypeTopup").classList.toggle("active", type === "topup");
}

function cellTxs() {
  return state.transactions.filter(
    (t) => t.person_id === cellCtx.personId && t.date === cellCtx.date);
}

function fillCellForm(tx) {
  cellCtx.editingId = tx ? tx.id : null;
  if (tx) {
    setCellType(tx.amount > 0 ? "topup" : "deduct");
    $("cellAmount").value = Math.abs(tx.amount);
    $("cellNote").value = tx.note || "";
  } else {
    setCellType("deduct");
    $("cellAmount").value = "";
    $("cellNote").value = "";
  }
  $("cellClear").classList.toggle("hidden", !tx);
  $("cellSave").textContent = tx ? "儲存修改" : "新增這筆";
  document.querySelectorAll("#cellTxList .detail-row").forEach((el) =>
    el.classList.toggle("selected", Number(el.dataset.cellTx) === cellCtx.editingId));
}

function openCellEditor(personId, date) {
  if (!isAdmin()) return;
  const p = state.people.find((x) => x.id === personId);
  if (!p) return;
  cellCtx = { personId, date, editingId: null };
  $("cellTitle").textContent = p.name;
  $("cellSubtitle").textContent = date + "　目前餘額 $" + fmt(p.balance);
  const txs = cellTxs();
  $("cellTxList").innerHTML = txs.length > 1 ? txs.map((t) => `
    <div class="detail-row" data-cell-tx="${t.id}">
      <div><div class="d-note">${t.amount > 0 ? "儲值" : "扣餐費"}${t.note ? "・" + esc(t.note) : ""}</div>
      <div class="d-date">點這筆來修改</div></div>
      <div class="d-amount ${t.amount > 0 ? "pos" : "neg"}">${t.amount > 0 ? "+" : ""}${fmt(t.amount)}</div>
    </div>`).join("") : "";
  document.querySelectorAll("[data-cell-tx]").forEach((el) =>
    el.addEventListener("click", () =>
      fillCellForm(cellTxs().find((t) => t.id === Number(el.dataset.cellTx)))));
  $("cellNew").classList.toggle("hidden", txs.length <= 1);
  setStatus("cellStatus", "");
  fillCellForm(txs.length === 1 ? txs[0] : txs.length > 1 ? txs[0] : null);
  $("cellSheet").classList.remove("hidden");
}

async function saveCell() {
  const amount = Number($("cellAmount").value);
  if (!Number.isInteger(amount) || amount < 0) {
    setStatus("cellStatus", "請輸入正確金額", "error"); return;
  }
  const signed = cellType === "deduct" ? -amount : amount;
  $("cellSave").disabled = true;
  try {
    if (amount === 0) {
      if (cellCtx.editingId)
        await api("/api/transactions/" + cellCtx.editingId, { method: "DELETE" });
    } else if (cellCtx.editingId) {
      const t = cellTxs().find((x) => x.id === cellCtx.editingId);
      await api("/api/transactions/" + cellCtx.editingId, {
        method: "PUT",
        body: JSON.stringify({ date: cellCtx.date, amount: signed, note: $("cellNote").value.trim() || (t ? t.note : "") }),
      });
    } else {
      await api("/api/transactions", {
        method: "POST",
        body: JSON.stringify({ person_id: cellCtx.personId, date: cellCtx.date, amount: signed, note: $("cellNote").value.trim() }),
      });
    }
    const personId = cellCtx.personId, date = cellCtx.date;
    $("cellSheet").classList.add("hidden");
    await loadState();
    const p = state.people.find((x) => x.id === personId);
    setStatus("monthStatus", `已更新 ${p.name} ${date}，目前餘額 $${fmt(p.balance)}`, "ok");
  } catch (e) { setStatus("cellStatus", e.message, "error"); }
  $("cellSave").disabled = false;
}

/* ---------- admin ---------- */
function renderAdmin() {
  const admin = isAdmin();
  $("adminBtn").textContent = admin ? "管理員模式" : "管理員";
  $("adminBtn").classList.toggle("on", admin);
  $("adminGate").classList.toggle("hidden", admin);
  $("adminPanel").classList.toggle("hidden", !admin);
  const setup = state.setup_required;
  $("gateTitle").textContent = setup ? "首次設定管理員密碼" : "管理員登入";
  $("gateHint").textContent = setup
    ? "輸入一次性設定碼，並設定之後登入用的管理員密碼。"
    : "一般人免登入看餘額；只有管理員可以修改。";
  $("setupCodeRow").classList.toggle("hidden", !setup);
  $("confirmRow").classList.toggle("hidden", !setup);
  $("loginBtn").textContent = setup ? "設定密碼並登入" : "登入";
  $("txPerson").innerHTML = state.people.filter((p) => p.active)
    .map((p) => `<option value="${p.id}">${esc(p.name)}（$${fmt(p.balance)}）</option>`).join("");
}

async function handleLogin() {
  const password = $("adminPassword").value;
  try {
    let data;
    if (state.setup_required) {
      if (password !== $("adminPassword2").value) throw new Error("兩次密碼不一樣");
      data = await api("/api/setup", {
        method: "POST",
        body: JSON.stringify({ code: $("setupCode").value.trim(), password }),
      });
    } else {
      data = await api("/api/login", { method: "POST", body: JSON.stringify({ password }) });
    }
    localStorage.setItem("mm_admin_token", data.token);
    $("adminPassword").value = ""; $("adminPassword2").value = ""; $("setupCode").value = "";
    setStatus("gateStatus", "");
    await loadState();
  } catch (e) { setStatus("gateStatus", e.message, "error"); }
}

function setTxType(type) {
  txType = type;
  $("typeDeduct").classList.toggle("active", type === "deduct");
  $("typeTopup").classList.toggle("active", type === "topup");
  $("txSubmit").textContent = type === "deduct" ? "確認扣款" : "確認儲值";
}

async function submitTx() {
  const amount = Number($("txAmount").value);
  if (!Number.isInteger(amount) || amount <= 0) {
    setStatus("txStatus", "請輸入正確金額", "error"); return;
  }
  const personId = Number($("txPerson").value);
  const person = state.people.find((p) => p.id === personId);
  const signed = txType === "deduct" ? -amount : amount;
  $("txSubmit").disabled = true;
  try {
    await api("/api/transactions", {
      method: "POST",
      body: JSON.stringify({
        person_id: personId, date: $("txDate").value, amount: signed,
        note: $("txNote").value.trim(),
      }),
    });
    $("txAmount").value = ""; $("txNote").value = "";
    await loadState();
    const updated = state.people.find((p) => p.id === personId);
    setStatus("txStatus",
      `已${txType === "deduct" ? "扣款" : "儲值"} $${fmt(amount)}，${person.name} 餘額 $${fmt(updated.balance)}`, "ok");
  } catch (e) { setStatus("txStatus", e.message, "error"); }
  $("txSubmit").disabled = false;
}

/* ---------- petty-cash claims （零用金請領） ---------- */
let claimPersonId = null;
let editingClaimId = null;

function personClaims(personId) {
  return (state.claims || []).filter((c) => c.person_id === personId);
}
function claimSums(list) {
  return {
    unpaid: list.filter((c) => !c.claimed).reduce((s, c) => s + c.amount, 0),
    paid: list.filter((c) => c.claimed).reduce((s, c) => s + c.amount, 0),
  };
}

function renderClaims() {
  const all = claimSums(state.claims || []);
  $("claimsUnpaid").textContent = "$" + fmt(all.unpaid);
  $("claimsPaid").textContent = "$" + fmt(all.paid);
  $("claimsPeople").innerHTML = state.people.filter((p) => p.active).map((p) => {
    const list = personClaims(p.id);
    const s = claimSums(list);
    return `
    <button type="button" class="person-card" data-claim-person="${p.id}">
      <div class="name">${esc(p.name)}</div>
      <div class="balance">$${fmt(s.unpaid)}</div>
      <div class="claim-meta">未請款${s.unpaid ? " <b>待請</b>" : ""}・已請款 $${fmt(s.paid)}・${list.length} 筆</div>
    </button>`;
  }).join("");
  document.querySelectorAll("[data-claim-person]").forEach((el) =>
    el.addEventListener("click", () => openClaims(Number(el.dataset.claimPerson))));
}

function resetClaimForm() {
  editingClaimId = null;
  $("claimFormTitle").textContent = "新增請領";
  $("claimSubmit").textContent = "新增請領";
  $("claimCancel").classList.add("hidden");
  $("claimDate").value = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Taipei" });
  $("claimAmount").value = ""; $("claimDetail").value = "";
  $("claimProof").checked = false; $("claimClaimed").checked = false;
  setStatus("claimFormStatus", "");
}

function openClaims(personId) {
  claimPersonId = personId;
  const p = state.people.find((x) => x.id === personId);
  if (!p) return;
  const list = personClaims(personId);
  const s = claimSums(list);
  $("claimName").textContent = p.name;
  $("claimTotals").textContent = `未請款 $${fmt(s.unpaid)}・已請款 $${fmt(s.paid)}`;
  $("claimForm").classList.toggle("hidden", !isAdmin());
  if (isAdmin() && editingClaimId === null) resetClaimForm();
  $("claimList").innerHTML = list.length ? list.map((c) => `
    <div class="detail-row">
      <div>
        <div class="d-date">${esc(c.date)}</div>
        <div class="d-note">${esc(c.detail)}</div>
        ${isAdmin() ? `<div class="claim-checks">
          <label class="check"><input type="checkbox" data-claim-proof="${c.id}" ${c.proof_given ? "checked" : ""}> 證明已給</label>
          <label class="check"><input type="checkbox" data-claim-claimed="${c.id}" ${c.claimed ? "checked" : ""}> 已請款</label>
        </div>
        <div class="row-actions">
          <button type="button" data-claim-edit="${c.id}">修改</button>
          <button type="button" class="del" data-claim-del="${c.id}">刪除</button></div>`
        : `<div>
          <span class="badge ${c.proof_given ? "on" : "warn"}">${c.proof_given ? "證明已給" : "證明未給"}</span>
          <span class="badge ${c.claimed ? "on" : "warn"}">${c.claimed ? "已請款" : "未請款"}</span>
        </div>`}
      </div>
      <div class="d-amount">$${fmt(c.amount)}</div>
    </div>`).join("")
    : `<div class="empty">還沒有請領紀錄</div>`;
  $("claimSheet").classList.remove("hidden");
  document.querySelectorAll("[data-claim-proof]").forEach((el) =>
    el.addEventListener("change", () => toggleClaim(Number(el.dataset.claimProof), "proof_given", el.checked)));
  document.querySelectorAll("[data-claim-claimed]").forEach((el) =>
    el.addEventListener("change", () => toggleClaim(Number(el.dataset.claimClaimed), "claimed", el.checked)));
  document.querySelectorAll("[data-claim-edit]").forEach((el) =>
    el.addEventListener("click", () => editClaim(Number(el.dataset.claimEdit))));
  document.querySelectorAll("[data-claim-del]").forEach((el) =>
    el.addEventListener("click", () => deleteClaim(Number(el.dataset.claimDel))));
}

async function toggleClaim(id, field, value) {
  const c = (state.claims || []).find((x) => x.id === id);
  if (!c) return;
  try {
    await api("/api/claims/" + id, {
      method: "PUT",
      body: JSON.stringify({ ...c, [field]: value }),
    });
    await loadState(); openClaims(claimPersonId);
  } catch (e) { alert(e.message); openClaims(claimPersonId); }
}

function editClaim(id) {
  const c = (state.claims || []).find((x) => x.id === id);
  if (!c) return;
  editingClaimId = id;
  $("claimFormTitle").textContent = "修改請領";
  $("claimSubmit").textContent = "儲存修改";
  $("claimCancel").classList.remove("hidden");
  $("claimDate").value = c.date;
  $("claimAmount").value = c.amount;
  $("claimDetail").value = c.detail;
  $("claimProof").checked = !!c.proof_given;
  $("claimClaimed").checked = !!c.claimed;
  setStatus("claimFormStatus", "");
  $("claimForm").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function submitClaim() {
  const amount = Number($("claimAmount").value);
  const detail = $("claimDetail").value.trim();
  if (!Number.isInteger(amount) || amount <= 0) {
    setStatus("claimFormStatus", "請輸入正確金額", "error"); return;
  }
  if (!detail) { setStatus("claimFormStatus", "請輸入明細", "error"); return; }
  const body = {
    person_id: claimPersonId, date: $("claimDate").value, detail, amount,
    proof_given: $("claimProof").checked, claimed: $("claimClaimed").checked,
  };
  $("claimSubmit").disabled = true;
  try {
    if (editingClaimId)
      await api("/api/claims/" + editingClaimId, { method: "PUT", body: JSON.stringify(body) });
    else
      await api("/api/claims", { method: "POST", body: JSON.stringify(body) });
    editingClaimId = null;
    await loadState(); openClaims(claimPersonId);
  } catch (e) { setStatus("claimFormStatus", e.message, "error"); }
  $("claimSubmit").disabled = false;
}

async function deleteClaim(id) {
  if (!confirm("確定刪除這筆請領紀錄？")) return;
  try {
    await api("/api/claims/" + id, { method: "DELETE" });
    if (editingClaimId === id) editingClaimId = null;
    await loadState(); openClaims(claimPersonId);
  } catch (e) { alert(e.message); }
}

/* ---------- bulletin board （布告欄） ---------- */
let editingAnnId = null;

function resetAnnForm() {
  editingAnnId = null;
  $("boardFormTitle").textContent = "發布公告";
  $("annSubmit").textContent = "發布公告";
  $("annCancel").classList.add("hidden");
  $("annTitle").value = ""; $("annBody").value = "";
  setStatus("annStatus", "");
}

function renderBoard() {
  $("boardForm").classList.toggle("hidden", !isAdmin());
  const list = state.announcements || [];
  $("boardList").innerHTML = list.length ? list.map((a) => `
    <article class="ann-card">
      <h3>${esc(a.title)}</h3>
      <div class="ann-date">${esc(String(a.created_at || "").slice(0, 10))}</div>
      ${a.body ? `<div class="ann-body">${esc(a.body)}</div>` : ""}
      ${isAdmin() ? `<div class="row-actions">
        <button type="button" data-ann-edit="${a.id}">修改</button>
        <button type="button" class="del" data-ann-del="${a.id}">刪除</button></div>` : ""}
    </article>`).join("")
    : `<div class="empty">目前沒有公告</div>`;
  document.querySelectorAll("[data-ann-edit]").forEach((el) =>
    el.addEventListener("click", () => editAnn(Number(el.dataset.annEdit))));
  document.querySelectorAll("[data-ann-del]").forEach((el) =>
    el.addEventListener("click", () => deleteAnn(Number(el.dataset.annDel))));
}

function editAnn(id) {
  const a = (state.announcements || []).find((x) => x.id === id);
  if (!a) return;
  editingAnnId = id;
  $("boardFormTitle").textContent = "修改公告";
  $("annSubmit").textContent = "儲存修改";
  $("annCancel").classList.remove("hidden");
  $("annTitle").value = a.title;
  $("annBody").value = a.body || "";
  setStatus("annStatus", "");
  $("boardForm").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function submitAnn() {
  const title = $("annTitle").value.trim();
  if (!title) { setStatus("annStatus", "請輸入公告標題", "error"); return; }
  const body = { title, body: $("annBody").value.trim() };
  $("annSubmit").disabled = true;
  try {
    if (editingAnnId)
      await api("/api/announcements/" + editingAnnId, { method: "PUT", body: JSON.stringify(body) });
    else
      await api("/api/announcements", { method: "POST", body: JSON.stringify(body) });
    resetAnnForm();
    await loadState();
    setStatus("annStatus", "已發布", "ok");
  } catch (e) { setStatus("annStatus", e.message, "error"); }
  $("annSubmit").disabled = false;
}

async function deleteAnn(id) {
  if (!confirm("確定刪除這則公告？")) return;
  try {
    await api("/api/announcements/" + id, { method: "DELETE" });
    if (editingAnnId === id) resetAnnForm();
    await loadState();
  } catch (e) { alert(e.message); }
}

function renderAll() { renderHome(); renderMonth(); renderAdmin(); renderClaims(); renderBoard(); }

/* ---------- wiring ---------- */
let currentSection = "meal";
let currentMealTab = "home";
function showView() {
  document.querySelectorAll(".nav-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.section === currentSection));
  $("mealTabs").classList.toggle("hidden", currentSection !== "meal");
  document.querySelectorAll("[data-meal-tab]").forEach((b) =>
    b.classList.toggle("active", b.dataset.mealTab === currentMealTab));
  const viewId = currentSection === "meal" ? "view-" + currentMealTab : "view-" + currentSection;
  document.querySelectorAll(".view").forEach((v) =>
    v.classList.toggle("active", v.id === viewId));
}
document.querySelectorAll(".nav-btn").forEach((btn) =>
  btn.addEventListener("click", () => { currentSection = btn.dataset.section; showView(); }));
document.querySelectorAll("[data-meal-tab]").forEach((btn) =>
  btn.addEventListener("click", () => { currentMealTab = btn.dataset.mealTab; showView(); }));
$("adminBtn").addEventListener("click", () => {
  currentSection = "meal"; currentMealTab = "admin"; showView();
});
$("claimClose").addEventListener("click", () => $("claimSheet").classList.add("hidden"));
$("claimSheet").addEventListener("click", (e) => {
  if (e.target === $("claimSheet")) $("claimSheet").classList.add("hidden");
});
$("claimSubmit").addEventListener("click", submitClaim);
$("claimCancel").addEventListener("click", resetClaimForm);
$("annSubmit").addEventListener("click", submitAnn);
$("annCancel").addEventListener("click", resetAnnForm);
$("searchInput").addEventListener("input", renderHome);
$("sortBtn").addEventListener("click", () => { sortByBalance = !sortByBalance; renderHome(); });
$("prevMonth").addEventListener("click", () => { monthCursor.setMonth(monthCursor.getMonth() - 1); renderMonth(); });
$("nextMonth").addEventListener("click", () => { monthCursor.setMonth(monthCursor.getMonth() + 1); renderMonth(); });
$("cellTypeDeduct").addEventListener("click", () => setCellType("deduct"));
$("cellTypeTopup").addEventListener("click", () => setCellType("topup"));
$("cellSave").addEventListener("click", saveCell);
$("cellNew").addEventListener("click", () => fillCellForm(null));
$("cellClear").addEventListener("click", () => { $("cellAmount").value = 0; saveCell(); });
$("cellClose").addEventListener("click", () => $("cellSheet").classList.add("hidden"));
$("cellSheet").addEventListener("click", (e) => {
  if (e.target === $("cellSheet")) $("cellSheet").classList.add("hidden");
});
$("editSave").addEventListener("click", saveEditTx);
$("detailClose").addEventListener("click", () => {
  $("detailSheet").classList.add("hidden");
  $("editBox").classList.add("hidden");
});
$("detailSheet").addEventListener("click", (e) => {
  if (e.target === $("detailSheet")) $("detailSheet").classList.add("hidden");
});
$("loginBtn").addEventListener("click", handleLogin);
$("adminPassword").addEventListener("keydown", (e) => { if (e.key === "Enter") handleLogin(); });
$("typeDeduct").addEventListener("click", () => setTxType("deduct"));
$("typeTopup").addEventListener("click", () => setTxType("topup"));
$("txSubmit").addEventListener("click", submitTx);
$("addPersonBtn").addEventListener("click", async () => {
  const name = $("newPersonName").value.trim();
  if (!name) { setStatus("personStatus", "請輸入姓名", "error"); return; }
  try {
    await api("/api/people", { method: "POST", body: JSON.stringify({ name }) });
    $("newPersonName").value = "";
    await loadState();
    setStatus("personStatus", "已新增 " + name, "ok");
  } catch (e) { setStatus("personStatus", e.message, "error"); }
});
$("changePasswordBtn").addEventListener("click", async () => {
  try {
    const data = await api("/api/change-password", {
      method: "POST",
      body: JSON.stringify({ old_password: $("oldPassword").value, new_password: $("newPassword").value }),
    });
    localStorage.setItem("mm_admin_token", data.token);
    $("oldPassword").value = ""; $("newPassword").value = "";
    setStatus("settingStatus", "密碼已更換", "ok");
  } catch (e) { setStatus("settingStatus", e.message, "error"); }
});
$("logoutBtn").addEventListener("click", async () => {
  try { await api("/api/logout", { method: "POST", body: "{}" }); } catch {}
  localStorage.removeItem("mm_admin_token");
  renderAll();
});

$("txDate").value = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Taipei" });
loadState().catch((e) => setStatus("homeStatus", "載入失敗：" + e.message, "error"));
