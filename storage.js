"use strict";

const orderFields = ["driver", "orderNumber", "plate"];

function hasOrderData(order) {
  return orderFields.some((field) => order[field]) || order.amounts.some(Number.isInteger) || Boolean(order.photos?.length);
}

function compareOrders(a, b) {
  return a.date.localeCompare(b.date) || a.createdAt - b.createdAt || a.id.localeCompare(b.id);
}

function orderNumberKey(value) {
  return value.trim().normalize("NFKC").toUpperCase();
}

const ledgerStorage = (() => {
  let connection;

  function upgrade(request, oldVersion) {
    const db = request.result;
    const orders = db.createObjectStore("orders", { keyPath: "id" });
    orders.createIndex("date", "date");
    orders.createIndex("numberKey", "numberKey", { unique: true });
    const photos = oldVersion === 0
      ? db.createObjectStore("photos", { keyPath: "id", autoIncrement: true })
      : request.transaction.objectStore("photos");
    photos.createIndex("orderId", "orderId");
    if (oldVersion === 0) {
      photos.createIndex("date", "date");
      return;
    }

    // The versionchange transaction commits both stores together, or leaves version 1 intact.
    const legacyOrder = (date, amounts = []) => ({ id: `legacy:${date}`, date, createdAt: 0, amounts, legacy: true });
    const days = request.transaction.objectStore("days").openCursor();
    days.onsuccess = () => {
      const cursor = days.result;
      if (cursor) {
        orders.add(legacyOrder(cursor.value.date, cursor.value.amounts));
        cursor.continue();
        return;
      }
      db.deleteObjectStore("days");
      const images = photos.openCursor();
      images.onsuccess = () => {
        const image = images.result;
        if (!image) return;
        const photo = image.value;
        const order = legacyOrder(photo.date);
        const existing = orders.getKey(order.id);
        existing.onsuccess = () => {
          if (existing.result === undefined) orders.add(order);
          image.update({ ...photo, orderId: order.id });
          image.continue();
        };
      };
    };
  }

  function open() {
    if (connection) return connection;
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open("driver-daily-ledger", 2);
      let blocked = false;
      request.onupgradeneeded = (event) => upgrade(request, event.oldVersion);
      request.onblocked = () => {
        blocked = true;
        reject(new Error("请关闭其他跟车记账页面，再重试。"));
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        if (blocked) {
          db.close();
          return;
        }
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
    let orders;
    let photos;
    await transact(["orders", "photos"], "readonly", (tx) => {
      const records = tx.objectStore("orders").index("date").getAll(date);
      const images = tx.objectStore("photos").index("date").getAll(date);
      records.onsuccess = () => { orders = records.result; };
      images.onsuccess = () => { photos = images.result; };
    });
    return { orders, photos };
  }

  async function saveField(identity, field, value) {
    let saved;
    await transact("orders", "readwrite", (tx) => {
      const store = tx.objectStore("orders");
      const request = store.get(identity.id);
      request.onsuccess = () => {
        saved = request.result ?? { ...identity, amounts: [] };
        if (typeof field === "number") {
          saved.amounts[field] = value;
        } else {
          saved[field] = value;
          if (field === "orderNumber") {
            if (value) saved.numberKey = orderNumberKey(value);
            else delete saved.numberKey;
          }
        }
        store.put(saved);
      };
    });
    return saved;
  }

  async function existingNumbers() {
    const numbers = new Set();
    await transact("orders", "readonly", (tx) => {
      const keys = tx.objectStore("orders").index("numberKey").openKeyCursor();
      keys.onsuccess = () => {
        const cursor = keys.result;
        if (!cursor) return;
        numbers.add(cursor.key);
        cursor.continue();
      };
    });
    return numbers;
  }

  async function importOrders(date, rows) {
    const added = [];
    await transact("orders", "readwrite", (tx) => {
      const orders = tx.objectStore("orders");
      const sameDay = orders.index("date").getAll(date);
      sameDay.onsuccess = () => {
        let createdAt = sameDay.result.reduce((latest, order) => Math.max(latest, order.createdAt + 1), Date.now());
        const numbers = orders.index("numberKey");
        // Each next lookup runs after the previous insert, including repeated keys in this batch.
        function insert(index) {
          if (index === rows.length) return;
          const item = rows[index];
          const numberKey = orderNumberKey(item.orderNumber);
          const exists = numbers.getKey(numberKey);
          exists.onsuccess = () => {
            if (exists.result === undefined) {
              const id = `order:${crypto.randomUUID()}`;
              orders.add({ ...item, id, numberKey, date, createdAt: createdAt++, amounts: [] });
              added.push(id);
            }
            insert(index + 1);
          };
        }
        insert(0);
      };
    });
    return added;
  }

  async function addPhotos(identity, photos) {
    const saved = [];
    let order;
    await transact(["orders", "photos"], "readwrite", (tx) => {
      const orders = tx.objectStore("orders");
      const existing = orders.get(identity.id);
      existing.onsuccess = () => {
        order = existing.result ?? { ...identity, amounts: [] };
        if (!existing.result) orders.add(order);
      };
      const store = tx.objectStore("photos");
      for (const photo of photos) {
        const request = store.add(photo);
        request.onsuccess = () => saved.push({ ...photo, id: request.result });
      }
    });
    return { order, photos: saved };
  }

  function deletePhoto(id) {
    return transact("photos", "readwrite", (tx) => tx.objectStore("photos").delete(id));
  }

  async function records(includePhotos) {
    let orders;
    let photos = [];
    await transact(["orders", "photos"], "readonly", (tx) => {
      const records = tx.objectStore("orders").getAll();
      const images = tx.objectStore("photos");
      records.onsuccess = () => { orders = records.result; };
      if (includePhotos) {
        const request = images.getAll();
        request.onsuccess = () => { photos = request.result; };
      } else {
        const request = images.index("orderId").openKeyCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          photos.push({ orderId: cursor.key });
          cursor.continue();
        };
      }
    });
    const byOrder = new Map(orders.map((order) => [order.id, { ...order, photos: [] }]));
    for (const photo of photos) {
      byOrder.get(photo.orderId)?.photos.push(photo);
    }
    return [...byOrder.values()].filter(hasOrderData).sort(compareOrders);
  }

  return { day, saveField, existingNumbers, importOrders, addPhotos, deletePhoto, records };
})();
