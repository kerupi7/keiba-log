// 自動生成：部署/競馬部/仕様/予測サイト/mockup-169-to-ans.py が mockup-169-yoso-swipe-flow.flow.js から書き出した。ここを直接直さず、試作を直してから書き出し直す。
// mockup-169: 「予想をはじめる」の流れ。本番のレース画面（race.js が組み立てたもの）の上に重ねる。
// 仕様: 部署/競馬部/過去の決定事項/未着手/2026-09-17_払う比べるだけで印が決まる画面.md
// 馬名ポップアップの印の札・通算成績の行と、出馬表の「展開」の面は、本番が描いた DOM から複製して使う。
(async function () {
  'use strict';
  const MARKS3 = ['◎', '○', '▲'];
  const KCLS = { '◎': '', '○': 'k2', '▲': 'k3' };
  const RUN_LABEL = ['前走', '2走前', '3走前', '4走前', '5走前'];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => escapeHtml(s == null ? '' : String(s));

  const raceId = new URLSearchParams(location.search).get('id');
  if (!raceId || typeof getData !== 'function') return;
  let site;
  try { site = await getData(`data/races/${raceId}.json`); } catch (e) { return; }
  if (!site || !Array.isArray(site.horses)) return;
  const H = [...site.horses].filter((h) => !h.scratched).sort((a, b) => a.number - b.number);
  // オッズの「更新」ボタン（race.js）で読み直した値を写す。次に描く札から新しいオッズになる（2026-10-10）
  window.addEventListener('ans:odds', (e) => {
    const by = {};
    (e.detail || []).forEach((x) => { by[x.number] = x; });
    site.horses.forEach((h) => {
      const n = by[h.number];
      if (n) { h.odds = n.odds; h.popularity = n.popularity; h.ev = n.ev; }
    });
  });
  const KEY = `mymark:${raceId}`;
  let S = null;
  let Q = H;         // この回にスワイプで出す馬（2026-09-18：未入力の馬だけ。全頭済みなら16頭やり直し）
  let root = null;   // 重ねる画面
  let rootRO = null; // 重ねる画面の大きさを見張る（ResizeObserver）
  let rootPoll = null; // 同じく、0.4秒ごとに高さを見比べる
  let viewSrc = null;  // 1頭だけ見る画面を開いた元の部品（馬名など）。閉じるとき、その行へ縮めて戻す

  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'yf-toast'; t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 1800);
  }

  // ---------- 印の保存（本番と同じ mymark:{race_id}） ----------
  let MOCK_M = null;   // 試作で状態を見せるときだけ使う（本番では常に null）
  function loadMarks() { if (MOCK_M) return MOCK_M; try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function saveMarks(m) { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch (e) { /* 保存しないだけ */ } }

  // ---------- 本番の部品を借りる ----------
  // 馬名ポップアップ（#pop-N）から、印の札（穴・地雷など）・通算成績の行・穴や地雷の理由だけ借りる
  function parts(n) {
    const pop = document.querySelector(`.race20 #pop-${n}`);
    const out = { career: '', badge: '', why: '' };
    if (pop) {
      const b = pop.querySelector('.phead > .mkstack, .phead > .mkb');
      out.badge = b ? b.outerHTML : '';
      const body = pop.querySelector('.pbody');
      const c = body.querySelector('.pcareer');
      out.career = c ? c.outerHTML : '';
      out.why = [...body.children].filter((e) => e.classList.contains('mkw')).map((e) => e.outerHTML).join('');
    }
    return out;
  }
  const PARTS = {};
  const P = (n) => (PARTS[n] = PARTS[n] || parts(n));

  // ---------- 入口（印の一覧の一番上） ----------
  //   2026-09-18：押すと下からのシートで「絞り込み」「印」の2つを出す（3案から M1 に決定）。
  //   印は、絞り込みを全頭終えてからでないと選べない（同日ユーザー指示）

  // いまの自分の印から、2つのメニューの状態を数える。◎○▲の馬も✓を通った馬なので、印の候補に入れる
  function markState() {
    const m = loadMarks();
    const v = Object.values(m);
    const chk = v.filter((x) => x === '✓').length;
    const kesi = v.filter((x) => x === '消').length;
    const got = MARKS3.filter((k) => v.includes(k));
    // 全頭に ✓・消・◎○▲ のどれかが付いていれば、絞り込みは終わっている
    const fin = (x) => x === '✓' || x === '消' || MARKS3.includes(x);
    const n = H.filter((h) => fin(m[h.number])).length;
    const done = n === H.length;
    return { chk, kesi, got, cand: chk + got.length, swiped: n > 0, done, n, total: H.length };
  }
  const canMark = (st) => st.done && st.cand > 0;

  // 2026-10-19 ユーザー「流れを 消す馬を決める → ◎〜▲の候補を決める → ◎〜▲を決める にしたい」で3行にした（mockup-323）。
  //   消す馬＝出馬表の絞り込み（143-spec）で馬を集め、消す馬を自分で押す。候補＝前の「絞り込み」（払う）。印はそのまま。
  //   行ごとに単独で始められ、1段終えるごとに次の段へ進むかを聞く
  const MENU_ICON = {
    keshi: '<span class="yfm-ic ks">✕</span>',
    swipe: '<span class="yfm-ic sw"><i>✕</i><i>✓</i></span>',
    mark: '<span class="yfm-ic mk">◎</span>',
  };
  const MENU_TXT = {
    keshi: { t: '消す馬', s: '条件で馬を集めて、消す馬を押す' },
    swipe: { t: '候補', s: '1頭ずつスワイプして、候補（✓）と消す馬を決める。上に払うと自分の激アツ' },
    mark: { t: '印', s: '✓の馬を2頭ずつ比べて、◎○▲を決める' },
  };
  // 行の右端の状態は文字でなく記号で出す（2026-09-18 ユーザー「まだ・先に消しとチェックは芸がない」）。
  //   3案から S2 に決定：絞り込みは何頭終えたかを輪と「3/16」で、済むと緑の✓。印は鍵 → ◎○▲ の丸が埋まっていく

  // 状態をひとつの言葉にまとめる（swipe: none/part/done、mark: lock/ready/part/done）
  function phase(st, which) {
    if (which === 'keshi') return st.kesi ? 'done' : 'none';
    if (which === 'swipe') return st.done ? 'done' : st.swiped ? 'part' : 'none';
    if (!canMark(st)) return 'lock';
    if (!st.got.length) return 'ready';
    return st.got.length >= Math.min(3, st.cand) ? 'done' : 'part';
  }
  const LOCK = '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.5" fill="currentColor"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" fill="none" stroke="currentColor" stroke-width="2.2"/></svg>';
  const CHECK = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const marks3 = (st) => `<span class="yfs-m3">${MARKS3.map((k) => `<i class="${st.got.includes(k) ? `on ${KCLS[k] || 'k1'}` : ''}">${k}</i>`).join('')}</span>`;
  const ring = (frac, done) => {
    const r = 10, c = 2 * Math.PI * r;
    return `<svg class="yfs-ring${done ? ' done' : ''}" viewBox="0 0 26 26" width="26" height="26" aria-hidden="true">
      <circle cx="13" cy="13" r="${r}" class="bg"/>
      <circle cx="13" cy="13" r="${r}" class="fg" stroke-dasharray="${(c * frac).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 13 13)"/>
      ${done ? `<circle cx="13" cy="13" r="${r + 1.5}" class="fill"/><g transform="translate(6.5 6.5)">${CHECK}</g>` : ''}</svg>`;
  };
  function statusHtml(st, which) {
    const ph = phase(st, which);
    if (which === 'keshi') return st.kesi ? `<span class="yfs-ks"><i>消</i><small>${st.kesi}頭</small></span>` : `<span class="yfs-rw">${ring(0, false)}<small>まだ</small></span>`;
    if (which === 'swipe') {
      return `<span class="yfs-rw">${ring(st.n / st.total, ph === 'done')}<small>${ph === 'done' ? '' : `${st.n}/${st.total}`}</small></span>`;
    }
    if (ph === 'lock') return `<span class="yfs-lock">${LOCK}</span>`;
    return marks3(st);
  }

  function mountEntry() {
    const list = document.querySelector('.race20 .mm-list');
    if (!list || list.querySelector('.yf-entry')) return;
    const box = document.createElement('div');
    box.className = 'yf-entry';
    // 137-spec（2026-10-07 ユーザー）: ボタンだけ。下の説明の行（「絞り込み → 印 の順に決めます」）も、
    // 絞り込みの後の「いまの予想：✓2・消0・◎」の行も外した（「これいらない」）
    box.innerHTML = '<button type="button" class="yf-btn" id="yf-go">予想をはじめる</button>';
    list.insertBefore(box, list.firstChild);
    box.querySelector('#yf-go').addEventListener('click', openMenu);
  }

  // 候補（前の「絞り込み」）：まだ印の無い馬だけを出す。済んだ馬の答えはそのまま持っていく（全頭済みなら、消以外の全頭をやり直し）。
  //   ◎○▲ が付いた馬は✓として持っていく（印は候補の後に決め直すため）。
  //   消の馬は出さない（2026-10-19：消す馬の段で消した馬を、もう一度払わせないため）。消を外すのは消す馬の段で
  //   inRoot＝消す馬の段から続けて入るとき（重ねた画面を開き直さない）
  function startSwipe(inRoot) {
    const m = loadMarks();
    const fin = (x) => x === '✓' || x === '消' || MARKS3.includes(x);
    const all = markState().done;
    const alive = H.filter((h) => m[h.number] !== '消');
    if (!alive.length) { toast('全部の馬が消になっています。消す馬の段で外してください'); return; }
    Q = all ? alive : alive.filter((h) => !fin(m[h.number]));
    if (inRoot) { S = { ...S, screen: 'swipe', idx: 0, page: 0, my: {}, step: 0, t: null, busy: false, unk: [], kx: [] }; UNDO = []; } else open('none');
    for (const h of H) { const x = m[h.number]; if (x === '消') S.my[h.number] = '消'; else if (!all && fin(x)) S.my[h.number] = '✓'; }
    go('swipe');
  }

  // ---------- 消す馬（2026-10-19 ユーザー決定・mockup-322/323） ----------
  //   出馬表と同じ絞り込みのシートで条件をかけ、合う馬を上に集める（外れた馬は薄く下へ）。消すかどうかは自分で1頭ずつ決める
  //   （ユーザー「消すかどうかは最終ユーザー判断」）。最初は何も付けない（案B）。開いた時に消が付いている馬だけは消のまま出す。
  //   馬名を押すと「1頭だけ見る」画面、右の丸を押すと消。行には、かけている条件のランクを2つまで（出馬表の評価の列と同じ）。
  //   条件は出馬表とは別に覚える（MmFilter の ys・race.js）
  function startKeshi() {
    const m = loadMarks();
    open('none');
    S.kx = H.filter((h) => m[h.number] === '消').map((h) => h.number);
    S.ky = 0;
    go('keshi');
  }
  const KF = () => (window.MmFilter && window.MmFilter.ready() ? window.MmFilter : null);
  function vKeshi() {
    const F = KF();
    const s = F ? F.get() : null;
    const on = !!(F && !F.isEmpty(s));
    const live = H;
    const hit = on ? live.filter((h) => F.match(h, s)) : live;
    const miss = on ? live.filter((h) => !hit.includes(h)) : [];
    const kx = new Set(S.kx);
    const chip = (c) => `<span class="yk-trk ${c.grade && c.grade !== '初' ? `t-${c.grade}` : 't-none'}">${esc(c.name)}${esc(c.grade || '—')}</span>`;
    const row = (h, out) => `<div class="yk-row${kx.has(h.number) ? ' k' : ''}${out ? ' out' : ''}">
        ${umaBox(h.number, h.gate)}
        <button type="button" class="yk-nm" data-act="kv" data-n="${h.number}"><b>${esc(h.name)}</b>
          <small>${esc(h.jockey || '')}　${h.odds != null ? `${h.odds.toFixed(1)}倍` : '—'} ${esc(h.popularity ?? '—')}人気</small></button>
        <span class="yk-rk">${on ? F.chips(h, s).map(chip).join('') : ''}</span>
        <span class="yk-ai">${esc(h.ability_mark || '')}</span>
        <button type="button" class="yk-mk" data-act="kx" data-n="${h.number}" aria-label="${esc(h.name)}を消す">消</button></div>`;
    const tags = on ? F.tags(s) : [];
    const sum = tags.length
      ? tags.map(([k, l]) => `<span class="yk-tag">${esc(l)}<button type="button" data-act="kfx" data-k="${esc(k)}" aria-label="${esc(l)}を外す">✕</button></span>`).join('')
      : `<span class="yk-tag none">条件なし（${live.length}頭）</span>`;
    const noRank = F && on && !F.hasRanks() ? '<div class="yk-note">このレースにはランクがありません。ランクの条件では全部の馬が残ります</div>' : '';
    // 全体を .yk で包む。下に払ってやめる受け口（bindPull）はこの箱に付け、描き直すたびに箱ごと作り直す
    //   （#yf-col に付けると、丸を押して描き直すたびに受け口が重なり、1頭だけ見る画面を払って閉じた時に「閉じますか？」まで出たため）
    return `<div class="yk">${head('1 / 3　消す馬', '消す馬を決める', 0)}
      <div class="yk-bar"><div class="yk-sum">${sum}</div>
        ${F ? `<button type="button" class="yk-btn" data-act="kf"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h12M4.5 8h7M7 13h2" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>絞り込み${tags.length ? `<span class="n">${tags.length}</span>` : ''}</button>` : ''}</div>
      <div class="yk-body" id="yk-body">${noRank}
        ${on ? `<div class="yk-hd">条件に合う ${hit.length}頭・消す馬の丸を押す</div>` : `<div class="yk-hd">${live.length}頭・消す馬の丸を押す</div>`}
        <div class="yk-box">${hit.map((h) => row(h, false)).join('') || '<div class="yk-none">合う馬はいません</div>'}</div>
        ${miss.length ? `<div class="yk-hd">条件の外 ${miss.length}頭・ここも押せば消せます</div><div class="yk-box">${miss.map((h) => row(h, true)).join('')}</div>` : ''}
      </div>
      <div class="yf-foot"><button type="button" class="yf-btn" data-act="kdone">${kx.size ? `${kx.size}頭を消して 次へ` : '消さずに 次へ'}</button></div></div>`;
  }
  // 消す馬の段を終える：押した馬に消を付け、押していない馬の消は外す（開いた時に付いていた消を外した場合）
  function keshiDone() {
    const kx = new Set(S.kx);
    S.unk = [];
    for (const h of H) {
      if (kx.has(h.number)) S.my[h.number] = '消';
      else { delete S.my[h.number]; S.unk.push(h.number); }
    }
    persist();
    go('kask');
  }
  function vKask() {
    const k = S.kx.length, rest = H.length - k;
    return `<div class="yk">${head('1 / 3　消す馬', '消す馬が決まりました', 100)}
      <div class="yf-mid">
        <div class="yf-big ks">✕</div>
        <div class="yf-cnt"><span class="c2">消 ${k}頭</span><span>残り ${rest}頭</span></div>
        <div class="q">${rest ? '候補を決めるに進みますか？' : '残りの馬がいません'}</div>
        <div class="s">${rest ? `消していない${rest}頭を1頭ずつスワイプして、候補（✓）を決めます` : '消す馬の段で、消を外すと候補に進めます'}</div>
      </div>
      <div class="yf-foot">
        ${rest ? '<button type="button" class="yf-btn" data-act="toswipe">候補を決める</button>' : ''}
        <button type="button" class="yf-btn ${rest ? 'text' : ''}" data-act="done">ここで終える（消だけ付ける）</button>
      </div></div>`;
  }

  // 印だけやり直す：いまの✓（と◎○▲）を候補にし、消はそのまま。前の◎○▲は、選び直さなければ✓に戻る
  function startMarkOnly() {
    const m = loadMarks();
    open('none');
    // 決まっている印は残し、まだの印から始める（◎が決まっていれば○から。2026-09-18 ユーザー指示）。
    //   3つとも決まっていれば、前と同じく◎から決め直す
    const all3 = MARKS3.every((k) => Object.values(m).includes(k));
    for (const h of H) {
      const x = m[h.number];
      if (MARKS3.includes(x) && !all3) S.my[h.number] = x;
      else if (x === '✓' || MARKS3.includes(x)) S.my[h.number] = '✓';
      else if (x === '消') S.my[h.number] = '消';
    }
    S.idx = H.length;
    startMark(nextStep(0));
  }

  function menuRow(st, which) {
    const dis = which === 'mark' && !canMark(st);
    const ph = phase(st, which);
    return `<button type="button" class="yfm-srow${dis ? ' dis' : ''}" data-menu="${which}" data-ph="${ph}"${dis ? ' aria-disabled="true"' : ''}>
      ${MENU_ICON[which]}
      <span class="yfm-tx"><b>${MENU_TXT[which].t}</b><small>${MENU_TXT[which].s}</small></span>
      <span class="yfm-st">${statusHtml(st, which)}</span>
    </button>`;
  }

  // 下からのシート：「予想をやめますか？」のシートと同じ作り。2行とキャンセル
  let MENU = null;
  function openMenu() {
    if (MENU) return;
    const st = markState();
    haptic();
    const bg = document.createElement('div');
    bg.className = 'yfm-bg';
    bg.innerHTML = `<div class="yfm-sheet">
      <div class="yfm-grp"><div class="yfm-hd">予想をはじめる</div>${menuRow(st, 'keshi')}${menuRow(st, 'swipe')}${menuRow(st, 'mark')}</div>
      <button type="button" class="yfm-cancel" data-menu="cancel">キャンセル</button></div>`;
    document.body.appendChild(bg);
    document.body.style.overflow = 'hidden';
    MENU = bg;
    bg.addEventListener('click', onMenuClick);
  }
  function onMenuClick(e) {
    const b = e.target.closest('[data-menu]');
    if (!b) { if (e.target === MENU) closeMenu(); return; }
    if (b.dataset.menu === 'cancel') { closeMenu(); return; }
    if (b.classList.contains('dis')) {
      // 選べない行は小さく揺らす
      if (b.animate) b.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(0)' }], { duration: 260 });
      return;
    }
    closeMenu(true);
    if (b.dataset.menu === 'keshi') startKeshi();
    else if (b.dataset.menu === 'swipe') startSwipe();
    else startMarkOnly();
  }
  function closeMenu(now) {
    if (!MENU) return;
    const el = MENU;
    MENU = null;
    document.body.style.overflow = '';
    if (now) { el.remove(); return; }
    el.classList.add('out');
    setTimeout(() => el.remove(), 240);
  }

  // ---------- 重ねる画面 ----------
  // first='view' は「1頭だけ見る」（2026-09-21 ユーザー指示）。出馬表などで馬名を押したときに開く。
  //   中身と並びは絞り込みの札と同じで、払って決める動きだけ無い（S.view で分かれる）
  let pageY = 0;   // この画面を開く前に見ていたページの高さ（閉じたときに戻す）
  function open(first = 'swipe', horse = null) {
    if (first === 'swipe') Q = H;
    if (first === 'view') Q = [horse];
    S = { screen: first === 'view' ? 'view' : 'swipe', idx: 0, page: 0, my: {}, step: 0,
          t: null, busy: false, view: first === 'view' };
    UNDO = [];
    // 重ねている間は後ろのページを止める。閉じたときは、開く前に見ていた高さへ戻す
    //   （2026-09-21：閉じるとページの先頭に戻るという指摘。overflow:hidden だけでは位置が
    //    残らないので、本番の lockPageScroll と同じ「位置を覚えて戻す」に合わせた）
    pageY = window.scrollY || window.pageYOffset || 0;
    root = document.createElement('div');
    root.className = 'yf';
    root.innerHTML = '<div class="yf-col" id="yf-col"></div>';
    document.body.appendChild(root);
    // 重ねる画面の大きさが変わったら収め直す。window の resize が来ないブラウザ（アプリの中のブラウザなど）でも
    //   見える高さの変化を拾うため（2026-10-07 ユーザー「スクロールしなきゃいけないケースがあった」）
    //   ResizeObserver が動かない時に備えて、0.4秒ごとに高さを見比べる（変わった時だけ収め直す・軽い）
    if (window.ResizeObserver) { rootRO = new ResizeObserver(() => refit()); rootRO.observe(root); }
    let lastH = root.clientHeight;
    rootPoll = setInterval(() => { if (root && root.clientHeight !== lastH) { lastH = root.clientHeight; refit(); } }, 400);
    document.body.style.overflow = 'hidden';
    // 後ろのページは開く前の高さのまま止める。下に払って閉じるとき背景が透けて見えるので、
    //   先頭ではなく開く前の位置が見えるように（2026-10-10）。close() が元に戻す
    document.body.style.top = `-${pageY}px`;
    document.body.classList.add('yf-open');
    root.addEventListener('click', onClick);
    if (first === 'swipe' || first === 'view') go(S.screen);
  }

  // 流れで決めたものを、その場で保存する（2026-09-28 ユーザー「スワイプ時点でチェックや消しを保存してほしい」）。
  //   前は最後まで終えたとき（close(true)）にだけ保存していたので、印の途中でやめると絞り込みから全部やり直しになった。
  //   呼ぶのは ①1頭払うごと ②◎○▲が1つ決まるごと ③最後まで終えたとき。
  //   上書きするのは S.my に入っているものだけ（消・✓・◎○▲）。◎○▲は1頭までなので他の馬からは外す
  let SAVED = false;   // この回で1つでも保存したか。やめたときに一覧を描き直すかどうかに使う
  function persist() {
    if (!S || S.view) return;
    const m = loadMarks();
    for (const n of S.unk || []) if (m[n] === '消') delete m[n];
    for (const [n, mk] of Object.entries(S.my)) {
      if (MARKS3.includes(mk)) for (const k of Object.keys(m)) if (m[k] === mk) delete m[k];
      m[n] = mk;
    }
    saveMarks(m);
    SAVED = true;
  }

  function close(apply) {
    if (DV && !apply) { closeDetail(); return; }   // 比べる画面から開いた「1頭だけ見る」は、比べる画面へ戻す
    if (apply || SAVED) {
      persist();
      // 途中でやめたときも、ここまでの答えは残っているので一覧を描き直す（出馬表の「自分」の列に出すため）
      try { sessionStorage.setItem('yf-back', apply ? '1' : 'kept'); } catch (e) { /* なくても動く */ }
      location.reload();   // 本番の一覧を印つきで描き直させる
      return;
    }
    if (rootRO) { rootRO.disconnect(); rootRO = null; }
    clearInterval(rootPoll); rootPoll = null;
    root.remove(); root = null; viewSrc = null;
    document.body.style.top = '';   // open() でずらした分を戻す（すぐ下で同じ高さへスクロールし直す）
    document.body.style.overflow = '';
    document.body.classList.remove('yf-open');
    window.scrollTo(0, pageY);   // 開く前に見ていた高さへ戻す（2026-09-21）
  }

  function go(name) {
    S.screen = name;
    const col = document.getElementById('yf-col');
    col.classList.remove('enter'); void col.offsetWidth; col.classList.add('enter');
    render();
  }

  function render() {
    const col = document.getElementById('yf-col');
    // ページをめくっただけなら、後ろの札（次の馬）は描き直さずに残す
    const oldBack = document.getElementById('yf-back');
    const keepBack = S.screen === 'swipe' && oldBack && Number(oldBack.dataset.n) === (Q[S.idx + 1] || {}).number ? oldBack : null;
    const keepLater = S.screen === 'swipe' ? [...document.querySelectorAll('.yf-card.later')] : [];
    col.innerHTML = { swipe: vSwipe, view: vSwipe, keshi: vKeshi, kask: vKask, ask: vAsk, duel: (m225On() ? vTenbin : vCompare), marked: vMarked }[S.screen]();
    if (S.screen === 'swipe' || S.screen === 'view') {
      fitPage();
      const deck = document.getElementById('yf-deck');
      if (keepBack) deck.insertBefore(keepBack, document.getElementById('yf-card'));
      keepLater.forEach((x) => deck.insertBefore(x, deck.firstChild));
      bindCard();
      // 次の後ろの札は、切り替えが済んでから描く（1頭だけ見るときは後ろが無い）
      if (S.screen === 'swipe') fillBack();
    // 払う受け口は描いた箱（.ap・.yk）にだけ付ける。#yf-col に付けると描き直しても残り続け、
    //   印の途中で開いた「1頭だけ見る」を下に払って閉じた時にも「予想をやめますか？」が出ていた（2026-10-24 ユーザー指摘）。
    //   そのため「候補が決まりました」「◎ が決まりました」も消す馬と同じく .yk で包んだ
    } else bindPull(col.querySelector('.ap, .yk'));
    if (S.screen === 'keshi') { const b = document.getElementById('yk-body'); if (b) b.scrollTop = S.ky || 0; }
  }

  // ---------- 戻る（2026-10-13 ユーザー「絞り込みと印について、ミスった場合の戻る機能を実装したい」→ mockup-295 の案A） ----------
  //   1手（1頭払う／印で1頭選ぶ）ごとに、その手の前の形を丸ごと積む。戻るは1つ取り出して、その画面を描き直す。続けて押せば何手でも戻る。
  //   保存（mymark）は1手ごとに書いているので、手の前の保存の中身も一緒に積み、戻すときに書き戻す。
  //   印の1回目で戻ると、絞り込みの最後の1頭に戻る（「絞り込みが終わりました」「◎が決まりました」は手ではないので飛ばす）。
  //   積むのは開いている間だけ。閉じて開き直した後は、前の回の手には戻れない。自分の激アツ（上に払う）は積まない（別の保存）。
  let UNDO = [];
  function pushUndo(label) {
    UNDO.push({ s: JSON.parse(JSON.stringify({ ...S, busy: false })), q: Q.slice(), marks: loadMarks(), label });
  }
  //   on＝後ろの札に描くとき。後ろの札は1頭払った後に前へ出る（作り直さない）ので、その時にはもう戻れる
  const undoBtn = (on = false) => (S && !S.view
    ? `<button type="button" class="yf-undo" data-act="undo"${on || UNDO.length ? '' : ' disabled'}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 L2.5 7 L6 10.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 7 H10 A3.5 3.5 0 0 1 10 14 H8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>戻る</button>`
    : '');
  function undo() {
    if (!UNDO.length || (S && S.busy)) return;
    const u = UNDO.pop();
    const n = u.s.screen === 'swipe' ? u.q[u.s.idx].number : null;
    const dir = n != null && S.my[n] === '✓' ? 1 : -1;   // 払った向き（残す＝右・消す＝左）から札を戻す
    const fromSwipe = S.screen === 'swipe';
    S = u.s; Q = u.q; S.promote = false;
    saveMarks(u.marks); SAVED = true;
    document.querySelectorAll('.yf-card.later').forEach((x) => x.remove());   // 先に作っておいた札は、戻した後の並びで作り直す
    haptic();
    go(S.screen);
    if (S.screen === 'swipe' && fromSwipe && !apReduce()) {
      const c = document.getElementById('yf-card');
      if (c) c.animate([{ transform: `translateX(${dir * window.innerWidth * 1.1}px) rotate(${dir * 14}deg)`, opacity: 0.4 }, { transform: 'none', opacity: 1 }],
        { duration: 380, easing: EASE_IOS });
    }
    toast(`戻しました：${u.label}`);
  }

  // ---------- 下に払ってやめる（印の画面・見出しの画面。2026-10-13 mockup-295） ----------
  //   絞り込みの札と同じく、120px か速く払うと少し下げたまま「予想をやめますか？」。キャンセルで元へ戻す。
  //   比べる表（縦に動かす画面）は、いちばん上まで動かした状態でさらに下へ引いた時だけ払う（iPhone の下から出る画面と同じ）。
  //   指は touch、マウスは pointer で受ける（指で縦に動かす画面では pointer が途中で取り消されるため）
  function bindPull(el) {
    if (!el) return;
    const sc = el.querySelector('#ap-body, #yk-body');   // yk-body＝消す馬の一覧
    let y0 = null, x0 = 0, dy = 0, t0 = 0, axis = '', moved = false, tl = [];
    const start = (x, y, target) => {
      // 天秤の段を押して出た比べるシート（.tb-sheet-bg）が開いている間は、払うとシートだけ閉じる（2026-10-17 ユーザー指示）
      if (document.querySelector('.yf-sheet-bg, .tb-sheet-bg') || (S && S.busy)) return;
      if (sc && sc.contains(target) && sc.scrollTop > 0) return;
      y0 = y; x0 = x; dy = 0; t0 = performance.now(); axis = ''; moved = false; tl = [];
    };
    const move = (x, y, ev) => {
      if (y0 == null) return;
      const ddx = x - x0, ddy = y - y0;
      if (!axis && Math.hypot(ddx, ddy) > 8) axis = Math.abs(ddy) > Math.abs(ddx) && ddy > 0 && !(sc && sc.scrollTop > 0) ? 'y' : 'x';
      if (axis !== 'y') return;
      if (ev && ev.cancelable) ev.preventDefault();
      if (!moved) { el.classList.remove('enter'); el.style.transition = 'none'; }
      moved = true; dy = Math.max(0, ddy);
      tl.push([performance.now(), dy]); if (tl.length > 5) tl.shift();
      el.style.transform = `translateY(${dy.toFixed(1)}px)`;
    };
    const end = () => {
      if (y0 == null) return;
      y0 = null;
      if (axis !== 'y' || !moved) return;
      PULL_AT = performance.now(); PULL_EL = el;
      const a = tl[0], b = tl[tl.length - 1];
      const vy = a && b && b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
      el.style.transition = 'transform .36s cubic-bezier(.32,.72,0,1)';
      const home = () => { el.style.transform = ''; };
      if (dy > 120 || vy > 0.9) { el.style.transform = 'translateY(40px) scale(.97)'; quitSheet(home); } else home();
    };
    el.addEventListener('touchstart', (e) => { const t = e.touches[0]; if (e.touches.length === 1) start(t.clientX, t.clientY, e.target); else y0 = null; }, { passive: true });
    el.addEventListener('touchmove', (e) => { const t = e.touches[0]; move(t.clientX, t.clientY, e); }, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button === 0) start(e.clientX, e.clientY, e.target); });
    el.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') move(e.clientX, e.clientY, null); });
    el.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') end(); });
  }
  // 払った指を離した時の click（下の「この馬を選ぶ」・段の行・馬名など）は飲み込む。
  //   天秤の「選ぶ」などは document で先に受けているので、それより先（ここ）に置いた document の受け口で止める
  //   飲み込むのは払った画面の中だけ。すぐ出る「やめますか？」の「続ける」は飲み込まない
  let PULL_AT = 0, PULL_EL = null;
  document.addEventListener('click', (e) => {
    if (performance.now() - PULL_AT < 500 && PULL_EL && PULL_EL.contains(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);

  // 1ページを画面の高さに収める（2026-09-17 ユーザー「縦スクロールせずに1画面に収めたい」）。
  //   中身が札より長いときは、中身ごと縮めて収める（字の大きさの比は変えない）。全戦績は縮めずに、入るだけの行でページを分ける（2026-09-25 から。前は全戦績だけ縦に動かして見ていた＝同日決定・案B）
  // ---------- 金の枠（2026-09-24・試作 mockup-217） ----------
  //   ユーザー「自分がどこを見ていいと思ったのかを記録したい。タップすればその部分を金色の枠線で囲む」。
  //   絞り込みの札の部品を長押しすると金の枠が付き、もう一度長押しすると外れる。記録は gold:{race_id} に端末の中だけで残す。
  //   2026-09-28 から、押すだけ（タップ）ではなく長押し（GOLD_HOLD_MS）でスタンプを押すように付ける（ユーザー指示）
  //   押せる単位（GOLD_UNIT）は輪1つ・マス1つ・過去走の1行などの小さいまとまり。コース適性の山（.ax-hit）は除く
  const GOLD_KEY = `gold:${raceId}`;
  const GOLD_UNIT = [
    // 基本：オッズ・人気・調教・今日の脚質／コース適性のマス／レースの型の地図の6つの札（2026-10-13 作り替え）
    //   （.b-car・.ax-o・.rt-ta・.rt-m は前の形の部品。前の形で公開したページのために残す）
    '.b-od', '.b-car', '.ax-u', '.ax-o', '.rt-ta', '.rt-m', '.rt2-lb',
    // コース：点数のまとめ／表彰台の1段／前走コース・騎手・種牡馬・調教師・母父の各行
    '.e5s', '.e5-ps', '.e5-row',
    // 展開：上の3つ（馬場・勝ちタイム・逃げ）／ペース・脚質・内外の各行／枠の行／脚質の列（下の札）
    '.tk3-u', '.tk3-r', '.tk3-gt', '.tk3-zl > span',
    // 直近5走：1走ぶんの札
    '.s1-card',
    // 前走〜5走前：レースの札／着順の札／コーナーごとの位置の図／上がり／800m通過・決着／条件の列（馬場・間隔・騎手…）
    '.rp-race', '.rp-hero', '.pp-fig', '.pp-row', '.pp-flow > *', '.gd-col',
    // 全戦績：1走ぶんの行
    '.al-row',
    // ランクの画面：ランクの札（総合・札の1行）
    '.m225-t',
  ].join(',');
  // 部品の外側を押したときに、どの部品として扱うか（押した場所 → 部品）
  //   ・展開の地図：押した位置の脚質の列 → 下の脚質の札
  //   ・過去走の条件の表：押したマスの列 → その列ぜんぶ（.gd-col）
  function goldAlias(target, pe) {
    const map = target.closest('.tk3-map');
    if (map) {
      const zb = [...map.querySelectorAll('.tk3-zb')];
      const x = goldAlias.x;
      const i = zb.findIndex((z) => { const r = z.getBoundingClientRect(); return x >= r.left && x < r.right; });
      const zl = pe.querySelectorAll('.tk3-zl > span');
      return i >= 0 ? zl[i] || null : null;
    }
    const grid = target.closest('.e-grid');
    if (grid) {
      const cell = target.closest('.e-grid > *');
      const col = cell && cell.style.gridColumnStart;
      return col ? grid.querySelector(`.gd-col[data-col="${col}"]`) : null;
    }
    return null;
  }
  // 過去走の条件の表は、列が1つの箱になっていない（マスが grid に直接並ぶ）ので、列ごとに透明な箱を敷く
  function goldCols(pe) {
    pe.querySelectorAll('.e-grid').forEach((grid) => {
      if (grid.querySelector('.gd-col')) return;
      const cells = [...grid.children];
      const cols = [...new Set(cells.map((c) => Number(c.style.gridColumnStart)).filter((n) => n >= 2))];
      // 下の端の線の番号（マスの行の終わりのうち一番下）。'auto' や空は数えない
      const last = Math.max(2, ...cells.flatMap((c) => [Number(c.style.gridRowStart) + 1, Number(c.style.gridRowEnd)]).filter(Number.isFinite));
      cols.forEach((n) => {
        const box = document.createElement('i');
        box.className = 'gd-col';
        box.dataset.col = String(n);
        box.style.cssText = `grid-row:1 / ${last};grid-column:${n}`;
        box.dataset.txt = cells.filter((c) => Number(c.style.gridColumnStart) === n && !c.classList.contains('e-hitbg'))
          .map((c) => (c.innerText || c.textContent || '').trim()).filter(Boolean).join(' ');
        grid.insertBefore(box, grid.firstChild);
      });
    });
  }
  // 展開の地図の列：下の脚質の札に金が付いていたら、その列にも薄く付ける
  function goldTwins(pe) {
    const zb = [...pe.querySelectorAll('.tk3-map .tk3-zb')];
    const zl = [...pe.querySelectorAll('.tk3-zl > span')];
    //   列の地（.tk3-zb）は薄く透かしてあるので、そこに枠を描くと枠まで薄くなる。同じ位置に別の箱を重ねて描く
    pe.querySelectorAll('.gd-zbox').forEach((x) => x.remove());
    zb.forEach((z, i) => {
      if (!(zl[i] && zl[i].classList.contains('gd-on'))) return;
      const box = document.createElement('i');
      box.className = 'gd-zbox';
      box.style.cssText = `left:${z.offsetLeft}px;top:${z.offsetTop}px;width:${z.offsetWidth}px;height:${z.offsetHeight}px`;
      z.parentElement.insertBefore(box, z.nextSibling);
    });
  }
  // 端末に保存できない画面（保存を禁じた枠の中など）では、開いている間だけ覚えておく（GOLD_MEM）
  let GOLD_MEM = null;
  function goldLoad() {
    if (GOLD_MEM) return JSON.parse(JSON.stringify(GOLD_MEM));
    try { return JSON.parse(localStorage.getItem(GOLD_KEY)) || {}; } catch (e) { return {}; }
  }
  function goldSave(g) {
    try { localStorage.setItem(GOLD_KEY, JSON.stringify(g)); GOLD_MEM = null; } catch (e) { GOLD_MEM = g; }
  }
  // ランクの1ページの札の名前（総合＝'総合'・札の1行＝rankcard の札の名前）
  const goldCard = (u) => (u.dataset.i === 'total' ? '総合' : u.dataset.k || null);
  const pgKey = (pg) => (pg ? `${pg.k}${pg.i != null ? pg.i : ''}` : '');
  // 全戦績は何ページかに分かれる（2026-09-25）。金は「何ページ目の何行目」ではなく「何走目か」で覚える
  //   （切れ目は画面の高さで変わるため。分ける前に付けた金も、1ページ目から数えた位置なのでそのまま合う）
  const goldOff = (pg) => (pg && pg.k === 'all' ? pg.from : 0);
  const goldLabel = (pg) => (pg.k === 'all' ? pg.label.replace(/（\d+\/\d+）$/, '') : pg.label);
  // ページの中の押せる部品。入れ子になったときは外側だけを数える（内側は外側の一部として扱う）
  function goldUnits(pe) {
    const all = [...pe.querySelectorAll(GOLD_UNIT)];
    return all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
  }
  // 表示している文字（後で印の画面や振り返りに並べるため）。空白を詰めて、長すぎるものは切る
  //   ・型べつ成績のマスは、行（スロー／平均／ハイ）と列（前残り／差し追込）の名前を前に付ける
  //   ・コーナーごとの位置の図は、数字が全部読まれてしまうので、この馬の位置だけを「4→4→5→5→3着」の形にする
  function goldText(el) {
    let t = el.dataset.txt || el.innerText || el.textContent || '';
    if (el.matches('.rt-m')) {
      const g = el.parentElement;
      const ch = [...g.querySelectorAll('.rt-ch')].map((x) => x.textContent.trim());
      const rh = [...g.querySelectorAll('.rt-rh')].map((x) => x.textContent.trim());
      const i = [...g.querySelectorAll('.rt-m')].indexOf(el);
      if (ch.length && i >= 0) t = `${rh[Math.floor(i / ch.length)] || ''}×${ch[i % ch.length] || ''} ${t}`;
    }
    if (el.matches('.pp-fig')) {
      const me = [...el.querySelectorAll('.pq-tm')].map((x) => x.textContent.trim()).filter(Boolean);
      if (me.length) t = `${me.join('→')}着`;
    }
    t = t.replace(/\s+/g, ' ').trim();
    return t.length > 80 ? `${t.slice(0, 80)}…` : t;
  }
  // そのページの見出し（例：コース適性・レースの型べつ成績）。見つからなければ空
  function goldHead(el) {
    //   コース適性とレースの型は1枚のカードに入っているので、かたまりごとの名前（data-gold-head）を先に見る（2026-10-13）
    const gh = el.closest('[data-gold-head]');
    if (gh) return gh.dataset.goldHead;
    const card = el.closest('.h-card, .card, section');
    const h = card && card.querySelector('.h-t, h2, h3, h4');
    return h && h !== el && !el.contains(h) ? goldText(h).slice(0, 20) : '';
  }
  // 描いたページに、その馬・そのページの金を付け直す（ページをめくる・後ろの札を作るたびに呼ばれる）
  function goldPaint(pe, pg) {
    const cardEl = pe.closest('.yf-card');
    const num = cardEl && cardEl.dataset.n ? Number(cardEl.dataset.n) : (Q[S.idx] || {}).number;
    // 「1頭だけ見る」画面でも金の枠は出す（見るだけ。押しても付け外ししない＝goldTap は絞り込みのときだけ呼ばれる）。
    //   2026-09-25 ユーザー「金の枠もこの画面で出るようにして」（比べる画面の馬名・直近5走の札から開いたとき）
    goldCols(pe);
    const units = goldUnits(pe);
    units.forEach((u) => u.classList.add('gd-u'));
    const mine = (goldLoad()[num] || []).filter((x) => x.page === pgKey(pg));
    mine.forEach((x) => {
      const u = x.card ? units.find((v) => goldCard(v) === x.card) : units[x.idx - goldOff(pg)];
      if (u) u.classList.add('gd-on');
    });
    goldTwins(pe);
  }
  // 長押しで金を付ける（2026-09-28）。GOLD_HOLD_MS 押し続けたら付く。
  //   GOLD_CHARGE_MS までは何も出さない（ふつうのタップや払い始めで枠がちらつかないように）。
  //   動きは試作 mockup-223 の4案から「D 金箔」に決定（同日ユーザー。A はんこ・B 印鑑・C ドンは不採用）：
  //   ① 構える：押している間に部品へ金色のゆらめき（.gd-heat）が広がり、だんだん濃くなる。部品は少し沈む
  //   ② 押す：ぱっと光って（.gd-flash）金箔が貼られる＝本物の枠（.gd-on）。部品は小さくへこんで跳ね返る。ここで振動
  //   ③ 光の筋（.gd-band）が左から右へ走り、四隅と上の真ん中で星（.gd-star）が5つまたたく
  //   外すときは、枠が灰色に冷めて（.gd-ash）広がりながら消える
  //   次の段へは時計（setTimeout）で進める。動きの終わりの知らせは画面が隠れている間は来ないため
  const GOLD_T = 1;   // 動きの長さの倍率（試作 mockup-223 の「ゆっくり」で 4 にする）
  const GOLD_HOLD_MS = 450 * GOLD_T;
  const GOLD_CHARGE_MS = 120 * GOLD_T;
  const gdCalm = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } };
  const gdLater = (ms, fn) => setTimeout(fn, ms * GOLD_T);
  // 押した場所の部品（金を付けられる所でなければ null）
  //   pe を渡すと、そのページの中で探す（札の裏＝m225Open の中身。2026-09-29）
  function goldUnitAt(target, clientX, pe = document.getElementById('yf-page')) {
    if (!pe || !pe.contains(target)) return null;
    const units = goldUnits(pe);
    goldAlias.x = clientX;
    const u = goldAlias(target, pe) || units.find((x) => x.contains(target));
    return u && units.includes(u) ? u : null;
  }
  // 画面のいちばん上に箱を重ねる（部品の大きさ・並びは動かさない）。途中で止まっても残らないように、時間が来たら外す
  function goldFixed(cls, x, y, w, h) {
    const el = document.createElement('i');
    el.className = cls;
    el.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 5000 * GOLD_T);
    return el;
  }
  function goldBox(u, cls) {
    const r = u.getBoundingClientRect();
    return r.width && r.height ? goldFixed(cls, r.left, r.top, r.width, r.height) : null;
  }
  // 動きを使わない形（動きを減らす設定の端末）。付け外しだけする
  function goldPlain(u, on) { u.classList.toggle('gd-on', on); }
  // ① 構える。やめたら fx.cancel()
  function goldRaise(u) {
    const on = u.classList.contains('gd-on');
    const dur = GOLD_HOLD_MS - GOLD_CHARGE_MS;
    const fx = { ua: null, heat: null, cancel() {
      if (fx.ua) fx.ua.cancel();
      const h = fx.heat;
      if (h) { h.animate([{ opacity: getComputedStyle(h).opacity }, { opacity: 0 }], { duration: 160 * GOLD_T, fill: 'forwards' }); gdLater(160, () => h.remove()); }
    } };
    if (gdCalm() || !u.animate) return fx;
    fx.ua = u.animate([{ transform: 'scale(1)' }, { transform: 'scale(.975)' }], { duration: dur, easing: 'ease-in-out', fill: 'forwards' });
    if (on) return fx;   // 外すときは沈むだけ
    fx.heat = goldBox(u, 'gd-heat');
    if (fx.heat) {
      fx.heat.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur, easing: 'ease-in', fill: 'forwards' });
      fx.heat.animate([{ backgroundPosition: '0% 50%' }, { backgroundPosition: '200% 50%' }], { duration: 900 * GOLD_T, iterations: Infinity });
    }
    return fx;
  }
  // ②③ 押す。光った瞬間に land() を呼ぶ
  function goldSlam(u, fx, land) {
    if (fx && fx.ua) fx.ua.cancel();
    const r = u.getBoundingClientRect();
    const heat = fx && fx.heat;
    u.animate([{ transform: 'scale(.975)' }, { transform: 'scale(.95)', offset: 0.25 }, { transform: 'scale(1.015)', offset: 0.6 }, { transform: 'none' }],
      { duration: 380 * GOLD_T, easing: 'ease-out' });
    gdLater(60, () => {
      land();
      haptic();
      if (heat) { heat.getAnimations().forEach((a) => a.cancel()); heat.remove(); }
      if (!r.width) return;
      const flash = goldFixed('gd-flash', r.left, r.top, r.width, r.height);
      flash.animate([{ opacity: 0.95 }, { opacity: 0 }], { duration: 320 * GOLD_T, easing: 'ease-out', fill: 'forwards' });
      gdLater(320, () => flash.remove());
      // 光の筋：部品の形で切り抜いた箱の中を、左から右へ
      const clip = goldFixed('gd-clip', r.left, r.top, r.width, r.height);
      const band = document.createElement('i');
      band.className = 'gd-band';
      clip.appendChild(band);
      band.animate([{ transform: 'translateX(-64px) skewX(-20deg)' }, { transform: `translateX(${r.width + 64}px) skewX(-20deg)` }],
        { duration: 560 * GOLD_T, delay: 120 * GOLD_T, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' });
      gdLater(700, () => clip.remove());
      // 星：四隅と上の真ん中
      [[r.left, r.top], [r.right, r.top], [r.right, r.bottom], [r.left, r.bottom], [r.left + r.width / 2, r.top]].forEach(([x, y], k) => {
        const sz = k === 4 ? 16 : 22;
        const st = goldFixed('gd-star', x - sz / 2, y - sz / 2, sz, sz);
        st.animate([
          { transform: 'scale(0) rotate(0deg)', opacity: 1 }, { transform: 'scale(1.2) rotate(45deg)', opacity: 1, offset: 0.4 },
          { transform: 'scale(0) rotate(90deg)', opacity: 0 },
        ], { duration: 520 * GOLD_T, delay: (150 + k * 70) * GOLD_T, easing: 'ease-out', fill: 'both' });
        gdLater(700 + k * 70, () => st.remove());
      });
    });
  }
  // 外す：枠が灰色に冷めて、広がりながら消える
  function goldPeel(u, fx) {
    if (fx && fx.ua) fx.ua.cancel();
    const ash = goldBox(u, 'gd-ash');
    u.classList.remove('gd-on');
    u.animate([{ transform: 'scale(.975)' }, { transform: 'none' }], { duration: 300 * GOLD_T, easing: 'ease-out' });
    if (ash) {
      ash.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.06)' }], { duration: 360 * GOLD_T, easing: 'ease-out', fill: 'forwards' });
      gdLater(360, () => ash.remove());
    }
    haptic();
  }
  // ---------- ランクの札（絞り込みの画面・2026-09-29。試作 mockup-225 の「G」） ----------
  //   絞り込みは、5つの段（馬の力・条件・状態・人と血統・コースの傾向）のランクを並べた1ページ。
  //   段を押すと中の札が開き（同じ段をもう一度押すとたたむ・開くのは一度に1つ）、札を押すと札が裏返ってその段の詳しいページ（今の1頭だけ見る画面のページ）が出る。
  //   裏返ったあとは画面のどこを押しても表に戻る。長押しで金の枠を付ける（上の goldTap・部品は .m225-t）。
  //   数字は画面で計算しない。公開データ data/races/{race_id}.json の horses[].rankcard（総合点 p・順位 rank・段の点とランク groups・札のランク・少・表示 cards）と
  //   rankcard_meta.cards（総合点の重みがある札の名前。これに無い札に「点外」を付ける）をそのまま使う。
  //   rankcard が無いレース（作り始める前の公開）は、絞り込みも今までの10ページのまま出す（m225On が偽）。
  //   例外：rankcard-1 の公開分は「流れ」の札が rankcard に入っていないので、そのときだけ 3着以内率の線で S〜D をここで付ける
  const M225_R = ['S', 'A', 'B', 'C', 'D'];
  const M225_FLOW_LINE = [0.65, 0.43, 0.20, 0.10];   // 流れの札の S・A・B・C の下限（3着以内率）
  // 段のランク＝その画面に出している札のランク（「初」を除く）の平均（2026-10-06 ユーザー「細かいランクを合計してトータルランクがどうなのか
  //   みないと表示してる意味がない」）。線は rankcard_meta.group_grade.avg_lines（公開データ側 keiba_rankcard.group_grade_of と同じ・S/A/B/C の下限）。
  //   画面で取り直すのは、枠・脚質のように画面のランクが rankcard の札と違うことがあるため（見えている札とそろえる）。
  //   group_grade が avg でない公開分は rankcard.groups の値のまま
  const M225_PT = { S: 5, A: 4, B: 3, C: 2, D: 1 };
  const m225AvgGrade = (h, gname, grades) => {
    const gg = (site.rankcard_meta || {}).group_grade || {};
    const stored = ((((h.rankcard || {}).groups) || {})[gname] || {}).grade || null;
    if (gg.method !== 'avg' || !Array.isArray(gg.avg_lines) || gg.avg_lines.length !== 4) return stored;
    const ps = grades.map((g) => M225_PT[g]).filter((v) => v != null);
    if (!ps.length) return stored == null ? null : '初';
    const avg = ps.reduce((a, b) => a + b, 0) / ps.length;
    const i = gg.avg_lines.findIndex((t) => avg >= t - 1e-9);
    return i < 0 ? 'D' : M225_R[i];
  };
  const M225_THIN_RUNS = 2;                           // 流れの札の「少」（走数がこれ以下）
  const M225_GROUPS = [
    ['馬の力', '最近の走り（勝ち馬との差・クラスで補正）'],
    ['条件', 'この馬が同じ条件で好走した割合'],
    ['状態', '追い切りの評価'],
    ['人と血統', 'このコースで3着以内に来た割合'],
    ['コースの傾向', 'このコースで、その枠・脚質・前走コース組の馬が来た割合'],
  ];
  const M225_GC = { 馬の力: 'g4', 条件: 'g1', 状態: 'g5', 人と血統: 'g2', コースの傾向: 'g3' };   // 段の色（css の .g1〜.g5）
  const M225_STYLE = { 逃: '逃げ', 先: '先行', 差: '差し', 追: '追込' };
  const M225_OPEN = {};    // 開いている段（馬番ごと）。null＝全部たたむ
  const M225_ITEMS = {};   // 馬番ごとの札の並び（押した札を引くのに使う）
  // 全頭に rankcard があるレースだけ、ランクの画面にする
  const m225On = () => Boolean(site.rankcard_meta && H.length && H.every((x) => x.rankcard));
  const m225Zone = (n, f) => { n = Number(n); f = Number(f); if (!n || !f || f < 2) return null; const p = (n - 1) / (f - 1); return p <= 1 / 3 ? '内' : p <= 2 / 3 ? '中' : '外'; };
  // 総合点の重みが無い札（rankcard_meta.cards に名前が無い）
  const m225NoScore = (x) => Boolean(x.key && !(site.rankcard_meta.cards || []).includes(x.key));
  // 枠・脚質の札のランクは、展開のページ（race.js の renderLeg20・枠の等級）と同じ値を写す（2026-09-29 ユーザー「ランクが見る場所で違うのは混乱を招く」）。
  //   rankcard の枠・脚質は別の数字（自前の集計）で作っていて、同じ物差しにしても元の数字が違うのでそろわない（ml/SCOREBOARD.md §2.126）。
  //   写すのは表示のランクと数字だけ。展開のページに値が無ければ rankcard の値を出す（段のランク・総合点は、写した後の表示の札から画面で出す）
  const M225_GATE_CUTS = [0.889, 0.974, 1.034, 1.106];   // race.js の GATE_CUTS と同じ（変えるときは両方）
  const M225_STYLE_KEY = { 逃げ: '逃', 先行: '先', 差し: '差', 追込: '追' };   // race.js の PACE_STYLE_KEY と同じ
  //   数字は印を決める画面（天秤）と同じ「その枠・脚質の3着以内率・平均」の形で「22%・平均21%」と出す（2026-09-29 ユーザー。前は枠だけ「全枠平均の1.06倍」）。
  //   頭の「3着以内」は付けない（札の幅 375px で「3着以内 22%・平均21%」が切れた。段の説明が「来た割合」）。
  //   脚質：展開のページの3着以内率と、ランクの物差しの全コースの同じ脚質の平均（baseline）。
  //   枠：展開のページは倍しか持たないので、倍 × このコースの全馬の3着以内率（rankcard の course_rate）で割合に直す。平均＝course_rate
  // 脚質の字（2026-10-19 ユーザー決定・mockup-336・137-spec §18）。race.js の LEG_ABS_CUTS・legAbsGrade・legRelArrow と同じ（変えるときは両方）
  const LEG_ABS = [[40, 'S'], [30, 'A'], [20, 'B'], [10, 'C']];
  const legAbsGrade = (rate) => { const v = Number(rate); if (rate == null || !Number.isFinite(v)) return null; const hit = LEG_ABS.find(([t]) => v >= t); return hit ? hit[1] : 'D'; };
  const legRelArrow = (rel) => (rel === 'S' || rel === 'A' ? '<i class="lar up" title="いつもより来ている">▲</i>'
    : rel === 'C' || rel === 'D' ? '<i class="lar dn" title="いつもより来ていない">▼</i>' : '');
  function m225Tenkai(h) {
    const p = site.prediction || {};
    const out = {};
    const pct = (v) => Math.round(Number(v));
    const leg = ((p.display || {}).leg || []).find((d) => M225_STYLE_KEY[d.style] === h.running_style);
    if (leg && leg.grade) {
      const bl = (leg.baseline || {}).fukusho_rate;
      // 字は割合の高さ、▲▼はいつもと比べた5段（2026-10-19・137-spec §18）。展開の面（race.js renderLeg20）と同じ付け方
      out['脚質'] = { g: legAbsGrade(leg.fukusho_rate) || leg.grade, rel: leg.grade, label: leg.style, val: `${pct(leg.fukusho_rate)}%${bl != null ? `・平均${pct(bl)}%` : ''}` };
    }
    const gt = ((p.inner_outer_bias || {}).gates || []).find((x) => Number(x.gate) === Number(h.gate));
    if (gt && gt.ratio != null) {
      const i = M225_GATE_CUTS.findIndex((t) => gt.ratio < t);
      const cr = ((((h.rankcard || {}).cards || {})['枠']) || {}).course_rate;
      out['枠'] = { g: 'DCBA'[i] || 'S',
        val: cr != null ? `${pct(gt.ratio * cr)}%・平均${pct(cr)}%` : `全枠平均の${Number(gt.ratio).toFixed(2)}倍` };
    }
    return out;
  }
  // 1頭ぶんの札の並び。{ grp, key, label, g（S〜D か '初'）, val, thin, run（過去走の札は何走前か） }。
  //   名前は今日の条件の中身（阪神芝・スロー前残りなど）。ランク・少・表示の数字は rankcard.cards[key] から取る
  function m225Items(h) {
    const R = site.race || {};
    const cards = (h.rankcard || {}).cards || {};
    const out = [];
    const add = (grp, key, label, extra) => {
      const c = cards[key];
      if (!c) return;
      out.push({ grp, key, label, g: c.grade || null, thin: Boolean(c.thin), val: c.val || '—', ...extra });
    };
    // ① 馬の力：最近の走り
    const past = (h.past_runs || []).slice(0, 5);
    if (past.length) {
      add('馬の力', '直近5走', `直近${past.length}走`);
      past.forEach((r, i) => add('馬の力', RUN_LABEL[i], RUN_LABEL[i], { run: i }));
    }
    // ② 条件：この馬が今日と同じ条件で好走した割合
    const sf = R.surface || '';
    add('条件', 'コース', `${R.track || ''}${sf}${R.distance || ''}m`);
    add('条件', '場', `${R.track || ''}${sf}`);
    add('条件', '距離', `${sf}${R.distance || ''}m`);
    const turn = (((h.course_record || {}).apt || {}).turn || []).find((c) => c.today);
    if (turn) add('条件', '回り', turn.label);
    const gRaw = String(R.going || '');
    const tg = !gRaw ? null : gRaw.startsWith('良') ? '良' : /^(稍|重|不)/.test(gRaw) ? '道悪' : null;
    if (tg) add('条件', '馬場', tg === '良' ? '良馬場' : '道悪');
    const tz = m225Zone(h.number, H.length);
    if (tz) add('条件', '内外', `${tz}枠`);
    // 頭数（rankcard-6・2026-10-06 ユーザー「条件に頭数のレースごとでの好走率を載せたい。小頭数、多頭数みたいな感じで」）：
    //   今日と同じ頭数の帯（少頭数・中頭数・多頭数）での好走率。名前は「多頭数 16頭〜」。rankcard-5 以前の公開分は札が無いので出さない
    const fbc = cards['頭数'];
    if (fbc && fbc.band) add('条件', '頭数', `${fbc.band} ${m225FieldRange(fbc.range)}`);
    const sm = ((site.prediction || {}).scenario || {}).main || {};
    const fc = cards['流れ'];
    if (fc) {
      // rankcard-2（2026-09-29 ユーザー「流れの札もランクに入れて」）から、流れの札も公開データに入る。予想の流れが無いレース（name が空）は出さない
      if (fc.name) out.push({ grp: '条件', key: '流れ', label: fc.name, g: fc.grade || null, thin: Boolean(fc.thin), val: fc.val || '—' });
    } else if (sm.code && sm.side) {   // rankcard-1 の公開分（流れの札が入っていない）だけ、ここで付ける
      const code = `${sm.code}_${sm.side === '前' ? '前残り' : '差し・追込'}`;
      const nm = `${{ S: 'スロー', M: '平均', H: 'ハイ' }[sm.code] || ''}${sm.side === '前' ? '前残り' : '差し'}`;
      const row = ((h.race_type_record || {}).rows || []).find((r) => r.code === code);
      const n = row ? row.n : 0;
      if (!n) out.push({ grp: '条件', key: '流れ', label: nm, g: '初', val: '走っていない', thin: false });
      else {
        const good = row.top3 ?? Math.round((row.top3_pct || 0) * n / 100);
        const v = good / n;
        const gi = M225_FLOW_LINE.findIndex((t) => v >= t);
        out.push({ grp: '条件', key: '流れ', label: nm, g: M225_R[gi < 0 ? 4 : gi], val: `${Math.round(v * 100)}% ${good}/${n}走`, thin: n <= M225_THIN_RUNS });
      }
    }
    // ③ 状態：調教
    add('状態', '調教', '調教');
    // ④ 人と血統
    add('人と血統', '騎手', `騎手 ${h.jockey || ''}`);
    add('人と血統', '種牡馬', `父 ${h.sire || ''}`);
    add('人と血統', '調教師', `調教師 ${e5Strip(h.trainer) || ''}`);
    add('人と血統', '母父', `母父 ${h.damsire || ''}`);
    // ⑤ コースの傾向：枠・脚質・前走コース
    const pg = m225Tenkai(h);
    const addPage = (key, label) => {
      if (!pg[key]) { add('コースの傾向', key, label); return; }
      if (cards[key]) out.push({ grp: 'コースの傾向', key, label, g: pg[key].g, rel: pg[key].rel, thin: false, val: pg[key].val });
    };
    if (cards['枠']) addPage('枠', `${h.gate ?? cards['枠'].gate ?? ''}枠`);
    if (cards['脚質']) addPage('脚質', pg['脚質'] ? pg['脚質'].label : (M225_STYLE[cards['脚質'].style] || cards['脚質'].style || '脚質'));
    // 前走コース組（rankcard-4・2026-10-06）：札の key（例 中山ダート1200）で「前走◯◯組」。数字は枠・脚質と同じ「割合・平均」の形。
    //   rankcard-3 以前の公開分（key が無い）は前の形（前走のコースから名前を作り、val をそのまま）
    const pc = cards['前走コース'] || {};
    add('コースの傾向', '前走コース', `前走${pc.key || e5PrevKey(h) || ''}組`,
      pc.rate != null && pc.course_rate != null ? { val: `${Math.round(pc.rate)}%・平均${Math.round(pc.course_rate)}%` } : undefined);
    return out;
  }
  // 頭数の帯の幅を短く（10頭以下→〜10頭・11〜15頭→11-15頭・16頭以上→16頭〜）。札の名前の欄が狭いため（幅375で「中頭数 11〜15頭」は切れた）
  const m225FieldRange = (r) => String(r || '').replace(/^(\d+)頭以下$/, '〜$1頭').replace(/^(\d+)頭以上$/, '$1頭〜').replace(/^(\d+)〜(\d+)頭$/, '$1-$2頭');
  // 出走馬ぜんぶの総合点と順位。順位の順に並べる
  //   総合点＝その馬の画面に出ている5つの段のランクの平均（S5〜D1・5点満点・「初」の段は除く。2026-10-06 ユーザー「総合点も平均で出して」）。
  //   順位は平均の高い順、同点は段の平均値（丸める前）の平均、それも同じなら rankcard.p の順（公開データ側 keiba_rankcard.rank_order と同じ）。
  //   rankcard_meta.total が group_avg でない公開分は、前のまま rankcard.p（重みの見込み）と rank
  const m225ByAvg = () => (((site.rankcard_meta || {}).total || {}).method === 'group_avg');
  const m225Mean = (xs) => { const v = xs.filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  function m225Rows() {
    const byAvg = m225ByAvg();
    const rows = H.filter((x) => x.rankcard).map((x) => {
      const items = m225Items(x);
      const gs = M225_GROUPS.map(([g]) => {
        const xs = items.filter((it) => it.grp === g);
        return { g, grade: m225AvgGrade(x, g, xs.map((it) => it.g)), raw: m225Mean(xs.map((it) => M225_PT[it.g])) };
      }).filter((r) => r.grade);
      return { h: x, p: x.rankcard.p, rank: x.rankcard.rank, gs,
        avg: m225Mean(gs.map((r) => M225_PT[r.grade])), raw: m225Mean(gs.map((r) => r.raw)) };
    });
    if (byAvg) {
      const v = (n) => (n == null ? -1 : n);
      rows.sort((a, b) => (v(b.avg) - v(a.avg)) || (v(b.raw) - v(a.raw)) || (b.p - a.p));
      rows.forEach((r, i) => { r.rank = i + 1; });
    } else rows.sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
    return rows;
  }
  const m225Pts = (r) => (m225ByAvg() ? (r.avg == null ? '—' : r.avg.toFixed(1)) : String(Math.round(r.p * 100)));
  // 「総合」を押したときの裏：5つの段のランクと、出走馬の順位
  function m225TotalW(h) {
    const rows = m225Rows();
    const me = rows.find((r) => r.h.number === h.number);
    if (!me) return null;
    const byAvg = m225ByAvg();
    const list = rows.map((r) => `<tr class="${r.h.number === h.number ? 'me' : ''}"><td class="bt-num">${r.rank}</td><td>${umaBox(r.h.number, r.h.gate, 'sm')}</td>`
      + `<td class="nm">${esc(r.h.name)}</td><td class="bt-num"><b>${m225Pts(r)}</b></td></tr>`).join('');
    const chip = (x) => `<span class="m225-pc ${'SA'.includes(x.grade) ? 'up' : 'CD'.includes(x.grade) ? 'dn' : ''}">${esc(x.g)} ${esc(x.grade)}</span>`;
    const stats = `<div class="m224-tiles one"><div class="k"><i>${byAvg ? '総合点（5つの段の平均・5点満点）' : '総合点（3着以内の見込み）'}</i><b>${m225Pts(me)}<small>点</small></b></div>`
      + `<div><i>今日の出走馬で</i><b>${me.rank}<small>位/${rows.length}頭</small></b></div></div>`
      + `<div class="m225-why"><div><i>5つの段のランク</i>${me.gs.map(chip).join('')}</div></div>`
      + `<div class="m224-split"><table><thead><tr><th>順位</th><th></th><th></th><th>点</th></tr></thead><tbody>${list}</tbody></table>`
      + (byAvg ? '<p class="m224-note">点は、5つの段のランク（S5・A4・B3・C2・D1）の平均。「初」の段は入れない。同じ点のときは、段の中の札の平均が高い順</p></div>'
        : '<p class="m224-note">点は、札のランクを過去のレースで決めた重みで足した「3着以内に来る見込み（%）」。過去走のランクはレースのクラスで補正している</p></div>');
    return { title: '総合点と順位', stats };
  }
  // ---------- 札の絵（札の中身に合わせた絵。馬場＝晴れ／雨、回り＝向きの矢印、内外＝3つのゲートのうち今日の位置、距離＝旗、コース・場＝コースの楕円、
  //   流れ＝速さのメーター、頭数＝9頭の点のうち帯の数だけ濃く（少3・中6・多9）、調教＝ストップウォッチ、騎手・調教師・父・母父・前走コース＝コースのページと同じ絵、枠＝枠の色の四角、脚質＝走る馬、
  //   直近5走＝着順の折れ線、前走〜5走前＝着順の数字（1〜3着は金銀銅）） ----------
  const IC_ = (body, vb = '0 0 24 24') => `<svg viewBox="${vb}" class="m225-ic" aria-hidden="true">${body}</svg>`;
  const IC_TRACK = IC_('<ellipse cx="12" cy="12" rx="9.5" ry="6" fill="none" stroke="currentColor" stroke-width="2.4"/><ellipse cx="12" cy="12" rx="5" ry="2.4" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".5"/>');
  const IC_FLAG = IC_('<path d="M6 21V3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M6.5 4h11l-3 4 3 4h-11z" fill="currentColor"/>');
  const IC_SUN = IC_('<circle cx="12" cy="12" r="4.5" fill="#F58700"/>' + [0, 45, 90, 135, 180, 225, 270, 315].map((d) => { const t = d * Math.PI / 180; return `<line x1="${(12 + Math.cos(t) * 7.3).toFixed(1)}" y1="${(12 + Math.sin(t) * 7.3).toFixed(1)}" x2="${(12 + Math.cos(t) * 10).toFixed(1)}" y2="${(12 + Math.sin(t) * 10).toFixed(1)}" stroke="#F58700" stroke-width="2" stroke-linecap="round"/>`; }).join(''));
  const IC_RAIN = IC_('<path d="M12 2.5C12 2.5 5.5 10 5.5 14a6.5 6.5 0 0 0 13 0c0-4-6.5-11.5-6.5-11.5z" fill="#3AA3DC"/>');
  const IC_TURN = (right) => IC_(`<rect x="2.5" y="6" width="19" height="12" rx="6" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="${right ? 'M13 3.5l3.5 2.5L13 8.5' : 'M11 3.5L7.5 6 11 8.5'}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`);
  const IC_GATE = (z) => IC_(['内', '中', '外'].map((k, i) => `<rect x="${2 + i * 7.3}" y="5" width="5.6" height="14" rx="1.5" fill="currentColor" opacity="${k === z ? 1 : 0.22}"/>`).join(''));
  const IC_FIELD = (band) => { const k = { 少頭数: 3, 中頭数: 6, 多頭数: 9 }[band] || 0;
    return IC_([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => `<circle cx="${5 + (i % 3) * 7}" cy="${5 + Math.floor(i / 3) * 7}" r="2.6" fill="currentColor" opacity="${i < k ? 1 : 0.22}"/>`).join('')); };
  const IC_PACE = (code) => { const ang = { S: -60, M: 0, H: 60 }[code] ?? 0; const t = (ang - 90) * Math.PI / 180;
    return IC_(`<path d="M3.5 17a8.5 8.5 0 0 1 17 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><line x1="12" y1="17" x2="${(12 + Math.cos(t) * 7).toFixed(1)}" y2="${(17 + Math.sin(t) * 7).toFixed(1)}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="17" r="1.8" fill="currentColor"/>`); };
  const IC_WATCH = IC_('<circle cx="12" cy="13.5" r="7.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 13.5V9.5M10 2.5h4M12 2.5v3.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>');
  const IC_RUN = IC_('<path d="M3 17c2-1 3.5-4 6-5l2-4 2.5 1.5c2.5 0 4.5 1.5 5.5 3.5l2.5 1-1 2-3-.5-2 3h-2.5l1.5-3.5-4 .5-3 3.5H6.5l2.2-3.3z" fill="currentColor"/>');
  const IC_CUP = IC_('<path d="M7 3h10v5a5 5 0 0 1-10 0z" fill="currentColor"/><path d="M7 5H4a3 3 0 0 0 3 4M17 5h3a3 3 0 0 1-3 4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10 14h4v3h2.5v3h-9v-3H10z" fill="currentColor"/>');
  const IC_E5 = (dim) => IC_(String(E5_ICON[dim] || '').replace(/^<svg[^>]*>|<\/svg>$/g, ''), '0 0 32 32');
  // 段の絵（E5_ICON は yoso.js の後ろの方で作られるので、読み込み時ではなく使う時に作る）
  const groupIc = (g) => ({ 馬の力: IC_CUP, 条件: IC_TRACK, 状態: IC_WATCH, 人と血統: IC_E5('jockey'), コースの傾向: IC_RUN })[g] || '';
  // 直近5走の着順の折れ線（古い→新しい。上ほど良い着順）
  function m225Spark(runs) {
    const f = runs.slice().reverse().map((r) => Math.min(18, finN(r.finish) || 18));
    const W = 40, Hh = 20, x = (i) => 2 + (i * (W - 4)) / Math.max(1, f.length - 1), y = (v) => 2 + ((v - 1) / 17) * (Hh - 4);
    return `<svg viewBox="0 0 ${W} ${Hh}" class="m225-ic sp"><polyline points="${f.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>`
      + f.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${v <= 3 ? 2.4 : 1.5}" fill="${v === 1 ? '#C49A1C' : v === 2 ? '#5E7185' : v === 3 ? '#B06A34' : 'currentColor'}"/>`).join('') + '</svg>';
  }
  function m225Icon(x, h) {
    const sm = ((site.prediction || {}).scenario || {}).main || {};
    switch (x.key) {
      case 'コース': case '場': return IC_TRACK;
      case '距離': return IC_FLAG;
      case '回り': return IC_TURN(/右/.test(x.label));
      case '馬場': return /道悪/.test(x.label) ? IC_RAIN : IC_SUN;
      case '内外': return IC_GATE(x.label.replace('枠', ''));
      case '流れ': return IC_PACE(sm.code);
      case '頭数': return IC_FIELD(x.label.split(' ')[0]);
      case '調教': return IC_WATCH;
      case '騎手': return IC_E5('jockey');
      case '調教師': return IC_E5('trainer');
      case '種牡馬': return IC_E5('sire');
      case '母父': return IC_E5('damsire');
      case '前走コース': return IC_E5('prev');
      case '枠': { const w = parseInt(x.label, 10); return `<i class="hn wk${w} m225-wk">${w || ''}</i>`; }
      case '脚質': return IC_RUN;
      case '直近5走': return m225Spark((h.past_runs || []).slice(0, 5));
      default: {
        const i = RUN_LABEL.indexOf(x.key);
        const r = i >= 0 ? (h.past_runs || [])[i] : null;
        const fn = r ? finN(r.finish) : null;
        return `<i class="m225-fin${fn && fn <= 3 ? ` f${fn}` : ''}">${fn ?? '—'}</i>`;
      }
    }
  }
  // ランクの1ページ
  function m225Page(h) {
    const items = m225Items(h);
    M225_ITEMS[h.number] = items;
    const kg = h.weight_carried != null ? String(h.weight_carried).replace(/\.0$/, '') : '—';
    // 馬名は押すと「1頭だけ見る」画面が開く（2026-10-07 ユーザー「馬名押したら馬の詳細が見れるように」）。比べる画面の馬名と同じ › を添える
    const head = `<div class="m225-hd">${umaBox(h.number, h.gate)}<span class="m225-nm"><b>${esc(h.name)}</b><i class="ap-chev">›</i></span>`
      // 年齢・斤量・騎手は濃く大きく、前走からの間隔（h.rotation・例 中53週）を最後に添える（2026-09-29 ユーザー）
      // 騎手名の全角の英字・記号（Ｍ．デムーロ）は半角にする。1行に収めるため（出馬表の mmSub と同じ・2026-10-07）
      + `<span class="m225-sub"><b>${esc(h.sex_age || '')}</b><b>${esc(kg)}kg</b><b>${esc(String(h.jockey || '').replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)))}</b>`
      + `${h.rotation ? `<i class="m225-rot">${esc(h.rotation)}</i>` : ''}</span>`
      + `<span class="m225-od"><b class="bt-num">${h.odds != null ? h.odds.toFixed(1) : '—'}</b>倍 <b class="bt-num">${esc(h.popularity ?? '—')}</b>人気</span></div>`;
    const rc = h.rankcard || {};
    const tot = m225Rows().find((r) => r.h.number === h.number) || { p: rc.p, rank: rc.rank };
    const total = `<div class="m225-tot m225-t" data-i="total"><span class="m225-tl">総合</span><b class="bt-num">${m225Pts(tot)}<small>点</small></b>`
      + `<span class="m225-tr"><b class="bt-num">${tot.rank}</b>位<small>/${H.filter((x) => x.rankcard).length}頭</small></span></div>`;
    const GD = Object.fromEntries(M225_GROUPS);
    const rk = (x) => (x.g === '初' ? 'n' : x.g || 'x');
    const open = M225_OPEN[h.number] ?? null;
    const grps = M225_GROUPS.map(([g]) => g).filter((g) => items.some((x) => x.grp === g));
    const body = grps.map((gname) => {
      const gg = m225AvgGrade(h, gname, items.filter((x) => x.grp === gname).map((x) => x.g));
      const isOpen = open === gname;
      return `<div class="m225x-g m225g-g ${M225_GC[gname] || ''}${isOpen ? ' open' : ''}" data-grp="${gname}">`
        + `<div class="m225g-hd r-${gg === '初' ? 'n' : gg || 'x'}"><span class="m225x-gi">${groupIc(gname)}</span>`
        + `<span class="m225g-nm"><b>${gname}</b><small>${GD[gname] || ''}</small></span>`
        + `<span class="m225g-rw"><b class="m225g-r">${esc(gg || '—')}</b></span><i class="m225g-ar">${isOpen ? '▲' : '▼'}</i></div>`
        + (isOpen ? `<div class="m225x-list">${items.map((x, i) => (x.grp !== gname ? ''
          : `<div class="m225-t m225x-row r-${rk(x)}${x.thin ? ' thin' : ''}" data-i="${i}" data-k="${esc(x.key)}"><span class="m225x-ic">${m225Icon(x, h)}</span>`
          + `<span class="m225x-t"><span class="m225x-l">${esc(x.label)}${m225NoScore(x) ? '<em class="m225x-few nosc">点外</em>' : ''}</span><span class="m225x-v">${esc(x.val)}${x.thin ? '・少' : ''}</span></span>`
          + (x.rel && legRelArrow(x.rel) ? `<span class="m225-rw2"><b class="m225-r">${esc(x.g || '—')}</b>${legRelArrow(x.rel)}</span></div>`
            : `<b class="m225-r">${esc(x.g === '初' ? '初' : x.g || '—')}</b></div>`))).join('')}</div>` : '')
        + '</div>';
    }).join('');
    return `<div class="race20 m225 m225-pg">${head}${total}<div class="m225x m225x-e1 m225g">${body}</div>${gekiMark(h)}</div>`;
  }

  // ---------- 自分の激アツ（138-spec） ----------
  //   絞り込みのランクの1ページで札を上に払うと、札の見出しの右に金の判子が押される。もう一度上に払うと外す
  //   動きは mockup-267 案2「札で押し付ける」（2026-10-07 ユーザー「案2で実装して」）：上げると置き場の真上に持ち手つきの金の印が現れ、
  //   札が近づくほど光る。離すと札が印まで跳ね上がって押し付けられ（光がはじける）、判子の跡を付けて弾んで戻る。外す時は印が跡を吸い取る。
  //   札の上には画面の余白がほとんど無い（札の上端は画面の上から約10px）ので、札は指の動きの1/6ほどしか上げない（印が画面に収まるように）
  //   （2026-10-07 ユーザー「上にスライドしたら激アツにするようにして」。下の空き地の台と長押しのボタンはやめた。
  //   台があると段を開いた時に台か札の大きさが変わるため）。判子の絵と記録（gekiatsu:{race_id}）は app.js の gekiStampSvg・gekiLoad・gekiSave
  const GEKI_UP = 90;   // 上へこれだけ動かして離すと押す（px）。払う（横 100px）より少し短い
  function gekiMark(h) {
    if (typeof gekiStampSvg !== 'function') return '';
    ensureGekiDefs();
    const on = gekiLoad(raceId).has(h.number);
    return `<span class="m225-geki${on ? ' on' : ''}" aria-hidden="true"><span class="gk-st">${gekiStampSvg(48)}</span>`
      + `<span class="ga-sparks">${'<i></i>'.repeat(10)}</span></span>`;
  }
  // 上に払っている間に札の下の方に出す「自分の激アツ」。押してある馬は「激アツを外す」（札が上がると下の方が見えるため）
  const gkTag = () => (!S.view && typeof gekiStampSvg === 'function' ? `<div class="yf-gk" id="yf-gk">${gekiStampSvg(30)}<b>自分の激アツ</b></div>` : '');
  function gekiToggle(n) {
    const set = gekiLoad(raceId);
    const on = !set.has(n);
    if (on) set.add(n); else set.delete(n);
    gekiSave(raceId, set);
    const el = document.querySelector('#yf-page .m225-geki');
    if (el) {
      el.classList.remove('on', 'press', 'off');
      void el.offsetWidth;   // 押す動きを毎回はじめから
      el.classList.add(on ? 'on' : 'off');
      if (on) el.classList.add('press');
    }
    haptic();
    document.dispatchEvent(new CustomEvent('gekiatsu-change'));
  }
  // 段のヘッダを押す → 開く／たたむ。札を押す → 札が裏返って詳しいページ。「総合」を押す → 総合点の内訳
  function m225Tap(target) {
    if (M225_BACK) return;
    // 馬名 → その馬の「1頭だけ見る」画面（比べる画面で馬名を押したときと同じ openDetail）。閉じると絞り込みの同じ馬に戻る
    if (target.closest('.m225-nm')) { openDetail(Q[S.idx]); return; }
    const gh = target.closest('.m225g-hd');
    if (gh) {
      const h0 = Q[S.idx];
      const g = gh.closest('.m225g-g').dataset.grp;
      M225_OPEN[h0.number] = M225_OPEN[h0.number] === g ? null : g;   // 同じ段をもう一度押すとたたむ
      render();
      return;
    }
    const t = target.closest('.m225-t');
    if (!t) return;
    const h = Q[S.idx];
    if (t.dataset.i === 'total') { const w0 = m225TotalW(h); if (w0) m225Open(w0, h); return; }
    const it = (M225_ITEMS[h.number] || [])[Number(t.dataset.i)];
    if (!it) return;
    // 札の裏は、その札の段の詳しいページ（今の1頭だけ見る画面の1ページ）
    const pg = m225GroupPage(it, h);
    if (!pg) { m225Toast('この札の詳しいページはありません'); return; }
    const title = pg.k === 'run' ? `${RUN_LABEL[pg.i]}のページ` : { p1: '条件と状態（基本のページ）', course: '人と血統（コースのページ）', tenkai: 'コースの傾向（展開のページ）', trend: 'コースの傾向（展開のページ）', sum: '直近5走' }[pg.k];
    m225Open({ title, page: pageHtml(h, pg), pg }, h);
  }
  //   label は10ページのとき（pagesOf）と同じ名前。裏で付けた金は、10ページのときと同じページの名前・部品の順番で残す（印の画面の goldKey がそのまま読む）
  function m225GroupPage(it, h) {
    const nRun = Math.min(5, (h.past_runs || []).length);
    if (it.grp === '馬の力') return it.run != null ? { k: 'run', i: it.run, label: RUN_LABEL[it.run] } : { k: 'sum', label: `直近${nRun}走` };
    if (it.grp === '条件' || it.grp === '状態') return { k: 'p1', label: '基本' };
    if (it.grp === '人と血統') return site.course_entities ? { k: 'course', label: 'コース' } : null;
    // 枠・脚質の札は「この馬の枠・脚質＋展開ボード」のページ（2026-10-19 ユーザー決定・mockup-335 案A・137-spec §17）。前は展開のページ（tenkaiPage）をそのまま出していた。
    //   label は前と同じ「展開」（裏で付けた金の名前を変えないため）
    if (it.grp === 'コースの傾向') return it.key === '前走コース' ? (site.course_entities ? { k: 'course', label: 'コース' } : null) : { k: 'trend', label: '展開' };
    return null;
  }
  // ---------- 札の裏（札が裏返って中身が出る） ----------
  //   裏は縦に動かさず1ページに収める（ユーザー「スクロールはできないようにしたい」→「1ページに収めてほしい」）。入りきらないときは中身ごと縮める（字の大きさの比は変えない）。
  //   裏返ったあとは画面のどこをタップしても表に戻る（ユーザー指示）
  let M225_BACK = null;   // 開いている裏 { el, close }
  function m225Close() { if (M225_BACK) M225_BACK.close(); }
  function m225Fit(panel) {
    const body = panel.querySelector('.m224-body');
    // 中身の高さは scrollHeight で測る（中の段の余白まで入る。offsetHeight だと端の余白が抜けて、はみ出すことがあった）
    const pad = () => { const c = getComputedStyle(body); return (parseFloat(c.paddingTop) || 0) + (parseFloat(c.paddingBottom) || 0); };
    body.firstElementChild.style.zoom = '';
    const z = (body.clientHeight - pad()) / (body.scrollHeight - pad());
    if (z < 1) {
      const inner = body.firstElementChild;
      inner.style.zoom = String(Math.floor(z * 1000) / 1000);
      // 縮めると行の高さの端数で少しはみ出すことがあるので、入るまで少しずつ縮め直す
      for (let k = 0; k < 8 && body.scrollHeight > body.clientHeight + 0.5; k += 1) inner.style.zoom = String(Number(inner.style.zoom) * 0.98);
    }
  }
  // 中身 w（{ title, page } か { title, stats }）を札が裏返って出す
  function m225Open(w, h) {
    if (M225_BACK) return;
    const yf = document.querySelector('.yf');
    const card = document.getElementById('yf-page').closest('.yf-card');
    const cr = card.getBoundingClientRect(), yr = yf.getBoundingClientRect();
    const el = document.createElement('div');
    el.className = `m224 m224-v3${w.page ? ' m224-pgmode' : ''}`;
    el.innerHTML = `<div class="m224-panel"><div class="m224-hd"><b>${esc(w.title)}</b><small class="m224-back">タップで戻る</small></div>`
      + `<div class="m224-body"><div class="m224-in">${w.page || w.stats}</div></div></div>`;
    yf.appendChild(el);
    const p = el.querySelector('.m224-panel');
    const inner = el.querySelector('.m224-in');
    if (w.pg) goldPaint(inner, w.pg);   // 付けてある金を出す（縮める前に。goldCols が列の箱を足すため）
    // 札と同じ位置・大きさに置く（.yf の中の位置）
    Object.assign(p.style, { left: `${cr.left - yr.left}px`, top: `${cr.top - yr.top}px`, width: `${cr.width}px`, height: `${cr.height}px` });
    m225Fit(p);
    // 表を90°まで回したら裏（中身）を-90°から戻す
    p.style.visibility = 'hidden';
    card.animate([{ transform: 'perspective(1200px) rotateY(0)' }, { transform: 'perspective(1200px) rotateY(90deg)' }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
    setTimeout(() => {
      p.style.visibility = '';
      p.animate([{ transform: 'perspective(1200px) rotateY(-90deg)' }, { transform: 'perspective(1200px) rotateY(0)' }], { duration: 220, easing: 'ease-out' });
    }, 200);
    const close = () => {
      p.animate([{ transform: 'perspective(1200px) rotateY(0)' }, { transform: 'perspective(1200px) rotateY(-90deg)' }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
      setTimeout(() => {
        el.remove();
        card.getAnimations().forEach((a) => a.cancel());
        card.animate([{ transform: 'perspective(1200px) rotateY(90deg)' }, { transform: 'perspective(1200px) rotateY(0)' }], { duration: 220, easing: 'ease-out' });
      }, 200);
    };
    // iPhone の Safari は、指を離したあとに同じ場所へ click を送る。札は指を離した時（pointerup）に裏返すので、
    //   その click が開いたばかりの裏に当たってすぐ閉じ、「押しても裏返らない」に見えていた（2026-09-29 ユーザー指摘・
    //   Chrome では起きない）。開いてから少しの間の click は数えない
    const openedAt = performance.now();
    let skipUntil = 0;   // 長押しで金を付け外しした直後の click（指を離したとき）では閉じない
    el.addEventListener('click', () => { const t = performance.now(); if (t - openedAt < 700 || t < skipUntil) return; m225Close(); });
    // 裏のページでも、部品を長押しすると金の枠を付け外しする（2026-09-29 ユーザー「絞り込みでこういう画面になった際に、部分を長押しすると金枠がつけられるようにしたい」）。
    //   押せる部品・長押しの長さ・動きは表の札と同じ（GOLD_UNIT・GOLD_HOLD_MS・goldRaise）。ふつうのタップは今までどおり表に戻る
    if (w.pg) {
      let hold = null, stamped = false;
      const stop = () => { if (!hold) return; clearTimeout(hold.t1); clearTimeout(hold.t2); if (hold.fx) hold.fx.cancel(); hold = null; };
      el.addEventListener('pointerdown', (e) => {
        stop(); stamped = false;
        if (e.button !== 0 || !M225_BACK) return;
        const u = goldUnitAt(e.target, e.clientX, inner);
        if (!u) return;
        const tg = e.target, cx = e.clientX;
        hold = { sx: e.clientX, sy: e.clientY };
        hold.t1 = setTimeout(() => { if (hold) hold.fx = goldRaise(u); }, GOLD_CHARGE_MS);
        hold.t2 = setTimeout(() => {
          if (!hold) return;
          const fx = hold.fx;
          hold = null; stamped = true;
          goldTap(tg, cx, fx, { pe: inner, pg: w.pg });
        }, GOLD_HOLD_MS);
      });
      el.addEventListener('pointermove', (e) => { if (hold && Math.hypot(e.clientX - hold.sx, e.clientY - hold.sy) > 8) stop(); });
      const up = () => { stop(); if (stamped) { stamped = false; skipUntil = performance.now() + 500; } };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    M225_BACK = { el, close: () => { if (!M225_BACK) return; M225_BACK = null; close(); } };
  }
  function m225Toast(msg) {
    const yf = document.querySelector('.yf');
    if (!yf || yf.querySelector('.m224-toast')) return;
    const t = document.createElement('div');
    t.className = 'm224-toast';
    t.textContent = msg;
    yf.appendChild(t);
    t.animate([{ opacity: 0, transform: 'translate(-50%,8px)' }, { opacity: 1, transform: 'translate(-50%,0)' }], { duration: 180, fill: 'forwards' });
    setTimeout(() => { t.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }); setTimeout(() => t.remove(), 210); }, 1400);
  }
  // 押された部品に金を付ける／外す。部品の外（余白）を押したときは何もしない。fx は構えの途中の動き（無ければ null）
  //   ctx＝{ pe, pg }：札の裏のページで押したとき（ページの箱と、どのページか）。無ければ今の札のページ
  function goldTap(target, clientX, fx = null, ctx = null) {
    const pe = ctx ? ctx.pe : document.getElementById('yf-page');
    const u = goldUnitAt(target, clientX, pe);
    if (!u) { if (fx) fx.cancel(); return; }
    const units = goldUnits(pe);
    const h = Q[S.idx];
    const pg = ctx ? ctx.pg : pagesOf(h)[S.page];
    const g = goldLoad();
    const list = g[h.number] || [];
    const idx = units.indexOf(u) + goldOff(pg);
    // ランクの1ページは開いている段で部品の並びが変わるので、何番目かでなく札の名前（card）で覚える（2026-09-29）。名前の無い前の記録は何番目かで探す
    const card = pg.k === 'rank' ? goldCard(u) : null;
    const at = list.findIndex((x) => x.page === pgKey(pg) && (card && x.card ? x.card === card : x.idx === idx));
    const calm = gdCalm() || !u.animate;
    if (at >= 0) {
      list.splice(at, 1);
      if (calm) goldPlain(u, false); else goldPeel(u, fx);
    } else {
      list.push({ page: pgKey(pg), label: goldLabel(pg), idx, ...(card ? { card } : {}), head: goldHead(u), text: goldText(u), at: new Date().toISOString() });
      if (calm) { goldPlain(u, true); haptic(); } else goldSlam(u, fx, () => { u.classList.add('gd-on'); goldTwins(pe); });
    }
    if (list.length) g[h.number] = list; else delete g[h.number];
    goldSave(g);
    goldTwins(pe);
    document.dispatchEvent(new CustomEvent('gold-change'));
  }

  // 全戦績を何走目で次のページへ送るか（2026-09-25）。馬番 → { key: 札の幅x高さ, n: 走数, cuts: [0, 切れ目…, n] }。
  //   その札に全部の行を見えない形で並べて各行の高さを測り、上から入るだけ詰める（1〜3着の行は杯のぶん背が高いので、1行ずつ測る）。
  //   札の大きさが変わったら（Safari の下のバーの出し入れ・回転）測り直す
  const ALL_CUTS = new Map();
  function allCutsOf(h, n) {
    const c = ALL_CUTS.get(h.number);
    return c && c.n === n ? c.cuts : [0, n];
  }
  // 測り直して切れ目が変わったら true
  function allMeasure(h, pe) {
    const n = allRuns(h).length;
    if (!n || !pe || !pe.parentNode || !pe.clientHeight) return false;
    const key = `${pe.clientWidth}x${pe.clientHeight}`;
    const old = ALL_CUTS.get(h.number);
    if (old && old.key === key && old.n === n) return false;
    const pb = pe.cloneNode(false);
    pb.removeAttribute('id');
    pb.classList.remove('pop', 'in-r', 'in-l');
    pb.classList.add('fit');
    pb.setAttribute('aria-hidden', 'true');
    Object.assign(pb.style, { position: 'absolute', left: '0', top: '0', width: `${pe.offsetWidth}px`, height: `${pe.offsetHeight}px`,
      visibility: 'hidden', pointerEvents: 'none', animation: 'none', transform: 'none', zoom: '' });
    // 2026-10-31 から全戦績はページの上にグラフがある（1ページ目＝大きいグラフ・2ページ目から＝細いグラフ・mockup-377 D）。
    //   見えない札に「大きいグラフ・細いグラフ・全部の札」の順で並べ、グラフのぶんを差し引いて札の入る高さを出す
    pb.innerHTML = allPage(h, 0, n, false, true);
    pe.parentNode.appendChild(pb);
    const wrap = pb.firstElementChild;
    const R = [...wrap.querySelectorAll(':scope > .al-row')].map((x) => x.getBoundingClientRect());
    const tb = wrap.querySelector(':scope > .alg-top').getBoundingClientRect();
    const tm = wrap.querySelector(':scope > .alg-mini').getBoundingClientRect();
    const ps = getComputedStyle(pb), ws = getComputedStyle(wrap);
    const limit = pb.getBoundingClientRect().bottom - parseFloat(ps.paddingBottom)
      - parseFloat(ws.paddingBottom) - parseFloat(ws.borderBottomWidth);
    pb.remove();
    const cap = limit - tb.top;
    const head0 = tm.top - tb.top, headN = R[0].top - tm.top;   // グラフとその下の間（1ページ目／2ページ目から）
    // s〜e-1 走目が p ページ目（0から）に入るか
    const fits = (s, e, p) => R[e - 1].bottom - R[s].top <= cap - (p === 0 ? head0 : headN) + 0.5;
    // 上から入るだけ詰める。残りは最後のページに回すので、最後のページだけ短くなることがある（1行だけのことも）。
    //   前は同じページ数で行の数をそろえていたが、どのページも下が大きく空いた（44走が 9・9・9・9・8 行。
    //   2026-09-25 ユーザー「スマホで見てもだいぶ空欄がある」）ので、詰める方に戻した
    const cuts = [0];
    for (let e = 1, s = 0; e < R.length; e += 1) {
      if (!fits(s, e + 1, cuts.length - 1)) { cuts.push(e); s = e; }
    }
    cuts.push(n);
    ALL_CUTS.set(h.number, { key, n, cuts });
    return !old || old.n !== n || old.cuts.join() !== cuts.join();
  }

  function fitPage(pe = document.getElementById('yf-page'), pg = pagesOf(Q[S.idx])[S.page]) {
    if (!pe) return;
    // 全戦績の切れ目を、この札の大きさで測っておく（どのページを描いたときでも。上の点々の数を最初から合わせるため）。
    //   いま前に出ている札で切れ目が変わったら、ページを描き直す（後ろの札は前に出たときに描き直される）
    const cardEl = pe.closest('.yf-card');
    const hh = cardEl && cardEl.dataset.n ? byNum(Number(cardEl.dataset.n)) : Q[S.idx];
    if (hh && allMeasure(hh, pe) && pe.id === 'yf-page' && hh === Q[S.idx]) {
      S.page = Math.min(S.page, pagesOf(hh).length - 1);
      requestAnimationFrame(() => { if (S && (S.screen === 'swipe' || S.screen === 'view') && Q[S.idx] === hh) render(); });
    }
    goldPaint(pe, pg);
    pe.classList.add('fit');
    const inner = pe.firstElementChild;
    if (!inner) return;
    inner.style.zoom = '';
    inner.querySelectorAll('.m225x-list').forEach((el) => { el.style.zoom = ''; });
    // ランクの札の名前が欄に入らないとき（例 阪神ダート2000m）は、「…」で切らずに字を少し小さくして全部出す
    //   （2026-10-06 ユーザー「コースの名前が切れるのも直して」）。0.5px ずつ 9px まで。
    //   9px でも入らない名前（父 マインドユアビスケッツ など）は、元の大きさに戻して前のとおり「…」
    pe.querySelectorAll('.m225x-l').forEach((el) => {
      el.style.removeProperty('font-size');
      let fs = parseFloat(getComputedStyle(el).fontSize);
      while (el.scrollWidth > el.clientWidth + 0.5 && fs > 9) {
        fs -= 0.5;
        el.style.setProperty('font-size', `${fs}px`, 'important');
      }
      if (el.scrollWidth > el.clientWidth + 0.5) el.style.removeProperty('font-size');
    });
    // ランクの札の見出しの2行目（性齢・斤量・騎手・中N週）は折り返さずに1行に収める（2026-10-07 ユーザー「中10週が改行されてるから1行に」）。
    //   入らない馬は字を 0.5px ずつ 10px まで小さくする（中N週の札も同じ比で縮む）。10px でも入らない時だけ、項目の切れ目で折り返す（.wrap）
    pe.querySelectorAll('.m225-sub').forEach((el) => {
      el.classList.remove('wrap');
      el.style.removeProperty('font-size');
      let fs = parseFloat(getComputedStyle(el).fontSize);
      while (el.scrollWidth > el.clientWidth + 0.5 && fs > 10) {
        fs -= 0.5;
        el.style.fontSize = `${fs}px`;
      }
      if (el.scrollWidth > el.clientWidth + 0.5) {
        el.style.removeProperty('font-size');
        el.classList.add('wrap');
      }
    });
    const cs = getComputedStyle(pe);
    // 段を開いて入らない時は、開いた段の中身だけを縮める（0.7倍まで）。札の見出し・総合・ほかの段の大きさは変えない
    //   （2026-10-07 ユーザー「開くとサイズが変わるのをやめてほしい」。390×660 で「条件」を開くと全体が0.97倍になっていた）
    const body = inner.querySelector('.m225g-g.open > .m225x-list');
    if (body) {
      let zb = 1;
      for (let k = 0; k < 4; k += 1) {
        const over = inner.getBoundingClientRect().bottom - (pe.getBoundingClientRect().bottom - parseFloat(cs.paddingBottom));
        if (over <= 0.5) break;
        const bh = body.getBoundingClientRect().height;
        zb = Math.max(0.7, zb * ((bh - over) / bh) * 0.995);
        body.style.zoom = zb.toFixed(3);
        if (zb <= 0.7) break;
      }
    }
    // 縮めると折り返しが変わって高さも変わるので、実際の下端を見ながら数回詰める（最小 0.5 倍）。
    //   下限は 0.6 倍だったが、1ページ目の中身は縮めない状態で約924px（390px幅・2026-09-24 実測）あり、
    //   見える高さ620pxでは 0.6 倍でも13pxはみ出して縦に動いた。縦に動かないことを優先して 0.5 倍まで許す
    let z = 1;
    for (let k = 0; k < 5; k += 1) {
      const r = inner.getBoundingClientRect();
      const limit = pe.getBoundingClientRect().bottom - parseFloat(cs.paddingBottom);
      if (r.bottom <= limit + 0.5) break;
      z = Math.max(0.5, z * ((limit - r.top) / r.height) * 0.995);
      inner.style.zoom = z.toFixed(3);
    }
  }

  // 画面の高さが後から変わったら収め直す（2026-09-24 ユーザー指摘「スマホだと縦スクロールが発生する」）。
  //   スマホの Safari は下のツールバーの出し入れで見える高さが変わるのに、fitPage は描いたときに1回しか
  //   動いていなかった。高さが減ると中身がはみ出し、縦に指で動かせてしまう（390×844 で開いて 667 に
  //   縮めると、中身 756px に対して枠 592px になることを確認）。回転・文字の読み込み後も同じ扱い
  let refitTimer = null;
  const refit = () => {
    clearTimeout(refitTimer);
    refitTimer = setTimeout(() => {
      if (!S) return;                    // 1頭画面を開いていないときは何もしない
      if (S.screen === 'swipe' || S.screen === 'view') fitPage();
    }, 80);
  };
  window.addEventListener('resize', refit);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', refit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);

  // 比べる画面も縦に動かさず、2頭ぶんを画面の高さに収める（最小 0.6 倍）


  // 「やめる」ボタンは外し、下に払ってやめる形にした（2026-10-13 ユーザー「やめるのボタンじゃなくて下で払うことでやめる仕組みにしたい」・mockup-295）。
  //   右上には代わりに「戻る」を置く（undoBtn）
  function head(step, title, pct) {
    return `<div class="yf-head"><div><div class="st">${step}</div><div class="tt">${title}</div></div>
      ${undoBtn()}</div>
      <div class="yf-bar"><i style="width:${pct}%"></i></div>`;
  }

  // 1頭ぶんのページ。1ページ目に表2つまで入れ、2ページ目は置かない（2026-09-17 ユーザー指示）。走っていない過去走は飛ばす（決定 #9）
  function pagesOf(h) {
    if (S && !S.view && m225On()) return [{ k: 'rank', label: 'ランク' }];   // 絞り込みはランクの1ページ（rankcard が無いレースは下の10ページのまま）
    const runs = (h.past_runs || []).slice(0, 5);
    // 2ページ目に直近5走のまとめを置く（2026-09-17 ユーザー指示）。過去走の各ページはその後ろ
    const sum = runs.length ? [{ k: 'sum', label: `直近${runs.length}走` }] : [];
    // 5走ページの後ろに全戦績（2026-09-17 ユーザー指示）。5走以下の馬にも出す（2026-09-18 ユーザー指示。前日は出さない決めだった）
    // 見せ方は、画面に入るだけの行を1ページにして、残りは次のページへ送る（2026-09-25 ユーザー「全戦績も縦スクロールできないようにして、
    //   画面に入らない場合は次のページになるようにしてほしい」）。前は1ページにまとめて縦に動かしていた（2026-09-17 決定）。
    //   何走で切るかは画面の高さで変わるので、描いた札で測って allCutsOf に覚える（まだ測っていない馬は1ページのまま）
    const all = allRuns(h);
    const cuts = allCutsOf(h, all.length);
    const nAll = cuts.length - 1;
    const allPages = [];
    for (let p = 0; p < nAll; p += 1) {
      allPages.push({ k: 'all', from: cuts[p], to: cuts[p + 1], label: `全戦績 ${all.length}走${nAll > 1 ? `（${p + 1}/${nAll}）` : ''}` });
    }
    // 出馬表の「展開」の中身（馬場・枠順・脚質と展開）を1ページ置く（2026-09-17 ユーザー指示）。
    // 場所は直近5走のすぐ後ろ（同日ユーザー指示で、全戦績の前から移した）。並び：基本→直近5走→展開→前走…5走前→全戦績
    // 2026-09-24 ユーザー指示で並びを 基本→展開→直近5走 に変えた（それまでは 基本→直近5走→展開）
    // 同日、基本と展開の間にコースのページ（前走コース・騎手・種牡馬・調教師・母父のこのコースでの成績）を足した（ユーザー指示）。
    //   並び：基本→コース→展開→直近5走→前走…5走前→全戦績。コースタブの無いレース（course_entities なし）では出さない
    // 2026-10-19 ユーザー「馬の詳細からこのページ消してほしい」で展開のページを外した。展開ボードはレース画面の今日の見立てを裏返すと見られる（137-spec §16）。
    //   並び：基本→コース→直近5走→前走…5走前→全戦績。絞り込みの札の裏（m225GroupPage の「コースの傾向」）からは今までどおり展開のページを開く
    const course = site.course_entities ? [{ k: 'course', label: 'コース' }] : [];
    return [{ k: 'p1', label: '基本' }].concat(course, sum)
      .concat(runs.map((run, i) => ({ k: 'run', label: RUN_LABEL[i], i })))
      .concat(allPages);
  }
  // 2026-09-21：直近5走の札・全戦績の行を押してその走のページへ飛ぶ動きはやめた（ユーザー指示）。
  //   行き先に使っていた前走のページの位置（RUN_PAGE0 = 3）も要らなくなったので外した
  // 着差（秒）。数字で読めないもの（'クビ' '1.1/4' など馬身の表記）は「—」にする。NaN を出さない（2026-09-18）
  const marginSec = (v) => { const n = v == null || v === '' ? NaN : Number(v); return Number.isFinite(n) ? n : null; };
  // 全戦績は新しい順。直近5走（past_runs）＋それより前（career_runs）。同じ走が両方にあれば1つにする
  function allRuns(h) {
    const seen = new Set();
    return (h.past_runs || []).concat(h.career_runs || []).filter((r) => {
      const k = r.race_id || `${r.date}${r.race_name}`;
      if (seen.has(k)) return false;
      seen.add(k); return true;
    });
  }

  // ---------- コースのページ（2026-09-24・試作 mockup-192〜196） ----------
  //   出馬表のコースタブの表（前走コース・騎手・種牡馬・調教師・母父の、このコースでの成績）を、この馬の行だけで見る。
  //   数字は同じもの：前走コースは data/courses/{course_id}.json、ほかの4つは site.course_entities（どちらも全体・全期間）
  //   主役は複勝率（コースタブの表の並べ替えの初期値と同じ）。比べる相手は ①コース全体の複勝率 ②今日の出走馬の中の順位
  //   形：上から 点数と総合順位 → 表彰台（1〜3位に入った項目の絵を台に乗せる）→ 5行（項目の絵・名前・順位の杯／複勝率・走数／平均との差の棒）→ 注釈
  const E5_DIMS = [['prev', '前走コース'], ['jockey', '騎手'], ['sire', '種牡馬'], ['trainer', '調教師'], ['damsire', '母父']];
  const E5_SHORT = { prev: '前走', jockey: '騎手', sire: '種牡馬', trainer: '調教師', damsire: '母父' };
  // 走数30未満は薄く出し、順位を付けない（コースタブの表と同じ線・60-spec D4）。
  //   順位も走数30以上の馬どうしで付ける。1走で100%の馬が1位にならないように
  const E5_THIN = 30;
  let e5Course = null;   // null＝まだ／false＝読めなかった。コースのページを開いた時に1回だけ読む（110KBほど）
  let e5Loading = false;
  function e5Load() {
    const cid = site.course_entities && site.course_entities.course_id;
    if (!cid || e5Loading || e5Course != null) return;
    e5Loading = true;
    getData(`data/courses/${cid}.json`).then((d) => { e5Course = d; }).catch(() => { e5Course = false; })
      .then(() => {   // 読み終えた時にコースのページを開いていたら描き直す（前走コースの行が「読み込み中」のまま残らないように）
        const pe = document.getElementById('yf-page');
        if (pe && pe.querySelector('.e5-page')) render();
      });
  }
  const e5Strip = (s) => { if (!s) return s; const i = String(s).indexOf('・'); return i >= 0 ? String(s).slice(i + 1) : s; };
  const e5PrevKey = (h) => {
    const p = (h.past_runs || [])[0];
    return p && p.track && p.surface && p.distance ? `${p.track}${p.surface}${p.distance}` : null;
  };
  function e5Val(dim, h) {
    if (dim === 'prev') {
      const f = e5Course && e5Course.filters && e5Course.filters.all;
      const k = e5PrevKey(h);
      return { key: k, v: f && k ? ((f.prev || {})[k] || (f.prev_more || {})[k] || null) : null };
    }
    const t = (((site.course_entities || {}).filters || {}).all || {})[dim] || {};
    const name = h[dim];
    if (!name) return { key: null, v: null };
    // 調教師だけ所属を外して突合する（'栗東・友道' と '友道'。コースタブと同じ）
    const k = dim === 'trainer' ? Object.keys(t).find((x) => e5Strip(x) === e5Strip(name)) : name;
    return { key: name, v: (k && t[k]) || null };
  }
  // コース全体の複勝率。脚質別の行を走数で重み付けして出す（＝このコースに出た全馬の3着内率）
  function e5Avg() {
    const st = e5Course && e5Course.filters && e5Course.filters.all && e5Course.filters.all.style;
    if (!st) return null;
    let n = 0, s = 0;
    Object.values(st).forEach((v) => { n += v[0]; s += v[0] * v[3]; });
    return n ? s / n : null;
  }
  function e5Rows(h) {
    const avg = e5Avg();
    return E5_DIMS.map(([dim, label]) => {
      const me = e5Val(dim, h);
      const ok = H.map((x) => e5Val(dim, x).v).filter((v) => v && v[0] >= E5_THIN);
      const thin = Boolean(me.v && me.v[0] < E5_THIN);
      const rank = me.v && !thin ? 1 + ok.filter((v) => v[3] > me.v[3]).length : null;
      const d = me.v && avg != null ? me.v[3] - avg : null;
      // 色：コース全体より5ポイント以上高い＝緑・低い＝赤（コース適性の輪と同じ幅）
      const j = !me.v || thin || d == null ? 'eq' : d >= 5 ? 'up' : d <= -5 ? 'dn' : 'eq';
      return { dim, label, key: me.key, v: me.v, rank, of: ok.length, thin, d, j, wait: dim === 'prev' && e5Course == null };
    });
  }
  const e5Name = (r) => {
    if (r.dim === 'prev') {
      if (!r.key) return '<span class="e5-nm e5-z">前走なし</span>';
      const m = String(r.key).match(/^(.+?)(芝|ダート)(\d+)$/);
      if (!m) return `<span class="e5-nm">${esc(r.key)}</span>`;
      const race = site.race || {};
      const same = m[1] === race.track && m[3] === String(race.distance) && String(race.surface || '').startsWith(m[2][0]);
      return `<span class="e5-nm">${esc(m[1])}<i class="e5-sf ${m[2] === '芝' ? 'tf' : 'dt'}">${m[2] === '芝' ? '芝' : 'ダ'}</i>`
        + `<b class="e5-dg">${m[3]}</b>${same ? '<i class="e5-same">同じコース</i>' : ''}</span>`;
    }
    return `<span class="e5-nm">${esc(r.dim === 'trainer' ? e5Strip(r.key) : r.key || '—')}</span>`;
  };
  const e5None = (r) => `<span class="e5-z">${r.wait ? '読み込み中' : r.dim === 'prev' && !r.key ? '' : 'このコースで0走'}</span>`;
  // 5項目の絵。紺一色の平らな絵を角丸の四角に入れる
  const IC = 'currentColor';
  const E5_ICON = {
    prev: `<svg viewBox="0 0 32 32"><ellipse cx="16" cy="18" rx="12" ry="8" fill="none" stroke="${IC}" stroke-width="3.2"/><path d="M19 6.5 L25 10 L19 13.5" fill="none" stroke="${IC}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    jockey: `<svg viewBox="0 0 32 32"><path d="M5 21 A11 11 0 0 1 27 21 Z" fill="${IC}"/><rect x="3" y="21" width="27" height="4.2" rx="2.1" fill="${IC}"/><path d="M16 10.5 V21" stroke="#fff" stroke-width="2.2"/></svg>`,
    sire: `<svg viewBox="0 0 32 32"><path d="M5 27 C5 19 8 13 14 10 L16 5 L19 9 C23 9 27 13 28 17 C28.5 19 27 20.5 25 20 L21 18.5 C19 20 18 23 18 27 Z" fill="${IC}"/><circle cx="21.5" cy="13" r="1.3" fill="#fff"/></svg>`,
    // 調教師＝帽子の人（2026-09-24 mockup-199 T3。前はストップウォッチ）。騎手のヘルメットと分けるため、つばを前に出す
    trainer: `<svg viewBox="0 0 32 32"><circle cx="15" cy="13.5" r="5.2" fill="${IC}"/><path d="M9 11 A6 6 0 0 1 21 11 Z" fill="${IC}"/><path d="M8.5 11.6 H26" stroke="${IC}" stroke-width="2.4" stroke-linecap="round"/><path d="M9 11.2 H21" stroke="#fff" stroke-width="1.1"/><path d="M5 29 C5 22 9 19.5 15 19.5 C21 19.5 25 22 25 29 Z" fill="${IC}"/></svg>`,
    damsire: `<svg viewBox="0 0 32 32"><path d="M9 27 C9 19 12 13 18 10 L20 5 L23 9 C26 9.5 29 13 29.5 17 C30 19 28.5 20.5 26.5 20 L23 18.5 C21 20 20.5 23 20.5 27 Z" fill="${IC}"/><circle cx="25" cy="13" r="1.3" fill="#fff"/><circle cx="7.5" cy="9" r="6.5" fill="#D9557A"/><text x="7.5" y="12.2" text-anchor="middle" font-size="8.5" font-weight="900" fill="#fff">母</text></svg>`,
  };
  const e5Ic = (dim) => `<i class="e5-ic">${E5_ICON[dim]}</i>`;
  // 順位の杯：5項目の絵と同じ一色の平らな絵（光沢・影・リボンは付けない。2026-09-24 ユーザー「浮いてる」）。
  //   金銀銅は色だけで分け、数字は杯の中に白で抜く（mockup-196 F2 四角なし）。使うのは1〜3位だけ（e5RankMark）
  const E5_CUP_COL = { 1: '#B8860B', 2: '#7D8792', 3: '#A9642E', x: '#AEB4BC' };
  const E5_CUP_PATH = 'M7.5 3 H24.5 V11 A8.5 8.5 0 0 1 18 19.3 V23 H21.5 A1.5 1.5 0 0 1 23 24.5 V28 H9 V24.5 A1.5 1.5 0 0 1 10.5 23 H14 V19.3 A8.5 8.5 0 0 1 7.5 11 Z';
  function e5Cup(kind, size) {
    const n = typeof kind === 'number' ? kind : null;
    const col = E5_CUP_COL[n && n <= 3 ? n : 'x'];
    const dash = kind === 'thin' ? ' stroke-dasharray="2 1.8"' : '';
    const cup = kind === 'thin' ? `<path d="${E5_CUP_PATH}" fill="none" stroke="${col}" stroke-width="1.6"${dash}/>` : `<path d="${E5_CUP_PATH}" fill="${col}"/>`;
    const num = n == null ? '' : `<text x="16" y="${n >= 10 ? 14 : 15.2}" text-anchor="middle" font-size="${n >= 10 ? 9 : 12.5}" font-weight="900" fill="#fff" font-family="Futura,Jost,system-ui">${n}</text>`;
    return `<i class="e5-cup" style="width:${size}px;height:${size}px" aria-label="${n ? `${n}位` : '走数が少ない'}"><svg viewBox="0 0 32 32">`
      + `<path d="M7.5 6 C2.5 6 2.5 13 8.6 14 M24.5 6 C29.5 6 29.5 13 23.4 14" fill="none" stroke="${col}" stroke-width="2.4"${dash}/>${cup}${num}</svg></i>`;
  }
  // 順位の印：トロフィーは1〜3位だけ。4位より下は数字だけ、走数30未満は「走数少」の文字だけ
  //   （2026-09-24 ユーザー「トロフィーは1〜3位まででいい」。灰色・点線の杯は同日やめた）
  const e5RankMark = (rank, size) => (rank <= 3 ? e5Cup(rank, size)
    : `<span class="e5-rkn" style="font-size:${Math.round(size * 0.5)}px"><b class="e5-dg">${rank}</b>位</span>`);
  const e5Rank = (r) => {
    if (!r.v) return '';
    if (r.thin) return '<span class="e5-rkm"><small class="e5-of">走数少</small></span>';
    return `<span class="e5-rkm">${e5RankMark(r.rank, 30)}<small class="e5-of">/${r.of}頭</small></span>`;
  };
  // 平均との差の棒：真ん中の線＝コース全体、右＝上回る（緑）・左＝下回る（赤）。端＝±20ポイント
  function e5Bar(r) {
    const R = 20;
    const d = r.d == null ? 0 : Math.max(-R, Math.min(R, r.d));
    const w = `${(Math.abs(d) / R) * 50}%`;
    const bar = d >= 0 ? `left:50%;width:${w}` : `right:50%;width:${w}`;
    const sg = r.d == null ? '' : `${r.d >= 0 ? '+' : '−'}${Math.abs(r.d).toFixed(1)}`;
    // 棒が長いときは数字を棒の中（白字）に入れて、枠の外にはみ出さないようにする
    const lab = r.d == null ? '' : Math.abs(d) > R * 0.6
      ? `<b class="e5-dd e5-dg in" style="${d >= 0 ? `right:calc(50% - ${w} + 5px)` : `left:calc(50% - ${w} + 5px)`}">${sg}</b>`
      : `<b class="e5-dd e5-dg" style="${d >= 0 ? `left:calc(50% + ${w} + 4px)` : `right:calc(50% + ${w} + 4px)`}">${sg}</b>`;
    return `<div class="e5-dv"><i class="e5-mid"></i><i class="e5-bar" style="${bar}"></i>${lab}</div>`;
  }
  function e5Row(r) {
    if (!r.v) {
      return `<div class="e5-row none">${e5Ic(r.dim)}<div class="e5-body"><div class="e5-l1"><i class="e5-lb">${r.label}</i>${e5Name(r)}</div>${e5None(r)}</div></div>`;
    }
    return `<div class="e5-row ${r.j}${r.thin ? ' thin' : ''}">${e5Ic(r.dim)}
      <div class="e5-body"><div class="e5-l1"><i class="e5-lb">${r.label}</i>${e5Name(r)}${e5Rank(r)}</div>
      <div class="e5-l2"><div class="e5-big"><b class="e5-dg">${r.v[3].toFixed(1)}<small>%</small></b><span class="e5-n"><b class="e5-dg">${r.v[0]}</b>走</span></div>${e5Bar(r)}</div></div></div>`;
  }
  // 表彰台：1〜3位に入った項目の絵を台に乗せる。1つの台に3つ以上なら絵を小さくし、4つ以上は2段に折り返す
  //   （直近200レースで、1つの台に3つ乗る馬は50頭・4つは6頭・5つは0頭。2026-09-24 数えた）
  function e5Podium(rows) {
    const step = (k, hgt) => {
      const xs = rows.filter((r) => r.v && r.rank === k);
      return `<div class="e5-ps s${k}"><div class="e5-pon${xs.length >= 3 ? ' s3' : ''}${xs.length >= 4 ? ' s4' : ''}">`
        + `${xs.map((r) => `<i class="e5-pic">${E5_ICON[r.dim]}<small>${E5_SHORT[r.dim]}</small></i>`).join('') || '<span class="e5-pz">—</span>'}</div>`
        + `<div class="e5-pst" style="height:${hgt}px">${e5Cup(k, 28)}</div></div>`;
    };
    return `<div class="e5-pod">${step(2, 34)}${step(1, 46)}${step(3, 26)}</div>`;
  }
  // 点数と総合順位（2026-09-24・試作 mockup-197 S3）。見やすさのための点数で、予想が当たるかは測っていない
  //   ユーザー「全部1位だったら100点を基準に」「順位が付かない項目は真ん中の10点で」。
  //   1項目20点×5項目＝100点。点＝20×(出走頭数−順位)÷(出走頭数−1)。1位＝20点（順位は走数30以上の馬どうし）。
  //   順位が付かない項目（走数30未満・このコースで0走・前走なし）は10点。総合順位は今日の出走馬を点数で並べたもの
  const E5_PT_MISS = 10;
  function e5Points(h) {
    return E5_DIMS.map(([dim]) => {
      const me = e5Val(dim, h).v;
      if (!me || me[0] < E5_THIN) return { dim, p: E5_PT_MISS, miss: true };
      const ok = H.map((x) => e5Val(dim, x).v).filter((v) => v && v[0] >= E5_THIN);
      // 点は出走頭数で配る（順位が付いた馬の数で配ると、3頭中3位が0点になり、順位の付かない馬の10点より下になった。2026-09-24 ユーザー指摘）
      const N = H.length, r = 1 + ok.filter((v) => v[3] > me[3]).length;
      return { dim, p: N <= 1 ? 20 : (20 * (N - r)) / (N - 1), miss: false };
    });
  }
  const e5Total = (h) => e5Points(h).reduce((a, x) => a + x.p, 0);
  // 5本の柱（項目ごとの点 0〜20・下に項目の絵）＋右に合計点と総合順位。順位が付かない項目の柱は斜線
  function e5Score(h) {
    const pts = e5Points(h);
    const tot = pts.reduce((a, x) => a + x.p, 0);
    const rank = 1 + H.filter((x) => x.number !== h.number && e5Total(x) > tot + 1e-9).length;
    const cols = pts.map((x) => `<div class="e5s-col${x.miss ? ' miss' : ''}"><i class="e5s-cb"><i style="height:${(x.p / 20) * 100}%"></i></i>`
      + `<b class="e5-dg">${Math.round(x.p)}</b><i class="e5s-ci">${E5_ICON[x.dim]}</i></div>`).join('');
    // トロフィーは1〜3位だけ。4位より下は「総合 N位」の数字だけ
    const rk = `<span class="e5s-rk${rank > 3 ? ' low' : ''}">${rank <= 3 ? e5Cup(rank, 40) : ''}`
      + `<small><em>総合</em><b class="e5-dg">${rank}</b>位<i>/${H.length}頭</i></small></span>`;
    return `<div class="e5s"><div class="e5s-cols">${cols}</div>`
      + `<div class="e5s-r"><div class="e5s-big"><b class="e5-dg">${Math.round(tot)}</b><small>点</small></div>${rk}</div></div>`;
  }
  function coursePage(h) {
    e5Load();
    const rows = e5Rows(h);
    const avg = e5Avg();
    // 見出しと凡例はカードの一番下の注釈（2026-09-24 ユーザー「一番下が良い。注釈みたいな感じで」）
    const note = avg == null ? '' : '<div class="e5-note"><span>数字はこのコースの複勝率</span>'
      + `<span><i class="e5-kx"></i>真ん中の線＝コース全体 <b class="e5-dg">${avg.toFixed(1)}</b>%</span></div>`;
    return `<div class="race20 rvC c3 mx hd-r3 b-page e5-page">
      <div class="h-card e5-card">${e5Score(h)}${e5Podium(rows)}${rows.map(e5Row).join('')}${note}</div></div>`;
  }

  function pageHtml(h, pg) {
    if (pg.k === 'rank') return m225Page(h);
    if (pg.k === 'p1') return basicPage(h);
    if (pg.k === 'course') return coursePage(h);
    if (pg.k === 'sum') return summaryPage(h);
    if (pg.k === 'all') return allPage(h, pg.from, pg.to);
    if (pg.k === 'tenkai') return tenkaiPage(h);
    if (pg.k === 'trend') return trendPage(h);
    return runPage(h, pg.i);
  }

  // ---------- 過去走ページ（2026-09-17 作り直し・検討中） ----------
  // 見る順番（ユーザー）：着順・着差 → 間隔 → コーナーごとの位置 → 斤量 → 馬場。
  // 今回との差は前走のページにだけ添える。残りの10項目は全部出し、説明する相手の横に小さく添える（下の runPage）。
  const toDate = (s) => (s ? new Date(String(s).replace(/\//g, '-') + 'T00:00:00') : null);
  const days = (a, b) => (a && b ? Math.round((a - b) / 86400000) : null);
  // 間隔は「約N週」だけで出す（2026-09-17 ユーザー決定）。週は日数÷7の四捨五入
  // 「約」は付けない（2026-09-17 ユーザー指示）
  const wk = (d) => (d == null ? '—' : `${Math.max(1, Math.round(d / 7))}週`);

  // cls：線と点の色（脚質の色 st-*。2026-09-17）
  function posFigure(r, field, cls) {
    const cs = String(r.corners || '').split('-').map(Number).filter((x) => x > 0);
    const fin = Number(r.finish);
    if (!cs.length || !field) return '<div class="yf-posnone">コーナーの記録なし</div>';
    const pts = cs.map((v, i) => ({ v, lab: `${i + 1 + (4 - cs.length)}角` }));
    if (fin > 0) pts.push({ v: fin, lab: '着', fin: true });
    const W = 300, H = 74, L = 34, R = 14, T = 17, B = 17;
    const x = (i) => L + (pts.length === 1 ? 0 : (i * (W - L - R)) / (pts.length - 1));
    const y = (v) => T + ((Math.min(v, field) - 1) / Math.max(field - 1, 1)) * (H - T - B);
    const line = pts.filter((q) => !q.fin).map((q, i) => `${x(i)},${y(q.v)}`).join(' ');
    const last = pts.length - 1;
    const finSeg = pts[last].fin && last > 0
      ? `<line x1="${x(last - 1)}" y1="${y(pts[last - 1].v)}" x2="${x(last)}" y2="${y(pts[last].v)}" class="fl"/>` : '';
    const dots = pts.map((q, i) => `<circle cx="${x(i)}" cy="${y(q.v)}" r="${q.fin ? 5 : 4}" class="${q.fin ? 'fd' : 'd'}"/>
      <text x="${x(i)}" y="${y(q.v) - 8}" class="v">${q.v}</text>
      <text x="${x(i)}" y="${H - 5}" class="c">${q.lab}</text>`).join('');
    return `<svg class="yf-pos ${cls || ''}" viewBox="0 0 ${W} ${H}" role="img" aria-label="コーナーごとの位置 ${esc(r.corners)}（${field}頭立て）">
      <line x1="${L}" y1="${T}" x2="${W - R}" y2="${T}" class="g"/>
      <line x1="${L}" y1="${H - B}" x2="${W - R}" y2="${H - B}" class="g"/>
      <text x="${L - 6}" y="${T + 4}" class="ax">先頭</text>
      <text x="${L - 6}" y="${H - B + 4}" class="ax">最後方</text>
      <polyline points="${line}" class="ln"/>${finSeg}${dots}
    </svg>`;
  }


  // ---------- 今回と同じ条件で好走していた札に色（2026-09-17 ユーザー決定・案C＋2行目の線） ----------
  // 条件は 間隔・斤量・馬場・騎手 の4つ。馬ごとに「今回と同じ条件の過去走」を数え、
  //   同じ条件で2走以上 かつ 3着内1回以上 かつ その条件の3着内率 ≥ 全戦績の3着内率
  // を満たした条件だけ、その条件で3着内だった走の札に色を付ける。
  // 過去走は past_runs と career_runs を race_id で合わせ、今回のレース日より前だけ使う。
  // 線の根拠：公開済み392レース・17,712組で、色あり今回3着内27.6%／同じ強さの色なし23.1%（+4.5pt）。
  const nj = (x) => String(x || '').normalize('NFKC').replace(/[\s.．・]/g, '');
  // 馬場状態の書き方をそろえる（2026-09-21）。今回のレースは「稍重」「不良」で入るのに、
  // 過去走は「稍」「不」の1文字で入っている。そのまま比べていたので、稍重と不良の日は
  // どの馬も「今回と同じ条件で0走」になっていた（良と重はたまたま同じ字なので合っていた）。
  const ng = (g) => ({ '稍重': '稍', '不良': '不' }[g] || g || '');
  const gapBand = (dd) => (dd == null ? null : dd / 7 <= 2.5 ? 0 : dd / 7 <= 5.5 ? 1 : dd / 7 <= 9.5 ? 2 : 3);
  const finN = (x) => { const v = parseInt(x, 10); return Number.isFinite(v) ? v : null; };
  const COND = {};
  function condOf(h) {
    if (COND[h.number]) return COND[h.number];
    const rd = toDate((site.race || {}).date);
    const map = {};
    [...(h.career_runs || []), ...(h.past_runs || [])].forEach((x) => { if (x.race_id && x.date) map[x.race_id] = x; });
    const runs = Object.values(map).filter((x) => toDate(x.date) < rd && finN(x.finish) != null)
      .sort((a, b) => (a.date < b.date ? 1 : -1));
    const gapOf = {};
    runs.forEach((x, i) => { gapOf[x.race_id] = runs[i + 1] ? days(toDate(x.date), toDate(runs[i + 1].date)) : null; });
    const today = {
      gap: runs[0] ? gapBand(days(rd, toDate(runs[0].date))) : null,
      weight: h.weight_carried != null ? Number(h.weight_carried) : null,
      going: ng((site.race || {}).going) || null,
      jockey: nj(h.jockey),
    };
    const same = {
      gap: (x) => gapOf[x.race_id] != null && gapBand(gapOf[x.race_id]) === today.gap,
      weight: (x) => today.weight != null && Number(x.weight) === today.weight,
      going: (x) => today.going != null && ng(x.condition) === today.going,
      jockey: (x) => today.jockey && nj(x.jockey) === today.jockey,
    };
    const tot = runs.length;
    const top = runs.filter((x) => finN(x.finish) <= 3).length;
    const out = { same, lit: {}, stat: {} };
    for (const k of Object.keys(same)) {
      const xs = runs.filter(same[k]);
      const t = xs.filter((x) => finN(x.finish) <= 3).length;
      out.stat[k] = `今回と同じ条件で${xs.length}走・3着内${t}回（全戦績 ${tot}走・3着内${top}回）`;
      out.lit[k] = tot >= 2 && xs.length >= 2 && t >= 1 && t / xs.length >= top / tot;
    }
    // 過去走ページの走の間隔は、合わせた一覧の上での間隔で判定する
    out.gapOf = gapOf;
    out.runs = runs;
    out.today = today;
    return (COND[h.number] = out);
  }
  // この走のこの札に色を付けるか
  function hitOf(h, r, k) {
    const c = condOf(h);
    return c.lit[k] && finN(r.finish) != null && finN(r.finish) <= 3 && c.same[k](r);
  }


  // ---------- クラスの札（本番 race.js の shutubaRaceClass / CLASS_CSS と同じ分け方・同じ色） ----------
  const CLASS_CSS = {
    '新馬': 'c-shin', '未勝利': 'c-mi', '1勝': 'c-w1', '2勝': 'c-w2', '3勝': 'c-w3',
    'OP': 'c-op', 'L': 'c-l', 'G3': 'c-g3', 'G2': 'c-g2', 'G1': 'c-g1',
    'Jpn1': 'c-jpn1', 'Jpn2': 'c-jpn2', 'Jpn3': 'c-jpn3', '重賞': 'c-jusho',
  };
  function raceClass(grade, name) {
    const g = String(grade || '').trim();
    const n = String(name || '');
    if (g === 'JpnI') return 'Jpn1';
    if (g === 'JpnII') return 'Jpn2';
    if (g === 'JpnIII') return 'Jpn3';
    if (g === '重賞') return '重賞';
    if (g === 'GI' || g === 'G1' || n.includes('(GI)')) return 'G1';
    if (g === 'GII' || g === 'G2' || n.includes('(GII)')) return 'G2';
    if (g === 'GIII' || g === 'G3' || n.includes('(GIII)')) return 'G3';
    if (g === 'L' || n.includes('(L)')) return 'L';
    if (g === 'OP' || n.includes('(OP)') || n.includes('オープン')) return 'OP';
    for (const k of ['3勝', '2勝', '1勝']) if (g === k || n.includes(`${k}クラス`)) return k;
    if (n.includes('未勝利')) return '未勝利';
    if (n.includes('新馬')) return '新馬';
    return g;
  }
  // 中央の10場。これ以外で走った走は、中央のクラス分けが当てはまらないので「地方」の札にする
  const JRA_TRACKS = ['札幌', '函館', '福島', '新潟', '東京', '中山', '中京', '京都', '阪神', '小倉'];
  const clsBadge = (c) => (c ? `<span class="cb ${CLASS_CSS[c] || ''}">${esc(c)}</span>` : '');
  const stripClass = (name) => String(name || '').replace(/\((?:GI|GII|GIII|JpnI|JpnII|JpnIII|L|OP|[123]勝クラス|重賞)\)\s*$/, '').trim();
  // 最高成績「未勝利1着」「1勝クラス2着」「G3 6着」「L4着」を、クラスと着順に分ける
  function bestParts(b) {
    const m = String(b || '').match(/^(新馬|未勝利|[123]勝(?:クラス)?|OP|L|G[123]|Jpn[123]|重賞)\s*(\d+)着$/);
    if (!m) return null;
    return { cls: m[1].replace('クラス', ''), fin: Number(m[2]) };
  }

  // 騎手名は1行に収める。4枚並びの札は幅が狭いので、長い名前ほど字を小さくする（7字＝ハマーハンセン が 10px で収まる）
  const jkFs = (name) => { const n = [...String(name || '')].length; return n <= 4 ? 15 : n <= 5 ? 13 : n <= 6 ? 11.5 : 10; };

  // ---------- 1ページ目（基本）を過去走ページと同じ札の形に（2026-09-17 ユーザー指示） ----------
  // 中身は本番の馬名ポップアップと同じ：見出し（AIの印・馬番・馬名・性齢・斤量・騎手・オッズ・人気）、通算成績、地雷／穴の理由、
  // コース適性（h.course_record）、レースの型べつ成績（h.race_type_record ＋ 今日の見立て site.prediction.scenario）。
  // 通算成績とコース適性の着別度数は、1着・2着・3着を金銀銅に塗らない（2026-09-21 ユーザー指示）。
  //   0 の所だけ薄くして、走っていない条件が一目で分かるようにする
  const recHtml = (c) => `<span class="rec">${(c || [0, 0, 0, 0]).map((v) => `<b class="${v ? '' : 'zr'}">${v}</b>`).join('<i>-</i>')}</span>`;
  const top3Pct = (c) => { const n = c.reduce((a, b) => a + b, 0); return n ? Math.round(((c[0] + c[1] + c[2]) / n) * 100) : null; };
  // コース適性のカード（好走率の版）。**中身は race.js の aptCardHtml が正本。**
  //   2つに書き分けると決まりの数字がズレるので、ここでは呼ぶだけにする（2026-09-24）。
  //   基本ページだけ、内・中・外の輪の段を足す（zones・handoff_2026-09-28_waku-chokyo.md）。今日の位置は取消を除いた頭数で決める
  //   2026-10-13 から見出しなし（head:false）で取り、レースの型と1枚のカードに入れる
  const aptCard = (h) => (window.AptCard ? window.AptCard(h, site.race, true,
    { zones: true, head: false, field: (site.horses || []).filter((x) => !x.scratched).length }) : '');
  // 今回の調教のランク（S〜D）。見出しの「オッズ・人気」の右に文字1つだけ出す（2026-09-28 ユーザー「調教はランクだけでいいな」）。
  //   色は展開タブの脚質のランク（TK_GC）と同じ。publish の training_rank が無いレース・馬は「—」
  const TR_GC = { S: '#0B5E2E', A: '#1F6B3A', B: '#4E5862', C: '#8E4A36', D: '#A32B1F' };
  const trCell = (h) => {
    const g = (h.training_rank || {}).grade;
    return `<div class="b-od b-tr"><i>調教</i>${g && TR_GC[g]
      ? `<b class="b-trg" style="background:${TR_GC[g]}">${esc(g)}</b>` : '<b class="b-trg none">—</b>'}</div>`;
  };

  // 今日の脚質（2026-10-13・mockup-304）。publish の running_style＝自前の脚質判定で出した今日の脚質（逃/先/差/追）。
  //   色の札は展開のページの脚質の色（st-*）。下の4マスの◀は出馬表の脚質の印（race.js legBar）と同じ並び（左から逃・先・差・追）
  const ST_CELL = { 逃: ['逃げ', 'st-nige', 0], 先: ['先行', 'st-sen', 1], 差: ['差し', 'st-sashi', 2], 追: ['追込', 'st-oi', 3] };
  const stCell = (h) => {
    const s = ST_CELL[String(h.running_style || '').charAt(0)];
    return `<div class="b-od b-st"><i>今日の脚質</i>${s ? `<b class="b-stp ${s[1]}">${s[0]}</b>` : '<b class="b-stp none">—</b>'}
      <span class="b-lc">${[0, 1, 2, 3].map((i) => `<i class="${s && s[2] === i ? `on ${s[1]}` : ''}">${s && s[2] === i ? '◀' : ''}</i>`).join('')}</span></div>`;
  };

  function basicPage(h) {
    const P0 = P(h.number);
    const race = site.race || {};
    const nlen = [...String(h.name || '')].length;
    const nfs = nlen <= 6 ? 22 : nlen <= 8 ? 19 : 17;
    // 通算の着順（1着-2着-3着-着外）は戦績のデータから直接数える（race.js の careerLine と同じ数え方）。
    //   前は馬名の札の「通算N戦 1-1-1-7」の文字から取り出していたが、その行から「通算N戦」を外した
    //   （2026-09-24）ら読めなくなり、全頭「—」になった。文字を読む作りはやめる
    const allRuns = (h.past_runs || []).concat(h.career_runs || []);
    const car = allRuns.length ? allRuns.reduce((c, r) => {
      const f = parseInt(r.finish, 10);
      c[(f >= 1 && f <= 3) ? f - 1 : 3] += 1;
      return c;
    }, [0, 0, 0, 0]) : null;
    const kg = h.weight_carried != null ? String(h.weight_carried).replace(/\.0$/, '') : '—';
    const hdr = `<div class="h-card b-hd">
      <div class="b-hd1">${umaBox(h.number, h.gate)}<b class="b-nm" style="font-size:${nfs}px">${esc(h.name)}</b>${P0.badge}</div>
      <div class="b-hd2"><span>${esc(h.sex_age || '')}</span><span class="bt-num">${esc(kg)}kg</span><span>${esc(h.jockey || '')}</span></div>
      <div class="b-hd3">
        <div class="b-od"><i>オッズ</i><b class="bt-num">${h.odds != null ? h.odds.toFixed(1) : '—'}<small>倍</small></b></div>
        <div class="b-od"><i>人気</i><b class="bt-num">${esc(h.popularity ?? '—')}<small>番</small></b></div>
        ${trCell(h)}
        ${'' /* 通算（1-1-1-7）は外し、今日の脚質に替えた（2026-10-13 ユーザー「通算いらない／今日の予想される脚質を表示したい」・mockup-304） */}
        ${stCell(h)}
      </div>
      ${'' /* 145-spec（2026-10-19 ユーザー「出馬表の馬名を押した時の詳細部分でも出るようにしてほしい」）: 勝率・連対率・複勝率の3つの輪。
             部品は race.js の rvPopHtml（window.RvPop・出馬表の切り替えと同じ色の決まり）。率の無い古いレースでは何も出さない */}
      ${window.RvPop ? window.RvPop(h, site) : ''}
      ${P0.why ? `<div class="b-why">${P0.why}</div>` : ''}
    </div>`;
    // コース適性：今回の競馬場の行は見出しを強め、足切りを通った今日の行（本番の aptPass）は緑
    const cr = h.course_record || {};
    const today = (cr.rows || [])[2];
    const aptOk = today && today.counts && (today.counts[0] + today.counts[1] + today.counts[2]) >= 1 && today.counts.reduce((a, b) => a + b, 0) >= 2;
    // 回りは今回のコースの回りの行だけ出す（2026-09-17 ユーザー指示）。回りが分からない（直線など）レースでは両方とも出さない
    const dirLab = race.direction === '右' ? '右回り' : race.direction === '左' ? '左回り' : null;
    // 重・不良の行は、今回の馬場が重か不良のときだけ出す（同日ユーザー指示）
    const heavyNow = ['重', '不良'].includes(race.going);
    // 今回と同じ条件の行（今回の場／今回の場×距離／全場の今回の距離／今回の回り）に、新聞と同じ帯（126-spec §3 条件A）を付ける
    const distLab = `全場${race.surface || ''}${race.distance || ''}m`;
    const isToday = (r, i) => i === 1 || i === 2 || r.label === distLab || r.label === dirLab;
    const bandA = (c) => (c[0] + c[1] + c[2]) >= 1 && c.reduce((a, b) => a + b, 0) >= 2;
    const crRows = (cr.rows || []).map((r, i) => {
      if (/^[右左]回り$/.test(r.label) && r.label !== dirLab) return '';
      if (/^重不/.test(r.label) && !heavyNow) return '';
      const n = r.counts.reduce((a, b) => a + b, 0);
      const pct = top3Pct(r.counts);
      const here = race.track && String(r.label).includes(race.track);
      // 母数の大きい「全場の今回の距離」「今回の回り」の2行は、3着内率が通算の3着内率以上のときだけ帯（同日ユーザー指示）
      const wide = r.label === distLab || r.label === dirLab;
      const carPct = car ? top3Pct(car) : null;
      const band = isToday(r, i) && bandA(r.counts) && (!wide || (carPct != null && pct != null && pct >= carPct));
      return `<div class="b-cr${n ? '' : ' zero'}${here ? ' here' : ''}${band ? ' band' : ''}">
        <span class="b-crl">${esc(r.label)}</span>${recHtml(r.counts)}
        <span class="b-bar"><i style="width:${pct ?? 0}%"></i></span><span class="b-crp bt-num">${pct == null ? '' : `${pct}%`}</span></div>`;
    }).join('');
    // 好走率の版（2026-09-24 決定）。publish が apt を載せていないレースだけ、下の着別度数の表に落ちる
    const aptIn = aptCard(h);
    const crCard = `<div class="h-card b-crd"><div class="h-top"><span class="h-t">コース適性</span><span class="h-r">中央のみ・全走　右は3着内率</span></div>${crRows ||
      '<div class="b-none">記録なし</div>'}</div>`;
    // レースの型べつ成績。**中身は race.js の raceTypeCardHtml が正本**（馬名の札と同じ形・2026-09-24）
    //   2026-10-13 から、コース適性とレースの型を1枚のカードに入れる（mockup-306。間は線1本）
    //   2026-12-24 ユーザー「レースの型を押すとひっくり返って今日の展開画面が見れるようにしたい」。
    //   同日 ユーザー「今日の展開ってボタンを押した時だけ反転するように」。押せるのは見出しの札だけ（rtOpen）
    const chip = tenkaiHas() ? `<span class="yf-rtgo" role="button">${RT_FLIP_IC}今日の展開</span>` : '';
    const rt = window.RtCard ? window.RtCard(h, site, true, chip) : '';
    const one = aptIn ? `<div class="h-card b-crd b-apt2">${aptIn}${rt}</div>` : `${crCard}${rt ? `<div class="h-card b-crd b-apt2">${rt}</div>` : ''}`;
    return `<div class="race20 rvC c3 mx hd-r3 b-page">${hdr}${one}</div>`;
  }


  // ---------- 2ページ目：直近5走のまとめ（2026-09-17） ----------
  // 1走＝1枚の横長の札。左の色の帯＝その走の脚質、着順・タイム・上がりは1〜3位を金銀銅、距離は芝緑・ダート橙。
  // 札を押すと、その走のページへ飛ぶ。
  function miniPos(r, field, cls) {
    const cs = String(r.corners || '').split('-').map(Number).filter((x) => x > 0);
    const fin = Number(r.finish);
    if (!cs.length || !field) return '<span class="sm-nopos">位置の記録なし</span>';
    const pts = cs.concat(fin > 0 ? [fin] : []);
    const W = 96, H = 26, P = 4;
    const x = (i) => P + (pts.length === 1 ? 0 : (i * (W - 2 * P)) / (pts.length - 1));
    const y = (v) => P + ((Math.min(v, field) - 1) / Math.max(field - 1, 1)) * (H - 2 * P);
    const lastIsFin = fin > 0;
    const line = pts.slice(0, lastIsFin ? -1 : undefined).map((v, i) => `${x(i)},${y(v)}`).join(' ');
    const n = pts.length - 1;
    return `<svg class="sm-pos yf-pos ${cls}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
      <line x1="${P}" y1="${P}" x2="${W - P}" y2="${P}" class="g"/><line x1="${P}" y1="${H - P}" x2="${W - P}" y2="${H - P}" class="g"/>
      <polyline points="${line}" class="ln"/>
      ${lastIsFin && n > 0 ? `<line x1="${x(n - 1)}" y1="${y(pts[n - 1])}" x2="${x(n)}" y2="${y(pts[n])}" class="fl"/>` : ''}
      ${pts.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="${lastIsFin && i === n ? 3 : 2.2}" class="${lastIsFin && i === n ? 'fd' : 'd'}"/>`).join('')}
    </svg>`;
  }
  // 休養の見出し（本番 race.js restLabel と同じ言い方）
  const restLabel = (days) => {
    const months = days / 30.4; const n = Math.trunc(months); const half = (months - n) >= 0.5 ? '半' : '';
    if (n >= 12) return `${Math.floor(n / 12)}年${(n % 12) >= 6 ? '半' : ''}休養`;
    return `${Math.max(n, 1)}ヵ月${half}休養`;
  };
  // 2ページ目：直近5走のまとめ。本番の戦績の札（.vrun）に出ている項目をできるだけ入れる（2026-09-17 ユーザー指示）
  //   着順・着差・勝ち馬と最高成績・Lv／日付・場・クラス・レース名・距離と馬場／時計・通過順・上がり・展開／
  //   騎手・斤量・馬体重・枠番と馬番・頭数・人気／メモ（出遅れ など）／90日以上空いた所に休養の帯
  //   左の色の枠線は外した（同日ユーザー指示）
  const rnFs = (n) => { const k = [...n].length; return k <= 7 ? 12 : k <= 8 ? 11 : 9.5; };
  function summaryRun(h, r, i) {
    const race = site.race || {};
    const field = Number(r.field_size || r.runners) || null;
    const fin = Number(r.finish);
    const mg = marginSec(r.margin);
    const c1 = Number(String(r.corners || '').split('-')[0]) || null;
    const st = !c1 || !field ? null : c1 === 1 ? '逃げ' : c1 / field <= 0.33 ? '先行' : c1 / field <= 0.66 ? '差し' : '追込';
    const closeTh = { '芝': 0.4, 'ダート': 0.6 }[r.surface] ?? 0.5;
    const hitLab = { gap: '間隔', weight: '斤量', going: '馬場', jockey: '騎手' };
    const bp = bestParts(r.winner_best);
    const md = (v) => (v === 1 ? 'md1' : v === 2 ? 'md2' : v === 3 ? 'md3' : '');
    const cls = raceClass(r.grade, r.race_name);
    // 「4歳以上2勝クラス」はクラスの札と重なるので年齢だけ残す。長い名前は字を小さくして切れないようにする
    const rn = String(stripClass(r.race_name) || '').replace(/^(\d歳(?:以上)?)(?:未勝利|新馬|[123]勝クラス)$/, '$1').replace(/^JRA交流/, '').replace(/\(\d歳(?:以上)?\)$/, '');
    return {
      i, raw: r, label: RUN_LABEL[i], fin, finTxt: r.finish ?? '—', finMd: md(fin),
      date: String(r.date || '').slice(2).replace(/\//g, '.'), track: r.track || '',
      clsHtml: cls ? clsBadge(cls) : (JRA_TRACKS.includes(r.track) ? '' : '<span class="cb c-jusho">地方</span>'),
      rn, rnFs: rnFs(rn),
      sf: String(r.surface || '').startsWith('ダ') ? 'sf-dt' : String(r.surface || '').startsWith('芝') ? 'sf-tf' : '',
      sfTxt: r.surface ? r.surface.slice(0, 1) : '', dist: r.distance || '', going: r.condition || '',
      mg, mgTxt: mg == null ? '—' : `${mg < 0 ? '−' : mg > 0 ? '+' : ''}${Math.abs(mg).toFixed(1)}`,
      mgPlain: mg == null ? '—' : `${mg < 0 ? '−' : ''}${Math.abs(mg).toFixed(1)}`,
      band: fin === 1 ? 'win' : (mg != null && Math.abs(mg) <= closeTh ? 'close' : ''),
      winLab: fin === 1 ? '2着' : '勝ち', winner: r.winner || '—',
      bpHtml: bp ? `<span class="sm-bp">${clsBadge(bp.cls)}<b class="${md(bp.fin)}">${bp.fin}着</b></span>` : '',
      lv: r.level_grade ? `<span class="lv lv-${esc(String(r.level_grade).toLowerCase())}"><i>Lv</i>${esc(r.level_grade)}</span>` : '',
      // その走のこの馬の調教ランク（S〜D）。直近5走の札でレースレベルの代わりに出す（2026-10-18 ユーザー「レースレベルじゃなくて、その馬の調教ランクを載せてほしい」）。
      //   色は今回の調教の札（TR_GC）と同じ。publish の training_rank が無い走（地方・調教の記録なし・この日より前に公開したレース）は「—」
      tr: (() => {
        const g = (r.training_rank || {}).grade;
        const c = g && TR_GC[g] ? TR_GC[g] : '#8E8E93';
        return `<span class="lv sv-tr" style="color:${c}"><i>調教</i>${esc(g && TR_GC[g] ? g : '—')}</span>`;
      })(),
      time: r.time || '—', tg: { f1: 'md1', f2: 'md2', f3: 'md3' }[r.time_grade] || '',
      corners: String(r.corners || '').split('-').filter(Boolean),
      up: r.last_3f || '—', rk: r.last3f_rank != null ? Number(r.last3f_rank) : null,
      rkMd: r.last3f_rank != null ? md(Number(r.last3f_rank)) : '',
      st, stc: { '逃げ': 'st-nige', '先行': 'st-sen', '差し': 'st-sashi', '追込': 'st-oi' }[st] || 'st-none',
      sc: r.scenario || '', jockey: r.jockey || '', jkLong: [...String(r.jockey || '')].length >= 6,
      weight: r.weight || '—', bw: r.body_weight || '—', waku: r.waku ?? '—', umaban: r.umaban ?? '—',
      field: field ?? '—', pop: r.popularity ?? '—',
      notes: (r.note_labels || []).slice(0, 2),
      hits: ['gap', 'weight', 'going', 'jockey'].filter((k) => hitOf(h, r, k)).map((k) => hitLab[k]),
      race,
    };
  }
  const smCorners = (d) => d.corners.map((c) => `<i class="bt-num">${esc(c)}</i>`).join('');
  const smStyle = (d) => (d.st ? `<b class="sm-st ft3-style ${d.stc}">${d.st}</b>` : '');
  const smFoot = (d, cls) => (d.notes.length || d.hits.length
    ? `<div class="${cls}">${d.notes.map((n) => `<em>${esc(n)}</em>`).join('')}${d.hits.length ? `<b class="sm-hit">同条件で好走：${d.hits.join('・')}</b>` : ''}</div>` : '');
  // 1走＝強弱の3段の札（2026-09-17 決定・S1）：強＝着順・着差・レース名／中＝勝ち馬・時計・上がり・通過／弱＝騎手や斤量などは灰色の1行
  //   1段5行の形（S0）・列そろえ（S2）・ウィジェット（S3）と、色の案 C1〜C3 は選ばなかった
  //   地の色：1着＝金、僅差の負け＝銀の地＋銀の枠（sm-page の bc-b4。2026-09-17 決定）
  // 過去走ページ（3〜7ページ目）の僅差も銀の地＋銀の枠にそろえる（html の rc-frame。2026-09-17 決定）
  document.documentElement.classList.add('rc-frame');
  // 1走＝1枚の札（2026-09-24 作り直し・試作 mockup-210〜214 の A）。過去走のページと同じ決まりにそろえた：
  //   文字の見出しは紺一色の小さな絵、1〜3着・時計の優秀度・上がり1〜3位は金銀銅の杯、赤は使わない。
  //   各段は決まった幅の列に置き、5枚の札で縦の位置がそろう（ユーザー「各段を上下と合うように整列させてほしい」）
  //   ①日付｜場｜距離（芝・ダートの札）｜馬場｜馬番（枠の色の四角）｜頭数 ②クラス・レース名・Lv ③勝ち馬・最高成績・脚質の札
  //   ④タイム｜上がり｜通過順 ⑤騎手｜斤量｜馬体重｜展開（灰の札のペース＋王冠つきの前・差）⑥メモの札と同条件で好走（同じ大きさで左から）
  //   左の列：着順（杯）・着差の札・人気。上がりの順位の文字と前半の通過タイムは出さない（ユーザー指示）
  const smIc = (k) => `<i class="sv-ic">${R_ICON[k]}</i>`;
  const SM_CROWN = '<svg viewBox="0 0 20 16" class="sx-crown"><path d="M2 12 L3.5 4 L7.5 8 L10 2.5 L12.5 8 L16.5 4 L18 12 Z" fill="#E0A800"/><rect x="2" y="12.6" width="16" height="2.6" rx="1" fill="#E0A800"/></svg>';
  // 馬場（2026-10-13 ユーザー決定・試作 mockup-292 の「A1 良は字だけ」×「灰の濃淡」）。
  //   良は札にせず字だけ。稍・重・不は札にして、濡れるほど灰を濃くする（稍＝薄い灰／重＝灰／不＝黒に近い灰）。
  //   値は 良・稍・重・不 の1文字（past_runs.condition）。それ以外が来たら今までどおり字だけ出す
  function smGoing(g) {
    const n = ['良', '稍', '重', '不'].indexOf(String(g || ''));
    return n === -1 ? `<span>${esc(g || '')}</span>` : `<span class="sva-gd k${n}">${esc(g)}</span>`;
  }
  function smCardA(d) {
    const r = d.raw;
    const bg = d.band ? `bd-${d.band}` : '';
    const ub = Number(r.umaban), wk = Number(r.waku);
    const fin = `<div class="s1-l sv-l"><i>${d.label}</i>${d.fin >= 1 && d.fin <= 3 ? e5Cup(d.fin, 20) : ''}<b class="bt-num ${d.finMd}">${esc(d.finTxt)}<small>着</small></b>
      <span class="sv-mg bt-num ${d.band}">${d.mgPlain}<small>秒</small></span>
      <span class="sv-pop">${smIc('pop')}<b class="bt-num">${esc(d.pop)}</b>人気</span></div>`;
    const meta = `<div class="sva-meta"><span class="bt-num">${esc(d.date)}</span><span>${esc(d.track)}</span>
      <b class="sva-sf ${d.sf}">${esc(d.sfTxt)}<b class="bt-num">${esc(d.dist)}</b></b>${smGoing(d.going)}
      ${ub ? `<span class="sw1">${umaBox(ub, wk, 'sm')}<small>番</small></span>` : '<span></span>'}
      <span class="sv-fp">${smIc('field')}<b class="bt-num">${d.field}</b>頭</span></div>`;
    const title = `<div class="s1-title">${d.clsHtml}<b style="font-size:${d.rnFs + 2}px">${esc(d.rn)}</b><span class="s1-sp"></span>${d.tr}</div>`;
    const win = `<div class="s1-win sva-win"><i>${d.winLab}</i><span>${esc(d.winner)}</span>${d.bpHtml}<span class="s1-sp"></span>${smStyle(d)}</div>`;
    const tm = `<span class="sv-tm">${d.tg ? e5Cup({ md1: 1, md2: 2, md3: 3 }[d.tg], 15) : smIc('time')}<b class="bt-num ${d.tg}">${esc(d.time)}</b></span>`;
    const up = `<span class="sv-up">${smIc('up')}<b class="bt-num ${d.rkMd}">${esc(d.up)}</b>${d.rk != null && d.rk <= 3 ? e5Cup(d.rk, 13) : ''}</span>`;
    const perf = `<div class="sva-perf">${tm}${up}<span class="sm-cn">${smCorners(d)}</span></div>`;
    // 展開：ペースは灰の札、決着は王冠つきの「前」か「差」（過去走のページの決着と同じ印）。「後」＝差し・追込で決まったレース
    const [scP, scS] = String(d.sc || '').split('・');
    const sc = d.sc ? `<span class="sx"><b class="sx-p">${esc(scP)}</b>${SM_CROWN}<b class="sx-s">${scS === '前' ? '前' : '差'}</b></span>` : '<span></span>';
    const cond = `<div class="sva-cond"><span>${smIc('jockey')}<b class="sv-jk">${esc(d.jockey)}</b></span><span>${smIc('kg')}<b class="bt-num">${esc(d.weight)}</b><small>kg</small></span>
      <span>${smIc('bw')}<b class="bt-num">${esc(d.bw)}</b><small>kg</small></span>${sc}</div>`;
    return `<div class="s1-card sv sva ${bg}">${fin}<div class="s1-m">${meta}${title}${win}${perf}${cond}${smFoot(d, 's1-foot')}</div></div>`;
  }

  function smCard1(d) {
    const bg = d.band ? `bd-${d.band}` : '';
    const upTag = d.rk != null ? `<small>${d.rk}位</small>` : '';
    // 2026-09-21：札を押してもその走のページへは飛ばさない（ユーザー指示）。その走を見るのはページ送りで
    return `<div class="s1-card ${bg}">
      <div class="s1-l"><i>${d.label}</i><b class="bt-num ${d.finMd}">${esc(d.finTxt)}<small>着</small></b>
        <span class="s1-mg bt-num">${d.mgTxt}</span></div>
      <div class="s1-m">
        <div class="s1-meta"><span class="bt-num">${esc(d.date)}</span><span>${esc(d.track)}</span>
          <b class="bt-num ${d.sf}">${esc(d.sfTxt)}${esc(d.dist)}</b><span>${esc(d.going)}</span>
          <span class="s1-sp"></span><span class="bt-num">${d.field}頭 ${esc(d.pop)}人気</span></div>
        <div class="s1-title">${d.clsHtml}<b style="font-size:${d.rnFs + 2}px">${esc(d.rn)}</b><span class="s1-sp"></span>${d.lv}</div>
        <div class="s1-win"><i>${d.winLab}</i><span>${esc(d.winner)}</span>${d.bpHtml}</div>
        <div class="s1-perf"><b class="bt-num s1-tm ${d.tg}">${esc(d.time)}</b>
          <span class="s1-up"><i>上がり</i><b class="bt-num ${d.rkMd}">${esc(d.up)}</b>${upTag}</span>
          <span class="sm-cn">${smCorners(d)}</span>${smStyle(d)}</div>
        <div class="s1-sub"><span class="s1-jk">${esc(d.jockey)}</span><span class="bt-num">${esc(d.weight)}kg</span>
          <span class="bt-num">${esc(d.bw)}kg</span><span class="bt-num">${esc(d.waku)}枠${esc(d.umaban)}番</span>
          <span class="s1-sc">${esc(d.sc)}</span></div>
        ${smFoot(d, 's1-foot')}
      </div></div>`;
  }

  // 2ページ目：直近5走のまとめ。本番の戦績の札（.vrun）に出ている項目をできるだけ入れる（2026-09-17 ユーザー指示）
  //   90日以上空いた所に休養の帯。左の色の枠線は外した（同日ユーザー指示）
  function summaryPage(h) {
    const runs = (h.past_runs || []).slice(0, 5);
    const race = site.race || {};
    const gapOf = condOf(h).gapOf;
    const restRow = (dd) => `<div class="sm-rest">${restLabel(dd)}（${dd}日）</div>`;
    const out = [];
    const nowGap = runs[0] ? days(toDate(race.date), toDate(runs[0].date)) : null;
    if (nowGap != null && nowGap >= 90) out.push(restRow(nowGap));
    runs.forEach((r, i) => {
      out.push(smCardA(summaryRun(h, r, i)));   // 2026-09-24 から smCardA（前の形 smCard1 は残してある）
      const g = gapOf[r.race_id];
      if (i < runs.length - 1 && g != null && g >= 90) out.push(restRow(g));
    });
    return `<div class="race20 rvC c3 mx hd-r3 sm-page sm-s1 bc-b4">${out.join('')}</div>`;
  }
  // 展開のページ（2026-09-17 ユーザー指示）。本番の出馬表「展開」（race.js renderOverview20 の出力）をそのまま使い、
  //   （出馬表の裏に描かれた .tenkaiview の中身を写す）。上の「コースの形」（コース図・距離の帯）だけ外す。残るのは 馬場の1本バー／今週の馬場／このコースの枠順成績／脚質と展開（ペース2行つき）。
  //   中身はレースで共通なので、どの馬でも同じ。その馬の馬番だけ脚質の区画で目立たせる。
  //   長いので、ほかのページと同じく札に収まるまで縮めて見せる（fitPage）。枠や馬番を押して開く本番の札は、この画面では開かない
  // その馬の目立たせ方は、脚質の区画ごと明るくし、ほかの馬番を灰色にする（2026-09-17 決定・H3。黒い輪 H0・薄くする H1・一文 H2 は選ばなかった）
  let tenkaiCache = null;
  // 基本のページの「レースの型」の見出しの札「今日の展開」→ 裏返って今日の展開（馬場・ペース・今週の結果・この馬を強調した展開ボード）。2026-12-24
  //   裏返す動きは絞り込みの札と同じ m225Open。裏はどこを押しても表に戻る。見るだけなので金の枠は付けない（pg を渡さない）
  const RT_FLIP_IC = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M2.5 6.2A5.6 5.6 0 0 1 13 4.6"/><path d="M13.4 1.8v3.1h-3.1"/><path d="M13.5 9.8A5.6 5.6 0 0 1 3 11.4"/><path d="M2.6 14.2v-3.1h3.1"/></svg>';   // race.js R27_FLIP_IC と同じ絵
  const tenkaiHas = () => !!document.querySelector('.race20 .tenkaiview .lz');   // 展開の面が組めたレースだけ
  function rtOpen(target) {
    if (M225_BACK || !target.closest('.yf-rtgo') || !tenkaiHas()) return false;
    m225Open({ title: '今日の展開', page: tenkaiPage(Q[S.idx]) }, Q[S.idx]);
    return true;
  }
  function tenkaiPage(h) { return tkMap(h, tkParse(tenkaiWrap(h))); }   // 2026-09-24 から上から見たレースの図（tkMap）。前の形（tkDesign）は同日に消した
  // コースの傾向のページ（2026-10-19 ユーザー決定・mockup-335 案A）。絞り込みの札の「コースの傾向」の枠・脚質の札を押した裏に出す。
  //   上＝この馬の枠・脚質・前走コース組の3行（表の札と同じ値。割合の帯と平均の黒い線・ランク）、下＝この馬を強調した展開ボード（tkMap の図だけ）。
  //   今日の馬場・ペース・今週の結果の札は出さない（レース画面の今日の見立てにある）
  function trendPage(h) {
    const items = (M225_ITEMS[h.number] || m225Items(h)).filter((it) => it.grp === 'コースの傾向');
    const gg = m225AvgGrade(h, 'コースの傾向', items.map((it) => it.g));
    const gbox = (g) => (g ? `<i class="yf-trg" style="background:${G_COLOR[g] || '#8E8E93'}">${esc(g)}</i>` : '');
    const rows = items.map((it) => {
      const m = String(it.val || '').match(/(\d+)%・平均(\d+)%/);
      const me = m ? Number(m[1]) : null, avg = m ? Number(m[2]) : null;
      const mx = Math.max(50, me || 0, avg || 0);
      const bar = m ? `<span class="yf-trb"><i style="width:${(me / mx * 100).toFixed(1)}%;background:${G_COLOR[it.g] || '#8E8E93'}"></i><u style="left:calc(${(avg / mx * 100).toFixed(1)}% - 1px)"></u></span>` : '';
      const v = m ? `<span class="bt-num">${me}</span>%・平均${avg}%` : esc(it.val || '');
      return `<div class="yf-trr"><span class="ic">${m225Icon(it, h)}</span><span class="lb"><span class="t"><b>${esc(it.label)}</b><span>${v}</span></span>${bar}</span>`
        + `<span class="yf-trgw">${it.g ? `<i class="yf-trg lg" style="background:${G_COLOR[it.g] || '#8E8E93'}">${esc(it.g)}</i>` : ''}${it.rel ? legRelArrow(it.rel) : ''}</span></div>`;
    }).join('');
    const mine = items.length ? `<div class="yf-tr"><div class="cap"><b>${gbox(gg)}この馬の枠・脚質</b><span>3着以内に来た割合（黒い線＝平均）</span></div>${rows}</div>` : '';
    return `${mine}${tkMap(h, tkParse(tenkaiWrap(h)), true)}`;
  }
  function tenkaiWrap(h) {
    if (tenkaiCache == null) {
      const tmp = document.createElement('div');
      // race.js の関数は外から呼べないので、出馬表の裏に描かれている「展開」の面（.tenkaiview）の中身を写す
      const src = document.querySelector('.race20 .tenkaiview');
      tmp.innerHTML = src ? src.innerHTML : '<p>展開の面が見つかりませんでした</p>';
      tmp.querySelectorAll('.secthead').forEach((e) => e.remove());
      const bar = tmp.querySelector('.cbbar:not(.wk)');
      if (bar) { while (bar.previousSibling) bar.previousSibling.remove(); }
      tmp.querySelectorAll('[data-pop]').forEach((e) => { e.dataset.yfnum = e.dataset.pop; e.removeAttribute('data-pop'); });
      tenkaiCache = tmp.innerHTML;
    }
    const wrap = document.createElement('div');
    wrap.innerHTML = tenkaiCache;
    wrap.querySelectorAll(`.pz[data-yfnum="${h.number}"]`).forEach((e) => {   // 脚質の区画の馬番だけ（枠の札は枠ごとなので付けない）
      e.classList.add('yf-me');
      const z = e.closest('.lz'); if (z) z.classList.add('yf-mez');
    });
    return wrap;
  }

  // ---------- 展開のページ：数字は本番の展開の面から読み取り、並べ方と見た目だけ変える ----------
  const G_COLOR = { S: '#0B5E2E', A: '#1F6B3A', B: '#4E5862', C: '#8E4A36', D: '#A32B1F' };
  function tkParse(root) {
    const T = (el, sel) => (el && el.querySelector(sel) ? el.querySelector(sel).textContent.trim() : '');
    const bars = [...root.querySelectorAll('.cbbar')];
    const top = bars.find((b) => !b.classList.contains('wk'));
    const wk = bars.find((b) => b.classList.contains('wk'));
    const cell = (bar, k) => (bar ? [...bar.querySelectorAll('.cell')].find((c) => T(c, '.k') === k) : null);
    const wd = (c) => (c && c.querySelector('.bar .L') ? parseFloat(c.querySelector('.bar .L').style.width) : 50);
    const tick = (c) => (c && c.querySelector('.bar u') && c.querySelector('.bar u').style.left ? parseFloat(c.querySelector('.bar u').style.left) : 50);
    const wcls = (c) => (c && c.querySelector('.w') ? [...c.querySelector('.w').classList].find((x) => x !== 'w' && x !== 'aim') || '' : '');
    const c1 = cell(top, '枠の有利'), c2 = cell(top, '高低差'), c3 = cell(top, '今日の馬場'), c4 = cell(top, '勝ちタイム');
    const w1 = cell(wk, '内と外の3着内率'), w2 = cell(wk, '前と後ろ'), w3 = cell(wk, '時計');
    const lv = c3 && c3.querySelector('.lv');
    return {
      tilt: c1 && { L: wd(c1), word: T(c1, '.w'), cls: wcls(c1) },
      rise: c2 && { v: T(c2, '.v').replace('m', ''), word: T(c2, '.w') },
      baba: c3 && { rail: T(c3, '.rl'), label: lv ? lv.textContent.trim() : '', cls: lv ? [...lv.classList].find((x) => x !== 'lv') : '', aim: T(c3, '.w') },
      time: c4 && { v: T(c4, '.v').replace('秒', ''), word: T(c4, '.w'), cls: [...c4.classList].find((x) => x !== 'cell') || '' },
      wkScope: T(root, '.wkhead .sc'),
      io: w1 && { L: wd(w1), tick: tick(w1), word: T(w1, '.w'), cls: wcls(w1), n: T(w1, '.n') },
      fb: w2 && { L: wd(w2), tick: tick(w2), word: T(w2, '.w'), cls: wcls(w2), n: T(w2, '.n') },
      clock: w3 && { v: T(w3, '.v').replace('秒', ''), word: T(w3, '.w'), n: T(w3, '.n'), fast: w3.classList.contains('p1') },
      gateScope: T(root, '.subh .scope'),
      gates: [...root.querySelectorAll('.gz')].map((g) => ({ hn: g.querySelector('.hn').outerHTML, grade: T(g, '.g') })),
      zones: [...root.querySelectorAll('.lz')].map((z) => ({
        style: z.querySelector('.lb') ? z.querySelector('.lb').firstChild.textContent.trim() : '',
        count: T(z, '.lb .c'), grade: T(z, '.lgv .g'), rate: T(z, '.lgv .p').replace('複勝 ', ''),
        rel: z.dataset.rel || '', base: z.dataset.base || '',   // ▲▼の元（いつもと比べた5段）といつもの割合（2026-10-19・137-spec §18）
        me: z.classList.contains('yf-mez'),
        chips: [...z.querySelectorAll('.pz')].map((c) => ({
          hn: c.querySelector('.hn').outerHTML, mark: T(c, '.mk'), mcls: (c.querySelector('.mk') || { className: '' }).className,
          nige: c.classList.contains('nige'), me: c.classList.contains('yf-me'),
        })),
      })),
      pace: [...root.querySelectorAll('.prow')].map((r) => ({ nm: T(r, '.nm'), sb: T(r, '.sb'), pt: T(r, '.pt'), pp: Number(T(r, '.pp').replace('%', '')) })),
    };
  }
  const tkG = (g, cls = '') => (g ? `<span class="tk-g ${cls}" style="background:${G_COLOR[g] || '#8E8E93'}">${esc(g)}</span>` : '');

  const LV5 = ['軟らかい', 'やや軟らかい', 'いつも通り', 'やや硬い', '硬い'];
  const LV5D = ['湿っている', 'やや湿っている', 'いつも通り', 'やや乾いている', '乾いている'];
  // 展開のページの形（2026-09-24 作り直し・試作 mockup-181〜188）：上から見たレースの図1枚にまとめる。
  //   地の色＝芝は緑・ダートは明るい砂色。上から ①今日の馬場の帯（しずく・勝ちタイムの時計・この馬場だと）
  //   ②スコアボード（ペース予想／今週の脚質／今週の枠）③隊列の図（左が先頭・上が内・右端に枠ごとの成績）④脚質ごとの成績。
  //   数字はこれまでと同じく本番の展開の面（tkParse）から読む。馬の位置は horses[].predicted_position（0＝先頭〜1＝最後方）と gate。
  //   選ばなかった案：縦・ゲートから／コーナーの絵（183）、3つの丸・図に書き込む（184 pw1/3）、白い札（184 sb=w）など。
  //   決めたこと：しずくは芝もダートも青／時計は速い＝左回りに緑・時計がかかる＝右回りに赤、0.3秒で1周の3分の1（185）
  //   ／この馬場だと＝主語の札＋矢印（186）／スコアボードの絵＝メーター・馬の頭・内外の札（187）／判定＝王冠（188）
  //   ／今回の馬の枠＝黄色／図の上端の白い線と下の説明の帯は外した
  const TK_GREEN = '#0F7A3D', TK_RED = '#C8352C', TK_BLUE = '#2F7FC1';
  const TK_GC = { S: '#0B5E2E', A: '#1F6B3A', B: '#4E5862', C: '#8E4A36', D: '#A32B1F' };
  function tkMap(h, D, mapOnly) {   // mapOnly＝コースの傾向のページ用。上の馬場の帯とスコアボードを付けず、隊列の図と脚質ごとの成績だけ
    const race = site.race || {};
    const isDirt = String(race.surface || '').startsWith('ダ');
    const lvIdx = D.baba ? Math.max(0, (isDirt ? LV5D : LV5).indexOf(D.baba.label)) : 2;
    // 勝ちタイム：p1＝速い／m1＝時計がかかる／それ以外（±0.05秒未満）＝いつも通り。値が無い日は灰色の「—」
    const tFast = !!D.time && D.time.cls === 'p1';
    const tSlow = !!D.time && D.time.cls === 'm1';
    const tv = D.time ? Number(D.time.v) || 0 : 0;
    const timeTxt = !D.time ? '—' : tFast || tSlow ? `${tFast ? '−' : '+'}${esc(D.time.v)}` : '±0.0';
    const tCls = tFast ? 'fast' : tSlow ? 'slow' : '';
    const aim = D.baba && D.baba.aim ? D.baba.aim : '';
    const am = aim.match(/^(.*?)\s*([\d.]+)→([\d.]+)%/);
    const aimLab = am ? am[1] : aim, aFrom = am ? Number(am[2]) : null, aTo = am ? Number(am[3]) : null;
    const up = aTo != null && aTo > aFrom;
    // 通過タイムは「600m通過 約34.5秒」のように区切りの距離がレースで違う（短い距離は600m）。距離も読む
    const t1000 = (r) => { const m = String((r && r.pt) || '').match(/([\d.]+)秒/); return m ? m[1] : ''; };
    const tPoint = (r) => { const m = String((r && r.pt) || '').match(/(\d+)m通過/); return m ? m[1] : '1000'; };
    const PL = D.pace.filter((r) => r.pp > 0);
    const top = PL[0] || null;
    const ioP = D.io ? (D.io.n.match(/内([\d.]+)% 外([\d.]+)%/) || []) : [];
    const fbP = D.fb ? (D.fb.n.match(/前(\d+) 後ろ(\d+)/) || []) : [];
    const fN = Number(fbP[1] || 0), rN = Number(fbP[2] || 0), fTot = fN + rN;

    // ---------- ①今日の馬場の帯 ----------
    const DROP = 'M35 4 C35 4 10 34 10 48 A25 25 0 0 0 60 48 C60 34 35 4 35 4 Z';
    const wy = (73 - 69 * (0.12 + 0.76 * (4 - lvIdx) / 4)).toFixed(1);   // 湿っている（軟らかい）ほど、しずくの中の水が多い
    const drop = `<svg viewBox="0 0 70 76"><defs><clipPath id="tk-drop"><path d="${DROP}"/></clipPath></defs><path d="${DROP}" fill="#F2F2F6"/>
      <rect x="0" y="${wy}" width="70" height="76" fill="${TK_BLUE}" clip-path="url(#tk-drop)"/><path d="${DROP}" fill="none" stroke="${TK_BLUE}" stroke-width="3"/></svg>`;
    const wCol = tFast ? TK_GREEN : tSlow ? TK_RED : '#8E8E93';
    const wA = tFast || tSlow ? Math.min(Math.abs(tv), 0.3) / 0.3 * (2 * Math.PI / 3) : 0;
    const wx = (35 + 19 * Math.sin((tFast ? -1 : 1) * wA)).toFixed(1), wy2 = (39 - 19 * Math.cos(wA)).toFixed(1);
    const watch = `<svg viewBox="0 0 70 70"><circle cx="35" cy="39" r="25" fill="#fff" stroke="${wCol}" stroke-width="5"/><rect x="29" y="6" width="12" height="7" rx="2" fill="${wCol}"/>
      ${wA ? `<path d="M35 39 L35 20 A19 19 0 0 ${tFast ? 0 : 1} ${wx} ${wy2} Z" fill="${wCol}" opacity=".35"/>` : ''}
      <line x1="35" y1="14" x2="35" y2="19" stroke="#C7C7CC" stroke-width="2"/>
      <line x1="35" y1="39" x2="${wA ? wx : 35}" y2="${wA ? wy2 : 20}" stroke="#333" stroke-width="2.5" stroke-linecap="round"/><circle cx="35" cy="39" r="2.5" fill="#333"/></svg>`;
    const aimCol = up ? TK_GREEN : TK_RED;
    const aimSvg = am ? `<svg viewBox="0 0 70 56">${/^逃げ/.test(aimLab)
        ? '<rect x="4" y="14" width="38" height="26" rx="13" fill="#003E70"/><text x="23" y="32" text-anchor="middle" font-size="13" font-weight="800" fill="#fff">逃げ</text>'
        : '<rect x="8" y="10" width="30" height="30" rx="6" fill="#003E70"/><text x="23" y="31" text-anchor="middle" font-family="Jost,sans-serif" font-size="18" font-weight="600" fill="#fff">1</text><text x="23" y="52" text-anchor="middle" font-size="9" font-weight="700" fill="#6D6D72">人気</text>'}
        ${up ? `<path d="M56 12 L67 28 H60 V42 H52 V28 H45 Z" fill="${aimCol}"/>` : `<path d="M56 42 L67 26 H60 V12 H52 V26 H45 Z" fill="${aimCol}"/>`}</svg>`
      : '<svg viewBox="0 0 70 56"><rect x="15" y="12" width="40" height="30" rx="8" fill="#EDEDF1"/><text x="35" y="33" text-anchor="middle" font-size="16" font-weight="800" fill="#8E8E93">=</text></svg>';
    const sky = `<div class="tk3-sky">
      <div class="tk3-u">${drop}<b>${D.baba ? esc(D.baba.label) : '—'}</b><i>今日の馬場</i></div>
      <div class="tk3-u">${watch}<b class="bt-num ${tCls}">${timeTxt}<small>秒</small></b><i>勝ちタイム</i></div>
      <div class="tk3-u">${aimSvg}<b class="aim${am ? '' : ' flat'}">${esc(aimLab || aim || '—')}</b><i>${am ? `いつも ${aFrom}% → ${aTo}%` : 'この馬場だと'}</i></div></div>`;

    // ---------- ②スコアボード ----------
    const fPct = fTot ? Math.round(fN / fTot * 100) : 0;
    const wkS = esc(String(D.wkScope || '').replace(/（.*/, ''));
    // 判定＝王冠：「前・差」「内・外」の有利な側に金の王冠、偏りなしは「＝」。言葉は下に小さく
    const crown = (w, k) => {
      if (!w) return '';
      const L = k === 'io' ? ['内', '外'] : ['前', '差'];
      const win = { 前が残りやすい: 0, 内枠有利傾向: 0, 差しが決まりやすい: 1, 外枠有利傾向: 1 }[w];
      const hit = win === 0 || win === 1;
      const C = '<path d="M2 12 L3.5 4 L7.5 8 L10 2.5 L12.5 8 L16.5 4 L18 12 Z" fill="#E0A800"/><rect x="2" y="12.6" width="16" height="2.6" rx="1" fill="#E0A800"/>';
      return `<span class="tk3-cr"><svg viewBox="0 0 60 32">${L.map((x, i) => `<g transform="translate(${i * 32} 0)">${win === i ? `<g transform="translate(4 0)">${C}</g>` : ''}
        <text x="14" y="30" text-anchor="middle" font-size="12" font-weight="900" fill="currentColor" opacity="${win === i || !hit ? 1 : 0.4}">${x}</text></g>`).join('')}
        ${hit ? '' : '<text x="30" y="14" text-anchor="middle" font-size="14" font-weight="900" fill="currentColor" opacity=".55">＝</text>'}</svg><small>${esc(w)}</small></span>`;
    };
    const icPace = '<svg viewBox="0 0 28 28"><path d="M4 20 A10 10 0 0 1 24 20" fill="none" stroke="var(--tk-ic)" stroke-width="3"/><line x1="14" y1="20" x2="20" y2="12" stroke="var(--tk-ic)" stroke-width="2.5" stroke-linecap="round"/><circle cx="14" cy="20" r="2.5" fill="var(--tk-ic)"/></svg>';
    const icLegs = '<svg viewBox="0 0 32 32"><path d="M5 26 C5 18 8 12 14 9 L16 4 L19 8 C23 8 27 12 28 16 C28.5 18 27 19.5 25 19 L21 17.5 C19 19 18 22 18 26 Z" fill="var(--tk-ic)"/><circle cx="21.5" cy="12" r="1.3" fill="#fff"/></svg>';
    const icGate = '<svg viewBox="0 0 32 32"><rect x="1" y="7" width="14" height="18" rx="3" fill="var(--tk-ic)"/><text x="8" y="20" text-anchor="middle" font-size="11" font-weight="800" fill="#fff">内</text>'
      + '<rect x="17" y="7" width="14" height="18" rx="3" fill="var(--tk-icf)"/><text x="24" y="20" text-anchor="middle" font-size="11" font-weight="800" fill="var(--tk-ic)">外</text></svg>';
    // 補足は文章をやめて小さな帯にする（2026-09-24 決定・mockup-189 案A）
    const pRest = Math.max(0, 100 - PL.slice(0, 2).reduce((a, r) => a + r.pp, 0));
    // 大きい文字は本命のマス（馬名ポップアップの「本命 平均・前残り 33%」と同じ札・名前・数字）。
    //   帯はペースだけの内訳で、先頭が本命のペース（race.js renderPaceRows20 がその順に並べる）。
    //   それまでは大きい文字がペースだけの確率で、ハイ49%・平均48%のように割れると
    //   ポップアップと食い違った（2026-09-27 ユーザー決定・mockup-220 案A）
    const sMain = ((site.prediction || {}).scenario || {}).main || {};
    const hon = sMain.code && sMain.side && sMain.prob != null
      ? { nm: `${{ S: 'スロー', M: '平均', H: 'ハイ' }[sMain.code] || ''}・${sMain.side === '前' ? '前残り' : '差し追込'}`, pp: Math.round(sMain.prob * 100) }
      : null;
    const paceMini = top ? `<span class="tk3-mb">${PL.slice(0, 2).map((r, i) => `<i class="p${i}" style="flex:${Math.max(r.pp, 12)}">${r.pp >= 15 ? `${esc(r.nm)}${hon || i ? ` ${r.pp}` : ''}` : ''}</i>`).join('')}${pRest > 2 ? `<i class="px" style="flex:${pRest}"></i>` : ''}</span>` : '';
    const paceHead = hon
      ? `<i class="tk3-hon">本命</i>${esc(hon.nm)}<em class="bt-num">${hon.pp}%</em>`
      : `${top ? esc(top.nm) : '—'}${top ? `<em class="bt-num">${top.pp}%</em>` : ''}`;
    const legsMini = `<span class="tk3-mb"><i class="p0" style="flex:${fN || 0.001}">${fN ? `${fN}頭` : ''}</i><i class="p1" style="flex:${rN || 0.001}">${rN ? `${rN}頭` : ''}</i></span>`;
    const gateMini = `<span class="tk3-gm"><small>内</small><span class="in">${[1, 2, 3, 4].map((g) => `<i class="hn wk${g}">${g}</i>`).join('')}</span><span>${[5, 6, 7, 8].map((g) => `<i class="hn wk${g}">${g}</i>`).join('')}</span><small>外</small></span>`;
    // ペースの行の「前が残る○%」（答え合わせで直した値）と、脚質の行の「いつも62%」は、同日に試してから外した（ユーザー指示）。
    //   前残り／差し展開の言い切りは、差し寄りと見立てたレースでも57%で前の馬が勝つので出さない（scenario_calib.json）
    const board = `<div class="tk3-board">
      <div class="tk3-r"><span class="ic">${icPace}</span><div class="n"><b>${paceHead}</b>${paceMini}</div>
        <div class="x one"><span class="tm"><b class="bt-num">${t1000(top) || '—'}<small>秒</small></b><i>${tPoint(top)}m通過</i></span></div></div>
      ${fTot || D.io ? `<div class="tk3-sep"><span>今週の結果${wkS ? `・${wkS}` : ''}</span></div>` : ''}
      ${fTot ? `<div class="tk3-r"><span class="ic">${icLegs}</span><div class="n"><b>逃げ・先行<em class="bt-num">${fPct}%</em></b>${legsMini}</div>
        <div class="x one">${crown(D.fb && D.fb.word, 'fb')}</div></div>` : ''}
      ${D.io ? `<div class="tk3-r"><span class="ic">${icGate}</span><div class="n"><b>内<em class="bt-num">${ioP[1] || '—'}%</em><span class="vs">外</span><em class="bt-num dim">${ioP[2] || '—'}%</em></b>${gateMini}</div>
        <div class="x one">${crown(D.io.word, 'io')}</div></div>` : ''}</div>`;

    // ---------- ③隊列の図 ----------
    const P = (x, W) => `${(x / W * 100).toFixed(2)}%`;
    const gch = (g) => (g ? `<i class="tk3-g" style="background:${TK_GC[g] || '#8E8E93'}">${esc(g)}</i>` : '');
    const zoneOf = {};
    D.zones.forEach((z, zi) => z.chips.forEach((c) => { const n = parseInt(String(c.hn).replace(/<[^>]+>/g, ''), 10); if (n) zoneOf[n] = zi; }));
    const RS = { 逃: 0, 先: 1, 差: 2, 追: 3 };
    const hs = (site.horses || []).filter((x) => !x.scratched && x.number != null).map((x) => ({
      n: x.number, g: x.gate || 1, p: typeof x.predicted_position === 'number' ? x.predicted_position : 0.5,
      z: zoneOf[x.number] != null ? zoneOf[x.number] : (RS[String(x.running_style || '').charAt(0)] ?? 2),
      mk: x.ability_mark || '', me: x.number === h.number,
    }));
    // 脚質の区画は4等分に固定（本番の脚質の並びとそろえる）。区画の中は、前からどのあたりを走るかの順で左右に散らす
    [0, 1, 2, 3].forEach((zi) => {
      const m = hs.filter((x) => x.z === zi).sort((a, b) => a.p - b.p);
      const lo = m.length ? m[0].p : 0, hi = m.length ? m[m.length - 1].p : 0;
      m.forEach((x) => { const f = hi > lo ? (x.p - lo) / (hi - lo) : 0.5; x.q = (zi + 0.2 + 0.6 * f) / 4; });
    });
    const TOP = 18;   // 上端の馬の印（右上の丸）が図の外に切れないための余白。印の場所を全馬そろえるため（2026-09-24）
    const W = 340, x0 = 20, x1 = 298, LH = 23, MH = LH * 8 + 6 + TOP;
    const X = (q) => x0 + 12 + q * (x1 - x0 - 24), Y = (g) => 3 + TOP + (g - 1) * LH + LH / 2;
    const pts = hs.map((x) => ({ h: x, x: X(x.q), y: Y(x.g) })).sort((a, b) => a.x - b.x || a.y - b.y);
    // 印（◎○▲△）は札の右上の丸（2026-09-24 決定・mockup-191 案A）。印も札の一部として場所を取り、
    //   札や印どうしが重なる馬は後ろへずらす（番号や他の馬と被らないように）。印の場所は全馬同じ右上
    const markOff = (x) => (x.mk ? (x.me ? 16 : 13) : 0);
    const boxes = (pt) => {
      const t = pt.h.me ? 13 : 10, b = [[pt.x - t, pt.y - t, pt.x + t, pt.y + t]], o = markOff(pt.h);
      if (o) b.push([pt.x + o - 7, pt.y - o - 7, pt.x + o + 7, pt.y - o + 7]);
      return b;
    };
    const hit = (A, B) => A.some((a) => B.some((b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]));
    const placed = [];
    pts.forEach((pt) => {
      for (let k = 0; k < 16 && placed.some((o) => hit(boxes(o), boxes(pt))); k += 1) pt.x += 7;
      placed.push(pt);
    });
    const meGate = Number(h.gate) || 0;
    const zx = (zi) => x0 + zi * (x1 - x0) / 4;
    const Z = D.zones.map((z) => ({ nm: z.style, c: z.count, g: z.grade, r: z.rate, me: z.me, rel: z.rel, base: z.base }));
    // 印の丸は札の外（兄弟）に置く。札の灰色のフィルターが印にかからないように。色はサイトの印の決まり（◎ 紺 → △ 薄い灰青）
    const MKC = { '◎': 'hon', '○': 'tai', '▲': 'tan', '△': 'oku' };
    const tok = (pt) => {
      const x = pt.h, o = markOff(x);
      return `<span class="hn wk${x.g} tk3-tk${x.me ? ' me' : ''}" style="left:${P(pt.x, W)};top:${pt.y}px">${x.n}</span>`
        + (x.mk ? `<b class="tk3-mka k-${MKC[x.mk] || 'oku'}" style="left:calc(${P(pt.x, W)} + ${o}px);top:${pt.y - o}px">${esc(x.mk)}</b>` : '');
    };
    const map = `<div class="tk3-map" style="height:${MH}px">
      ${[0, 1, 2, 3].map((zi) => `<div class="tk3-zb" style="left:${P(zx(zi), W)};width:${P((x1 - x0) / 4, W)};background:${Z[zi] ? TK_GC[Z[zi].g] || 'transparent' : 'transparent'}"></div>`).join('')}
      ${[0, 1, 2, 3].map((zi) => (Z[zi] && Z[zi].me ? `<div class="tk3-zme" style="left:${P(zx(zi), W)};width:${P((x1 - x0) / 4, W)}"></div>` : '')).join('')}
      <div class="tk3-ax" style="width:${P(x0, W)}"><span>内</span><i></i><span>外</span></div>
      ${(D.gates || []).slice(0, 8).map((gt, k) => `<div class="tk3-gt${k + 1 === meGate ? ' me' : ''}" style="top:${Y(k + 1) - 10}px">${gt.hn}${gch(gt.grade)}</div>`).join('')}
      ${pts.map(tok).join('')}
    </div>
    <div class="tk3-zl" style="margin-left:${P(x0, W)};margin-right:${P(W - x1, W)}">${Z.map((z) => `<span class="${z.me ? 'me' : ''}"><em>${esc(z.nm)}${esc(z.c)}</em><span class="gw">${gch(z.g)}${legRelArrow(z.rel)}</span><b class="bt-num">${esc(z.r)}</b></span>`).join('')}</div>`;   // いつもの割合はレース画面の札だけ（2026-10-19・mockup-338 の3）
    if (mapOnly) return `<div class="race20 tk3 ${isDirt ? 'dirt' : 'turf'} yf-trbd"><div class="bh"><span>展開ボード</span><small>左が前・上が内</small></div>${map}</div>`;
    return `<div class="race20 tk3 ${isDirt ? 'dirt' : 'turf'}">${sky}${board}${map}</div>`;
  }

  // 全戦績のページ（2026-09-17 ユーザー指示）。1走＝2行の細い行。
  //   形は C「左の箱」（2026-09-18 決定・mockup-170。A 着差の列・B 1行目にまとめる は選ばなかった）：
  //   左＝着順とその下に着差の札（直近5走のページと同じ）／1行目＝距離と馬場・日付・場・クラスの札・レース名
  //   ／2行目＝タイム（金銀銅）・上がりと順位・通過順・人気／頭数・騎手と斤量。各項目は列の幅を決めて上下でそろえる
  //   地の色は直近5走と同じ（1着＝金・僅差＝銀）。行を押しても何も起きない（2026-09-21 ユーザー指示で飛び先を外した）
  //   sheet=true（比べる画面の戦績シート）は、行を押すとその走の中身が開く（2026-09-18 ユーザー指示）
  // 全戦績の1行（2026-09-24 作り直し・試作 mockup-215〜216 の H1）。直近5走のまとめと同じ決まり：
  //   1〜3着・時計の優秀度・上がり1〜3位は金銀銅の杯、上がりの順位の文字は出さない、距離は芝・ダートの色の札、赤は使わない。
  //   左＝着順（杯）と着差の札／1段目＝距離（着順のすぐ右。ユーザー「距離は着順の近くに置きたい」）｜馬場｜日付｜場｜クラス・レース名
  //   ／2段目＝タイム｜上がり｜通過順｜人気/頭数｜騎手と斤量。各段は決まった幅の列で上下をそろえる
  //   名前は alx- で始める（サイト全体の .ag＝金銀銅の箱・白い字 とぶつかったため）
  // 2026-09-25：2段目の通過順と人気/頭数の間に枠・馬番（枠の色の四角＋中に馬番。直近5走の札と同じ umaBox）を足した
  //   （ユーザー「ここに枠と馬番表示させたい」→ 試作 mockup-219 の W1）。枠・馬番の無い走は「—」
  //   騎手名が5文字以上（吉村誠之助など）は 9px にする。375px幅で「人/16」と重なっていた（足す前の行でも9/21阪神12Rで5行）
  function allRowH1(d, sheet, i, r) {
    const bg = d.band ? `bd-${d.band}` : '';
    const go = sheet ? ` data-ex="${i}"` : '';
    const ub = Number(r.umaban ?? r.gate), wk = Number(r.waku);
    const box = `<span class="alx-wk">${ub ? umaBox(ub, wk, 'sm') : '<i>—</i>'}</span>`;
    const jkFs = [...String(d.jockey)].length >= 5 ? ' style="font-size:9px"' : '';
    // 杯の無い行にも杯と同じ大きさの空きを置き、全部の行を同じ高さにする（2026-09-25 ユーザー「走数が同じなら、全部同じ高さに」・mockup-219 の A）。
    //   前は1〜3着の行だけ杯のぶん背が高く（44px と 58px）、ページごとに下の端がずれた
    const lb = `<div class="alx-lb">${d.fin >= 1 && d.fin <= 3 ? e5Cup(d.fin, 14) : '<i class="alx-cup0"></i>'}<b class="bt-num alx-fin ${d.finMd}">${esc(d.finTxt)}</b><span class="alx-mg bt-num ${d.band}">${d.mgPlain}</span></div>`;
    const r1 = `<div class="alx-r alx-r1"><b class="alx-sf ${d.sf}">${esc(d.sfTxt)}<b class="bt-num">${esc(d.dist)}</b></b><span class="alx-go">${esc(d.going)}</span>
      <span class="bt-num alx-dt">${esc(d.date)}</span><span class="alx-tk">${esc(d.track)}</span><span class="alx-nm">${d.clsHtml}<span class="alx-rn">${esc(d.rn)}</span></span></div>`;
    const tm = `<span class="alx-tm">${d.tg ? e5Cup({ md1: 1, md2: 2, md3: 3 }[d.tg], 12) : ''}<b class="bt-num ${d.tg}">${esc(d.time)}</b></span>`;
    const up = `<span class="alx-up"><b class="bt-num ${d.rkMd}">${esc(d.up)}</b>${d.rk != null && d.rk <= 3 ? e5Cup(d.rk, 11) : ''}</span>`;
    const r2 = `<div class="alx-r alx-r2">${tm}${up}<span class="bt-num alx-cn">${esc(d.corners.join('-'))}</span>${box}
      <span class="alx-pop"><b class="bt-num">${esc(d.pop)}</b><small>人/${d.field}</small></span>
      <span class="alx-jk"${jkFs}><span class="alx-jn">${esc(d.jockey)}</span><small class="bt-num">${esc(d.weight)}</small></span></div>`;
    return `<div class="al-row alx ${bg}${sheet ? ' al-go' : ''}"${go}>${lb}<div class="al-m alx-m">${r1}${r2}</div>${sheet ? allDetail(d, r) : ''}</div>`;
  }

  // 全戦績（2026-10-31 作り替え・試作 mockup-375〜377 の D「グラフを目次に」。ユーザー「AとCを融合」→ D を選んで「サイトに入れて」）。
  //   1ページ目の上に通算の札と着順のグラフ、2ページ目からは細いグラフ。今のページに出ている走をグラフに青い帯で示す
  //   （全部が1ページに入る馬は帯を出さない。グラフ全体が青くなり、僅差の青い丸と紛れるため）。
  //   グラフ：横＝古い→新しい・縦＝着順（上が1着）。丸は 1〜3着＝金銀銅、4着以下で着差が小さい走（札の地に色がつく走）＝青
  //   （ユーザー「着差が小さい場合の丸の色も」）。点線は馬体重で、重いほど上・右に kg の目盛り（ユーザー「人気の点線じゃなくて、馬体重の点線に」）。
  //   1走＝3段の札（A「大きな札」を詰めたもの）：①距離・馬場・場・日付・クラス・レース名 ②タイム・上り・通過に名前 ③馬番・人気/頭数・騎手と斤量。
  //   札の高さはみな同じ（2026-09-25「走数が同じなら、全部同じ高さに」）。金の枠は今までどおり .al-row（1走ぶんの札）に付く
  const ALG_CLOSE = '#4E92DE', ALG_NAVY = '#0B3D6E';
  // クラスの段（グラフの区切り用）。重賞・L・OP はまとめて「OP」。中央の外で走った走は「地方」
  function algTier(r) {
    const c = raceClass(r.grade, r.race_name);
    if (!JRA_TRACKS.includes(r.track) && r.track) return '地方';
    if (c === '新馬' || c === '未勝利') return '未勝利';
    if (['1勝', '2勝', '3勝'].includes(c)) return c;
    return c ? 'OP' : '';
  }
  const algFin = (r) => { const f = Number(r.finish); return Number.isFinite(f) && f >= 1 ? f : null; };
  function algRec(rs) {
    const c = [0, 0, 0, 0];
    rs.forEach((r) => { const f = algFin(r); c[f && f <= 3 ? f - 1 : 3] += 1; });
    return c.join('-');
  }
  // グラフ。all＝新しい順の全走、from〜to＝今のページに出ている走、big＝1ページ目の大きいグラフ
  function allChart(h, all, from, to, big) {
    const rs = all.slice().reverse();
    const n = rs.length;
    const W = 348, H = big ? 136 : 30;   // 細いグラフは低め（2ページ目から札がもう1枚入るように）
    const x0 = 26, x1 = big ? 312 : 336;   // 大きいグラフは右に馬体重の目盛りを置くぶん狭める
    const y0 = big ? 20 : 5, y1 = big ? 96 : 25;
    const fins = rs.map(algFin);
    const fmax = Math.max(16, ...fins.filter(Boolean));
    const step = n > 1 ? (x1 - x0) / (n - 1) : 0;
    const xs = rs.map((_, i) => (n > 1 ? x0 + step * i : (x0 + x1) / 2));
    const y = (v) => y0 + (y1 - y0) * (Math.min(v, fmax) - 1) / (fmax - 1);
    const f1 = (v) => v.toFixed(1);
    const p = [];
    const lo = n - to, hi = n - 1 - from;   // 今のページの走（古い順の番号）
    if (to - from < n) {
      const w = step || 16;
      p.push(`<rect x="${f1(xs[lo] - w / 2 - 2)}" y="${y0 - 8}" width="${f1(xs[hi] - xs[lo] + w + 4)}" height="${y1 - y0 + 16}" rx="6" fill="#E6EEF7"/>`);
    }
    if (big) {
      [1, 5, 10, fmax].forEach((v) => p.push(`<line x1="${x0 - 4}" x2="${x1 + 4}" y1="${f1(y(v))}" y2="${f1(y(v))}" stroke="#E1E4EA"/>`
        + `<text x="${x0 - 8}" y="${f1(y(v) + 3)}" text-anchor="end" class="alg-ax">${v}</text>`));
      // クラスが変わった所に縦の点線と名前（名前どうしが重なる所は名前を省く）
      let prev = null, lastX = -99;
      rs.forEach((r, i) => {
        const t = algTier(r);
        if (t === prev) return;
        const xl = i ? xs[i] - step / 2 : x0 - 4;
        if (i) p.push(`<line x1="${f1(xl)}" x2="${f1(xl)}" y1="10" y2="${y1 + 6}" stroke="${ALG_NAVY}" stroke-dasharray="2 3" opacity=".4"/>`);
        if (t && xl - lastX >= 30) { p.push(`<text x="${f1(xl + 3)}" y="9" class="alg-cz">${esc(t)}</text>`); lastX = xl; }
        prev = t;
      });
      // 芝・ダートの印（下の小さな四角）
      rs.forEach((r, i) => {
        const s = String(r.surface || '');
        const col = s.startsWith('芝') ? '#1F6B3A' : s.startsWith('ダ') ? '#A05A12' : '#AEB4BC';
        p.push(`<rect x="${f1(xs[i] - 3)}" y="${y1 + 10}" width="6" height="4" rx="1" fill="${col}" opacity=".8"/>`);
      });
      // 目盛り（同じ年の中だけなら月、年をまたぐなら年）。前の字に近すぎる所は省く
      const oneYear = new Set(rs.map((r) => String(r.date || '').slice(0, 4))).size <= 1;
      let lastLab = null, lastLx = -99;
      rs.forEach((r, i) => {
        const ds = String(r.date || '');
        const lab = oneYear ? `${Number(ds.slice(5, 7))}月` : ds.slice(0, 4);
        if (!ds || lab === lastLab || xs[i] - lastLx < 24) return;
        p.push(`<text x="${f1(xs[i])}" y="${y1 + 26}" class="alg-ax" text-anchor="${oneYear ? 'middle' : 'start'}">${esc(lab)}</text>`);
        lastLab = lab; lastLx = xs[i];
      });
      // 馬体重の点線（重いほど上）。増減が小さい馬で線が暴れないよう、最低16kgの幅で描く。馬体重の無い走は線を飛ばす
      const ws = rs.map((r) => { const v = Number(r.body_weight); return v > 200 ? v : null; });
      const wv = ws.filter(Boolean);
      if (wv.length >= 2) {
        const wLo = Math.min(...wv), wHi = Math.max(...wv), span = Math.max(wHi - wLo, 16);
        const top = (wHi + wLo) / 2 + span / 2;
        const yw = (v) => y0 + (y1 - y0) * (top - v) / span;
        p.push(`<polyline points="${ws.map((v, i) => (v ? `${f1(xs[i])},${f1(yw(v))}` : '')).filter(Boolean).join(' ')}" fill="none" stroke="#B07A3C" stroke-width="1.3" stroke-dasharray="3 3" opacity=".8"/>`);
        [wHi, wLo].forEach((v) => p.push(`<text x="${x1 + 8}" y="${f1(yw(v) + 3)}" class="alg-axw">${v}</text>`));
        p.push(`<text x="${x1 + 8}" y="${y1 + 14}" class="alg-axw">kg</text>`);
      }
    }
    // 着順の線と丸（着順が数字でない走＝中止・除外などは飛ばす）
    const pts = rs.map((r, i) => (fins[i] ? `${f1(xs[i])},${f1(y(fins[i]))}` : '')).filter(Boolean);
    if (pts.length > 1) p.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${ALG_NAVY}" stroke-width="${big ? 1.8 : 1.4}"/>`);
    rs.forEach((r, i) => {
      const f = fins[i];
      if (!f) return;
      const mg = marginSec(r.margin);
      const cl = f > 3 && mg != null && Math.abs(mg) <= ({ '芝': 0.4, 'ダート': 0.6 }[r.surface] ?? 0.5);   // summaryRun の band と同じ決まり
      const big1 = f <= 3 || cl;
      const rad = big ? (big1 ? 4.5 : 3.5) : (big1 ? 3 : 2.2);
      const fill = f <= 3 ? E5_CUP_COL[f] : cl ? ALG_CLOSE : ALG_NAVY;
      const op = i >= lo && i <= hi ? 1 : 0.35;
      p.push(`<circle cx="${f1(xs[i])}" cy="${f1(y(f))}" r="${rad}" fill="${fill}" stroke="#fff" stroke-width="${cl ? 1.2 : 1}" opacity="${op}"/>`);
    });
    if (big) {
      // 丸の色の見方（グラフの下の右）
      let lx = 96;
      const ly = H - 4;
      [[E5_CUP_COL[1], '1〜3着', 38], [ALG_CLOSE, '着差が小さい', 64], [ALG_NAVY, 'そのほか', 44]].forEach(([c, lab, w]) => {
        p.push(`<circle cx="${lx + 4}" cy="${ly - 3}" r="3.5" fill="${c}"/><text x="${lx + 10}" y="${ly}" class="alg-lg">${lab}</text>`);
        lx += w + 14;
      });
      p.push(`<line x1="${lx}" x2="${lx + 12}" y1="${ly - 3}" y2="${ly - 3}" stroke="#B07A3C" stroke-width="1.3" stroke-dasharray="3 2"/><text x="${lx + 15}" y="${ly}" class="alg-lg">馬体重</text>`);
    }
    return `<svg class="alg-svg ${big ? 'alg-big' : 'alg-sm'}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${p.join('')}</svg>`;
  }
  // 1ページ目の上：通算の札（成績・何戦何勝・芝ダの走数・今日のクラスで何走）＋大きいグラフ
  function allTop(h, all, from, to) {
    const n = all.length;
    const rc = algRec(all);
    const turf = all.filter((r) => String(r.surface || '').startsWith('芝')).length;
    const dirt = all.filter((r) => String(r.surface || '').startsWith('ダ')).length;
    const race = site.race || {};
    // 今日のレースのクラス。名前にクラスが無い特別戦（例「鳴海特別」）のために race.class（全角の「２勝クラス」）も足して読む
    const zen = String(race.class || '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    const today = algTier({ grade: race.grade, race_name: `${race.race_name || ''} ${zen}`, track: race.track });
    const same = today ? all.filter((r) => algTier(r) === today).length : 0;
    const tLab = { '1勝': '1勝クラス', '2勝': '2勝クラス', '3勝': '3勝クラス' }[today] || today;
    const chips = [`<span><b class="bt-num">${rc}</b></span>`, `<span>${n}戦${rc.split('-')[0]}勝</span>`]
      .concat(turf && dirt ? [`<span>芝${turf}・ダ${dirt}</span>`] : [])
      .concat(today && today !== '地方' ? [`<span>${esc(tLab)}${same ? `で${same}走` : 'は初めて'}</span>`] : []);
    // グラフは2走から（1走だと点が1つだけで流れが無いため）
    return `<div class="alg-top"><div class="alg-chips">${chips.join('')}</div>${n >= 2 ? allChart(h, all, from, to, true) : ''}</div>`;
  }
  // 2ページ目から：何走目のページかと細いグラフ
  const allMini = (h, all, from, to) => `<div class="alg-mini"><b>${from + 1}〜${to}走目</b>${allChart(h, all, from, to, false)}</div>`;
  // 1走ぶんの札
  function allCard(d) {
    const r = d.raw;
    const bg = d.band ? `bd-${d.band}` : '';
    const ub = Number(r.umaban ?? r.gate), wk = Number(r.waku);
    const box = ub ? umaBox(ub, wk, 'sm') : '<i class="alg-nb">—</i>';
    const tgN = { md1: 1, md2: 2, md3: 3 }[d.tg];
    const finOk = Number.isFinite(d.fin) && d.fin >= 1;
    return `<div class="al-row alg-card ${bg}">`
      + `<div class="alg-fn"><span class="alg-fb">${finOk && d.fin <= 3 ? e5Cup(d.fin, 13) : ''}<b class="bt-num alg-fin ${d.finMd}">${esc(d.finTxt)}</b>${finOk ? '<small>着</small>' : ''}</span>`
      + `<span class="alg-mg bt-num ${d.band}">${d.mgPlain}</span></div>`
      + `<div class="alg-bd"><div class="alg-l1"><b class="alg-sf ${d.sf}">${esc(d.sfTxt)}<b>${esc(d.dist)}</b></b><span>${esc(d.going)}</span>`
      + `<span>${esc(d.track)}</span><span class="bt-num alg-dt">${esc(d.date)}</span>${d.clsHtml}<span class="alg-rn">${esc(d.rn)}</span></div>`
      + `<div class="alg-l2"><span class="alg-kv"><i>タイム</i><b class="bt-num ${d.tg}">${tgN ? e5Cup(tgN, 11) : ''}${esc(d.time)}</b></span>`
      + `<span class="alg-kv"><i>上り</i><b class="bt-num ${d.rkMd}">${esc(d.up)}${d.rk != null && d.rk <= 3 ? e5Cup(d.rk, 11) : ''}</b></span>`
      + `<span class="alg-kv"><i>通過</i><b class="bt-num">${esc(d.corners.join('-') || '—')}</b></span></div>`
      + `<div class="alg-l3">${box}<span><b class="bt-num">${esc(d.pop)}</b>人気 / ${esc(d.field)}頭</span>`
      + `<span class="alg-jk">${esc(d.jockey)} <small class="bt-num">${esc(d.weight)}</small></span></div></div></div>`;
  }

  // probe=true は allMeasure 用：大きいグラフ・細いグラフ・全部の札を1枚に並べる。sheet=true は前の細い行のまま（比べる画面の戦績シート用に残す）
  function allPage(h, from, to, sheet, probe) {
    const all = allRuns(h);
    const out = [];
    for (let i = from; i < to; i += 1) {
      const r = all[i];
      const d = summaryRun(h, r, Math.min(i, 4));
      out.push(sheet ? allRowH1(d, sheet, i, r) : allCard(d));
      // 休養の帯は全戦績には出さない（2026-09-17 ユーザー「ここに休養は不要」）。直近5走のページには残す
    }
    if (sheet) return `<div class="race20 rvC c3 mx hd-r3 sm-page al-page al-s bc-b4">${out.join('')}</div>`;
    const top = !all.length ? '' : probe ? allTop(h, all, from, to) + allMini(h, all, from, to)
      : from === 0 ? allTop(h, all, from, to) : allMini(h, all, from, to);
    return `<div class="race20 rvC c3 mx hd-r3 sm-page al-page al-s bc-b4 alg">${top}${out.join('')}</div>`;
  }
  // 戦績シートで行を押すと開く中身（mockup-170 と同じ項目）
  function allDetail(d, r) {
    const cell = (lab, body, wide) => `<div class="al-dc${wide ? ' w' : ''}"><i>${lab}</i>${body}</div>`;
    const memo = [...(r.note_labels || []), r.note_text].filter(Boolean);
    const resid = r.time_resid != null ? `基準比 ${r.time_resid > 0 ? '+' : ''}${esc(r.time_resid)}秒` : esc(r.time_note || '');
    // 先頭の段に レースレベル・勝ち馬・勝ち馬の最高成績 の3つ（2026-09-18 ユーザー指示）。自分が勝った走は2着馬
    const who = d.winLab === '2着' ? '2着馬' : '勝ち馬';
    const lvMiss = { local: '地方', jump: '対象外' }[r.level_miss] || '—';
    const best = d.bpHtml || (r.winner_best ? `<b>${esc(r.winner_best)}</b>` : '<b>—</b>');
    return `<div class="al-det"><div class="al-top">
      ${cell('レースレベル', d.lv || `<b>${lvMiss}</b>`)}
      ${cell(who, `<b class="al-wn">${esc(d.winner)}</b>`)}
      ${cell(`${who}の最高成績`, best)}
    </div><div class="al-dg">
      ${cell('コーナーごとの位置', `<span class="al-dcn">${d.corners.map((c) => `<em class="bt-num">${esc(c)}</em>`).join('') || '—'}${smStyle(d)}</span>`)}
      ${cell('レースの流れ', `<b>${esc(d.sc || '—')}</b>`)}
      ${cell('タイム（当日の馬場を補正）', `<b class="bt-num ${d.tg}">${esc(d.time)}</b> <small>${resid}</small>`)}
      ${cell('上がり', `<b class="bt-num ${d.rkMd}">${esc(d.up)}</b> <small>${d.rk != null ? `${d.rk}位／${d.field}頭` : ''}</small>`)}
      ${cell('枠・馬番', `<b class="bt-num">${esc(d.waku)}枠${esc(d.umaban)}番</b> <small>${d.field}頭 ${esc(d.pop)}人気</small>`)}
      ${cell('騎手・斤量・馬体重', `<b>${esc(d.jockey || '—')}</b> <small class="bt-num">${esc(d.weight)}kg ${esc(d.bw)}kg</small>`)}
      ${cell('馬場', `<b class="bt-num ${d.sf}">${esc(d.sfTxt)}${esc(d.dist)}m</b> <b>${esc(d.going)}</b>`)}
      ${memo.length ? cell('メモ', `<div class="al-memo">${memo.map((m) => `<em>${esc(m)}</em>`).join('')}</div>`, true) : ''}
    </div></div>`;
  }

  // 過去走のページ（2026-09-17 決定の形）：
  //   上＝レースの札（日付と場の四角｜レース名・距離・頭数・レベル）→ 着順｜人気｜タイム → 勝ち馬との差と勝ち馬（R3）
  //   中＝コーナーごとの位置の図（脚質の色）＋上がりの棒（F3）→ レースの流れ（ペース・決着の目盛り）
  //   下＝間隔・斤量・馬場・騎手・馬体重の一覧（B1）。今回と同じ条件で好走した行は緑
  //   選ばなかった案：スコアボード A・新聞 B・設定画面 C／C1〜C3、M1・M2、上の段 R1・R2、勝ち馬と上がり F1・F2、下の段 B2・B3
  // ---------- 過去走のページ（2026-09-24 作り直し・試作 mockup-200〜209） ----------
  //   上から ①レースの札 ②結果の札（着順・人気・タイム・着差・勝ち馬）③コーナーごとの位置（番号の丸を線でつなぐ）＋上がり・通過タイム・決着
  //   ④条件の5つ（馬場・間隔・騎手・斤量・馬体重）を丸の絵＋「前走｜今回」の2段で。項目は前の形と同じで、メモの1行だけ外した（ユーザー「ここいらない」）
  //   色は紺・灰・緑と金銀銅だけ。条件の今回の段は、変わっても色を付けない（ユーザー「色変えなくていい」）。変わった項目は上の丸を紺で塗る
  const RI = 'currentColor';
  const R_ICON = {
    cal: `<svg viewBox="0 0 32 32"><rect x="4" y="7" width="24" height="21" rx="3.5" fill="${RI}"/><rect x="4" y="12" width="24" height="2" fill="#fff" opacity=".9"/><rect x="9" y="3.5" width="3" height="7" rx="1.5" fill="${RI}"/><rect x="20" y="3.5" width="3" height="7" rx="1.5" fill="${RI}"/><rect x="8" y="17" width="4" height="3.5" rx="1" fill="#fff"/><rect x="14" y="17" width="4" height="3.5" rx="1" fill="#fff"/><rect x="20" y="17" width="4" height="3.5" rx="1" fill="#fff"/></svg>`,
    kg: `<svg viewBox="0 0 32 32"><circle cx="16" cy="7.5" r="3.6" fill="none" stroke="${RI}" stroke-width="2.6"/><path d="M9 11.5 H23 L27.5 28 H4.5 Z" fill="${RI}"/><text x="16" y="24.2" text-anchor="middle" font-size="8" font-weight="900" fill="#fff" font-family="Futura,Jost,system-ui">kg</text></svg>`,
    sun: `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="6.5" fill="${RI}"/>${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<rect x="15" y="2.5" width="2.6" height="5" rx="1.3" fill="${RI}" transform="rotate(${a} 16 16)"/>`).join('')}</svg>`,
    drop: `<svg viewBox="0 0 32 32"><path d="M16 3 C16 3 6.5 14 6.5 20 A9.5 9.5 0 0 0 25.5 20 C25.5 14 16 3 16 3 Z" fill="${RI}"/><path d="M11.5 20.5 A4.5 4.5 0 0 0 15 25" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    jockey: `<svg viewBox="0 0 32 32"><path d="M5 21 A11 11 0 0 1 27 21 Z" fill="${RI}"/><rect x="3" y="21" width="27" height="4.2" rx="2.1" fill="${RI}"/><path d="M16 10.5 V21" stroke="#fff" stroke-width="2.2"/></svg>`,
    bw: `<svg viewBox="0 0 32 32"><rect x="4" y="5" width="24" height="23" rx="5" fill="${RI}"/><path d="M9.5 15 A6.5 6.5 0 0 1 22.5 15 Z" fill="#fff"/><path d="M16 15 L19 10.5" stroke="${RI}" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    time: `<svg viewBox="0 0 32 32"><circle cx="16" cy="18.5" r="10.5" fill="none" stroke="${RI}" stroke-width="3.2"/><rect x="12.5" y="3" width="7" height="4.2" rx="1.2" fill="${RI}"/><path d="M16 18.5 L20.5 13" stroke="${RI}" stroke-width="2.6" stroke-linecap="round"/><circle cx="16" cy="18.5" r="1.8" fill="${RI}"/></svg>`,
    pop: `<svg viewBox="0 0 32 32"><circle cx="11" cy="11" r="4.5" fill="${RI}"/><circle cx="22" cy="11" r="4.5" fill="${RI}"/><path d="M2.5 27 C2.5 20 6 17.5 11 17.5 C16 17.5 19.5 20 19.5 27 Z" fill="${RI}"/><path d="M13.5 27 C13.5 20 17 17.5 22 17.5 C27 17.5 30.5 20 30.5 27 Z" fill="${RI}" stroke="#fff" stroke-width="1.4"/></svg>`,
    field: `<svg viewBox="0 0 32 32"><path d="M5 27 C5 19 8 13 14 10 L16 5 L19 9 C23 9 27 13 28 17 C28.5 19 27 20.5 25 20 L21 18.5 C19 20 18 23 18 27 Z" fill="${RI}"/><circle cx="21.5" cy="13" r="1.3" fill="#fff"/></svg>`,
    up: `<svg viewBox="0 0 32 32"><path d="M8 4 V29" stroke="${RI}" stroke-width="2.6" stroke-linecap="round"/><path d="M9 5 H26 V17 H9 Z" fill="${RI}"/><rect x="9" y="5" width="4.25" height="4" fill="#fff"/><rect x="17.5" y="5" width="4.25" height="4" fill="#fff"/><rect x="13.25" y="9" width="4.25" height="4" fill="#fff"/><rect x="21.75" y="9" width="4.25" height="4" fill="#fff"/><rect x="9" y="13" width="4.25" height="4" fill="#fff"/><rect x="17.5" y="13" width="4.25" height="4" fill="#fff"/></svg>`,
  };
  const rIc = (k, cls) => `<i class="rp-ic ${cls || ''}">${R_ICON[k]}</i>`;
  const R_MEDAL = { 1: '#B8860B', 2: '#7D8792', 3: '#A9642E' };
  const rMedal = (n, size) => (n >= 1 && n <= 3 ? e5Cup(n, size) : '');

  // コーナーごとの位置：1段＝1コーナー。丸に1〜頭数の番号（左が先頭）。この馬の丸だけ脚質の色（ゴールの段は1〜3着なら金銀銅）、
  //   ほかの丸は色なし。この馬の丸を段から段へ線でつなぐ（試作 mockup-202 Q2）
  function runPosFig(r, field, fin, turf) {
    const cs = String(r.corners || '').split('-').map(Number).filter((x) => x > 0);
    const N = field || 0;
    if (!cs.length || !N) return '<div class="yf-posnone">コーナーの記録なし</div>';
    const pts = cs.map((v, i) => ({ v, lab: `${i + 1 + (4 - cs.length)}角` }));
    if (fin > 0) pts.push({ v: fin, lab: 'ゴール', fin: true });
    const W = 330, L = 44, R = 12, RH = 26, T = 16;
    const X = (p) => L + ((Math.min(p, N) - 1) / Math.max(N - 1, 1)) * (W - L - R);
    const step = (W - L - R) / Math.max(N - 1, 1);
    const rad = Math.max(5.5, Math.min(9.5, step / 2 - 0.8));
    const fs = rad >= 8 ? 10 : rad >= 7 ? 9 : 8;
    const Y = (i) => T + i * RH + RH / 2;
    const lanes = [];   // 帯 → この馬をつなぐ線 → 番号の丸 の順に描く（線が帯に隠れないように）
    const rows = pts.map((q, i) => {
      const y = Y(i);
      const mc = q.fin ? (R_MEDAL[q.v] || 'var(--st)') : 'var(--st)';
      const slots = Array.from({ length: N }, (_, k) => {
        const p = k + 1, x = X(p).toFixed(1), me = p === Math.min(q.v, N);
        return `<circle cx="${x}" cy="${y}" r="${me ? rad + 1.5 : rad}" class="${me ? 'pq-me' : 'pq-s'}"${me ? ` style="fill:${mc}"` : ''}/>`
          + `<text x="${x}" y="${(y + fs * 0.36).toFixed(1)}" class="${me ? 'pq-tm' : 'pq-t'}" style="font-size:${me ? fs + 1 : fs}px">${p}</text>`;
      }).join('');
      lanes.push(`<rect x="${L - rad - 4}" y="${y - RH / 2 + 2}" width="${W - L - R + rad * 2 + 8}" height="${RH - 4}" rx="${(RH - 4) / 2}" class="pp-lane${q.fin ? ' g' : ''}"/>`);
      return `<text x="${L - rad - 8}" y="${y + 4}" class="pp-rl">${q.lab}</text>${slots}`;
    }).join('');
    const path = `<polyline points="${pts.map((q, i) => `${X(q.v).toFixed(1)},${Y(i)}`).join(' ')}" fill="none" stroke="var(--st)" stroke-width="2.6" stroke-linejoin="round" opacity=".6"/>`;
    const H = T + pts.length * RH + 4;
    return `<svg class="pp-fig pp1 pq ${turf ? 'tf' : 'dt'}" viewBox="0 0 ${W} ${H}"><text x="${L - rad}" y="11" class="pp-ax">◀ 先頭</text>`
      + `<text x="${W - R + rad}" y="11" class="pp-ax" text-anchor="end">最後方</text>${lanes.join('')}${path}${rows}</svg>`;
  }

  function runPage(h, i) {
    const r = h.past_runs[i];
    const prev = h.past_runs[i + 1];
    const race = site.race || {};
    const field = Number(r.field_size || r.runners) || null;
    const fin = Number(r.finish);
    const pop = Number(r.popularity);
    const mg = marginSec(r.margin);
    const isFirst = i === 0;
    // 間隔：前走は今回のレース日との差、それ以外は1つ前の走との差（5走前は career_runs と合わせた一覧から）
    const gapNow = isFirst ? days(toDate(race.date), toDate(r.date)) : null;
    const gapPrev = prev ? days(toDate(r.date), toDate(prev.date)) : (condOf(h).gapOf[r.race_id] ?? r.rest_days ?? null);
    const gapV = isFirst ? (gapNow != null ? wk(gapNow) : '—') : (gapPrev != null ? wk(gapPrev) : '—');
    // この走の脚質（位置の図・札の色に使う）。判定は本番と同じ（keiba_review.style_of / race.js reviewZoneOf）
    const c1st = Number(String(r.corners || '').split('-')[0]) || null;
    const runStyle = !c1st || !field ? null : c1st === 1 ? '逃げ' : c1st / field <= 0.33 ? '先行' : c1st / field <= 0.66 ? '差し' : '追込';
    const stColCls = { '逃げ': 'st-nige', '先行': 'st-sen', '差し': 'st-sashi', '追込': 'st-oi' }[runStyle] || 'st-none';
    const turf = String(r.surface || '').startsWith('芝');
    const sfc = String(r.surface || '').startsWith('ダ') ? 'sf-dt' : turf ? 'sf-tf' : '';

    // ① レースの札（日付・場・クラス・レース名・距離・頭数・レベル）
    const ymd = String(r.date || '').split(/[/-]/);
    const rname = stripClass(r.race_name) || '—';
    const cls = raceClass(r.grade, r.race_name);
    const lvB = r.level_grade
      ? `<span class="lv lv-${esc(String(r.level_grade).toLowerCase())}" title="レースレベル（出走馬のその後180日・同じクラスの中での相対）"><i>Lv</i>${esc(r.level_grade)}</span>` : '';
    const raceCard = `<div class="h-card rp-race">
      <div class="m-date"><small>${esc(ymd[0] || '')}</small><b>${esc(ymd[1] || '')}/${esc(ymd[2] || '')}</b><span>${esc(r.track || '')}</span></div>
      <div class="rp-rm"><div class="m-rn">${cls ? clsBadge(cls) : (JRA_TRACKS.includes(r.track) ? '' : '<span class="cb c-jusho">地方</span>')}<span>${esc(rname)}</span></div>
        <div class="rp-rc"><span class="rp-dist ${sfc}">${esc(r.surface || '')}<b class="e5-dg">${esc(r.distance || '')}</b>m</span>
          <span class="rp-fld">${rIc('field', 'sm')}<b class="e5-dg">${field ?? '—'}</b>頭</span>${lvB ? `<span class="rp-lv">${lvB}</span>` : ''}</div></div></div>`;

    // ② 結果の札：左に着順（1〜3着は金銀銅の杯）、右に 人気（人気より上の着順なら▲・下なら▼）・タイム・着差・勝ち馬
    //   着差の札の色は本番の戦績の札と同じ決まり：1着＝金／芝0.4・ダート0.6（ほか0.5）秒以内の負け＝僅差（銀）
    const closeTh = { '芝': 0.4, 'ダート': 0.6 }[r.surface] ?? 0.5;
    const band = fin === 1 ? 'win' : (mg != null && Math.abs(mg) <= closeTh ? 'close' : '');
    const tg = { f1: 1, f2: 2, f3: 3 }[r.time_grade] || null;
    const tgTitle = r.time_grade && r.time_resid != null ? ` title="基準比 ${r.time_resid > 0 ? '+' : ''}${esc(r.time_resid)}秒（当日の馬場差を補正後）"` : '';
    const popArrow = pop && fin ? (fin < pop ? '<b class="rp-pa up">▲</b>' : fin > pop ? '<b class="rp-pa dn">▼</b>' : '<b class="rp-pa eq">＝</b>') : '';
    const bp = bestParts(r.winner_best);
    const wLab = fin === 1 ? '2着馬' : '勝ち馬';
    const winnerLine = `<div class="rp-wn"><i>${wLab}</i><b>${esc(r.winner || '—')}</b>${bp ? `<span class="ft3-bst">${clsBadge(bp.cls)}<b class="${bp.fin === 1 ? 'f1' : bp.fin === 2 ? 'f2' : bp.fin === 3 ? 'f3' : ''}">${bp.fin}着</b></span>` : (r.winner_best ? `<b>${esc(r.winner_best)}</b>` : '')}</div>`;
    const hero = `<div class="h-card rp-hero ${band}">
      <div class="rp-fin w${fin >= 1 && fin <= 3 ? fin : 0}">${rMedal(fin, 34)}<b class="e5-dg">${esc(r.finish ?? '—')}</b><small>着</small></div>
      <div class="rp-hr">
        <div class="rp-h1"><span class="rp-pp">${rIc('pop', 'xs')}<b class="e5-dg">${esc(r.popularity ?? '—')}</b>番人気</span>${popArrow}
          <span class="rp-tt${tg ? ` w${tg}` : ''}"${tgTitle}>${tg ? rMedal(tg, 18) : rIc('time', 'xs')}<b class="e5-dg">${esc(r.time || '—')}</b></span></div>
        <div class="rp-h2"><b class="e5-dg rp-gv">${mg == null ? '—' : Math.abs(mg).toFixed(1)}<small>秒</small></b>${band ? `<b class="rp-band ${band}">${band === 'win' ? '勝ち' : '僅差'}</b>` : ''}</div>
        ${winnerLine}</div></div>`;

    // ③ コーナーごとの位置 → 上がり → 前半の通過タイム｜決着（2枚は同じ並び：小さい見出し → 大きい中身 → 札）
    const rk = r.last3f_rank != null ? Number(r.last3f_rank) : null;
    const upB = `<span class="pp-up${rk && rk <= 3 ? ` r${rk}` : ''}">${rIc('up', 'xs')}上がり<b class="e5-dg">${esc(r.last_3f || '—')}</b>秒${rk != null ? `<em>${rk <= 3 ? e5Cup(rk, 16) : ''}<b class="e5-dg">${rk}</b>位</em>` : ''}</span>`;
    const [pace, settle] = String(r.scenario || '').split('・');
    const crown = '<svg viewBox="0 0 20 16" class="pp-crown"><path d="M2 12 L3.5 4 L7.5 8 L10 2.5 L12.5 8 L16.5 4 L18 12 Z" fill="#E0A800"/><rect x="2" y="12.6" width="16" height="2.6" rx="1" fill="#E0A800"/></svg>';
    const side = (lab, on) => `<span class="pp-sd${on ? ' on' : ''}">${on ? crown : ''}${lab}</span>`;
    const pt = r.pass_time;   // publish が DB のラップから出す（keiba_shutuba_columns.pass_time_for・2026-09-24〜）
    const flow = `<div class="pp-flow"><span class="pp-fi"><i class="pp-fk">${pt ? `${pt.point_m}m通過` : '通過'}</i><b class="pp-fv">${pt ? `<span class="e5-dg">${Number(pt.sec).toFixed(1)}</span><small>秒</small>` : '—'}</b>${pace ? `<em class="pp-pl">${esc(pace)}</em>` : ''}</span>
      <span class="pp-fi"><i class="pp-fk">決着</i><b class="pp-fv">${side('前', settle === '前')}${side('差', settle === '後')}</b></span></div>`;
    const posCard = `<div class="h-card st-card ${stColCls} pp"><div class="h-top"><span class="h-t" style="color:var(--st)">コーナーごとの位置</span>
      <span class="h-r">${runStyle ? `<b class="ft3-style ${stColCls}">${runStyle}</b>` : ''}</span></div>${runPosFig(r, field, fin, turf)}<div class="pp-row">${upB}</div>${flow}</div>`;

    // ④ 条件の5つ。並びは 馬場 → 間隔 → 騎手 → 斤量 → 馬体重（ユーザー指定）。上に項目の丸、下に「前走｜今回」の2段（今回は前走のページだけ）
    //   間隔の列は前走の段から今回の段へ縦の点線を引き、その上に「4週」。今回で変わった項目は丸を紺で塗る（値の色は変えない）
    //   今回と同じ条件で好走していた項目は、列ごと薄い緑にして「好走」の札（今回と同じ条件の決まりは condOf/hitOf）
    const wet = /稍|重|不/.test(String(r.condition || ''));
    const kgNow = h.weight_carried != null ? String(h.weight_carried).replace(/\.0$/, '') : null;
    const same = {
      weight: kgNow && r.weight ? Number(kgNow) === Number(r.weight) : null,
      going: race.going ? ng(race.going) === ng(r.condition) : null,
      jockey: h.jockey ? nj(h.jockey) === nj(r.jockey) : null,
    };
    const jkS = (n) => `<span style="font-size:${Math.min(13, jkFs(n) - 1)}px">${esc(n || '—')}</span>`;
    const conds = [
      { k: 'going', ic: wet ? 'drop' : 'sun', lab: '馬場', pv: esc(r.condition || '—'), nv: esc(race.going || '—') },
      { k: 'gap', ic: 'cal', lab: '間隔', pv: gapV },
      { k: 'jockey', ic: 'jockey', lab: '騎手', pv: jkS(r.jockey), nv: jkS(h.jockey) },
      { k: 'weight', ic: 'kg', lab: '斤量', pv: r.weight ? `${esc(r.weight)}<small>kg</small>` : '—', nv: kgNow ? `${esc(kgNow)}<small>kg</small>` : '—' },
      { k: null, ic: 'bw', lab: '馬体重', pv: r.body_weight ? `${esc(r.body_weight)}<small>kg</small>` : '—', nv: null },
    ];
    const hitOn = (c) => Boolean(c.k && hitOf(h, r, c.k));
    const at = (row, col, html, cl) => `<div class="e-c ${cl || ''}" style="grid-row:${row};grid-column:${col}">${html}</div>`;
    let cells = '';
    conds.forEach((c, n) => {
      const col = n + 2;
      const chg = isFirst && c.k && same[c.k] === false;
      if (hitOn(c)) cells += `<i class="e-hitbg" style="grid-row:1 / 6;grid-column:${col}"></i>`;
      cells += at(1, col, `<i class="d3o${chg ? ' on' : ''}${c.k === 'gap' ? ' gap' : ''}">${R_ICON[c.ic]}</i>`);
      cells += at(2, col, `<i class="m-l">${c.lab}</i>`);
      if (c.k === 'gap') {
        cells += `<div class="e-gap" style="grid-row:3 / 5;grid-column:${col}">${isFirst ? '<i class="e-gl"></i>' : ''}<b class="e5-dg">${c.pv}</b></div>`;
      } else {
        cells += at(3, col, `<b class="e-v e5-dg">${c.pv}</b>`);
        if (isFirst) cells += at(4, col, c.nv == null ? '<i class="e-dim">当日</i>' : `<b class="e-v e5-dg">${c.nv}</b>`);
      }
      if (hitOn(c)) cells += at(5, col, `<b class="rp-hit" title="${esc(condOf(h).stat[c.k] || '')}">好走</b>`);
    });
    const heads = at(3, 1, '<i class="e-rh">前走</i>') + (isFirst ? at(4, 1, '<i class="e-rh">今回</i>') : '');
    const condCard = `<div class="h-card e-grid${isFirst ? '' : ' solo'}">${heads}${cells}</div>`;

    return `<div class="race20 rvC c3 mx hd-r3 bt-b1 rp">${raceCard}${hero}${posCard}${condCard}</div>`;
  }

  // 説明文と下のボタン列（✕消・ひとつ戻る・✓残す）は外した（2026-09-17 ユーザー指示）。決めるのは払う動きだけ。
  // 払い間違えを戻す機能は置かない（同日ユーザー決定）→ 2026-10-13 に「戻る」を置いた（ユーザー「ミスった場合の戻る機能を実装したい」・mockup-295。下の pushUndo／undo）
  // 基本・コース・展開・直近5走の見出しの横に、今回の芝・ダートと距離を出す（2026-09-17 ユーザー指示。コースは 2026-09-24 に足した）。
  //   過去走と見比べるときの基準なので、距離の色は過去走と同じ（芝＝緑・ダート＝橙）
  //   2026-09-21：距離の左にクラスの札も出す（ユーザー指示）。過去走の札と同じ分け方・同じ色
  //   2026-10-06：ランクの画面（2026-09-29 に足した1ページ）にも出す（ユーザー指摘「クラスと距離が表示されない事例が数多くある」。
  //     データの欠けではなく、この表にランクの画面を足し忘れていた。公開済み553レースはすべて芝ダ・距離が入っていた）
  const TODAY_PAGES = ['p1', 'course', 'sum', 'tenkai', 'rank'];
  const todayTag = (() => {
    const r = site.race || {};
    if (!r.surface || !r.distance) return '';
    const sf = String(r.surface).startsWith('ダ') ? 'sf-dt' : String(r.surface).startsWith('芝') ? 'sf-tf' : '';
    // 「今回」と「芝／ダート」の文字は出さない。芝とダートは札の色（緑・茶）で分かる（2026-09-24 ユーザー指示・馬名が切れるため）
    // 特別レース（恵那特別など）は名前にクラスが入らないので、race.class（「１勝クラス」・全角数字）も見る（2026-10-13）
    const cls = raceClass(r.grade, r.race_name) || raceClass(null, String(r.class || '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)));
    return `<em class="yf-today ${sf}">${clsBadge(cls)}<b class="bt-num">${esc(r.distance)}</b>m</em>`;
  })();
  function vSwipe() {
    const h = Q[S.idx];
    const pages = pagesOf(h);
    const pg = pages[S.page];
    const dots = pages.map((_, i) => `<i class="${i <= S.page ? 'on' : ''}"></i>`).join('');
    // カード上の見出し（段階・「残す？ 消す？」・やめる）も外した（同日ユーザー指示）。この画面から抜ける手段は今は無い
    // 1頭だけ見るとき（S.view）は、右側を「N / M頭」から馬番・馬名に替える（2026-09-21）。
    //   閉じるボタンは外した。下に払うとすぐ閉じる（2026-10-09 ユーザー指示・10-10 確認の「閉じますか？」をなくした）。
    //   ✓／消の札と色は CSS（.yf-deck.view）で隠すだけにして、動きの側のコードは分けない
    const right = S.view
      ? `<span class="yf-vw">${umaBox(h.number, h.gate, 'sm')}<b>${esc(h.name)}</b></span>`
      : `<span class="yf-cnt2">${undoBtn()}${H.length - Q.length + S.idx + 1} / ${H.length}頭</span>`;
    return `<div class="yf-deck top apple${S.view ? ' view' : ''}" id="yf-deck">
        <div class="yf-card" id="yf-card">
          <div class="yf-tint" id="yf-tint"></div>
          <div class="yf-stamp ok" id="yf-ok"><i>✓</i>残す</div><div class="yf-stamp ng" id="yf-ng"><i>✕</i>消す</div>${gkTag()}
          <div class="yf-dots">${dots}</div>
          <div class="yf-plab"><span class="yf-pl"><b>${esc(pg.label)}</b>${TODAY_PAGES.includes(pg.k) ? todayTag : ''}</span>${right}</div>
          <div class="yf-page" id="yf-page">${pageHtml(h, pg)}</div>
          ${S.page > 0 ? '<span class="yf-edge l">‹</span>' : ''}
          ${S.page < pages.length - 1 ? '<span class="yf-edge r">›</span>' : ''}
        </div>
      </div>
      <div class="yf-deck-foot"></div>
      <label class="yf-haptic" aria-hidden="true"><input type="checkbox" switch id="yf-hap" tabindex="-1"></label>`;
  }

  // 後ろの札には次の馬の1ページ目を描いておく（払った瞬間に中身がもう見えているように。2026-09-17 ユーザー指摘「後ろが白い」）。
  //   さらにその次の馬の札も、手が空いているうちに隠して作っておく（払った直後に組み立てると、iPhone で一瞬止まったため）
  function backHtml(i) {
    const h = Q[i];
    const pages = pagesOf(h);
    return `<div class="yf-dots">${pages.map((_, k) => `<i class="${k === 0 ? 'on' : ''}"></i>`).join('')}</div>
      <div class="yf-plab"><span class="yf-pl"><b>${esc(pages[0].label)}</b>${todayTag}</span><span class="yf-cnt2">${undoBtn(true)}${H.length - Q.length + i + 1} / ${H.length}頭</span></div>
      <div class="yf-page">${pageHtml(h, pages[0])}</div>
      <div class="yf-shade"></div>`;
  }
  function buildBack(i, cls, html = backHtml(i)) {
    const deck = document.getElementById('yf-deck');
    const el = document.createElement('div');
    el.className = `yf-card back ${cls}`;
    el.dataset.n = Q[i].number;
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = html;
    deck.insertBefore(el, deck.firstChild);
    fitPage(el.querySelector('.yf-page'), pagesOf(Q[i])[0]);
    return el;
  }
  function fillBack() {
    const deck = document.getElementById('yf-deck');
    const nx = Q[S.idx + 1];
    if (!deck || !nx || S.screen !== 'swipe') return;
    const arrive = S.promote;
    S.promote = false;
    if (!document.getElementById('yf-back')) {
      const later = [...deck.querySelectorAll('.yf-card.later')].find((x) => Number(x.dataset.n) === nx.number);
      let el;
      if (later) {
        el = later;                                   // 作っておいた札を使う（組み立て済みなので止まらない）
        el.classList.replace('later', arrive ? 'pre' : 'ready');
      } else {
        el = buildBack(S.idx + 1, arrive ? 'pre' : 'ready');
      }
      el.id = 'yf-back';
      if (arrive) {
        let done = false;
        const start = () => {
          if (done) return;
          done = true;
          el.classList.remove('pre');
          // 次の札は、奥から小さく浮かび上がって後ろの定位置に収まる
          springTo(el, (x) => ({
            transform: backTf(BACK_Y + 36 * (1 - x), 0.88 + (BACK_S - 0.88) * x),
            opacity: Math.min(1, x * 1.6),
          }), { response: 0.55, damping: 0.88 });
        };
        requestAnimationFrame(() => requestAnimationFrame(start));
        setTimeout(start, 80);   // 画面が裏にあって描画の合図が来ないときも、後ろの札が隠れたままにならないように
      }
    }
    // その先の2頭ぶんの札も、すぐに1枚ずつ作っておく（札の動きは描画の別の係が受け持つので、作っている間も止まらない）
    clearTimeout(S.prepT);
    S.prepT = setTimeout(prepNext, arrive ? 120 : 250);
  }
  function prepNext() {
    const deck = document.getElementById('yf-deck');
    if (!deck || S.screen !== 'swipe') return;
    const want = [S.idx + 2, S.idx + 3].filter((i) => Q[i]);
    const pool = [...deck.querySelectorAll('.yf-card.later')];
    pool.forEach((x) => { if (!want.some((i) => Q[i].number === Number(x.dataset.n))) x.remove(); });
    const i = want.find((k) => !pool.some((x) => x.isConnected && Number(x.dataset.n) === Q[k].number));
    if (i == null) return;
    // 中身の文字を作る仕事と、並べて大きさを合わせる仕事を分けて、1回の止まりを短くする
    const html = backHtml(i);
    S.prepT = setTimeout(() => {
      if (S.screen !== 'swipe' || !want.includes(i) || S.idx + 1 >= i) return;
      if ([...deck.querySelectorAll('.yf-card.later')].some((x) => Number(x.dataset.n) === Q[i].number)) return;
      buildBack(i, 'later', html);
      S.prepT = setTimeout(prepNext, 60);
    }, 30);
  }


  const checked = () => H.filter((h) => S.my[h.number] === '✓');
  const byNum = (n) => H.find((h) => h.number === n);

  function vAsk() {
    const c = checked().length;
    const k = H.filter((h) => S.my[h.number] === '消').length;
    return `<div class="yk">${head('2 / 3　候補', '候補が決まりました', 100)}
      <div class="yf-mid">
        <div class="yf-big chk">✓</div>
        <div class="yf-cnt"><span class="c1">✓ ${c}頭</span><span class="c2">消 ${k}頭</span></div>
        <div class="q">${c ? '印を決めるに進みますか？' : '✓の馬がいません'}</div>
        <div class="s">${c === 0 ? '1頭以上を右にスワイプすると、印を決められます'
          : c === 1 ? '✓が1頭なので、比べずに◎になります'
            : `✓の${c}頭を2頭ずつ比べて◎を決めます（${c - 1}回）`}</div>
      </div>
      <div class="yf-foot">
        ${c ? '<button type="button" class="yf-btn" data-act="mark0">印を決める</button>'
          : '<button type="button" class="yf-btn" data-act="restart">候補をやり直す</button>'}
        <button type="button" class="yf-btn text" data-act="done">ここで終える（消と✓だけ付ける）</button>
      </div></div>`;
  }

  // ---------- 印を決める：2頭を比べて選ぶ（勝ち残り型） ----------
  //   2026-09-25 から Apple の「モデルを比較する」の形（下の「印を決める画面を Apple の…」の節・試作 mockup-218）。
  //   前の形（2頭を左右の札に並べ、1頭ぶんを 馬の情報／直近5走1走2行／適性の札4枚 で見せる。2026-09-17）は外した
  const SURF_LAB = (s0) => (String(s0 || '').startsWith('ダ') ? 'ダート' : '芝');
  let TK_DATA = null;
  function tenkaiData() {
    if (TK_DATA) return TK_DATA;
    if (tenkaiCache == null) tenkaiPage(H[0]);
    const wrap = document.createElement('div');
    wrap.innerHTML = tenkaiCache;
    const D = tkParse(wrap);
    const numOf = (html) => Number(String(html).replace(/<[^>]+>/g, '').trim());
    const styleOf = {};
    // rate＝展開のページの「複勝 9.0%」（このコースでその脚質の馬が3着以内に来た割合）。評価（S〜D）は、この割合が
    //   全コースの同じ脚質の平均の何倍かで付いている（追込は平均が低いので、9%でもAになる）
    const pct = (t) => { const v = parseFloat(String(t).replace('%', '')); return Number.isFinite(v) ? v : null; };
    D.zones.forEach((z) => z.chips.forEach((c) => { styleOf[numOf(c.hn)] = { style: z.style, grade: z.grade, rate: pct(z.rate) }; }));
    const gateOf = {};
    D.gates.forEach((g) => { gateOf[numOf(g.hn)] = g.grade; });
    return (TK_DATA = { styleOf, gateOf });
  }
  const rec = (c) => (c || [0, 0, 0, 0]).map((v, i) => `<b class="${i < 3 && v ? `r${i + 1}` : ''}">${v}</b>`).join('<i>-</i>');
  function aptData(h) {
    const race = site.race || {};
    const surf = SURF_LAB(race.surface);
    const rows = (h.course_record || {}).rows || [];
    const find = (lab) => (rows.find((r) => r.label === lab) || {}).counts || [0, 0, 0, 0];
    const here = `${race.track || ''}${surf}${race.distance || ''}m`;
    const all = `全場${surf}${race.distance || ''}m`;
    // 今日の展開の型：今日いちばんありそうな流れ（prediction.scenario.main）でのこの馬の成績
    const main = ((site.prediction || {}).scenario || {}).main || {};
    const code = main.code && main.side ? `${main.code}_${main.side === '前' ? '前残り' : '差し・追込'}` : '';
    const rt = ((h.race_type_record || {}).rows || []).find((r) => r.code === code) || null;
    const paceName = { S: 'スロー', M: '平均', H: 'ハイ' }[main.code] || '';
    const tk = tenkaiData();
    const st = tk.styleOf[h.number] || {};
    const c = condOf(h);
    const hitLab = { gap: '間隔', weight: '斤量', going: '馬場', jockey: '騎手' };
    return {
      here, all, hereC: find(here), allC: find(all),
      flowLab: `${paceName}・${main.side === '前' ? '前残り' : '差し追込'}`, rt,
      style: st.style || '—', styleG: st.grade || '', styleP: st.rate ?? null, gate: h.gate, gateG: tk.gateOf[h.gate] || '',
      hitLab, lit: c.lit, stat: c.stat,
    };
  }
  // ---------- 印を決める画面を Apple の「モデルを比較する」の形に（mockup-218・2026-09-25） ----------
  //   ユーザー「こんな感じでAppleみたいに比較できるようにしたい」（apple.com/jp/iphone/compare の PDF）。
  //   Apple の決まり：2列を左右にそろえ、項目ごとに横で見比べる。節の見出しは大きく、下に細い線。
  //   各行は「絵 → 大きな数字 → 下に小さな説明」。無いものは「—」。行の名前は出さない（A 案・2026-09-25 ユーザー決定）。
  //   同日の直し（ユーザー）：大きい数字は Futura／絵を使う／直近5走は情報を増やす／「この馬を選ぶ」は常に下に出す。
  //   絞り込みで付けた金（gold:{race_id}）は「あなたが良いと思った所」の節に出す
  const cmpPct = (c) => {
    const n = (c || []).reduce((s, v) => s + v, 0);
    return n ? { p: Math.round(((c[0] + c[1] + c[2]) / n) * 100), top: c[0] + c[1] + c[2], n } : null;
  };
  // Apple の比較ページの絵（線の絵）。本番の絵（R_ICON・E5_ICON）で足りないものだけここで描く
  const AI = 'currentColor';
  const AP_ICON = {
    odds: `<svg viewBox="0 0 32 32"><rect x="4" y="8" width="24" height="16" rx="3" fill="none" stroke="${AI}" stroke-width="2.2"/><path d="M11 8 V24" stroke="${AI}" stroke-width="2" stroke-dasharray="2 2.4"/><path d="M16.5 13 L19 16.5 L21.5 13 M19 16.5 V21 M16.8 18 H21.2" fill="none" stroke="${AI}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    rec: `<svg viewBox="0 0 32 32"><path d="M10 5 H22 V12 A6 6 0 0 1 10 12 Z" fill="none" stroke="${AI}" stroke-width="2.2" stroke-linejoin="round"/><path d="M10 7.5 H6.5 A3.5 3.5 0 0 0 10 13 M22 7.5 H25.5 A3.5 3.5 0 0 1 22 13" fill="none" stroke="${AI}" stroke-width="2"/><path d="M16 18 V23 M11 27 H21 M12.5 27 L13.5 23 H18.5 L19.5 27" fill="none" stroke="${AI}" stroke-width="2.2" stroke-linejoin="round"/></svg>`,
    pct: `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="11" fill="none" stroke="${AI}" stroke-width="2.2" opacity=".25"/><path d="M16 5 A11 11 0 0 1 26.5 19.5" fill="none" stroke="${AI}" stroke-width="3" stroke-linecap="round"/></svg>`,
    course: `<svg viewBox="0 0 32 32"><ellipse cx="16" cy="17" rx="12.5" ry="8.5" fill="none" stroke="${AI}" stroke-width="2.2"/><ellipse cx="16" cy="17" rx="7" ry="3.8" fill="none" stroke="${AI}" stroke-width="1.6" opacity=".45"/><path d="M19 6 L24.5 8.6 L19 11.2" fill="none" stroke="${AI}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    flow: `<svg viewBox="0 0 32 32"><path d="M5 22 A11 11 0 0 1 27 22" fill="none" stroke="${AI}" stroke-width="2.2" stroke-linecap="round"/><path d="M16 22 L21.5 13.5" stroke="${AI}" stroke-width="2.4" stroke-linecap="round"/><circle cx="16" cy="22" r="2.2" fill="${AI}"/></svg>`,
    gate: `<svg viewBox="0 0 32 32"><rect x="4" y="8" width="24" height="17" rx="2" fill="none" stroke="${AI}" stroke-width="2.2"/><path d="M10 8 V25 M16 8 V25 M22 8 V25" stroke="${AI}" stroke-width="1.8"/><path d="M4 12 H28" stroke="${AI}" stroke-width="1.8"/></svg>`,
    style_old: `<svg viewBox="0 0 32 32"><path d="M4 22 H28" stroke="${AI}" stroke-width="2" stroke-linecap="round" opacity=".35"/><circle cx="23" cy="16" r="3.2" fill="${AI}"/><circle cx="14" cy="16" r="2.4" fill="none" stroke="${AI}" stroke-width="1.6"/><circle cx="7" cy="16" r="2.4" fill="none" stroke="${AI}" stroke-width="1.6"/><path d="M26.5 12.5 L29 16 L26.5 19.5" fill="none" stroke="${AI}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    hit: `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="11" fill="none" stroke="${AI}" stroke-width="2.2"/><path d="M11 16.5 L14.5 20 L21.5 12.5" fill="none" stroke="${AI}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    gold: `<svg viewBox="0 0 32 32"><rect x="5" y="5" width="22" height="22" rx="6" fill="rgba(232,190,70,.18)" stroke="#C9961A" stroke-width="2.6"/><path d="M16 10.5 L17.6 14.2 L21.6 14.6 L18.6 17.3 L19.5 21.2 L16 19.2 L12.5 21.2 L13.4 17.3 L10.4 14.6 L14.4 14.2 Z" fill="#C9961A"/></svg>`,
  };
  // 脚質・通過順の絵の3案（2026-09-25 ユーザー「ここのイラストも別案にしたい」。前は ○○●＞ の並び＝style_old）
  //   i1 位置の移り変わり（コーナーごとの位置の図を小さくした折れ線）／i2 走る馬の横顔＋風の線／i3 コーナーのカーブ上の馬群
  AP_ICON.style_i1 = `<svg viewBox="0 0 32 32"><path d="M4 26 H28" stroke="${AI}" stroke-width="1.6" opacity=".3"/><path d="M5 8 L12 11 L19 17 L27 22" fill="none" stroke="${AI}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="5" cy="8" r="2.2" fill="#fff" stroke="${AI}" stroke-width="1.8"/><circle cx="12" cy="11" r="2.2" fill="#fff" stroke="${AI}" stroke-width="1.8"/><circle cx="19" cy="17" r="2.2" fill="#fff" stroke="${AI}" stroke-width="1.8"/><circle cx="27" cy="22" r="3.4" fill="${AI}"/></svg>`;
  AP_ICON.style_i2 = `<svg viewBox="0 0 32 32"><g transform="translate(5 2) scale(.85)"><path d="M5 27 C5 19 8 13 14 10 L16 5 L19 9 C23 9 27 13 28 17 C28.5 19 27 20.5 25 20 L21 18.5 C19 20 18 23 18 27 Z" fill="${AI}"/><circle cx="21.5" cy="13" r="1.3" fill="#fff"/></g><path d="M1.5 12 H7 M0.5 17 H6 M2 22 H7" stroke="${AI}" stroke-width="2" stroke-linecap="round"/></svg>`;
  AP_ICON.style_i3 = `<svg viewBox="0 0 32 32"><path d="M3 28 A24 24 0 0 1 28 4" fill="none" stroke="${AI}" stroke-width="1.8" opacity=".35"/><path d="M8 28 A19 19 0 0 1 28 9" fill="none" stroke="${AI}" stroke-width="1.2" opacity=".2"/><circle cx="8.5" cy="21" r="2.4" fill="none" stroke="${AI}" stroke-width="1.7"/><circle cx="13" cy="15.5" r="2.4" fill="none" stroke="${AI}" stroke-width="1.7"/><circle cx="18.5" cy="11" r="2.4" fill="none" stroke="${AI}" stroke-width="1.7"/><circle cx="25" cy="7.5" r="3.4" fill="${AI}"/></svg>`;
  const HEAD = 'M5 27 C5 19 8 13 14 10 L16 5 L19 9 C23 9 27 13 28 17 C28.5 19 27 20.5 25 20 L21 18.5 C19 20 18 23 18 27 Z';
  AP_ICON.turn = `<svg viewBox="0 0 32 32"><ellipse cx="16" cy="16" rx="12.5" ry="9" fill="none" stroke="${AI}" stroke-width="2.2" stroke-dasharray="46 8"/><path d="M22.5 5.2 L27.5 7.4 L23.5 11" fill="none" stroke="${AI}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  AP_ICON.style_j1 = `<svg viewBox="0 0 32 32"><path d="M1 27 H31" stroke="${AI}" stroke-width="1.4" opacity=".3"/><g transform="translate(-1.5 14) scale(.4)"><path d="${HEAD}" fill="none" stroke="${AI}" stroke-width="4.4" stroke-linejoin="round"/></g><g transform="translate(8 14) scale(.4)"><path d="${HEAD}" fill="none" stroke="${AI}" stroke-width="4.4" stroke-linejoin="round"/></g><g transform="translate(17 10.5) scale(.5)"><path d="${HEAD}" fill="${AI}"/></g></svg>`;
  AP_ICON.style_j2 = `<svg viewBox="0 0 32 32"><rect x="2.5" y="14" width="7" height="8" rx="1.8" fill="none" stroke="${AI}" stroke-width="1.8"/><rect x="11.5" y="14" width="7" height="8" rx="1.8" fill="none" stroke="${AI}" stroke-width="1.8"/><rect x="20.5" y="12.5" width="9" height="11" rx="2.2" fill="${AI}"/><path d="M5 9 H25 M21.5 5.8 L25 9 L21.5 12.2" fill="none" stroke="${AI}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity=".55"/></svg>`;
  AP_ICON.style_j3 = `<svg viewBox="0 0 32 32"><path d="M3 27 C3 15 11 7 25 7" fill="none" stroke="${AI}" stroke-width="2.2" stroke-linecap="round"/><path d="M8 28 C8 19 14 13 26 13" fill="none" stroke="${AI}" stroke-width="1.4" stroke-linecap="round" opacity=".35"/><path d="M27 3 V15" stroke="${AI}" stroke-width="1.8"/><path d="M27 3.5 L31 5.5 L27 7.5 Z" fill="${AI}"/><circle cx="15.5" cy="12" r="3.2" fill="${AI}"/><circle cx="9" cy="18.5" r="2.2" fill="none" stroke="${AI}" stroke-width="1.6"/></svg>`;
  // 脚質の絵は A＝馬の隊列（style_j1）に決定（2026-09-25 ユーザー。折れ線・番号札・コーナーの旗・走る馬は選ばなかった）
  // 回りの絵は R1＝上から見たコースを走る馬（馬の向きで回る向き。左回りは左右反転）に決定（2026-09-25 ユーザー。
  //   時計・文字の札と、前の円の矢印・楕円の矢印・曲がる標識は選ばなかった）。
  //   同日、今日のコース・競馬場・距離の3行の絵は、案を出す前（course・pct）に戻した（ユーザー「変更前に戻して」）
  const TURN = {
    R1: (left) => `<g transform="${left ? 'translate(32 0) scale(-1 1)' : ''}"><ellipse cx="16" cy="18" rx="13" ry="9" fill="none" stroke="${AI}" stroke-width="1.8" opacity=".4"/><g transform="translate(9.5 1) scale(.5)"><path d="${HEAD}" fill="${AI}"/></g><path d="M5.5 11.5 L3 14.5" stroke="${AI}" stroke-width="1.6" stroke-linecap="round" opacity=".5"/></g>`,
    R2: (left) => `<circle cx="16" cy="16" r="10" fill="none" stroke="${AI}" stroke-width="2"/><path d="M16 10 V16 L${left ? 12 : 20} 19" fill="none" stroke="${AI}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><g transform="${left ? 'translate(32 0) scale(-1 1)' : ''}"><path d="M9 3.5 A13.5 13.5 0 0 1 27.5 8" fill="none" stroke="${AI}" stroke-width="2.2" stroke-linecap="round"/><path d="M24 4.2 L28 8.4 L22.6 9.6" fill="none" stroke="${AI}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></g>`,
    R3: (left) => `<rect x="4" y="4" width="24" height="24" rx="7" fill="${AI}"/><text x="16" y="21.6" text-anchor="middle" font-size="15" font-weight="800" fill="#fff" font-family="-apple-system,'Hiragino Sans',sans-serif">${left ? '左' : '右'}</text>`,
  };
  // 3行を別々の絵で描いた組（S1〜S3）は、どれも分かりづらいとのことで外した（2026-09-25）
  const cIcon = (k) => TURN.R1(k === 'c_turnL');
  const apIc = (k) => (k.startsWith('c_') ? `<i class="ap-ic"><svg viewBox="0 0 32 32">${cIcon(k)}</svg></i>` : apIc0(k));
  const apIc0 = (k) => `<i class="ap-ic">${(k === 'style' ? AP_ICON.style_j1 : AP_ICON[k]) || R_ICON[k] || E5_ICON[k] || ''}</i>`;
  // 1行ぶん。v は [左の中身, 右の中身]。ic は絵、cap は下の小さな説明（左右で違えば配列）
  // opt.k は行の名前（金の枠を付ける目印。例 odds・here・run0・e5-jockey）
  let CUR = { hs: [], fr: {} };   // いま比べている2頭と、馬ごとの金の枠の付いた行（vCompare が毎回作る）
  function cmpRow(v, opt = {}) {
    const cap = (i) => (Array.isArray(opt.cap) ? opt.cap[i] : opt.cap);
    const cell = (html, i) => {
      const h = CUR.hs[i];
      const on = opt.k && h && CUR.fr[h.number] && CUR.fr[h.number].has(opt.k);
      const k = opt.k && h ? ` data-k="${opt.k}" data-n="${h.number}"` : '';
      return `<div class="ap-c${on ? ' gd-on' : ''}"${k}>${opt.ic ? apIc(opt.ic) : ''}${html == null || html === '' ? '<span class="ap-dash">—</span>' : html}${cap(i) ? `<small class="ap-cap">${cap(i)}</small>` : ''}</div>`;
    };
    return `<div class="ap-row${opt.hero ? ' hero' : ''}">${v.map(cell).join('')}</div>`;
  }
  // 絞り込みで付けた金（gold の1件）が、この画面のどの行にあたるか。当たる行が無ければ null
  //   ページの中の部品の順番（idx）は、絞り込みの GOLD_UNIT の並び（本番 yoso.js）に合わせてある
  function goldKey(g, flowLab, here, all) {
    const head = g.head || '';
    const text = g.text || '';
    if (g.page === 'sum') return `run${g.idx}`;                               // 直近5走の札 → その走
    if (/^run\d$/.test(g.page)) return `run${g.page.slice(3)}`;              // 前走〜5走前のページ → その走
    if (g.page === 'course') return g.idx >= 4 ? `e5-${['prev', 'jockey', 'sire', 'trainer', 'damsire'][g.idx - 4]}` : null;
    if (g.page === 'tenkai') return g.idx >= 14 ? 'style' : g.idx >= 6 ? 'gate' : null;
    if (g.page === 'p1') {
      if (head === 'コース適性') {
        if (text.includes(here)) return 'here';
        if (text.includes(all)) return 'all';
        if (/[左右]回り/.test(text)) return 'turn';
        if (text.includes(here.replace(/\d+m$/, ''))) return 'track';
        return null;
      }
      if (head === 'レースの型べつ成績') return text.replace(/\s.*$/, '').replace('×', '・') === flowLab ? 'flow' : null;
      return ['odds', 'pop', 'car'][g.idx] || null;
    }
    return null;
  }
  function cmpSec(title, rows, note) {
    return `<section class="ap-sec"><h3>${esc(title)}</h3>${note ? `<p class="ap-note">${note}</p>` : ''}${rows.join('')}</section>`;
  }
  const bigNum = (n, u) => `<span class="ap-bn"><b class="ap-big">${n}</b>${u ? `<small class="ap-u">${u}</small>` : ''}</span>`;
  const midNum = (n, u, sub) => `<span class="ap-bn"><b class="ap-mid">${n}</b>${u ? `<small class="ap-u2">${u}</small>` : ''}${sub ? `<small class="ap-sub2">${sub}</small>` : ''}</span>`;
  // 直近5走の1走ぶん。本番の過去走のページの項目をまとめて出す（2026-09-25 ユーザー「もっと情報を入れたい」）
  function cmpRun(h, r, i) {
    const d = summaryRun(h, r, i);
    const cup = d.fin >= 1 && d.fin <= 3 ? e5Cup(d.fin, 18) : '';
    const up = `${esc(d.up)}${d.rk != null ? `<small>${d.rk}位</small>` : ''}`;
    // 勝ち馬の行は1行に収める（2026-09-25 ユーザー「ここ2段は嫌だ」）。名前と最高成績の長さで字を小さくする
    const wLen = [...String(d.winner || '')].length + (d.bpHtml ? 5 : 0) + 3;
    const wFs = wLen <= 13 ? 11.5 : wLen <= 16 ? 10.5 : 9.5;
    const li = (ic, html, cls = '') => `<span class="ap-ri ${cls}">${apIc(ic)}<span>${html}</span></span>`;
    return `<div class="ap-run ${d.band ? `bd-${d.band}` : ''}" data-run="${h.number}:${i}" role="button" tabindex="0" aria-label="${esc(h.name)} ${RUN_LABEL[i]}の詳しいページ">
        <div class="ap-r1">${cup}<b class="ap-fin ${d.finMd}">${esc(d.finTxt)}</b><small class="ap-u2">着</small>
          ${d.sc ? `<span class="ap-sc sc-a">${esc(d.sc)}</span>` : ''}<span class="ap-mg ${d.band}">${esc(d.mgTxt)}<small>秒</small></span></div>
        <div class="ap-r2"><span class="bt-num">${esc(d.date)}</span><span>${esc(d.track)}</span>
          <span class="ap-sf ${d.sf}">${esc(d.sfTxt)}<b>${esc(d.dist)}</b></span><span>${esc(d.going)}</span></div>
        <div class="ap-r3">${d.clsHtml}<span class="ap-rn">${esc(d.rn)}</span>${d.lv ? `<span class="race20 ap-lv">${d.lv}</span>` : ''}</div>
        <div class="ap-r4">
          ${li('pop', `<b>${esc(d.pop)}</b>人気<small>／${esc(d.field)}頭</small>`)}
          ${li('time', `<b class="${d.tg}">${esc(d.time)}</b>`)}
          ${li('up', `<b class="${d.rkMd}">${up}</b>`)}
          ${li('style', `<span class="ap-cn">${d.corners.map((c) => `<i>${esc(c)}</i>`).join('')}</span>${d.sc ? `<span class="ap-sc sc-b">${esc(d.sc)}</span>` : ''}${d.st ? `<small class="ap-st">${d.st}</small>` : ''}`)}
          ${li('jockey', `${esc(d.jockey)}<small>${esc(d.weight)}kg</small>`)}
          ${li('bw', `<b>${esc(d.bw)}</b><small>kg</small>`)}
        </div>
        <div class="ap-r5" style="font-size:${wFs}px"><small>${d.winLab}</small><span class="ap-wn">${esc(d.winner)}</span>${d.bpHtml ? `<span class="race20 mx">${d.bpHtml}</span>` : ''}</div>
      </div>`;
  }
  // ---------- 選んだ時の動き（2026-09-25 ユーザー「下にスクロールした後にこの馬を選ぶを押した時のアニメーションがひどい。
  //   Appleっぽいセクシーさを感じない」） ----------
  //   前：上の名前の欄を横へ飛ばしてから画面を描き直し、いちばん上へ跳んでいた（下へ送っていると動きが見えず、跳ぶだけ）。
  //   今：画面の位置はそのまま。押したボタンが ✓ に変わり、負けた側の列だけがぼけながら消え、
  //   次の馬の列が上の行から順に、ぼけた状態からはっきりしていく。
  //   縦には動かさない（同日ユーザー「押した時に上に上がるモーションが美しくない」。前は選んだ側の列を3px持ち上げ、
  //   次の馬の列を12px下から浮かせていた。部品ごとに別々に動くので、列が揃わずに揺れて見えた）
  const apReduce = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  // 見えている範囲の、その列（0＝左・1＝右）の部品
  function cmpCol(side) {
    const box = document.querySelector('.ap');
    if (!box) return [];
    const vh = window.innerHeight;
    return [...box.querySelectorAll('.ap-tops, .ap-stk, .ap-row')].map((r) => r.children[side]).filter((el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < vh;
    });
  }
  function cmpPick(n, btn) {
    pushUndo(`${MARKS3[S.step]}で ${n}番 ${byNum(n).name} を選んだこと`);
    const t = S.t;
    const side = t.left === n ? 0 : 1;
    const lose = 1 - side;
    const body = document.getElementById('ap-body');
    const y = body ? body.scrollTop : 0;
    const reduce = apReduce();
    btn.classList.add('done');
    btn.innerHTML = `<span>${esc(byNum(n).name)}</span>✓ 選びました`;
    const other = document.querySelectorAll('.ap-pick .ap-go')[lose];
    if (other) other.classList.add('dim');
    haptic();
    if (!reduce) {
      cmpCol(lose).forEach((el) => el.animate(
        [{ opacity: 1, filter: 'blur(0px)' }, { opacity: 0, filter: 'blur(6px)' }],
        { duration: 240, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }));
    }
    setTimeout(() => {
      pickWinner(n);                       // 描き直す（最後の1組なら、印が決まった画面へ）
      if (S.screen !== 'duel') { S.busy = false; return; }
      const b = document.getElementById('ap-body');
      if (b) { b.scrollTop = y; b.dispatchEvent(new Event('scroll')); }   // 今いた位置のまま
      if (!reduce) {
        cmpCol(lose).forEach((el, k) => el.animate(
          [{ opacity: 0, filter: 'blur(8px)' }, { opacity: 1, filter: 'blur(0px)' }],
          { duration: 520, delay: Math.min(k * 30, 240), easing: 'cubic-bezier(.32,.72,0,1)', fill: 'backwards' }));
      }
      S.busy = false;
      // 入れ替わりが見えてから、いちばん上へなめらかに戻る（2026-09-25 ユーザー「切り替わった後一番上に上がるモーションを追加して」）
      if (b && y > 0) setTimeout(() => apScrollTop(b), reduce ? 0 : 420);
    }, reduce ? 0 : 260);
  }
  // いちばん上へ戻る動き。iPhone の画面のように、速く動き出して最後はゆっくり止まる（4乗で減速）。
  //   長さは戻る距離で 0.48〜0.9 秒。途中で指やホイールで動かしたら、そこで止める
  function apScrollTop(b) {
    const from = b.scrollTop;
    if (from <= 0) return;
    if (apReduce()) { b.scrollTop = 0; return; }
    const dur = Math.max(480, Math.min(900, 380 + from * 0.18));
    const t0 = performance.now();
    let stop = false;
    const cancel = () => { stop = true; };
    ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach((ev) => b.addEventListener(ev, cancel, { once: true, passive: true }));
    const step = (now) => {
      if (stop || !b.isConnected) return;
      const k = Math.min(1, (now - t0) / dur);
      b.scrollTop = from * Math.pow(1 - k, 4);
      if (k < 1) requestAnimationFrame(step);
      else b.dispatchEvent(new Event('scroll'));   // 戻り終えたら、上に残る名前の帯の出し入れを判定し直す
    };
    requestAnimationFrame(step);
  }
  let cmpWait = null;
  // ---------- 印を決める画面を1画面の天秤に（2026-09-29 壁打ち・試作 mockup-228・handoff_2026-09-29_duel-onescreen.md） ----------
  //   ランク札（rankcard）が全頭にあるレースだけこの画面。無いレース（新馬など）は下の vCompare（Apple の比べる表）のまま
  //   上に2頭の名前、真ん中に5つの段（ランク札の段）、下に「この馬を選ぶ」。縦には送らない。
  //   天秤は段の大きいランクの差だけで傾く（同じ＝水平・差1〜4で4段階に傾きと色の濃さが増す＝tbScale）。片方が「初」なら水平。
  //   点の細かい差は使わない（ランクの文字と天秤の向きが食い違ったため）。中の札の小さいランクは真ん中に出さない
  //   （札ごとの重さがバラバラで、見た目と傾きが食い違うため）。札は段を押すと下から出る。
  //   外したもの：金の枠・3着以内の見込みの%・下のまとめ文・棒。
  //   金は 2026-09-29 に戻した（ユーザー「これで金をつけたら、印の比較のところでわかるように出してほしい」）：名前の下に数、段のランクの角に ★、段の中身では札を金の枠で囲む（下の tbGold）
  //   馬名を押すと、本番と同じ「1頭だけ見る」画面が開く（下の openDetail。.ap の中の [data-hist] を押したとき）
  const TB_GROUPS = [
    ['馬の力', ['直近5走', '前走', '2走前', '3走前', '4走前', '5走前']],
    ['条件', ['コース', '場', '距離', '回り', '馬場', '内外', '頭数', '流れ']],
    ['状態', ['調教']],
    ['人と血統', ['前走コース', '騎手', '調教師', '種牡馬', '母父']],
    ['コースの傾向', ['枠', '脚質']],
  ];
  const TB_R = ['S', 'A', 'B', 'C', 'D'];
  const tbV = (g) => { const i = TB_R.indexOf(g); return i < 0 ? null : 5 - i; };   // 初は null
  const tbChip = (g, cls = '') => `<span class="tb-g ${TB_R.includes(g) ? g : 'F'} ${cls}">${TB_R.includes(g) ? g : esc(g || '—')}</span>`;
  // 天秤：上の側の皿が下がって青くなる
  //   2026-09-30 ユーザー指示「ランク差に応じて傾き度合いと天秤の色が変わる形に」：
  //   差1〜4（S対Dで4）ごとに5°ずつ傾き、竿と下がった皿の青が差の分だけ濃くなる（.s1〜.s4）。前は差1＝9°・2以上＝16°の2段だった
  function tbScale(side, steps) {
    const st = side === 0 ? 0 : Math.min(Math.max(steps, 1), 4);
    const deg = st * 5;
    const t = (deg * Math.PI) / 180, cx = 36, cy = 12, r = 27;
    const dy = side * r * Math.sin(t);
    const lx = cx - r * Math.cos(t), rx = cx + r * Math.cos(t), ly = cy - dy, ry = cy + dy;
    const pan = (x, y, w) => `<path class="str" d="M${x} ${y}l-7 12M${x} ${y}l7 12"/><path class="pan ${w ? 'w' : ''}" d="M${x - 10} ${y + 12}h20a10 5 0 0 1-20 0z"/>`;
    return `<svg viewBox="0 0 72 44" class="tb-scale s${st}" aria-hidden="true"><path class="post" d="M34.5 12h3v28h-3zM28 40h16v3H28z"/>
      <path class="beam" d="M${lx} ${ly}L${rx} ${ry}"/>${pan(lx, ly, side === -1)}${pan(rx, ry, side === 1)}</svg>`;
  }
  // 札の表示：天秤と同じランク札の値をそのまま出す。枠・脚質も展開のページの値に写さない
  //   （2026-09-29 ユーザー決定。写すと段・天秤と中身の向きが逆になる組があった＝エイシンディード対アクートゥス。
  //   脚質は展開のページの物差しだと3着以内率が S 22.5%〜D 20.6% でほぼ並ばず、ランク札は S 29.8%〜D 13.4%。ml/SCOREBOARD.md §2.126）
  function tbCard(h, k) {
    const c = ((h.rankcard || {}).cards || {})[k] || {};
    return { g: c.grade, val: c.val, thin: Boolean(c.thin) };
  }
  // 絞り込みで付けた金を天秤の札に結ぶ（2026-09-29 ユーザー「これで金をつけたら、印の比較のところでわかるように出してほしい」）。
  //   金の1件（ページ・何番目か・文字）→ 天秤の札の名前（TB_GROUPS の中の名前）。天秤に無い所（オッズ・人気・通算・総合・別の枠や脚質の列など）は null
  //   ・ランクの1ページ：札の名前（card）そのまま
  //   ・直近5走・前走〜5走前：その走 ／ コース：5行目から 前走コース・騎手・種牡馬・調教師・母父
  //   ・展開：7〜14番目が枠（この馬の枠のときだけ）、15番目からが脚質の列（この馬の脚質のときだけ）
  //   ・基本：調教の札・コース適性の輪（文字で見分ける）・型べつ成績の「本命」（＝今日の流れ）
  function tbGoldCard(g, h) {
    const t = g.text || '';
    if (g.page === 'rank') return g.card && g.card !== '総合' ? g.card : null;
    if (g.page === 'sum') return RUN_LABEL[g.idx] || null;
    if (/^run\d$/.test(g.page)) return RUN_LABEL[Number(g.page.slice(3))] || null;
    if (g.page === 'course') return ['前走コース', '騎手', '種牡馬', '調教師', '母父'][g.idx - 4] || null;
    if (g.page === 'tenkai') {
      if (g.idx >= 6 && g.idx <= 13) return Number((t.match(/^\d+/) || [])[0]) === Number(h.gate) ? '枠' : null;
      if (g.idx >= 14) return M225_STYLE[h.running_style] && t.startsWith(M225_STYLE[h.running_style]) ? '脚質' : null;
      return null;
    }
    if (g.page === 'p1') {
      if (/^調教/.test(t)) return '調教';
      if (g.head === 'コース適性') {
        const r = site.race || {};
        if (/[内中外]今日/.test(t)) return '内外';
        if (/(^|\s)(道悪|良)(\s|$)/.test(t)) return '馬場';
        if (/[左右]回り/.test(t)) return '回り';
        if (/全場/.test(t)) return String(r.distance || '') && t.includes(`${r.distance}m`) ? '距離' : null;
        const A = aptData(h);
        if (t.includes(A.here)) return 'コース';
        if (t.includes(A.here.replace(/\d+m$/, '')) && !/\d+m/.test(t)) return '場';
        return null;
      }
      if (g.head === 'レースの型べつ成績') return t.includes('本命') ? '流れ' : null;
    }
    return null;
  }
  // 1頭の金 → { cards: { 札の名前: 1 }, groups: { 段の名前: 数 }, total: 全部の数 }
  function tbGold(h) {
    const list = (goldLoad()[h.number] || []).filter((g) => g.page !== 'cmp');
    const cards = {}, groups = {};
    list.forEach((g) => {
      const k = tbGoldCard(g, h);
      if (!k || cards[k]) return;
      cards[k] = 1;
      const grp = (TB_GROUPS.find((x) => x[1].includes(k)) || [])[0];
      if (grp) groups[grp] = (groups[grp] || 0) + 1;
    });
    return { cards, groups, total: list.length };
  }
  const tbStar = (n, cls = '') => (n ? `<i class="tb-gd ${cls}" aria-label="金の枠${n}つ">★${n > 1 ? n : ''}</i>` : '');
  // 絞り込みで押した自分の激アツを、印を決める画面の名前の下にも出す（2026-10-08 ユーザー「ここに激アツ表示を載せて欲しい」）。
  //   判子の絵は絞り込み・出馬表の一覧と同じ gekiStampSvg。見るだけで、ここでは付け外ししない
  function apGeki(h) {
    if (typeof gekiStampSvg !== 'function' || !gekiLoad(raceId).has(h.number)) return '';
    ensureGekiDefs();
    return `<div class="ap-geki">${gekiStampSvg(28)}<b>自分の激アツ</b></div>`;
  }
  function vTenbin() {
    const t = S.t;
    const mk = MARKS3[S.step];
    const L = byNum(t.left), R = byNum(t.right);
    const HS = [L, R];
    const gs = (h, g) => m225AvgGrade(h, g, ((TB_GROUPS.find((x) => x[0] === g) || [])[1] || []).map((k) => tbCard(h, k).g));
    const V = TB_GROUPS.map(([g]) => {
      const a = gs(L, g), b = gs(R, g), va = tbV(a), vb = tbV(b);
      const steps = va == null || vb == null ? 0 : Math.abs(va - vb);
      return { g, a, b, steps, side: steps === 0 ? 0 : va > vb ? -1 : 1 };
    });
    const GD = HS.map(tbGold);
    const top = HS.map((h, i) => `<div class="ap-top" data-side="${h.number}">
        <div class="ap-tn" data-hist="${h.number}">${umaBox(h.number, h.gate)}<b>${esc(h.name)}</b><i class="ap-chev">›</i></div>
        <div class="ap-ts">${esc(h.sex_age || '')}・${esc(String(h.weight_carried ?? '').replace(/\.0$/, ''))}kg・${esc(h.jockey || '')}</div>
        ${apGeki(h)}${GD[i].total ? `<div class="tb-gsum">★ 金の枠 ${GD[i].total}つ</div>` : ''}
      </div>`).join('');
    // 段に金の付いた札があれば、ランクの角に ★（2つ以上は数）。勝ち側の金の枠とは別の印にする
    const cell = (grade, isL, x) => {
      const st = x.side === 0 ? '' : x.side === (isL ? -1 : 1) ? 'win' : 'lose';
      return `<div class="tb-side ${isL ? 'L' : 'R'} ${st}"><span class="tb-gw">${tbChip(grade)}${tbStar(GD[isL ? 0 : 1].groups[x.g] || 0)}</span></div>`;
    };
    const rows = V.map((x) => `<button type="button" class="tb-row" data-tbgrp="${x.g}">
        ${cell(x.a, true, x)}<span class="tb-mid">${tbScale(x.side, x.steps)}<b>${x.g}</b></span>${cell(x.b, false, x)}</button>`).join('');
    return `<div class="ap tb">
        <div class="ap-bar"><div><small>3 / 3　印を決める</small><b>${mk} を決めよう</b></div>${undoBtn()}<span class="ap-left">あと${t.total - t.done}回</span></div>
        <div class="ap-body tb-body" id="ap-body">
          <div class="ap-tops">${top}</div>
          <div class="tb-rows">${rows}</div>
        </div>
        <div class="ap-pick">${HS.map((h) => `<button type="button" class="ap-go" data-pick="${h.number}"><span>${esc(h.name)}</span>この馬を選ぶ</button>`).join('')}</div>
      </div>`;
  }
  // 段を押すと、その段の札を2頭並べて下から出す（見るだけ）。画面は描き直さず、上に重ねて閉じたら外す。
  //   中身は「1頭だけ見る」画面と同じ絵と数字の出し方にする（2026-09-29 ユーザー「馬の詳細を出した時のイラストや数字にしたい」）：
  //   コース・場・距離・内外・頭数・流れ＝1切れ1走の輪（塗った切れ＝好走）、回り＝楕円と矢印、馬場＝太陽／しずく、
  //   騎手・調教師・父・母父・前走コース＝コースのページの絵、枠＝枠の色の四角、脚質＝走る馬、調教＝ストップウォッチ、
  //   直近5走＝着順の折れ線、前走〜5走前＝着順の数字（1〜3着は金銀銅）。
  //   数字はどれもランク札の値（天秤と同じ元の数字）。色は上の側＝青、下の側＝灰（詳細画面の緑・赤は「その馬のふだん」との比べなので使わない）
  let TB_SG = null;
  const TB_WIN = '#0068BC', TB_OFF = '#AEAEB2';
  // 前走〜5走前の1走は、相手との上下でなく「1頭だけ見る」の直近5走（summaryRun・sm-page bc-b4）と同じ決まりで色を付ける
  //   （2026-10-29 ユーザー「他で見る戦績と違って着差がない場合は着順に色がついてる。今の直近5走の仕様にして」）：
  //   地＝1着は金・芝0.4秒／ダート0.6秒以内の負けは銀の地＋銀の枠、着順の字＝1〜3着だけ金銀銅、着差は勝った走も出す
  const TB_MD = { 1: '#C49A1C', 2: '#5E7185', 3: '#B06A34' };
  const tbRun = (h, k) => {
    const i = RUN_LABEL.indexOf(k);
    const r = i >= 0 ? (h.past_runs || [])[i] : null;
    if (!r) return null;
    const fin = Number(r.finish), mg = marginSec(r.margin);
    const th = { '芝': 0.4, 'ダート': 0.6 }[r.surface] ?? 0.5;
    return { r, fin, mg, band: fin === 1 ? 'win' : (mg != null && Math.abs(mg) <= th ? 'close' : '') };
  };
  // 着順の丸（下の「◯着」と同じ中身）は外し、札の下に勝ち馬（この馬が勝った走は2着馬）の名前と、今いるクラスでの最高成績を出す
  //   （2026-10-29 ユーザー「①と1着って同じ」「勝ち馬もしくは2着馬の現時点での最高成績は入れたい」→ mockup-367 の2案を下に）。
  //   値は直近5走のページの「勝ち／2着」の行（summaryRun の winner・bpHtml）と同じ winner_best。札の色・着順の金銀銅も同じ
  const tbWin = (run) => {
    const r = run.r;
    if (!r.winner) return '';
    const bp = bestParts(r.winner_best);
    const md = bp && TB_MD[bp.fin] ? ` style="color:${TB_MD[bp.fin]}"` : '';
    return `<span class="tb-wb"><span class="nm"><i>${run.fin === 1 ? '2着' : '勝'}</i>${esc(r.winner)}</span>`
      + `${bp ? `<span class="race20 bp">${clsBadge(bp.cls)}<b${md}>${bp.fin}着</b></span>` : ''}</span>`;
  };
  // 札のいちばん上に、その走の場・芝ダ・距離（例 京都 ダ1400）を1行（2026-10-31 ユーザー「ここコースと距離を入れたい」→ mockup-378 の1案）。
  //   地方の走は track が空なので、race_id の5〜6桁目（場の番号）から名前を出す。番号が表に無ければ「地方」
  const TB_NAR = { 30: '門別', 35: '盛岡', 36: '水沢', 42: '浦和', 43: '船橋', 44: '大井', 45: '川崎', 46: '金沢',
    47: '笠松', 48: '名古屋', 50: '園田', 51: '姫路', 54: '高知', 55: '佐賀' };
  const tbCourse = (run) => {
    const r = run.r;
    const tk = r.track || TB_NAR[String(r.race_id || '').slice(4, 6)] || '地方';
    const sf = String(r.surface || '').startsWith('ダ') ? 'ダ' : String(r.surface || '').startsWith('芝') ? '芝' : '';
    if (!sf && !r.distance) return '';
    return `<span class="tb-cs"><span class="tk">${esc(tk)}</span>${sf ? `<span class="sf ${sf === 'ダ' ? 'dt' : 'tf'}">${sf}</span>` : ''}`
      + `<b>${esc(String(r.distance || ''))}</b></span>`;
  };
  const tbRing = (c, size, col) => {
    const sw = size * 0.13, r = (size - sw) / 2, cx = size / 2, C = 2 * Math.PI * r;
    if (!c.n) return `<svg width="${size}" height="${size}"><circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="#E5E5EA" stroke-width="${sw}" stroke-dasharray="3 4"/></svg>`;
    const gap = c.n > 1 ? Math.min(4, (C / c.n) * 0.18) : 0, seg = C / c.n - gap;
    let o = '';
    for (let i = 0; i < c.n; i++) {
      o += `<circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${i < c.good ? col : '#E8E8ED'}" stroke-width="${sw}" stroke-dasharray="${seg} ${C - seg}" stroke-dashoffset="${-(i * (C / c.n)) + C / 4 - gap / 2}"/>`;
    }
    return `<svg width="${size}" height="${size}">${o}</svg>`;
  };
  const tbOval = (right, col, dash) => `<svg width="64" height="40" viewBox="0 -2 100 62"><rect x="6" y="6" width="88" height="48" rx="24" fill="none" stroke="${col}" stroke-width="6" ${dash ? 'stroke-dasharray="3 4"' : ''}/>
    <polygon points="${right ? '59,6 45,-2 45,14' : '41,6 55,-2 55,14'}" fill="${col}" stroke="#fff" stroke-width="1.5"/></svg>`;
  const tbSun = (dash) => `<svg width="56" height="56" viewBox="-6 -6 112 74"><circle cx="50" cy="31" r="23" fill="none" stroke="#F58700" stroke-width="5" ${dash ? 'stroke-dasharray="3 4"' : ''}/>${[0, 45, 90, 135, 180, 225, 270, 315].map((d) => { const t = (d * Math.PI) / 180; return `<line x1="${(50 + Math.cos(t) * 29).toFixed(1)}" y1="${(31 + Math.sin(t) * 29).toFixed(1)}" x2="${(50 + Math.cos(t) * 34).toFixed(1)}" y2="${(31 + Math.sin(t) * 34).toFixed(1)}" stroke="#F58700" stroke-width="4" stroke-linecap="round"/>`; }).join('')}</svg>`;
  const tbDrop = (dash) => `<svg width="56" height="56" viewBox="20 -2 60 66"><path d="M50 2 C50 2 25 27 25 38 A25 25 0 0 0 75 38 C75 27 50 2 50 2 Z" fill="none" stroke="#3AA3DC" stroke-width="5" stroke-linejoin="round" ${dash ? 'stroke-dasharray="3 4"' : ''}/></svg>`;
  const tbPct = (c) => (c.n ? `<b class="tb-dg">${Math.round((c.good / c.n) * 100)}<small>%</small></b>` : '<span class="tb-first">初</span>');
  const tbRuns = (c, w = '好走') => (c.n ? `<span class="tb-un">${w} <b>${c.good}</b>/${c.n}走</span>` : '<span class="tb-un">走っていない</span>');
  // 脚質の絵は「漢字の札」（逃・先・差・追の1文字）に決定（2026-09-29 ユーザー。10案から選んだ）。
  //   選ばなかった絵：9/25 の6つ（○○●＞の並び・位置の折れ線・走る馬の横顔・カーブの馬群・番号札・コーナーの旗）、
  //   9/29 の3つ（動きの矢印・ゴール板まで・仕掛けどころ）と、10案の残り9つ（ひとこと・電車の車両・行列の人・前半後半の力・
  //   力を出す所に炎・太さが変わる矢印・時計・足あとの歩幅・馬群と自分の位置）
  const tbStyleIc = (st) => `<svg viewBox="0 0 64 28" class="tb-pack"><rect x="17" y="2" width="30" height="24" rx="7" fill="currentColor"/>`
    + `<text x="32" y="19.5" text-anchor="middle" font-size="15" font-weight="700" fill="#fff" font-family="-apple-system,'Hiragino Sans',sans-serif">${esc(st || '—')}</text></svg>`;
  // 前走コース組の札（key「阪神ダート2000」→「阪神ダ2000組」）。初出走などで key が無い馬は札を出さない
  const tbGrp = (key) => {
    const m = String(key || '').match(/^(.+?)(芝|ダート)(\d+)$/);
    if (!m) return '';
    return `<span class="tb-grp ${m[2] === '芝' ? 'sf-tf' : 'sf-dt'}">${esc(m[1])}${m[2] === '芝' ? '芝' : 'ダ'}<b>${m[3]}</b><em>組</em></span>`;
  };
  // 1頭・1枚ぶんの絵と数字
  function tbArt(h, k, win) {
    const c = ((h.rankcard || {}).cards || {})[k] || {};
    const col = win ? TB_WIN : TB_OFF;
    const hd = tbHead({ g: c.grade, val: c.val });
    const thin = c.thin ? '<em class="tb-thin">少</em>' : '';
    const race = site.race || {};
    const cnt = { n: c.n || 0, good: c.good || 0 };
    if (['コース', '場', '距離', '内外', '頭数', '流れ'].includes(k)) {
      const zn = k === '内外' && c.zone ? `<span class="tb-zn">${esc(c.zone)}の枠</span>`
        : k === '頭数' && c.band ? `<span class="tb-zn">${esc(c.band)}</span>` : '';
      return `<div class="tb-aw"><div class="tb-rw">${tbRing(cnt, 58, col)}<div class="tb-rc">${tbPct(cnt)}</div></div>${zn}${tbRuns(cnt)}${thin}</div>`;
    }
    if (k === '回り') {
      const right = /右/.test(race.direction || '') || !/左/.test(race.direction || '');
      return `<div class="tb-aw"><div class="tb-rw o">${tbOval(right, cnt.n ? col : '#D1D1D6', !cnt.n)}<div class="tb-rc">${tbPct(cnt)}</div></div>${tbRuns(cnt)}${thin}</div>`;
    }
    if (k === '馬場') {
      const wet = /^(稍|重|不)/.test(String(race.going || ''));
      return `<div class="tb-aw"><div class="tb-rw">${wet ? tbDrop(!cnt.n) : tbSun(!cnt.n)}<div class="tb-rc${wet ? ' drop' : ''}">${tbPct(cnt)}</div></div>${tbRuns(cnt)}${thin}</div>`;
    }
    const DIM = { 騎手: 'jockey', 調教師: 'trainer', 種牡馬: 'sire', 母父: 'damsire' };
    let ic = '';
    if (DIM[k]) ic = IC_E5(DIM[k]);
    else if (k === '枠') ic = `<i class="hn wk${h.gate} tb-wk">${h.gate}</i>`;
    else if (k === '脚質') ic = tbStyleIc(String(c.val || '').charAt(0));
    else if (k === '調教') ic = IC_WATCH;
    else if (k === '直近5走') ic = m225Spark((h.past_runs || []).slice(0, 5));
    // 前走コース組は、着順の丸でなく「阪神ダ2000組」の札を絵の位置に置く（2026-10-13 ユーザー「3とか5の意味がわからない」→ mockup-294 C 案）。
    //   9/29 に作った時は前走の着順の行で、10/10 に組の割合へ変えた時に丸だけ残っていた。色は上の距離札と同じ（ダート＝茶・芝＝緑）
    else if (k === '前走コース') ic = tbGrp(c.key);
    else {
      const i = RUN_LABEL.indexOf(k);
      const r = i >= 0 ? (h.past_runs || [])[i] : null;
      const fn = r ? finN(r.finish) : null;
      ic = `<i class="m225-fin tb-fin${fn && fn <= 3 ? ` f${fn}` : ''}">${fn ?? '—'}</i>`;
    }
    // 前走〜5走前は、クラスを他の画面と同じ札（clsBadge・G3＝緑 など）で出す。着差は勝った走では出さない
    let sub = esc(hd.r);
    let big = esc(hd.h);
    if (['騎手', '調教師', '種牡馬', '母父'].includes(k) && TB_R.includes(c.grade)) {
      const m = String(c.val || '').match(/(\d+)\/(\d+)走/);
      sub = `<span class="tb-who">${esc(c.who || '')}</span>${m ? `3着以内 <b>${m[1]}</b>/${m[2]}走` : ''}`;
    }
    // 枠・脚質は「倍」でなく、このコースで3着以内に来た割合と、このコースの全馬の平均で出す（2026-09-29 ユーザー「倍じゃわかりづらい」）。
    //   元の数字：rate＝その枠・脚質の3着以内率、val の「1.13倍」＝rate ÷ このコースの全馬の3着以内率 → 平均＝rate ÷ 倍
    if ((k === '枠' || k === '脚質') && c.rate != null) {
      const m = String(c.val || '').match(/(\d+(?:\.\d+)?)倍/);
      const avg = m ? c.rate / Number(m[1]) : null;
      const who = k === '枠' ? `${h.gate}枠` : ({ 逃: '逃げ', 先: '先行', 差: '差し', 追: '追込' }[String(c.val || '').charAt(0)] || '');
      big = `${Math.round(c.rate)}<small>%</small>`;
      sub = `${k === '脚質' ? `${esc(who)}・` : ''}平均${avg != null ? Math.round(avg) : '—'}%`;
    }
    // 前走コース組も「倍」でなく、その組がこのコースで3着以内に来た割合と、このコースの全馬の平均で出す（2026-10-10 ユーザー「倍表記だとわかりづらい」）。
    //   一覧の札（m225 の「前走◯◯組 32%・平均26%」）と同じ数字。組の名前は上の札に出したので、下は何走中何回と平均の2行（2026-10-13 mockup-294 C 案）
    if (k === '前走コース' && c.rate != null && c.course_rate != null) {
      big = `${Math.round(c.rate)}<small>%</small>`;
      sub = `3着以内 <b>${c.good}</b>/${c.n}走<span class="tb-avg">平均${Math.round(c.course_rate)}%</span>`;
    }
    // 直近5走の（C・A・S・B・S）は元の文字が前走→5走前の順。線（左が古い）と向きをそろえて古い順に並べ直す（2026-09-29 ユーザー）
    //   横の「古→前走」の注記は外した（2026-10-25 ユーザー「古→の文言削除して」）
    if (k === '直近5走' && Array.isArray(c.runs) && c.runs.length) {
      sub = `（${c.runs.slice().reverse().map((r) => esc(r.grade || '−')).join('・')}）`;
    }
    const run = RUN_LABEL.includes(k) ? tbRun(h, k) : null;
    if (run && TB_R.includes(c.grade)) {
      const mgTxt = run.mg == null ? '' : `<span class="tb-mg ${run.band}">${run.mg < 0 ? '−' : ''}${Math.abs(run.mg).toFixed(1)}<small>秒</small></span>`;
      sub = `${mgTxt}${c.class_label ? `<span class="race20 tb-cls">${c.class_label === '地方等' ? '<span class="cb c-jusho">地方</span>' : clsBadge(c.class_label)}</span>` : ''}`;
    }
    const bigCol = run ? (TB_MD[run.fin] || '') : (win ? TB_WIN : '');
    if (run) {
      return `<div class="tb-aw ic">${tbCourse(run)}<b class="tb-dg sm" style="color:${bigCol}">${big}</b><span class="tb-un">${sub}${thin}</span>${tbWin(run)}</div>`;
    }
    return `<div class="tb-aw ic"><span class="tb-ic" style="color:${col}">${ic}</span>
      <b class="tb-dg sm" style="color:${bigCol}">${big}</b><span class="tb-un">${sub}${thin}</span></div>`;
  }
  // 札の中身を「見出しの数字」と「残り」に分ける（例 13% 2/15走 → 13% ／ 2/15走、枠1 1.13倍 419走 → 1.13倍 ／ 枠1・419走）
  function tbHead(c) {
    const v = String(c.val || '');
    if (!TB_R.includes(c.g)) return { h: '—', r: v || '初めて' };   // 初の札は数字が無いので「—」と理由だけ
    const m = v.match(/\d+(?:\.\d+)?%|\d+\.\d+倍|\d+着|平均[SABCD]/);
    if (!m) return { h: v, r: '' };
    const rest = (v.slice(0, m.index) + ' ' + v.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim();
    return { h: m[0], r: rest.replace(/ /g, '・') };
  }
  // 札の名前を今日の条件で書く（2026-09-29 ユーザー「今回の条件に合わせて記載して」）
  function tbLabel(k, L) {
    const r = site.race || {};
    const sf = String(r.surface || '').startsWith('ダ') ? 'ダート' : '芝';
    const wet = /^(稍|重|不)/.test(String(r.going || ''));
    const nm = ((((L.rankcard || {}).cards || {})['流れ'] || {}).name) || '';
    switch (k) {
      case 'コース': return `${esc(r.track || '')}${sf}<br>${esc(r.distance || '')}m`;
      case '場': return `${esc(r.track || '')}${sf}`;
      case '距離': return `${sf}${esc(r.distance || '')}m<small>全場</small>`;
      case '回り': return `${esc(r.direction || '')}回り<small>${sf}</small>`;
      case '馬場': return wet ? `道悪<small>今日 ${esc(r.going || '')}</small>` : `良<small>今日 ${esc(r.going || '')}</small>`;
      case '内外': return '枠の位置';
      case '頭数': { const c = ((L.rankcard || {}).cards || {})['頭数'] || {}; return `${esc(c.band || '頭数')}<small>${esc(c.range || '')}</small>`; }
      case '枠': return '枠<small>3着以内の割合</small>';
      case '脚質': return '脚質<small>3着以内の割合</small>';
      case '流れ': return nm ? `${esc(nm)}<small>今日の流れ</small>` : '今日の流れ';
      case '前走コース': return '前走の<br>コース組';   // 前走が同じ場・芝ダ・距離だった馬たち（rankcard-4）。「前走も同じコース」だと今日と同じコースの意味に読めた
      default: return esc(k);
    }
  }
  // 段ごとの「％は何の割合か」（2026-09-29 ユーザー「何の％かわかりやすく表示したい」）
  function tbNote(g) {
    const r = site.race || {};
    const sf = String(r.surface || '').startsWith('ダ') ? 'ダート' : '芝';
    const here = `${esc(r.track || '')}${sf}${esc(r.distance || '')}m`;
    return {
      条件: `％＝その条件で<b>好走</b>した割合。好走＝1着か、勝ち馬と${sf === '芝' ? '0.4' : '0.6'}秒差以内`,
      人と血統: `％＝前走が同じコースの馬・その騎手・調教師・父・母父の馬が、<b>${here}で3着以内</b>に来た割合`,
      コースの傾向: `％＝${here}で、その枠・脚質の馬が<b>3着以内</b>に来た割合`,
    }[g] || '';
  }
  const tbMini = (side, steps) => tbScale(side, steps).replace('class="tb-scale"', 'class="tb-scale mini"');
  function tbSheetHtml(g) {
    const L = byNum(S.t.left), R = byNum(S.t.right);
    const keys = (TB_GROUPS.find((x) => x[0] === g) || [])[1] || [];
    const gs = (h) => m225AvgGrade(h, g, keys.map((k) => tbCard(h, k).g));
    const cmp = (a, b) => { const va = tbV(a), vb = tbV(b); const st = va == null || vb == null ? 0 : Math.abs(va - vb); return { steps: st, side: st === 0 ? 0 : va > vb ? -1 : 1 }; };
    const gv = cmp(gs(L), gs(R));
    const GL = tbGold(L).cards, GR = tbGold(R).cards;
    // 前走コース（前走も今日と同じコースだったときだけ付く札）は、2頭とも付いていなければ行ごと出さない
    const rows = keys.filter((k) => !(k === '前走コース' && !TB_R.includes(tbCard(L, k).g) && !TB_R.includes(tbCard(R, k).g))).map((k) => {
      const a = tbCard(L, k), b = tbCard(R, k), x = cmp(a.g, b.g);
      const bd = (h) => { const r = tbRun(h, k); return r && r.band ? ` bd-${r.band}` : ''; };
      return `<div class="tb-ar"><div class="tb-as L${GL[k] ? ' gd' : ''}${bd(L)}">${tbArt(L, k, x.side === -1)}${GL[k] ? tbStar(1, 'in') : ''}</div>
        <div class="tb-am"><i>${tbLabel(k, L)}</i><span>${tbChip(a.g, 'xs')}${tbChip(b.g, 'xs')}</span></div>
        <div class="tb-as R${GR[k] ? ' gd' : ''}${bd(R)}">${tbArt(R, k, x.side === 1)}${GR[k] ? tbStar(1, 'in') : ''}</div></div>`;
    }).join('');
    return `<div class="tb-sheet" role="dialog" aria-label="${g}の中身">
      <div class="tb-sh-h"><b>${g}</b></div>
      <div class="tb-sh-top"><span class="L">${tbChip(gs(L), 'sm')}<b>${esc(L.name)}</b></span>${tbMini(gv.side, gv.steps)}<span class="R"><b>${esc(R.name)}</b>${tbChip(gs(R), 'sm')}</span></div>
      ${tbNote(g) ? `<p class="tb-note">${tbNote(g)}</p>` : ''}
      <div class="tb-sh-rows">${rows}</div></div>`;
  }
  function tbSheet(g) {
    const ap = document.querySelector('.ap.tb');
    if (!ap || !S || !S.t) return;
    TB_SG = g;
    let el = document.querySelector('.tb-sheet-bg');
    if (!el) {
      el = document.createElement('div');
      el.className = 'tb-sheet-bg';
      el.dataset.tbclose = '1';
      ap.appendChild(el);
      // 閉じるボタンは外した。下に払うと閉じる（2026-10-10 ユーザー指示）。背景を押しても閉じる
      swipeToClose(el, '.tb-sheet', () => el.remove());
    } else el.classList.add('still');
    el.innerHTML = tbSheetHtml(g);
  }
  document.addEventListener('click', (e) => {
    if (!S || S.screen !== 'duel') return;
    const cl = e.target.closest && e.target.closest('[data-tbclose]');
    if (cl && (cl.tagName === 'BUTTON' || e.target === cl)) { const bg = document.querySelector('.tb-sheet-bg'); if (bg) bg.remove(); return; }
    const gr = e.target.closest && e.target.closest('.ap.tb [data-tbgrp]');
    if (gr) tbSheet(gr.dataset.tbgrp);
  });

  // ---------- 「この馬を選ぶ」の動き（2026-09-29 ユーザー「選んだら右側の馬は左側に移動する」「Appleのようにセクシーなアニメーション」） ----------
  //   選んだ馬はいつも左へ。次の馬は右から入る（本番の 9/25「選んだ馬はその場に残す」をこの画面では変える）。
  //   動き：①押したボタンが「✓ 選びました」に変わる ②負けた側の列がぼけながら少し縮んで消える（0.26秒）
  //   ③右で選んだときは、選んだ馬の名前とランクがばねの動きで左の列へ滑る（iPhone の画面遷移と同じばね・少しだけ行き過ぎて戻る）
  //   ④描き直したら、次の馬の列が右から、ぼけた状態で上の行から順に入ってくる。天秤は水平から新しい傾きへ静かに現れる
  //   動きを減らす設定の端末では動かさない
  const tbReduce = () => Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function tbCols() {
    const ap = document.querySelector('.ap.tb');
    if (!ap) return null;
    const tops = [...ap.querySelectorAll('.ap-tops > .ap-top')];
    const rows = [...ap.querySelectorAll('.tb-row')];
    return { ap, tops, rows, side: (i) => [tops[i], ...rows.map((r) => r.children[i === 0 ? 0 : 2])], mids: rows.map((r) => r.children[1]) };
  }
  function tbPick(n, btn) {
    pushUndo(`${MARKS3[S.step]}で ${n}番 ${byNum(n).name} を選んだこと`);
    const t = S.t;
    const win = t.left === n ? 0 : 1, lose = 1 - win;
    const reduce = tbReduce();
    const C = tbCols();
    btn.classList.add('done');
    btn.innerHTML = `<span>${esc(byNum(n).name)}</span>✓ 選びました`;
    const other = document.querySelectorAll('.ap.tb .ap-pick .ap-go')[lose];
    if (other) other.classList.add('dim');
    haptic();
    const EASE = 'cubic-bezier(.32,.72,0,1)';
    let moveMs = 0;
    if (!reduce && C) {
      // ② 負けた側
      C.side(lose).forEach((el) => el && el.animate(
        [{ opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' }, { opacity: 0, filter: 'blur(8px)', transform: 'scale(.94)' }],
        { duration: 260, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' }));
      C.mids.forEach((el) => el.animate([{ opacity: 1 }, { opacity: 0.25 }], { duration: 260, easing: 'ease-out', fill: 'forwards' }));
      // ③ 右で選んだときは左へ滑らせる（名前の欄は名前の位置、ランクはランクの位置どうしで距離を測る）
      if (win === 1) {
        const pairs = [[C.tops[1].querySelector('.ap-tn') || C.tops[1], C.tops[0].querySelector('.ap-tn') || C.tops[0], C.tops[1]]]
          .concat(C.rows.map((r) => [r.children[2].querySelector('.tb-g'), r.children[0].querySelector('.tb-g'), r.children[2].querySelector('.tb-g')]));
        pairs.forEach(([from, to, el], k) => {
          if (!from || !to || !el) return;
          const dx = to.getBoundingClientRect().left - from.getBoundingClientRect().left;
          const sp = springFrames((x) => ({ transform: `translateX(${(dx * x).toFixed(2)}px)` }), { response: 0.5, damping: 0.8 });
          el.animate(sp.frames, { duration: sp.dur, delay: 90 + k * 22, easing: 'linear', fill: 'forwards' });
          moveMs = Math.max(moveMs, 90 + k * 22 + sp.dur * 0.72);
        });
      }
    }
    setTimeout(() => {
      // 本番の pickWinner と同じ数え方（答え済みの組は飛ばす）。違うのは、選んだ馬をいつも左に置くところだけ
      if (tAdvance(n, true) || tSkipKnown(true)) { S.busy = false; setWinner(t.champ); return; }
      render();
      S.busy = false;
      if (reduce) return;
      const D = tbCols();
      if (!D) return;
      // ④ 次の馬が右から入る
      D.side(1).forEach((el, k) => el && el.animate(
        [{ opacity: 0, filter: 'blur(8px)', transform: 'translateX(36px)' }, { opacity: 1, filter: 'blur(0px)', transform: 'translateX(0)' }],
        { duration: 620, delay: Math.min(k * 38, 260), easing: EASE, fill: 'backwards' }));
      D.mids.forEach((el, k) => el.animate(
        [{ opacity: 0.25, transform: 'scale(.94)' }, { opacity: 1, transform: 'scale(1)' }],
        { duration: 560, delay: 120 + Math.min(k * 38, 260), easing: EASE, fill: 'backwards' }));
    }, reduce ? 0 : Math.max(300, moveMs));
  }
  // 本番の「選ぶ」の処理（onClick → cmpPick）より先に受ける
  document.addEventListener('click', (e) => {
    const pk = e.target.closest && e.target.closest('.ap.tb [data-pick]');
    if (!pk || !S || S.screen !== 'duel') return;
    e.stopPropagation();
    e.preventDefault();
    if (S.busy) return;
    S.busy = true;
    tbPick(Number(pk.dataset.pick), pk);
  }, true);

  function vCompare() {
    const t = S.t;
    const mk = MARKS3[S.step];
    const L = byNum(t.left), R = byNum(t.right);
    const HS = [L, R];
    const gold = goldLoad();
    const A0 = aptData(L);
    // 金の見せ方は G1：絞り込みで付けた金を、表の同じ項目に金の枠で出す（2026-09-25 ユーザー決定。
    //   この画面で押して付ける G2・両方の G3 は選ばなかった）
    const pick = (g) => g.page !== 'cmp';
    CUR = { hs: HS, fr: {} };
    const rest = {};
    HS.forEach((h) => {
      CUR.fr[h.number] = new Set();
      rest[h.number] = [];
      (gold[h.number] || []).filter(pick).forEach((g) => {
        const k = goldKey(g, A0.flowLab, A0.here, A0.all);
        if (k) CUR.fr[h.number].add(k); else rest[h.number].push(g);
      });
    });
    const car = (h) => {
      const all = (h.past_runs || []).concat(h.career_runs || []);
      return all.length ? all.reduce((c, r) => { const f = parseInt(r.finish, 10); c[(f >= 1 && f <= 3) ? f - 1 : 3] += 1; return c; }, [0, 0, 0, 0]) : null;
    };
    // ---- 上の2列（Apple の機種の欄） ----
    const top = HS.map((h, i) => `<div class="ap-top" data-side="${h.number}">
        <div class="ap-tn" data-hist="${h.number}">${umaBox(h.number, h.gate)}<b>${esc(h.name)}</b><i class="ap-chev">›</i></div>
        <div class="ap-ts">${esc(h.sex_age || '')}・${esc(String(h.weight_carried ?? '').replace(/\.0$/, ''))}kg・${esc(h.jockey || '')}</div>
        ${apGeki(h)}
      </div>`).join('');
    // ---- あなたが良いと思った所（絞り込みの金） ----
    const cnt = HS.map((h) => CUR.fr[h.number].size + rest[h.number].length);
    const gCap = '絞り込みで金の枠を付けた所。下の表の中にも金の枠で出す';
    const gRows = [cmpRow(cnt.map((c) => bigNum(c, 'つ')), { hero: true, ic: 'gold', cap: gCap })];
    const gl = HS.map((h) => rest[h.number]);
    if (gl[0].length || gl[1].length) gRows.push('<div class="ap-rh">この画面に出ていない所</div>');
    for (let i = 0; i < Math.max(gl[0].length, gl[1].length); i += 1) {
      gRows.push(cmpRow(gl.map((g) => (g[i] ? `<span class="ap-gd"><i>${esc(g[i].label)}</i>${g[i].head ? `<small>${esc(g[i].head)}</small>` : ''}<span>${esc(g[i].text)}</span></span>` : null))));
    }
    const gSec = cmpSec('あなたが良いと思った所', gRows).replace('<section class="ap-sec">', '<section class="ap-sec ap-gsec">');
    // ---- 概要 ----
    const cars = HS.map(car);
    // 2026-09-25 ユーザー指示で「単勝オッズ」「通算（1着-2着-3着-着外）」の説明と、通算の3着内の割合の行を外した
    const over = cmpSec('概要', [
      cmpRow(HS.map((h) => (h.odds != null ? bigNum(h.odds.toFixed(1), '倍') : null)), { hero: true, ic: 'odds', k: 'odds' }),
      cmpRow(HS.map((h) => (h.popularity != null ? midNum(h.popularity, '番人気') : null)), { ic: 'pop', k: 'pop' }),
      cmpRow(cars.map((c) => (c ? `<span class="ap-rec">${rec(c)}</span>` : null)), { ic: 'rec', k: 'car' }),
    ]);
    // ---- コース適性 ----
    const A = HS.map(aptData);
    // コース適性は、基本のページの輪と同じ「好走」で数える（course_record.apt。2026-09-25：3着内で数えていたら、
    //   同じ馬で輪は「0%・0/1走」、この画面は「100%・1/1走」と食い違った＝サムシングニューの中山ダ1800m 2着）
    const AP = HS.map((h) => (h.course_record || {}).apt || {});
    const gp = (o) => (o && o.n ? { p: Math.round((o.good / o.n) * 100), top: o.good, n: o.n } : null);
    const tdy = (arr) => (arr || []).find((x) => x.today) || null;
    const here = AP.map((a) => gp(a.course));
    const trk = AP.map((a) => gp(a.track));
    const dst = AP.map((a) => gp(tdy(a.dist)));
    const trn = AP.map((a) => tdy(a.turn));
    const race0 = site.race || {};
    const trkLab = `${race0.track || ''}${SURF_LAB(race0.surface)}`;
    // 3行の絵は先頭の行だけ（下の2行は絵なし・Apple と同じ）に決定（2026-09-25 ユーザー。3行とも同じ絵・3行を別々の絵は選ばなかった）
    const sameIc = null;
    const gCnt = (x, lab) => `${lab}の好走${x ? `・${x.top}/${x.n}走` : '・走っていない'}`;
    const course = cmpSec('コース適性', [
      cmpRow(here.map((x) => (x ? bigNum(x.p, '%') : null)), { hero: true, ic: 'course', k: 'here', cap: here.map((x) => gCnt(x, esc(A[0].here))) }),
      cmpRow(trk.map((x) => (x ? midNum(x.p, '%', `${x.top}/${x.n}走`) : null)), { ic: sameIc, cap: `${esc(trkLab)}の好走`, k: 'track' }),
      cmpRow(dst.map((x) => (x ? midNum(x.p, '%', `${x.top}/${x.n}走`) : null)), { ic: sameIc, cap: `${esc(A[0].all)}の好走`, k: 'all' }),
      cmpRow(trn.map((t) => (t && t.n ? midNum(Math.round((t.good / t.n) * 100), '%', `${t.good}/${t.n}走`) : null)), { ic: String((trn[0] || {}).label || '').startsWith('左') ? 'c_turnL' : 'c_turn', cap: trn.map((t) => `${esc((t && t.label) || '今日の回り')}の好走`), k: 'turn' }),
    ], `好走＝1着か、勝ち馬と${SURF_LAB(race0.surface) === '芝' ? '0.4' : '0.6'}秒差以内`);   // 2026-09-25 ユーザー「もっと短く」
    // ---- 今日の流れ ----
    const rts = A.map((a) => a.rt);
    const flow = cmpSec('今日の流れ', [
      cmpRow(rts.map((r) => (r && r.n ? bigNum(Math.round(r.top3_pct), '%') : null)), { hero: true, ic: 'flow', k: 'flow', cap: rts.map((r) => `${esc(A[0].flowLab)}での3着内${r && r.n ? `・${r.top3}/${r.n}走` : '・走っていない'}`) }),
      // 評価の横にその脚質の3着内率も出す（2026-09-25 ユーザー「ここランクだけじゃなくて、％も出したい」）
      cmpRow(A.map((a) => `<span class="ap-bn"><b class="ap-mid ap-jp">${esc(a.style)}</b>${tkG(a.styleG)}`
        + `${a.styleP != null ? `<b class="ap-mid ap-pc">${Math.round(a.styleP)}</b><small class="ap-u2">%</small>` : ''}</span>`),
        { ic: 'style', cap: '脚質と今日の評価・このコースでその脚質の3着内率', k: 'style' }),
      cmpRow(A.map((a) => `<span class="ap-bn"><b class="ap-mid">${a.gate}</b><small class="ap-u2">枠</small>${tkG(a.gateG)}</span>`), { ic: 'gate', cap: '枠と今日の評価', k: 'gate' }),
      cmpRow(A.map((a) => {
        const on = Object.keys(a.hitLab).filter((k) => a.lit[k]).map((k) => `<b>${a.hitLab[k]}</b>`);
        return on.length ? `<span class="ap-chips">${on.join('')}</span>` : null;
      }), { ic: 'hit', cap: '今回と同じ条件で好走したもの', k: 'hit' }),
    ]);
    // ---- 騎手・血統（このコースでの3着内の割合） ----
    let blood = '';
    if (site.course_entities) {
      // 前走コースの行は data/courses/{course_id}.json を読んでから出す。本番はコースのページを開いた時だけ読むので、
      //   ここでも読み、読み終えたら描き直す（2026-09-25：読まないまま「このコースで0走」と出ていた）
      if (e5Course == null) {
        e5Load();
        clearInterval(cmpWait);
        cmpWait = setInterval(() => {
          if (e5Course == null) return;
          clearInterval(cmpWait);
          if (!S || S.screen !== 'duel') return;
          const b0 = document.getElementById('ap-body');
          const y = b0 ? b0.scrollTop : 0;
          render();
          const b1 = document.getElementById('ap-body');
          if (b1) b1.scrollTop = y;
        }, 150);
      }
      const E = HS.map(e5Rows);
      blood = cmpSec('騎手・血統', E[0].map((r0, k) => {
        const rr = [r0, E[1][k]];
        // 2026-09-25 ユーザー「騎手・血統部分も上位の数字は金銀銅にして」。順位はこのレースの出走馬の中で（本番のコースのページと同じ）
        const md = (r) => (r.rank >= 1 && r.rank <= 3 ? ` md${r.rank}` : '');
        return cmpRow(rr.map((r) => `<span class="ap-e5">${e5Name(r)}${r.v
          ? `<span class="ap-bn${md(r)}">${r.rank && r.rank <= 3 ? `<span class="ap-cup">${e5Cup(r.rank, 20)}</span>` : ''}<b class="ap-mid">${r.v[3].toFixed(1)}</b><small class="ap-u2">%</small><small class="ap-sub2">${r.v[0]}走${r.rank ? `・${r.rank}位/${r.of}頭` : r.thin ? '・走数少' : ''}</small></span>`
          : `<span class="ap-dash">${r.wait ? '読み込み中' : r.dim === 'prev' && !r.key ? '前走なし' : 'このコースで0走'}</span>`}</span>`), { ic: r0.dim, cap: `${E5_SHORT[r0.dim]}・このコースの3着内`, k: `e5-${r0.dim}` });
      }));
    }
    // ---- 直近5走 ----
    const runs = HS.map((h) => (h.past_runs || []).slice(0, 5));
    const rRows = [];
    for (let i = 0; i < 5; i += 1) {
      if (!runs[0][i] && !runs[1][i]) break;
      rRows.push(`<div class="ap-rh">${RUN_LABEL[i]}</div>`);
      rRows.push(cmpRow(HS.map((h, s) => (runs[s][i] ? cmpRun(h, runs[s][i], i) : null)), { k: `run${i}` }));
    }
    const recent = cmpSec('直近5走', rRows);
    return `<div class="ap">
        <div class="ap-bar"><div><small>3 / 3　印を決める</small><b>${mk} を決めよう</b></div>${undoBtn()}<span class="ap-left">あと${t.total - t.done}回</span></div>
        <div class="ap-body" id="ap-body">
          <div class="ap-tops">${top}</div>
          <div class="ap-stk">${HS.map((h) => `<div data-hist="${h.number}">${umaBox(h.number, h.gate, 'sm')}<b>${esc(h.name)}</b><i class="ap-chev">›</i></div>`).join('')}</div>
          ${gSec}${over}${course}${flow}${blood}${recent}
        </div>
        <div class="ap-pick">${HS.map((h) => `<button type="button" class="ap-go" data-pick="${h.number}"><span>${esc(h.name)}</span>この馬を選ぶ</button>`).join('')}</div>
      </div>`;
  }
  // 勝ち馬の行：名前が「…」で切れなくなるまで、その行の字を0.5pxずつ小さくする（下限8.5px）。
  //   字数だけで決めると、iPhone の幅で4頭が切れた（2026-09-25・390px で確認）
  function fitWin() {
    document.querySelectorAll('.ap-r5').forEach((r) => {
      const wn = r.querySelector('.ap-wn');
      if (!wn) return;
      r.classList.remove('nolab');   // 「勝ち」を出した状態で測り直す（外したまま測ると、入ったと見なして戻してしまう）
      let f = parseFloat(r.style.fontSize) || 11.5;
      while (wn.scrollWidth > wn.clientWidth && f > 8.5) { f -= 0.5; r.style.fontSize = `${f}px`; }
      // それでも切れるときは「勝ち」「2着」の文字を外して、名前を優先する（例：ビービークローサー＋最高成績）
      if (wn.scrollWidth > wn.clientWidth) r.classList.add('nolab');
    });
    // 印を決める画面の上の馬名：1行に入るまで0.5pxずつ小さくする（下限11px）。
    //   2026-10-13 ユーザー「サンライズケヴィン」が「ン」だけ2行目に割れた（iPhone の幅・17px）。毎回もとの大きさから測り直す
    document.querySelectorAll('.ap-tn b').forEach((b) => {
      b.style.fontSize = '';
      let f = parseFloat(getComputedStyle(b).fontSize) || 17;
      while (b.scrollWidth > b.clientWidth && f > 11) { f -= 0.5; b.style.fontSize = `${f}px`; }
    });
  }
  //   描画の合図（requestAnimationFrame）は画面が裏にあると止まるので、短い待ち時間でまとめて動かす
  let fitT = null;
  const fitSoon = () => { clearTimeout(fitT); fitT = setTimeout(fitWin, 60); };
  new MutationObserver(() => { if (document.querySelector('.ap-r5, .ap-tn')) fitSoon(); })
    .observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('resize', fitSoon);
  // 上の2列が画面から出たら、2頭の名前の帯を上に出す（Apple の比較ページと同じ）
  document.addEventListener('scroll', (e) => {
    const b = e.target;
    if (!b || b.id !== 'ap-body') return;
    const tops = b.querySelector('.ap-tops');
    b.classList.toggle('stuck', Boolean(tops) && b.scrollTop > tops.offsetTop + tops.offsetHeight - 8);
  }, true);

  // ---------- 馬名・直近5走の札を押したら、その馬の「1頭だけ見る」画面を開く ----------
  //   2026-09-25 ユーザー「馬名を押したら詳細が確認できるように」→ 同日「ここら辺の仕様も全て他と同じにして」。
  //   前は上に札（基本・コース…）とボタン（前のページ／次のページ）を並べた専用の詳細画面を重ねていた。
  //   今は出馬表で馬名を押したときと同じ「1頭だけ見る」画面（上の点々・見出しの横の閉じる・端を押す／横に払うとめくる）を、
  //   同じ処理（S.view）で出す。比べる画面は外して取っておき、閉じたら元の位置のまま戻す
  //   2026-10-07 から、絞り込み（ランクの1ページ）の馬名からも開く。こちらは部品を取っておかず、閉じたら同じ馬の札を描き直す
  let DV = null;   // 開いている間だけ：開く前の画面の状態（S・Q）・比べる画面の部品・スクロールの位置
  function openDetail(h, first = 0) {
    const col = document.getElementById('yf-col');
    const apEl = col && col.querySelector('.ap');
    if (!col || !h || DV) return;
    if (S.screen === 'duel' && !apEl) return;
    const body = document.getElementById('ap-body');
    DV = { S, Q, node: apEl, y: body ? body.scrollTop : 0 };
    if (apEl) apEl.remove();
    Q = [h];
    S = { screen: 'view', idx: 0, page: first, my: {}, step: 0, t: null, busy: false, view: true };
    go('view');
  }
  function closeDetail() {
    const col = document.getElementById('yf-col');
    S = DV.S;
    Q = DV.Q;
    if (!DV.node) { DV = null; go(S.screen); return; }   // 絞り込みから開いたとき：同じ馬の札を描き直す
    col.innerHTML = '';
    col.appendChild(DV.node);
    const b = document.getElementById('ap-body');
    if (b) { b.scrollTop = DV.y; b.dispatchEvent(new Event('scroll')); }
    DV = null;
  }
  document.addEventListener('click', (e) => {
    if (DV || !S || S.screen !== 'duel') return;
    // 比べる画面の馬名 → その馬の基本のページから
    const nm = e.target.closest && e.target.closest('.ap [data-hist]');
    if (nm) { e.stopPropagation(); e.preventDefault(); openDetail(byNum(Number(nm.dataset.hist))); return; }
    // 直近5走の札 → その馬の、その走のページ（前走〜5走前）から
    const rn = e.target.closest && e.target.closest('.ap .ap-run[data-run]');
    if (rn) {
      e.stopPropagation(); e.preventDefault();
      const [n, i] = rn.dataset.run.split(':').map(Number);
      const h = byNum(n);
      const at = pagesOf(h).findIndex((pg) => pg.k === 'run' && pg.i === i);
      openDetail(h, at >= 0 ? at : 0);
    }
  }, true);
  // 札はキーボードの Enter でも開く
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || DV) return;
    const rn = e.target.closest && e.target.closest('.ap .ap-run[data-run]');
    if (rn) rn.click();
  });

  function vMarked() {
    const mk = MARKS3[S.step];
    const h = byNum(S.lastWinner);
    const nx = nextStep(S.step + 1);
    const more = nx < MARKS3.length && pool().length > 0;
    return `<div class="yk">${head('3 / 3　印を決める', `${mk} が決まりました`, 100)}
      <div class="yf-mid">
        <div class="yf-big ${KCLS[mk]}">${mk}</div>
        <div class="who">${umaBox(h.number, h.gate)}${esc(h.name)}</div>
        <div class="s">${esc(h.jockey)}／${h.odds != null ? h.odds.toFixed(1) : '—'}倍 ${esc(h.popularity ?? '—')}人気</div>
      </div>
      <div class="yf-foot">
        ${more ? `<button type="button" class="yf-btn" data-act="next">次の印へ（${MARKS3[nx]}）</button>` : ''}
        <button type="button" class="yf-btn ${more ? 'sub' : ''}" data-act="done">ここで終える</button>
      </div></div>`;
  }

  // ---------- 消し馬 ----------
  function turn(d) {
    const n = pagesOf(Q[S.idx]).length;
    const p = S.page + d;
    if (p < 0 || p >= n) {
      // 端のページでさらに押したときは、札を小さく揺らして「これ以上ない」を伝える（iPhoneの端で跳ね返る動きに寄せる）
      const c = document.getElementById('yf-card');
      if (c) { c.classList.remove('nudge-l', 'nudge-r'); void c.offsetWidth; c.classList.add(d > 0 ? 'nudge-r' : 'nudge-l'); }
      return;
    }
    goPage(p, d);
  }

  // ---------- Apple らしい動き（2026-09-17 ユーザー「もっと心地よいスワイプやタップ。Apple感がほしい」） ----------
  //   ・ページ送り：前のページが少し左へ下がり、次のページが右から滑り込む（iPhoneの画面遷移と同じ曲線）
  //   ・払う：指の位置を中心に傾く。払う量に合わせて✓／消の印が大きくなり、後ろの札がせり上がる
  //   ・離す：速さを引き継いで飛んでいく。足りなければバネのように少し行き過ぎて戻る
  //   ・しきい値を越えた瞬間と、決まった瞬間に、iPhone の軽い振動（iOS 18 の Safari の切り替えスイッチを使う。実機未確認）
  //   ・下に払う：札が下がり、確認は画面の下から出る iPhone の選択シートに
  const EASE_IOS = 'cubic-bezier(.32,.72,0,1)';
  // 後ろの札が休んでいる位置（少し下・少し小さい）。CSS の .yf-card.back と同じ値
  const BACK_Y = 12, BACK_S = 0.955;
  const backTf = (y, sc) => `translateY(${y.toFixed(2)}px) scale(${sc.toFixed(4)})`;
  // iPhone と同じ「ばね」の動き（UIKit の spring：response＝揺れの周期、damping＝減衰の強さ）。
  //   CSS の決まった曲線ではなく、ばねの式から途中の形を細かく作って Web Animations で動かす
  function springFrames(fn, { response = 0.42, damping = 0.86, v0 = 0 } = {}) {
    const w = (2 * Math.PI) / response;
    const zw = damping * w;
    const wd = w * Math.sqrt(1 - damping * damping);
    const dur = Math.min(1.2, (response * 4) / (damping * 2 * Math.PI) * 1.9);
    const N = 48;
    const frames = [];
    for (let i = 0; i <= N; i += 1) {
      const t = (dur * i) / N;
      // 0→1 へ向かう変位（初速 v0 は 1秒あたりの進み）
      const e = Math.exp(-zw * t);
      const x = 1 - e * (Math.cos(wd * t) + ((zw - v0) / wd) * Math.sin(wd * t));
      frames.push({ ...fn(i === N ? 1 : x), offset: i / N });
    }
    return { frames, dur: dur * 1000 };
  }
  function springTo(el, fn, opts, done) {
    const { frames, dur } = springFrames(fn, opts);
    const a = el.animate(frames, { duration: dur, easing: 'linear', fill: 'forwards' });
    a.onfinish = () => { if (done) done(); a.cancel(); };
    return a;
  }
  function haptic() {
    const i = document.getElementById('yf-hap');
    if (i && i.parentElement) { try { i.parentElement.click(); } catch (_) { /* 振動できない端末では何もしない */ } }
  }
  // 最後にページを送った時刻。送った直後の押し直しを、行の押し間違いとして扱わないために使う
  let lastTurnAt = 0;
  const TURN_GUARD_MS = 700;
  function goPage(p, d) {
    lastTurnAt = performance.now();
    const oldEl = document.getElementById('yf-page');
    const snap = oldEl ? oldEl.cloneNode(true) : null;
    const box = oldEl ? { top: oldEl.offsetTop, height: oldEl.offsetHeight, scroll: oldEl.scrollTop } : null;
    S.page = p;
    render();
    const card = document.getElementById('yf-card');
    const nu = document.getElementById('yf-page');
    if (!card || !nu || !snap) return;
    snap.removeAttribute('id');
    snap.classList.add('yf-old', d > 0 ? 'out-l' : 'out-r');
    snap.style.top = `${box.top}px`; snap.style.height = `${box.height}px`;
    card.appendChild(snap);
    snap.scrollTop = box.scroll;
    nu.classList.add(d > 0 ? 'in-r' : 'in-l');
    setTimeout(() => { snap.remove(); nu.classList.remove('in-r', 'in-l'); }, 420);
  }
  function decideApple(mark, vx, vy, rot, dy) {
    const card = document.getElementById('yf-card');
    if (!card || card.dataset.gone) return;
    card.dataset.gone = '1';
    const back = document.getElementById('yf-back');
    const dir = mark === '✓' ? 1 : -1;
    const w = window.innerWidth;
    const speed = Math.max(Math.abs(vx), 1.2);                 // 画面の点／ミリ秒
    const t = Math.max(0.16, Math.min(0.32, (w * 0.9) / speed / 1000));
    // 払った札は「抜け殻」にして飛ばす。指はもう次の札をつかめる（速く続けて払っても待たされない）
    card.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
    card.removeAttribute('id');
    card.style.pointerEvents = 'none';
    card.classList.remove('spring', 'press');
    card.style.transition = `transform ${t}s cubic-bezier(.2,.6,.35,1), opacity ${t}s linear`;
    card.style.transform = `translate(${dir * w * 1.25}px, ${dy + vy * t * 1000}px) rotate(${rot * 2.2}deg)`;
    card.style.opacity = '.4';
    setTimeout(() => card.remove(), t * 1000 + 30);
    haptic();
    pushUndo(`${Q[S.idx].number}番 ${Q[S.idx].name} を${mark === '✓' ? '残した' : '消した'}こと`);
    S.my[Q[S.idx].number] = mark;
    persist();   // 1頭払うごとに保存（途中でやめても次はこの馬の続きから）
    S.idx += 1; S.page = 0;
    if (S.idx >= Q.length || !back) { setTimeout(() => go('ask'), t * 1000); return; }
    // 後ろの札は、払った札が抜けるのと同時に、ばねの動きで前へせり上がる。
    //   せり上がる札をそのまま「前の札」にする（作り直さないので、動きの途中で絵が替わらない）
    const p0 = Number(back.dataset.p || 0);
    back.getAnimations().forEach((a) => a.cancel());
    back.style.transition = 'none';
    back.style.transform = '';
    back.style.transformOrigin = '50% 100%';
    const v = Math.min(3, Math.abs(vx) * 2.2);          // 払った勢いを、せり上がりの初速に少し分ける
    springTo(back, (x) => {
      const q = p0 + (1 - p0) * x;
      return { transform: backTf(BACK_Y * (1 - q), BACK_S + (1 - BACK_S) * q) };
    }, { response: 0.5, damping: 0.8, v0: v }, () => { back.style.transformOrigin = ''; });
    const sh = back.querySelector('.yf-shade');
    if (sh) {
      const o0 = Number(getComputedStyle(sh).opacity);
      sh.style.transition = 'none';
      sh.animate([{ opacity: o0 }, { opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' }).onfinish = () => sh.remove();
    }
    promoteBack(back);
  }
  // 後ろの札を、その場で前の札に変える（中身・位置・動きはそのまま）
  function promoteBack(el) {
    el.id = 'yf-card';
    el.classList.remove('back', 'ready', 'pre', 'arrive');
    el.removeAttribute('aria-hidden');
    delete el.dataset.n;
    delete el.dataset.p;
    const pg = el.querySelector('.yf-page');
    if (pg) pg.id = 'yf-page';
    el.insertAdjacentHTML('afterbegin', '<div class="yf-tint" id="yf-tint"></div><div class="yf-stamp ok" id="yf-ok"><i>✓</i>残す</div><div class="yf-stamp ng" id="yf-ng"><i>✕</i>消す</div>' + gkTag());
    if (pagesOf(Q[S.idx]).length > 1) el.insertAdjacentHTML('beforeend', '<span class="yf-edge r">›</span>');
    // 飛んでいく抜け殻より手前に来ないよう、前の札は抜け殻の直前に置く（重なり順）
    const ghost = el.parentElement.querySelector('.yf-card[data-gone]');
    if (ghost) el.parentElement.insertBefore(el, ghost);
    bindCard();
    S.promote = true;
    fillBack();
  }
  // 1頭だけ見る画面を、開いた元の行へ縮めて戻す（2026-10-10 ユーザー「Bで本番に入れて」・mockup-285 の B）。
  //   札は縦横同じ倍率のまま行の幅まで縮め、見える高さだけを行の高さまで閉じていく（札の入れ物 .yf-deck を窓にして
  //   切り抜く）。中身は潰れずに見えたまま行へ重なり、最後に行へ溶ける。札の上の段（馬番・馬名）が行の位置に来る。
  //   動かすのは位置・倍率・透明度だけ（描き直しの要らない動き）。札を別の場所へ移したり毎コマ切り抜き直したりすると
  //   iPhone でカクついた（同日ユーザー「少しカクツクし重さを感じる」）。白い幕で隠して潰す形は「もっとセクシーに」で外した。
  //   指を離した速さをバネの初速に引き継ぐ（行が上なら、少し下へ流れてから戻る）。
  //   行が画面の外・見つからないときは、その場で縮めて薄くする
  function zoomBack(card, vy) {
    if (!root || root.classList.contains('yf-zoom')) return;
    const num = Q[0] && Q[0].number;
    let src = viewSrc && viewSrc.isConnected ? viewSrc : null;
    if (!src && num != null) src = document.querySelector(`.race20 .mm-row [data-pop="${num}"]`);
    const row = src ? (src.closest('.mm-row, .acard') || src) : null;
    const deck = card.parentElement;
    const vis = card.getBoundingClientRect();
    // 指で動かした分を外した札の位置（描き直しは起きない。同じコマで次の形を入れる）
    card.classList.remove('spring', 'press');
    card.style.transition = 'none';
    const keep = card.style.transform;
    card.style.transform = 'none';
    const L = card.getBoundingClientRect();
    const D = deck.getBoundingClientRect();
    card.style.transform = keep;
    // 後ろのページは open() で開く前の高さにずらしてあるので、行の位置はそのまま使える
    let rr = row ? row.getBoundingClientRect() : null;
    if (rr && (rr.bottom < 0 || rr.top > window.innerHeight || rr.width < 10)) rr = null;
    const bd = document.createElement('div');
    bd.className = 'yf-zoom-bd';
    root.insertBefore(bd, root.firstChild);
    root.style.pointerEvents = 'none';
    root.classList.add('yf-zoom');
    const u0 = vis.width / L.width;
    // 窓（見える範囲）の左上・幅・高さと、札の倍率。窓の左上に札の左上を合わせる
    const from = { x: vis.left, y: vis.top, u: u0, h: vis.height };
    const to = rr
      ? { x: rr.left, y: rr.top, u: rr.width / L.width, h: rr.height }
      : { x: vis.left + vis.width * 0.075, y: vis.top + 60, u: u0 * 0.85, h: vis.height * 0.85 };
    const ox = L.left - D.left, oy = L.top - D.top;   // 入れ物の中での札の位置（ふつうは0）
    if (rr) {
      deck.style.overflow = 'hidden';
      deck.style.transformOrigin = '0 0';
      deck.style.willChange = 'transform';
    }
    card.style.transformOrigin = '0 0';
    const ease = (x) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
    const paint = (t) => {
      const x = from.x + (to.x - from.x) * t, y = from.y + (to.y - from.y) * t;
      const u = Math.max(0.05, from.u + (to.u - from.u) * t);
      // 高さは少しだけ先に閉じる（札が行へ吸い込まれて見えるように）
      const th = Math.min(1.08, t < 1 ? 1 - Math.pow(1 - Math.max(0, t), 1.35) : t);
      const h = Math.max(4, from.h + (to.h - from.h) * th);
      if (rr) {
        const sy = h / D.height;
        deck.style.transform = `translate3d(${(x - D.left - ox * u).toFixed(2)}px, ${(y - D.top - oy * sy).toFixed(2)}px, 0) scale(${u.toFixed(5)}, ${sy.toFixed(5)})`;
        card.style.transform = `scale(1, ${(u / sy).toFixed(5)})`;
        // 最後の半分で行へ溶ける
        card.style.opacity = (1 - ease((t - 0.5) / 0.5)).toFixed(3);
      } else {
        card.style.transform = `translate3d(${(x - L.left).toFixed(2)}px, ${(y - L.top).toFixed(2)}px, 0) scale(${u.toFixed(5)})`;
        card.style.opacity = Math.max(0, 1 - t).toFixed(3);
      }
      bd.style.opacity = (1 - ease(t * 1.15)).toFixed(3);
    };
    // 下向きの速さ（点／ミリ秒）を、形の進み具合の初速（1／秒）に直す。行が上なら逆向きの初速になる
    const dist = Math.max(60, Math.abs(to.y - from.y));
    const dir = to.y >= from.y ? 1 : -1;
    const v0 = Math.max(-5, Math.min(8, (Math.max(0, vy) * 1000 * dir) / dist));
    // バネ（SwiftUI と同じ指定で response 0.42秒・dampingFraction 0.88。ほんの少しだけ弾む）
    const k = Math.pow(2 * Math.PI / 0.42, 2), c = 4 * Math.PI * 0.88 / 0.42;
    let t = 0, v = v0, last = performance.now();
    const step = (now) => {
      const dt = Math.min(0.034, (now - last) / 1000); last = now;
      for (let i = 0; i < 8; i++) { const acc = -k * (t - 1) - c * v; v += acc * dt / 8; t += v * dt / 8; }
      paint(t);
      // 札は t=1 で消えきるので、そこに届いたらすぐ終える（弾みの残りは見えない。待つと行の光りが遅れて見えた）
      if (t >= 0.985 || (Math.abs(1 - t) < 0.002 && Math.abs(v) < 0.05)) {
        paint(1);
        close(false);
        // 戻った行をうっすら光らせて、どの馬だったかを見せる
        if (rr && row && row.animate) {
          row.animate([{ backgroundColor: 'rgba(11,61,110,.08)' }, { backgroundColor: 'rgba(11,61,110,0)' }],
            { duration: 700, easing: 'cubic-bezier(.25,.1,.25,1)' });
        }
        return;
      }
      requestAnimationFrame(step);
    };
    paint(0);
    requestAnimationFrame(step);
  }

  function quitSheet(onCancel) {
    const root = document.querySelector('.yf');
    if (!root || root.querySelector('.yf-sheet-bg')) return;
    const bg = document.createElement('div');
    bg.className = 'yf-sheet-bg';
    // 1頭だけ見るとき（S.view）は「閉じますか？」。残す・消すは無いので説明の行は出さない（2026-10-09）
    bg.innerHTML = S.view
      ? `<div class="yf-sheet"><div class="grp"><div class="t only">閉じますか？</div>
      <button type="button" data-q="quit">閉じる</button></div>
      <button type="button" class="cancel" data-q="keep">キャンセル</button></div>`
      : `<div class="yf-sheet"><div class="grp"><div class="t">予想をやめますか？</div><div class="s">${S.screen === 'duel' || S.screen === 'marked'
        ? '決まった印は残ります（比べている途中の分は消えます）' : S.screen === 'keshi' ? 'この画面で押した消は付きません'
          : S.screen === 'kask' ? '付けた消は残ります' : 'ここまでの「残す」「消す」は残ります。次は続きから'}</div>
      <button type="button" class="danger" data-q="quit">やめる</button></div>
      <button type="button" class="cancel" data-q="keep">続ける</button></div>`;
    root.appendChild(bg);
    haptic();
    const shut = (fn) => { bg.classList.add('out'); setTimeout(() => { bg.remove(); if (fn) fn(); }, 260); };
    bg.addEventListener('click', (e) => {
      const q = e.target.closest('[data-q]');
      if (q && q.dataset.q === 'quit') { shut(() => close(false)); return; }
      if (q || e.target === bg) shut(onCancel);
    });
  }

  // 払う・端を押す。しきい値（100px・速さ0.6）は仮の値で、実機で決める（仕様書「未確定」）
  function bindCard() {
    const card = document.getElementById('yf-card');
    const backEl = () => document.getElementById('yf-back');
    const ok = document.getElementById('yf-ok');
    const ng = document.getElementById('yf-ng');
    const gk = document.getElementById('yf-gk');
    const pageEl = document.getElementById('yf-page');
    const deck = card.parentElement;
    const TH = 100;
    let sx = 0, sy = 0, st = 0, dx = 0, dy = 0, g = 1, drag = false, vdrag = false, down = false, vscroll = false, top0 = 0, over = false;
    let udrag = false;   // 上に払っている（自分の激アツ）
    // 上に払えるのは、絞り込みのランクの1ページ（判子の置き場がある時）だけ
    const gekiPage = () => !S.view && Boolean(document.querySelector('#yf-page .m225-geki'));
    let liftR = 0;       // 上に払っている間に札を上げている量（px）
    // 金の印（持ち手つきの判子）。札の外（.yf の直下）に1つだけ置き、置き場の真上に合わせる
    const sealEl = () => {
      const yf = document.querySelector('.yf');
      if (!yf) return null;
      let s = yf.querySelector('.yf-seal');
      if (!s) {
        yf.insertAdjacentHTML('beforeend', '<div class="yf-seal" aria-hidden="true"><i class="hand"></i><i class="neck"></i><i class="base"></i><i class="face"></i></div>');
        s = yf.querySelector('.yf-seal');
      }
      return s;
    };
    const slotRect = () => { const m = document.querySelector('#yf-page .m225-geki'); return m ? m.getBoundingClientRect() : null; };
    // 印は置き場の真上で待つ。札が上がるほど、すき間が 26px→4px に縮み、越えたら光る
    const sealAt = (p) => {
      const s = sealEl(), m = slotRect();
      if (!s || !m) return;
      s.classList.remove('hit');
      s.style.transition = 'none';
      s.style.left = `${(m.left + m.width / 2).toFixed(1)}px`;
      s.style.top = `${(m.top - (4 + 22 * (1 - p))).toFixed(1)}px`;
      s.style.opacity = Math.min(1, p * 1.5).toFixed(3);
      s.style.transform = `scale(${(0.85 + 0.15 * p).toFixed(3)})`;
      s.classList.toggle('glow', p >= 1);
    };
    const sealHide = (delay = 0) => {
      const s = document.querySelector('.yf .yf-seal');
      if (!s) return;
      s.style.transition = `opacity .3s ease ${delay}s, transform .3s ease ${delay}s`;
      s.style.opacity = '0';
      s.style.transform = 'translateY(-16px) scale(.9)';
      s.classList.remove('glow');
    };
    // 離した時：札を印まで跳ね上げて押し付け、判子を付け外しして、弾んで戻す
    const gekiPress = () => {
      const s = sealEl(), m = slotRect();
      const n = Q[S.idx].number;
      if (gk) { gk.style.transition = 'opacity .2s'; gk.style.opacity = 0; }
      if (!s || !m) { springHome(); gekiToggle(n); return; }
      const gap = Math.max(0, m.top - parseFloat(s.style.top));
      card.style.transition = 'transform .16s cubic-bezier(.5,0,1,.6)';
      card.style.transform = `translateY(${(-(liftR + gap)).toFixed(1)}px)${base}`;
      setTimeout(() => {
        s.classList.remove('hit'); void s.offsetWidth; s.classList.add('hit');
        gekiToggle(n);
        setTimeout(() => {
          sealHide(0.15);
          if (down) return;   // もう次の操作でつかんでいる
          springHome();
          card.style.transition = 'transform .62s cubic-bezier(.25,1.45,.45,1)';
          setTimeout(() => { if (!down) card.style.transition = ''; }, 650);
        }, 90);
      }, 160);
    };
    let hist = [];
    let base = '';
    // 長押しの金（2026-09-28）。hold＝構えている部品と2つのタイマー。stamped＝押し終えた（離しても何もしない）
    let hold = null, stamped = false;
    const holdStop = () => {
      if (!hold) return;
      clearTimeout(hold.t1); clearTimeout(hold.t2);
      if (hold.fx) hold.fx.cancel();
      hold = null;
    };
    const scrollable = () => pageEl && pageEl.scrollHeight > pageEl.clientHeight + 1;
    const tint = document.getElementById('yf-tint');
    const setBack = (p) => {
      const back = backEl();
      if (!back) return;
      if (back.getAnimations().length) back.getAnimations().forEach((a) => a.cancel());
      back.classList.remove('pre');
      back.style.transition = 'none';
      back.style.transform = backTf(BACK_Y * (1 - p), BACK_S + (1 - BACK_S) * p);
      back.dataset.p = p.toFixed(3);
      // 影は子の要素の透明度だけを変える（札全体の指定を変えると、中身ごと毎回計算し直しになり iPhone でかくついた）
      const sh = back.querySelector('.yf-shade');
      if (sh) { sh.style.transition = 'none'; sh.style.opacity = ((1 - p) * 0.55).toFixed(3); }
    };
    const springHome = () => {
      base = '';
      card.style.transformOrigin = '';
      card.classList.add('spring');
      card.style.transform = '';
      ok.style.opacity = 0; ng.style.opacity = 0; ok.style.transform = ''; ng.style.transform = '';
      if (gk) { gk.style.opacity = 0; gk.style.transform = ''; }
      if (tint) { tint.style.transition = 'opacity .35s'; tint.style.opacity = 0; }
      const back = backEl();
      if (back) {
        const p0 = Number(back.dataset.p || 0);
        back.style.transition = 'none';
        back.style.transform = '';
        back.dataset.p = '0';
        if (p0 > 0) springTo(back, (x) => { const q = p0 * (1 - x); return { transform: backTf(BACK_Y * (1 - q), BACK_S + (1 - BACK_S) * q) }; }, { response: 0.45, damping: 0.9 });
        const sh = back.querySelector('.yf-shade');
        if (sh) { sh.style.transition = `opacity .5s ${EASE_IOS}`; sh.style.opacity = ''; }
      }
      deck.style.setProperty('--dim', '0');
    };
    card.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || card.dataset.gone) return;
      // せり上がりの途中でつかんだら、その場の位置で止めて指に付ける（最後まで飛ばすと、かくっと跳ねたため）
      base = '';
      card.style.transition = '';   // 押し付けた後の弾み（下の gekiPress）の途中でつかんだ時
      if (card.getAnimations().length) {
        const m = getComputedStyle(card).transform;
        card.getAnimations().forEach((a) => a.cancel());
        base = m && m !== 'none' ? ` ${m}` : '';
        card.style.transformOrigin = '50% 100%';
        card.style.transform = base.trim();
      }
      down = true; drag = false; vdrag = false; vscroll = false; udrag = false; over = false; dx = 0; dy = 0;
      if (gk) gk.querySelector('b').textContent = gekiLoad(raceId).has(Q[S.idx].number) ? '激アツを外す' : '自分の激アツ';
      sx = e.clientX; sy = e.clientY; st = performance.now(); hist = [[st, sx, sy]];
      top0 = pageEl ? pageEl.scrollTop : 0;
      const rc = card.getBoundingClientRect();
      g = (sy - rc.top) < rc.height / 2 ? 1 : -1;          // 上の方をつかんだら右に傾く、下の方なら逆（指で紙を払う感じ）
      card.classList.remove('spring', 'nudge-l', 'nudge-r');
      if (!S.view) card.classList.add('press');     // 1頭だけ見るときは押しても縮めない（カードは動かさない）
      // 絞り込みでは、両端15%より内側の部品を長押しすると金の枠をスタンプする（ボタン・コース適性の山は除く）
      holdStop(); stamped = false;
      const hx = (sx - rc.left) / rc.width;
      const hu = !S.view && (m225On() || (hx >= 0.15 && hx <= 0.85)) && !e.target.closest('button, .ax-hit') ? goldUnitAt(e.target, sx) : null;
      if (hu) {
        const tg = e.target, cx = sx;
        hold = { u: hu };
        hold.t1 = setTimeout(() => { if (hold) hold.fx = goldRaise(hu); }, GOLD_CHARGE_MS);
        hold.t2 = setTimeout(() => {
          if (!hold || !down || drag || vdrag || vscroll) return;
          const fx = hold.fx;
          hold = null; stamped = true;
          card.classList.remove('press');
          goldTap(tg, cx, fx);
        }, GOLD_HOLD_MS);
      }
    });
    // 長押しで出る文字の選択・コピーの窓（Android の右クリックの窓）を出さない
    card.addEventListener('contextmenu', (e) => { if (!S.view) e.preventDefault(); });
    card.addEventListener('pointermove', (e) => {
      if (!down) return;
      const now = performance.now();
      dx = e.clientX - sx; dy = e.clientY - sy;
      hist.push([now, e.clientX, e.clientY]); if (hist.length > 6) hist.shift();
      // 向きの決め方（2026-09-21 に見直し）。前は「横と縦のどちらが1pxでも大きいか」で決めていたので、
      //   斜めの払いが縦に取られ、全戦績のページ（縦に動かせる）では、そのあと横へ大きく振っても払えなかった。
      //   実測：横20・縦21 で縦に決まり、そこから横150まで振っても払えない（9/21・試作169）。
      //   ・横は少し甘く（縦の 0.8 倍を超えたら横）、縦は少し辛く（横の 1.25 倍を超えたら縦）。
      //     その間（だいたい39°〜51°）はまだ決めない。指を動かし続ければどちらかに決まる
      //   ・縦に動かし始めた後でも、横がはっきり勝ったら払うほうへ乗り換える
      if (!drag && !vdrag && !vscroll && !udrag && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 0.8) drag = true;
      if (!drag && !vdrag && !vscroll && !udrag && Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx) * 1.25 && scrollable() && (dy < 0 || top0 > 0)) vscroll = true;
      // 上に払う → 自分の激アツ（ランクの1ページだけ。縦に動かせるページでは今までどおり縦に動かす）
      if (!drag && !vdrag && !vscroll && !udrag && dy < -8 && -dy > Math.abs(dx) * 1.25 && gekiPage()) udrag = true;
      // 下に払う → やめるか／閉じるかの確認。1頭だけ見るときも払える（2026-10-09 ユーザー指示で閉じるボタンを外し、こちらに戻した）
      if (!drag && !vdrag && !vscroll && dy > 8 && dy > Math.abs(dx) * 1.25) vdrag = true;
      // 乗り換え。指の今いる所を始点に取り直すので、カードは跳ねずに0から付いてくる。
      //   縦に動かしている最中の小さな横ぶれで払ってしまわないよう、横40px以上・縦との差24px以上にしてある
      if ((vscroll || udrag) && Math.abs(dx) > 40 && Math.abs(dx) - Math.abs(dy) > 24) {
        if (udrag) sealHide();
        vscroll = false; udrag = false; drag = true;
        if (gk) { gk.style.opacity = 0; gk.style.transform = ''; }
        sx = e.clientX; sy = e.clientY; st = now; dx = 0; dy = 0; hist = [[now, sx, sy]];
      }
      if (drag || vdrag || vscroll || udrag) card.classList.remove('press');
      // 指が動いたら長押しをやめる（払い・縦の動きに入る前の小さなぶれ 8px までは待つ）
      if (hold && (drag || vdrag || vscroll || udrag || Math.hypot(dx, dy) > 8)) holdStop();
      if (vscroll) { pageEl.scrollTop = top0 - dy; return; }
      if ((drag || vdrag || udrag) && !card.hasPointerCapture?.(e.pointerId)) {
        try { card.setPointerCapture(e.pointerId); } catch (_) { /* 取れなくても動く */ }
      }
      // 1頭だけ見るときはカードを指に付けて動かさない（2026-09-24 ユーザー指示「予想を始めるとき以外は、
      //   カードをスワイプしてずらせないように」）。横に払った量だけ数えて、離したときにページを送る。
      //   下に払うときだけは、予想と同じく札を指に付けて下げる（2026-10-09 ユーザー指示「札も一緒に下に動くように」）
      if (S.view && !vdrag) return;
      if (udrag) {
        // 札は重く少しだけ上がる（90px 動かして約14px）。下の方の「自分の激アツ」が濃くなり、上の印が近づいて、越えたら光って震える
        const y = Math.max(0, -dy);
        liftR = Math.min(y, GEKI_UP) * 0.16 + Math.max(0, y - GEKI_UP) * 0.04;
        card.style.transform = `translateY(${(-liftR).toFixed(1)}px)${base}`;
        const p = Math.min(1, y / GEKI_UP);
        if (gk) { gk.style.transition = 'none'; gk.style.opacity = p.toFixed(3); gk.style.transform = `translateX(-50%) scale(${(p >= 1 ? 1.08 : 0.7 + 0.25 * p).toFixed(3)})`; }
        sealAt(p);
        const o = y > GEKI_UP;
        if (o !== over) { over = o; if (o) haptic(); }
        return;
      }
      if (vdrag && S.view) {
        // 1頭だけ見るときは、指に付いて横にも動き、下げるほど小さくなる（2026-10-10 mockup-285 の B）
        //   縦は指と1対1（遅れると重く感じた・同日）。deck の --dim は札の中まで計算し直させるので、ここでは使わない
        const y = Math.max(0, dy);
        const sc = Math.max(0.62, 1 - y / 900);
        card.style.transform = `translate3d(${(dx * 0.6).toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${sc.toFixed(4)})`;
        const o = y > 120;
        if (o !== over) { over = o; if (o) haptic(); }
        return;
      }
      if (vdrag) {
        const y = Math.max(0, dy);
        const r = y < 160 ? y : 160 + (y - 160) * 0.35;      // 下げすぎると重くなる（ゴムのような手ごたえ）
        card.style.transform = `translateY(${r.toFixed(1)}px) scale(${(1 - Math.min(r, 240) / 1600).toFixed(4)})`;
        deck.style.setProperty('--dim', String(Math.min(1, r / 200).toFixed(3)));
        const o = r > 120;
        if (o !== over) { over = o; if (o) haptic(); }
        return;
      }
      if (!drag) return;
      const p = Math.min(1, Math.abs(dx) / TH);
      const rot = (dx / 18) * g;
      card.style.transform = `translate(${dx}px, ${(dy * 0.2).toFixed(1)}px) rotate(${rot.toFixed(2)}deg)${base}`;
      const sOk = dx > 0 ? p : 0, sNg = dx < 0 ? p : 0;
      // しきい値を越えたら札がぽんと大きくなる（越える前は控えめ）
      const pop = (v) => (v >= 1 ? 1.08 : 0.7 + 0.25 * v).toFixed(3);
      ok.style.opacity = sOk; ok.style.transform = `scale(${pop(sOk)})`;
      ng.style.opacity = sNg; ng.style.transform = `scale(${pop(sNg)})`;
      if (tint) {
        tint.style.transition = 'none';
        tint.style.background = dx > 0 ? 'var(--mk-chk)' : 'var(--keshi)';
        tint.style.opacity = (p * 0.14).toFixed(3);
      }
      setBack(p);
      const o = Math.abs(dx) > TH;
      if (o !== over) { over = o; if (o) haptic(); }
    });
    const end = (e, cancel) => {
      if (!down) return;
      down = false;
      card.classList.remove('press');
      holdStop();
      // 長押しで金を付け外しした後は、離してもページを送らない
      if (stamped) { stamped = false; if (!drag && !vdrag && !udrag) return; }
      const now = performance.now();
      const dt = now - st;
      const h0 = hist[0], h1 = hist[hist.length - 1];
      const span = Math.max(1, h1[0] - h0[0]);
      const vx = (h1[1] - h0[1]) / span, vy = (h1[2] - h0[2]) / span;   // 点／ミリ秒（最後の数コマ）
      if (vscroll) return;
      if (cancel) { springHome(); return; }
      if (udrag) {
        // 足りなければ取りやめ。押した時も札は元の位置に戻し、次の馬へは進まない（✓・消とは別に付け外しする）
        const fire = -dy > GEKI_UP || (vy < -0.9 && -dy > 40);
        if (fire) gekiPress(); else { springHome(); sealHide(); }
        return;
      }
      if (vdrag) {
        if (dy > 120 || vy > 0.9) {
          // 1頭だけ見るときは聞かずにすぐ閉じる（2026-10-10 ユーザー「閉じますかをなくして」）。
          //   出馬表などから開いたときは、押した行へ縮めて戻す（同日 mockup-285 の B に決定）
          if (S.view && !DV) { zoomBack(card, vy); return; }
          if (S.view) {
            card.classList.add('spring'); card.style.transform = `translateY(${window.innerHeight}px)`;
            setTimeout(() => close(false), 220);
            return;
          }
          // 予想のときは「やめますか？」を出す（2026-10-09）。札は少し下げたまま待たせ、キャンセルで元に戻す
          card.classList.add('spring'); card.style.transform = 'translateY(40px) scale(.97)';
          quitSheet(() => springHome());
        } else springHome();
        return;
      }
      if (drag) {
        const fling = Math.abs(dx) > 40 && Math.abs(vx) > 0.5 && Math.sign(vx) === Math.sign(dx);
        if (Math.abs(dx) > TH || fling) {
          // 1頭だけ見るときは払わない。横に払ったらページを送る（右へ払う＝前のページ）。カードは動かしていない
          if (S.view) { turn(dx > 0 ? -1 : 1); return; }
          decideApple(dx > 0 ? '✓' : '消', vx, vy, (dx / 18) * g, dy * 0.2); return;
        }
        springHome();
        return;
      }
      if (Math.abs(e.clientY - sy) > 10 || dt > 500) return;
      if (e.target.closest('button')) return;
      // コース適性の山は押すと距離が替わる部品。ボタンと同じく、押してもページを送らない
      //   （右半分の距離を押すと次のページへ進んでいた・2026-09-24 ユーザー指摘）
      if (e.target.closest('.ax-hit')) return;
      // レースの型の「今日の展開」の札は押すと裏返る（札だけ。かたまりのほかの所はふつうのページ送り）。ページを送った直後の押し直しは、下の data-goto と同じく左右の送りとして扱う
      if (now - lastTurnAt >= TURN_GUARD_MS && rtOpen(e.target)) return;
      const rc = card.getBoundingClientRect();
      const x = (e.clientX - rc.left) / rc.width;
      // ランクの1ページ（絞り込み）は、端の札も押せるように両端15%のページめくりをしない
      if ((S.view || !m225On()) && x < 0.15) { turn(-1); return; }
      if ((S.view || !m225On()) && x > 0.85) { turn(1); return; }
      // 絞り込みでは、両端15%より内側を押してもページはめくらない（2026-09-24 ユーザー決定）。
      //   金の枠は 2026-09-28 から長押しで付ける（上の pointerdown）ので、押すだけでは金は付かない。
      //   ランクの画面（rankcard があるレース）では、押すと段が開く・札が裏返る（m225Tap）
      if (!S.view) {
        // 裏返しで止まったとき、手元で再現できない不具合の手がかりを画面に出す（2026-09-29・iPhone だけで裏返らなかった件）
        if (m225On()) { try { m225Tap(e.target); } catch (err) { m225Toast(`裏返せませんでした：${err && err.message}`); } }
        return;
      }
      // ページを送った直後の押し直しは、行（直近5走の札・全戦績の行）に当たっても左右の送りとして扱う。
      //   左を続けて押すと、2回目が入れ替わった直近5走の札に当たって4走前へ飛んでいた（2026-09-18 ユーザー指摘）
      const go2 = now - lastTurnAt < TURN_GUARD_MS ? null : e.target.closest('[data-goto]');
      if (go2) { const to = Number(go2.dataset.goto); goPage(to, to >= S.page ? 1 : -1); return; }
      if (x < 0.3) turn(-1); else if (x > 0.7) turn(1);
    };
    card.addEventListener('pointerup', (e) => end(e, false));
    card.addEventListener('pointercancel', (e) => end(e, true));
  }

  // ---------- 印（勝ち残り型・毎回やり直す） ----------
  //   選んだ馬は画面に残り、負けた馬の側だけ次の馬（馬番の若い順）に入れ替わる（2026-09-17 決定。前は勝ち抜き戦）。
  //   ✓が8頭なら◎まで7回。○・▲は◎を外して最初からやり直す（前の印で答えた組は聞き直さない・下の tSkipKnown）
  // from 番目以降で、まだどの馬にも付いていない印の位置。無ければ 3
  const nextStep = (from) => {
    const held = Object.values(S.my);
    for (let k = from; k < MARKS3.length; k += 1) if (!held.includes(MARKS3[k])) return k;
    return MARKS3.length;
  };
  const pool = () => checked().filter((h) => !MARKS3.includes(S.my[h.number])).map((h) => h.number);

  function startMark(step) {
    if (step >= MARKS3.length) { close(true); return; }
    S.step = step;
    const p = pool();
    if (p.length === 0) { close(true); return; }
    if (p.length === 1) { setWinner(p[0]); return; }
    S.t = { left: p[0], right: p[1], queue: p.slice(2), total: p.length - 1, done: 0, champ: null, streak: 0, fresh: null };
    if (tSkipKnown(m225On())) { setWinner(S.t.champ); return; }
    go('duel');
  }

  // 前の印で答えた組は聞き直さない（2026-09-29 ユーザー「◎で 1より2・2より3 と選んだのに、○でまた 1と2 を比べるのが面倒」）。
  //   この回（開いてから閉じるまで）に選んだ2頭の組は S.beat に残し、同じ組が来たら前の答えのまま次へ進める。
  //   直接比べた組だけ使う（1より2・2より3 から「1より3」を推し量ることはしない）
  const pairKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  // n を勝ちとして数え、次の組へ進める。最後の組だったら true（印が決まった）。
  //   leftAlways：天秤の画面は選んだ馬をいつも左へ、比べる表はその場に残す
  function tAdvance(n, leftAlways) {
    const t = S.t;
    (S.beat || (S.beat = {}))[pairKey(t.left, t.right)] = n;
    t.done += 1;
    if (t.champ === n) t.streak += 1; else { t.champ = n; t.streak = 1; }
    t.bump = true;
    if (!t.queue.length) return true;
    const next = t.queue.shift();
    if (leftAlways) { t.left = n; t.right = next; }
    // 選んだ馬はその場に残し、負けた側だけ次の馬に入れ替える（2026-09-25。前は選んだ馬をいつも左へ寄せていたので、
    //   右で選ぶと両方の列が入れ替わり、比べる表の上では何が変わったか追えなかった）
    else if (t.left === n) t.right = next; else t.left = next;
    t.shift = false;
    t.fresh = t.left === next ? 'l' : 'r';
    return false;
  }
  // いま出ている組が答え済みなら、聞いていない組が来るまで進める。印まで決まったら true
  function tSkipKnown(leftAlways) {
    const t = S.t;
    for (;;) {
      const w = (S.beat || {})[pairKey(t.left, t.right)];
      if (w == null) return false;
      if (tAdvance(w, leftAlways)) return true;
    }
  }

  function pickWinner(n) {
    if (tAdvance(n, false) || tSkipKnown(false)) { setWinner(S.t.champ); return; }
    render();
  }

  function setWinner(n) {
    S.my[n] = MARKS3[S.step];
    persist();   // ◎○▲が1つ決まるごとに保存（途中でやめても次はまだの印から）
    S.lastWinner = n;
    go('marked');
  }

  // ---------- 操作 ----------
  const keepKY = () => { const b = document.getElementById('yk-body'); if (b) S.ky = b.scrollTop; };
  function onClick(e) {
    const more = e.target.closest('[data-more]');
    if (more) {
      e.stopPropagation();
      // 本番の馬名ポップアップをそのまま開く（流れの画面より上に出る）
      const btn = document.querySelector(`.race20 .mm-list [data-pop="${more.dataset.more}"]`);
      if (btn) btn.click();
      return;
    }
    // 馬名・直近5走の札を押したときは、比べる画面の側（openDetail）が先に受ける
    const pk = e.target.closest('[data-pick]');
    if (pk && S.screen === 'duel' && !S.busy) {
      S.busy = true;
      cmpPick(Number(pk.dataset.pick), pk);
      return;
    }
    const a = e.target.closest('[data-act]');
    if (!a) return;
    switch (a.dataset.act) {
      case 'mark0': S.beat = {}; startMark(0); break;
      case 'next': startMark(nextStep(S.step + 1)); break;   // 前の印で答えた組（S.beat）は持ち越す
      case 'restart': startSwipe(true); break;   // 消の馬は出さずに、残りの全頭をやり直す
      case 'kx': { const n = Number(a.dataset.n); S.kx = S.kx.includes(n) ? S.kx.filter((x) => x !== n) : S.kx.concat(n); haptic(); keepKY(); render(); break; }
      case 'kv': keepKY(); openDetail(byNum(Number(a.dataset.n))); break;
      case 'kf': { const F = KF(); if (F) F.open(() => { S.ky = 0; render(); }); break; }
      case 'kfx': { const F = KF(); if (F) { F.set(F.clearKey(F.get(), a.dataset.k)); S.ky = 0; render(); } break; }
      case 'kdone': keshiDone(); break;
      case 'toswipe': startSwipe(true); break;
      case 'undo': undo(); break;
      case 'done': close(true); break;
      case 'close': close(false); break;   // 1頭だけ見るときの「閉じる」（2026-09-21）
      case 'quit':
        if (window.confirm('予想をやめますか？ 決まった印は残ります（比べている途中の分は消えます）')) close(false);
        break;
      default: break;
    }
  }
  // コース適性の山を押したら、上段の3つ目の輪をその距離に替える（2026-09-24 決定・mockup-176）
  document.addEventListener('click', (e) => {
    const hit = e.target.closest && e.target.closest('.ax .ax-hit');
    if (!hit) return;
    const box = hit.closest('.ax');
    if (!box) return;
    box.querySelectorAll('.ax-hit').forEach((x) => x.classList.toggle('on', x === hit));
    box.querySelectorAll('.ax-dw').forEach((x) => x.classList.toggle('on', x.dataset.k === hit.dataset.k));
  });

  document.addEventListener('keydown', (e) => {
    if (!root || (S.screen !== 'swipe' && S.screen !== 'view')) return;
    if (e.key === 'ArrowLeft') turn(-1);
    if (e.key === 'ArrowRight') turn(1);
  });

  // 出馬表・新聞・買い目などで馬名を押したときに、この画面を1頭だけ開く入口（2026-09-21 ユーザー指示）。
  //   本番の race.js が [data-pop]（馬番）でここを呼ぶ。開けたら true、その馬が居なければ false を返し、
  //   false のときは race.js が今までの札（#pop-N）を出す。
  // 出馬表の絞り込み（race.js・143-spec の見直し・2026-10-19）が、ランクのページと同じ札・段のランクで絞れるように渡す。
  //   返すのは馬番ごとに { 'c:札': ランク, 'g:段': ランク }（S〜D・初・null）。画面に出ない札は入れない。
  //   枠・脚質は展開のページの値を写した後、段は画面で出し直した後の値（m225Items・m225AvgGrade と同じ）。rankcard が無いレースは null
  window.YosoRanks = {
    grades() {
      if (!m225On()) return null;
      const out = {};
      H.forEach((h) => {
        const items = m225Items(h);
        const r = {};
        items.forEach((it) => { r[`c:${it.key}`] = it.g || null; });
        M225_GROUPS.forEach(([g]) => { r[`g:${g}`] = m225AvgGrade(h, g, items.filter((it) => it.grp === g).map((it) => it.g)); });
        out[h.number] = r;
      });
      return out;
    },
  };
  document.dispatchEvent(new Event('ans:ranks'));

  window.YosoView = {
    open(number, src) {
      if (root) return false;                      // すでに何か開いているときは邪魔しない
      const h = H.find((x) => Number(x.number) === Number(number));
      if (!h) return false;
      open('view', h);
      viewSrc = src || null;
      return true;
    },
  };

  // ---------- 本番の組み立てを待つ ----------
  (async () => {
    for (let i = 0; i < 100 && !document.querySelector('.race20 .mm-list'); i++) await sleep(100);
    mountEntry();
    // 本番は印の一覧を描き直すことがあるので、消えたら付け直す
    new MutationObserver(mountEntry).observe(document.getElementById('race-content'), { childList: true, subtree: true });
    let back = false;
    try { back = sessionStorage.getItem('yf-back'); sessionStorage.removeItem('yf-back'); } catch (e) { /* なくても動く */ }
    if (back === '1' || back === 'kept') {
      const bar = document.querySelector('.race20 .mm-bar');
      if (bar) bar.scrollIntoView({ block: 'start' });
      toast(back === '1' ? '印を付けました' : 'ここまでの答えを残しました');
    }
  })();
})();
