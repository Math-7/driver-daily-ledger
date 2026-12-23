"use strict";

const $ = id => document.getElementById(id);
const prefix = "meal-reimbursement.v1.";
const labels = ["早餐", "午餐", "晚餐"];
const pad = n => String(n).padStart(2, "0");
const key = (year, month) => year + "-" + pad(month);
const monthLabel = month => month.slice(0,4) + "年" + Number(month.slice(5)) + "月";
const money = cents => (cents / 100).toFixed(2);
const sum = values => values.reduce((a, b) => a + (b ?? 0), 0);
let month, record, snapshot, unsaved = false;

function currentMonth() {
  const date = new Date();
  return key(date.getFullYear(), date.getMonth() + 1);
}

function message(text = "") {
  $("error").textContent = text;
  $("error").hidden = !text;
}

function save() {
  try {
    if (localStorage.getItem(prefix + month) !== snapshot) {
      throw new Error("conflict");
    }
    const next = JSON.stringify(record);
    localStorage.setItem(prefix + month, next);
    snapshot = next;
    unsaved = false;
    $("status").textContent = "✓ 已保存到本机";
    message();
    checkAmounts();
  } catch (error) {
    unsaved = true;
    $("status").textContent = "未保存";
    message(error.message === "conflict" ? "其他页面已修改本月。请先导出备份，再刷新核对。" :
      "保存失败，请勿刷新。请检查浏览器存储权限和空间，或先导出备份。");
  }
  return !unsaved;
}

function canLeave() {
  const bad = document.querySelector('[aria-invalid="true"]');
  if (bad) {
    bad.focus();
    return false;
  }
  return !unsaved || save();
}

function checkAmounts() {
  const bad = document.querySelector('[aria-invalid="true"]');
  if (bad && !unsaved) {
    $("status").textContent = "金额未保存";
    message(bad.getAttribute("aria-label") + "请填 0 至 9999.99，最多两位小数，或留空。");
  }
}

function loadMonth(next, create = false) {
  if (!canLeave()) return;
  $("picker").close();
  const [year, number] = next.split("-").map(Number);
  const count = new Date(year, number, 0).getDate();
  let raw, data;
  try {
    raw = localStorage.getItem(prefix + next);
    data = raw === null ? {
      person: "",
      days: Array.from({length: count}, () => ({amounts:[null,null,null], note:""}))
    } : JSON.parse(raw);
    if (typeof data.person !== "string" || data.days.length !== count ||
        !data.days.every(d => typeof d.note === "string" && d.amounts.length === 3 &&
          d.amounts.every(n => n === null || (Number.isSafeInteger(n) && n >= 0 && n <= 999999)))) {
      throw new Error();
    }
  } catch {
    message(monthLabel(next) + "读取失败，请检查浏览器存储。原记录未改动。");
    return;
  }
  month = next;
  record = data;
  snapshot = raw;
  message();
  $("month").textContent = monthLabel(month);
  $("person").value = record.person;
  $("person").disabled = $("export").disabled = false;
  $("status").textContent = raw === null ? "填写后自动保存" :
    create ? "已打开已有记录" : "✓ 已保存到本机";
  $("days").replaceChildren();
  record.days.forEach((day, i) => renderDay(day, i, year, number));
  updateTotals();
  $("grid").scrollTop = 0;
  centerToday();
  if (create && raw === null) save();
}

function centerToday() {
  const row = document.querySelector(".current");
  if (row) {
    const header = document.querySelector("thead").offsetHeight;
    const above = Math.floor(($("grid").clientHeight - header) / (2 * row.offsetHeight));
    $("grid").scrollTop = row.offsetTop - header - above * row.offsetHeight;
  }
}

