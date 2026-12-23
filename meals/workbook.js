"use strict";

async function exportMonth(month, record) {
  const [year, number] = month.split("-").map(Number);
  const book = new ExcelJS.Workbook();
  book.calcProperties.fullCalcOnLoad = true;
  const last = 7 + record.days.length;
  const sheet = book.addWorksheet(monthLabel(month), {
    views: [{showGridLines:false}],
    pageSetup: {
      paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 1,
      horizontalCentered: true, printArea: "B2:G" + (last + 3),
      margins: {left:0.3, right:0.3, top:0.4, bottom:0.4, header:0.15, footer:0.15}
    }
  });
  sheet.columns = [2,15,12,12,12,19,16].map(width => ({width}));
  const navy = "FF133952", teal = "FF095D5B", blue = "FF114C91", yellow = "FFFFF6DA";
  const rule = {style:"thin", color:{argb:"FFA3BCBF"}};
  function put(address, value, bg, color = navy, bold = false, size = 10) {
    const cell = sheet.getCell(address);
    cell.value = value;
    cell.font = {name:"Microsoft YaHei", size, bold, color:{argb:color}};
    cell.alignment = {horizontal:"center", vertical:"middle", shrinkToFit:true};
    if (bg) cell.fill = {type:"pattern", pattern:"solid", fgColor:{argb:bg}};
    return cell;
  }
  function amount(address, value, bg, color, bold) {
    const cell = put(address, value, bg, color, bold);
    cell.numFmt = "#,##0.00";
    return cell;
  }
  const total = sum(record.days.map(d => sum(d.amounts))) / 100;
  sheet.mergeCells("B2:E2");
  put("B2","跟车餐补报销单",null,navy,true,15).alignment = {horizontal:"left", vertical:"middle"};
  put("F2","本月合计（元）",null,teal,true);
  amount("G2",{formula:"G" + (last+1), result:total},null,teal,true);
  sheet.getRow(2).height = 28;
  for (const col of "BCDEFG") sheet.getCell(col+"2").border = {bottom:rule};
  put("B3",monthLabel(month),null,teal,true);
  sheet.getRow(4).height = sheet.getRow(6).height = 5;
  sheet.getRow(5).height = 22;
  ["年份",year,"月份",number,"报销人",record.person || null].forEach((v,i) =>
    put("BCDEFG"[i]+"5",v,i%2 ? yellow : null,i%2 ? blue : navy,!(i%2)));
  sheet.getRow(7).height = 22;
  ["日期",...labels,"备注（选填）","当日合计"].forEach((v,i) =>
    put("BCDEFG"[i]+"7",v,"FFF2F2F2",navy,true).border = {bottom:rule});

  record.days.forEach(({amounts,note},i) => {
    const r = i + 8;
    sheet.getRow(r).height = note.length > 8 ? 30 : 17;
    put("B"+r,new Date(Date.UTC(year,number-1,i+1)),"FFF2F6F9").numFmt = 'mm"月"dd"日"';
    amounts.forEach((n,j) => amount("CDE"[j]+r,n === null ? null : n/100,yellow,blue));
    put("F"+r,note || null,"FFFFFBEC",blue).alignment = {wrapText:true, horizontal:"center", vertical:"middle"};
    const range = "C"+r+":E"+r;
    amount("G"+r,{
      formula:'IF(COUNT('+range+')=0,"",ROUND(SUM('+range+'),2))',
      result:amounts.every(n => n === null) ? "" : sum(amounts)/100
    },"FFE5F4F0",teal,true);
    for (const col of "BCDEFG") sheet.getCell(col+r).border = {bottom:{...rule,style:"hair"}};
  });

  const t = last + 1;
  const fill = "FFCFE9E5";
  sheet.getRow(t).height = 22;
  put("B"+t,"本月合计",fill,teal,true);
  put("F"+t,null,fill);
  [..."CDEG"].forEach((col,i) => {
    amount(col+t,{
      formula:"ROUND(SUM("+col+"8:"+col+last+"),2)",
      result:i === 3 ? total : sum(record.days.map(d => d.amounts[i]))/100
    },fill,teal,true);
  });
  sheet.getRow(t+1).height = 9;
  sheet.getRow(t+2).height = 26;
  ["报销人签字","审核人","报销日期"].forEach((v,i) => {
    put("BDF"[i]+(t+2),v,null,"FF476071");
    sheet.getCell("CEG"[i]+(t+2)).border = {bottom:rule};
  });

  const bytes = await book.xlsx.writeBuffer();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([bytes], {
    type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  }));
  link.download = "跟车餐补报销单-" + month + ".xlsx";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
