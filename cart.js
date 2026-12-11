/*
 * cart.js：右側購物車抽屜 + 商品卡片數量加減（全站同步）
 * 需要先載入 miel-db.js（資料）與 script.js（會員）
 *
 * 同步原理：
 *   1. 畫面上所有東西（商品卡片的數量、頁首徽章、抽屜內容）都只讀同一份 state.qty
 *   2. 任何加減都走 change()，改完 state 後呼叫 renderAll() 一次更新全部
 *   3. 寫入 IndexedDB（users.cart），換頁或重整後從資料庫讀回來
 *   4. 開了多個分頁時，用 BroadcastChannel 通知其他分頁重新讀取
 */
(function () {
  var USER_KEY = 'miel_current_user_v3';

  // ---------- 狀態 ----------
  var state = {
    lines: [],        // [{ name, src, price, qty }]（順序＝加入順序）
    view: 'cart'      // 'cart' | 'checkout' | 'done'
  };
  var lastOrder = null;
  var writeChain = Promise.resolve();   // 讓連點時資料庫寫入依序執行
  var channel = (typeof BroadcastChannel !== 'undefined') ? new BroadcastChannel('miel-cart') : null;

  // ---------- 工具 ----------
  function getUser() {
    try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (e) { return null; }
  }
  function getOwner() { var u = getUser(); return u && u.account ? u.account : 'guest'; }

  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') n.className = attrs[k]; else n.setAttribute(k, attrs[k]);
    });
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function money(n) { return 'NT$ ' + Number(n).toLocaleString('en-US'); }
  function parsePrice(text) { var m = /(\d[\d,]*)/.exec(text || ''); return m ? parseInt(m[1].replace(/,/g, ''), 10) : 0; }
  function qtyOf(name) {
    for (var i = 0; i < state.lines.length; i++) if (state.lines[i].name === name) return state.lines[i].qty;
    return 0;
  }
  function totalQty() { return state.lines.reduce(function (s, l) { return s + l.qty; }, 0); }
  function totalPrice() { return state.lines.reduce(function (s, l) { return s + l.qty * l.price; }, 0); }

  var toastTimer;
  function toast(text) {
    var t = document.querySelector('.miel-toast');
    if (!t) { t = el('div', { class: 'miel-toast' }); document.body.appendChild(t); }
    t.textContent = text;
    requestAnimationFrame(function () { t.classList.add('show'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1600);
  }

  // ---------- 從資料庫讀取 / 寫入 ----------
  function load() {
    return MielDB.getCart(getOwner()).then(function (rows) {
      state.lines = rows;
      renderAll();
    });
  }

  function persist(name, before, after, info) {
    var owner = getOwner();
    writeChain = writeChain.then(function () {
      if (before === 0) return MielDB.addToCart(owner, info).then(function () {
        return after > 1 ? MielDB.setQty(owner, name, after) : null;
      });
      return MielDB.setQty(owner, name, after);
    }).then(function () {
      if (channel) channel.postMessage('changed');
    }).catch(function (err) { console.error('購物車寫入失敗', err); });
    return writeChain;
  }

  // ---------- 唯一的修改入口 ----------
  // info 只有「從 0 加入」時需要：{ name, src, price }
  function change(name, nextQty, info) {
    nextQty = Math.max(0, nextQty);
    var before = qtyOf(name);
    if (before === nextQty) return;

    var line = state.lines.filter(function (l) { return l.name === name; })[0];
    if (nextQty === 0) {
      state.lines = state.lines.filter(function (l) { return l.name !== name; });
    } else if (line) {
      line.qty = nextQty;
    } else {
      state.lines.push({ name: info.name, src: info.src, price: info.price, qty: nextQty });
    }
    renderAll();                         // 先更新畫面，不用等資料庫
    persist(name, before, nextQty, info);
  }

  // ---------- 注入抽屜與頁首 ----------
  var cartLink = document.querySelector('.header-icons a[aria-label="購物車"]');
  if (cartLink && !cartLink.querySelector('.cart-badge')) {
    cartLink.appendChild(el('span', { class: 'cart-badge', 'aria-hidden': 'true' }, '0'));
  }

  var cartOverlay = el('div', { class: 'cart-overlay', id: 'cartOverlay' });
  var cartDrawer = el('aside', { class: 'cart-drawer', id: 'cartDrawer', 'aria-label': '購物車', 'aria-hidden': 'true' });
  var cartHead = el('div', { class: 'cart-head' });
  var cartTitle = el('div', { class: 'cart-title' });
  cartTitle.appendChild(el('span', { class: 'en' }, 'YOUR CART'));
  cartTitle.appendChild(el('strong', null, '購物車'));
  var cartClose = el('button', { type: 'button', class: 'close-btn', 'aria-label': '關閉購物車' }, '×');
  cartHead.appendChild(cartTitle);
  cartHead.appendChild(cartClose);
  var cartBody = el('div', { class: 'cart-body' });
  var cartFoot = el('div', { class: 'cart-foot' });
  cartDrawer.appendChild(cartHead);
  cartDrawer.appendChild(cartBody);
  cartDrawer.appendChild(cartFoot);
  document.body.appendChild(cartOverlay);
  document.body.appendChild(cartDrawer);

  function openCart() {
    document.body.classList.remove('drawer-open');   // 關掉左側選單
    state.view = state.view === 'done' ? 'cart' : state.view;
    renderDrawer();
    document.body.classList.add('cart-open');
    cartDrawer.setAttribute('aria-hidden', 'false');
    cartClose.focus();
  }
  function closeCart() {
    document.body.classList.remove('cart-open');
    cartDrawer.setAttribute('aria-hidden', 'true');
    if (state.view !== 'checkout') state.view = 'cart';
  }

  cartClose.addEventListener('click', closeCart);
  cartOverlay.addEventListener('click', closeCart);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && document.body.classList.contains('cart-open')) closeCart();
  });
  if (cartLink) cartLink.addEventListener('click', function (e) { e.preventDefault(); openCart(); });

  // 左側選單加入「購物車」入口
  var nav = document.querySelector('.drawer nav');
  if (nav && !nav.querySelector('[data-cart-link]')) {
    var a = el('a', { href: '#', 'data-cart-link': '1' });
    a.appendChild(el('span', { class: 'zh' }, '購物車'));
    a.appendChild(el('span', { class: 'en' }, 'CART'));
    a.addEventListener('click', function (e) { e.preventDefault(); openCart(); });
    nav.insertBefore(a, nav.lastElementChild);
  }

  // ---------- 商品卡片：加入按鈕 / 數量加減 ----------
  function cardInfo(card) {
    var nameEl = card.querySelector('.name');
    var img = card.querySelector('.media img');
    var priceEl = card.querySelector('.price');
    if (!nameEl || !img || !priceEl) return null;
    return { name: nameEl.textContent.trim(), src: img.getAttribute('src'), price: parsePrice(priceEl.textContent) };
  }

  function decorateProducts() {
    document.querySelectorAll('.product').forEach(function (card) {
      if (card.querySelector('.buy-box')) return;
      var info = cardInfo(card);
      if (!info) return;

      var box = el('div', { class: 'buy-box', 'data-name': info.name });

      var addBtn = el('button', { type: 'button', class: 'add-cart' }, '加入購物車');
      addBtn.addEventListener('click', function () { change(info.name, 1, info); toast('已加入購物車：' + info.name); });

      var stepper = el('div', { class: 'qty-box card-qty' });
      var minus = el('button', { type: 'button', 'aria-label': '減少 ' + info.name }, '−');
      var num = el('span', { class: 'qty-num', 'aria-live': 'polite' }, '0');
      var plus = el('button', { type: 'button', 'aria-label': '增加 ' + info.name }, '+');
      minus.addEventListener('click', function () { change(info.name, qtyOf(info.name) - 1, info); });
      plus.addEventListener('click', function () { change(info.name, qtyOf(info.name) + 1, info); });
      stepper.appendChild(minus); stepper.appendChild(num); stepper.appendChild(plus);

      box.appendChild(addBtn);
      box.appendChild(stepper);
      card.appendChild(box);
    });
  }

  function renderCards() {
    document.querySelectorAll('.buy-box').forEach(function (box) {
      var q = qtyOf(box.getAttribute('data-name'));
      box.classList.toggle('has-qty', q > 0);
      box.querySelector('.qty-num').textContent = String(q);
    });
  }

  // ---------- 頁首徽章 ----------
  function renderBadge() {
    if (!cartLink) return;
    var badge = cartLink.querySelector('.cart-badge');
    var n = totalQty();
    badge.textContent = n > 99 ? '99+' : String(n);
    badge.style.display = n > 0 ? 'block' : 'none';
  }

  // ---------- 抽屜內容 ----------
  function renderDrawer() {
    cartBody.innerHTML = '';
    cartFoot.innerHTML = '';
    if (state.view === 'checkout') return renderCheckout();
    if (state.view === 'done') return renderDone();

    if (state.lines.length === 0) {
      var empty = el('div', { class: 'cart-empty' });
      empty.appendChild(el('p', null, '購物車目前是空的'));
      var go = el('a', { href: 'all-items.html' }, '去逛逛所有甜點');
      empty.appendChild(go);
      cartBody.appendChild(empty);
      return;
    }

    var user = getUser();
    cartBody.appendChild(el('p', { class: 'owner-note' },
      user ? '會員：' + user.name + '（' + user.account + '）' : '尚未登入：可先加入購物車，登入會員後才能結帳'));

    var ul = el('ul', { class: 'cart-list' });
    state.lines.forEach(function (l) {
      var li = el('li', { class: 'cart-item' });
      li.appendChild(el('img', { class: 'cart-thumb', src: l.src, alt: l.name }));

      var info = el('div', { class: 'cart-info' });
      info.appendChild(el('div', { class: 'cart-name' }, l.name));
      info.appendChild(el('div', { class: 'cart-unit' }, money(l.price)));

      var row = el('div', { class: 'cart-row' });
      var box = el('div', { class: 'qty-box' });
      var minus = el('button', { type: 'button', 'aria-label': '減少 ' + l.name }, '−');
      var num = el('span', { class: 'qty-num' }, String(l.qty));
      var plus = el('button', { type: 'button', 'aria-label': '增加 ' + l.name }, '+');
      minus.addEventListener('click', function () { change(l.name, l.qty - 1); });
      plus.addEventListener('click', function () { change(l.name, l.qty + 1); });
      box.appendChild(minus); box.appendChild(num); box.appendChild(plus);
      row.appendChild(box);
      row.appendChild(el('span', { class: 'cart-sub' }, money(l.price * l.qty)));
      info.appendChild(row);
      li.appendChild(info);

      var del = el('button', { type: 'button', class: 'cart-del', 'aria-label': '移除 ' + l.name }, '×');
      del.addEventListener('click', function () { change(l.name, 0); });
      li.appendChild(del);
      ul.appendChild(li);
    });
    cartBody.appendChild(ul);

    var sum = el('div', { class: 'cart-sum' });
    sum.appendChild(el('span', null, '合計（' + totalQty() + ' 件）'));
    sum.appendChild(el('strong', null, money(totalPrice())));
    cartFoot.appendChild(sum);
    var go2 = el('button', { type: 'button', class: 'btn-main' }, getUser() ? '前往結帳' : '登入後結帳');
    go2.addEventListener('click', function () {
      if (!getUser()) {                       // 沒登入不能下單：導去登入
        toast('請先登入會員才能結帳');
        closeCart();
        document.dispatchEvent(new Event('miel:openauth'));
        return;
      }
      state.view = 'checkout'; renderDrawer();
    });
    cartFoot.appendChild(go2);
  }

  function field(id, label, tag, attrs) {
    var row = el('div', { class: 'form-row' });
    row.appendChild(el('label', { for: id }, label));
    var input = el(tag, Object.assign({ id: id }, attrs || {}));
    row.appendChild(input);
    return { row: row, input: input };
  }

  function renderCheckout() {
    var user = getUser();
    if (!user) { state.view = 'cart'; return renderDrawer(); }
    var back = el('button', { type: 'button', class: 'link-btn' }, '← 回到購物車');
    back.addEventListener('click', function () { state.view = 'cart'; renderDrawer(); });
    cartBody.appendChild(back);

    var summary = el('p', { class: 'owner-note' }, '共 ' + totalQty() + ' 件，合計 ' + money(totalPrice()));
    cartBody.appendChild(summary);

    var form = el('form', { class: 'checkout', novalidate: 'novalidate' });
    var fName = field('cName', '收件人姓名', 'input', { type: 'text', autocomplete: 'name' });
    var fPhone = field('cPhone', '手機（09 開頭共 10 碼）', 'input', { type: 'tel', inputmode: 'numeric', maxlength: '10', autocomplete: 'tel' });
    var fAddr = field('cAddress', '收件地址', 'input', { type: 'text', autocomplete: 'street-address' });
    var fPay = field('cPay', '付款方式', 'select');
    ['貨到付款', '銀行轉帳', '超商取貨付款'].forEach(function (t) { fPay.input.appendChild(el('option', { value: t }, t)); });
    var fNote = field('cNote', '備註（選填）', 'textarea', { rows: '2' });
    if (user) fName.input.value = user.name || '';

    var err = el('div', { class: 'form-err', role: 'alert' });
    [fName, fPhone, fAddr, fPay, fNote].forEach(function (f) { form.appendChild(f.row); });
    form.appendChild(err);
    var submit = el('button', { type: 'submit', class: 'btn-main' }, '送出訂單');
    form.appendChild(submit);
    cartBody.appendChild(form);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!getUser()) { err.textContent = '請先登入會員才能下單'; err.classList.add('show'); return; }
      var name = fName.input.value.trim(), phone = fPhone.input.value.trim(), addr = fAddr.input.value.trim();
      [[fName.input, name], [fPhone.input, phone], [fAddr.input, addr]].forEach(function (p) {
        p[0].classList.toggle('error', p[1] === '');
      });
      if (!name || !phone || !addr) { err.textContent = '請填寫收件人姓名、手機與地址'; err.classList.add('show'); return; }
      if (!/^09\d{8}$/.test(phone)) {
        fPhone.input.classList.add('error');
        err.textContent = '手機格式請輸入 09 開頭共 10 碼數字'; err.classList.add('show'); return;
      }
      err.classList.remove('show');
      submit.disabled = true;

      // 確保前面的加減都已寫入資料庫，再結帳
      writeChain.then(function () {
        return MielDB.placeOrder(getOwner(), {
          name: name, phone: phone, address: addr, pay: fPay.input.value, note: fNote.input.value.trim()
        });
      }).then(function (order) {
        if (!order) { err.textContent = '購物車是空的，無法結帳'; err.classList.add('show'); submit.disabled = false; return; }
        lastOrder = order;
        state.lines = [];
        state.view = 'done';
        renderAll();
        if (channel) channel.postMessage('changed');
      });
    });
  }

  function renderDone() {
    var box = el('div', { class: 'done-box' });
    box.appendChild(el('h3', null, '訂單已成立'));
    if (lastOrder) box.appendChild(el('p', null, '訂單編號：' + lastOrder.id + '　合計 ' + money(lastOrder.total)));
    var more = el('button', { type: 'button', class: 'btn-main' }, '繼續逛逛');
    more.addEventListener('click', function () { state.view = 'cart'; closeCart(); });
    box.appendChild(more);
    cartBody.appendChild(box);
  }

  // ---------- 統一更新 ----------
  function renderAll() {
    renderBadge();
    renderCards();
    // 結帳表單輸入中不要重繪，避免打到一半的資料消失
    if (document.body.classList.contains('cart-open') && state.view !== 'checkout') renderDrawer();
  }

  // ---------- 事件：換身分、跨分頁 ----------
  document.addEventListener('miel:userchange', function () {
    state.view = 'cart';
    var u = getUser();
    var ready = u ? MielDB.mergeGuestCart(u.account) : Promise.resolve();
    ready.then(load, load).then(function () { if (channel) channel.postMessage('changed'); });
  });
  window.addEventListener('storage', function (e) { if (e.key === USER_KEY) load(); });
  if (channel) channel.onmessage = function () { load(); };

  // ---------- 啟動 ----------
  decorateProducts();
  load();
})();