function cents(value) {
  if (!value) return null;
  if (!/^(?:\d{1,4}(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return NaN;
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function updateTotals() {
  $("total").textContent = money(sum(record.days.map(d => sum(d.amounts))));
}

function renderDay(day, i, year, number) {
  const date = i + 1;
  const row = $("days").insertRow();
  const today = month === currentMonth() && date === new Date().getDate();
  if (today) row.className = "current";
  const weekday = "日一二三四五六"[new Date(year, number - 1, date).getDay()];
  const title = document.createElement("th");
  const toggle = document.createElement("button");
  toggle.innerHTML = pad(date) + "<small>" + (today ? "今" : weekday) + "</small>";
  toggle.setAttribute("aria-label", date + "日备注");
  title.append(toggle);
  row.append(title);

  const noteRow = $("days").insertRow();
  noteRow.className = "note";
  noteRow.hidden = !day.note;
  const cell = noteRow.insertCell();
  cell.colSpan = 5;
  const note = document.createElement("input");
  note.maxLength = 16;
  note.placeholder = date + "日备注（选填）";
  note.setAttribute("aria-label", note.placeholder);
  note.value = day.note;
  note.oninput = () => { day.note = note.value; save(); };
  cell.append(note);
  toggle.onclick = () => {
    noteRow.hidden = !noteRow.hidden;
    if (!noteRow.hidden) note.focus();
  };

  const total = document.createElement("td");
  function updateDay() {
    const empty = day.amounts.every(n => n === null);
    total.textContent = empty ? "—" : money(sum(day.amounts));
    total.className = empty ? "empty" : total.textContent.length > 6 ? "long" : "";
  }
  labels.forEach((label, j) => {
    const input = document.createElement("input");
    input.inputMode = "decimal";
    input.autocomplete = "off";
    input.placeholder = "·";
    input.setAttribute("aria-label", date + "日" + label);
    function format() {
      if (input.getAttribute("aria-invalid") === "true") return;
      input.value = day.amounts[j] === null ? "" : money(day.amounts[j]);
      input.classList.toggle("long", input.value.length >= 6);
    }
    input.onblur = format;
    input.onfocus = () => input.select();
    input.oninput = () => {
      const n = cents(input.value.replace(/[，。,]/g, "."));
      input.setAttribute("aria-invalid", String(Number.isNaN(n)));
      if (!Number.isNaN(n)) {
        day.amounts[j] = n;
        updateDay();
        updateTotals();
        save();
      } else checkAmounts();
    };
    format();
    row.insertCell().append(input);
  });
  row.append(total);
  updateDay();
}

for (let i = 1; i <= 12; i++) $("number").add(new Option(i, i));

function showPicker(create) {
  if (!canLeave()) return;
  const [year, number] = (month || currentMonth()).split("-").map(Number);
  $("year").value = year + (create && number === 12 ? 1 : 0);
  $("number").value = create ? number % 12 + 1 : number;
  $("heading").textContent = create ? "新建月份" : "切换月份";
  $("open").textContent = create ? "新建或打开已有月份" : "打开月份";
  $("choose").onsubmit = event => {
    event.preventDefault();
    loadMonth(key(Number($("year").value), $("number").value), create);
  };
  $("saved").replaceChildren();
  try {
    const keys = Object.keys(localStorage).filter(k => k.startsWith(prefix)).sort().reverse();
    for (const k of keys) {
      const saved = k.slice(prefix.length);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(saved)) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = monthLabel(saved);
      button.onclick = () => loadMonth(saved);
      $("saved").append(button);
    }
    $("picker").showModal();
  } catch {
    message("无法读取月份，请允许浏览器使用本地存储。");
  }
}

$("create").onclick = () => showPicker(true);
$("switch").onclick = () => showPicker(false);
$("close").onclick = () => $("picker").close();
$("person").oninput = () => { record.person = $("person").value; save(); };
$("today").onclick = () => month === currentMonth() ? centerToday() : loadMonth(currentMonth());
$("export").onclick = async () => {
  if (document.querySelector('[aria-invalid="true"]')) return canLeave();
  $("export").disabled = true;
  try {
    await exportMonth(month, record);
  } catch {
    message("导出失败，请检查网络并用浏览器重新打开。");
  } finally {
    $("export").disabled = false;
  }
};

loadMonth(currentMonth());
