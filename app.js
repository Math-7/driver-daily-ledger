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
const orderDialog = el("order-dialog");
const pasteDialog = el("paste-dialog");
const viewer = el("viewer");
const photoInputs = [el("camera"), el("album")];
const drafts = new Map();
const photoOperations = new Set();
let activeDate;
let orderId;
let orders = [];
let photos = [];
let view = 0;
let loadState = "loading";
let exporting = false;
let photoTarget;
let viewerUrl;
let importDate;
let importRows = [];
let previewVersion = 0;
let importing = false;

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

function activeOrder() {
  return orders.find((order) => order.id === orderId);
}

function orderIdentity(order) {
  const { id, date, createdAt, legacy } = order;
  return { id, date, createdAt, legacy };
}

function visibleAmounts(order) {
  const amounts = [...order.amounts];
  for (const [field, draft] of drafts.get(order.id)?.fields || []) {
    if (typeof field === "number" && draft.state !== "invalid") amounts[field] = draft.value;
  }
  return amounts;
}

function isListed(order) {
  return hasOrderData(order) || photos.some((photo) => photo.orderId === order.id) || drafts.has(order.id)
    || [...photoOperations].some((item) => item.orderId === order.id);
}

function newOrder() {
  const empty = orders.find((order) => !isListed(order));
  if (empty) return empty.id;
  const id = `order:${crypto.randomUUID()}`;
  const createdAt = Math.max(Date.now(), ...orders.map((order) => order.createdAt + 1));
  orders.push({ id, date: activeDate, createdAt, amounts: [] });
  return id;
}

function rememberOrder(order) {
  const index = orders.findIndex((item) => item.id === order.id);
  if (index === -1) orders.push(order);
  else orders[index] = order;
}

function orderLabel(order, index) {
  return `第 ${index + 1} 单${order.legacy ? " · 旧日账" : ""}`;
}

