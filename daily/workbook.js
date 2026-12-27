"use strict";

$("export").onclick = async () => {
  const button = $("export");
  button.disabled = true;
  const filename = "日常开销-" + month + ".xlsx";
  try {
    const workbook = new ExcelJS.Workbook();
    function sheet(name,headers,widths,amountColumn) {
      const page = workbook.addWorksheet(name,{views:[{state:"frozen",ySplit:1}]});
      page.columns = headers.map((header,i) => ({header,width:widths[i]}));
      page.getColumn(amountColumn).numFmt = '"¥"#,##0.00';
      page.getRow(1).eachCell(cell => {
        cell.font = {bold:true,color:{argb:"FFFFFFFF"}};
        cell.fill = {type:"pattern",pattern:"solid",fgColor:{argb:"FF09685B"}};
      });
      page.getRow(1).height = 24;
      return page;
    }
    const detail = sheet("支出明细",["日期","分类","金额（元）","备注"],[16,14,20,44],3);
    detail.getColumn(4).alignment = {wrapText:true};
    for (const row of [...rows].sort((a,b) => a.date.localeCompare(b.date))) {
      detail.addRow([row.date,row.category,row.cents/100,row.note]);
    }
    const summary = sheet("分类汇总",[label(month)+" 分类","笔数","金额（元）","占比"],[23,12,20,14],3);
    summary.getColumn(4).numFmt = "0.0%";
    for (const item of ranking) summary.addRow([item.name,item.count,item.cents/100,item.share]);
    for (const page of [detail,summary]) {
      const last = page.addRow(["整月合计",page === summary ? rows.length : rows.length + " 笔",total/100,page === summary ? 1 : ""]);
      last.font = {bold:true};
    }
    const file = new Blob([await workbook.xlsx.writeBuffer()],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href),60000);
  } catch {
    $("error").textContent = "导出失败，请刷新后用系统浏览器重试。";
  } finally {
    button.disabled = !rows.length;
  }
};
