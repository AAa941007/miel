/*
 * miel-db.js：IndexedDB 資料層（不含畫面程式）
 *
 * 資料庫：miel-db（版本 2）
 *   users  ：會員資料表，以 account 為主鍵
 *            除了 account / name / password 之外，還有：
 *              cart       目前購物車
 *              purchased       曾購買的食物名稱（name 陣列，由訂單自動同步）
 *              purchasedItems  每個品項的累計數量與金額 [{ name, qty, amount }]
 *              orderCount / totalQty / totalAmount  訂單數、總件數、總消費金額
 *            訪客購物車使用 account = "guest" 的一筆紀錄
 *   orders ：訂單資料表，以 id 為主鍵，owner 索引對應會員帳號
 *            訂單會一直保留，直到會員自己刪除訂單或刪除帳號
 */
(function (global) {
  var DB_NAME = 'miel-db';
  var DB_VERSION = 2;
  var GUEST = 'guest';
  var LEGACY_KEY = 'miel_users_v3';   // 舊版 localStorage 會員資料，首次開啟時匯入
  var dbPromise = null;

  // ---------- 開啟資料庫 ----------
  function openDB() {
    if (dbPromise) return dbPromise;

    dbPromise = new Promise(function (resolve, reject) {
      var req = global.indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = function (e) {
        var db = e.target.result;

        // 版本 1 的 cart 資料表已併入 users，直接移除
        if (db.objectStoreNames.contains('cart')) {
          db.deleteObjectStore('cart');
        }
        if (!db.objectStoreNames.contains('users')) {
          db.createObjectStore('users', { keyPath: 'account' });
        }
        if (!db.objectStoreNames.contains('orders')) {
          var orders = db.createObjectStore('orders', { keyPath: 'id' });
          orders.createIndex('owner', 'owner', { unique: false });
        }
      };

      req.onsuccess = function (e) {
        var db = e.target.result;
        seed(db).then(function () { resolve(db); }, reject);
      };
      req.onerror = function () { dbPromise = null; reject(req.error); };
    });

    return dbPromise;
  }

  // 首次建立資料：加入預設會員，並匯入舊版 localStorage 的會員
  function seed(db) {
    return new Promise(function (resolve, reject) {
      var tx = db.transaction('users', 'readwrite');
      var store = tx.objectStore('users');
      var count = store.count();

      count.onsuccess = function () {
        if (count.result > 0) return;

        var list = [{ account: 'user', name: 'miel 會員', password: '0000', cart: [], purchased: [], purchasedItems: [], orderCount: 0, totalQty: 0, totalAmount: 0, createdAt: new Date().toISOString() }];

        try {
          var legacy = global.localStorage && JSON.parse(global.localStorage.getItem(LEGACY_KEY) || 'null');
          if (Array.isArray(legacy)) {
            legacy.forEach(function (u) {
              if (u && u.account && u.account !== 'user') {
                list.push({ account: u.account, name: u.name, password: u.password, cart: [], purchased: [], purchasedItems: [], orderCount: 0, totalQty: 0, totalAmount: 0, createdAt: new Date().toISOString() });
              }
            });
          }
        } catch (err) { /* 忽略舊資料錯誤 */ }

        list.forEach(function (rec) { store.put(rec); });
      };

      tx.oncomplete = function () { resolve(); };
      tx.onerror = function () { reject(tx.error); };
      tx.onabort = function () { reject(tx.error); };
    });
  }

  // ---------- 交易工具 ----------
  // fn(tx, done)：呼叫 done(值) 設定回傳值，交易完成後 resolve
  function withTx(storeNames, mode, fn) {
    return openDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(storeNames, mode);
        var result;
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error || new Error('交易中止')); };
        fn(tx, function (value) { result = value; });
      });
    });
  }

  // 取得使用者紀錄；訪客不存在時自動建立
  function getOrCreateUser(store, owner, done, cb) {
    var get = store.get(owner);
    get.onsuccess = function () {
      var rec = get.result;
      if (!rec && owner === GUEST) {
        rec = { account: GUEST, name: '訪客', password: null, guest: true, cart: [], purchased: [], purchasedItems: [], orderCount: 0, totalQty: 0, totalAmount: 0, createdAt: new Date().toISOString() };
        store.put(rec);
      }
      cb(rec || null);
    };
  }

  // 把品項名稱合併進 purchased（不重複）
  function mergeNames(existing, items) {
    var list = Array.isArray(existing) ? existing.slice() : [];
    items.forEach(function (it) { if (list.indexOf(it.name) === -1) list.push(it.name); });
    return list;
  }

  // 由訂單列表算出會員統計：
  //   purchased       品名陣列
  //   purchasedItems  每個品項的累計數量與金額 [{ name, qty, amount }]
  //   orderCount / totalQty / totalAmount  訂單數、總件數、總消費金額
  function computeStats(orders) {
    var map = {}, order = [];
    var stats = { orderCount: orders.length, totalQty: 0, totalAmount: 0 };
    orders.slice().sort(function (x, y) { return x.createdAt < y.createdAt ? -1 : 1; }).forEach(function (o) {
      (o.items || []).forEach(function (it) {
        if (!map[it.name]) { map[it.name] = { name: it.name, qty: 0, amount: 0 }; order.push(it.name); }
        map[it.name].qty += it.qty;
        map[it.name].amount += it.subtotal;
        stats.totalQty += it.qty;
        stats.totalAmount += it.subtotal;
      });
    });
    stats.purchasedItems = order.map(function (n) { return map[n]; });
    stats.purchased = order.slice();
    return stats;
  }

  // 依該會員「現有的所有訂單」重新計算並寫回 users，下單 / 改單 / 刪單後保持一致
  // 需在同時包含 users 與 orders 的交易中呼叫，且要排在訂單寫入之後
  function syncPurchased(tx, owner) {
    var users = tx.objectStore('users');
    var req = tx.objectStore('orders').index('owner').getAll(owner);
    req.onsuccess = function () {
      var stats = computeStats(req.result || []);
      var get = users.get(owner);
      get.onsuccess = function () {
        if (!get.result) return;
        Object.assign(get.result, stats);
        users.put(get.result);
      };
    };
  }

  function makeOrderId() {
    var rand = Math.random().toString(36).slice(2, 6).toUpperCase();
    return 'MIEL' + Date.now().toString(36).toUpperCase() + rand;
  }

  // ---------- 會員 ----------
  // 註冊：回傳 { ok: true, user } 或 { ok: false, reason: 'exists' }
  function createUser(info) {
    return withTx('users', 'readwrite', function (tx, done) {
      var store = tx.objectStore('users');
      var get = store.get(info.account);
      get.onsuccess = function () {
        if (get.result) {
          done({ ok: false, reason: 'exists' });
          return;
        }
        var rec = {
          account: info.account,
          name: info.name,
          password: info.password,
          cart: [],
          purchased: [],
          purchasedItems: [],
          orderCount: 0,
          totalQty: 0,
          totalAmount: 0,
          createdAt: new Date().toISOString()
        };
        store.add(rec);
        done({ ok: true, user: { name: rec.name, account: rec.account } });
      };
    });
  }

  // 登入驗證：回傳 { ok: true, user } 或 { ok: false, reason: 'no_account' | 'bad_password' }
  function authenticate(account, password) {
    return withTx('users', 'readonly', function (tx, done) {
      var get = tx.objectStore('users').get(account);
      get.onsuccess = function () {
        var rec = get.result;
        if (!rec || rec.guest) {
          done({ ok: false, reason: 'no_account' });
        } else if (rec.password !== password) {
          done({ ok: false, reason: 'bad_password' });
        } else {
          done({ ok: true, user: { name: rec.name, account: rec.account } });
        }
      };
    });
  }

  // ---------- 購物車（存在 users.cart）----------
  function getCart(owner) {
    return withTx('users', 'readonly', function (tx, done) {
      var get = tx.objectStore('users').get(owner);
      get.onsuccess = function () {
        done(get.result && get.result.cart ? get.result.cart.slice() : []);
      };
    });
  }

  function writeCart(owner, mutate) {
    return withTx('users', 'readwrite', function (tx) {
      var store = tx.objectStore('users');
      getOrCreateUser(store, owner, null, function (rec) {
        if (!rec) return;
        rec.cart = mutate(rec.cart || []);
        store.put(rec);
      });
    });
  }

  function addToCart(owner, item) {
    return writeCart(owner, function (cart) {
      var line = cart.find(function (l) { return l.name === item.name; });
      if (line) {
        line.qty += 1;
      } else {
        cart.push({ name: item.name, src: item.src, price: item.price, qty: 1 });
      }
      return cart;
    });
  }

  function setQty(owner, name, qty) {
    return writeCart(owner, function (cart) {
      if (qty <= 0) {
        return cart.filter(function (l) { return l.name !== name; });
      }
      cart.forEach(function (l) { if (l.name === name) l.qty = qty; });
      return cart;
    });
  }

  function removeItem(owner, name) {
    return setQty(owner, name, 0);
  }

  function clearCart(owner) {
    return writeCart(owner, function () { return []; });
  }

  // ---------- 訂單（存在 orders）----------
  // 結帳：把購物車寫入訂單並清空購物車，同一筆交易完成
  function placeOrder(owner, customer) {
    return withTx(['users', 'orders'], 'readwrite', function (tx, done) {
      var users = tx.objectStore('users');
      var orders = tx.objectStore('orders');

      // 未登入（訪客）不能下單
      if (owner === GUEST) { done(null); return; }

      getOrCreateUser(users, owner, null, function (rec) {
        var cart = rec && rec.cart ? rec.cart : [];
        if (cart.length === 0) {
          done(null);
          return;
        }

        var items = cart.map(function (l) {
          return { name: l.name, src: l.src, price: l.price, qty: l.qty, subtotal: l.price * l.qty };
        });
        var total = items.reduce(function (sum, it) { return sum + it.subtotal; }, 0);

        var order = {
          id: makeOrderId(),
          owner: owner,
          createdAt: new Date().toISOString(),
          status: '已成立',
          customer: customer,
          items: items,
          total: total
        };

        orders.put(order);
        rec.cart = [];
        users.put(rec);
        syncPurchased(tx, owner);   // 更新購買品項、訂單數、總件數、總金額
        done(order);
      });
    });
  }

  function getOrders(owner) {
    return withTx('orders', 'readonly', function (tx, done) {
      var req = tx.objectStore('orders').index('owner').getAll(owner);
      req.onsuccess = function () {
        var list = (req.result || []).slice().sort(function (a, b) {
          return a.createdAt < b.createdAt ? 1 : -1;
        });
        done(list);
      };
    });
  }

  // ---------- 會員資料 / 訂單的修改與刪除 ----------
  // 讀取會員資料（不含密碼）；purchased 以現有訂單為準
  function getProfile(account) {
    return withTx(['users', 'orders'], 'readonly', function (tx, done) {
      var get = tx.objectStore('users').get(account);
      get.onsuccess = function () {
        var rec = get.result;
        if (!rec) { done(null); return; }
        var req = tx.objectStore('orders').index('owner').getAll(account);
        req.onsuccess = function () {
          var profile = computeStats(req.result || []);   // 以現有訂單為準，舊資料也能正確顯示
          profile.account = rec.account;
          profile.name = rec.name;
          profile.createdAt = rec.createdAt;
          done(profile);
        };
      };
    });
  }

  // 修改會員：patch 可含 name、password（沒給的欄位保持不變）
  function updateUser(account, patch) {
    return withTx('users', 'readwrite', function (tx, done) {
      var store = tx.objectStore('users');
      var get = store.get(account);
      get.onsuccess = function () {
        var rec = get.result;
        if (!rec || rec.guest) { done({ ok: false, reason: 'no_account' }); return; }
        if (patch.name) rec.name = patch.name;
        if (patch.password) rec.password = patch.password;
        store.put(rec);
        done({ ok: true, user: { name: rec.name, account: rec.account } });
      };
    });
  }

  // 刪除會員：同一筆交易刪除 users 紀錄與該會員所有訂單
  function deleteUser(account) {
    return withTx(['users', 'orders'], 'readwrite', function (tx, done) {
      if (account === GUEST) { done({ ok: false }); return; }
      var orders = tx.objectStore('orders');
      var keys = orders.index('owner').getAllKeys(account);
      keys.onsuccess = function () {
        (keys.result || []).forEach(function (k) { orders.delete(k); });
        tx.objectStore('users').delete(account);
        done({ ok: true, deletedOrders: (keys.result || []).length });
      };
    });
  }

  // 修改訂單：patch 可含 customer（收件資料）、qty（{ 品名: 數量 }，數量至少 1）
  function updateOrder(id, patch) {
    return withTx(['users', 'orders'], 'readwrite', function (tx, done) {
      var orders = tx.objectStore('orders');
      var get = orders.get(id);
      get.onsuccess = function () {
        var order = get.result;
        if (!order) { done(null); return; }
        if (patch.customer) {
          order.customer = Object.assign({}, order.customer, patch.customer);
        }
        if (patch.qty) {
          order.items.forEach(function (it) {
            var q = patch.qty[it.name];
            if (typeof q === 'number' && q >= 1) {
              it.qty = q;
              it.subtotal = it.price * q;
            }
          });
          order.total = order.items.reduce(function (sum, it) { return sum + it.subtotal; }, 0);
        }
        order.updatedAt = new Date().toISOString();
        orders.put(order);
        syncPurchased(tx, order.owner);
        done(order);
      };
    });
  }

  // 刪除訂單，並同步更新會員的 purchased
  function deleteOrder(id) {
    return withTx(['users', 'orders'], 'readwrite', function (tx, done) {
      var orders = tx.objectStore('orders');
      var get = orders.get(id);
      get.onsuccess = function () {
        var order = get.result;
        if (!order) { done(false); return; }
        orders.delete(id);
        // 刪除請求排在前面，之後的 getAll 看不到這筆訂單
        syncPurchased(tx, order.owner);
        done(true);
      };
    });
  }

  // 登入時把訪客購物車合併進會員購物車（同品項數量相加），並清空訪客購物車
  function mergeGuestCart(account) {
    return withTx('users', 'readwrite', function (tx) {
      var store = tx.objectStore('users');
      var g = store.get(GUEST);
      g.onsuccess = function () {
        var guest = g.result;
        if (!guest || !guest.cart || guest.cart.length === 0) return;
        var u = store.get(account);
        u.onsuccess = function () {
          var rec = u.result;
          if (!rec) return;
          rec.cart = rec.cart || [];
          guest.cart.forEach(function (gl) {
            var line = rec.cart.filter(function (l) { return l.name === gl.name; })[0];
            if (line) line.qty += gl.qty; else rec.cart.push(gl);
          });
          guest.cart = [];
          store.put(rec);
          store.put(guest);
        };
      };
    });
  }

  global.MielDB = {
    mergeGuestCart: mergeGuestCart,
    getProfile: getProfile,
    updateUser: updateUser,
    deleteUser: deleteUser,
    updateOrder: updateOrder,
    deleteOrder: deleteOrder,
    createUser: createUser,
    authenticate: authenticate,
    getCart: getCart,
    addToCart: addToCart,
    setQty: setQty,
    removeItem: removeItem,
    clearCart: clearCart,
    placeOrder: placeOrder,
    getOrders: getOrders,
    GUEST: GUEST
  };
})(typeof window !== 'undefined' ? window : globalThis);
