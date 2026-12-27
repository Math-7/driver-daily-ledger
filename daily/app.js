"use strict";

const $ = id => document.getElementById(id);
const key = "daily-expenses.v1";
const categories = {
  餐饮: ["#e28a32","M4 3v5a4 4 0 0 0 8 0V3M8 3v18m11 0V3c-3 2-4 6-4 11h4"],
  交通: ["#4387ca","M4 15V7q0-4 4-4h8q4 0 4 4v8q0 3-3 3H7q-3 0-3-3ZM4 11h16M8 15h.1m7.9 0h.1M8 18l-2 3m10-3 2 3"],
  购物: ["#9472cd","M5 7h14l2 14H3L5 7Zm4 3V6a3 3 0 0 1 6 0v4"],
  住房: ["#138e75","M2 11 12 3l10 8M5 9v12h5v-7h4v7h5V9"],
  日用品: ["#2797a7","M8 3h9l2 2m-7-2v4m-3 0h6v4H9zm0 4-3 3v7h12v-7l-3-3"],
  通讯: ["#5470be","M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2ZM11 18h2"],
  医疗: ["#dc6760","M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z"],
  娱乐: ["#c16aa0","M9 17V6l11-3v11M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0m11-3a3 3 0 1 1-6 0 3 3 0 1 1 6 0"],
  人情: ["#cf7252","M3 8h18v5H3Zm2 5v8h14v-8M12 8v13M12 8C0 9 8-4 12 8c4-12 12 1 0 0"],
  其他: ["#728984","M5 12h1m5.5 0h1M18 12h1M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0"]
};
const pad = number => String(number).padStart(2,"0");
function today() {
  const d = new Date();
  return d.getFullYear() + "-" + pad(d.getMonth()+1) + "-" + pad(d.getDate());
}
const money = cents => Math.floor(cents/100).toLocaleString("en-US") + "." + pad(cents%100);
const sum = rows => rows.reduce((total,row) => total + row.cents,0);
const label = m => m.slice(0,4) + "年" + Number(m.slice(5)) + "月";
function element(tag, cls, text = "") {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}
function icon(name) {
  const [color,path] = categories[name];
  return `<svg viewBox="0 0 24 24" aria-hidden="true" style="--color:${color}"><path d="${path}"/></svg>`;
}

let month = today().slice(0,7), book = {}, snapshot, filter = "", editing, category;
let rows, ranking, total;

function load() {
  try {
    snapshot = localStorage.getItem(key);
    book = snapshot === null ? {} : JSON.parse(snapshot);
    if (!book || typeof book !== "object" || Array.isArray(book)) throw Error();
    for (const [m,list] of Object.entries(book)) {
      if (!/^\d{4}-(0[1-9]|1[012])$/.test(m) || !Array.isArray(list) ||
          !list.every(r => r.date.slice(0,7) === m && Object.hasOwn(categories,r.category) &&
            typeof r.note === "string" && Number.isSafeInteger(r.cents) && r.cents > 0) ||
          !Number.isSafeInteger(sum(list))) throw Error();
    }
  } catch {
    $("error").textContent = "无法读取账本。请检查浏览器存储权限或已存数据后刷新，原数据未改动。";
    $("month").disabled = true;
    return;
  }
  render();
}

function save(next, target, error) {
  try {
    if (localStorage.getItem(key) !== snapshot) {
      error.textContent = "账本已在其他页面更改。此次未保存，请刷新后重试。";
      return;
    }
    const raw = JSON.stringify(next);
    localStorage.setItem(key,raw);
    snapshot = raw;
  } catch {
    error.textContent = "未保存，请检查浏览器存储权限和剩余空间后重试。";
    return;
  }
  book = next;
  if ($("sheet").open) $("sheet").close();
  showMonth(target);
}

function showMonth(target) {
  month = target;
  filter = "";
  render();
  window.scrollTo(0,0);
}
function render() {
  rows = book[month] || [];
  total = sum(rows);
  $("monthText").textContent = label(month);
  $("count").textContent = "整月支出 · " + rows.length + " 笔";
  $("total").textContent = money(total);
  $("error").textContent = "";
  $("export").disabled = !rows.length;
  $("ledger").hidden = $("add").hidden = !rows.length;
  $("empty").hidden = !!rows.length;
  if (!rows.length) {
    openEntry();
    return;
  }
  ranking = Object.keys(categories).map(name => {
    const items = rows.filter(r => r.category === name);
    const cents = sum(items);
    return {name, cents, count: items.length, share: cents/total};
  }).filter(r => r.count).sort((a,b) => b.cents - a.cents);
  $("ranking").replaceChildren();
  for (const {name,cents,share} of ranking) {
    const button = element("button","rank");
    button.style.setProperty("--color",categories[name][0]);
    const percent = share*100;
    const display = percent < .1 ? "<0.1" : parseFloat(percent.toFixed(1));
    button.innerHTML = `<span class="icon">${icon(name)}</span>${name}
      <span class="track"><i style="width:${percent}%"></i></span>
      <b>¥${money(cents)}</b><small>${display}%</small>`;
    button.onclick = () => {
      filter = name;
      renderDays();
      $("details").scrollIntoView();
    };
    $("ranking").append(button);
  }
  renderDays();
}

