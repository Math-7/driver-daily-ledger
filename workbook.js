"use strict";

async function createWorkbook(orders, feeNames) {
  const book = new ExcelJS.Workbook();
  const ledger = book.addWorksheet("订单账目", { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
  const orderColumns = [
    { header: "日期", width: 14 }, { header: "司机姓名", width: 16 },
    { header: "订单号", width: 22 }, { header: "车牌号（车头）", width: 18 },
    { header: "记账记录 ID", width: 44 },
  ];
  const firstFee = orderColumns.length + 1;
  const totalColumn = firstFee + feeNames.length;
  ledger.columns = [
    ...orderColumns,
    ...feeNames.map((header) => ({ header, width: 16 })),
    { header: "合计（元）", width: 16 },
  ];
  ledger.getColumn(1).numFmt = "yyyy-mm-dd";
  for (let col = firstFee; col <= totalColumn; col++) ledger.getColumn(col).numFmt = "0.00";

  const receipts = book.addWorksheet("凭证照片", { views: [{ state: "frozen", ySplit: 1 }] });
  receipts.columns = [...orderColumns, { header: "费用项目", width: 20 }, { header: "凭证照片", width: 44 }];
  receipts.getColumn(1).numFmt = "yyyy-mm-dd";

  for (const order of orders) {
    const date = new Date(`${order.date}T00:00:00Z`);
    const identity = [date, order.driver || null, order.orderNumber || null, order.plate || null, order.id];
    const values = feeNames.map((_, fee) => order.amounts[fee] == null ? null : order.amounts[fee] / 100);
    const row = ledger.addRow([...identity, ...values]);
    const first = row.getCell(firstFee).address;
    const last = row.getCell(totalColumn - 1).address;
    row.getCell(totalColumn).value = { formula: `ROUND(SUM(${first}:${last}),2)`, result: sumCents(order.amounts) / 100 };
    order.photos.sort((a, b) => a.fee - b.fee || a.id - b.id);
    for (const photo of order.photos) {
      const receiptRow = receipts.addRow([...identity, feeNames[photo.fee]]);
      const scale = Math.min(282 / photo.width, 185 / photo.height, 1);
      const width = Math.max(1, Math.round(photo.width * scale));
      const height = Math.max(1, Math.round(photo.height * scale));
      const imageId = book.addImage({ buffer: await photo.blob.arrayBuffer(), extension: "jpeg" });
      receiptRow.height = 12 + height * .75;
      receiptRow.alignment = { vertical: "middle" };
      receipts.addImage(imageId, { tl: { col: orderColumns.length + 1.02, row: receiptRow.number - 1 + .04 }, ext: { width, height } });
    }
  }

  for (const sheet of [ledger, receipts]) {
    const header = sheet.getRow(1);
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF204739" } };
    header.height = 22;
    header.alignment = { vertical: "middle" };
  }
  return book.xlsx.writeBuffer();
}
