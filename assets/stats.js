// 各モデルの成績ページ（2026-09-15 ユーザー決定・mockup-168 ②）
// メニューの「成績」から開く。上から win-6（1枚にまとめた成績）、win-5 の6案、win-4 の五街道5案。
// 2026-11-12 ユーザー指示「win-4からwin-6の予想は廃止・win-9の予想がサイトに載るようにして」:
// 一番上を win-9（plan_w9_all・w9-all）にし、win-6・5・4 は「終了した予想」の折り畳みの中に移した（記録は消さない）。
// 2026-10-24: 「予想｜評価」の切り替えを付けた。予想＝上の3枚、評価＝AIの評価ごとの成績（#eval で評価を開く）。
// 2026-10-07: TOP・レース詳細と同じ見た目（灰の地・白い角丸のカード・数字は Futura）にした（ユーザー「他の場所と同じように」）。
// データは data/plans.json（plans＝win-4、plans_w5＝win-5、plan_w6_all＝win-6 のまとめ）と data/w6_reference.json（参考）。行を押すとモデル詳細へ。
(function () {

function md(iso) {
  const [, m, d] = String(iso).split('-');
  return `${+m}/${+d}`;
}

function periodText(period, n) {
  return period && period.from
    ? `${md(period.from)}〜${md(period.to)}の${n}レース`
    : '';
}

// 回収率の色は100円が戻るかどうかで分ける（100%＝ちょうど元手）。払戻0は灰
function roiClass(p) {
  return p.roi >= 1 ? 'pos' : (p.return ? 'neg' : 'zero');
}

function roiNum(p) {
  return `<span class="rv ${roiClass(p)}">${(p.roi * 100).toFixed(1)}<small>%</small></span>`;
}

function card(chip, title, period, body, foot) {
  return `<section class="st26c">
    <div class="st26ch"><span class="st26chip${chip === 'win-4' ? ' w4' : ''}">${chip}</span>
      <span class="st26ct">${escapeHtml(title)}</span></div>
    ${period ? `<div class="st26per">${escapeHtml(period)}</div>` : ''}
    ${body}${foot || ''}
  </section>`;
}

// 案の一覧：左に名前と的中・買った、右に回収率（回収率の高い順）。行を押すとモデル詳細へ
function planList(plans) {
  const rows = [...plans].sort((a, b) => b.roi - a.roi).map((p) => `
    <a class="st26r" href="model.html?m=${escapeHtml(p.slug || '')}">
      <span class="l"><span class="nm">${escapeHtml(p.name)}</span>
        <span class="mi">的中 <b>${p.hit_races}</b>R ・ <b>${p.races}</b>R / <b>${p.points.toLocaleString()}</b>点</span></span>
      ${roiNum(p)}<span class="cv" aria-hidden="true">›</span>
    </a>`).join('');
  return `<div class="st26list">${rows}</div>`;
}

// 2026-10-07 ユーザー「WIN6は一つにまとめたい」: 荒れ度の3案＋100万フラグを足し合わせた1枚（plan_w6_all）
function w6Total(p) {
  return `<a class="st26big" href="model.html?m=${escapeHtml(p.slug || 'w6-all')}">
    <span class="l"><span class="cap">回収率</span>${roiNum(p)}</span>
    <span class="tiles">
      <span class="tl"><span class="cap">的中</span><b>${p.hit_races}</b>R</span>
      <span class="tl"><span class="cap">買った</span><b>${p.races}</b>R / <b>${p.points.toLocaleString()}</b>点</span>
      <span class="tl wide"><span class="cap">投資 → 払戻</span><b>${p.cost.toLocaleString()}</b>円 → <b>${p.return.toLocaleString()}</b>円</span>
    </span>
    <span class="cv" aria-hidden="true">›</span>
  </a>`;
}

// 2026-09-15: win-5 の成績のうち、本番化の日に遡って計算したレースの件数と期間
function backfillNote(doc) {
  const n = doc.n_backfilled_w5 || 0;
  const p = doc.backfill_period_w5;
  if (!n || !p || !p.from) return '';
  return `<div class="st26note">うち${n}レース（${md(p.from)}〜${md(p.to)}）は、`
    + '本番化の日（9/15）に発走前のオッズで遡って計算した参考値です。当日は出していません。</div>';
}

// 2026-09-28: win-6 の券種の「過去の答え合わせ」（09-30 から17券種）（参考・data/w6_reference.json）。
// 決め方を選ぶのに使った期間の数字なので、本番の記録（上の数字）とは混ぜない（handoff_2026-09-28_win6-betrule-ans.md 決定4）
function w6RefBox(ref) {
  if (!ref || !Array.isArray(ref.rows) || !ref.rows.length) return '';
  const ys = ref.years || [];
  const head = ['荒れ度', '券種', ...ys.map((y) => `${y}年`)].map((h) => `<th>${escapeHtml(h)}</th>`).join('');
  let prev = '';
  const rows = ref.rows.map((r) => {
    const up = r.upset !== prev ? escapeHtml(r.upset) : '';
    prev = r.upset;
    const cells = ys.map((y) => {
      const v = (r.by_year || {})[y];
      if (!v || !v.cost) return '<td class="zero">-</td>';
      const cls = v.ret >= v.cost ? 'pos' : (v.ret ? 'neg' : 'zero');
      return `<td class="${cls}">${Math.round(v.ret / v.cost * 100)}円</td>`;
    }).join('');
    return `<tr${up ? ' class="g"' : ''}><td class="up">${up}</td><td class="ty">${escapeHtml(r.type.replace('三連', '3連'))}</td>${cells}</tr>`;
  }).join('');
  return `<details class="st26ref"><summary>参考：過去のレースでの答え合わせ<i>${escapeHtml(ref.period || '')}</i></summary>
    ${ref.note ? `<div class="st26note">${escapeHtml(ref.note)}</div>` : ''}
    <div class="st26tw"><table><tr>${head}</tr>${rows}</table></div></details>`;
}

function render(doc, ref) {
  const el = document.getElementById('stats-content');
  const w6 = doc.plan_w6_all;
  const w9 = doc.plan_w9_all;
  const w5 = doc.plans_w5 || [];
  const w4 = doc.plans || [];
  // 2026-10-24 ユーザー「予想と評価で分析みたいに切り替えれるようにして」。分析ページ（.an-seg）と同じ形の切り替え
  el.innerHTML = `
    <div class="st26h"><h1>各モデルの成績</h1></div>
    <div class="st26seg" role="tablist"><button type="button" role="tab" data-seg="yoso">予想</button><button type="button" role="tab" data-seg="eval">評価</button></div>
    <div id="st-yoso">
    <div class="st26h"><p>参考値。1点100円で買ったとして数えた</p></div>
    ${card('win-9', '荒れ度ごとの7券種',
      periodText(doc.period_w9, doc.n_races_w9) || '2026-11-14 から記録',
      w9 && w9.races ? w6Total(w9)
        : '<div class="st26note">2026-11-14 から数え始めます。まだ結果の出たレースがありません。</div>')}
    <details class="st26old"><summary>終了した予想（win-6・win-5・win-4・2026-11-13 まで）</summary>
    ${card('win-6', '荒れ度ごとの17券種＋100万フラグの3連単',
      periodText(doc.period_w6, doc.n_races_w6) || '載せた日から記録',
      w6 && w6.races ? w6Total(w6)
        : '<div class="st26note">載せた日から数え始めます。まだ結果の出たレースがありません。</div>',
      w6RefBox(ref))}
    ${card('win-5', w5.length ? `${w5.length}案` : '',
      periodText(doc.period_w5, doc.n_races_w5) || 'いまの本番の勝率',
      w5.length ? planList(w5)
        : '<div class="st26note">win-5 に切り替えた日から数え始めます。まだ結果の出たレースがありません。</div>',
      backfillNote(doc))}
    ${card('win-4', `五街道${w4.length}案`, periodText(doc.period, doc.n_races),
      w4.length ? planList(w4) : '<div class="st26note">記録がありません</div>')}
    </details>
    </div>
    <div id="st-eval" hidden><p class="st26note">読み込み中…</p></div>
  `;
}

function showSeg(which) {
  document.querySelectorAll('.st26seg button').forEach((b) => {
    const on = b.dataset.seg === which;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  document.getElementById('st-yoso').hidden = which !== 'yoso';
  document.getElementById('st-eval').hidden = which !== 'eval';
}

function rgDate(iso, withYear) {
  const [y, m, d] = String(iso).split('-');
  return withYear ? `${y}/${+m}/${+d}` : `${+m}/${+d}`;
}

// 2026-10-24 ユーザー「8/1以降の結果のAI評価だけ成績に載せたい」。データは rank_record.json の ai（keiba_rank_record.py の ai_record）。
// AIの評価（各馬の win_grade）ごとに、頭数・勝率・連対率・3着内率を出す（E は出さない）。
// 2026-10-25 ユーザー「A+とかも細かく分けてほしい」で、A+・B+・C+ を A・B・C にまとめずに1行ずつ出す
// 同じ日に「ランクの見どころ」（144-spec）は成績ページから外した（ユーザー指示）。rank_record.json の rows はレース詳細が使うので作り続ける
const AI_ROWS = ['S', 'A+', 'A', 'B+', 'B', 'C+', 'C', 'D'];

// 2026-11-11 ユーザー「穴と各平均人気を載せてほしい」：平均人気の列と、穴の印が付いた馬の行（いちばん下）を足した。
// 平均人気は v[4]÷v[5]（人気の合計÷人気の分かる頭数）。古い rank_record.json（4つだけ）でも壊れないように、無ければ「—」
// 2026-12-08 ユーザー「各ランクを押した際に小頭数・中頭数・多頭数の場合の数字が見れるように」
//   行を押すと、その行の下に頭数の帯（少頭数・中頭数・多頭数。ランクの札「頭数」と同じ帯）ごとの行が開く。もう一度押すと閉じる。
//   データは rank_record.json の ai.gf（評価ごと）・ai.ana_f（穴）・ai.sc[].f（スコア帯ごと）。古いファイルで無ければ押せない行のまま
// 同じ日「ランクだけではなくスコア帯でも同じような確認ができるように」：2枚目のカード（スコア帯＝出馬表の点数・2.5点刻み）を足した
const pct = (x, n) => `${(x / n * 100).toFixed(1)}%`;
// 2026-12-08 ユーザー「平均人気も平均オッズにして」：列を平均オッズ（確定オッズの単純平均＝v[6]÷v[7]）に替えた。
//   v[6]・v[7] の無い古い rank_record.json では「—」。100倍以上は小数を落とす（列の幅に収めるため）
const avgOdds = (v) => {
  if (!v[7]) return '—';
  const x = v[6] / v[7];
  return x >= 100 ? Math.round(x).toLocaleString('ja-JP') : x.toFixed(1);
};
const nums = (v) => `<td class="n">${v[0].toLocaleString('ja-JP')}</td><td class="n">${avgOdds(v)}</td>`
  + `<td>${pct(v[1], v[0])}</td><td>${pct(v[2], v[0])}</td><td>${pct(v[3], v[0])}</td>`;

// 1行ぶん（tbody 1つ）。f（頭数の帯ごと）があれば押すと開く行にする
function grpRows(label, v, f, bands, cls) {
  const subs = f ? bands.filter((b) => f[b.name] && f[b.name][0]).map((b) =>
    `<tr class="sub"><td><span class="fb">${escapeHtml(b.name)}</span><span class="fr">${escapeHtml(b.range || '')}</span></td>${nums(f[b.name])}</tr>`).join('') : '';
  const top = `<tr class="hd${subs ? ' tap' : ''}"${subs ? ' role="button" tabindex="0" aria-expanded="false"' : ''}>`
    + `<td>${label}${subs ? '<i class="cv" aria-hidden="true">›</i>' : ''}</td>${nums(v)}</tr>`;
  return `<tbody class="grp${cls ? ` ${cls}` : ''}">${top}${subs}</tbody>`;
}

function rtTable(firstHead, body) {
  return `<div class="det"><table class="rt rtf"><thead><tr><th>${firstHead}</th><th>頭数</th><th>平均オッズ<small>倍</small></th><th>勝率<small>1着</small></th><th>連対率<small>2着以内</small></th><th>3着内率<small>3着以内</small></th></tr></thead>
    ${body}</table></div>`;
}

function aiDraw(el, ai) {
  const bands = ai.bands || [];
  const gf = ai.gf || {};
  const rows = AI_ROWS.map((k) => {
    const v = ai.g[k];
    if (!v || !v[0]) return '';
    // 札の色は + の付かない段と同じ。+ は文字が2つになるので幅を広げる（.rk.p）
    return grpRows(`<span class="rk ${k[0]}${k.length > 1 ? ' p' : ''}">${k}</span>`, v, gf[k], bands);
  }).join('') + (ai.ana && ai.ana[0] ? grpRows('<span class="rk ana">穴</span>', ai.ana, ai.ana_f, bands, 'ana') : '');
  const meta = `<span class="meta">${rgDate(ai.from, true)}〜${rgDate(ai.to)}・${ai.races.toLocaleString('ja-JP')}レース</span>`;
  const hint = bands.length ? `<div class="st26note rgf">行を押すと、${bands.map((b) => `${escapeHtml(b.name)}（${escapeHtml(b.range || '')}）`).join('・')}に分けた数字が開きます</div>` : '';
  const sc = (ai.sc || []).filter((r) => r.v && r.v[0]);
  const scCard = sc.length ? `<section class="st26c rg26">
    <div class="top"><span class="ttl">スコア帯</span>${meta}</div>
    <div class="per">出馬表のAIの点数・2.5点刻み・取消は除く</div>
    ${hint}
    ${rtTable('スコア', sc.map((r) => grpRows(`<span class="sb">${escapeHtml(r.k)}</span>`, r.v, r.f, bands)).join(''))}</section>` : '';
  el.innerHTML = `<section class="st26c rg26">
    <div class="top"><span class="ttl">AIの評価</span>${meta}</div>
    <div class="per">取消は除く・オッズは確定オッズ</div>
    ${hint}
    ${rtTable('AIの評価', rows)}</section>${scCard}`;
  // 押すと頭数の帯の行を開く・閉じる
  const toggle = (tr) => {
    const g = tr.closest('tbody.grp');
    const on = !g.classList.contains('open');
    g.classList.toggle('open', on);
    tr.setAttribute('aria-expanded', on ? 'true' : 'false');
  };
  el.addEventListener('click', (e) => {
    const tr = e.target.closest('tr.hd.tap');
    if (tr) toggle(tr);
  });
  el.addEventListener('keydown', (e) => {
    const tr = e.target.closest('tr.hd.tap');
    if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); toggle(tr); }
  });
}

async function main() {
  renderHeader('stats');
  let doc;
  try {
    doc = await getData('data/plans.json');
  } catch (e) {
    document.getElementById('stats-content').innerHTML =
      `<div class="error-box">データの読み込みに失敗しました: ${escapeHtml(e.message)}</div>`;
    return;
  }
  // 過去の答え合わせは無くても成績ページは出す（参考の箱が出ないだけ）
  let ref = null;
  try {
    ref = await getData('data/w6_reference.json');
  } catch (e) {
    ref = null;
  }
  render(doc, ref);
  document.querySelector('.st26seg').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    try { history.replaceState(null, '', b.dataset.seg === 'eval' ? '#eval' : location.pathname + location.search); } catch (err) { /* そのまま */ }
    showSeg(b.dataset.seg);
  });
  showSeg(location.hash === '#eval' ? 'eval' : 'yoso');
  const ev = document.getElementById('st-eval');
  try {
    const rec = await getData('data/rank_record.json');
    if (rec && rec.ai && rec.ai.races) aiDraw(ev, rec.ai);
    else ev.innerHTML = '<p class="st26note">まだ結果の出たレースがありません。</p>';
  } catch (e) {
    ev.innerHTML = '<p class="st26note">データを読み込めませんでした。時間をおいて開き直してください。</p>';
  }
}

main();

})();