function renderDays() {
  ranking.forEach(({name},i) => $("ranking").children[i].setAttribute("aria-pressed",filter === name));
  const items = rows.filter(r => !filter || r.category === filter).reverse();
  $("title").textContent = (filter || "支出") + "明细";
  $("hint").hidden = !!filter;
  $("clear").hidden = !filter;
  $("subtotal").textContent = filter ? "筛选合计 ¥" + money(sum(items)) + " · " + items.length + " 笔" : "";
  $("days").replaceChildren();
  const groups = new Map();
  for (const item of items.sort((a,b) => b.date.localeCompare(a.date))) {
    if (!groups.has(item.date)) groups.set(item.date,[]);
    groups.get(item.date).push(item);
  }
  for (const [date,list] of groups) {
    const day = element("div","day");
    const header = element("div","row");
    const weekday = "日一二三四五六"[new Date(date+"T12:00:00").getDay()];
    header.append(date.slice(5,7) + "月" + date.slice(8) + "日  周" + weekday,
      element("span","",(filter ? "分类" : "当天") + " ¥" + money(sum(list))));
    day.append(header);
    for (const item of list) {
      const button = element("button","item");
      const badge = element("div","icon");
      badge.style.setProperty("--color",categories[item.category][0]);
      badge.innerHTML = icon(item.category);
      const detail = element("span","",item.category);
      if (item.note) detail.append(element("small","",item.note));
      button.append(badge,detail,element("b","","¥"+money(item.cents)));
      button.onclick = () => openEntry(item);
      day.append(button);
    }
    $("days").append(day);
  }
}
$("clear").onclick = () => {
  filter = "";
  renderDays();
  $("details").scrollIntoView();
};

function selectCategory(name) {
  category = name;
  for (const button of $("categories").children) button.setAttribute("aria-pressed",button.textContent === name);
}
for (const name of Object.keys(categories)) {
  const button = element("button","");
  button.type = "button";
  button.innerHTML = icon(name) + name;
  button.onclick = () => selectCategory(name);
  $("categories").append(button);
}

function openEntry(item) {
  editing = item;
  $("problem").textContent = "";
  $("editTitle").textContent = item ? "编辑支出" : "记一笔";
  $("save").textContent = item ? "保存修改" : "保存这笔";
  $("remove").hidden = !item;
  $("amount").value = item ? money(item.cents).replaceAll(",","") : "";
  $("note").value = item?.note || "";
  const local = today();
  $("date").value = item?.date || (local.startsWith(month) ? local : month+"-01");
  selectCategory(item?.category || filter || "餐饮");
  $("entry").querySelector(".close").hidden = !rows.length;
  $(rows.length ? "sheet" : "empty").append($("entry"));
  if (rows.length) {
    $("sheet").showModal();
    $("amount").focus();
    $("amount").select();
  }
}
$("add").onclick = () => openEntry();
$("entry").onsubmit = event => {
  event.preventDefault();
  if (rows.length && !$("sheet").open) return;
  const value = $("amount").value.trim();
  const [whole, fraction = ""] = value.split(".");
  const cents = Number(whole)*100 + Number(fraction.padEnd(2,"0"));
  if (!/^\d+(\.\d{1,2})?$/.test(value) || !Number.isSafeInteger(cents) || cents <= 0) {
    $("problem").textContent = "请输入大于 0 的有效金额，最多两位小数。";
    $("amount").focus();
    return;
  }
  const date = $("date").value;
  const target = date.slice(0,7);
  const next = {...book, [month]: rows.filter(r => r !== editing)};
  next[target] = [...(next[target] || []), {date,category,cents,note:$("note").value.trim()}];
  if (!Number.isSafeInteger(sum(next[target]))) {
    $("problem").textContent = "本月合计过大，请核对金额。";
    return;
  }
  save(next,target,$("problem"));
};
$("remove").onclick = () => {
  if (editing && confirm(`确定删除 ${editing.date} 的${editing.category}支出 ¥${money(editing.cents)} 吗？`)) {
    save({...book,[month]:rows.filter(r => r !== editing)},month,$("problem"));
  }
};
for (const button of document.querySelectorAll(".close")) button.onclick = () => button.closest("dialog").close();

function pickYear(year) {
  $("year").textContent = year + "年";
  $("prev").disabled = year <= 1000;
  $("next").disabled = year >= 9999;
  $("prev").onclick = () => pickYear(year-1);
  $("next").onclick = () => pickYear(year+1);
  $("months").replaceChildren();
  for (let i=1; i<=12; i++) {
    const target = year+"-"+pad(i);
    const button = element("button",book[target]?.length ? "has-data" : "",i+"月");
    button.setAttribute("aria-pressed",target === month);
    button.onclick = () => {
      $("picker").close();
      if (month !== target) showMonth(target);
    };
    $("months").append(button);
  }
}
$("month").onclick = () => {
  pickYear(Number(month.slice(0,4)));
  $("picker").showModal();
};
$("now").onclick = () => {
  $("picker").close();
  showMonth(today().slice(0,7));
};
load();
