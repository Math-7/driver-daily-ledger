"use strict";

const ledgerStorage = (() => {
  let connection;

  function open() {
    if (connection) return connection;
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open("driver-daily-ledger", 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore("days", { keyPath: "date" });
        db.createObjectStore("photos", { keyPath: "id", autoIncrement: true }).createIndex("date", "date");
      };
      request.onblocked = () => reject(new Error("数据库正在其他页面中使用"));
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          connection = null;
        };
        resolve(db);
      };
    }).catch((error) => {
      connection = null;
      throw error;
    });
    return connection;
  }

  async function transact(names, mode, run) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(names, mode);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error("存储操作未完成"));
      try {
        run(tx);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  }

  async function day(date) {
    let amounts;
    let photos;
    await transact(["days", "photos"], "readonly", (tx) => {
      const record = tx.objectStore("days").get(date);
      const images = tx.objectStore("photos").index("date").getAll(date);
      record.onsuccess = () => { amounts = record.result?.amounts || []; };
      images.onsuccess = () => { photos = images.result; };
    });
    return { amounts, photos };
  }

  function saveAmount(date, fee, cents) {
    return transact("days", "readwrite", (tx) => {
      const store = tx.objectStore("days");
      const request = store.get(date);
      request.onsuccess = () => {
        const amounts = request.result?.amounts || [];
        amounts[fee] = cents;
        if (amounts.some((amount) => Number.isInteger(amount))) {
          store.put({ date, amounts });
        } else {
          store.delete(date);
        }
      };
    });
  }

  function addPhotos(photos) {
    const saved = [];
    return transact("photos", "readwrite", (tx) => {
      const store = tx.objectStore("photos");
      for (const photo of photos) {
        const request = store.add(photo);
        request.onsuccess = () => saved.push({ ...photo, id: request.result });
      }
    }).then(() => saved);
  }

  function deletePhoto(id) {
    return transact("photos", "readwrite", (tx) => tx.objectStore("photos").delete(id));
  }

  async function records(includePhotos) {
    let days;
    let photos = [];
    await transact(["days", "photos"], "readonly", (tx) => {
      const amounts = tx.objectStore("days").getAll();
      const images = tx.objectStore("photos");
      amounts.onsuccess = () => { days = amounts.result; };
      if (includePhotos) {
        const request = images.getAll();
        request.onsuccess = () => { photos = request.result; };
      } else {
        const request = images.index("date").openKeyCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          photos.push({ date: cursor.key });
          cursor.continue();
        };
      }
    });
    const byDate = new Map(days.map((record) => [record.date, { ...record, photos: [] }]));
    for (const photo of photos) {
      if (!byDate.has(photo.date)) byDate.set(photo.date, { date: photo.date, amounts: [], photos: [] });
      byDate.get(photo.date).photos.push(photo);
    }
    return [...byDate.values()];
  }

  return { day, saveAmount, addPhotos, deletePhoto, records };
})();