function renderSummary() {
  const current = activeOrder();
  const loaded = loadState === "ready" && current;
  const amounts = loaded ? visibleAmounts(current) : [];
  const states = [...(drafts.get(orderId)?.fields.values() || [])].map((draft) => draft.state);
  const failed = states.includes("failed");
  const invalid = states.includes("invalid");
  const duplicate = states.includes("duplicate");
  const saving = states.includes("saving") || [...photoOperations].some((item) => item.orderId === orderId);
  const status = el("status");
  el("total").textContent = loaded ? money.format(sumCents(amounts) / 100) : "—";
  const dayTotal = orders.reduce((sum, order) => sum + sumCents(visibleAmounts(order)), 0);
  const count = orders.filter((order) => hasOrderData(order) || photos.some((photo) => photo.orderId === order.id)).length;
  el("day-total").textContent = loaded ? `¥ ${money.format(dayTotal / 100)}` : "—";
  el("order-count").textContent = loaded ? `${count} 单` : "";
  el("order-select").textContent = loaded
    ? `切换本日订单 · ${orderLabel(current, orders.filter((order) => isListed(order) || order.id === orderId).indexOf(current))}`
    : "切换本日订单";
  const filled = amounts.filter(Number.isInteger).length;
  el("filled").textContent = loaded ? `已填 ${filled} / ${fees.length} 项` : "";
  el("retry").hidden = loadState !== "failed" && !failed;
  if (loadState === "failed" || failed || invalid || duplicate) {
    status.textContent = loadState === "failed" ? "读取失败" : failed ? "保存失败" : duplicate ? "订单号重复" : "金额待修正";
    status.dataset.state = "error";
  } else if (!loaded || saving) {
    status.textContent = loaded ? "保存中…" : "读取中…";
    status.dataset.state = "working";
  } else {
    status.textContent = isListed(current) ? "已保存" : "本机自动保存";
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
  input.addEventListener("input", () => editField(fee, input.value));
  input.addEventListener("blur", () => {
    if (loadState !== "ready") return;
    const value = parseAmount(input.value);
    if (value === undefined) return;
    input.value = decimal(value);
    const draft = drafts.get(orderId)?.fields.get(fee);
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
  const receipts = photos.filter((photo) => photo.orderId === orderId && photo.fee === fee);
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
  const order = activeOrder();
  const ready = Boolean(loadState === "ready" && order);
  const orderDrafts = drafts.get(orderId)?.fields;
  rows.forEach(({ input, button }, fee) => {
    const draft = ready ? orderDrafts?.get(fee) : null;
    input.value = draft?.text ?? decimal(order?.amounts[fee]);
    input.disabled = button.disabled = !ready;
    renderError(fee, draft);
    renderThumbnails(fee);
  });
  for (const field of orderFields) {
    el(field).value = orderDrafts?.get(field)?.text ?? order?.[field] ?? "";
    el(field).disabled = !ready;
  }
  el("new-order").disabled = el("order-select").disabled = el("paste-order").disabled = !ready;
  el("history").disabled = !ready;
  el("export").disabled = !ready || exporting;
  renderOrderError();
  renderSummary();
}

async function selectDate(date, preferredId) {
  const request = ++view;
  activeDate = date;
  orderId = undefined;
  dateInput.value = date;
  el("date-text").textContent = displayDate(date);
  const today = date === localDate();
  el("today").hidden = today;
  el("date-cue").hidden = !today;
  loadState = "loading";
  orders = [];
  photos = [];
  notice();
  renderDay();
  try {
    const day = await ledgerStorage.day(date);
    if (request !== view) return;
    orders = day.orders.sort(compareOrders);
    photos = day.photos;
    const pending = [...drafts.values(), ...photoOperations];
    for (const { order } of pending) {
      if (!order) continue;
      if (order.date === date && !orders.some((item) => item.id === order.id)) orders.push({ ...order, amounts: order.amounts ?? [] });
    }
    orderId = orders.find((order) => order.id === preferredId)?.id ?? orders.find(isListed)?.id ?? newOrder();
    loadState = "ready";
  } catch (error) {
    if (request !== view) return;
    loadState = "failed";
    notice(error.message === "请关闭其他跟车记账页面，再重试。" ? error.message : "无法读取本机账目，请重试。", true);
  }
  renderDay();
}

function renderOrderError() {
  const fields = drafts.get(orderId)?.fields;
  const messages = [];
  for (const field of orderFields) {
    const state = fields?.get(field)?.state;
    if (state === "duplicate") messages.push("此订单号已用于另一单，请核对后修改。原单未被覆盖。");
    if (state === "failed" && !messages.includes("订单资料未保存，请重试。")) messages.push("订单资料未保存，请重试。");
    if (state === "failed" || state === "duplicate") el(field).setAttribute("aria-invalid", "true");
    else el(field).removeAttribute("aria-invalid");
  }
  setMessage(el("order-error"), messages.join(" "));
}

function editField(field, text) {
  const order = activeOrder();
  if (!order || loadState !== "ready") return;
  const amount = typeof field === "number";
  const value = amount ? parseAmount(text) : text.trim();
  const previous = amount ? order.amounts[field] ?? null : order[field] ?? "";
  const existing = drafts.get(order.id);
  if (!existing?.fields.has(field) && value === previous) return;
  const entry = existing ?? { order, fields: new Map() };
  drafts.set(order.id, entry);
  const draft = { text, value, state: value === undefined ? "invalid" : "saving" };
  entry.fields.set(field, draft);
  if (value !== undefined) saveDraft(order, field, draft);
  if (amount) renderError(field, draft);
  else renderOrderError();
  renderSummary();
}

async function saveDraft(order, field, draft) {
  draft.state = "saving";
  try {
    const saved = await ledgerStorage.saveField(orderIdentity(order), field, draft.value);
    if (order.date === activeDate) rememberOrder(saved);
    const entry = drafts.get(order.id);
    if (entry?.fields.get(field) === draft) {
      entry.fields.delete(field);
      if (!entry.fields.size) drafts.delete(order.id);
    }
  } catch (error) {
    draft.state = field === "orderNumber" && error.name === "ConstraintError" ? "duplicate" : "failed";
  }
  if (order.date === activeDate && loadState === "ready") {
    if (order.id === orderId) {
      if (typeof field === "number") renderError(field, drafts.get(order.id)?.fields.get(field));
      else renderOrderError();
    }
    renderSummary();
  }
}

function openPhotoDialog(fee) {
  const order = activeOrder();
  photoTarget = { order: orderIdentity(order), orderId, date: activeDate, fee };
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
    const { date, orderId: targetId, fee } = target;
    for (const file of files) batch.push({ date, orderId: targetId, fee, ...await preparePhoto(file) });
    try {
      const saved = await ledgerStorage.addPhotos(target.order, batch);
      if (date === activeDate) {
        rememberOrder(saved.order);
        photos.push(...saved.photos.filter((photo) => !photos.some((current) => current.id === photo.id)));
        if (targetId === orderId) renderThumbnails(fee);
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
      if (photo.orderId === orderId) renderThumbnails(photo.fee);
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
    const days = new Map();
    for (const order of records) {
      if (!days.has(order.date)) days.set(order.date, []);
      days.get(order.date).push(order);
    }
    for (const [date, entries] of [...days].reverse()) {
      const heading = document.createElement("h3");
      heading.className = "history-date";
      const dateLabel = document.createElement("span");
      dateLabel.textContent = displayDate(date);
      const dayTotal = document.createElement("span");
      const cents = entries.reduce((sum, order) => sum + sumCents(order.amounts), 0);
      dayTotal.textContent = `${entries.length} 单 · ¥${money.format(cents / 100)}`;
      heading.append(dateLabel, dayTotal);
      list.append(heading);
      entries.forEach((order, index) => list.append(orderItem(order, index, order.amounts, () => {
        historyDialog.close();
        selectDate(date, order.id);
      })));
    }
  } catch {
    list.innerHTML = '<p class="dialog-status" data-error>读取历史失败，请关闭后重试。</p>';
  }
}

function orderItem(order, index, amounts, select) {
  const item = document.createElement("button");
  item.type = "button";
  item.className = "history-item";
  const details = document.createElement("span");
  const label = document.createElement("strong");
  label.textContent = orderLabel(order, index);
  const identity = `司机 ${order.driver || "未填"} · 单号 ${order.orderNumber || "未填"} · 车牌 ${order.plate || "未填"}`;
  details.append(label, identity);
  const total = document.createElement("span");
  total.textContent = `¥${money.format(sumCents(amounts) / 100)}`;
  item.append(details, total);
  item.addEventListener("click", select);
  return item;
}

function showOrders() {
  const list = el("order-list");
  list.replaceChildren();
  orders.filter((order) => isListed(order) || order.id === orderId).forEach((order, index) => {
    const item = orderItem(order, index, visibleAmounts(order), () => {
      orderDialog.close();
      orderId = order.id;
      notice();
      renderDay();
    });
    if (order.id === orderId) item.setAttribute("aria-current", "true");
    list.append(item);
  });
  orderDialog.showModal();
}

function splitOrderText(text) {
  const clean = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const delimiter = clean.split("\n").find((line) => line.trim())?.includes("\t") ? "\t" : ",";
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;
  let closed = false;
  for (let i = 0; i < clean.length; i++) {
    const char = clean[i];
    if (quoted) {
      if (char === '"' && clean[i + 1] === '"') {
        value += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closed = true;
      } else {
        value += char;
      }
    } else if (char === delimiter || char === "\n") {
      row.push(value.trim());
      value = "";
      closed = false;
      if (char === "\n") {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else if (closed) {
      if (!/\s/.test(char)) throw new Error("引号后的列格式有误，请从 Excel 重新复制。");
    } else if (char === '"' && !value.trim()) {
      value = "";
      quoted = true;
    } else {
      value += char;
    }
  }
  if (quoted) throw new Error("有一列的引号未闭合，请从 Excel 重新复制。");
  row.push(value.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function resetPreview() {
  previewVersion++;
  importRows = [];
  setMessage(el("paste-status"), "");
  el("paste-preview").replaceChildren();
  el("paste-preview").hidden = el("apply-paste").hidden = true;
}

function parseImportRows(text) {
  const rows = splitOrderText(text);
  if (!rows.length) throw new Error("请先粘贴要导入的订单。");
  const headers = ["司机姓名", "订单编号", "车牌号"];
  const first = rows[0];
  const distractors = ["客户订单号", "客户订单编号", "提空订单号", "订舱号"];
  const hasHeader = first.some((cell) => headers.includes(cell) || distractors.includes(cell));
  const columns = hasHeader ? headers.map((header) => first.indexOf(header)) : [0, 1, 2];
  const systemNumber = /^TC[A-Z0-9][A-Z0-9_-]*$/;
  if (hasHeader && (columns[1] === -1 || headers.some((header) => first.filter((cell) => cell === header).length > 1))) {
    throw new Error("请保留唯一的「订单编号」表头，客户订单号、提空订单号和订舱号无法导入。");
  }
  if (!hasHeader && (first.length !== 3 || !systemNumber.test(orderNumberKey(first[1])))) {
    throw new Error("无法识别表头。请保留「订单编号」表头，或按提示顺序粘贴无表头的三列。");
  }
  return rows.slice(Number(hasHeader)).map((row, index) => {
    const [driver, number, plate] = columns.map((column) => row[column] ?? "");
    const orderNumber = orderNumberKey(number);
    const sourceRow = index + (hasHeader ? 2 : 1);
    const order = { driver, orderNumber, plate };
    const invalid = (!hasHeader && row.length !== 3) || !systemNumber.test(orderNumber)
      || orderFields.some((field) => order[field].length > el(field).maxLength);
    return { order, sourceRow, invalid };
  });
}

el("paste-order").addEventListener("click", () => {
  if (importing) return;
  importDate = activeDate;
  el("paste-date").textContent = `导入到 ${displayDate(importDate)}`;
  el("order-text").value = "";
  resetPreview();
  pasteDialog.showModal();
});
el("order-text").addEventListener("input", resetPreview);
el("preview-paste").addEventListener("click", async () => {
  resetPreview();
  const version = previewVersion;
  try {
    const rows = parseImportRows(el("order-text").value);
    if (!rows.length) throw new Error("这段文字只有表头，请同时复制订单行。");
    const numbers = await ledgerStorage.existingNumbers();
    if (version !== previewVersion || !pasteDialog.open) return;
    const preview = el("paste-preview");
    for (const { order, sourceRow, invalid } of rows) {
      const item = document.createElement("li");
      if (invalid) item.textContent = `第 ${sourceRow} 行 · 跳过，请核对列和 TC 订单编号`;
      else if (numbers.has(order.orderNumber)) item.textContent = `${order.orderNumber} · 单号重复，将跳过`;
      else {
        numbers.add(order.orderNumber);
        importRows.push(order);
        item.textContent = `司机 ${order.driver || "未填"} · 单号 ${order.orderNumber} · 车牌 ${order.plate || "未填"}`;
      }
      preview.append(item);
    }
    preview.hidden = false;
    setMessage(el("paste-status"), `可导入 ${importRows.length} 单，跳过 ${rows.length - importRows.length} 行。`);
    el("apply-paste").hidden = !importRows.length;
  } catch (error) {
    if (version === previewVersion) setMessage(el("paste-status"), error.message || "预览失败，请重试。", true);
  }
});
el("apply-paste").addEventListener("click", async () => {
  if (importing || !importRows.length) return;
  importing = true;
  const date = importDate;
  const entries = importRows;
  const skipped = el("paste-preview").children.length - entries.length;
  const controls = [el("order-text"), el("preview-paste"), el("apply-paste")];
  controls.forEach((control) => { control.disabled = true; });
  try {
    const added = await ledgerStorage.importOrders(date, entries);
    pasteDialog.close();
    if (date === activeDate && added.length) await selectDate(date, added[0]);
    notice(`${displayDate(date)}已导入 ${added.length} 单，跳过 ${skipped + entries.length - added.length} 行。`);
  } catch {
    const message = "订单导入失败，本批未保存，请重试。";
    if (pasteDialog.open) setMessage(el("paste-status"), message, true);
    else notice(message, true);
  } finally {
    importing = false;
    controls.forEach((control) => { control.disabled = false; });
  }
});
pasteDialog.addEventListener("close", () => {
  el("order-text").value = "";
  resetPreview();
});

async function exportExcel() {
  if (importing) {
    notice("订单正在导入，请完成后再导出。", true);
    return;
  }
  if (drafts.size || photoOperations.size) {
    const date = drafts.values().next().value?.order.date ?? photoOperations.values().next().value.date;
    notice(`${displayDate(date)}还有订单资料、金额或凭证未保存，请处理后再导出。`, true);
    return;
  }
  const button = el("export");
  exporting = button.disabled = true;
  button.lastElementChild.textContent = "导出中…";
  notice();
  try {
    const records = await ledgerStorage.records(true);
    const buffer = await createWorkbook(records, fees);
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
el("order-select").addEventListener("click", showOrders);
el("new-order").addEventListener("click", () => {
  if (isListed(activeOrder())) {
    orderId = newOrder();
    notice();
    renderDay();
  }
  el("driver").focus();
});
for (const field of orderFields) {
  el(field).setAttribute("aria-describedby", "order-error");
  el(field).addEventListener("input", (event) => {
    if (!event.isComposing) editField(field, el(field).value);
  });
  el(field).addEventListener("compositionend", () => editField(field, el(field).value));
}
el("export").addEventListener("click", exportExcel);
el("retry").addEventListener("click", () => {
  if (loadState === "failed") {
    selectDate(activeDate);
    return;
  }
  for (const [field, draft] of drafts.get(orderId)?.fields || []) {
    if (draft.state === "failed") {
      saveDraft(activeOrder(), field, draft);
      if (typeof field === "number") renderError(field, draft);
    }
  }
  renderOrderError();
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
  if (!drafts.size && !photoOperations.size && !importing) return;
  event.preventDefault();
  event.returnValue = true;
});

selectDate(localDate());
