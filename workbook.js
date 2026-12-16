"use strict";

async function createWorkbook(days, feeNames) {
  const book = new ExcelJS.Workbook();
  const ledger = book.addWorksheet("每日账目", { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
  ledger.columns = [
    { header: "日期", width: 14 },
    ...feeNames.map((header) => ({ header, width: 16 })),
    { header: "合计（元）", width: 16 },
  ];
  ledger.getColumn(1).numFmt = "yyyy-mm-dd";
  for (let col = 2; col <= feeNames.length + 2; col++) ledger.getColumn(col).numFmt = "0.00";

  const receipts = book.addWorksheet("凭证照片", { views: [{ state: "frozen", ySplit: 1 }] });
  receipts.columns = [{ header: "日期", width: 14 }, { header: "费用项目", width: 20 }, { header: "凭证照片", width: 44 }];
  receipts.getColumn(1).numFmt = "yyyy-mm-dd";

  for (const sorted of days.sort((a, b) => a.date.localeCompare(b.date))) {
    const date = new Date(`${sorted.date}T00:00:00Z`);
    const values = feeNames.map((_, fee) => sorted.amounts[fee] == null ? null : sorted.amounts[fee] / 100);
    const row = ledger.addRow([date, ...values]);
    const first = row.getCell(2).address;
    const last = row.getCell(feeNames.length + 1).address;
    row.getCell(feeNames.length + 2).value = { formula: `ROUND(SUM(${first}:${last}),2)`, result: sumCents(sorted.amounts) / 100 };
    sorted.photos.sort((a, b) => a.fee - b.fee || a.id - b.id);
    for (const photo of sorted.photos) {
      const receiptRow = receipts.addRow([date, feeNames[photo.fee]]);
      const scale = Math.min(282 / photo.width, 185 / photo.height, 1);
      const width = Math.max(1, Math.round(photo.width * scale));
      const height = Math.max(1, Math.round(photo.height * scale));
      const imageId = book.addImage({ buffer: await photo.blob.arrayBuffer(), extension: "jpeg" });
      receiptRow.height = 12 + height * .75;
      receiptRow.alignment = { vertical: "middle" };
      receipts.addImage(imageId, { tl: { col: 2.02, row: receiptRow.number - 1 + .04 }, ext: { width, height } });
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
