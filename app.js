"use strict";

const fees = [
  "运费", "过磅费", "高速费", "堆场提柜费", "存柜费", "洗柜费",
  "工厂停车费", "打单费", "保安费", "二次还柜费", "代垫船公司费", "代垫码头费",
  "超时费", "压夜费", "预提补料费", "异地还柜费", "二次打单费", "三趟补贴",
];
const money = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const el = (id) => document.getElementById(id);
const dateInput = el("date");
const photoDialog = el("photo-dialog");
const historyDialog = el("history-dialog");
const viewer = el("viewer");
const photoInputs = [el("camera"), el("album")];
const drafts = new Map();
const photoOperations = new Set();
let activeDate;
let amounts = [];
let photos = [];
let view = 0;
let loadState = "loading";
let exporting = false;
let photoTarget;
let viewerUrl;

function localDate() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}

function displayDate(date) {
  const [year, month, day] = date.split("-");
  return `${year}年${Number(month)}月${Number(day)}日`;
}

function sumCents(values) {
  return values.reduce((sum, cents) => sum + (cents ?? 0), 0);
}

function decimal(cents) {
  return cents == null ? "" : (cents / 100).toFixed(2);
}

function parseAmount(text) {
  const value = text.trim().normalize("NFKC").replace(",", ".");
  if (value === "") return null;
  if (!/^(?:\d{1,8}(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return undefined;
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function notice(message = "", error = false) {
  setMessage(el("notice"), message, error);
}

function setMessage(element, message, error = false) {
  element.hidden = !message;
  element.textContent = message;
  element.toggleAttribute("data-error", error);
}

function renderSummary() {
  const loaded = loadState === "ready";
  const states = [...(drafts.get(activeDate)?.values() || [])].map((draft) => draft.state);
  const failed = states.includes("failed");
  const invalid = states.includes("invalid");
  const saving = states.includes("saving") || [...photoOperations].some((item) => item.date === activeDate);
  const status = el("status");
  el("total").textContent = loaded ? money.format(sumCents(amounts) / 100) : "—";
  const filled = amounts.filter(Number.isInteger).length;
  el("filled").textContent = loaded ? `已填 ${filled} / ${fees.length} 项` : "";
  el("retry").hidden = loadState !== "failed" && !failed;
  if (loadState === "failed" || failed || invalid) {
    status.textContent = loadState === "failed" ? "读取失败" : failed ? "保存失败" : "金额待修正";
    status.dataset.state = "error";
  } else if (!loaded || saving) {
    status.textContent = loaded ? "保存中…" : "读取中…";
    status.dataset.state = "working";
  } else {
    status.textContent = filled || photos.length ? "已保存" : "本机自动保存";
    status.dataset.state = "saved";
  }
}

const rows = fees.map((name, fee) => {
  const row = document.createElement("div");
  row.className = "expense";
  row.innerHTML = `<div class="expense-line">
    <label for="amount-${fee}">${name}</label>
    <div class="amount-field"><span aria-hidden="true">¥</span><input id="amount-${fee}" type="text" inputmode="decimal" autocomplete="off" placeholder="—" aria-describedby="amount-error-${fee}" disabled></div>
    <button class="receipt-button" type="button" aria-label="${name}凭证" disabled><span class="camera-icon" aria-hidden="true"></span>凭证</button>
  </div><p class="field-error" id="amount-error-${fee}" hidden></p><div class="thumbnails" hidden></div>`;
  el("expenses").append(row);
  const input = row.querySelector("input");
  const button = row.querySelector("button");
  const error = row.querySelector(".field-error");
  const thumbnails = row.querySelector(".thumbnails");
  input.addEventListener("input", () => editAmount(fee, input.value));
  input.addEventListener("blur", () => {
    if (loadState !== "ready") return;
    const value = parseAmount(input.value);
    if (value === undefined) return;
    input.value = decimal(value);
    const draft = drafts.get(activeDate)?.get(fee);
    if (draft) draft.text = input.value;
  });
  button.addEventListener("click", () => openPhotoDialog(fee));
  return { input, button, error, thumbnails, urls: [] };
});

function renderError(fee, draft) {
  const { input, error } = rows[fee];
  const invalid = draft?.state === "invalid";
  const failed = draft?.state === "failed";
  error.hidden = !invalid && !failed;
  error.textContent = invalid ? "请输入最多 8 位整数和 2 位小数，合计沿用之前的金额。" : failed ? "此金额未存入浏览器，请重试。" : "";
  if (invalid) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

function renderThumbnails(fee) {
  const row = rows[fee];
  row.urls.forEach((url) => URL.revokeObjectURL(url));
  row.urls = [];
  row.thumbnails.replaceChildren();
  const receipts = photos.filter((photo) => photo.fee === fee);
  row.thumbnails.hidden = receipts.length === 0;
  for (const [index, photo] of receipts.entries()) {
    const thumbnail = document.createElement("div");
    thumbnail.className = "thumbnail";
    const url = URL.createObjectURL(photo.blob);
    row.urls.push(url);
    const label = `${fees[fee]}第 ${index + 1} 张凭证`;
    const open = document.createElement("button");
    open.type = "button";
    open.setAttribute("aria-label", `查看${label}`);
    const img = document.createElement("img");
    img.src = url;
    img.alt = "";
    img.loading = "lazy";
    open.append(img);
    open.addEventListener("click", () => showPhoto(photo));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete-photo";
    remove.textContent = "删除";
    remove.setAttribute("aria-label", `删除${label}`);
    remove.addEventListener("click", () => deletePhoto(photo, remove));
    thumbnail.append(open, remove);
    row.thumbnails.append(thumbnail);
  }
}

function renderDay() {
  const dayDrafts = drafts.get(activeDate);
  const ready = loadState === "ready";
  rows.forEach(({ input, button }, fee) => {
    const draft = ready ? dayDrafts?.get(fee) : null;
    input.value = draft?.text ?? decimal(amounts[fee]);
    input.disabled = button.disabled = !ready;
    renderError(fee, draft);
    renderThumbnails(fee);
  });
  el("history").disabled = !ready;
  el("export").disabled = !ready || exporting;
  renderSummary();
}

async function selectDate(date) {
  const request = ++view;
  activeDate = date;
  dateInput.value = date;
  el("date-text").textContent = displayDate(date);
  const today = date === localDate();
  el("today").hidden = today;
  el("date-cue").hidden = !today;
  loadState = "loading";
  amounts = [];
  photos = [];
  notice();
  renderDay();
  try {
    const day = await ledgerStorage.day(date);
    if (request !== view) return;
    amounts = day.amounts;
    photos = day.photos;
    for (const [fee, draft] of drafts.get(date) || []) {
      if (draft.state !== "invalid") amounts[fee] = draft.cents;
    }
    loadState = "ready";
  } catch {
    if (request !== view) return;
    loadState = "failed";
    notice("无法读取本机账目，请重试。", true);
  }
  renderDay();
}

function editAmount(fee, text) {
  const date = activeDate;
  if (!drafts.has(date)) drafts.set(date, new Map());
  const dayDrafts = drafts.get(date);
  const cents = parseAmount(text);
  const draft = { text, cents, state: cents === undefined ? "invalid" : "saving" };
  dayDrafts.set(fee, draft);
  if (cents !== undefined) {
    amounts[fee] = cents;
    saveDraft(date, fee, draft);
  }
  renderError(fee, draft);
  renderSummary();
}

async function saveDraft(date, fee, draft) {
  draft.state = "saving";
  try {
    await ledgerStorage.saveAmount(date, fee, draft.cents);
    const dayDrafts = drafts.get(date);
    if (dayDrafts?.get(fee) === draft) {
      dayDrafts.delete(fee);
      if (!dayDrafts.size) drafts.delete(date);
    }
  } catch {
    draft.state = "failed";
  }
  if (date === activeDate && loadState === "ready") {
    renderError(fee, drafts.get(date)?.get(fee));
    renderSummary();
  }
}

function openPhotoDialog(fee) {
  photoTarget = { date: activeDate, fee };
  el("photo-title").textContent = `${fees[fee]}凭证`;
  setMessage(el("photo-status"), "");
  photoDialog.showModal();
}

async function preparePhoto(file) {
  const image = new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error("有照片无法读取，请选用手机可打开的图片。"));
      image.src = url;
    });
    const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", .88));
    if (!blob) throw new Error("有照片无法处理，请重试。");
    return { blob, width: canvas.width, height: canvas.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function addPhotos(input) {
  const files = [...input.files];
  input.value = "";
  if (!files.length) return;
  const target = photoTarget;
  const photoStatus = el("photo-status");
  const feedback = (message, error) => {
    if (photoDialog.open && photoTarget === target) setMessage(photoStatus, message, error);
    else notice(`${displayDate(target.date)} · ${fees[target.fee]} · ${message}`, error);
  };
  photoInputs.forEach((control) => { control.disabled = true; });
  photoOperations.add(target);
  renderSummary();
  feedback("正在处理照片…");
  try {
    const batch = [];
    for (const file of files) batch.push({ ...target, ...await preparePhoto(file) });
    try {
      const saved = await ledgerStorage.addPhotos(batch);
      if (target.date === activeDate) {
        photos.push(...saved.filter((photo) => !photos.some((current) => current.id === photo.id)));
        renderThumbnails(target.fee);
      }
      feedback(`已保存 ${batch.length} 张凭证。`);
    } catch {
      feedback("凭证保存失败，请检查浏览器存储空间后重新添加。", true);
    }
  } catch (error) {
    feedback(error.message || "照片处理失败，请重新添加。", true);
  } finally {
    photoInputs.forEach((control) => { control.disabled = false; });
    photoOperations.delete(target);
    renderSummary();
  }
}

async function deletePhoto(photo, button) {
  if (!window.confirm(`确定删除这张${fees[photo.fee]}凭证吗？`)) return;
  button.disabled = true;
  photoOperations.add(photo);
  renderSummary();
  try {
    await ledgerStorage.deletePhoto(photo.id);
    if (photo.date === activeDate) {
      photos = photos.filter((item) => item.id !== photo.id);
      renderThumbnails(photo.fee);
    }
  } catch {
    notice(`${displayDate(photo.date)}的凭证删除失败，请重试。`, true);
    button.disabled = false;
  } finally {
    photoOperations.delete(photo);
    renderSummary();
  }
}

function showPhoto(photo) {
  viewerUrl = URL.createObjectURL(photo.blob);
  el("viewer-title").textContent = `${fees[photo.fee]}凭证`;
  el("viewer-image").src = viewerUrl;
  viewer.showModal();
}

async function showHistory() {
  const list = el("history-list");
  list.innerHTML = '<p class="empty-history">读取中…</p>';
  historyDialog.showModal();
  try {
    const records = await ledgerStorage.records(false);
    list.replaceChildren();
    if (!records.length) list.innerHTML = '<p class="empty-history">还没有历史账目。</p>';
    for (const day of records.sort((a, b) => b.date.localeCompare(a.date))) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "history-item";
      const date = document.createElement("span");
      date.textContent = displayDate(day.date);
      const total = document.createElement("span");
      total.textContent = day.amounts.some(Number.isInteger) ? `¥${money.format(sumCents(day.amounts) / 100)}` : "仅有凭证";
      item.append(date, total);
      item.addEventListener("click", () => {
        historyDialog.close();
        selectDate(day.date);
      });
      list.append(item);
    }
  } catch {
    list.innerHTML = '<p class="dialog-status" data-error>读取历史失败，请关闭后重试。</p>';
  }
}

async function exportExcel() {
  if (drafts.size || photoOperations.size) {
    const date = drafts.keys().next().value ?? photoOperations.values().next().value.date;
    notice(`${displayDate(date)}还有金额或凭证未完成保存，请处理后再导出。`, true);
    return;
  }
  const button = el("export");
  exporting = button.disabled = true;
  button.lastElementChild.textContent = "导出中…";
  notice();
  try {
    const days = await ledgerStorage.records(true);
    const buffer = await createWorkbook(days, fees);
    const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `跟车记账-${localDate()}.xlsx`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    notice("已生成 Excel 文件。");
  } catch {
    notice("Excel 导出失败，请重试。", true);
  } finally {
    exporting = false;
    button.disabled = loadState !== "ready";
    button.lastElementChild.textContent = "导出 Excel";
  }
}

dateInput.addEventListener("change", () => {
  if (dateInput.value) selectDate(dateInput.value);
  else dateInput.value = activeDate;
});
el("today").addEventListener("click", () => selectDate(localDate()));
el("history").addEventListener("click", showHistory);
el("export").addEventListener("click", exportExcel);
el("retry").addEventListener("click", () => {
  if (loadState === "failed") {
    selectDate(activeDate);
    return;
  }
  for (const [fee, draft] of drafts.get(activeDate) || []) {
    if (draft.state === "failed") {
      saveDraft(activeDate, fee, draft);
      renderError(fee, draft);
    }
  }
  renderSummary();
});
photoInputs.forEach((input) => input.addEventListener("change", () => addPhotos(input)));
document.querySelectorAll("[data-close]").forEach((button) => {
  button.addEventListener("click", () => button.closest("dialog").close());
});
viewer.addEventListener("close", () => {
  URL.revokeObjectURL(viewerUrl);
  el("viewer-image").removeAttribute("src");
});
window.addEventListener("beforeunload", (event) => {
  if (!drafts.size && !photoOperations.size) return;
  event.preventDefault();
  event.returnValue = true;
});

selectDate(localDate());
