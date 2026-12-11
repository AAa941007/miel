(function () {
  var body = document.body;
  var menuBtn = document.getElementById('menuBtn');
  var closeBtn = document.getElementById('closeBtn');
  var overlay = document.getElementById('overlay');
  var confirmOpen = false;
  var SESSION_KEY = 'miel_current_user_v3';   // 目前登入的會員（只記錄登入身分）

  // ================= 側邊選單 =================
  function setDrawer(open) {
    body.classList.toggle('drawer-open', open);
    if (menuBtn) menuBtn.setAttribute('aria-expanded', String(open));
    if (open && closeBtn) closeBtn.focus();
    if (!open && menuBtn) menuBtn.focus();
  }

  if (menuBtn) menuBtn.addEventListener('click', function () { setDrawer(true); });
  if (closeBtn) closeBtn.addEventListener('click', function () { setDrawer(false); });
  if (overlay) overlay.addEventListener('click', function () { setDrawer(false); });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (confirmOpen) return;   // 確認視窗自己處理 Esc
      if (body.classList.contains('drawer-open')) setDrawer(false);
      closeAuthModal();
    }
  });

  // ================= 首頁輪播（滑動 + 點點） =================
  var slides = document.getElementById('slides');

  if (slides) {
    var dots = Array.prototype.slice.call(document.querySelectorAll('#dots button'));

    slides.addEventListener('scroll', function () {
      var i = Math.round(slides.scrollLeft / slides.clientWidth);
      dots.forEach(function (d, idx) { d.classList.toggle('active', idx === i); });
    }, { passive: true });

    // 滑鼠拖曳（桌機）：觸控板與手機本身就能滑動
    var isDown = false;
    var startX = 0;
    var startLeft = 0;
    var moved = false;

    slides.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse') return;
      isDown = true;
      moved = false;
      startX = e.clientX;
      startLeft = slides.scrollLeft;
      slides.style.scrollSnapType = 'none';
      slides.classList.add('dragging');
    });

    window.addEventListener('pointermove', function (e) {
      if (!isDown) return;
      var dx = e.clientX - startX;
      if (Math.abs(dx) > 3) moved = true;
      slides.scrollLeft = startLeft - dx;
    });

    window.addEventListener('pointerup', function () {
      if (!isDown) return;
      isDown = false;
      slides.classList.remove('dragging');
      slides.style.scrollSnapType = '';
      var i = Math.round(slides.scrollLeft / slides.clientWidth);
      slides.scrollTo({ left: i * slides.clientWidth, behavior: 'smooth' });
    });

    // 拖曳結束時避免誤觸連結
    slides.addEventListener('click', function (e) {
      if (moved) {
        e.preventDefault();
        e.stopPropagation();
        moved = false;
      }
    }, true);

    dots.forEach(function (dot, i) {
      dot.addEventListener('click', function () {
        slides.scrollTo({ left: i * slides.clientWidth, behavior: 'smooth' });
      });
    });
  }

  // ================= 會員工作階段（登入狀態） =================
  function getCurrentUser() {
    try {
      var u = localStorage.getItem(SESSION_KEY);
      return u ? JSON.parse(u) : null;
    } catch (e) {
      return null;
    }
  }

  function setCurrentUser(user) {
    if (user) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
    updateAuthUI();
    document.dispatchEvent(new Event('miel:userchange'));
  }

  // ================= 會員視窗 =================
  var style = document.createElement('style');
  style.textContent =
    '.miel-modal-bg{position:fixed;inset:0;background:rgba(74,52,38,.45);display:none;align-items:center;justify-content:center;z-index:9999;padding:16px;}' +
    '.miel-modal-bg.open{display:flex;}' +
    '.miel-modal{background:#FAF6F0;color:#4A3426;width:100%;max-width:380px;padding:28px 24px;border-radius:4px;position:relative;box-shadow:0 12px 32px rgba(0,0,0,.18);font-family:inherit;}' +
    '.miel-modal-close{position:absolute;top:12px;right:14px;background:none;border:none;font-size:22px;color:#4A3426;cursor:pointer;}' +
    '.miel-tabs{display:flex;border-bottom:1px solid #E2D6C8;margin-bottom:18px;}' +
    '.miel-tab{flex:1;background:none;border:none;padding:10px 0;font-size:15px;color:#8C7667;cursor:pointer;border-bottom:2px solid transparent;}' +
    '.miel-tab.active{color:#4A3426;font-weight:600;border-bottom-color:#4A3426;}' +
    '.miel-field{margin-bottom:14px;}' +
    '.miel-field label{display:block;font-size:13px;margin-bottom:5px;color:#6E5544;}' +
    '.miel-field input{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #D5C6B5;background:#FFFDFB;color:#4A3426;font-size:14px;border-radius:2px;transition:border-color .2s;}' +
    '.miel-field input.error{border-color:#C0392B;background:#FFF8F7;}' +
    '.miel-btn{width:100%;padding:11px;background:#4A3426;color:#FAF6F0;border:none;font-size:14px;letter-spacing:1px;cursor:pointer;margin-top:4px;}' +
    '.miel-btn:hover{opacity:.9;}' +
    '.miel-btn-outline{background:transparent;color:#4A3426;border:1px solid #4A3426;margin-top:10px;}' +
    '.miel-hint{font-size:12px;color:#8C7667;background:#F1E9DF;padding:8px 10px;margin-bottom:14px;line-height:1.5;}' +
    '.miel-msg{display:none;font-size:13px;color:#B83227;background:#FDECEA;border:1px solid #F5C6CB;padding:9px 12px;border-radius:2px;margin-bottom:14px;}' +
    '.miel-msg.show{display:block;}' +
    '@keyframes mielShake{0%,100%{transform:translateX(0)}25%{transform:translateX(-6px)}75%{transform:translateX(6px)}}' +
    '.miel-shake{animation:mielShake .28s ease;}' +
    '.miel-modal{max-height:90vh;overflow-y:auto;}' +
    '.miel-modal.wide{max-width:460px;}' +
    '.mm h3{margin:0 0 4px;font-size:20px;text-align:center;}' +
    '.mm .sub{text-align:center;font-size:13px;color:#8C7667;margin:0 0 14px;}' +
    '.mm .eyebrow{text-align:center;font-size:12px;letter-spacing:2px;color:#8C7667;margin-bottom:6px;}' +
    '.mm h4{margin:18px 0 8px;font-size:14px;color:#6E5544;}' +
    '.mm .chips{display:flex;flex-wrap:wrap;gap:6px;}' +
    '.mm .chip{background:#F1E9DF;padding:3px 10px;font-size:12px;border-radius:12px;}' +
    '.mm .stats{display:flex;gap:8px;margin-top:6px;}' +
    '.mm .stat{flex:1;background:#F1E9DF;padding:10px 4px;text-align:center;}' +
    '.mm .stat b{display:block;font-size:15px;}' +
    '.mm .stat span{font-size:11px;color:#8C7667;}' +
    '.mm .empty{font-size:13px;color:#8C7667;}' +
    '.mm .order{border:1px solid #E2D6C8;background:#FFFDFB;padding:12px;margin-bottom:10px;}' +
    '.mm .order-top{display:flex;justify-content:space-between;gap:8px;font-size:12px;color:#8C7667;}' +
    '.mm .order-id{word-break:break-all;}' +
    '.mm .order-items{font-size:13px;margin:6px 0;line-height:1.6;}' +
    '.mm .order-total{font-size:14px;font-weight:600;}' +
    '.mm .row-btns{display:flex;gap:8px;margin-top:8px;}' +
    '.mm .mini{flex:1;padding:7px;font-size:13px;border:1px solid #4A3426;background:transparent;color:#4A3426;cursor:pointer;}' +
    '.mm .mini:hover{background:#F1E9DF;}' +
    '.mm .danger{border-color:#B83227;color:#B83227;}' +
    '.mm .danger:hover{background:#FDECEA;}' +
    '.mm .oi{display:flex;justify-content:space-between;align-items:center;font-size:13px;margin-bottom:8px;gap:8px;}' +
    '.mm .oi input{width:64px;text-align:center;}' +
    '.mm .miel-field select,.mm .miel-field textarea{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #D5C6B5;background:#FFFDFB;color:#4A3426;font:inherit;font-size:14px;border-radius:2px;}' +
    '.miel-confirm-bg{position:fixed;inset:0;background:rgba(40,24,16,.55);display:flex;align-items:center;justify-content:center;z-index:10000;padding:16px;}' +
    '.miel-confirm{background:#FAF6F0;color:#4A3426;width:100%;max-width:340px;padding:24px 22px;border-radius:4px;box-shadow:0 12px 32px rgba(0,0,0,.25);}' +
    '.miel-confirm h3{margin:0 0 10px;font-size:18px;color:#B83227;}' +
    '.miel-confirm p{margin:0 0 12px;font-size:14px;line-height:1.6;}' +
    '.miel-confirm input{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #D5C6B5;background:#FFFDFB;font-size:14px;margin-bottom:12px;}' +
    '.miel-confirm .btns{display:flex;gap:10px;}' +
    '.miel-confirm .btns button{flex:1;padding:10px;font-size:14px;cursor:pointer;border:1px solid #4A3426;background:transparent;color:#4A3426;}' +
    '.miel-confirm .btns .ok{background:#B83227;border-color:#B83227;color:#fff;}' +
    '.miel-confirm .btns .ok:disabled{opacity:.4;cursor:not-allowed;}';
  document.head.appendChild(style);

  var modalBg = document.createElement('div');
  modalBg.className = 'miel-modal-bg';
  modalBg.innerHTML =
    '<div class="miel-modal" role="dialog" aria-modal="true">' +
      '<button type="button" class="miel-modal-close" aria-label="關閉">×</button>' +

      '<div id="mielAuthGuest">' +
        '<div class="miel-tabs">' +
          '<button type="button" class="miel-tab active" data-tab="login">會員登入</button>' +
          '<button type="button" class="miel-tab" data-tab="register">註冊帳號</button>' +
        '</div>' +
        '<div class="miel-hint" id="mielDemoHint">預設帳號：user　｜　預設密碼：0000（<a href="#" id="mielFillDemo" style="color:#4A3426;text-decoration:underline;">一鍵填入</a>）</div>' +
        '<div class="miel-msg" id="mielAuthMsg" role="alert"></div>' +

        '<form id="mielLoginForm">' +
          '<div class="miel-field"><label>會員帳號</label><input type="text" id="loginAccount" required placeholder="請輸入帳號"></div>' +
          '<div class="miel-field"><label>密碼</label><input type="password" id="loginPwd" required placeholder="請輸入密碼"></div>' +
          '<button type="submit" class="miel-btn">登入 SIGN IN</button>' +
        '</form>' +

        '<form id="mielRegForm" style="display:none;">' +
          '<div class="miel-field"><label>會員暱稱</label><input type="text" id="regName" required placeholder="例如：王小明"></div>' +
          '<div class="miel-field"><label>設定帳號</label><input type="text" id="regAccount" required placeholder="請輸入帳號"></div>' +
          '<div class="miel-field"><label>設定密碼</label><input type="password" id="regPwd" required placeholder="請輸入密碼"></div>' +
          '<button type="submit" class="miel-btn">建立帳號 REGISTER</button>' +
        '</form>' +
      '</div>' +

      '<div id="mielAuthMember" class="mm" style="display:none;"></div>' +
    '</div>';
  document.body.appendChild(modalBg);

  function showError(text, inputs) {
    var msg = document.getElementById('mielAuthMsg');
    msg.textContent = text;
    msg.classList.add('show');

    var modal = modalBg.querySelector('.miel-modal');
    modal.classList.remove('miel-shake');
    void modal.offsetWidth; // 重新觸發動畫
    modal.classList.add('miel-shake');

    if (inputs) {
      inputs.forEach(function (inp) { inp.classList.add('error'); });
    }
  }

  function clearError() {
    var msg = document.getElementById('mielAuthMsg');
    msg.textContent = '';
    msg.classList.remove('show');
    modalBg.querySelectorAll('input').forEach(function (inp) {
      inp.classList.remove('error');
    });
  }

  function updateModalView() {
    var user = getCurrentUser();
    document.getElementById('mielAuthGuest').style.display = user ? 'none' : 'block';
    document.getElementById('mielAuthMember').style.display = user ? 'block' : 'none';

    modalBg.querySelector('.miel-modal').classList.toggle('wide', !!user);
    if (user) renderMember('main');
  }

  // ================= 會員中心：訂單 / 會員資料管理 =================
  var memberBox = document.getElementById('mielAuthMember');

  function h(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function btn(label, cls, onClick) {
    var b = h('button', cls, label);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }
  function money(n) { return 'NT$ ' + Number(n).toLocaleString('en-US'); }
  function fmtDate(iso) {
    var d = new Date(iso);
    function p(x) { return x < 10 ? '0' + x : '' + x; }
    return d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function labeled(label, input) {
    var f = h('div', 'miel-field');
    f.appendChild(h('label', null, label));
    f.appendChild(input);
    return f;
  }
  function inputEl(type, value) {
    var i = document.createElement('input');
    i.type = type;
    i.value = value || '';
    return i;
  }

  // ---- 防呆確認視窗：requireText 有值時，必須輸入相同文字才能按確定 ----
  function mielConfirm(opts) {
    return new Promise(function (resolve) {
      confirmOpen = true;
      var bg = h('div', 'miel-confirm-bg');
      var box = h('div', 'miel-confirm');
      box.setAttribute('role', 'alertdialog');
      box.appendChild(h('h3', null, opts.title));
      opts.lines.forEach(function (t) { box.appendChild(h('p', null, t)); });
      var typed = null;
      if (opts.requireText) {
        box.appendChild(h('p', null, '請輸入「' + opts.requireText + '」以確認：'));
        typed = inputEl('text', '');
        typed.autocomplete = 'off';
        box.appendChild(typed);
      }
      var btns = h('div', 'btns');
      var cancel = btn('取消', '', function () { close(false); });
      var ok = btn(opts.okLabel || '確定刪除', 'ok', function () { close(true); });
      if (typed) {
        ok.disabled = true;
        typed.addEventListener('input', function () { ok.disabled = typed.value.trim() !== opts.requireText; });
      }
      btns.appendChild(cancel); btns.appendChild(ok);
      box.appendChild(btns);
      bg.appendChild(box);
      document.body.appendChild(bg);
      (typed || cancel).focus();   // 預設焦點在「取消」，避免誤按 Enter 直接刪除

      function onKey(e) { if (e.key === 'Escape') close(false); }
      document.addEventListener('keydown', onKey);
      function close(result) {
        document.removeEventListener('keydown', onKey);
        bg.remove();
        setTimeout(function () { confirmOpen = false; }, 0);
        resolve(result);
      }
    });
  }

  function renderMember(view, arg) {
    var user = getCurrentUser();
    if (!user) return;
    memberBox.innerHTML = '';
    if (view === 'editUser') return renderEditUser(user);
    if (view === 'editOrder') return renderEditOrder(user, arg);

    memberBox.appendChild(h('div', 'eyebrow', 'MEMBER CENTER'));
    memberBox.appendChild(h('h3', null, '歡迎回來，' + user.name));
    memberBox.appendChild(h('p', 'sub', '目前登入帳號：' + user.account));

    Promise.all([MielDB.getProfile(user.account), MielDB.getOrders(user.account)]).then(function (r) {
      if (getCurrentUser() == null || memberBox.querySelector('.eyebrow') == null) return;
      var profile = r[0], orders = r[1];
      // 會員資料庫中已找不到此帳號（例如已被刪除）：自動登出，避免卡住無法登出
      if (!profile) { setCurrentUser(null); closeAuthModal(); return; }

      var stat = h('div', 'stats');
      [['訂單數', profile.orderCount + ' 筆'], ['購買件數', profile.totalQty + ' 件'], ['累計金額', money(profile.totalAmount)]].forEach(function (x) {
        var c = h('div', 'stat');
        c.appendChild(h('b', null, x[1]));
        c.appendChild(h('span', null, x[0]));
        stat.appendChild(c);
      });
      memberBox.appendChild(stat);

      memberBox.appendChild(h('h4', null, '曾購買的品項'));
      var items = profile ? profile.purchasedItems : [];
      if (items.length === 0) {
        memberBox.appendChild(h('div', 'empty', '還沒有購買紀錄'));
      } else {
        var chips = h('div', 'chips');
        items.forEach(function (it) { chips.appendChild(h('span', 'chip', it.name + ' × ' + it.qty + '（' + money(it.amount) + '）')); });
        memberBox.appendChild(chips);
      }

      memberBox.appendChild(h('h4', null, '我的訂單（' + orders.length + '）'));
      if (orders.length === 0) memberBox.appendChild(h('div', 'empty', '目前沒有訂單'));
      orders.forEach(function (o) {
        var card = h('div', 'order');
        var top = h('div', 'order-top');
        top.appendChild(h('span', 'order-id', o.id));
        top.appendChild(h('span', null, fmtDate(o.createdAt)));
        card.appendChild(top);
        card.appendChild(h('div', 'order-items', o.items.map(function (it) { return it.name + ' × ' + it.qty; }).join('、')));
        card.appendChild(h('div', 'order-total', '合計 ' + money(o.total)));
        var row = h('div', 'row-btns');
        row.appendChild(btn('修改訂單', 'mini', function () { renderMember('editOrder', o.id); }));
        row.appendChild(btn('刪除訂單', 'mini danger', function () { deleteOrderFlow(o); }));
        card.appendChild(row);
        memberBox.appendChild(card);
      });

      memberBox.appendChild(h('h4', null, '會員帳號'));
      var acct = h('div', 'row-btns');
      acct.appendChild(btn('修改會員資料', 'mini', function () { renderMember('editUser'); }));
      acct.appendChild(btn('刪除會員', 'mini danger', function () { deleteUserFlow(user, orders.length); }));
      memberBox.appendChild(acct);

      var out = btn('登出帳號 SIGN OUT', 'miel-btn miel-btn-outline', function () {
        setCurrentUser(null);
        closeAuthModal();
      });
      out.style.marginTop = '18px';
      memberBox.appendChild(out);
    }).catch(function () {
      // 讀取資料失敗時，仍提供登出按鈕
      memberBox.appendChild(btn('登出帳號 SIGN OUT', 'miel-btn miel-btn-outline', function () {
        setCurrentUser(null);
        closeAuthModal();
      }));
    });
  }

  function deleteOrderFlow(o) {
    mielConfirm({
      title: '確定要刪除這筆訂單？',
      lines: ['訂單編號：' + o.id, '合計 ' + money(o.total) + '。刪除後會同時從資料庫移除，無法復原。']
    }).then(function (yes) {
      if (!yes) return;
      MielDB.deleteOrder(o.id).then(function () { renderMember('main'); });
    });
  }

  function deleteUserFlow(user, orderCount) {
    mielConfirm({
      title: '確定要刪除會員？',
      lines: ['帳號「' + user.account + '」與其 ' + orderCount + ' 筆訂單、購買紀錄都會從資料庫永久刪除，無法復原。'],
      requireText: user.account,
      okLabel: '永久刪除'
    }).then(function (yes) {
      if (!yes) return;
      MielDB.deleteUser(user.account).then(function () {
        setCurrentUser(null);
        closeAuthModal();
      });
    });
  }

  function renderEditUser(user) {
    memberBox.appendChild(h('h3', null, '修改會員資料'));
    memberBox.appendChild(h('p', 'sub', '帳號：' + user.account + '（帳號無法更改）'));
    var msg = h('div', 'miel-msg');
    memberBox.appendChild(msg);
    var nameInp = inputEl('text', user.name);
    var pwdInp = inputEl('password', '');
    pwdInp.placeholder = '不修改請留空';
    memberBox.appendChild(labeled('會員暱稱', nameInp));
    memberBox.appendChild(labeled('新密碼', pwdInp));
    var save = btn('儲存變更', 'miel-btn', function () {
      var name = nameInp.value.trim();
      if (!name) { msg.textContent = '暱稱不能空白'; msg.classList.add('show'); return; }
      MielDB.updateUser(user.account, { name: name, password: pwdInp.value || null }).then(function (res) {
        if (!res.ok) { msg.textContent = '找不到這個帳號'; msg.classList.add('show'); return; }
        setCurrentUser(res.user);
        renderMember('main');
      });
    });
    memberBox.appendChild(save);
    memberBox.appendChild(btn('取消', 'miel-btn miel-btn-outline', function () { renderMember('main'); }));
  }

  function renderEditOrder(user, id) {
    MielDB.getOrders(user.account).then(function (list) {
      var order = list.filter(function (o) { return o.id === id; })[0];
      if (!order) { renderMember('main'); return; }
      memberBox.innerHTML = '';
      memberBox.appendChild(h('h3', null, '修改訂單'));
      memberBox.appendChild(h('p', 'sub', order.id));
      var msg = h('div', 'miel-msg');
      memberBox.appendChild(msg);

      memberBox.appendChild(h('h4', null, '品項數量'));
      var qtyInputs = {};
      order.items.forEach(function (it) {
        var row = h('div', 'oi');
        row.appendChild(h('span', null, it.name + '（' + money(it.price) + '）'));
        var q = inputEl('number', it.qty);
        q.min = '1'; q.step = '1';
        qtyInputs[it.name] = q;
        row.appendChild(q);
        memberBox.appendChild(row);
      });
      memberBox.appendChild(h('div', 'empty', '想移除整筆訂單，請回上一頁使用「刪除訂單」。'));

      memberBox.appendChild(h('h4', null, '收件資料'));
      var c = order.customer || {};
      var fName = inputEl('text', c.name);
      var fPhone = inputEl('tel', c.phone); fPhone.maxLength = 10;
      var fAddr = inputEl('text', c.address);
      var fPay = document.createElement('select');
      ['貨到付款', '銀行轉帳', '超商取貨付款'].forEach(function (t) {
        var o = document.createElement('option'); o.value = t; o.textContent = t;
        if (t === c.pay) o.selected = true;
        fPay.appendChild(o);
      });
      var fNote = document.createElement('textarea'); fNote.rows = 2; fNote.value = c.note || '';
      memberBox.appendChild(labeled('收件人姓名', fName));
      memberBox.appendChild(labeled('手機（09 開頭共 10 碼）', fPhone));
      memberBox.appendChild(labeled('收件地址', fAddr));
      memberBox.appendChild(labeled('付款方式', fPay));
      memberBox.appendChild(labeled('備註（選填）', fNote));

      function fail(t) { msg.textContent = t; msg.classList.add('show'); }
      memberBox.appendChild(btn('儲存變更', 'miel-btn', function () {
        var qty = {};
        for (var k in qtyInputs) {
          var n = parseInt(qtyInputs[k].value, 10);
          if (!(n >= 1) || n > 99) { fail('數量請填 1～99'); return; }
          qty[k] = n;
        }
        if (!fName.value.trim() || !fAddr.value.trim()) { fail('請填寫收件人姓名與地址'); return; }
        if (!/^09\d{8}$/.test(fPhone.value.trim())) { fail('手機格式請輸入 09 開頭共 10 碼數字'); return; }
        MielDB.updateOrder(id, {
          qty: qty,
          customer: { name: fName.value.trim(), phone: fPhone.value.trim(), address: fAddr.value.trim(), pay: fPay.value, note: fNote.value.trim() }
        }).then(function () { renderMember('main'); });
      }));
      memberBox.appendChild(btn('取消', 'miel-btn miel-btn-outline', function () { renderMember('main'); }));
    });
  }

  function openAuthModal() {
    setDrawer(false);
    clearError();
    updateModalView();
    modalBg.classList.add('open');
  }

  document.addEventListener('miel:openauth', openAuthModal);

  function closeAuthModal() {
    modalBg.classList.remove('open');
  }

  // 輸入時清除錯誤提示
  modalBg.querySelectorAll('input').forEach(function (inp) {
    inp.addEventListener('input', clearError);
  });

  // 登入 / 註冊頁籤切換
  var tabs = modalBg.querySelectorAll('.miel-tab');
  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      tabs.forEach(function (t) { t.classList.remove('active'); });
      tab.classList.add('active');

      var isLogin = tab.getAttribute('data-tab') === 'login';
      document.getElementById('mielLoginForm').style.display = isLogin ? 'block' : 'none';
      document.getElementById('mielRegForm').style.display = isLogin ? 'none' : 'block';
      document.getElementById('mielDemoHint').style.display = isLogin ? 'block' : 'none';
      clearError();
    });
  });

  // 一鍵填入預設帳號
  document.getElementById('mielFillDemo').addEventListener('click', function (e) {
    e.preventDefault();
    clearError();
    document.getElementById('loginAccount').value = 'user';
    document.getElementById('loginPwd').value = '0000';
  });

  // 登入：驗證資料來自 IndexedDB 的 users 資料表
  document.getElementById('mielLoginForm').addEventListener('submit', function (e) {
    e.preventDefault();

    var accInp = document.getElementById('loginAccount');
    var pwdInp = document.getElementById('loginPwd');
    var account = accInp.value.trim();
    var pwd = pwdInp.value;

    MielDB.authenticate(account, pwd).then(function (res) {
      if (!res.ok) {
        if (res.reason === 'no_account') {
          showError('查無此帳號，請確認輸入是否正確！', [accInp]);
        } else {
          showError('密碼錯誤，請重新輸入！', [pwdInp]);
          pwdInp.value = '';
          pwdInp.focus();
        }
        return;
      }
      setCurrentUser(res.user);
      closeAuthModal();
    });
  });

  // 註冊：新帳號寫入 IndexedDB 的 users 資料表
  document.getElementById('mielRegForm').addEventListener('submit', function (e) {
    e.preventDefault();

    var nameInp = document.getElementById('regName');
    var accInp = document.getElementById('regAccount');
    var pwdInp = document.getElementById('regPwd');

    MielDB.createUser({
      name: nameInp.value.trim(),
      account: accInp.value.trim(),
      password: pwdInp.value
    }).then(function (res) {
      if (!res.ok) {
        showError('此帳號已經被註冊過了，請換一個帳號！', [accInp]);
        return;
      }
      setCurrentUser(res.user);
      closeAuthModal();
    });
  });

  // 關閉會員視窗
  modalBg.querySelector('.miel-modal-close').addEventListener('click', closeAuthModal);
  modalBg.addEventListener('click', function (e) {
    if (e.target === modalBg) closeAuthModal();
  });

  // 側邊選單與標頭的會員入口
  var drawerAuthLink = document.querySelector('.drawer nav a:last-child');
  var headerMemberLink = document.querySelector('.header-icons a[aria-label="會員登入"]');

  if (drawerAuthLink) {
    drawerAuthLink.removeAttribute('target');
    drawerAuthLink.addEventListener('click', function (e) {
      e.preventDefault();
      openAuthModal();
    });
  }

  if (headerMemberLink) {
    headerMemberLink.addEventListener('click', function (e) {
      e.preventDefault();
      openAuthModal();
    });
  }

  // 依登入狀態更新選單文字
  function updateAuthUI() {
    var user = getCurrentUser();

    if (drawerAuthLink) {
      var zh = drawerAuthLink.querySelector('.zh');
      var en = drawerAuthLink.querySelector('.en');
      if (zh && en) {
        zh.textContent = user ? ('Hi, ' + user.name + '（會員中心）') : '會員登入 / 註冊';
        en.textContent = user ? 'MEMBER CENTER' : 'SIGN IN / REGISTER';
      }
    }

    if (headerMemberLink) {
      headerMemberLink.title = user ? ('已登入：' + user.name) : '會員登入';
    }
  }

  updateAuthUI();
})();

