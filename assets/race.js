// レース詳細描画
(function () {

function getQueryId() {
  const params = new URLSearchParams(window.location.search);
  return params.get('id');
}

function renderError(message) {
  document.getElementById('race-content').innerHTML =
    `<div class="error-box">${escapeHtml(message)}</div>`;
}

// 差分の表示（馬場ブロックの「前回比」「平年比」で使う）。0は符号を付けない
function signed(v) {
  if (v == null || Number.isNaN(Number(v))) return '';
  const n = Number(v);
  if (n === 0) return '±0';
  return (n > 0 ? '+' : '') + n.toFixed(n % 1 === 0 ? 0 : 1);
}

// ＋＝硬い方向／−＝軟らかい方向。良し悪しではなく向きなので中立色寄りにする
function deltaCls(v) {
  if (v == null) return '';
  const n = Number(v);
  if (Math.abs(n) < 0.25) return 'flat';
  return n > 0 ? 'up' : 'down';
}

function payoutTypeLabel(type) {
  const map = {
    tansho: '単勝', fukusho: '複勝', wakuren: '枠連', umaren: '馬連',
    wide: 'ワイド', umatan: '馬単', sanrenpuku: '3連複', sanrentan: '3連単',
  };
  return map[type] || type;
}

// 末脚ティア（狙い3頭の脇に出す語）。データ側は keiba_score_s2.py:kick_tier() が
// 抜群/上位/並/見劣り/不明 を入れてくる。
// 2026-07-27より前に生成した race JSON は ◎/○/空文字 の旧3段なので、ここで読み替える
// （旧データの空文字は「遅い」と「材料なし」を区別できないため、そのまま非表示に倒す）。
const KICK_TIER_LEGACY = { '◎': '抜群', '○': '上位' };
const KICK_TIER_CLASS = { '抜群': 'k-top', '上位': 'k-high', '並': 'k-mid', '見劣り': 'k-low', '不明': 'k-na' };
function kickTierLabel(tier) {
  return KICK_TIER_LEGACY[tier] || tier || '';
}
function kickTierClass(tier) {
  return KICK_TIER_CLASS[tier] || 'k-mid';
}

// 券種の表示順（単勝→複勝→ワイド→馬連→馬単→3連複→3連単）。bets[].type はデータ由来の日本語ラベル。
const BET_JA_ORDER = { '単勝': 0, '複勝': 1, 'ワイド': 2, '枠連': 2.5, '馬連': 3, '馬単': 4, '三連複': 5, '3連複': 5, '三連単': 6, '3連単': 6 };
function sortedBets(site) {
  return [...(site.bets || [])].sort((a, b) => (BET_JA_ORDER[a.type] ?? 99) - (BET_JA_ORDER[b.type] ?? 99));
}

// 134-spec T4: 前日13:30の先行公開はオッズの発売前で、買い目を計算しようがない。
// 「見送り（買い目なし）」だと、買う価値がないと判断したように読めるので文言を分ける。
// 当日の朝に作り直されると odds_basis が変わり、この分岐に入らなくなる。
function oddsPending(site) {
  return ((site || {}).prediction || {}).odds_basis === 'オッズ未取得';
}
const BETS_PENDING_TEXT = '買い目はオッズが出てから決まります（当日の朝から）';

function betsEmptyText(site) {
  return oddsPending(site) ? BETS_PENDING_TEXT : '見送り（買い目なし）';
}

// ===== 4.1 ヘッダブロック =====
function renderHeaderBlock(site) {
  const r = site.race;
  const p = site.prediction;
  const pillMap = {
    prediction: pillHtml('pre', '発走前'),
    final: pillHtml('miss', '結果確定'),
    cancelled: pillHtml('cancel', '中止'),
  };
  const pill = pillMap[site.status] || '';
  const grade = r.grade ? `<span class="grade">${escapeHtml(r.grade)}</span>` : '';

  const meta1Parts = [`${r.surface}${r.distance}m${r.direction ? '(' + escapeHtml(r.direction) + ')' : ''}`];
  if (r.going) meta1Parts.push(escapeHtml(r.going));
  meta1Parts.push(`${r.field_size}頭`);
  if (r.weight_rule) meta1Parts.push(escapeHtml(r.weight_rule));
  if (r.post_time) meta1Parts.push(`発走${r.post_time}`);
  const meta1 = `${r.date} ${escapeHtml(r.track)}${r.race_number}R ／ ${meta1Parts.join('・')}`;

  const oddsBasisNote = p.odds_basis === 'オッズ未取得' ? '（オッズ未取得）' : `（${escapeHtml(p.odds_basis)}基準）`;
  const meta2 = `予想 ${fmtDateTimeShort(p.predicted_at)}${oddsBasisNote}`;

  return `
    <div class="dtitle">${escapeHtml(r.race_name)}${grade} ${pill}</div>
    <div class="dmeta">${meta1}
      <div class="row2">${meta2}</div>
    </div>
  `;
}

// ===== 4.2 結論カード =====
function renderConclusionCard(site) {
  const p = site.prediction;
  if (p.stance === 'pass') {
    const abilityMarks = site.horses.filter((h) => h.ability_mark);
    const betMarks = site.horses.filter((h) => h.bet_mark);
    return `
      <div class="concl">
        <div class="h">結論</div>
        <p>今回は見送りレースです。</p>
        <p>${escapeHtml(p.conclusion)}</p>
        ${abilityMarks.length || betMarks.length ? renderMarksBlock(site) : ''}
      </div>
    `;
  }
  return `
    <div class="concl">
      <div class="h">結論</div>
      <p>${escapeHtml(p.conclusion)}</p>
      <div class="kv">展開: ${escapeHtml(p.pace)} ・ ${escapeHtml(p.bias ?? '—')}</div>
      ${renderMarksBlock(site)}
    </div>
  `;
}

function renderMarksBlock(site) {
  const order = ['◎', '○', '▲', '△'];
  const abilityHorses = site.horses
    .filter((h) => h.ability_mark)
    .sort((a, b) => order.indexOf(a.ability_mark) - order.indexOf(b.ability_mark));
  const nonOku = abilityHorses.filter((h) => h.ability_mark !== '△');
  const oku = abilityHorses.filter((h) => h.ability_mark === '△');
  const marksRows = nonOku
    .map((h) => `<div class="marks-row">${markBadge(h.ability_mark)}${umaBox(h.number, h.gate, 'sm')} ${escapeHtml(h.name)}</div>`);
  if (oku.length) {
    const okuLine = `${markBadge('△')}${oku.map((h) => umaBox(h.number, h.gate, 'sm')).join('・')}`;
    marksRows.push(`<div class="marks-row">${okuLine}</div>`);
  }
  const marksHtml = marksRows.length ? `<div class="marks">${marksRows.join('')}</div>` : '';

  const v11 = site.schema_version === 'keiba-log-1.1';
  if (v11) {
    // mark-2.0: 買いラインは role（軸/相手/穴）から構成する（原因D）
    const axis = site.horses.filter((h) => h.role === '軸');
    const aite = site.horses.filter((h) => h.role === '相手');
    const ana = site.horses.filter((h) => h.role === '穴');
    let buyLine = '';
    if (axis.length || aite.length || ana.length) {
      const axisTxt = axis.map((h) => umaBox(h.number, h.gate, 'sm')).join('・');
      const restParts = [
        aite.length ? `相手${aite.map((h) => umaBox(h.number, h.gate, 'sm')).join('・')}` : '',
        ana.length ? `穴${ana.map((h) => umaBox(h.number, h.gate, 'sm')).join('・')}` : '',
      ].filter(Boolean).join(' ／ ');
      buyLine = `<div class="buyline"><span class="lead">買い</span>軸${axisTxt}${restParts ? ' → ' + restParts : ''}</div>`;
    }

    const landmineHorses = site.horses.filter((h) => h.bet_mark === '地雷');
    const landmineLine = landmineHorses.length
      ? `<div class="buyline"><span class="lead">地雷</span><span class="mine">${landmineHorses.map((h) => umaBox(h.number, h.gate, 'sm')).join(', ')}</span></div>`
      : '';

    // ひとことリスト（能力印馬＋役割馬＋地雷馬。原因H）
    const roleOrder = { '軸': 0, '相手': 1, '穴': 2 };
    const verdictHorses = site.horses
      .filter((h) => h.ability_mark || h.role || h.bet_mark === '地雷')
      .sort((a, b) => {
        const ma = order.indexOf(a.ability_mark) === -1 ? 9 : order.indexOf(a.ability_mark);
        const mb = order.indexOf(b.ability_mark) === -1 ? 9 : order.indexOf(b.ability_mark);
        if (ma !== mb) return ma - mb;
        const ra = a.role in roleOrder ? roleOrder[a.role] : 9;
        const rb = b.role in roleOrder ? roleOrder[b.role] : 9;
        if (ra !== rb) return ra - rb;
        return (a.rank ?? 999) - (b.rank ?? 999);
      });
    const verdictLines = verdictHorses.map((h) => {
      const badge = h.ability_mark
        ? markBadge(h.ability_mark)
        : (h.role ? roleChip(h.role) : (h.bet_mark === '地雷' ? mineChip() : ''));
      // 地雷の理由文（87-spec §3.2: 「{odds}倍({pop}番人気)だが3着内を外す確率は{p_out}%
      // （オッズ相応なら{p_market}%）」）はp_out/p_marketの両方を読める文面で保持済みなので、
      // 一般ひとこと(verdict)より地雷理由を優先して表示する。
      const text = h.bet_mark === '地雷' ? (h.landmine_reason || h.verdict || '—') : (h.verdict || '—');
      return `<div class="verdict-line">${badge}${umaBox(h.number, h.gate, 'sm')} ${escapeHtml(h.name)} — ${escapeHtml(text)}</div>`;
    }).join('');
    const verdictBlock = verdictLines ? `<div class="verdicts">${verdictLines}</div>` : '';

    return `${marksHtml}${buyLine}${landmineLine}${verdictBlock}`;
  }

  const betMarkOrder = ['★', '◎', '○', '▲', '△', '☆'];
  const betHorses = site.horses
    .filter((h) => h.bet_mark && h.bet_mark !== '地雷')
    .sort((a, b) => betMarkOrder.indexOf(a.bet_mark) - betMarkOrder.indexOf(b.bet_mark));
  let buyLine = '';
  if (betHorses.length) {
    const star = betHorses.find((h) => h.bet_mark === '★');
    if (star) {
      const rest = betHorses.filter((h) => h !== star)
        .map((h) => `${escapeHtml(h.bet_mark)}${umaBox(h.number, h.gate, 'sm')}`)
        .join(' ／ ');
      buyLine = `<div class="buyline"><span class="lead">買い</span><span class="star">★</span>${umaBox(star.number, star.gate, 'sm')} → ${rest}</div>`;
    } else {
      const line = betHorses.map((h) => `${escapeHtml(h.bet_mark)}${umaBox(h.number, h.gate, 'sm')}`).join(' ');
      buyLine = `<div class="buyline"><span class="lead">買い</span>${line}</div>`;
    }
  }

  const landmineHorses = site.horses.filter((h) => h.bet_mark === '地雷');
  const landmineLine = landmineHorses.length
    ? `<div class="buyline"><span class="lead">地雷</span><span class="mine">${landmineHorses.map((h) => umaBox(h.number, h.gate, 'sm')).join(', ')}</span></div>`
    : '';

  return `${marksHtml}${buyLine}${landmineLine}`;
}

// ===== 4.3 買い目 =====
function renderBetsSectionV11(site) {
  const bets = sortedBets(site);
  if (!bets.length) {
    return `<div class="eyebrow">買い目</div><div>${betsEmptyText(site)}</div>`;
  }
  const byNumberV11 = {};
  for (const h of site.horses) byNumberV11[h.number] = h;
  const totalPoints = bets.reduce((sum, b) => sum + b.tickets.length, 0);
  const totalCost = bets.reduce((sum, b) => sum + (b.stake ?? b.tickets.length * 100), 0);
  const showResult = site.status === 'final';
  const header = showResult
    ? '<tr><th class="l">券種</th><th class="l">買い目</th><th>金額</th><th class="l">狙い</th><th>結果</th><th>払戻</th></tr>'
    : '<tr><th class="l">券種</th><th class="l">買い目</th><th>金額</th><th class="l">狙い</th></tr>';
  const rows = bets.map((b) => {
    const resultCell = showResult
      ? `<td class="${b.hit ? 'o' : 'x'}">${b.hit ? '✓' : '✕'}</td><td>${fmtYen(b.payout)}</td>`
      : '';
    return `
      <tr>
        <td class="l">${escapeHtml(b.type.replace('三連', '3連'))}</td>
        <td class="l">${comboBoxes(b.type, b.combination, byNumberV11)}</td>
        <td>${fmtYen(b.stake ?? b.tickets.length * 100)}</td>
        <td class="l wrap">${b.note ? escapeHtml(b.note) : '—'}</td>
        ${resultCell}
      </tr>
    `;
  }).join('');
  let totalLine = '';
  if (showResult && site.verification) {
    const v = site.verification;
    const cls = v.bets_hit ? 'hit' : 'miss';
    const icon = v.bets_hit ? '✓' : '✕';
    totalLine = `<div class="total">合計 ${totalPoints}点 ${fmtYen(v.bets_cost)} → 払戻 <span class="${cls}">${fmtYen(v.bets_return)} ${icon}</span></div>`;
  }
  return `
    <div class="eyebrow">買い目 <span class="note">${totalPoints}点 ${fmtYen(totalCost)}</span></div>
    <table><thead>${header}</thead><tbody>${rows}</tbody></table>
    ${totalLine}
  `;
}

function renderBetsSection(site) {
  if (site.schema_version === 'keiba-log-1.1') return renderBetsSectionV11(site);

  const bets = sortedBets(site);
  const totalPoints = bets.reduce((sum, b) => sum + b.tickets.length, 0);
  if (!bets.length) {
    return `<div class="eyebrow">買い目</div><div>${betsEmptyText(site)}</div>`;
  }
  const byNumberBets = {};
  for (const h of site.horses) byNumberBets[h.number] = h;
  const showResult = site.status === 'final';
  const header = showResult
    ? '<tr><th class="l">券種</th><th class="l">買い目</th><th>ライン</th><th>結果</th><th>払戻</th></tr>'
    : '<tr><th class="l">券種</th><th class="l">買い目</th><th>ライン</th></tr>';
  const rows = bets.map((b) => {
    const resultCell = showResult
      ? `<td class="${b.hit ? 'o' : 'x'}">${b.hit ? '✓' : '✕'}</td><td>${fmtYen(b.payout)}</td>`
      : '';
    return `
      <tr>
        <td class="l">${escapeHtml(b.type.replace('三連', '3連'))}</td>
        <td class="l">${comboBoxes(b.type, b.combination, byNumberBets)}</td>
        <td>${b.buy_line !== null ? b.buy_line.toFixed(1) + '倍〜' : '—'}</td>
        ${resultCell}
      </tr>
    `;
  }).join('');

  let totalLine = '';
  if (showResult && site.verification) {
    const v = site.verification;
    const cls = v.bets_hit ? 'hit' : 'miss';
    const icon = v.bets_hit ? '✓' : '✕';
    totalLine = `<div class="total">合計 ${v.bets_cost / 100}点 ${fmtYen(v.bets_cost)} → 払戻 <span class="${cls}">${fmtYen(v.bets_return)} ${icon}</span></div>`;
  }

  return `
    <div class="eyebrow">買い目 <span class="note">${totalPoints}点 ${totalPoints * 100}円</span></div>
    <table><thead>${header}</thead><tbody>${rows}</tbody></table>
    ${totalLine}
  `;
}

// ===== 4.4 答え合わせ =====
function renderVerificationSection(site) {
  if (site.status === 'cancelled') return '';
  if (site.status !== 'final') {
    return `<div class="eyebrow">答え合わせ</div><div class="kv">結果はレース後に反映されます</div>`;
  }
  // 91-race-review-spec.md: 回顧が入っているレースは新しい3ブロックで描く。
  // 未処理の過去レースは従来の答え合わせにそのまま落ちる（バックフィルまでの互換）。
  if (site.review) return renderReviewSection(site);
  const result = site.result;
  const verification = site.verification;
  if (!result || !verification) return '';

  const byNumber = {};
  for (const h of site.horses) byNumber[h.number] = h;
  const v11 = site.schema_version === 'keiba-log-1.1';

  const topRows = result.top3.map((t, idx) => {
    const h = byNumber[t.number];
    let markCell = '—';
    let cls = '';
    if (h) {
      // mark-2.5（2026-08-19）で地雷と能力印は同居する。両方あるときは「◎/地雷」の形で
      // 並べ、能力印が当たっている側を優先して o 色にする（地雷を外したことは併記で分かる）。
      const jirai = h.bet_mark === '地雷';
      const base = v11
        ? (h.ability_mark || '') + (h.role ? '/' + h.role : '')
        : (h.ability_mark || '') + (h.bet_mark && h.bet_mark !== h.ability_mark && !jirai ? h.bet_mark : '');
      if (base) {
        markCell = base + (jirai ? '/地雷' : '');
        cls = 'o';
      } else if (jirai) {
        markCell = '地雷';
        cls = 'x';
      }
    }
    const rowCls = idx === 0 ? ' class="top1"' : '';
    return `<tr${rowCls}><td>${t.finish}</td><td class="l">${umaBox(t.number, h && h.gate, 'sm')} ${escapeHtml(t.name)}</td><td>${t.popularity}</td><td class="l sep markcell ${cls}">${markCell}</td></tr>`;
  }).join('');

  const paceMatchIcon = verification.pace_match === true ? '✓' : verification.pace_match === false ? '✕' : '—';
  const markFinishLine = Object.entries(verification.mark_finishes || {})
    .map(([k, v]) => `${k.replace(/[()]/g, '')}=${v}着`)
    .join('・');

  const landmineNumbers = Object.keys(verification.landmine_result || {}).sort((a, b) => Number(a) - Number(b));
  const landmineLine = landmineNumbers
    .map((n) => {
      const lr = verification.landmine_result[n];
      const h = byNumber[n];
      return `${umaBox(Number(n), h && h.gate, 'sm')}=${lr.finish}着 ${lr.ok ? '✓' : '✕'}`;
    })
    .join(' ・ ');

  let biasLine = '';
  if (result.bias_actual !== null && result.bias_actual !== undefined) {
    const biasMatchIcon = verification.bias_match === true ? '✓' : verification.bias_match === false ? '✕' : '—';
    biasLine = `<div class="kv">バイアス ${escapeHtml(result.bias_actual)}（予想 ${escapeHtml(site.prediction.bias ?? '—')} ${biasMatchIcon}）${verification.bias_note ? ' ' + escapeHtml(verification.bias_note) : ''}</div>`;
  }

  const payoutRows = Object.entries(result.payouts || {})
    .map(([type, val]) => {
      const list = Array.isArray(val) ? val : [val];
      const label = payoutTypeLabel(type);
      const line = list
        .map((p) => `${comboBoxes(label, p.combination, byNumber)} ${fmtYen(p.payout)}${p.popularity ? `（${p.popularity}人気）` : ''}`)
        .join(' / ');
      return `<tr><td class="l">${escapeHtml(label)}</td><td class="l">${line}</td></tr>`;
    })
    .join('');

  const summaryLines = [];
  if (verification.summary) summaryLines.push(`<div class="kv">総括: ${escapeHtml(verification.summary)}</div>`);
  if (verification.miss_cause) summaryLines.push(`<div class="kv">敗因: ${escapeHtml(verification.miss_cause)}</div>`);
  if (verification.biggest_miss) summaryLines.push(`<div class="kv">見落とし: ${escapeHtml(verification.biggest_miss)}</div>`);
  if (result.winning_style) summaryLines.push(`<div class="kv">勝ちパターン: ${escapeHtml(result.winning_style)}</div>`);

  return `
    <div class="eyebrow">答え合わせ</div>
    <table>
      <thead><tr><th class="l">着</th><th class="l">馬</th><th>人気</th><th class="l sep">印</th></tr></thead>
      <tbody>${topRows}</tbody>
    </table>
    <div class="kv">ペース ${escapeHtml(result.pace ?? '—')}（予想 ${escapeHtml(site.prediction.pace)} ${paceMatchIcon}）／ 印の着順 ${markFinishLine}</div>
    <div class="kv">地雷判定 ${landmineLine}</div>
    ${biasLine}
    <details class="fold"><summary><span class="tri"></span>払戻表</summary>
      <div class="fold-body"><table><tbody>${payoutRows}</tbody></table></div>
    </details>
    ${summaryLines.join('')}
  `;
}

// ===== 4.4b レース回顧（91-race-review-spec.md）=====
// 画面に出す数字は、それだけで意味が通じるものに限る（着順・人気・通過順・時計・払戻）。
// 判定の根拠（件数・有意差・該当率）は仕様書に置き、ここには出さない。

// netkeibaのコーナー表記を [{sep, nums, lead}] に分解する。
// 記号（, - =）は前の馬との間隔だが、**横のすき間としては描かない**。
// 2026-08-31 の段7で「前の馬との距離は消す」を本人が選んだため、sep は順番を決めるためだけに使う。
// かたまり（1馬身未満・カッコ書き）は残す。
function reviewParseCorner(txt) {
  const out = [];
  let sep = '';
  let i = 0;
  while (i < txt.length) {
    const ch = txt[i];
    if (ch === ',' || ch === '-' || ch === '=') { sep = ch; i += 1; continue; }
    if (ch === '(') {
      const j = txt.indexOf(')', i);
      if (j < 0) break;
      let lead = null;
      const nums = [];
      for (let tok of txt.slice(i + 1, j).split(',')) {
        tok = tok.trim();
        if (tok.startsWith('*')) { tok = tok.slice(1); lead = tok; }
        if (/^\d+$/.test(tok)) nums.push(tok);
      }
      out.push({ sep, nums, lead });
      sep = ''; i = j + 1; continue;
    }
    const m = /^\*?(\d+)/.exec(txt.slice(i));
    if (m) { out.push({ sep, nums: [m[1]], lead: null }); sep = ''; i += m[0].length; continue; }
    i += 1;
  }
  return out;
}

// 回顧の「コーナー通過順位」。デザイン部の正本（案4）をそのまま実装したもの。
//   businesses/design/dept/finish/data/2026-08-31_race-review-corner/adopted.html
//   決定メモは同フォルダの decision.md（2026-09-01 の段8で確定）
// ・段は**あるだけ全部**（1角〜4角）＋ゴールの1段。ゴールを足したのは、4角→ゴールで
//   51%の馬が3番手以上動くため（段2の実測）
// ・横は4区画。割り方は keiba_review.style_of と同じ（1番手＝逃げ、以降は
//   通過順÷出走頭数を 0.33 / 0.66 で切る）。同じ馬が段ごとに横へ平均25pxずれるのを止める形
// ・1〜3着はネイビーの太枠＋上に着順。他の馬も今までどおり馬番で読める
// ・上の帯＝最初のコーナーでその位置にいた馬の結果（最高着順と3着内の頭数）
const REVIEW_ZONE_LABELS = ['逃げ', '先行', '差し', '追込'];

function reviewZoneOf(rank, field) {
  if (!rank || !field) return null;
  if (rank === 1) return 0;
  const r = rank / field;
  return r <= 0.33 ? 1 : (r <= 0.66 ? 2 : 3);
}

// 1つの段の並びを4区画へ割る。かたまりが区画の境目をまたぐときは割って両側に置く
// （先頭の (*2,11) は順位1と2なので必ず割れる。割った側それぞれに丸背景を出す）
function reviewZonesOf(els, field) {
  const z = [[], [], [], []];
  let rank = 1;
  for (const el of els) {
    const buf = {};
    for (const t of el.nums) {
      const k = reviewZoneOf(rank, field);
      rank += 1;
      if (k === null) continue;
      (buf[k] = buf[k] || []).push({ num: Number(t), lead: el.lead === t });
    }
    for (const k of Object.keys(buf)) z[k].push({ members: buf[k], multi: el.nums.length > 1 });
  }
  return z;
}

function reviewCornerPiece(m, byNumber, top3, showFin) {
  const gate = (byNumber[m.num] || {}).gate;
  const fin = top3[m.num];
  const lead = m.lead ? '<i class="rc-lead">▸</i>' : '';
  const lbl = showFin && fin ? `${fin}着` : '';
  return `${lead}<span class="rc-pz${fin ? ' rc-top' : ''}"><span class="rc-fin">${escapeHtml(lbl)}</span>${umaBox(m.num, gate, 'sm')}</span>`;
}

function reviewCornerRow(label, els, field, byNumber, top3, showFin, cls) {
  const cells = reviewZonesOf(els, field).map((groups) => {
    const inner = groups.map((g) => {
      const boxes = g.members.map((m) => reviewCornerPiece(m, byNumber, top3, showFin)).join('');
      return g.multi ? `<span class="rc-grp">${boxes}</span>` : boxes;
    }).join('');
    return `<div class="rc-z"><div class="rc-hs">${inner}</div></div>`;
  }).join('');
  return `<div class="rc-row seq${cls ? ` ${cls}` : ''}">
    <div class="rc-lab">${escapeHtml(label)}</div>
    <div class="rc-zones">${cells}</div></div>`;
}

// 最初のコーナーでその区画にいた馬が、結局どうなったか
function reviewCornerHead(els, field, finishOf) {
  const cells = reviewZonesOf(els, field).map((groups, i) => {
    const ns = groups.flatMap((g) => g.members.map((m) => m.num))
      .filter((n) => finishOf[n]).sort((a, b) => finishOf[a] - finishOf[b]);
    const all = groups.flatMap((g) => g.members.map((m) => m.num));
    const best = ns.length ? finishOf[ns[0]] : null;
    const t3 = ns.filter((n) => finishOf[n] <= 3).length;
    const cls = best === 1 ? 'r-win' : (t3 ? 'r-top' : 'r-non');
    const val = all.length
      ? `<div class="rc-v"><span class="g${t3 ? '' : ' none'}">${best ? `<b>${best}</b><small>着</small>` : '<b>—</b>'}</span>
          <span class="p">3着内 ${t3}/${all.length}</span></div>`
      : '<div class="rc-v"><span class="g none"><b>—</b></span><span class="p">0頭</span></div>';
    return `<div class="rc-z ${cls}"><span class="rc-b">${REVIEW_ZONE_LABELS[i]}<span class="c">${all.length}</span></span>${val}</div>`;
  }).join('');
  return `<div class="rc-row head"><div class="rc-lab"></div><div class="rc-zones">${cells}</div></div>`;
}

function renderReviewCorners(site, byNumber, top3) {
  const review = site.review || {};
  const raw = (review.race && review.race.corners) || {};
  const keys = Object.keys(raw).sort();
  // コーナーが0段のレース（直線だけ）はブロックごと出さない。285件中7件（2%）
  if (!keys.length) return '';
  // 出走頭数。取消・除外を除いた頭数で、区画の切り方（0.33 / 0.66）の分母になる
  const runners = (site.horses || []).filter((h) => !h.scratched);
  const field = runners.length;
  if (!field) return '';
  const finishOf = {};
  for (const h of runners) if (h.finish) finishOf[h.number] = h.finish;

  const first = reviewParseCorner(raw[keys[0]]);
  const rows = keys.map((k) => reviewCornerRow(`${k[0]}角`, reviewParseCorner(raw[k]), field, byNumber, top3, true, '')).join('');
  // ゴールの段。着順順に並べ替えて同じ4区画へ流す。着順が無い馬（中止・失格）は載せない
  const goalEls = runners.filter((h) => h.finish).sort((a, b) => a.finish - b.finish)
    .map((h) => ({ sep: '', nums: [String(h.number)], lead: null }));
  const goal = goalEls.length ? reviewCornerRow('ゴール', goalEls, field, byNumber, top3, false, 'goal') : '';

  return `<div class="rv-corner"><div class="rv-cap">コーナー通過順位</div>
    <div class="rc-map"><div class="rc-field"><div class="rc-rail"></div>
      ${reviewCornerHead(first, field, finishOf)}${rows}${goal}</div></div>
    <details class="fold"><summary><span class="tri"></span>記号の見方</summary>
      <div class="fold-body"><table><tbody>
        <tr><th class="l">横の区画</th><td class="l">その段での位置。左が前。分け方は最初のコーナーと同じ式（1番手＝逃げ、あとは通過順÷出走頭数）</td></tr>
        <tr><th class="l">上の帯</th><td class="l">最初のコーナーでその位置にいた馬の結果。最高着順と3着内の頭数</td></tr>
        <tr><th class="l">かたまり</th><td class="l">1馬身未満で並んでいる馬群。内側の馬番から並べる</td></tr>
        <tr><th class="l">▸</th><td class="l">その馬群の中でいちばん前にいる馬</td></tr>
        <tr><th class="l">太い枠</th><td class="l">1〜3着の馬。上に着順を出す</td></tr>
      </tbody></table></div>
    </details></div>`;
}

// ラップ推移。縦軸は速いほど上（秒をそのまま上向きにすると直感と逆になる）
// ラップの折れ線グラフ（100-lap-compare-spec.md）。
// 1つのグラフに2本重ねる。紺＝今回、灰の破線＝同じコース・同じペースの平均。
// 目盛りは当然に共通で、**上にあるほど速いハロン**（91-specからの既定の向き）。
//
// 線だけをSVGで描き、文字（数値・軸・凡例）は全部HTMLに出す。SVGに文字を入れると
// viewBox の幅が画面幅に圧縮される分だけ文字も縮み、375pxの端末で実効5.2pxになって
// 読めなかった（2026-07-30に実測）。線は preserveAspectRatio="none" で伸ばし、
// vector-effect="non-scaling-stroke" で太さだけ一定に保つ。
const LAP_LINE_H = 104;   // 折れ線の描画高さ（px）
const LAP_Y0 = 13;        // 縦の使用範囲（％）。上下に数値ラベルの逃げを作る
const LAP_Y1 = 87;
const LAP_DENSE_N = 12;   // これ以上のハロン数は数値を小さめに詰める

// 距離が200の倍数でないコースは最初の区間だけ短い（例 1700m → 100m）。
// その1点を線に入れると縦の目盛りが引き伸ばされて残りの形が潰れるので、線からは外して
// 数値だけ注記に出す。コース別データページ（courses.js）と同じ扱い。
function lapLineChart(splits, avg, lapFirstM) {
  const n = splits.length;
  const skip = lapFirstM && lapFirstM !== 200 ? 1 : 0;
  const scaled = splits.slice(skip).concat(avg ? avg.slice(skip) : []);
  const lo = Math.min(...scaled) - 0.15;
  const hi = Math.max(...scaled) + 0.15;
  const span = (hi - lo) || 1;
  // 各ハロンは区間なので、点は区間の中央に置く（軸ラベル・差の行と桁がそろう）
  const xf = (i) => ((i + 0.5) / n) * 100;
  const yf = (v) => LAP_Y0 + ((v - lo) / span) * (LAP_Y1 - LAP_Y0);
  const pts = (vals) => vals.slice(skip)
    .map((v, k) => `${xf(k + skip).toFixed(2)},${yf(v).toFixed(2)}`).join(' ');

  const grid = splits.map((v, i) =>
    `<line x1="${xf(i).toFixed(2)}" y1="0" x2="${xf(i).toFixed(2)}" y2="100" class="rv-lgr"/>`).join('');
  const lines = (avg ? `<polyline points="${pts(avg)}" class="rv-lln avg"/>` : '')
    + `<polyline points="${pts(splits)}" class="rv-lln now"/>`;
  const dots = (vals, cls) => vals.slice(skip).map((v, k) =>
    `<i class="rv-ldt ${cls}" style="left:${xf(k + skip).toFixed(2)}%;top:${yf(v).toFixed(2)}%"></i>`).join('');
  // 数値は今回の線にだけ付ける。平均より速い（＝点が上）なら上に、遅いなら下に逃がす
  const vals = splits.slice(skip).map((v, k) => {
    const i = k + skip;
    const up = avg ? v <= avg[i] : true;
    return `<span class="rv-lvl ${up ? 'up' : 'dn'}" `
      + `style="left:${xf(i).toFixed(2)}%;top:${yf(v).toFixed(2)}%">${v.toFixed(1)}</span>`;
  }).join('');
  return `<div class="rv-lcw" style="height:${LAP_LINE_H}px">
      <svg class="rv-lcs" viewBox="0 0 100 100" preserveAspectRatio="none">${grid}${lines}</svg>
      ${avg ? dots(avg, 'avg') : ''}${dots(splits, 'now')}${vals}
    </div>
    <div class="rv-lbax">${splits.map((v, i) =>
    `<span${i < skip ? ' class="off"' : ''}>${i === 0 && skip ? `${lapFirstM}m` : i + 1}</span>`).join('')}</div>`;
}

function renderReviewLap(lap) {
  const splits = (lap && Array.isArray(lap.splits) ? lap.splits : [])
    .map(Number).filter((x) => !Number.isNaN(x));
  if (!lap || splits.length < 4) return '';
  const course = lap.course && Array.isArray(lap.course.lap)
    && lap.course.lap.length === splits.length ? lap.course : null;
  const avg = course ? course.lap.map(Number) : null;
  const dense = splits.length >= LAP_DENSE_N ? ' dense' : '';

  let legend = '<span class="rv-lgi now">今回</span>';
  if (avg) {
    const paceWord = { S: 'スロー', M: '平均', H: 'ハイ' }[course.pace] || null;
    const cname = `${escapeHtml(course.track)}${escapeHtml(course.surface)}${course.distance}m`;
    legend += `<span class="rv-lgi avg">コースの平均（${cname}・`
      + `${paceWord ? `${paceWord}ペースの` : ''}${course.races}レース）</span>`;
  }

  // 今回−平均。プラスは今回のほうが時間がかかった（遅い）ハロン
  const diffRow = avg ? `<div class="rv-ldf${dense}">${splits.map((v, i) => {
    const d = v - avg[i];
    return `<span>${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d).toFixed(1)}</span>`;
  }).join('')}</div>` : '';

  const firstM = course ? course.lap_first_m : null;
  const notes = [];
  if (firstM && firstM !== 200) {
    notes.push(`最初の${firstM}mは今回 ${splits[0].toFixed(1)}秒`
      + `${avg ? ` / 平均 ${avg[0].toFixed(1)}秒` : ''}。`
      + '区間の長さが他と違うので、線と縦の目盛りからは外しています');
  }
  notes.push(`前後半の差 ${lap.diff > 0 ? '+' : ''}${lap.diff.toFixed(1)}秒`
    + `（前半 ${lap.front.toFixed(1)}秒 / 後半 ${lap.back.toFixed(1)}秒）`);
  if (avg && course.races === 1) {
    notes.push('このコースのこのペースは今回の1レースだけなので、平均は今回とまったく同じ線になります');
  }
  if (!avg) {
    notes.push('コースの平均ラップは今回のコースを特定できないため出していません');
  }
  return `<div class="rv-lap${dense}">
    <div class="rv-lgd">${legend}</div>
    ${lapLineChart(splits, avg, course ? course.lap_first_m : null)}
    ${diffRow}
  </div>
  ${notes.map((t) => `<div class="rv-note">${t}</div>`).join('')}`;
}

// ===== 4.4a 着順表（95-finish-order-spec.md）=====
// netkeiba の結果表と同じ列・同じ順で並べる。1〜5着は常時、6着以下は折りたたみ。
// 値が1頭も無い列は列ごと落とす（"—"だけの列を作らない）。過去レースでは
// 厩舎（原簿に無い）や通過順（settle時にnetkeiba側が未記入）が落ちることがある。
const FO_TOP_N = 5;

const ABILITY_CLS = { '◎': 'm-hon', '○': 'm-tai', '▲': 'm-tan', '△': 'm-oku' };

// 出馬表の印列（markBadge20）と同じ並べ方。能力印を持つ地雷馬・穴馬は下に積む
function foMark(h) {
  const sub = h.bet_mark === '地雷'
    ? '<span class="mkb m-jir sub">地雷</span>'
    : (isAna(h) ? '<span class="mkb m-ana sub">穴</span>' : '');
  if (h.ability_mark) {
    const badge = `<span class="mkb ${ABILITY_CLS[h.ability_mark] || ''}">${escapeHtml(h.ability_mark)}</span>`;
    return sub ? `<span class="mkstack">${badge}${sub}</span>` : badge;
  }
  if (h.bet_mark === '地雷') return '<span class="mkb m-jir">地雷</span>';
  if (h.keshi) return '<span class="mkb m-kes">消</span>';   // mark-2.7（markBadge20 と同順）
  if (isAna(h)) return '<span class="mkb m-ana">穴</span>';
  return '';
}

// 1位=金 / 2位=銀 / 3位=銅。着順ボックス・勝率の配色（.ag.f1〜f3）と共通。
const MEDAL_CLS = { 1: 'f1', 2: 'f2', 3: 'f3' };

// "1:46.0" → 106.0 秒。"46.0"（1分未満・障害の "3:20.5" も同形）にも対応する。
// 数字以外が混じる値（中止・除外の行）は null を返して列から外す。
function timeToSec(text) {
  if (!text) return null;
  const m = /^(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(String(text).trim());
  if (!m) return null;
  return (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
}

// 着順表で使う人気。確定人気が正で、持っていない過去の公開分だけ予想時点の人気に戻す。
function foPop(h) {
  return h.final_popularity != null ? h.final_popularity : h.popularity;
}

// 各列 = { label, cls, has(h), cell(h, ctx) }。has を持たない列は常に出す。
const FO_COLS = [
  { label: '着', cls: 'fo-c1 num', cell: (h) => (h.finish != null ? h.finish : escapeHtml(h.finish_text || '—')) },
  // 枠番の列は持たない。枠の情報は馬番ボックスの色（frameClass）で示す。
  { label: '馬番', cls: 'fo-c2 num', cell: (h) => umaBox(h.number, h.gate, 'sm') },
  { label: '印', cls: 'fo-mk', has: (h) => !!h.ability_mark || h.bet_mark === '地雷' || isAna(h) || !!h.keshi, cell: foMark },
  { label: '馬名', cls: 'fo-nm', cell: (h) => escapeHtml(h.name) },
  { label: '性齢', cls: 'num sub', has: (h) => !!h.sex_age, cell: (h) => escapeHtml(h.sex_age || '—') },
  { label: '斤量', cls: 'num sub', has: (h) => h.weight_carried != null,
    cell: (h) => (h.weight_carried != null ? h.weight_carried.toFixed(1) : '—') },
  // 104-body-weight-live-spec.md §5.2: 当日馬体重＋前走比増減。位置は「斤量」の直後
  { label: '馬体重', cls: 'num sub', has: (h) => h.body_weight != null,
    cell: (h) => (h.body_weight == null ? '—'
      : `${h.body_weight}${h.body_weight_diff != null ? `(${h.body_weight_diff > 0 ? '+' : ''}${h.body_weight_diff})` : ''}`) },
  { label: '騎手', cls: 'sub', has: (h) => !!h.jockey, cell: (h) => escapeHtml(h.jockey || '—') },
  { label: 'タイム', cls: 'num fo-tm', has: (h) => !!h.finish_time,
    cell: (h) => escapeHtml(h.finish_time || '—') },
  { label: '着差', cls: 'num sub', has: (h) => !!h.margin,
    cell: (h) => (h.finish === 1 ? '' : escapeHtml(h.margin || '—')) },
  // 着差（netkeiba）は「1頭前との差」で単位も馬身。勝ち馬から何秒離れたかは自分で足し算
  // しないと分からないので、勝ち時計との差を秒で別列に出す（1着は空欄）。
  { label: '勝ち馬差', cls: 'num sub', has: (h, ctx) => ctx.winSec != null && !!h.finish_time,
    cell: (h, ctx) => {
      if (h.finish === 1) return '';
      const s = timeToSec(h.finish_time);
      if (s == null || ctx.winSec == null) return '—';
      const d = Math.round((s - ctx.winSec) * 10) / 10;
      return `<span title="勝ち馬とのタイム差">${d > 0 ? '+' : ''}${d.toFixed(1)}</span>`;
    } },
  // 人気は1・2・3番人気を金・銀・銅で塗る（セルの背景ではなく数字のボックス）
  // 隣の単勝が確定オッズなので、人気も確定人気（final_popularity）を出す。popularity は
  // 予想時点＝発走10分前のオッズ順で、並べると矛盾して見えていた（2026-08-01 中京3R:
  // 単勝10.1倍で6番人気）。final_popularity を持たない過去の公開分は popularity に戻す。
  { label: '人気', cls: 'num', has: (h) => foPop(h) != null,
    cell: (h) => (foPop(h) == null ? '—'
      : medalSpan(foPop(h), MEDAL_CLS[foPop(h)] || '', `${foPop(h)}番人気`)) },
  { label: '単勝', cls: 'num', has: (h) => h.final_odds != null,
    cell: (h) => (h.final_odds != null ? h.final_odds.toFixed(1) : '—') },
  // 上り3Fは速い順に金・銀・銅。同タイムは同じ色（重複を除いた値で順位を決める）
  { label: '上り3F', cls: 'num', has: (h) => h.last_3f != null,
    cell: (h, ctx) => {
      if (h.last_3f == null) return '—';
      const i = ctx.l3Top.indexOf(h.last_3f);
      return medalSpan(h.last_3f.toFixed(1), MEDAL_CLS[i + 1] || '', i >= 0 ? `上り3F ${i + 1}位` : '');
    } },
  { label: '通過', cls: 'num sub', has: (h) => !!h.passing, cell: (h) => escapeHtml(h.passing || '—') },
  { label: '厩舎', cls: 'sub', has: (h) => !!h.trainer, cell: (h) => escapeHtml(h.trainer || '—') },
  // 95-specの「馬体重」列（結果ページの文字列をそのまま出すもの）は 104-spec で
  // 斤量の直後の数値列に一本化した。settle が同じ int のキーへ埋めるので情報は失われない。
];

function renderFinishOrder(site) {
  const runners = (site.horses || []).filter((h) => !h.scratched && (h.finish != null || h.finish_text));
  if (!runners.length) return '';
  runners.sort((a, b) => (a.finish ?? 999) - (b.finish ?? 999) || a.number - b.number);

  const l3 = runners.map((h) => h.last_3f).filter((v) => typeof v === 'number');
  // 速い3タイム。同タイムが並んだ場合は1つの順位を分け合う（例: 37.7が2頭なら金2つ・次は銀）
  const ctx = { l3Top: [...new Set(l3)].sort((a, b) => a - b).slice(0, 3) };
  // 基準は勝ち時計だけ。1着のタイムが無いレースは他馬の時計を基準にせず、列ごと落とす
  const winner = runners.find((h) => h.finish === 1);
  ctx.winSec = winner ? timeToSec(winner.finish_time) : null;
  const cols = FO_COLS.filter((c) => !c.has || runners.some((h) => c.has(h, ctx)));

  const tr = (h) => {
    const cells = cols.map((c) => {
      const cls = `${c.cls || ''}${c.cellCls ? c.cellCls(h, ctx) : ''}`.trim();
      return `<td${cls ? ` class="${cls}"` : ''}>${c.cell(h, ctx)}</td>`;
    }).join('');
    return `<tr${h.finish === 1 ? ' class="fo-win"' : ''}>${cells}</tr>`;
  };
  const head = cols.map((c) => `<th>${c.label}</th>`).join('');
  const top = runners.slice(0, FO_TOP_N).map(tr).join('');
  const rest = runners.slice(FO_TOP_N);

  return `
    <div class="eyebrow">着順<span class="note">${site.race.field_size}頭立て</span></div>
    <div class="fo-scroll"><table class="fo">
      <thead><tr>${head}</tr></thead><tbody>${top}</tbody>
    </table></div>
    ${rest.length ? `<details class="fold fo-more"><summary><span class="tri"></span>${FO_TOP_N + 1}着以下も見る（${rest.length}頭）</summary>
      <div class="fold-body"><div class="fo-scroll"><table class="fo">
        <thead><tr>${head}</tr></thead><tbody>${rest.map(tr).join('')}</tbody></table></div></div>
    </details>` : ''}
  `;
}

// 固定2列（着・馬番）の left を実測で当てる。列幅は馬名や騎手名の長さで毎回変わるので、
// CSS に数値を書くと横スクロール時に隙間や重なりが出る（2026-07-28に実機で確認）。
// 折りたたみの中の表は開くまで幅0なので、開いたときにも呼ぶ。
function setupFinishOrder() {
  for (const table of document.querySelectorAll('table.fo')) {
    const row = table.querySelector('tbody tr');
    if (!row || row.cells.length < 2) continue;
    const w1 = row.cells[0].getBoundingClientRect().width;
    if (!w1) continue;
    table.style.setProperty('--fo-l2', `${w1}px`);
  }
  for (const d of document.querySelectorAll('details.fo-more')) {
    d.addEventListener('toggle', () => { if (d.open) setupFinishOrder(); }, { once: true });
  }
}

// 4タブの切り替え。描画は buildRace20Html が済ませてあるので、ここは表示の出し入れだけ。
//
// 呼ぶ順番が重要：この関数は main() の setup 群の最後に呼ぶ。それまで全パネルは
// 表示されたままで、.tabs-ready を付けた瞬間に初めて display:none が効き始める。
// これは setupFinishOrder() が着順表の1列目の幅を実測しており（上の関数・w1==0 だと
// 黙って諦める仕様）、隠れたパネルの中で走らせると固定2列がズレるため。
// JS がここまで到達しなかった場合は .tabs-ready が付かず、従来どおり縦一列で
// 全ブロックが読める状態に留まる（＝タブ化の失敗で情報が消えることはない）。
// 買い目タブのアキネーターを描き直す入口。setupAkinatorPanel が自分の rerender を入れる。
// 出馬表タブで自分の印を付けてから買い目タブへ来ると、アキネーターは前に描いたままなので、
// タブを開いた時に描き直して印を読み直させる（state は保つので、進んだところは戻らない）
let akRefresh = null;
// 手動シミュレーター側も同じ理由で描き直す（2026-09-07・自分の印を出すようになったため）。
// 選んだ馬（state.cols）は Simulator 側に残るので、組みかけの買い目は消えない
let simRefresh = null;

// ============================================================
// 128-spec: 買い目シート。画面の下に要約バーを貼り、押すと下から重なって開く（案C）。
// 保存・集計・描画は betsheet.js。ここは DOM への出し入れとイベントだけ。
// タブを移っても消えないので、バーは .race20 の外（body直下）に置く。
// ============================================================
const BS = { raceId: null, site: null, probs: null, heads: 0, oddsAll: null, open: [] };

function bsCtx() { return BS.site && BS.raceId; }

// バーは中身が変わるたびに描き直す。1本も無ければ要素ごと消す（場所を取らない）
function bsPaintBar() {
  if (!bsCtx()) return;
  let host = document.getElementById('bs-bar-host');
  const html = BetSheet.renderBar(BS.raceId, BS.site, BS.probs, BS.heads, BS.oddsAll);
  if (!html) { if (host) host.remove(); document.body.classList.remove('has-bsbar'); return; }
  if (!host) {
    host = document.createElement('div');
    host.id = 'bs-bar-host';
    document.body.appendChild(host);
  }
  host.innerHTML = html;
  document.body.classList.add('has-bsbar');
}

function bsPaintList() {
  const body = document.getElementById('bs-drawer-body');
  if (!body || !bsCtx()) return;
  body.innerHTML = BetSheet.renderList(BS.raceId, BS.site, BS.probs, BS.heads, BS.oddsAll, BS.open);
  const t = BetSheet.totals(BetSheet.load(BS.raceId), BS.site, BS.probs, BS.heads, BS.oddsAll);
  const sum = document.getElementById('bs-drawer-sum');
  if (sum) sum.innerHTML = `${t.points}<i>点</i>　${String(t.buy).replace(/\B(?=(\d{3})+$)/g, ',')}<i>円</i>`;
  // 141-spec: ipat-bookmark.html を開いた端末だけ「IPAT投票」を出す（他の閲覧者には出さない）
  const ip = document.getElementById('bs-ipat');
  if (ip) {
    const has = typeof IpatGo !== 'undefined' && t.lines > 0;
    const on = has && IpatGo.ready();
    ip.hidden = !has;
    // 登録していない端末には、設定のページへの小さな入口だけを出す（ホーム画面の Ans. には URL を打つ欄が無いため）
    ip.innerHTML = on ? '<button type="button" class="bs-ipat-go" data-ipat-go>IPAT投票</button>'
      : (has ? '<a class="bs-ipat-set" href="ipat-bookmark.html">即PATへ運ぶ設定 ›</a>' : '');
  }
}

function bsOpen() {
  const dr = document.getElementById('bs-drawer');
  if (!dr) return;
  bsPaintList();
  dr.hidden = false;
  document.body.classList.add('bs-locked');
}
function bsClose() {
  const dr = document.getElementById('bs-drawer');
  if (!dr) return;
  dr.hidden = true;
  document.body.classList.remove('bs-locked');
}

// 「シートに入れる」。1頭も選んでいなければ入れない（0点の行が溜まるだけなので）
function addCurrentToSheet(site, state) {
  if (!bsCtx()) return;
  const rows = Simulator.rowsFor(state, site, BS.probs, BS.heads, BS.oddsAll);
  if (!rows.length) { bsToast('馬を選んでから押してください'); return; }
  const r = BetSheet.add(BS.raceId, state, BetSheet.UNITS[0]);
  if (!r.ok) { bsToast(`シートは${BetSheet.MAX_LINES}本まで`); return; }
  bsPaintBar();
  bsToast(`シートに入れました（${rows.length}点）`);
}

// 入れた・入らなかったを1.6秒だけ知らせる。押した指の近く（バーの上）に出す
let bsToastTimer = null;
function bsToast(text) {
  let el = document.getElementById('bs-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'bs-toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(bsToastTimer);
  bsToastTimer = setTimeout(() => el.classList.remove('on'), 1600);
}

// 2026-09-08: 「買いレース」の付け外し。押した所だけ塗り替える（ページは描き直さない）
function setupBuyRace(site) {
  const btn = document.querySelector('[data-buyrace]');
  if (!btn || !site.race || !site.race.race_id) return;
  btn.addEventListener('click', () => {
    const on = toggleBuyRace(site.race.race_id);
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

function setupBetSheet(site, oddsAll) {
  if (typeof BetSheet === 'undefined') return;
  const built = Harville.buildProbs(site.horses);
  BS.raceId = site.race && site.race.race_id;
  BS.site = site; BS.probs = built.probs; BS.heads = built.heads; BS.oddsAll = oddsAll;
  BS.open = [];
  if (!BS.raceId) return;

  const dr = document.createElement('div');
  dr.id = 'bs-drawer';
  dr.hidden = true;
  dr.innerHTML = `<div class="bs-scrim" data-bs-close></div>
    <div class="bs-panel" role="dialog" aria-modal="true" aria-label="買い目シート">
      <div class="bs-head"><span>買い目シート</span>
        <span class="n" id="bs-drawer-sum"></span></div>
      <div class="bs-scroll" id="bs-drawer-body"></div>
      <div class="bs-ipat" id="bs-ipat" hidden></div>
    </div>`;
  document.body.appendChild(dr);
  // 右上の ✕ は外した。下に払うと閉じる（2026-10-10 ユーザー指示）。背景を押す・Esc でも閉じる
  swipeToClose(dr, '.bs-panel', bsClose, () => dr.querySelector('.bs-scrim'));

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-bs-bar]')) { bsOpen(); return; }
    if (e.target.closest('[data-bs-close]')) { bsClose(); return; }
    const del = e.target.closest('[data-bs-del]');
    if (del) { BetSheet.remove(BS.raceId, del.dataset.bsDel); bsPaintList(); bsPaintBar(); return; }
    const skip = e.target.closest('[data-bs-skip]');
    if (skip) { BetSheet.skipItem(BS.raceId, skip.dataset.id, skip.dataset.bsSkip, BS.site); bsPaintList(); bsPaintBar(); return; }
    const step = e.target.closest('[data-bs-step]');
    if (step) {
      BetSheet.stepUnit(BS.raceId, step.dataset.id, Number(step.dataset.bsStep));
      bsPaintList(); bsPaintBar(); return;
    }
    // 展開した表の1行の −／＋ と、「均等に」「払戻をそろえる」（2026-10-29 mockup-362）
    const istep = e.target.closest('[data-bs-istep]');
    if (istep) {
      BetSheet.stepItem(BS.raceId, istep.dataset.id, istep.dataset.k, Number(istep.dataset.bsIstep), BS.site);
      bsPaintList(); bsPaintBar(); return;
    }
    const al = e.target.closest('[data-bs-alloc]');
    if (al) {
      BetSheet.reshape(BS.raceId, al.dataset.id, al.dataset.bsAlloc, BS.site, BS.probs, BS.heads, BS.oddsAll);
      bsPaintList(); bsPaintBar(); return;
    }
    // シート全体の「均等に」「払戻をそろえる」（2026-12-24）
    const aa = e.target.closest('[data-bs-allocall]');
    if (aa) {
      BetSheet.reshapeAll(BS.raceId, aa.dataset.bsAllocall, BS.site, BS.probs, BS.heads, BS.oddsAll);
      bsPaintList(); bsPaintBar(); return;
    }
    const op = e.target.closest('[data-bs-open]');
    if (op) {
      const id = op.dataset.bsOpen;
      const i = BS.open.indexOf(id);
      if (i === -1) BS.open.push(id); else BS.open.splice(i, 1);
      bsPaintList(); return;
    }
    if (e.target.closest('[data-ipat-go]')) { IpatGo.go(BS.raceId, BS.site, bsToast); return; }
    if (e.target.closest('[data-bs-clear]')) {
      // 消すと戻せないので一度だけ確かめる
      if (window.confirm('シートの買い目をすべて消します。よろしいですか。')) {
        BetSheet.clear(BS.raceId); bsPaintList(); bsPaintBar();
      }
    }
  });
  // 金額を直接入れる（2026-10-18）。確定（キーボードの完了・欄の外を押す）で保存して描き直す。
  //   入れられない値（空・100円未満）は前の金額に戻す
  document.addEventListener('change', (e) => {
    const tot = e.target.closest('[data-bs-total]');
    if (tot) {
      const r = BetSheet.setTotal(BS.raceId, tot.value, BS.site, BS.probs, BS.heads, BS.oddsAll);
      if (!r.ok) bsToast(`${r.points}点あるので、予算は${r.min.toLocaleString('ja-JP')}円から`);
      bsPaintList(); bsPaintBar(); return;
    }
    const amt = e.target.closest('[data-bs-amt]');
    if (!amt) return;
    BetSheet.setUnit(BS.raceId, amt.dataset.bsAmt, amt.value, BS.site);
    bsPaintList(); bsPaintBar();
  });
  document.addEventListener('focusin', (e) => {
    const amt = e.target.closest('[data-bs-amt],[data-bs-total]');
    if (amt) amt.select();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') bsClose();
    if (e.key === 'Enter' && e.target.closest('[data-bs-amt],[data-bs-total]')) e.target.blur();
  });

  bsPaintBar();
}

// ── 読んでいた位置を覚えて戻す（2026-09-07）──────────────────────
// 戦績の面は18頭で 14,308px（375×812 の画面で17.6枚ぶん・中京11R の実測）ある。
// 印や新聞、他のタブへ寄り道して戻るたび先頭へ落とされると読み直しになるので、
// 面ごと・タブごとに「最後に読んでいた位置」を預けておき、戻った時にそこへ返す。
// キーは出馬表タブだけ面まで分ける（他のタブに面は無い）。
// 覚えるのはページを開いている間だけ。読み込み直したら先頭から始まる。
const RACE20_Y = new Map();
let race20Tab = null;                    // show() が入れる（RACE20_TAB_DEFAULT はこの下で定義）
let race20View = 'mark';                 // 出馬表タブでいま出している面。既定は印（mmBar と揃える）

function race20Key() {
  if (!race20Tab) return null;
  return race20Tab === 'shutuba' ? `shutuba:${race20View}` : race20Tab;
}

function race20SaveY() {
  const k = race20Key();
  if (k) RACE20_Y.set(k, window.scrollY);
}

// sticky で貼り付いている要素の「本来の位置」。貼り付いている間は
// getBoundingClientRect も offsetTop も貼り付いた先の値を返す
// （Chrome 実測 2026-09-07: scrollY=8000 のとき .tabbar の offsetTop も 8000）。
// 一瞬 static に戻して測る。sticky と static は同じ場所を同じだけ占めるので画面は動かない。
function race20NaturalTop(el) {
  const keep = el.style.position;
  el.style.position = 'static';
  const y = el.getBoundingClientRect().top + window.scrollY;
  el.style.position = keep;
  return y;
}

// 面の先頭＝切替バーが貼り付く位置。タブバーのぶんだけ上を空ける
function race20FaceTop(root) {
  // 2026-09-29: 切替バー（.mm-bar）を外し、タブは下に固定した。面の先頭＝出馬表タブの中身の先頭
  if (root.classList.contains('r26')) {
    const pn = root.querySelector('#pane-shutuba');
    return pn ? Math.max(0, pn.getBoundingClientRect().top + window.scrollY - 8) : 0;
  }
  const mb = root.querySelector('.mm-bar');
  if (!mb) return 0;
  const tb = root.querySelector('.tabbar');
  return Math.max(0, race20NaturalTop(mb) - (tb ? tb.getBoundingClientRect().height : 0));
}

// 貼り付ける切替バーの上位置を、タブバーの実測値で決める。
// 文言やフォントが変わって行が高くなっても追随させる（CSS 側の既定は 43px）。
function race20SyncBarTop(root) {
  const tb = root.querySelector('.tabbar');
  if (tb) root.style.setProperty('--mmtop', Math.round(tb.getBoundingClientRect().height) + 'px');
}

// 戻す。預けた位置が無ければ「その面・そのタブの先頭」へ。
// 先頭より上（まだ読み始めていない位置）に居るなら動かさない。
function race20RestoreY(topY) {
  const y = RACE20_Y.get(race20Key());
  if (y == null) {
    if (window.scrollY > topY) window.scrollTo(0, topY);
    return;
  }
  // 面ごとに本文の長さが違うので、いま行ける範囲に収める
  const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  window.scrollTo(0, Math.min(y, max));
}


function setupTabs20(site) {
  const root = document.querySelector('#race-content .race20');
  if (!root) return;
  const bar = root.querySelector('.tabbar');
  const panes = Array.from(root.querySelectorAll('.tabpane'));
  if (!bar || !panes.length) return;

  const show = (keyIn, pushHash) => {
    // #tab=course 等、実在しないパネルを指す場合は既定タブへ落とす（109-spec §2.2 縮退）
    const key = panes.some((p) => p.dataset.pane === keyIn) ? keyIn : RACE20_TAB_DEFAULT;
    for (const b of bar.querySelectorAll('.t20')) {
      const on = b.dataset.tab === key;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    for (const p of panes) p.classList.toggle('on', p.dataset.pane === key);
    root.dataset.tab = key;              // 2026-09-29: 紺の札の見立て・印／馬券は出馬表タブの時だけ出す（CSS）
    race20Tab = key;                     // 位置を預けるキーに使う（race20Key）
    // 回顧タブは開いた瞬間に初めて幅が確定するので測り直す（折りたたみと同じ理由）
    if (key === 'kaiko') setupFinishOrder();
    if (key === 'kaiko' && r26LaneFn) r26LaneFn();   // 2026-09-29: レースを再生は開いた時に幅が決まる
    // 111-spec: 出馬表で付けた印をアキネーターにも出すため、開くたびに描き直す
    if (key === 'kaime' && akRefresh) akRefresh();
    // 2026-09-08: シミュレーターは出馬表タブへ移ったので、そちらを開いた時に描き直す
    if (key === 'shutuba' && simRefresh) simRefresh();
    if (pushHash) history.replaceState(null, '', `${location.pathname}${location.search}#tab=${key}`);
  };

  bar.addEventListener('click', (e) => {
    const b = e.target.closest('.t20');
    if (!b || b.dataset.tab === race20Tab) return;
    race20SaveY();                       // 離れるタブに、いま読んでいた位置を預ける
    show(b.dataset.tab, true);
    // そのタブを前に読んでいればその位置へ、初めてなら先頭へ（上には戻しすぎない）。
    // 2026-09-07 まで、ここは貼り付いた .tabbar の rect を見ていたので条件が
    // 一度も成立せず、先頭に戻す処理が効いていなかった（race20NaturalTop で直した）。
    race20RestoreY(race20NaturalTop(bar));
  });
  // 共有リンクの #tab=... で直接そのタブを開く
  window.addEventListener('hashchange', () => show(race20TabFromHash(), false));

  root.classList.add('tabs-ready');
  document.body.classList.add('r26-page');   // 下に固定したタブのぶん、ページの下を空ける（CSS）
  race20SyncBarTop(root);
  show(race20TabFromHash(), false);
}

// 画面幅が変わると列幅も変わるので測り直す（縦横の切り替え・ウィンドウ幅の変更）
let foResizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(foResizeTimer);
  foResizeTimer = setTimeout(setupFinishOrder, 150);
  // タブバーが2行に折れると貼り付ける切替バーの位置も変わる
  const root = document.querySelector('.race20');
  if (root) race20SyncBarTop(root);
});

// 勝ち時計カードの2行目（91-race-review-spec.md §7-3）。
// 「この条件」＝ 競馬場・馬場・距離・クラス・馬場状態・季節に加えて、その日その場の
// 馬場の速さまで引いた後という意味。根拠の数字（基準タイム・馬場差）は画面に出さない。
function winningTimeNote(ev) {
  if (!ev || !ev.label) return '';
  // 評価語は1行目に独立させる。同じ行に続けると幅128pxのカードで数字の途中で折れる
  const d = Math.abs(ev.faster_by_sec);
  const word = `<b>${escapeHtml(ev.label)}</b><br>`;
  if (d < 0.05) return { html: `${word}この条件の平均どおり` };
  const dir = ev.faster_by_sec > 0 ? '速い' : '遅い';
  return { html: `${word}この条件の平均より<span class="rv-nw">${d.toFixed(1)}秒${dir}</span>` };
}

function renderReviewSection(site) {
  const review = site.review;
  const race = review.race || {};
  const result = site.result || {};
  const byNumber = {};
  for (const h of site.horses) byNumber[h.number] = h;
  const top3 = {};
  for (const t of (result.top3 || [])) top3[t.number] = t.finish;

  // ── 1. どんなレースだったか ──
  // 「レースの型」は6マス（ペース × 勝ち馬の1コーナーの位置）で、馬名ポップアップの
  // 「レースの型べつ成績」と同じ呼び名・同じ切り方（keiba_review.race_type_result）。
  // **隣の「決着」とは別の見方**（あちらは上位3頭の4角平均位置）なので、
  // 「差し有利 × 前が楽に残る」のように食い違うことがある。注記を facts の下に出す。
  const rtype = race.race_type || {};
  const facts = [
    ['ペース', race.pace && race.pace.act ? paceWord(race.pace.act) : '—',
      race.pace && race.pace.hit === false ? `${paceWord(race.pace.pred)}と読んでいた` : (race.pace && race.pace.hit ? '読みと一致' : ''),
      race.pace ? race.pace.hit : null],
    ['決着', race.bias && race.bias.act ? race.bias.act : '—',
      race.bias && race.bias.pred ? `${race.bias.pred}と読んでいた` : '',
      race.bias ? race.bias.hit : null],
    // 型が無いのは 2026-09-01 より前に回顧を作ったページ。「—」のカードを出さず、
    // カードごと消す（93-spec §7「過去に公開済みのレースは再生成しない」）
    ...(rtype.act_label ? [['レースの型', rtype.act_label,
      rtype.hit === false && rtype.pred_label ? `${rtype.pred_label}と読んでいた`
        : (rtype.hit ? '読みと一致' : ''),
      rtype.hit, 'long']] : []),
    ['ラップ', race.lap ? race.lap.label : '—', '', null],
    ['勝ち時計', race.winning_time || '—', winningTimeNote(race.winning_time_eval), null],
  ].map(([lbl, val, sub, ok, cls]) => `<div class="rv-fact${ok === false ? ' bad' : ''}">
      <div class="rv-fl">${escapeHtml(lbl)}</div>
      <div class="rv-fv${cls ? ` ${cls}` : ''}">${escapeHtml(String(val))}</div>
      <div class="rv-fs">${sub && sub.html ? sub.html : escapeHtml(sub || '')}</div></div>`).join('');
  const factsNote = rtype.act_label
    ? '<div class="rv-fnote">レースの型は、ペースと勝ち馬が1コーナーを何番手で通ったかの'
      + '組み合わせです（6通り）。決着の欄は上位3頭の4角平均の位置で、別の見方です</div>'
    : '';

  // ── 2. 印と買い目 ──
  // 印をつけた馬を ◎○▲△ の順に1本の配列にする。サマリーのバッジ列と下のカードで
  // 同じ順序・同じ母数を使い、表示と件数がずれないようにする
  const marked = ['◎', '○', '▲', '△'].flatMap((mk) =>
    site.horses.filter((h) => h.ability_mark === mk && !h.scratched).map((h) => ({ mk, h })));
  const markInTop3 = marked.filter(({ h }) => h.finish && h.finish <= 3).length;
  const markCards = marked.map(({ mk, h }) => {
    const good = h.finish && h.finish <= 3;
    return `<div class="rv-mc${good ? ' hit' : ''}"><div class="rv-mk">${mk}</div>
      <div class="rv-mb">${umaBox(h.number, h.gate, 'sm')}${escapeHtml(h.name)}<br>
      <span class="rv-s">${foPop(h) ?? '—'}人気</span></div>
      <div class="rv-mf">${h.finish ?? '—'}<span class="rv-u">着</span></div></div>`;
  }).join('');
  // 印の的中サマリー。件数だけの1行だと「どの印が来たか」はカードを1枚ずつ読む
  // 必要があったので、印を横に並べて3着以内を緑で塗る
  const markBand = marked.map(({ mk, h }) => {
    const good = h.finish && h.finish <= 3;
    return `<div class="rv-sb${good ? ' ok' : ''}"><span class="m">${mk}</span>`
      + `<span class="f">${h.finish ? `${h.finish}着` : '—'}</span></div>`;
  }).join('');
  const land = (site.verification || {}).landmine_result || {};
  const landCards = Object.keys(land).sort((a, b) => Number(a) - Number(b)).map((num) => {
    const lr = land[num]; const h = byNumber[num] || {};
    return `<div class="rv-mc lm${lr.ok ? ' hit' : ' ng'}"><div class="rv-mk sm">地雷</div>
      <div class="rv-mb">${umaBox(Number(num), h.gate, 'sm')}${escapeHtml(h.name ?? '')}<br>
      <span class="rv-s">${foPop(h) ?? '—'}人気　${lr.ok ? '読みどおり飛んだ' : '飛ばずに好走'}</span></div>
      <div class="rv-mf">${lr.finish}<span class="rv-u">着</span></div></div>`;
  }).join('');
  // 穴は地雷の裏返しで、3着以内に来たら成功。「危ないと見た馬」と対になる枠として並べる
  const ana = (site.verification || {}).ana_result || {};
  const anaCards = Object.keys(ana).sort((a, b) => Number(a) - Number(b)).map((num) => {
    const ar = ana[num]; const h = byNumber[num] || {};
    return `<div class="rv-mc ana${ar.ok ? ' hit' : ' ng'}"><div class="rv-mk sm ana">穴</div>
      <div class="rv-mb">${umaBox(Number(num), h.gate, 'sm')}${escapeHtml(h.name ?? '')}<br>
      <span class="rv-s">${foPop(h) ?? '—'}人気　${ar.ok ? '読みどおり走った' : '走らなかった'}</span></div>
      <div class="rv-mf">${ar.finish != null ? ar.finish : '—'}<span class="rv-u">着</span></div></div>`;
  }).join('');
  const bets = (site.bets || []).map((b) => {
    const combo = (b.combination || []).join('-');
    return `${escapeHtml(b.type)} ${combo}　${fmtYen(b.stake)} → ` +
      (b.hit ? `<b class="rv-ok">的中 ${fmtYen(b.payout)}</b>` : '<b class="rv-ng">外れ</b>');
  }).join('<br>');
  const payoutRows = Object.entries(result.payouts || {}).map(([type, val]) => {
    const list = Array.isArray(val) ? val : [val];
    const label = payoutTypeLabel(type);
    const line = list.map((p) => `${comboBoxes(label, p.combination, byNumber)} ${fmtYen(p.payout)}${p.popularity ? `（${p.popularity}人気）` : ''}`).join(' ／ ');
    return `<tr><th class="l">${escapeHtml(label)}</th><td class="l">${line}</td></tr>`;
  }).join('');
  // 2026-09-07: 「評価N番手」の土台を出馬表と同じ dispScore（勝率モデルの換算点）に揃えた。
  // それまでは h.rank（8観点の合計順位）で、印も出馬表の点数も勝率順なのにここだけ別の
  // 並びだった（例: 202609040212 の13番フェンダーは勝率では8番手なのに「評価12番手」と出る）。
  // win_score を持たない 2026-08-12 より前のレースは dispScore が total に落ちるので、
  // 過去ページの表示は従来のまま変わらない。
  const evalRankByNumber = {};
  [...site.horses]
    .filter((h) => dispScore(h) !== null && dispScore(h) !== undefined)
    .sort((a, b) => (dispScore(b) - dispScore(a)) || (a.number - b.number))
    .forEach((h, i) => { evalRankByNumber[h.number] = i + 1; });
  const evalRank = (h) => evalRankByNumber[h.number];
  const live = site.horses.filter((h) => !h.scratched && evalRank(h) && h.finish);
  const under = live.filter((h) => evalRank(h) >= 7 && h.finish <= 3)
    .sort((a, b) => (evalRank(b) - b.finish) - (evalRank(a) - a.finish)).slice(0, 2);
  const over = live.filter((h) => evalRank(h) <= 3 && h.finish >= 8)
    .sort((a, b) => (b.finish - evalRank(b)) - (a.finish - evalRank(a))).slice(0, 2);
  const gapList = (rs, word, cls) => (rs.length ? `<div class="rv-blk ${cls}"><div class="rv-bh">${word}</div><ul>${
    rs.map((h) => `<li>${umaBox(h.number, h.gate, 'sm')}${escapeHtml(h.name)}<span class="rv-ls">評価${evalRank(h)}番手 → ${h.finish}着</span></li>`).join('')}</ul></div>` : '');

  // ── 3. 気になった馬 ──
  const notes = (review.horses || []).map((c) => {
    const detail = [];
    if (c.passing) detail.push(`通過 ${escapeHtml(c.passing)}`);
    if (c.last_3f_rank === 1) detail.push('上がりは最も速い');
    else if (c.last_3f_rank && c.last_3f_rank <= 5) detail.push(`上がりは${c.last_3f_rank}番目に速い`);
    const so = (c.notes || []).filter(Boolean).map((x) => `<div class="rv-so">${escapeHtml(x)}</div>`).join('');
    return `<div class="rv-nc"><div class="rv-nh">${umaBox(c.number, c.gate, 'sm')}<b>${escapeHtml(c.name)}</b>
      <span class="rv-nf">${escapeHtml(c.finish_text || `${c.finish}着`)}</span>
      <span class="rv-np">${c.popularity ?? '—'}人気</span></div>
      <div class="rv-nb">${escapeHtml((c.labels || []).join(' ／ '))}</div>
      ${detail.length ? `<div class="rv-note">${detail.join('　')}</div>` : ''}${so}</div>`;
  }).join('');

  return `
    ${renderFinishOrder(site)}

    <div class="eyebrow">どんなレースだったか</div>
    ${race.lead ? `<div class="rv-lead">${escapeHtml(race.lead)}</div>` : ''}
    <div class="rv-facts">${facts}</div>
    ${factsNote}
    ${renderReviewLap(race.lap)}
    ${renderReviewCorners(site, byNumber, top3)}

    <div class="eyebrow">印と買い目</div>
    ${marked.length ? `<div class="rv-msum"><div class="rv-sbs">${markBand}</div>
      <div class="rv-sres">3着以内 <b>${markInTop3}</b>/${marked.length}頭</div></div>` : ''}
    <div class="rv-mcs">${markCards}</div>
    ${landCards ? `<div class="rv-summ">危ないと見た馬</div><div class="rv-mcs">${landCards}</div>` : ''}
    ${anaCards ? `<div class="rv-summ">走ると見た人気薄</div><div class="rv-mcs">${anaCards}</div>` : ''}
    ${bets ? `<div class="rv-betline">${bets}</div>` : '<div class="rv-betline">買い目なし（見送り）</div>'}
    ${payoutRows ? `<table class="rv-pay"><tbody>${payoutRows}</tbody></table>` : ''}
    ${gapList(under, '低く見ていたのに上位に来た馬', 'up')}
    ${gapList(over, '高く買っていたのに負けた馬', 'down')}

    ${notes ? `<div class="eyebrow">気になった馬</div>${notes}` : ''}
  `;
}

function paceWord(c) {
  return { H: 'ハイ', M: '平均', S: 'スロー' }[c] || (c ?? '—');
}

// ===== ①全頭評価表 =====
function renderAllHorsesTable(site) {
  const v11 = site.schema_version === 'keiba-log-1.1';
  const rows = [...site.horses]
    .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999))
    .map((h) => {
      if (h.scratched) {
        return `<tr class="scratched"><td>${h.rank ?? '—'}</td><td>${umaBox(h.number, h.gate)}</td><td class="name">${escapeHtml(h.name)}</td><td colspan="4">取消</td></tr>`;
      }
      const rowCls = h.ability_mark ? ' class="pred"' : '';
      const extraChips = v11
        ? `${h.role ? roleChip(h.role) : ''}${h.bet_mark === '地雷' ? mineChip() : ''}${marketEvalChip(h.market_eval)}`
        : '';
      return `
        <tr${rowCls}>
          <td>${h.rank ?? '—'}</td>
          <td>${umaBox(h.number, h.gate)}</td>
          <td class="name ${markNameClass(h.ability_mark)}">${markSlot(h.ability_mark)}${escapeHtml(h.name)}${extraChips}</td>
          <td>${fmtNum(dispScore(h), 1)}</td>
          <td>${h.odds ?? '—'}</td>
          <td>${h.popularity ?? '—'}</td>
          <td class="conf">${h.confidence ?? '—'}</td>
        </tr>
      `;
    })
    .join('');
  return `
    <details class="fold">
      <summary><span class="tri"></span>全頭評価表<span class="cnt">${site.horses.length}頭</span></summary>
      <div class="fold-body">
        <table class="fixed">
          <colgroup><col style="width:8%"><col style="width:8%"><col style="width:33%">
            <col style="width:13%"><col style="width:14%"><col style="width:9%"><col style="width:15%"></colgroup>
          <thead><tr><th>順</th><th>番</th><th class="l">馬名</th><th>総合</th><th>オッズ</th><th>人気</th><th>信頼</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="scrollnote">※ 印は馬名の色で判別（◎ネイビー→△薄グレー）。全${site.horses.length}頭を掲載（総合スコア順）</div>
      </div>
    </details>
  `;
}

// ===== ②勝率・期待値表 =====
function evChip(ev) {
  if (ev === null || ev === undefined) return '—';
  if (ev >= 3.00) return '<span class="chip under">大幅過小</span>';
  if (ev >= 0.10) return '<span class="chip under">過小</span>';
  if (ev > -0.10) return '<span class="chip fair">妥当</span>';
  return '<span class="chip over">過剰</span>';
}

function renderEvTable(site) {
  if (site.prediction.odds_basis === 'オッズ未取得') {
    return `
      <details class="fold">
        <summary><span class="tri"></span>勝率・期待値表</summary>
        <div class="fold-body">オッズ未取得のため期待値なし</div>
      </details>
    `;
  }
  const horses = [...site.horses]
    .filter((h) => !h.scratched)
    .sort((a, b) => {
      if (b.estimated_prob === a.estimated_prob) return (a.rank ?? 999) - (b.rank ?? 999);
      if (a.estimated_prob === null || a.estimated_prob === undefined) return 1;
      if (b.estimated_prob === null || b.estimated_prob === undefined) return -1;
      return b.estimated_prob - a.estimated_prob;
    });
  const maxEv = horses.reduce((max, h) => (h.ev !== null && h.ev !== undefined && (max === null || h.ev > max) ? h.ev : max), null);

  const rows = horses.map((h) => {
    const evCls = h.ev === null || h.ev === undefined ? '' : h.ev >= 0 ? 'value-pos' : 'value-neg';
    const hlCls = maxEv !== null && h.ev === maxEv ? ' cell-hl' : '';
    const evText = h.ev === null || h.ev === undefined ? '—' : fmtSignedPercent(h.ev, 0);
    return `
      <tr${h.ability_mark ? ' class="pred"' : ''}>
        <td class="name ${markNameClass(h.ability_mark)}">${markSlot(h.ability_mark)}${umaBox(h.number, h.gate, 'sm')} ${escapeHtml(h.name)}</td>
        <td>${fmtPercent(h.estimated_prob, 0)}</td>
        <td class="sep">${h.fair_odds !== null && h.fair_odds !== undefined ? h.fair_odds.toFixed(1) : '—'}</td>
        <td class="sep">${h.odds ?? '—'}</td>
        <td class="sep ${evCls}${hlCls}">${evText}</td>
        <td class="l sep">${evChip(h.ev)}</td>
      </tr>
    `;
  }).join('');

  return `
    <details class="fold">
      <summary><span class="tri"></span>勝率・期待値表<span class="cnt">${horses.length}頭</span></summary>
      <div class="fold-body">
        <table class="fixed" style="font-size:12px">
          <colgroup><col style="width:37%"><col style="width:8%"><col style="width:11%">
            <col style="width:11%"><col style="width:16%"><col style="width:17%"></colgroup>
          <thead><tr><th class="l">馬名</th><th>勝率</th><th class="sep">適正</th><th class="sep">現在</th>
            <th class="sep">期待値</th><th class="l sep">評価</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="scrollnote">勝率＝推定勝率／適正・現在＝オッズ／期待値＝期待収益率。適正＜現在なら妙味（緑）。順位は勝率順のため省略</div>
      </div>
    </details>
  `;
}

// ===== ③展開・レース分析 =====
function renderOverviewFold(site) {
  const md = site.sections && site.sections.overview_md;
  return `
    <details class="fold">
      <summary><span class="tri"></span>展開・レース分析</summary>
      <div class="fold-body"><div class="prose">${renderMarkdown(md)}</div></div>
    </details>
  `;
}

// ===== ④個別評価 =====
function splitHorsesMd(md) {
  const idx = md.search(/^### /m);
  if (idx === -1) return { preamble: md, blocks: [] };
  const preamble = md.slice(0, idx);
  const blocks = md.slice(idx).split(/\n(?=### )/).map((chunk) => {
    const m = chunk.match(/^### (\d+)\.\s*([^（(\n]+)[（(]?([^）)\n]*)/);
    return {
      number: m ? Number(m[1]) : null,
      name: m ? m[2].trim() : '',
      meta: m ? m[3].trim() : '',
      body: chunk.replace(/^### .*\n?/, ''),
    };
  });
  return { preamble, blocks };
}

function renderHorsesFold(site) {
  const md = site.sections && site.sections.horses_md;
  const detailCount = site.horses.filter((h) => h.detail_target).length;
  if (!md) {
    return `
      <details class="fold">
        <summary><span class="tri"></span>個別評価<span class="cnt">詳細${detailCount}頭</span></summary>
        <div class="fold-body"></div>
      </details>
    `;
  }
  const { preamble, blocks } = splitHorsesMd(md);
  const byNumber = {};
  for (const h of site.horses) byNumber[h.number] = h;
  const v11 = site.schema_version === 'keiba-log-1.1';

  if (v11) {
    const markOrder = { '◎': 0, '○': 1, '▲': 2, '△': 3 };
    const roleOrder = { '軸': 0, '相手': 1, '穴': 2 };
    blocks.sort((a, b) => {
      const ha = byNumber[a.number] || {};
      const hb = byNumber[b.number] || {};
      const ma = ha.ability_mark in markOrder ? markOrder[ha.ability_mark] : 9;
      const mb = hb.ability_mark in markOrder ? markOrder[hb.ability_mark] : 9;
      if (ma !== mb) return ma - mb;
      const ra = ha.role in roleOrder ? roleOrder[ha.role] : 9;
      const rb = hb.role in roleOrder ? roleOrder[hb.role] : 9;
      if (ra !== rb) return ra - rb;
      return (ha.rank ?? 999) - (hb.rank ?? 999);
    });
  }

  let body;
  if (!blocks.length) {
    body = `<div class="prose">${renderMarkdown(md)}</div>`;
  } else {
    const preambleHtml = preamble.trim() ? `<div class="prose">${renderMarkdown(preamble)}</div>` : '';
    const blocksHtml = blocks.map((b) => {
      const h = byNumber[b.number];
      const heading = h
        ? `${markBadge(h.ability_mark)}${umaBox(b.number, h.gate, 'sm')} ${escapeHtml(b.name)} <span class="meta">${escapeHtml(b.meta)}</span><span class="sc">${fmtNum(dispScore(h), 1)} / ${h.popularity ?? '—'}人気</span>`
        : escapeHtml(b.name);
      const bodyHtml = `<div class="prose">${renderMarkdown(b.body)}</div>`;
      if (v11) {
        return `
          <details class="subfold">
            <summary><span class="tri"></span>${heading}</summary>
            <div class="fold-body">${bodyHtml}</div>
          </details>
        `;
      }
      return `
        <details class="subfold">
          <summary><span class="tri"></span>${heading}</summary>
          <div class="fold-body">${bodyHtml}</div>
        </details>
      `;
    }).join('');
    body = preambleHtml + blocksHtml;
  }

  return `
    <details class="fold">
      <summary><span class="tri"></span>個別評価<span class="cnt">詳細${detailCount}頭</span></summary>
      <div class="fold-body">${body}</div>
    </details>
  `;
}

// ===== ⑤予想が外れるとしたら =====
function renderCounterFold(site) {
  const md = site.sections && site.sections.counter_md;
  return `
    <details class="fold">
      <summary><span class="tri"></span>予想が外れるとしたら<span class="cnt">弱点・崩れる条件</span></summary>
      <div class="fold-body"><div class="prose rev">${renderMarkdown(md)}</div></div>
    </details>
  `;
}

// ===== ⑥ 買い目シミュレーター（17-odds-master-spec.md §6）=====
// 計算はすべて Harville（assets/harville.js・T1）を呼ぶ。ここでは数式を書かない。
//
// 「A. 印馬のおすすめ（自動）」は撤去した（2026-07-27）。EV = 自前の確率 × オッズ だが、
// 自前の確率は市場オッズより当たらないと実測済み（期間外logloss 1.9928 vs 市場1.9594）。
// つまり「EV>1.0」は「自前の確率がオッズと食い違った」＝こちらの読み違いが大きい買い目を
// 選び出す逆選択になっており、単勝EV買いの実測ROIは0.653（全馬ベタ買いより悪い）。
// 加えて、下のアキネーターはEVを出さず当たる確率・払戻のはばで語る設計のため、同一画面で
// 矛盾していた。Harville.recommend() はこのブロック専用だったが harville.js は不変更契約の
// ため残置（未使用）。

function renderOddsMasterSection(site, oddsAll) {
  const built = Harville.buildProbs(site.horses);
  if (built.heads === 0) return ''; // F1: 全馬勝率null等 → セクションごと非表示

  const tsSource = oddsAll && (oddsAll.official_datetime || oddsAll.fetched_at);
  const tsLabel = tsSource ? `<span class="cnt">${fmtDateTimeShort(tsSource)}時点のオッズ</span>` : '';
  const openAttr = oddsAll ? ' open' : '';
  // 88-akinator-spec.md §7: schema_version odds_all-1.x かつ単勝以外に発売中オッズがある場合のみ表示
  const hasAki = (typeof Akinator !== 'undefined' && Akinator.eligible(oddsAll));
  // 2026-09-08: 「自分で組む」は出馬表タブの4つ目の面（馬券）へ移した。ここに残るのは
  // 「質問で決める」だけなので、2択の切り替えバー（om-tabs）は外した。
  // 同じ表を2か所に出さない（買い目タブからは消す・ユーザー決定）。
  // アキネーターが出せないレースでは、この折りたたみごと出さない。
  const panels = hasAki
    ? '<div id="ak-panel-body" class="om-pane active" role="tabpanel"></div>' : '';

  return `
    <details class="fold om-fold"${openAttr}>
      <summary><span class="tri"></span>買い目シミュレーター${tsLabel}</summary>
      <div class="fold-body">
        ${panels}
      </div>
    </details>
  `;
}

// 45-spec §2.12: 手動シミュレーター(Block B)の描画・stateは Simulator（assets/simulator.js）に一任。
// ここではDOM書き込みとイベント委譲のみ（クリック/change委譲は #om-panel-body に集約）。
// 戻り値は買い目アキネーター（下のsetupAkinatorPanel）から本線を流し込むための橋渡し。
// F1相当でセクション自体が無い場合はnullを返す。
function setupOddsMasterPanel(site, oddsAll) {
  const body = document.getElementById('om-panel-body');
  if (!body) return null;

  const built = Harville.buildProbs(site.horses);
  const probs = built.probs;
  const heads = built.heads;
  const state = Simulator.initialState();

  function rerender() {
    // markBadge20 は race.js のIIFEの中にあってグローバルに出ていないので、ここで渡す
    // 発走前は、馬券の表の見出しの「オッズ」も出馬表と同じ更新ボタンにする（2026-10-10 ユーザー「ここにもオッズ更新ボタンを入れたい」）
    const oddsBtn = site.status === 'prediction' && body.closest('.race20') ? oddsRfHtml() : '';
    body.innerHTML = Simulator.renderBlockB(site, probs, heads, oddsAll, state, { aiMark: markBadge20, oddsBtn });
  }

  body.addEventListener('click', (ev) => {
    // 2026-09-08: 自分の印は読むだけ（押しても何も起きない）。押す先は馬名に一本化し、
    // 戦績のポップアップ（#pop-N）を開く。ポップアップは .race20 直下にあり、
    // [data-pop] の受け口も .race20 なので、ここでは何もしないで通す。
    // 128-spec: いま組んでいるものをシートへ。state は betsheet.js が写しを取る
    if (ev.target.closest('[data-sim-add]')) { addCurrentToSheet(site, state); return; }
    if (Simulator.handleClick(state, ev.target)) rerender();
  });
  body.addEventListener('change', (ev) => {
    if (Simulator.handleChange(state, ev.target)) rerender();
  });

  rerender();
  // 出馬表で印を付け替えてから買い目タブへ戻る動きに追いつかせる（アキネーターの akRefresh と同じ理由）
  simRefresh = rerender;

  return {
    applyPlan(plan) {
      Simulator.applyPlan(state, plan);
      rerender();
      // smooth はタブを切り替えた直後の位置戻しと競合して届かない（2026-09-07 実測）
      body.scrollIntoView({ behavior: 'auto', block: 'start' });
    },
  };
}

// 88-akinator-spec.md T9: 買い目アキネーターのマウント・イベント委譲。描画・stateは
// Akinator（assets/akinator.js）に一任。テキスト入力(予算)とスライダーのドラッグ中だけは
// フォーカス/カーソル位置を保つため、全体rerenderせずピンポイントでDOMを更新する。
// 2026-09-08: fold の中が「質問で決める」1つになったので、om-tabs の切り替え配線
// （setupOddsMasterTabs）は削除した。

// 買い目アキネーターの「シミュレーターに入れる」から呼ぶ。
// 2026-09-08: 行き先が出馬表タブの「馬券」の面になった。タブと面を続けて切り替える。
function switchToSimulatorTab() {
  const tab = document.querySelector('.race20 .t20[data-tab="shutuba"]');
  if (tab && !tab.classList.contains('on')) tab.click();
  const view = document.querySelector('.race20 [data-view="baken"]');
  if (view && !view.classList.contains('on')) view.click();
}

function setupAkinatorPanel(site, oddsAll, simCtl) {
  const body = document.getElementById('ak-panel-body');
  if (!body) return; // §7の縮退条件を満たさない場合はDOM自体が無い

  const ctx = Akinator.init(site, oddsAll);
  const state = Akinator.initialState();

  function rerender() {
    body.innerHTML = Akinator.render(ctx, state);
    const bi = document.getElementById('ak-budget-input');
    if (bi) {
      bi.focus();
      bi.setSelectionRange(bi.value.length, bi.value.length);
    }
  }

  body.addEventListener('click', (ev) => {
    const result = Akinator.handleClick(ctx, state, ev.target);
    if (!result) return;
    // 2026-09-08: 行き先が別タブ（出馬表の馬券の面）になったので、**先に切り替えてから**流し込む。
    // 逆にすると、隠れている間に scrollIntoView が走って何も動かない
    if (result.plan && simCtl) { switchToSimulatorTab(); simCtl.applyPlan(result.plan); }
    rerender();
  });

  body.addEventListener('input', (ev) => {
    if (ev.target && ev.target.id === 'ak-budget-input') {
      Akinator.setInputRaw(state, ev.target.value);
      const parsed = document.getElementById('ak-budget-parsed');
      if (parsed) parsed.innerHTML = Akinator.budgetPreviewHtml(ctx, state);
      const goBtn = body.querySelector('[data-ak-go-input]');
      if (goBtn) goBtn.disabled = !Akinator.parseYen(state.inputRaw);
      return;
    }
    if (ev.target && ev.target.id === 'ak-memo-input') {
      Akinator.setMemo(ctx, state, ev.target.value);   // 107 §2.4: 再描画しない（入力を邪魔しない）
      return;
    }
    if (ev.target && ev.target.matches && ev.target.matches('[data-ak-w]')) {
      const lbl = document.getElementById('ak-w-' + ev.target.dataset.akW);
      if (lbl) lbl.textContent = ev.target.value;
    }
  });

  body.addEventListener('change', (ev) => {
    if (ev.target && ev.target.matches && ev.target.matches('[data-ak-w]')) {
      Akinator.setPkgW(state, ev.target.dataset.akW, Number(ev.target.value));
      rerender();
    }
  });

  body.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target && ev.target.id === 'ak-budget-input') {
      const goBtn = body.querySelector('[data-ak-go-input]');
      if (goBtn && !goBtn.disabled) goBtn.click();
    }
  });

  // 買い目タブを開いた時に自分の印を読み直させる（setupTabs20 から呼ぶ）。
  // 文字入力中の再描画はここに含めない（タブ切替でしか呼ばれない）
  akRefresh = rerender;

  rerender();
}

// ===== 完全Python化2.0（schema_version: keiba-log-2.0）描画パス =====
// T9〜T12。既存関数は一切呼ばない・変更しない（23-fullpython-fe-spec.md）。
// gradeClass/gradeDispは app.js（共通層）に移設（45-spec §2.8: 手動シミュレーターの評価バッジが
// 既存の評価体系に合わせて参照するため。呼び出しは従来どおりグローバル解決される）。

// 枠順の等級（2026-08-27）。倍率＝その枠の複勝率 ÷ そのコースの全枠平均。
// 刻みは全国106コース×8枠のうち走数100以上の603件を5等分した値。
// 脚質は4つの範囲がずれていて刻みを分けたが、枠は8つとも同じ「1頭あたりの複勝率」
// なので共通の1本で足りる（最小0.30・最大2.00の1つの分布）。
const GATE_CUTS = [0.889, 0.974, 1.034, 1.106];
const GATE_GRADES = ['D', 'C', 'B', 'A', 'S'];

function gateGrade(ratio) {
  if (ratio == null) return null;
  for (let i = 0; i < GATE_CUTS.length; i += 1) {
    if (ratio < GATE_CUTS[i]) return GATE_GRADES[i];
  }
  return GATE_GRADES[GATE_GRADES.length - 1];
}

function ratioClass(ratio) {
  if (ratio >= 1.15) return 'b1';
  if (ratio >= 1.05) return 'b2';
  if (ratio > 0.95) return 'b3';
  if (ratio > 0.85) return 'b4';
  return 'b5';
}

// data/upset_bands.json（132-spec）。読めなかったときは null のまま動く
let BANDS = null;

// このレースの予想が過去どれだけ当たっていたかを引く（132-spec）。
// 帯の切り方は keiba_sitestats.UPSET_CONF_CUT が正本で、こちらは引くだけ。
function upsetConfidence(upset) {
  if (!BANDS || !upset || !upset.label) return null;
  const sel = (upset.classes || []).find((c) => c.selected);
  if (!sel || typeof sel.percent !== 'number') return null;
  const cut = (BANDS.upset.cuts || {})[upset.label];
  const side = (cut === undefined || cut === null) ? null : (sel.percent >= cut ? 'hi' : 'lo');
  const b = (BANDS.upset.bands || []).find((x) => x.label === upset.label && x.side === side);
  return (b && b.n && b.rate !== null) ? b : null;
}

// 荒れ度ラベル（132-spec・案C「当たった率を数字で」）。
// upset が無いレースは何も出さない（89-spec §3.3 の縮退）。
//
// 3行を1行にした理由（2026-08-27）は4つ。
//  1. 同じ%が見出しと行で2回出ていた
//  2. 比べ方が3種類（差・倍率・絶対値のバー）混ざっていた
//  3. 平均比の1行が3行の下にあるのに、中身は見立てクラス1つ分だけだった
//  4. しきい値で決まるラベルを3行で並べると「一番大きい数字が選ばれる」形に見えた
//     （大荒れ19% / 中荒れ77% でラベルは大荒れ、が起きる）
// 大きく出す数字を「見立てクラスの確率」から「その予想が当たった率」へ替えたのが要点。
// 前者はレースの性質、後者は予想の確からしさで、混ぜると 4 が起きる。
//
// 【2026-08-31・ユーザー決定】帯の数字は「見立てクラスの確率」へ戻した。
// 一覧のチップ（index.js upsetChipHtml）は確率を出しており、同じ見た目のチップが
// 一覧と詳細で別物を指していた（一覧「堅い65%」→詳細「堅い78%」→開くと内訳「堅い65%」）。
// 当たった率は札の中の .upconf に言葉つきで残す（そこでだけ意味が読める）。
// 上の 4（ラベルが確率最大とは限らない）は画面に説明が無いままになる。
// predict.json 側に threshold_line（例「大荒れが19%以上なので大荒れ」）はあるが、
// 2026-08-27 の作り直しで描画から落ちており、ここでも描いていない。
// 3クラスの内訳は折りたたみに残す（同じ大荒れでも堅いが0%か34%かで中身が違うため）。
//
// bigpayHtml（3連単100万超え・103-spec）は折りたたみの**上**に入れる（110-spec §2）。
// 呼び出し元 renderMitate20 が組み立てて渡す。
// 荒れ度の札の見出しの3本の棒（137-spec・2026-10-07 ユーザー「ここも他と同じデザインに寄せてほしい」）。上の札の荒れ度と同じ形
function upsetBars27(name) {
  const lv = { '堅い': 1, '中荒れ': 2, '大荒れ': 3 }[name] || 2;
  return `<span class="ub27" aria-hidden="true">${[1, 2, 3].map((i) => `<i${i <= lv ? ' class="on"' : ''}></i>`).join('')}</span>`;
}

function renderUpset20(upset) {
  if (!upset || !Array.isArray(upset.classes) || upset.classes.length !== 3) return null;
  const sel = upset.classes.find((c) => c.selected) || upset.classes[0];
  const conf = upsetConfidence(upset);
  // 45%未満は「当てにならない帯」。帯を灰にして、強い予想と見た目で分ける
  // （2026-08-31以降、灰にする根拠は当たった率のまま。帯に出す数字だけ確率へ戻した）
  const low = conf && conf.rate < 45;

  // 折りたたみの中の3クラス。並びは 堅い → 中荒れ → 大荒れ で固定（確率順にしない）
  const rows = upset.classes.map((c, i) => `
      <button type="button" class="ucrow c${i}${c.selected ? ' hit viewing' : ''}"
              data-upset="${escapeHtml(c.key)}" aria-pressed="${c.selected ? 'true' : 'false'}">
        <span class="nm">${escapeHtml(c.name)}</span>
        <span class="track"><span class="fill" style="width:${c.percent}%"></span></span>
        <span class="pv">${c.percent}<small>%</small></span>
      </button>`).join('');
  // 傾向表は「その決着になったレースの顔ぶれ」であって予想の当たった率ではない
  const tables = upset.classes.map((c) => {
    if (!Array.isArray(c.tendencies) || !c.tendencies.length) return '';
    return `
      <table class="up2tend${c.selected ? ' show' : ''}" data-upsettend="${escapeHtml(c.key)}">
        <tbody>${c.tendencies.map((t) =>
      `<tr><th>${escapeHtml(t.label)}</th><td>${escapeHtml(t.value)}</td></tr>`).join('')}
        </tbody>
      </table>`;
  }).join('');

  // 実測が取れないとき（bands が読めない・公開直後で母数ゼロ）は率ごと出さない。
  // 「当たった率」を出せないのに枠だけ残すと、空欄が数字に見える
  const rate = conf ? `<span class="up${low ? ' low' : ''}">`
    + `<span class="nm">${escapeHtml(upset.label_name)}</span>`
    + `<span class="pv">${conf.rate}<small>%</small></span></span>`
    : `<span class="up"><span class="nm">${escapeHtml(upset.label_name)}</span></span>`;

  // 一言（4番人気以下が…）と3クラスの内訳は、帯を押して開く札の中へ入れた（2026-08-27）。
  // 帯の下に裸で置くと、左端が帯と9pxずれ、下の罫線で上下どちらの塊からも切れて浮いていた。
  // 札の開け閉めは馬名の札（#pop-N）と同じ仕組みをそのまま使う（[data-pop] → #pop-*）。
  // 見出しは行のタップで差し替わる（setupUpset20）。最初は見立てクラスのもの
  const tendCaption = `<div class="pcap pcap-tend">「${escapeHtml(sel.name)}」で決まったレースでは</div>`;
  return {
    // 帯の中に置く分（renderShutuba20 が差し込む）。押すと札が開く
    band: `<button type="button" class="up${low ? ' low' : ''}" data-pop="upset">`
      + `<span class="nm">${escapeHtml(upset.label_name)}</span>`
      + (typeof sel.percent === 'number'
        ? `<span class="pv">${sel.percent}<small>%</small></span>` : '')
      + `<i class="apop">▸</i></button>`,
    // 札の中身。renderShutuba20 が他の札と一緒に並べる
    popup: `
      <div class="popup" id="pop-upset">
        <div class="phead">
          <span class="pname k-${escapeHtml(sel.key)}">${upsetBars27(upset.label_name)}${escapeHtml(upset.label_name)}</span>
          <span class="pmeta">${escapeHtml(sel.card)}</span>
        </div>
        <div class="pbody">
          ${conf ? `<div class="upconf">この予想がその通りになったのは、同じ判断をした過去
            <b>${conf.n}レース</b> 中 <b>${conf.ok}レース</b>（<b>${conf.rate}%</b>）</div>` : ''}
          <div class="pcap">3つの形の内訳</div>
          <div class="ucrows">${rows}</div>
          ${tendCaption}
          ${tables}
        </div>
      </div>`,
  };
}

// 3連単100万超え（103-sanrentan-1m-spec.md §3）。bigpay が無ければ何も出さない（§3.5 の縮退）。
// 文言(percent/ratio_line)は keiba_build_analysis.py が確定済み。ここでは組み立てるだけ。
//
// 【2026-08-06・ユーザー決定】人気番号の帯（.bpMap）は**やめた**。理由は2つ。
//  1. 何を表しているか画面から読み取れなかった。§3.4 で凡例を出さない決まりにしていて、
//     「番号列そのものが説明を兼ねる」という前提だったが、それが成り立っていなかった
//  2. 薄い帯（人気4位〜min(14,頭数)位）は**ほぼ全レースで同じ形**で、頭数によって右端が
//     変わるだけ。レースごとの情報がほとんど無い。しかも密度は1.12＝全馬を無選別に囲った
//     場合(1.00)より1割濃いだけで、絞り込みとして弱い（§2.5 の★）
// band_lo / band_hi / field_size はデータ契約（§4.2）に残るが、ここでは描画しない。
// 3段の出し分け（132-spec・2026-08-27）。それまでは全レースに同じ大きさで出していた。
//
//   6%以上  → 激アツ（215レース中11レース＝20レースに1回）
//   4〜6%   → 1行だけ
//   4%未満  → 出さない（73%のレースでこの枠が消える）
//
// 段の切り方は keiba_sitestats.BIGPAY_TIER_CUT が正本。ここは引くだけで判定しない。
// 見出しの「100万超え」は母数が少なく（215レース中6件）率にできないので、
// 激アツの中では中央値と10万超えの割合という**測れている数字**を並べる。
function bigpayTier(pct) {
  if (!BANDS || typeof pct !== 'number') return null;
  const c = BANDS.bigpay.cuts || {};
  if (pct >= c.hot) return 'hot';
  if (pct >= c.quiet) return 'quiet';
  return 'off';
}

function renderBigPay(bigpay) {
  if (!bigpay || !bigpay.field_size) return '';
  const pct = parseFloat(bigpay.percent);
  const tier = bigpayTier(pct);
  // bands が読めないときは従来どおり1行で出す（黙って消さない）
  if (tier === 'off') return '';
  const quiet = `
    <div class="bpQ">
      <span class="lb">3連単100万超え</span>
      <span class="pv">${escapeHtml(bigpay.percent)}<small>%</small></span>
      <span class="rt">${escapeHtml(bigpay.ratio_line)}</span>
    </div>`;
  if (tier !== 'hot') return quiet;

  const t = (BANDS.bigpay.tiers || {}).hot;
  const yen = t && t.median ? t.median.toLocaleString('ja-JP') : null;
  const oku = t && t.over_yen ? Math.round(t.over_yen / 10000) : 10;
  const sub = (t && t.n && yen) ? `
      <div class="s">同じ水準の過去<b>${t.n}レース</b>は3連単の真ん中の額が<b>${yen}円</b>、`
        + `<b>${t.over_rate}%</b>が${oku}万を超えた</div>` : '';
  return `
    <div class="bpHot">
      <div class="t">🔥🔥 激アツ ／ 20レースに1回の水準</div>
      <div class="m">
        <span class="nm">3連単100万超え</span>
        <span class="pv">${escapeHtml(bigpay.percent)}<small>%</small></span>
      </div>
      ${sub}
    </div>
  `;
}

// 札の中で荒れ度の行をタップすると、その下の傾向表が差し替わる。
// 見立て(.hit)は動かさない（89-spec §3.1）。2026-08-27 に折りたたみから札へ移したので、
// 見出しの差し替え先が .up2fold .sname から .pcap になった。
function setupUpset20() {
  const root = document.querySelector('.race20');
  if (!root) return;
  root.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-upset]');
    if (!btn || !root.contains(btn)) return;
    const key = btn.dataset.upset;
    root.querySelectorAll('button[data-upset]').forEach((b) => {
      const isView = b.dataset.upset === key;
      b.classList.toggle('viewing', isView);
      b.setAttribute('aria-pressed', isView ? 'true' : 'false');
    });
    root.querySelectorAll('[data-upsettend]').forEach((t) => {
      t.classList.toggle('show', t.dataset.upsettend === key);
    });
    // 表の見出しも一緒に変える。色や枠だけでなく必ず文字でどの形か分かるように
    const cap = root.querySelector('#pop-upset .pcap-tend');
    if (cap) cap.textContent = `「${btn.querySelector('.nm').textContent}」で決まったレースでは`;
  });
}

function renderHeader20(site) {
  const r = site.race;
  const p = site.prediction;
  // 108-spec §2: 基本情報4項目（コース／馬場／頭数／クラス）を展開タブから見出しへ移した。
  // 格はバッジにしてレース名の左へ。重複していた細字1行（オープン・GIII・芝1800m）は削除。
  // 4項目は等幅の列にそろえるので折り返さない（＝高さが毎回同じでタブ位置がぶれない）。
  const baba = (p.baba_detail || {}).going_weather || r.going || '—';
  const surfCls = r.surface === '芝' ? 'turf' : 'dirt';
  const specs = [
    ['コース', `<span class="sf ${surfCls}">${escapeHtml(r.surface)}</span>`
      + `${r.distance}m<span class="w">・${escapeHtml(r.direction)}</span>`],
    ['馬場', escapeHtml(baba)],
    ['頭数', `${r.field_size}<span class="w">頭</span>`],
    ['クラス', escapeHtml(r.class)
      + (r.weight_rule ? `<span class="w">・${escapeHtml(r.weight_rule)}</span>` : '')],
  ];
  const cells = specs.map(([k, v]) =>
    `<div class="sp"><span class="k">${escapeHtml(k)}</span><span class="v">${v}</span></div>`).join('');
  const meta = `${r.date} ${r.track}${r.race_number}R`
    + (r.post_time ? `<span class="dot">・</span>発走 ${escapeHtml(r.post_time)}` : '');
  // 2026-09-08: 「買いレース」のチェック。付け外しはこのページだけで、一覧は札を出すだけ。
  // パイプラインの stance:'pass'（見送り）はAIの判断なので、こちらとは並べず別の行に置く。
  const buyOn = isBuyRace(r.race_id);
  const buyBtn = `<button type="button" class="brchk${buyOn ? ' on' : ''}" data-buyrace`
    + ` aria-pressed="${buyOn ? 'true' : 'false'}">`
    + `<span class="bx" aria-hidden="true"></span>買いレース</button>`;

  return `
    <div class="rhead h2">
      <div class="ttlrow">${r.grade ? `<span class="gb2">${escapeHtml(r.grade)}</span>` : ''}<span class="ttl">${escapeHtml(r.race_name)}</span>${buyBtn}</div>
      <div class="meta">${meta}</div>
      <div class="specrow">${cells}</div>
      <div class="pt">予想: ${fmtDateTimeShort(p.predicted_at)}（${escapeHtml(p.odds_basis)}基準）</div>
    </div>
  `;
}

// 見立て。荒れ度（110-spec）と3連単100万超え（103-spec）を出す。
// 3連単100万は荒れ度パネルの**中**（折りたたみの上）に入る（110-spec §2）ので、
// 先に組み立てて renderUpset20 に渡す。荒れ度が無いレースは 3連単100万だけを単独で出す。
//
// 【2026-08-19・118-spec】置き場所を「買い目」タブの先頭から**「出馬表」タブの先頭**へ移した。
// 荒れ度は買い方ではなくレース全体の傾向で、出馬表を見ている最中に必要な情報だったため。
// 買い目タブからは消してある（同じものを2か所に出さない）。関数の中身は1文字も変えていない。
// 出馬表タブの先頭に出すのは3連単100万超えだけになった（2026-08-27・案A）。
// 荒れ度とメンバーレベルは下の出馬表の帯（renderShutuba20）の中へ移してある。
// 100万超えを帯に入れなかったのは、4%未満の73%のレースでは何も出さない＝
// 出たり消えたりする物なので、常にある帯の形を変えてしまうため。
function renderMitate20(site) {
  return renderBigPay(site.prediction.bigpay);
}

// 今回のレースのメンバーレベル（2026-08-19_メンバーレベルを表示する.md 決定#3/#4・v2.1）。
// 出走各馬の直近3走のレースレベルを「その走のクラスの中での順位」に直して平均し、
// 同じクラス×年齢条件（2歳／3歳限定／古馬）の中で5等分した段。
// 生の値のまま平均した初版は、オープンで「S＝格下から上がってきた顔ぶれ」を指していたので
// 作り直した（2026-08-19 の関門）。2歳戦は歪みが残ったため publish 側で出していない。
// 過去5走の Lv 列（.lv・そのレースが終わってみて濃かったか）とは**別の物差し**なので、
// 「メンバー」とラベルを付け、色も別に用意する（.mlv）。
// 新馬・2歳戦・段の基準が無いレースは publish がキーごと出さないので、ここでは何も描かない。
// 2026-08-27: 荒れ度の下から**出馬表の帯（.secthead）の中**へ移した。
// レース全体の話ではなく「この18頭がどういう顔ぶれか」なので、馬が並ぶ表の見出しに置く。
// 帯の中は横1行しか使えないため、入れ替えたものが2つある。
//   ・帯の「馬番順」を落とした。出馬表は3つの見え方すべてが馬番で並んでいて
//     （race.js の 2321 / 2591 / 2599 行）、並べ替える操作も無い＝レースによって変わらない
//   ・「（同じクラス・年齢の中）」は title の吹き出しへ。中身は消していない
// 「全N頭」は残した（頭数はレースごとに変わる）。
function memberLevelBand(p) {
  if (!p || !p.member_grade) return '';
  const t = 'メンバーレベル ' + p.member_grade
    + '（出走' + (p.member_horses || 0) + '頭の直近3走を、その走のクラスの中での順位に'
    + '直して平均。同じクラス・同じ年齢条件の中での相対）';
  // 「走ってきたレースの濃さ」の1行は 2026-08-27 に外した。中身は title の吹き出しに残る
  return `<span class="mlv" title="${escapeHtml(t)}">
      <span class="lb">メンバー</span>
      <span class="gr g-${p.member_grade.toLowerCase()}">${escapeHtml(p.member_grade)}</span>
    </span>`;
}

// ===== 97-spec: 出馬表（馬柱）=====
// 印・全頭評価・勝率期待値・個別評価の4セクションを、馬番順の1表＋行タップのパネルに統合する。
// 過去5走／コース適性は publish が site JSON に載せる（keiba_shutuba_columns.py）。
// 無いレース（旧データ）でも壊れないよう、各ブロックは存在チェックしてから描く（97-spec §7）。

const LEG_ORDER = ['逃', '先', '差', '追'];
const CLASS_CSS = {
  '新馬': 'c-shin', '未勝利': 'c-mi', '1勝': 'c-w1', '2勝': 'c-w2', '3勝': 'c-w3',
  'OP': 'c-op', 'L': 'c-l', 'G3': 'c-g3', 'G2': 'c-g2', 'G1': 'c-g1',
  'Jpn1': 'c-jpn1', 'Jpn2': 'c-jpn2', 'Jpn3': 'c-jpn3', '重賞': 'c-jusho',
};

function shutubaRaceClass(grade, name) {
  const g = (grade || '').trim();
  const n = name || '';
  if (g === 'JpnI') return 'Jpn1';
  if (g === 'JpnII') return 'Jpn2';
  if (g === 'JpnIII') return 'Jpn3';
  if (g === '重賞') return '重賞';
  if (g === 'GI' || g === 'G1' || n.includes('(GI)')) return 'G1';
  if (g === 'GII' || g === 'G2' || n.includes('(GII)')) return 'G2';
  if (g === 'GIII' || g === 'G3' || n.includes('(GIII)')) return 'G3';
  if (g === 'L' || n.includes('(L)')) return 'L';
  if (g === 'OP' || n.includes('(OP)') || n.includes('オープン')) return 'OP';
  for (const k of ['3勝', '2勝', '1勝']) {
    if (g === k || n.includes(`${k}クラス`)) return k;
  }
  if (n.includes('未勝利')) return '未勝利';
  if (n.includes('新馬')) return '新馬';
  return g || '';
}

function classBadge(grade, name) {
  const c = shutubaRaceClass(grade, name);
  if (!c) return '';
  return `<span class="cb ${CLASS_CSS[c] || ''}">${escapeHtml(c)}</span>`;
}

function stripClassSuffix(name) {
  return String(name || '').replace(/\((?:GI|GII|GIII|JpnI|JpnII|JpnIII|L|OP|[123]勝クラス|重賞)\)\s*$/, '').trim();
}

// 脚質バー。4マスの該当位置に ◀ を置き、右に文字を出す（netkeiba と同じ形）。
function legBar(style) {
  const s = String(style || '').trim().slice(0, 1);
  const label = LEG_ORDER.includes(s)
    ? `<span class="lbl">${escapeHtml(s)}</span>`
    : '<span class="lbl mut">—</span>';
  return `<span class="legbar">${legCells(style)}${label}</span>`;
}
// 4マスだけ（文字なし）。legBar の中身
function legCells(style) {
  const idx = LEG_ORDER.indexOf(String(style || '').trim().slice(0, 1));
  const cells = [0, 1, 2, 3]
    .map((i) => `<i class="${idx === i ? 'on' : ''}">${idx === i ? '◀' : ''}</i>`).join('');
  return `<span class="legcells">${cells}</span>`;
}

// 出馬表の一覧で馬番の札の下に置く今日の脚質（2026-10-18 ユーザー「今日の脚質を追加したい」）。
//   左から 逃・先・差・追 の4か所に灰の点を置き、今日の場所だけ脚質の色の ◀ にする（mockup-309 の D・色は mockup-310 の1）。
//   はじめは2行目の頭に4マスを置いたが、馬体重が出た後に2行目の字が縮む・折り返したので馬番の下へ移した。
//   4マス（塗り・5px）は「小さくて見づらい」「塗りつぶしは見づらい」で、点と ◀ に替えた。◀ は字ではなく図形で描く（端末で形が変わらない）。
//   色は 逃＝赤・先＝青緑・差＝緑・追＝紺。先行ははじめ黄土にしたが、小さい ◀ だと逃げの赤と同じに見えた（ユーザー指摘）ので青緑にした
function legDots(style) {
  const idx = LEG_ORDER.indexOf(String(style || '').trim().slice(0, 1));
  return `<span class="legdots${idx >= 0 ? ` k${idx + 1}` : ''}">`
    + [0, 1, 2, 3].map((i) => `<i${idx === i ? ' class="on"' : ''}></i>`).join('') + '</span>';
}

// 104-spec §5.1: 当日馬体重（発走の約50分前に発表）。null のときは<span>ごと出さない
// （'—'は出さない・空欄が並ぶと読みにくいため）。色は付けない（増減の大小はトッピングの仕事）。
function bwDisplay(h) {
  if (h.body_weight == null) return '';
  const diff = h.body_weight_diff;
  const txt = diff == null ? `${h.body_weight}` : `${h.body_weight}(${diff > 0 ? '+' : ''}${diff})`;
  return `<span class="pw">${escapeHtml(txt)}</span>`;
}

function medalSpan(text, cls, title) {
  if (!cls) return escapeHtml(text);
  const t = title ? ` title="${escapeHtml(title)}"` : '';
  return `<span class="ag ${cls}"${t}>${escapeHtml(text)}</span>`;
}

function shutubaFinBox(fin) {
  const n = parseInt(fin, 10);
  if (Number.isNaN(n)) return `<span class="fb x">${escapeHtml(fin ?? '—')}</span>`;
  const cls = { 1: 'f1', 2: 'f2', 3: 'f3' }[n] || 'fx';
  return `<span class="fb ${cls}">${n}</span>`;
}

function shutubaMd(dateText) {
  const d = String(dateText || '').split('/');
  return d.length === 3 ? `${d[1]}/${d[2]}` : escapeHtml(dateText);
}

// 過去5走の1行。上がりが1〜3位／タイムが基準より速い走を金・銀・銅にする（97-spec §3）。
// ============================================================
// 126-spec §3: コース適性の「今回のコース」に横帯を付ける
//
// rows は7行あり、**2行目が「今回の場×面×距離」**。並びを決めているのは publish 側
// （keiba_shutuba_columns.py）で、ここは位置で決め打ちしている（126-spec §9-1 の未決）。
//   0 全場{面} / 1 {今回の場}{面} / 2 {今回の場}{面}{今回の距離}
//   3 全場{面}{距離-200} / 4 全場{面}{今回の距離} / 5 全場{面}{距離+200} / 6 重不{面}
//
// **これは当たりやすさの印ではない。**条件適性は予想の材料としては無効と実測済み
// （64-condition-dimension-findings.md・7,493レース102,404頭で20通り以上の作り直しが全滅）。
// 帯は「今日と同じ条件を走った実績がどこにあるか」を目で引くためのもので、
// 採点・印・買い目には一切干渉しない。
// ============================================================
const CR_TODAY_ROW = 2;

// 足切り（126-spec §3.2 条件A）: その行で「3着以内が1回以上」かつ「2走以上」。
// レース内の他の馬は見ない（順位ではないので、他が弱くても通らない）。
//
// **「2走以上」は母数1走の実績で帯が出るのを防ぐための代理指標。**守りたいのは
// 「1回走って1回来ただけの馬」と「何度も来ている馬」を同じ扱いにしないこと。
// 衝突したら（2走以上に絞ると帯がほとんど出ないと分かったら）2走以上のほうを捨てる。
// 実測（公開中215レース・2,979頭）: 該当11.8%・1レース平均1.63頭・帯が0本のレース38.6%。
// 落とした案は「出走1回以上」（1R平均5.22頭）と「3着内1回以上」（同2.84頭・最大11頭）で、
// どちらも付きすぎ（後者は1戦1勝の馬と5戦3勝の馬が同じ扱いになる）。
function aptPass(h) {
  const r = (((h || {}).course_record || {}).rows || [])[CR_TODAY_ROW];
  if (!r || !r.counts) return false;
  const c = r.counts;
  return (c[0] + c[1] + c[2]) >= 1 && (c[0] + c[1] + c[2] + c[3]) >= 2;
}

let AX_RACE = null;   // いま見ているレース（コース適性のカードが使う）。main で入れる

// ===== コース適性（好走率の版・2026-09-24 決定）=====
// 仕様: Kelpie.Inc 側 部署/競馬部/handoff_2026-09-24_apt-card.md（試作は mockup-173-apt-screen.html）
//
// **ここが正本。**予想の「1頭だけ見る画面」（yoso.js）もこの関数を呼ぶ。
// 2つに書き分けると決まりの数字（下の AX_*）が知らないうちにズレるため、1か所にしてある。
// 数字は publish 側（keiba_shutuba_columns.py の build_apt）が course_record.apt に載せる。
// 無いレース（古い公開JSON）では、下の着別度数の表にそのまま落ちる。
//
// 好走＝1着、または勝ち馬とのタイム差が芝0.4秒・ダート0.6秒以内（race.js の CLOSE_MARGIN と同じ）。
// 色の決まりは3つ。
//   ・2走に満たない距離には色を付けない（1走は0%か100%にしかならないため）
//   ・走数が少ない距離は、その馬の普段の方へ寄せてから差を取る（重し4走ぶん）
//   ・赤は好走率が23%未満のときだけ（23%は全馬の平均。無作為3,000頭の中央31,300走で実測）
const AX_MIN_N = 2;   // 色を付けるのに要る走数
const AX_PT = 5;      // 普段との差。レースの型べつ成績の札と同じ線
const AX_K = 4;       // 走数で色を弱める重し。2走の実績を普段の半分の重さで扱うための代理
const AX_POP = 23;    // 赤の下限。これ以上走れている距離は赤にしない
const AX_CAP = 25;    // ここまで離れたら一番濃い
const AX_SIG = 70;    // 色を横に広げる幅（m）。180m離れるとほぼ効かない
const AX_SCALE = { '芝': [1000, 3600], 'ダート': [1000, 2500] };
const AX_USED = {
  '芝': [1000, 1200, 1400, 1500, 1600, 1800, 2000, 2200, 2400, 2500, 2600, 3000, 3200, 3600],
  'ダート': [1000, 1150, 1200, 1300, 1400, 1600, 1700, 1800, 1900, 2000, 2100, 2400, 2500],
};
const axPct = (o) => (o && o.n ? Math.round((o.good / o.n) * 100) : null);

// その距離の「普段との差」。走数が足りなければ null、赤の下限に掛かれば 0
function axDiff(c, basep) {
  if (!c || !c.n || basep == null || c.n < AX_MIN_N) return null;
  const raw = (c.good / c.n) * 100;
  const d = ((c.good + (AX_K * basep) / 100) / (c.n + AX_K)) * 100 - basep;
  if (d < 0 && raw >= AX_POP) return 0;
  return d;
}

// ===== 距離の山とレースの型の地図の色（2026-10-19 mockup-355 案B「鮮やかなグラデ」。ユーザー決定「Bで実装して」）=====
//   得意＝青緑・苦手＝ピンク・普段どおり＝薄い青みの灰。灰と色の間は、にごらない混ぜ方（見た目の明るさがそろう OKLab）で混ぜる。
//   どの差で何色にするか（axDiff・AX_CAP・混ぜる幅）は前と同じで、色の選び方と混ぜ方だけを替えた。
const AX_VIVID = { g: [226, 228, 242], up: [0, 196, 150], dn: [255, 72, 136], nul: [236, 238, 248] };
const axLin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const axDelin = (c) => { c = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; return Math.round(Math.max(0, Math.min(1, c)) * 255); };
function axToOk([r, g, b]) {
  r = axLin(r); g = axLin(g); b = axLin(b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function axFromOk([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [axDelin(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), axDelin(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), axDelin(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}
const AX_OK = { g: axToOk(AX_VIVID.g), up: axToOk(AX_VIVID.up), dn: axToOk(AX_VIVID.dn) };
// 差 d（null＝色なし）と確かさ f（0〜1）から [r,g,b]。濃さは差の大きさの0.55乗（小さい差も色が見えるように）
function axVivid(d, f) {
  if (d == null) return AX_VIVID.nul;
  const t = Math.pow(Math.min(1, Math.abs(d) / AX_CAP), 0.55) * (f == null ? 1 : f), T = d > 0 ? AX_OK.up : AX_OK.dn;
  return axFromOk(AX_OK.g.map((v, i) => v + (T[i] - v) * t));
}

// ===== 見出しの絵（2026-10-13・mockup-306。yoso.js の印を決める画面の IC_* と同じ絵） =====
//   コース＝競馬場の楕円／距離＝旗／回り＝楕円に矢印（今日の向き）／馬場＝太陽か しずく（今日の馬場）／
//   枠＝縦の棒3本（今日の位置だけ濃い）／レースの型＝速さのメーター（針＝今日の本命の展開のペース）
const AX_IC_ = (body) => `<svg viewBox="0 0 24 24" class="ax2-ic" aria-hidden="true">${body}</svg>`;
const AX_IC = {
  track: AX_IC_('<ellipse cx="12" cy="12" rx="9.5" ry="6" fill="none" stroke="currentColor" stroke-width="2.4"/><ellipse cx="12" cy="12" rx="5" ry="2.4" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".5"/>'),
  flag: AX_IC_('<path d="M6 21V3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M6.5 4h11l-3 4 3 4h-11z" fill="currentColor"/>'),
  sun: AX_IC_('<circle cx="12" cy="12" r="4.5" fill="#F58700"/>' + [0, 45, 90, 135, 180, 225, 270, 315].map((d) => {
    const t = (d * Math.PI) / 180;
    return `<line x1="${(12 + Math.cos(t) * 7.3).toFixed(1)}" y1="${(12 + Math.sin(t) * 7.3).toFixed(1)}" x2="${(12 + Math.cos(t) * 10).toFixed(1)}" y2="${(12 + Math.sin(t) * 10).toFixed(1)}" stroke="#F58700" stroke-width="2" stroke-linecap="round"/>`;
  }).join('')),
  rain: AX_IC_('<path d="M12 2.5C12 2.5 5.5 10 5.5 14a6.5 6.5 0 0 0 13 0c0-4-6.5-11.5-6.5-11.5z" fill="#3AA3DC"/>'),
  turn: (right) => AX_IC_(`<rect x="2.5" y="6" width="19" height="12" rx="6" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="${right ? 'M13 3.5l3.5 2.5L13 8.5' : 'M11 3.5L7.5 6 11 8.5'}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`),
  gate: (z) => AX_IC_(['内', '中', '外'].map((k, i) => `<rect x="${2 + i * 7.3}" y="5" width="5.6" height="14" rx="1.5" fill="currentColor" opacity="${k === z ? 1 : 0.22}"/>`).join('')),
  pace: (code) => {
    const ang = { S: -60, M: 0, H: 60 }[code] ?? 0, t = ((ang - 90) * Math.PI) / 180;
    // 今日の展開の見立てが無いレースは針を出さない（真上＝平均と読めてしまうため）
    const needle = code ? `<line x1="12" y1="17" x2="${(12 + Math.cos(t) * 7).toFixed(1)}" y2="${(17 + Math.sin(t) * 7).toFixed(1)}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>` : '';
    return AX_IC_(`<path d="M3.5 17a8.5 8.5 0 0 1 17 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>${needle}<circle cx="12" cy="17" r="1.8" fill="currentColor"/>`);
  },
};

// ===== コース適性（2026-10-13 作り替え・mockup-300 の B1／306 の見出しの絵。ユーザー決定）=====
//   輪9つをやめて、全部を同じ形のマスにした。色の地は「今日の条件」のマスだけ（今日でないマスは白地に字の色）。
//   段は コース（今日のコース・競馬場・今日の距離）／距離の傾向（山）／回り・馬場・枠の位置。
//   好走の数え方・色の決まり（axDiff・AX_*）は前の輪のときと同じ。
//   距離の山を押すと3つ目のマスがその距離に替わる（.ax-hit → .ax-dw。押す処理と aptResetCards はそのまま）。
//   金の枠（yoso.js）は、マスの data-txt（「左回り 50% 6/12」のように名前が先）で何のマスかを見分ける。
// opts.zones=true のときだけ枠の位置（内・中・外）を出す。opts.field＝今回の出走頭数（取消を除く）。今日の位置は馬番÷頭数
// opts.head=false のときは「コース適性」の見出しを出さない（基本のページは見出しなしで1枚のカードに入れる）
function aptCardHtml(h, race, bare, opts) {
  const a = (h.course_record || {}).apt;
  if (!a || !a.base || !a.base.n) return '';
  const R = race || {};
  const O = opts || {};
  const basep = axPct(a.base);
  if (basep == null) return '';
  const ds = (a.dist || []).filter((c) => c.n);
  const used = AX_USED[R.surface] || AX_USED['芝'];
  // 横軸は実在する距離を等間隔に並べる（実寸だと芝の3000m以上が右の23%を占めるため）
  const at = (m) => {
    if (m <= used[0]) return 0;
    if (m >= used[used.length - 1]) return 100;
    for (let i = 0; i < used.length - 1; i++) {
      if (m <= used[i + 1]) {
        return ((i + (m - used[i]) / (used[i + 1] - used[i])) / (used.length - 1)) * 100;
      }
    }
    return 100;
  };
  const col = (d, f) => `rgb(${axVivid(d, f).join(',')})`;
  const judge = (c) => {
    const d = axDiff(c, basep);
    return d == null ? 'na' : d >= AX_PT ? 'up' : d <= -AX_PT ? 'dn' : 'eq';
  };
  // マス1つ。today＝今日の条件（色の地を付ける）。k を渡すと距離の山で切り替わるマス（.ax-dw）になる
  const cell = (label, c, o = {}) => {
    c = c || { n: 0, good: 0 };
    const today = Boolean(o.today);
    const dot = o.dot != null ? o.dot : today;
    const kAttr = o.k != null ? ` data-k="${o.k}"` : '';
    const cls = `ax-u ax2-c${o.cls ? ' ' + o.cls : ''}`;
    const nm = `<span class="ax2-k${dot ? ' td' : ''}">${escapeHtml(label)}</span>`;
    if (!c.n) {
      return `<div class="${cls} first"${kAttr} data-txt="${escapeHtml(`${o.txt || label} 初`)}"><span class="ax2-f">初</span>${nm}</div>`;
    }
    const j = judge(c);
    const p = axPct(c);
    return `<div class="${cls} ${j}${today ? ' t' : ''}"${kAttr} data-txt="${escapeHtml(`${o.txt || label} ${p}% ${c.good}/${c.n}`)}">
      <b class="ax2-v ax-dg">${p}<small>%</small></b><span class="ax2-n ax-dg">${c.good}/${c.n}</span>${nm}</div>`;
  };
  const sec = (ic, title, right) => `<div class="ax2-sec"><span class="ax2-st">${ic}${title}</span>${right ? `<span class="ax2-sr">${right}</span>` : ''}</div>`;

  // ----- コース：今日のコース・競馬場・今日の距離（距離の山を押すとその距離へ替わる） -----
  const ti = ds.findIndex((c) => c.today);
  const todayKey = ti >= 0 ? String(ti) : 't';
  const todayDist = ti >= 0 ? '' : cell(`全場${R.distance || ''}m`, { n: 0, good: 0 }, { today: true, cls: 'ax-dw on', k: 't' });
  const top = `<div class="ax-top n3 ax2-g3" data-today="${todayKey}">
    ${cell(`${R.track || ''}${R.surface || ''}${R.distance || ''}m`, a.course, { today: true })}
    ${cell(`${R.track || ''}${R.surface || ''}`, a.track, { today: true })}
    <div class="ax-pick">${todayDist}${ds.map((c, i) => cell(`全場${c.m}m`, c,
      { today: Boolean(c.today), dot: Boolean(c.today), cls: 'ax-dw' + (String(i) === todayKey ? ' on' : ''), k: i })).join('')}</div></div>`;

  // ----- 距離の傾向：山の形（高さ＝走った数）と色（＝普段との差）。作り方は前と同じ。見た目は 2026-10-19 mockup-355 案B -----
  let mount = '<div class="ax-none">この面では走っていない</div>';
  if (ds.length) {
    //   色は一番近い距離だけで決めず、全部の距離を重ねて混ぜる。そうしないと距離の
    //   真ん中で緑と赤が一瞬で入れ替わり、そこが境目に見える（2026-09-24 実機で確認）
    const STEPS = 260, SIG = 150;
    const lo = Math.min(...ds.map((c) => c.m), R.distance) - 250;
    const hi = Math.max(...ds.map((c) => c.m), R.distance) + 250;
    const pts = [];
    let maxW = 0.001;
    for (let i = 0; i <= STEPS; i++) {
      const x = lo + ((hi - lo) * i) / STEPS;
      let w = 0, cw = 0, cd = 0;
      ds.forEach((c) => {
        w += c.n * Math.exp(-((x - c.m) * (x - c.m)) / (2 * SIG * SIG));
        const dd = axDiff(c, basep);
        if (dd == null) return;
        const k = Math.exp(-((x - c.m) * (x - c.m)) / (2 * AX_SIG * AX_SIG));
        if (k < 0.002) return;
        cw += k; cd += k * dd;
      });
      maxW = Math.max(maxW, w);
      pts.push({ w, d: cw > 0.02 ? Math.max(-AX_CAP, Math.min(AX_CAP, cd / cw)) : null,
                 f: Math.min(1, cw), pos: at(x) });
    }
    // 2026-10-19 mockup-355 案B：高さ 34→54、下へ白く溶かす、紫の柔らかい影。今日は点線をやめ、尾根の上の白い丸と白い線
    const W = 300, Ht = 54, TOP = 6;
    const uid = `ax${Math.random().toString(36).slice(2, 8)}`;
    const yOf = (w) => Ht - (w / maxW) * (Ht - TOP);
    const path = pts.map((q) => `${((q.pos / 100) * W).toFixed(2)},${yOf(q.w).toFixed(2)}`).join(' L');
    const stops = pts.map((q) => `<stop offset="${q.pos.toFixed(2)}%" stop-color="${col(q.d, q.f)}"/>`).join('');
    const tY = yOf(ds.reduce((w, c) => w + c.n * Math.exp(-((R.distance - c.m) ** 2) / (2 * SIG * SIG)), 0));
    // 押す帯は隣との真ん中まで。印は帯の真ん中ではなく実際の距離の位置に置く
    const hits = ds.map((c, i) => {
      const prev = i ? at((c.m + ds[i - 1].m) / 2) : 0;
      const next = i < ds.length - 1 ? at((c.m + ds[i + 1].m) / 2) : 100;
      const off = ((at(c.m) - prev) / (next - prev)) * 100;
      return `<b class="ax-hit" data-k="${i}" style="left:${prev}%;width:${next - prev}%;--mk:${off}%"></b>`;
    }).join('');
    mount = `<div class="ax-mt ax2-mt">
        <svg viewBox="0 0 ${W} ${Ht}" preserveAspectRatio="none">
          <defs><linearGradient id="${uid}" x1="0" y1="0" x2="1" y2="0">${stops}</linearGradient>
            <linearGradient id="${uid}f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".5"/></linearGradient>
            <filter id="${uid}s" x="-5%" y="-40%" width="110%" height="200%"><feDropShadow dx="0" dy="6" stdDeviation="6" flood-color="#635BFF" flood-opacity=".22"/></filter></defs>
          <path d="M0,${Ht} L${path} L${W},${Ht} Z" fill="url(#${uid})" filter="url(#${uid}s)"/>
          <path d="M0,${Ht} L${path} L${W},${Ht} Z" fill="url(#${uid}f)"/>
        </svg>
        <span class="ax-nl" style="left:${at(R.distance)}%;top:${tY.toFixed(1)}px;height:${(Ht - tY).toFixed(1)}px"></span>
        <span class="ax-nd" style="left:${at(R.distance)}%;top:${tY.toFixed(1)}px"></span>
        <span class="ax-hits">${hits}</span>
        <div class="ax-scale">${used.map((m) => {
          const k = m === R.distance ? ' now' : ds.some((c) => c.m === m) ? ' run' : '';
          return `<span class="bt-num${k}" style="left:${at(m)}%">${(m / 100).toFixed(1).replace(/\.0$/, '')}</span>`;
        }).join('')}</div>
      </div>`;
  }

  // ----- 回り・馬場・枠の位置：今日の分だけを1段に並べる -----
  //   回りが分からない（直線）レースは回りを出さない。馬場の発表前（今日が分からない）は良・道悪の2つを今日の印なしで出す
  const tTurn = (a.turn || []).find((c) => c.today);
  const gRaw = String(R.going || '');
  const todayGoing = !gRaw ? null : gRaw.startsWith('良') ? '良' : /^(稍|重|不)/.test(gRaw) ? '道悪' : null;
  const goings = Array.isArray(a.going) ? a.going : [];
  const tGoing = goings.find((c) => c.label === todayGoing);
  const groups = [];
  if (tTurn) {
    groups.push({ n: 1, head: `${AX_IC.turn(tTurn.label === '右回り')}回り`, body: cell(tTurn.label, tTurn, { today: true }) });
  }
  if (tGoing) {
    groups.push({ n: 1, head: `${tGoing.label === '良' ? AX_IC.sun : AX_IC.rain}馬場`, body: cell(tGoing.label, tGoing, { today: true }) });
  } else if (goings.some((c) => c.n)) {
    groups.push({ n: 2, head: `${AX_IC.sun}馬場`, body: goings.map((c) => cell(c.label, c)).join('') });
  }
  if (O.zones) {
    const zoneOf = (n, f) => {
      n = Number(n); f = Number(f);
      if (!n || !f || f < 2) return null;
      const p = (n - 1) / (f - 1);
      return p <= 1 / 3 ? '内' : p <= 2 / 3 ? '中' : '外';
    };
    const z = {};
    (Array.isArray(a.zone) ? a.zone : []).forEach((c) => { z[c.label] = c; });
    if (['内', '中', '外'].some((k) => z[k] && z[k].n)) {
      const tz = zoneOf(h.number, O.field);
      // 今日の位置のマスの名前は「内今日」（金の枠が今日の枠を見分ける印・yoso.js tbGoldCard）
      groups.push({ n: 3, zone: true, head: `${AX_IC.gate(tz)}枠の位置`,
        body: ['内', '中', '外'].map((k) => cell(k, z[k], { today: k === tz, txt: k === tz ? `${k}今日` : k })).join('') });
    }
  }
  const row = groups.length ? `<div class="ax2-row">${groups.map((g) => `<div class="ax2-grp${g.zone ? ' zone' : ''}" style="flex:${g.n}">
      <div class="ax2-gh">${g.head}</div><div class="ax2-gc" style="grid-template-columns:repeat(${g.n},minmax(0,1fr))">${g.body}</div></div>`).join('')}</div>` : '';

  const head = O.head === false ? ''
    : bare ? `<div class="ax-hd"><span class="ax-ht">コース適性</span></div>`
    : `<div class="h-top"><span class="h-t">コース適性</span></div>`;
  return `<div class="${bare ? 'ax ax2 ax-bare' : 'h-card b-crd ax ax2'}" data-gold-head="コース適性">
    ${head}
    ${sec(AX_IC.track, 'コース', '好走率・走数')}
    ${top}
    ${sec(AX_IC.flag, '距離の傾向', 'ピンクほど苦手')}
    ${mount}
    ${row}</div>`;
}

// 開き直したときに、押して出した距離を今日の距離へ戻す（2026-09-24 ユーザー指摘）。
//   馬名の札（#pop-N）は最初に1回だけ組み立てて開け閉めするだけなので、
//   何もしないと前に押した距離が残る。開くたびにここで戻す。
function aptResetCards(root) {
  (root || document).querySelectorAll('.ax').forEach((card) => {
    const top = card.querySelector('.ax-top[data-today]');
    if (!top) return;
    const def = top.dataset.today;
    card.querySelectorAll('.ax-hit').forEach((x) => x.classList.remove('on'));
    card.querySelectorAll('.ax-dw').forEach((x) => x.classList.toggle('on', x.dataset.k === def));
  });
}

// bare=true のときは見出し（.crh）と注記（.crn）を出さず表だけ返す。
// 札と新聞の面では見出しを呼び出し側が出すため（126-spec §5）。
function courseRecordTable(h, bare) {
  const cr = h.course_record;
  if (!cr || !cr.rows || !cr.rows.length) return '';
  const band = aptPass(h);
  const rows = cr.rows.map((r, i) => {
    const cls = [];
    if (r.counts.reduce((a, b) => a + b, 0) === 0) cls.push('zero');
    if (band && i === CR_TODAY_ROW) cls.push('aptx');
    const tds = r.counts.map((v) => `<td class="${v === 0 ? 'c0' : ''}">${v}</td>`).join('');
    return `<tr${cls.length ? ` class="${cls.join(' ')}"` : ''}><td class="l">${escapeHtml(r.label)}</td>${tds}</tr>`;
  }).join('');
  let note = '';
  if (!cr.central_starts) {
    note = `<div class="crn">中央での出走なし（地方 ${cr.local_starts}走）</div>`;
  } else if (!cr.rows.some((r) => r.counts.reduce((a, b) => a + b, 0))) {
    note = `<div class="crn">この条件での出走なし（中央 ${cr.central_starts}走・地方 ${cr.local_starts}走）</div>`;
  }
  const table = `<table class="crt">
      <thead><tr><th class="l">条件</th><th>1着</th><th>2着</th><th>3着</th><th>着外</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
  if (bare) return table;
  return `
    <div class="crh">コース適性（中央のみ・全走）</div>
    ${note}
    ${table}
  `;
}

// ============================================================
// レースレベル別の好走歴（2026-08-17_過去5走にレースレベルを出す.md の値を数え直したもの）
//
// 過去走の「クラス」列に出している Lv を、**全戦績ぶん段ごとに集計**する。
// コース適性が「今日と同じ条件をどれだけ走ったか」なのに対し、こちらは
// 「どれだけ中身の濃いレースで通用したか」。同じ3勝クラスでも、濃い回のほうで
// 3着に入った馬と、薄い回で勝った馬を見分けるための表。
//
// **当たりやすさの印ではない。**レベルは「そのレースの出走馬がその後180日で
// 3着以内に何回入ったか」＝レース後に確定する値で、モデル・印・買い目には
// 一切入っていない（入れた瞬間に未来の情報を使うことになるため）。
//
// レベルが付くのは中央の平地だけ。地方・海外・障害の走はここに出ないので、
// 表の合計は通算成績と一致しない。合わない走数は表の下に出す（黙って消さない）。
// ============================================================
const LEVEL_ORDER = ['S', 'A', 'B', 'C', 'D'];

function levelRecordTable(h) {
  const runs = (h.past_runs || []).concat(h.career_runs || []);
  if (!runs.length) return '';
  const cnt = {};
  LEVEL_ORDER.forEach((g) => { cnt[g] = [0, 0, 0, 0]; });
  let leveled = 0;
  runs.forEach((r) => {
    const c = cnt[r.level_grade];
    if (!c) return;
    const f = parseInt(r.finish, 10);
    c[(f >= 1 && f <= 3) ? f - 1 : 3] += 1;
    leveled += 1;
  });
  // ゼロの段も出す（コース適性と同じ。「その濃さのレースは走っていない」も情報のため）
  const rows = LEVEL_ORDER.map((g) => {
    const c = cnt[g];
    const zero = c.reduce((a, b) => a + b, 0) === 0;
    const tds = c.map((v) => `<td class="${v === 0 ? 'c0' : ''}">${v}</td>`).join('');
    return `<tr${zero ? ' class="zero"' : ''}><td class="l">`
      + `<span class="lv lv-${g.toLowerCase()}"><i>Lv</i>${g}</span></td>${tds}</tr>`;
  }).join('');
  const rest = runs.length - leveled;
  const note = leveled
    ? (rest ? `<div class="lvn">レベルが付かない ${rest}走（地方・海外・障害・レベルが取れなかった走）は入っていない</div>` : '')
    : `<div class="crn">レベルの付いた走なし（${rest}走すべてレベルが取れていない）</div>`;
  return `
    <div class="crh">レースレベル別の好走歴（中央の平地のみ・全走）</div>
    ${note}
    <table class="crt lvt">
      <thead><tr><th class="l">レベル</th><th>1着</th><th>2着</th><th>3着</th><th>着外</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

// ============================================================
// レースの型べつ成績（2026-08-31_馬ごとのレースの型べつ成績.md）
//
// 93-spec の6マス（ペース S/M/H × 決着 前残り／差し・追込）に、その馬の過去走を
// 割り振ったもの。コース適性が「今日と同じ条件をどれだけ走ったか」なのに対し、
// こちらは「どういう流れのレースで走れているか」。
//
// **画面にペース記号（S/M/H）と「前残り／差し・追込」は出さない**（決定①）。
// 情景の言い切りだけを出す。並び順はデータ側で固定（消耗戦 → 一瞬勝負）。
// 走数0のマスも行を消さない（「そのレースは走っていない」も情報のため）。
//
// 濃淡はその馬の**平常**の3着内率との差。全馬平均ではない（決定④）。
// 平常が高い馬はどのマスも濃くなりようがないという穴は承知のうえで、
// 代わりにブロックの最後に「この馬の平常」を必ず出す（中央の出走110,652件のうち
// 平常8割以上は2,148件＝1.9%）。
// ============================================================
//
// 今日の予想がどのマスに当たるかは `prediction.scenario` の main/sub/other から引く
// （展開タブの renderScenarioGrid20 と同じ出どころ・同じ本命/対抗/3番手）。
// **確率は目安で「この展開になります」の断定ではない**（展開タブの注記と同じ扱い）。
// scenario_grid ではなく scenario を見るのは、6マス表示より前に公開したページにも
// main/sub/other は入っているため（公開済み285レースを見て grid が無いのは1レース）。
// ===== レースの型べつ成績のカード（2026-10-13 作り替え・mockup-301 の H2「にじむ地図」。ユーザー決定）=====
//   1頭だけ見る画面（yoso.js）と馬名の札（下の popupBody）の両方がここを呼ぶ。正本はこの関数だけ。
//   縦＝ペース（スロー・平均・ハイ）、横＝決着（前残り・差し追込）の地図に、6つの型の色を走数の重みでにじませる。
//   色＝そのマスの3着内率 − この馬の平常（publish の delta_pt と同じ）。25pt 離れると一番濃い（コース適性の AX_CAP と同じ線）。
//   1走だけの型は色を混ぜない（0%か100%にしかならないため。前の6マスの「n<2 は色なし」と同じ）。走っていない型は重さ0。
//   前の「本命」「最も好走」の箱は6マスと同じ数字を2回出していたので外し、地図の中に印（今日の札・★）で出す。
//   最も好走＝2走以上ある型のうち3着内率が一番高い型（同じ率なら走数の多い方）。
//   地図は組み立ての時に小さな絵（RT_MAP_W×RT_MAP_H）を描いて埋め込む。画面に入れた後で描く形にすると、
//   開くたび・1画面に縮めるたびに描き直しが要るため。絵が作れない環境では色なしの地のまま出る。
const RT_PACE_NAME = [['S', 'スロー'], ['M', '平均'], ['H', 'ハイ']];
const RT_SIDE_NAME = [['前残り', '前残り'], ['差し・追込', '差し追込']];
const RT_X = { '前残り': 0.27, '差し・追込': 0.73 };
const RT_Y = { S: 0.2, M: 0.5, H: 0.8 };
const RT_MAP_W = 132, RT_MAP_H = 84;
// 色は距離の山と同じ axVivid（2026-10-19 mockup-355 案B。前の緑・赤の rtMix は外した）
function rtMapImage(cells) {
  try {
    const cv = document.createElement('canvas');
    cv.width = RT_MAP_W; cv.height = RT_MAP_H;
    const ctx = cv.getContext('2d');
    if (!ctx) return '';
    const img = ctx.createImageData(RT_MAP_W, RT_MAP_H);
    const SX = 0.2, SY = 0.17;
    for (let j = 0; j < RT_MAP_H; j++) {
      for (let i = 0; i < RT_MAP_W; i++) {
        const x = i / RT_MAP_W, y = j / RT_MAP_H;
        let ws = 0, dsum = 0;
        cells.forEach((c) => {
          if (!c.n) return;
          const w = Math.exp(-((x - RT_X[c.side]) ** 2) / (2 * SX * SX) - ((y - RT_Y[c.pace]) ** 2) / (2 * SY * SY)) * Math.sqrt(c.n);
          ws += w; dsum += w * (c.d == null ? 0 : c.d);
        });
        // 2026-10-19 mockup-355 案B：距離の山と同じ色（axVivid）。確かさ（conf）は透けの濃さにして、白い地に浮かせる
        const d = ws > 0 ? dsum / ws : 0, conf = Math.min(1, ws / 0.9), col = axVivid(d, 1), o = (j * RT_MAP_W + i) * 4;
        for (let q = 0; q < 3; q++) img.data[o + q] = col[q];
        img.data[o + 3] = Math.round(255 * conf * 0.95);
      }
    }
    ctx.putImageData(img, 0, 0);
    return cv.toDataURL('image/png');
  } catch (e) {
    return '';
  }
}

// chip＝見出しのすぐ右に置く小さな札（1頭だけ見る画面の「今日の展開」。押すと札が裏返る・2026-12-24）
function raceTypeCardHtml(h, site, bare, chip = '') {
  const rt = (h || {}).race_type_record || {};
  const byCode = {};
  (rt.rows || []).forEach((r) => { byCode[r.code] = r; });
  const sc = (((site || {}).prediction) || {}).scenario || {};
  const mc = sc.main && sc.main.code && sc.main.side
    ? `${sc.main.code}_${sc.main.side === '前' ? '前残り' : '差し・追込'}` : null;
  const pn = Object.fromEntries(RT_PACE_NAME);
  const sn = Object.fromEntries(RT_SIDE_NAME);
  const cells = [];
  RT_PACE_NAME.forEach(([pace]) => RT_SIDE_NAME.forEach(([side]) => {
    const r = byCode[`${pace}_${side}`] || { counts: [0, 0, 0, 0], n: 0, delta_pt: null };
    const good = (r.counts || [0, 0, 0, 0]).slice(0, 3).reduce((a, b) => a + b, 0);
    const n = r.n || 0;
    cells.push({ pace, side, code: `${pace}_${side}`, n, good, p: n ? Math.round((100 * good) / n) : null,
      d: n >= 2 && r.delta_pt != null ? r.delta_pt : null, name: `${pn[pace]}×${sn[side]}` });
  }));
  const tot = cells.reduce((a, c) => a + c.n, 0);
  const ov = rt.overall || {};
  const basePct = ov.top3_pct != null ? Math.round(ov.top3_pct) : null;
  const best = cells.filter((c) => c.n >= 2).sort((a, b) => (b.p - a.p) || (b.n - a.n))[0] || null;
  const mainProb = sc.main ? Math.round((sc.main.prob || 0) * 100) : null;
  const head = `<div class="ax2-sec"><span class="ax2-st">${AX_IC.pace(sc.main && sc.main.code)}レースの型${chip}</span><span class="ax2-sr">3着内の率・走数</span></div>`;
  const wrap = (body) => `<div class="${bare ? 'rtT rt2 ax-bare' : 'h-card b-rtd rtT rt2'}" data-gold-head="レースの型べつ成績">${head}${body}</div>`;
  if (!tot) return wrap('<div class="ax-none">型の付いた走が無い</div>');
  const src = rtMapImage(cells);
  const lab = (c) => {
    const isM = c.code === mc, isB = best && c.code === best.code;
    const cls = c.d == null ? '' : c.d >= AX_PT ? ' up' : c.d <= -AX_PT ? ' dn' : ' eq';
    const txt = `${c.name} ${c.n ? `${c.p}% ${c.good}/${c.n}` : '走っていない'}${isM ? ' 本命' : ''}${isB ? ' 最も好走' : ''}`;
    return `<div class="rt2-lb${c.n ? (c.n < 2 ? ' thin' : '') : ' zero'}${isM ? ' today' : ''}${cls}" style="left:${RT_X[c.side] * 100}%;top:${RT_Y[c.pace] * 100}%" data-txt="${escapeHtml(txt)}">
      ${isM ? `<i class="rt2-tg">今日 ${mainProb}%</i>` : ''}${isB ? '<i class="rt2-st">★</i>' : ''}
      ${c.n ? `<b class="ax-dg">${c.p}<small>%</small></b><span class="ax-dg">${c.good}/${c.n}</span>` : '<b class="ax-dg">—</b>'}</div>`;
  };
  const bar = `linear-gradient(90deg,rgb(${axVivid(-AX_CAP)}),rgb(${axVivid(-12)}),rgb(${AX_VIVID.g}),rgb(${axVivid(12)}),rgb(${axVivid(AX_CAP)}))`;
  return wrap(`
    <div class="rt2-map">
      <div class="rt2-xh">${RT_SIDE_NAME.map(([, lb]) => `<span>${lb}</span>`).join('')}</div>
      <div class="rt2-body">
        <div class="rt2-yh">${RT_PACE_NAME.map(([pace, lb]) => `<span style="top:${RT_Y[pace] * 100}%">${lb}</span>`).join('')}</div>
        <div class="rt2-plot">${src ? `<img src="${src}" alt="">` : ''}<i class="rt2-mid"></i>${cells.map(lab).join('')}</div>
      </div>
    </div>
    <div class="rt2-scale"><span class="dn">苦手</span><span class="rt2-bar" style="background:${bar}"></span><span class="up">得意</span>
      <span class="rt2-mid-l">まん中＝この馬の平常${basePct != null ? ` ${basePct}%` : ''}（${ov.n || tot}走）</span></div>
    <div class="rt2-keys"><span><i class="rt2-pin"></i>今日の本命の展開</span><span><b class="rt2-star">★</b>最も好走</span><span><b class="rt2-thin">灰色の数字</b>＝1走だけ（色を混ぜない）</span></div>`);
}

// 126-spec §5: 札と新聞の面に出すコース適性。見出しは自分で出す（表は bare で取る）
function courseBlock(h) {
  // 好走率の版（2026-09-24 決定）。publish が apt を載せていないレースだけ、今までの表に落ちる
  const card = aptCardHtml(h, AX_RACE, true);
  if (card) return `<div class="acrow acrow-ax">${card}</div>`;
  const t = courseRecordTable(h, true);
  if (!t) return '';
  return `<div class="acrow"><div class="lb">コース適性（中央のみ・全走）</div>${t}</div>`;
}

// 過去5走は表で出す（2026-07-28 ユーザー確認）。列は
// 日付／場・条件／レース／クラス／着／タイム／上り／頭数・人気／差／通過／騎手・斤量。
// 幅の狭い画面では横スクロールになるので、その旨を下に出す。
// 2026-08-23：過去走のAI評価は画面から全部消した（ユーザー指示）。
// 戦績5走の札に続いて、馬名ポップアップの全戦績の表からもAI列を外し、
// 描画していた aiGradeCell も消した（呼び出し元が無くなったため）。
// 経緯と元の仕様は 2026-08-17_過去5走にAI評価を出す.md にある。
// データ側の ai_grade / ai_miss / ai_rank は生成も配信も続いており、消したのは表示だけ。
// なお出馬表の「今回のレースのAI評価」（race.js の dispGrade）は別物で、残っている。

// 過去走のレースレベル（2026-08-17_過去5走にレースレベルを出す.md 決定#2/#3）。
// そのレースの出走馬が「その後180日で3着以内に何回入ったか」を、同じクラスの中で
// 相対にして5段（S/A/B/C/D）にしたもの。AI評価（隣の列）が「予想の時点でどう見えたか」
// なのに対し、こちらは「終わってみて中身が濃かったか」。プラス付きの段は作らない
// （AI列が A+/B+/C+ を持つので、プラスの有無で見分ける）。
// レベルが出ない走はここでは何も出さない（2026-08-23にAI列を消したので、
// 理由を出していた隣の列も無くなった。理由は表には出ない）。
function levelBadge(p) {
  if (!p.level_grade) return '';
  const t = 'レースレベル ' + p.level_grade + '（出走馬のその後180日・同じクラスの中での相対）';
  // 見出しの「Lv」を中に入れる（2026-08-18 ユーザー決定）。AI評価と同じ大きさの1文字が
  // 2つ並ぶと、どちらが何か画面から分からなかったため。
  return `<span class="lv lv-${p.level_grade.toLowerCase()}" title="${escapeHtml(t)}"><i>Lv</i>${escapeHtml(p.level_grade)}</span>`;
}

// 2026-08-23：枠・馬番の列を「頭数・人気」の左に足した（ユーザー指示）。
// 並びは札の3行目（.nmg）と同じ順にした。115-spec が「頭数の隣に置くと
// 『16頭 7枠13番』と続けて読めて、大外だったのかが分かる」と決めた順に合わせている。
// 表示は札と同じ runWakuText を使い回す（枠が取れない走は「13番」だけ出る）。
function pastRunRow(p) {
  const rankCls = { 1: 'f1', 2: 'f2', 3: 'f3' }[p.last3f_rank] || '';
  const agTitle = p.last3f_rank ? `このレースの上がり${p.last3f_rank}位` : '';
  const timeTitle = p.time_grade
    ? `基準比 ${p.time_resid > 0 ? '+' : ''}${p.time_resid}秒（当日の馬場差を補正後）・着差${p.margin}秒`
    : (p.time_note || '');
  const timeCell = p.time_grade
    ? medalSpan(p.time, p.time_grade, timeTitle)
    : (timeTitle ? `<span title="${escapeHtml(timeTitle)}">${escapeHtml(p.time ?? '—')}</span>`
      : escapeHtml(p.time ?? '—'));
  const margin = (p.margin === null || p.margin === undefined || p.margin === '')
    ? '—' : escapeHtml(p.margin);
  const band = p.margin_band ? ` class="pb-${p.margin_band}"` : '';
  return `<tr${band}>
    <td class="l">${shutubaMd(p.date)}</td>
    <td class="l">${escapeHtml(p.track ?? '')} <span class="cd ${String(p.surface || '').startsWith('ダ') ? 'dt' : 'tf'}">${escapeHtml(p.surface ?? '')}${escapeHtml(p.distance ?? '')}${escapeHtml(p.condition ?? '')}</span></td>
    <td class="l pname">${escapeHtml(stripClassSuffix(p.race_name))}</td>
    <td>${classBadge(p.grade, p.race_name)}${levelBadge(p)}</td>
    <td>${shutubaFinBox(p.finish)}</td>
    <td>${timeCell}</td>
    <td>${medalSpan(p.last_3f ?? '—', p.last_3f ? rankCls : '', agTitle)}</td>
    <td class="wkcol">${runWakuText(p)}</td>
    <td>${escapeHtml(p.runners ?? '—')}頭${escapeHtml(p.popularity ?? '—')}人</td>
    <td>${margin}</td>
    <td class="l">${escapeHtml(p.corners ?? '')}</td>
    <td class="l">${escapeHtml(p.jockey ?? '')} ${escapeHtml(p.weight ?? '')}</td>
  </tr>`;
}

function pastRunsTable(h) {
  const runs = h.past_runs;
  if (!runs || !runs.length) return '';
  return `<div class="prh">過去5走</div>
    <div class="ptwrap">
      <table class="pastt">
        <thead><tr><th class="l">日付</th><th class="l">場・条件</th><th class="l">レース</th>
          <th>クラス</th><th>着</th><th>タイム</th><th>上り</th><th>枠・馬番</th><th>頭数・人気</th><th>差</th>
          <th class="l">通過</th><th class="l">騎手・斤量</th></tr></thead>
        <tbody>${runs.map(pastRunRow).join('')}</tbody>
      </table>
    </div>
    <div class="pthint">← 横にスクロールできます</div>`;
}

// レース戦績を全部見る。直近5走より前の走を、同じ表の形でそのまま続ける。
function careerRunsBlock(h) {
  const rest = h.career_runs;
  if (!rest || !rest.length) return '';
  return `<details class="arfold"><summary>レース戦績を全部見る（あと${rest.length}走）</summary>
    <div class="ptwrap">
      <table class="pastt">
        <thead><tr><th class="l">日付</th><th class="l">場・条件</th><th class="l">レース</th>
          <th>クラス</th><th>着</th><th>タイム</th><th>上り</th><th>枠・馬番</th><th>頭数・人気</th><th>差</th>
          <th class="l">通過</th><th class="l">騎手・斤量</th></tr></thead>
        <tbody>${rest.map(pastRunRow).join('')}</tbody>
      </table>
    </div>
    <div class="pthint">← 横にスクロールできます</div>
  </details>`;
}

// 前走メモ（91-spec T7）。回顧で拾った馬だけ。予想の点数には反映していない。
function prevNoteBlock(h) {
  const p = h.prev_note;
  if (!p) return '';
  const chips = (p.labels || []).map((l) => `<span class="rv-chip">${escapeHtml(l)}</span>`).join('');
  const so = (p.notes || []).filter(Boolean).map((x) => `<div class="rv-so">${escapeHtml(x)}</div>`).join('');
  const src = `（${escapeHtml(p.date ?? '')} ${escapeHtml(p.track ?? '')}${p.race_no ?? ''}R ${escapeHtml(p.race_name ?? '')}）`;
  return `<div class="pnote"><span class="rv-ptag">前走メモ</span>${chips}
    <span class="rv-ptx">${escapeHtml(p.text ?? '')}</span>
    <span class="rv-psrc">${src}</span>${so}</div>`;
}

// 2026-08-12: ①〜⑧の点数を縦に並べ最後に総合点を出す `factorsTable(h)` を削除した。
// 出馬表の点数を win-1 の換算点（win_score）に替えたため、8観点の点数を足しても
// 画面の総合点にならず、残しておくと食い違いの元になる（ユーザー判断）。
// なお削除時点でこの関数はどこからも呼ばれておらず、画面には出ていなかった。
// 各項目の○×（item_marks / itemDots）は点数ではなく実データの理由文なので残す。

// 97-spec §9（案A-1）: 診断欄。買える理由／消せる理由を2列に分け、見出しを塗る。
function diagRow(r) {
  const sub = r.sub ? `<span class="dsub">${escapeHtml(r.sub)}</span>` : '';
  return `<li><span class="dtag">${escapeHtml(r.dim)}</span>${escapeHtml(r.head)}${sub}</li>`;
}

function diagCol(rows, cls, title, mark) {
  const items = (rows && rows.length) ? rows.map(diagRow).join('') : '<li class="none">なし</li>';
  return `<div class="dcol ${cls}">
    <div class="dch"><span class="dchm">${mark}</span>${title}<span class="dcnum">${(rows || []).length}</span></div>
    <ul>${items}</ul></div>`;
}

function diagnosisBlock(h) {
  const d = h.diagnosis;
  if (!d) return '';   // 旧データ（diagnosis なし）は何も出さない
  return `<div class="dcols">
    ${diagCol(d.plus, 'p', '買える理由', '＋')}
    ${diagCol(d.minus, 'm', '消せる理由', '−')}
  </div>`;
}

// 回顧メモ。タグの回数（クセ）を先に、次に直近の本文。点数には入っていない。
// 色は「この馬にとってプラスかマイナスか」で分ける（2026-07-31）。
//   赤 … その馬自身の失点。出遅れは癖として繰り返す
//   緑 … 着順に出ていない中身の良さ
//   灰 … レースの流れ・不利。着順の言い訳にはなるが、馬の評価を上げも下げもしない
const NOTE_TAG_BAD = /^(出遅れ)/;
const NOTE_TAG_GOOD = /^(上がり最速|着順以上|負けたが時計は速い)/;

function noteTag(label, count) {
  const bad = NOTE_TAG_BAD.test(label);
  const good = NOTE_TAG_GOOD.test(label);
  const cls = bad ? 'nt-bad' : good ? 'nt-good' : 'nt-mid';
  const c = count ? `<b>${count}</b>` : '';
  return `<span class="nt ${cls}">${escapeHtml(label)}${c}</span>`;
}

// 過去走のマスに出すメモ（2026-08-05）。ここだけ色を1つに揃える。
// マスには着順の金銀銅・クラスバッジ・見出しの帯が既にあり、赤緑を足すと色が多すぎるため。
// 馬名ポップアップの回顧メモ（noteTag）は3色のまま＝あちらは色が唯一の手掛かりなので残す。
//
// 「上がり最速」は上がり3Fの金（last3f_rank=1）を見れば分かるので、マスには出さない。
const RUN_NOTE_HIDE = new Set(['上がり最速']);

function runNoteTags(labels) {
  return (labels || [])
    .filter((l) => !RUN_NOTE_HIDE.has(l))
    .map((l) => `<span class="nt nt-one">${escapeHtml(l)}</span>`)
    .join('');
}

function noteRow(n) {
  const labels = (n.labels || []).map((l) => noteTag(l)).join('');
  const extra = (n.notes || []).filter(Boolean)
    .map((x) => `<div class="nb">${escapeHtml(x)}</div>`).join('');
  return `<div class="nrow">
    <div class="nmeta">${escapeHtml(n.date ?? '')} ${escapeHtml(n.track ?? '')}${n.race_no ?? ''}R ${escapeHtml(n.race_name ?? '')}
      <span class="nfin">${n.popularity ?? '—'}人気${n.finish ?? '—'}着</span></div>
    <div class="ntx">${labels}${escapeHtml(n.text ?? '')}</div>${extra}</div>`;
}

function noteHistoryBlock(h) {
  const nh = h.note_history;
  if (!nh) return prevNoteBlock(h);   // 旧データは前走メモだけ
  const tags = (nh.tags || []).map(([t, c]) => noteTag(t, c)).join('');
  const rows = (nh.recent || []).map(noteRow).join('');
  const shown = nh.shown != null ? nh.shown : (nh.recent || []).length;
  const cnt = shown === nh.count
    ? `${nh.count}件`
    : `直近5走で${shown}件<span class="nall">／保存は全${nh.count}件（${escapeHtml(nh.first_date ?? '')}〜）</span>`;
  const empty = shown ? '' : '<div class="nempty">直近5走ではメモなし</div>';
  return `<div class="nblock">
    <div class="nh">回顧メモ<span class="ncnt">${cnt}</span></div>${empty}
    <div class="ntags">${tags}</div>${rows}
    <div class="nfoot">メモは点数に入れていません</div></div>`;
}

// 地雷・穴の理由文。どちらも「{odds}倍({pop}番人気)だが3着内を{外す/入る}確率は{p}%
// （オッズ相応なら{p_market}%）」の形で、オッズとのズレを言い切る（87-spec §3.2 / 94-spec §3.3）。
// 印列のバッジは記号だけなので、根拠の数字はここでしか読めない。
// 穴は能力印と同居しうるため、バッジが能力印に取られていてもこのブロックは必ず出す。
function markWhyBlock(h) {
  const rows = [];
  if (h.bet_mark === '地雷' && h.landmine_reason) {
    rows.push(`<div class="mkw jir"><span class="mkb m-jir">地雷</span>${escapeHtml(h.landmine_reason)}</div>`);
  }
  if (isAna(h) && h.ana_reason) {
    rows.push(`<div class="mkw ana"><span class="mkb m-ana">穴</span>${escapeHtml(h.ana_reason)}</div>`);
  }
  return rows.join('');
}

// mark-2.3（2026-07-28）で穴は role から bet_mark へ移った（94-ana-redesign-spec §3.2）。
// 移行前に公開したレースは role='穴' のまま残すので、両方を見る。
function isAna(h) {
  return h.bet_mark === '穴' || h.role === '穴';
}

// 能力印があれば必ず上段に出す。下段には地雷か穴を小さく積む（mockup-38 案B）。
// 2026-08-19（mark-2.5）で「地雷の馬には能力印を付けない」規則を廃止したので、地雷も
// 穴と同じ扱いにする。地雷は人気6位以内・穴は7位以下で重ならないため、下段は必ず一方だけ。
// 能力印が無いときだけ従来どおり 地雷 → 消 → 穴 の順で単独表示する。
// 横並びや列の拡幅は馬名列を削ることになるので採らない。積んでも行の高さは変わらない
// （実測48pxで同じ）。
function markBadge20(h) {
  const sub = h.bet_mark === '地雷'
    ? '<span class="mkb m-jir sub">地雷</span>'
    : (isAna(h) ? '<span class="mkb m-ana sub">穴</span>' : '');
  if (h.ability_mark) {
    const badge = `<span class="mkb ${ABILITY_CLS[h.ability_mark]}">${h.ability_mark}</span>`;
    return sub ? `<span class="mkstack">${badge}${sub}</span>` : badge;
  }
  if (h.bet_mark === '地雷') return '<span class="mkb m-jir">地雷</span>';
  // 消し（mark-2.7）: 3着以内の見込みが3%未満。◎○▲△と同じ場所・同じ大きさで色だけ灰。
  // 実データ166レースでは消しと地雷・穴・能力印が同時に立った例は1頭も無い。
  if (h.keshi) return '<span class="mkb m-kes">消</span>';
  if (isAna(h)) return '<span class="mkb m-ana">穴</span>';
  return '';
}

// ============================================================
// 105-spec: 出馬表ワンシート化＋買える／消せるの10項目
// ============================================================

// 106-spec §5.2: item_marks（10項目・順序固定・並べ替えない）を、札には
// 「項目名＋○×」の点だけ出す。理由文は札には入らないので馬名ポップアップへ（§5.4）。
// 2026-09-03 ユーザー指示で戦績の札からは外した（関数は残す）。
// ポップアップ側の itemWhyBlock も同日に外してあるので、**いまはどこにも出ていない**。
function itemDots(h) {
  const marks = h.item_marks;
  if (!marks) return '';                     // item_marks なし（取消・旧レース）→ 何も出さない
  const on = marks.filter((m) => m.mark === '○' || m.mark === '×');
  if (!on.length) return '<span class="idot">目立つ長所も短所もなし</span>';
  return on.map((m) => {
    const cls = m.mark === '○' ? 'd-o' : 'd-x';
    return `<span class="idot ${cls}">${escapeHtml(m.label)}<i>${m.mark}</i></span>`;
  }).join('');
}

// 6マス適性（2026-08-17_予想ペースへの適性.md）。**出すのは「向かない」側だけ。**
// 上位側は実測で中位より複勝率が低く（7番人気以下で −1.3pt・−3.8σ）、絞り込みを
// 18通り試しても人気3帯すべてでプラスになる条件が無かったため、良い側の印は作らない。
// 見た目は「消せる理由」チップ（.idot.d-x）と同じにする＝専用のCSSを足さない。
// 2026-09-03 ユーザー指示で戦績の札から外した（関数は残す）。**いまはどこにも出ていない。**
// itemDots（近走×／血統×／斤量○）と itemWhyBlock も同日に外してある。
function paceFitChip(h) {
  const pf = h.pace_fit;
  if (!pf || pf.flag !== 'poor') return '';
  const sec = Math.abs(pf.value).toFixed(2);
  return `<span class="idot d-x" title="今日の想定ペースで走ったときの平均着差が、`
    + `この馬の通算平均より${sec}秒悪い（ペースの分かる過去${pf.runs}走から）。`
    + `予測が当たるかは未検証です">展開が向かない<i>×</i></span>`;
}

// 106-spec §5.4: 札から追い出した理由文。ポップアップの中で全文を読ませる。
// 文言は 105-spec §5.3 のチップと同じ（1文字も減らさない）。
// 2026-09-03 ユーザー指示で、馬名ポップアップからは外した（関数は残す）。
// 「買える／消せる」の札は出馬表の札（.asub の itemDots）に出ているので、
// ポップアップで同じ話をもう一度出さない。
function itemWhyBlock(h) {
  const marks = h.item_marks;
  if (!marks) return '';
  const on = marks.filter((m) => m.mark === '○' || m.mark === '×');
  if (!on.length) return '';
  const rows = on.map((m) => {
    const cls = m.mark === '○' ? 'v-o' : 'v-x';
    return `<span class="chip2 ${cls}"><span class="c2h"><b>${escapeHtml(m.label)}</b><em>${m.mark}</em></span>` +
      `<span class="c2b">${escapeHtml(m.why || '')}</span></span>`;
  }).join('');
  return `<div class="ph">買える／消せる</div><div class="chips">${rows}</div>`;
}

// §5.2.5: 通過順の4マス。前・中・後の3段階の塗り分けは 2026-08-05 に廃止した
// （色が多すぎて読みにくいという指摘。位置は数字そのもので読む）。

// 106-spec: マスは走によらず必ず4つ出す。コーナーが2つしか無いレース（東京芝1600など）
// は手前の2マスを「-」の空マスにする。こうすると最後のコーナー（4角）が縦に揃い、
// 右隣の上がり3F・騎手・斤量・馬体重もずれない。数が足りない側は必ず手前（＝走り出し）で、
// 報告される通過順は常に4角で終わるため。5つ以上来た場合はゴールに近い4つを採る。
const CORNER_CELLS = 4;

function cornersHtml(corners) {
  const all = String(corners || '').split('-').filter(Boolean);
  const parts = all.slice(-CORNER_CELLS);
  const blanks = '<i class="none">-</i>'.repeat(Math.max(0, CORNER_CELLS - parts.length));
  const cells = blanks + parts.map((x) => `<i>${escapeHtml(x)}</i>`).join('');
  return `<span class="cor">${cells}</span>`;
}

// §5.2.3: 展開（6通りの文字。引けない走は「展開なし」・推測しない）
function scenarioHtml(scenario) {
  if (!scenario) {
    return '<span class="sc none" title="この走はレース結果をDBに取っていないため展開が出せない">展開なし</span>';
  }
  return `<span class="sc">${escapeHtml(scenario)}</span>`;
}

// §5.2.1: 休養の見出し
function restLabel(days) {
  const months = days / 30.4;
  const n = Math.trunc(months);
  const half = (months - n) >= 0.5 ? '半' : '';
  if (n >= 12) return `${Math.floor(n / 12)}年${(n % 12) >= 6 ? '半' : ''}休養`;
  return `${Math.max(n, 1)}ヵ月${half}休養`;
}

// 数値の末尾セル（走破タイム・上がり3F）。金銀銅が付く場合だけ .ag を足す。
// medalSpan と違い、色が無くても右寄せレイアウト用の <span class="val"> は必ず出す。
// extra は追加クラス（タイムだけ太字にするための .tm など）。金銀銅の .ag は cls 側。
function rankSpan(text, cls, title, extra) {
  const c = cls ? ` ag ${cls}` : '';
  const x = extra ? ` ${extra}` : '';
  const t = title ? ` title="${escapeHtml(title)}"` : '';
  return `<span class="val${x}${c}"${t}>${escapeHtml(text)}</span>`;
}

function marginText(p) {
  return (p.margin === null || p.margin === undefined || p.margin === '') ? '—' : escapeHtml(p.margin);
}

// §5.2.2: 僅差・勝ちの塗り。勝ち＝金（着差は問わない）／僅差で負け＝青。
// 本番の margin_band（1着が'win'に振られ僅差勝ちを拾えない）は使わず、着差の絶対値だけで判定する。
const CLOSE_MARGIN = { '芝': 0.4, 'ダート': 0.6 };
const CLOSE_MARGIN_DEFAULT = 0.5;

function runBandClass(p) {
  if (parseInt(p.finish, 10) === 1) return ' pb-win';
  const m = parseFloat(p.margin);
  if (Number.isNaN(m)) return '';
  const th = CLOSE_MARGIN[p.surface] ?? CLOSE_MARGIN_DEFAULT;
  return Math.abs(m) <= th ? ' pb-close' : '';
}

// 戦績欄の条件（芝2000重 など）を、芝とダートで色分けする（2026-08-27）。
// 白地での読みやすさ（4.5以上が要る）を測って色を決めた。
//   芝   #1F6B3A … 6.52（色の変数 --turf #2f8f4e は4.07で足りない）
//   ダート #A05A12 … 5.30（--dirt #D97A00 は3.12で足りない）
// 行の地の色が変わる場合（勝った走・僅差・休養）でも 4.69 以上を保つ。
function condHtml(p) {
  const cls = String(p.surface || '').startsWith('ダ') ? 'dt' : 'tf';
  return `<span class="cd ${cls}">${escapeHtml(surfShort(p.surface))}`
    + `${escapeHtml(p.distance || '')}${escapeHtml(goingShort(p.condition))}</span>`;
}

function surfShort(s) {
  return String(s || '').startsWith('ダ') ? 'ダ' : (s || '');
}
function goingShort(g) {
  return { '稍重': '稍', '不良': '不' }[g] || (g || '');
}

// レース名（mockup-52 案B）。1行目の余った幅に置き、入らない分は「…」で切る。
// クラス名は .rnm。.rn は一覧ページのレース番号チップ（幅44px固定）で使用済みのため使えない。
// 切れた名前は馬名ポップアップの「過去5走」表に全文が出る。
function runNameSpan(raceName) {
  const n = stripClassSuffix(raceName);
  if (!n) return '';
  return `<span class="rnm" title="${escapeHtml(n)}">${escapeHtml(n)}</span>`;
}

// 106-spec §5.3: 過去走1走。105-spec の6行マス（幅168px固定）を、画面幅を使い切る形に
// 組み替えたもの。**項目は12のままで1つも減らしていない**。
//   .vtab  走の見出し（前走・2走前…）。縦書き。横書きだと「3走前」で28px要るところが13pxで済む
//
// 2026-09-02: デザイン部の正本（見本H＋区切りB）どおりに、1走を上下2段へ作り直した。
//   .vr1（上段）  着順17px・「着」・着差・勝ち馬・相手の最高成績・レースレベル。地色を敷いて線で下と切る
//   .vr2（下段）  4行。.l1 いつ・どこ ／ .l2 走りの数字 ／ .l2 人と体 ／ .l3 回顧メモのタグ
// 直した3つ（デザイン部 decision.md §5）:
//   1. 走の高さの跳ね（60〜87px）が、3行目の折り返しから来ていた → タグを独立した行にした
//   2. 2行目が幅286pxを53走すべてで使い切っていた → 人と体を別の行へ移した
//   3. 2行目の7項目が全部10pxで見分けが付かない → 各行の右に102pxの欄を作り、線を1本引いた
// **幅は広げていない**（106-spec §2.1・横スクロールを0に保つ）。伸びるのは高さだけ。
//
// 着順は 2026-08-05 に行の先頭へ移し、箱を 19×16px→26×21px（文字10.5→14px）に拡げた。
// 左端で全走そろうので、5走ぶんの着順が縦一列に読める（新聞の着順柱と同じ読み方）。
//
// 115-spec: その走を何枠何番から走ったかを1行目（頭数の左）に出す。頭数の隣に置くと
// 「15頭 7枠15番」と続けて読めて、大外だったのかが1行で分かる（mockup-115 案B）。
// 枠色のボックスにせず文字で書くのは、色だけでは何枠か言えないため。
// 代償は1行目のレース名で、375px幅・18頭の実測で81走中39走が「…」になる。
// 切れた名前は馬名ポップアップの全戦績の表に全文が出る（mockup-52 案Bで決めた通り）。
// 着順を争った相手（勝ち馬。自分が勝った回は2着馬）の、**今の時点での**最高成績。
// 「出走した中でいちばん格の高いクラス × そのクラスでの最高着順」で、
// 例＝1勝クラスを勝って2勝クラスで7着なら「2勝クラス7着」（2026-09-02 決定）。
// 中央の平地だけを数える（地方・障害は入らない）。データは keiba_shutuba_columns.py が作る。
// 表示だけで、点数にも印にも買い目にも入っていない。
// compact=true（新聞の柱）はクラスの語を落として「3勝3着」にする。このページは
// クラスのバッジ自体が「3勝」「OP」「G3」表記（shutubaRaceClass）なので、語を落としても
// 同じ言葉のままになる。落とす理由は幅で、落とさないと柱214pxでは勝ち馬の名前が
// 58走中38走で「…」に縮む（2026-09-02 実測。落とせば5走）。札の側は幅に余裕があるので
// 「3勝クラス3着」と書ききる（同レースの札60走で名前が縮んだのは0走）。
function winnerBestSpan(p, compact) {
  if (!p.winner_best) return '';
  // 2026-09-14 定義を「今いるクラスでの最高着順」に変えた（keiba_shutuba_columns._best_label）。
  // 上のクラスへ挑戦して負けた1走（例：2勝クラスの馬の「G3 8着」）は出さない。
  // 2026-09-18 そのクラスに上がった後の走だけを数える（上がる前の挑戦も出さない）。
  // 2026-09-18 今いるクラスは収得賞金で数える。まだ走っていなければ上がるきっかけの走を出す。
  const t = `${p.winner || 'この相手'}の現時点の最高成績 ${p.winner_best}`
    + '（中央の平地・今いるクラス〈収得賞金で判定〉に上がってからの最高着順。'
    + 'まだ走っていなければ上がるきっかけになった走、それも無ければ1つ下のクラス）';
  const txt = compact ? p.winner_best.replace('クラス', '') : p.winner_best;
  return `<span class="wb" title="${escapeHtml(t)}">${escapeHtml(txt)}</span>`;
}

function runWakuText(p) {
  // 旧い publish 済みページは馬番が `gate` という名前で入っている（中身は同じ）
  const uma = p.umaban ?? p.gate;
  if (uma == null) return '<span class="wkn">—</span>';
  const n = escapeHtml(String(uma));
  if (!p.waku) return `<span class="wkn" title="${n}番（枠番は出せない走）"><b>${n}</b>番</span>`;
  const w = escapeHtml(String(p.waku));
  return `<span class="wkn" title="${w}枠${n}番">${w}枠<b>${n}</b>番</span>`;
}

// 2026-08-23：1行目から過去走のAI評価（`<span class="aicol">`）を外した（ユーザー指示）。
// 評価そのものは馬名ポップアップの全戦績の表（popupRunsTable）に残っている。
// データ側の ai_grade / ai_miss は生成も配信も続けており、消したのは戦績欄の表示だけ。
function runLine3(p, label) {
  const cond = condHtml(p);
  // 単位を書く（58 → 58kg）。単位が無いと斤量58と馬体重492が同じ「ただの数字」に見える。
  // 値が無い走は「—」だけを出す（「—kg」にしない）
  const bw = p.body_weight != null ? `${escapeHtml(String(p.body_weight))}<i class="uu">kg</i>` : '—';
  const kg = p.weight != null ? `${escapeHtml(String(p.weight))}<i class="uu">kg</i>` : '—';
  const rankCls = { 1: 'f1', 2: 'f2', 3: 'f3' }[p.last3f_rank] || '';
  const agTitle = p.last3f_rank ? `このレースの上がり${p.last3f_rank}位` : '上がり3F';
  const timeTitle = p.time_grade
    ? `基準比 ${p.time_resid > 0 ? '+' : ''}${p.time_resid}秒（当日の馬場差を補正後）・着差${marginText(p)}秒`
    : (p.time_note || '');
  const notes = runNoteTags(p.note_labels);
  const noteTitle = notes && p.note_text ? ` title="${escapeHtml(p.note_text)}"` : '';
  return `<div class="vrun${runBandClass(p)}"><span class="vtab">${escapeHtml(label)}</span><div class="vrb vsplit">
    <div class="vr1">${shutubaFinBox(p.finish)}<span class="fu">着</span><span class="mg">(${marginText(p)})</span><span class="wn">${escapeHtml(p.winner || '')}</span>${winnerBestSpan(p)}${levelBadge(p)}</div>
    <div class="vr2">
      <div class="l1"><span class="dt">${shutubaMd(p.date)}</span><span class="tk">${escapeHtml(p.track || '')}</span>${classBadge(p.grade, p.race_name)}${runNameSpan(p.race_name)}</div>
      <div class="l2">${cond}${rankSpan(p.time ?? '—', p.time_grade || '', timeTitle, 'tm')}${cornersHtml(p.corners)}${rankSpan(p.last_3f ?? '—', rankCls, agTitle)}<span class="rgt">${scenarioHtml(p.scenario)}</span></div>
      <div class="l2"><span class="jk">${escapeHtml(p.jockey ?? '—')}</span><span class="kg">${kg}</span><span class="bw">${bw}</span><span class="rgt nmg">${runWakuText(p)}<span class="nm hd">${escapeHtml(p.runners ?? '—')}頭</span><span class="nm pp">${escapeHtml(p.popularity ?? '—')}人</span></span></div>
      <div class="l3"${noteTitle}>${notes}</div>
    </div>
  </div></div>`;
}

// §5.2.1: 90日以上の間隔（rest_days）を休養セルとして差し込み、常に5枚にする。
// rest_days は90日未満なら null（keiba_shutuba_columns.py 側で判定済み・FEでは暗算しない）。
function buildRunCells(runs) {
  const cells = [];
  for (const r of (runs || [])) {
    if (r.rest_days != null) cells.push({ kind: 'rest', days: r.rest_days });
    cells.push({ kind: 'run', run: r });
    if (cells.length >= 5) break;
  }
  while (cells.length < 5) cells.push({ kind: 'empty' });
  return cells.slice(0, 5);
}

// 走の見出しは「実際の走だけ」で数える。休養マスは枠を1つ使うが走ではないので、
// 休養を挟んでも次の走は 2走前 のまま（マスの位置で数えると1つずれる）。
function runsBlock(h) {
  let runIdx = 0;
  const html = buildRunCells(h.past_runs).map((c) => {
    if (c.kind === 'run') {
      const label = runIdx === 0 ? '前走' : `${runIdx + 1}走前`;
      runIdx += 1;
      return runLine3(c.run, label);
    }
    if (c.kind === 'rest') {
      return `<div class="vrun rest"><span class="vtab">休養</span><div class="vrb"><div class="l1">${escapeHtml(restLabel(c.days))}（${c.days}日）</div></div></div>`;
    }
    return '<div class="vrun empty"><span class="vtab"></span><div class="vrb"><div class="l1">—</div></div></div>';
  }).join('');
  return `<div class="aruns">${html}</div>`;
}

// 111-spec §3.8: 覆いが出ている間、後ろのページを動かさない。
//
// `overflow:hidden` だけでは iOS Safari で背後が指で動く（動かないのはPCのマウスだけ）。
// body を position:fixed にして、いま見ていた縦位置を top のマイナス値で保つ。
// 閉じたら外して同じ位置へ戻す＝閉じた瞬間にページが先頭へ飛ばない。
// 数を数えるのは、覆いが2つ重なった時に片方を閉じただけで解けないようにするため。
const PGLOCK = { n: 0, y: 0 };
function lockPageScroll() {
  if (PGLOCK.n === 0) {
    PGLOCK.y = window.scrollY || window.pageYOffset || 0;
    document.body.classList.add('noscroll');
    document.body.style.top = `-${PGLOCK.y}px`;
  }
  PGLOCK.n += 1;
}
function unlockPageScroll() {
  if (PGLOCK.n === 0) return;
  PGLOCK.n -= 1;
  if (PGLOCK.n > 0) return;
  document.body.classList.remove('noscroll');
  document.body.style.top = '';
  window.scrollTo(0, PGLOCK.y);
}

// §5.5: 馬名ポップアップ ― 通算成績・コース適性・レース戦績（全部）
function careerLine(h) {
  const runs = (h.past_runs || []).concat(h.career_runs || []);
  const cr = h.course_record || {};
  const loc = cr.local_starts ? `<span class="cl-loc">地方${cr.local_starts}走</span>` : '';
  // 「通算N戦」は出さず、着順の数字（1-1-1-7）だけにする。1頭だけ見る画面とそろえる（2026-09-24 ユーザー指示）
  if (!runs.length) return `<span class="cl">—</span>${loc}`;
  const c = [0, 0, 0, 0];
  runs.forEach((r) => {
    const f = parseInt(r.finish, 10);
    c[(f >= 1 && f <= 3) ? f - 1 : 3] += 1;
  });
  return `<span class="cl"><b>${c[0]}</b>-${c[1]}-${c[2]}-${c[3]}</span>${loc}`;
}

function popupRunsTable(h) {
  const runs = (h.past_runs || []).concat(h.career_runs || []);
  if (!runs.length) return '';
  return `<div class="ph">レース戦績（全${runs.length}走・新しい順）</div>
    <div class="ptwrap">
      <table class="pastt">
        <thead><tr><th class="l">日付</th><th class="l">場・条件</th><th class="l">レース</th>
          <th>クラス</th><th>着</th><th>タイム</th><th>上り</th><th>枠・馬番</th><th>頭数・人気</th><th>差</th>
          <th class="l">通過</th><th class="l">騎手・斤量</th></tr></thead>
        <tbody>${runs.map(pastRunRow).join('')}</tbody>
      </table>
    </div>
    <div class="pthint">← 横にスクロールできます</div>`;
}

// ── 条件べつの見立て（34枠） ─────────────────────────────────
// 正本: businesses/design/dept/finish/data/2026-09-02_horse-aptitude-visual/adopted.html
//       （Kelpie.Inc デザイン部 2026-09-02 段8完了・確定）
// データ: 部署/競馬部/動かすもの/keiba_shutuba_columns.py の build_aptitude_grid() / aptitude_meta()
//        （実装記録は 部署/競馬部/過去の決定事項/済み/2026-09-03_父母父の産駒成績34枠.md）
//
// 棒＝100回走って何回3着以内か。右端が100%で**どの馬も同じ物差し**。
// 走数が足りない枠は血統（父75%＋母父25%）で補ってあり、8走で実績と血統が半々になる。
// 右のマスはその馬の実際の着順。**古い順**で、7つ目から「+N」に畳む。
//
// 着順のマスの4段。1着 / 2〜3着 / 4〜5着 / 6着以下。中止・除外は「−」（着外あつかい）。
//
// 凡例の5つは .akw で1つずつ包む。正本の段8で「『未走』と『＝走っていない』が
// 行をまたいで割れる」が見つかり、実装側で詰める余地として残されていた（正本 §7-7）。
// 包まないと 375px 幅で実際に割れることを 2026-09-03 に実測して確認した。
function aptFinClass(f) {
  if (f == null) return 'g4';
  if (f === 1) return 'g1';
  if (f <= 3) return 'g2';
  if (f <= 5) return 'g3';
  return 'g4';
}

function aptitudeGrid(h, site) {
  const g = h.aptitude_grid;
  const m = (site || {}).aptitude_meta;
  if (!g || !m || !g.rows || !g.rows.length) return '';
  const label = {};
  const axis = {};
  m.buckets.forEach((b) => { label[b.key] = b.label; axis[b.key] = b.axis; });
  const tick = m.baseline_pct;
  // **今日のレースが当たる枠に帯を付ける。**色はコース適性の帯と同じ紺と淡い青
  // （--aptc / --aptbg）。緑は的中とプラス回収、赤は不的中と地雷で使用中なので使わない。
  // 流れだけは予想なので、軸の見出しを「流れ（予想）」にして区別する。
  // 濃さはレース前には出ないので、帯が1つも付かない。
  const today = new Set(m.today || []);
  const guess = new Set((m.today || []).filter((k) => k.startsWith('flow:')));
  let prev = null;
  const rows = g.rows.map((r) => {
    const ax = axis[r.key];
    const head = ax !== prev
      ? `<div class="axh">${escapeHtml(m.axis_labels[ax] || ax)}`
        + `${ax === 'flow' && guess.size ? '（予想）' : ''}</div>` : '';
    prev = ax;
    // 走っていない枠も行を消さない（棒は血統だけで立つ）。空白は「無い」と読まれるため
    const rec = r.n
      ? (r.finishes || []).map((f) =>
          `<span class="sq ${aptFinClass(f)}">${f == null ? '−' : f}</span>`).join('')
        + (r.more ? `<span class="more">+${r.more}</span>` : '')
      : '<span class="nr">未走</span>';
    const pct = r.pct == null ? 0 : r.pct;
    return `${head}<div class="ar${today.has(r.key) ? ' aptx' : ''}">
      <span class="nm">${escapeHtml(label[r.key] || r.key)}</span>
      <span class="bw"><span class="bf" style="width:${pct}%"></span>
        <span class="tk" style="left:${tick}%"></span></span>
      <span class="pv">${Math.round(pct)}%</span>
      <span class="rec">${rec}</span>
    </div>`;
  }).join('');
  const ped = [g.sire ? `父${escapeHtml(g.sire)}` : '', g.damsire ? `母父${escapeHtml(g.damsire)}` : '']
    .filter(Boolean).join('／') || '血統なし';
  // 枠が1つも付かなかった走は黙って消さない（2021年より前の走にはペースが入っていない）
  const rest = g.unlabeled
    ? `<div class="lvn">枠が付かない ${g.unlabeled}走は入っていない</div>` : '';
  const local = g.local_starts
    ? `／地方${g.local_starts}走は数えていない` : '';
  return `
    <div class="crh">条件べつの見立て（中央のみ・全走）</div>
    ${rest}
    <div class="agrid">${rows}</div>
    <div class="akey">着順<span class="akw"><span class="sq g1">1</span>1着</span><span class="akw"><span class="sq g2">2</span>2〜3着</span><span class="akw"><span class="sq g3">5</span>4〜5着</span><span class="akw"><span class="sq g4">9</span>6着以下</span><span class="akw"><span class="nr">未走</span>＝走っていない（棒は血統だけ）</span></div>
    <div class="afoot">血統＝${ped}の産駒（父75%＋母父25%）。中央${g.central_starts}走${local}。</div>
  `;
}

// 今日の脚質の札（2026-10-13・mockup-304）。publish の running_style（自前の脚質判定で出した今日の脚質・逃/先/差/追）。
//   色は展開のページの脚質の色（逃げ赤・先行黄・差し水色・追込青＝yoso.css の st-*）と同じ
const STYLE_CHIP = { 逃: ['逃げ', 'nige'], 先: ['先行', 'sen'], 差: ['差し', 'sashi'], 追: ['追込', 'oi'] };
function styleChip(h) {
  const s = STYLE_CHIP[String(h.running_style || '').charAt(0)];
  return s ? `<span class="stchip st-${s[1]}">${s[0]}</span>` : '';
}

function popupBody(h, site) {
  const kg = h.weight_carried != null ? String(h.weight_carried).replace(/\.0$/, '') : '—';
  // 札の見出しと同じ赤オッズにする（片方だけ黒だと不具合に見えるため）
  const oddsTxt = h.odds != null
    ? `<span class="od${oddsHotClass(h.odds)}">${h.odds.toFixed(1)}倍</span>` : '—倍';
  return `
    <div class="phead">${markBadge20(h)}${umaBox(h.number, h.gate, 'sm')}
      <span class="pname">${escapeHtml(h.name)}</span>${styleChip(h)}
      <span class="pmeta">${escapeHtml(h.sex_age ?? '')} ${escapeHtml(kg)}kg ${escapeHtml(h.jockey ?? '')}／${oddsTxt} ${escapeHtml(h.popularity ?? '—')}人気</span>
    </div>
    <div class="pbody">
      ${mmInline(h)}
      ${rvPopHtml(h, site)}
      ${'' /* 通算（1-1-1-7）の行は外した。代わりに見出しの馬名の右に今日の脚質の札（2026-10-13 ユーザー「通算いらない」） */}
      ${markWhyBlock(h)}
      ${panelButtons(h, site)}
      ${'' /* 入れ替わるのは3つの表だけ。印・通算・地雷の理由・レース戦績は
             どちらの面でも出したまま（2026-09-03 ユーザー指示） */}
      <div class="pmain">
        ${aptCardHtml(h, (site || {}).race, true,
          { zones: true, field: ((site || {}).horses || []).filter((x) => !x.scratched).length }) || courseRecordTable(h)}
        ${raceTypeCardHtml(h, site, true)}
        ${levelRecordTable(h)}
      </div>
      ${panelBodies(h, site)}
      ${popupRunsTable(h)}
    </div>`;
}

// ── 馬の格（％とランク） ───────────────────────────────────
// 正本: businesses/design/dept/finish/data/2026-09-02_horse-level-rank/adopted.html
//       （Kelpie.Inc デザイン部 2026-09-03 段8完了・確定）
// データ: 部署/競馬部/動かすもの/keiba_shutuba_columns.py の build_horse_grade()
//        ／ 数字の作り方は 部署/競馬部/動かすもの/keiba_horse_grade.py
//
// 棒1本を濃さ3段で「いま確かな分・まだ分からない分・まだ伸びる分」に割り、残りが届かない分。
// **線も枠も足さない。**足すと1本の図が「内訳の表」に変わる（基準の1枚 #14）。
// 出す数字は％とランクの2つだけ（依頼書 質問8）。
// 棒の下の目盛り。**足し上げた数**を2つだけ置く（2026-09-03 ユーザー決定）。
//   39 … ここまでは確か   ／   54 … ここまではあり得る（確か＋分からない＋伸びる）
// 途中の51（確か＋分からない）は出さない。そこで止まる意味が無く、
// 走の少ない馬では3つの数字が左に寄って重なるため（13%の馬で 13・27・30）。
//
// **棒の上に名前は置かない。**幅3%の段（まだ伸びる分）に文字が入らず、
// 隣の名前と詰まって読めなくなる。名前は下の凡例だけに出す。
//
// 「届かない」は凡例から外した（残りの余白そのもので、数えるものではない）。
// 「いま確かな分」の数字も外した——大きい数字と左の目盛りに同じ値が2回出るため。
function gaugeTicks(g) {
  const reach = Math.min(100, g.sure + g.unknown + g.growth);
  const t = [];
  // 0の位置は「0」の文字と重なるので、確かな分がごく短い馬では目盛りを出さない
  if (g.sure >= 5) {
    t.push(`<i style="left:${g.sure}%"></i>`
      + `<b style="left:${g.sure}%">${Math.round(g.sure)}</b>`);
  }
  // 右端は「能力の上限 100」と重なるので、そこへ寄った馬では出さない
  if (reach - g.sure >= 5 && reach <= 88) {
    t.push(`<i style="left:${reach}%"></i>`
      + `<b style="left:${reach}%">${Math.round(reach)}</b>`);
  }
  return `<div class="hgcum"><b class="l0">0</b>${t.join('')}`
    + `<s>能力の上限 100</s></div>`;
}

function horseGradeBody(h) {
  const g = h.horse_grade;
  if (!g) return '';
  const seg = (cls, v, label) => v > 0
    ? `<span class="hgs ${cls}" style="width:${v}%" title="${label} ${Math.round(v)}"></span>` : '';
  // ランクは星の数（半分刻みの10段）。**塗った星を重ねて幅で切る**——「★★☆」のように
  // 文字を並べると、☆が「半分」なのか「空」なのかが読めないため。
  // 文字の段（S〜E / A〜G）は使えない（既存の grade と見分けが付かない・依頼書 #1）。
  // 走数が足りない馬には出さない（既定は6走）。5走までは、いま出るランクが
  // 生涯のランクから中央値11ポイント以上ずれる。弱いのではなく固まっていないだけ。
  // 星は**今日のレースと同じクラスに出る馬の中での位置**。クラスを書かないと、
  // 未勝利で13%の馬が★★★★になる理由が読めない（未勝利の中では上位10%）。
  // 帯を馬ごとに決めていた頃は、同じレースで数字と星が逆を向く組が8.8%あった。
  const rank = g.stars != null
    ? `<span class="hgstars" title="${escapeHtml(g.band || '')}の中で上位${g.top_percent}％">`
      + `<span class="hgst">★★★★★</span>`
      + `<span class="hgsf" style="width:${g.stars / 5 * 100}%">★★★★★</span></span>`
      + `<span class="hgband">${escapeHtml(g.band || '')}クラスの中で</span>`
    : `<span class="hgr none">星は${g.min_runs || 3}走から</span>`;
  // 2026-09-03 ユーザー指示で、下の説明3行（濃さの読み方・母数と順位・地方や
  // クラスが読めない走の断り）は消した。**帯（「1勝クラスの中で」）と星は残る**ので、
  // 何と比べた位置かは札の横で分かる。数えていない走の断りは画面から消えている。
  return `
    <div class="crh">馬の能力値</div>
    <div class="hgnum"><b>${Math.round(g.pct)}</b><i>％</i>${rank}</div>
    <div class="hgbar">
      ${seg('s1', g.sure, 'いま確かな分')}
      ${seg('s2', g.unknown, 'まだ分からない分')}
      ${seg('s3', g.growth, 'まだ伸びる分')}
    </div>
    ${gaugeTicks(g)}
    <div class="hgkey">
      <span class="hgk"><i class="hgc s1"></i>いま確かな分</span>
      <span class="hgk"><i class="hgc s2"></i>まだ分からない分 ${Math.round(g.unknown)}</span>
      <span class="hgk"><i class="hgc s3"></i>まだ伸びる分 ${Math.round(g.growth)}</span>
    </div>
  `;
}

// ── ポップアップの中身を入れ替える別画面 ────────────────────
// 依頼書: businesses/design/dept/reception/data/briefs/2026-09-02_horse-level-rank.md
//   質問9「ボタンを置いて、押したところに別画面で見れるようにしたい」
//   質問10 ボタンはポップアップの中／質問11 重ねずに中身を入れ替える
//   質問12 出すのは押した1頭だけ／質問13 縦に伸ばしてよい
// 2026-09-03 ユーザー指示で「条件べつの見立て」もここへ移した（最初はふだんの面に
// 直接出していた）。**馬の格（％とランク）は未実装。**出来たらこの表に1行足すだけで
// ボタンが2つに増える。
//
// 閉じ方は既存のまま（「閉じる」ボタン・背景・Esc でポップアップごと閉じる）。
// **別画面から戻る手段は依頼書に書かれていないので実装側で決めた**（「← 戻る」）。
// 閉じるだけにすると、見るたびに馬名を押し直すことになるため。
// **1画面にまとめてある**（2026-09-03 ユーザー指示「馬の格と条件べつの見立てを
// ひとまとめに」）。最初はボタン2つ・別画面2つで作ったが、開いた先でさらに選ばせる形に
// なっていた。基準の1枚 #18「畳むのは1階層まで。開いた先でさらに押させない」に揃えた。
// 並びは 馬の格（この馬ぜんぶで1つの数）→ 条件べつの見立て（34枠の内訳）。全体 → 内訳の順。
const POPUP_PANELS = [
  {
    key: 'power',
    label: '馬の能力詳細',
    render: (h, site) => {
      const a = horseGradeBody(h);
      const b = aptitudeGrid(h, site);
      return (a || b) ? a + b : '';
    },
  },
];

function panelButtons(h, site) {
  const btns = POPUP_PANELS
    .filter((p) => p.render(h, site))
    .map((p) => `<button type="button" class="ppb" data-panel="${p.key}">`
      + `${escapeHtml(p.label)}<i class="apop">▸</i></button>`).join('');
  return btns ? `<div class="ppbrow">${btns}</div>` : '';
}

function panelBodies(h, site) {
  return POPUP_PANELS.map((p) => {
    const body = p.render(h, site);
    if (!body) return '';
    // 「← 戻る」は置かない。**同じボタンをもう一度押すと表に戻る**形にしたので、
    // 戻る手段が2つあると押しどころが分かれる。ボタンは表と入れ替わらない位置にある
    return `<div class="ppanel" data-panel-body="${p.key}" hidden>${body}</div>`;
  }).join('');
}

// 開いている面を切り替える。key が空なら「ふだんの面」へ戻る。
// ポップアップを開くたびに showPanel(p, '') で必ずふだんの面から始める。
function showPanel(popup, key) {
  const main = popup.querySelector('.pmain');
  if (!main) return;
  main.hidden = !!key;
  popup.querySelectorAll('[data-panel-body]').forEach((el) => {
    el.hidden = el.dataset.panelBody !== key;
  });
  // 同じボタンで行き来するので、いまどちらの面かをボタンの文字で示す
  popup.querySelectorAll('.ppb').forEach((b) => {
    const p = POPUP_PANELS.find((x) => x.key === b.dataset.panel);
    const on = b.dataset.panel === key;
    b.classList.toggle('on', on);
    b.innerHTML = on
      ? `<i class="apop">◂</i>${escapeHtml('表にもどす')}`
      : `${escapeHtml((p && p.label) || '')}<i class="apop">▸</i>`;
  });
  const body = popup.querySelector('.pbody');
  if (body) body.scrollTop = 0;     // 入れ替えたら必ず上から読ませる
}

// 赤オッズの境目（ODDS_HOT / oddsHotClass）は app.js に移した（2026-08-26）。
// WIN5の画面でも同じ境目を使うため。

// 106-spec §4: 柱（新聞の1頭ぶんの縦帯）。押すと馬名ポップアップが開く。
// 押しどころを縦書きの馬名（幅13px）だけにすると狭すぎるので、柱ごとボタンにする。
function spineHtml(h) {
  return `<button type="button" class="aspine" data-pop="${h.number}">
    ${markBadge20(h)}${umaBox(h.number, h.gate, 'sm')}
    <span class="vname">${escapeHtml(h.name)}</span><i class="apop">▸</i>
  </button>`;
}

// ============================================================
// 111-spec: 自分の印（印のマスを押す → 下からシートが上がる）
//
// AIの印（柱の ◎○▲△・穴・地雷）とは列を分ける。**左端が自分の印で押せる、
// その右の柱がAIの印で押せない。** 出馬表は「印を付ける」（1頭1行・全頭が1画面に
// 入る）と「戦績5走」（従来の札）を切り替えられる。既定は従来どおり戦績5走。
//
// クラスの接頭辞は mm-（my mark）。印のマス自体は札・1行の両方で同じ mmCell を使う。
// 重複ルール: ◎○▲は1頭まで（別の馬に付けると前の馬から自動で外れる）／△☆は複数可。
// 保存: localStorage の mymark:{race_id}。端末をまたぐ同期はしない。
// ============================================================
// 消（＝この馬は切る）と ー（＝見たうえで印なし）も印のひとつとして扱う。
// 印を取り消すのは「いま付いている印をもう一度押す」（2026-08-06 ユーザー決定で
// 「元に戻す」「閉じる」のボタンを外したため、消しゴム専用のボタンは持たない）。
// ✓（チェック）は 2026-09-02 追加。◎○▲△☆と同じ「買う側」の印で、頭数の上限は持たない
// （◎○▲は1頭まで＝MM_SINGLE。✓ はそこに入れない）。並びは ☆ の次・消 の手前。
const MM_MARKS = ['◎', '○', '▲', '△', '☆', '✓', '消'];
const MM_CLS = { '◎': 'm1', '○': 'm2', '▲': 'm3', '△': 'm4', '☆': 'm5', '✓': 'm7', '消': 'm6' };
const MM_SINGLE = new Set(['◎', '○', '▲']);   // 1頭までの印
const MM = { key: '', marks: {}, target: null, by: {}, sheet: null, shade: null };

function mmLoad(raceId) {
  MM.key = `mymark:${raceId}`;
  try { MM.marks = JSON.parse(localStorage.getItem(MM.key)) || {}; } catch (e) { MM.marks = {}; }
  // ー は 2026-08-07 に廃止。前に保存した ー は読み捨てる
  // （ボタンが無くなったので、残しても押して消せない印になるため）
  let dropped = false;
  for (const k of Object.keys(MM.marks)) {
    if (!MM_CLS[MM.marks[k]]) { delete MM.marks[k]; dropped = true; }
  }
  if (dropped) mmSave();
}
// localStorage が使えない環境（プライベートブラウズ等）でも印は付く。保存されないだけ。
function mmSave() {
  try { localStorage.setItem(MM.key, JSON.stringify(MM.marks)); } catch (e) { /* 保存しないだけ */ }
}
// 同じ印をもう一度押したら外す（＝印なしに戻す）。それが唯一の取り消し方法
function mmSet(n, mk) {
  if (mk === null || MM.marks[n] === mk) { delete MM.marks[n]; mmSave(); return; }
  if (MM_SINGLE.has(mk)) {
    for (const k of Object.keys(MM.marks)) {
      if (MM.marks[k] === mk && String(k) !== String(n)) delete MM.marks[k];
    }
  }
  MM.marks[n] = mk;
  mmSave();
}

// 印のマス。中身（記号・色）は mmPaint がまとめて書き込むので、ここでは空の器だけ作る
function mmCell(h) {
  return `<button type="button" class="mm-my" data-my="${h.number}"${h.scratched ? ' disabled' : ''}>`
    + '<span class="v e">—</span></button>';
}

// 「印を付ける」モードの1行。札から戦績5走を落とし、AIの点数・評価を残したもの
// 137-spec（2026-10-07・mockup-254 案A）: 見た目は白い角丸の表に1頭1行（CSS）。馬名の印は ›、人気は「6人気」
// 111-spec §3.6: 馬名は押せる（札の柱と同じ馬名ポップアップが開く）。戦績5走を落とした
// モードなので、戦績を見る道がここに無いと「印を付ける」から戻らないと確かめられない。
// ポップアップ（#pop-N）は renderShutuba20 が出走馬ぶん出しており、モードによらず同じものを開く。
function mmRow(h) {
  if (h.scratched) {
    // 取消馬にはポップアップそのものが無い（renderShutuba20 が live だけ作る）ので押せない
    return `<div class="mm-row scr" data-n="${h.number}">${mmCell(h)}
      <span class="mm-ai"><span class="none">—</span></span>
      <span class="mm-c">${umaBox(h.number, h.gate, 'sm')}<span class="nm"><span class="t">${escapeHtml(h.name)}</span></span>
        <span class="tot">（取消）</span><span class="od">—</span></span></div>`;
  }
  return `<div class="mm-row${h.ability_mark ? ' pred' : ''}" data-n="${h.number}"><span class="rv-rk"></span>${mmCell(h)}
    <span class="mm-ai">${markBadge20(h) || '<span class="none">—</span>'}</span>
    <span class="mm-c"><span class="mm-hnleg">${umaBox(h.number, h.gate, 'sm')}${legDots(h.running_style)}</span><span class="mm-nmwrap"><button type="button" class="nm" data-pop="${h.number}"><span class="t">${escapeHtml(h.name)}</span><i class="apop">›</i></button>${mmSub(h)}</span>
      <span class="tot"><span class="tsc">${fmtNum(dispScore(h), 1)}</span><i class="grade ${gradeClass(dispGrade(h))}">${gradeDisp(dispGrade(h))}</i>${rvRing(h)}</span>
      <span class="od${oddsHotClass(h.odds)}"><span class="ov">${h.odds != null ? h.odds.toFixed(1) : '—'}</span><i>倍</i>
        <span class="pp">${h.popularity ?? '—'}人気</span></span></span></div>`;
}

// 一覧の2行目（2026-09-03 ユーザー指示）。性齢・騎手・斤量・馬体重を出す。
// **1行に足せない。**375px幅の1行目は 印30 + AI30 + 馬番28 + 点数54 + オッズ52 で
// 埋まっており、馬名に残るのは180px前後しかない。名前の下に敷く。
function mmSub(h) {
  const kg = h.weight_carried != null ? String(h.weight_carried).replace(/\.0$/, '') : '—';
  const bw = h.body_weight != null
    ? `${h.body_weight}${h.body_weight_diff != null
      ? `(${h.body_weight_diff > 0 ? '+' : ''}${h.body_weight_diff})` : ''}` : '';
  // 全角の英字・記号（Ｍ．デムーロ）は半角にする。1行に収めるため（2026-10-06）
  const j = h.jockey && h.jockey !== 'N/A'
    ? h.jockey.replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)) : '—';
  return `<span class="mm-sub"><span>${escapeHtml(h.sex_age ?? '')}</span>`
    + `<span>${escapeHtml(j)}</span><span>${escapeHtml(kg)}kg</span>`
    + (bw ? `<span>${escapeHtml(bw)}</span>` : '') + '</span>';
}

// 111-spec §3.4（mockup-86 案C）: 札（戦績5走）の中の印の1行。
// 一覧のマスと違い**シートは開かず、押した印がその場で付く**。
// 札は幅に余裕が無い（1行目の余りは最悪の馬で56px）ので、横に列を足さず縦に1行敷く。
// そのぶん札は1枚38px高くなる（14頭で 4,417px → 4,919px＝+11.4%・実測）。取消馬には出さない。
function mmInline(h) {
  if (h.scratched) return '';
  return `<div class="mm-in" data-n="${h.number}"><span class="lb">自分の印</span>`
    + MM_MARKS.map((m) => `<button type="button" class="${MM_CLS[m]}" data-mk="${m}">${m}</button>`).join('')
    + '</div>';
}

// ラベルを「印を付ける／戦績5走」から「印／戦績」へ縮めた（2026-08-27）。
// この行の右端にトッピングの2つ（掛け合わせ｜材料）を並べるため。3つで204px使っていて、
// それが行の58%だった。縮めると136pxになり、320px幅の端末でも27px余る。
// .tpctl は setupTopping がここ（.mm-tp）へ差し込む。
// 「コース」は 2026-08-27 にタブからここへ移した。押すとポップアップ（#pop-course）が開く。
// 印／戦績／新聞 と違って表示を切り替えるものではないので、3つの帯の中には入れない。
// course_entities が無いレース（コースが確定できなかったぶん）はボタンごと出さない。
// 2026-09-08: 4つ目「馬券」（買い目シミュレーター）を足した。買い目タブからは外し、
// ここが唯一の入口になる。あわせて「コース」を上の帯（.secthead）へ移した。
// 4つ目を足すと1段目が 351px になってバーが2段から3段に増えるため（333pxに対し余り16px）。
// コース55pxを帯へ逃がすと 286px に収まり、高さは今までどおり（実測）。
// 帯の中のコース（2026-09-08・案A）。メンバー札の右・荒れ度の左に置く。
// 見た目は帯の決まりどおり白の枠線＋白文字。押した先は今までと同じ #pop-course。
function crsBand(site) {
  return (site && site.course_entities)
    ? '<button type="button" class="crsb2" data-pop="course">コース</button>' : '';
}

// 2026-09-17: 「戦績」の面を切り替えバーから外した（予想をはじめる・仕様 2026-09-17_払う比べるだけで印が決まる画面.md）。
// 札の一覧（.shlist）は面の切り替え処理が参照するので DOM に残している（予想の画面はもう読んでいない。2026-09-17）。
function mmBar(site) {
  return `<div class="mm-bar">
    <span class="mm-seg">
      <button type="button" data-view="mark" class="on">印</button>
      <button type="button" data-view="paper">新聞</button>
      <button type="button" data-view="tenkai">展開</button>
      <button type="button" data-view="baken">馬券</button>
    </span>
    <span class="mm-tp"></span>
  </div>`;
}

// オッズの「更新」ボタン（2026-10-10 ユーザー「netkeibaみたいに更新ボタンを押したら更新される」・142-spec）。
//   押すたびに Cloudflare Workers（部署/競馬部/動かすもの/odds_worker）が JRA から取ったオッズを使う。誰の端末でも同じ。
//   同じレースは20秒に1回まで JRA へ行き、それより早い呼び出しには前に取った分が返る。
//   はじめは即PATの中継役（Mac mini・Tailscale）に取らせていたが、同日ユーザー「Tailscale使わない形にしたい」
//   「Mac mini の住所がインターネットから見えるのは嫌」で Cloudflare に移した。
//   Cloudflare に届かない時は、公開済みの最新の予想JSONと全券種オッズを読み直す（公開は裏の処理。発走10〜2分前は2分ごと・139-spec）。
//   どちらもオッズ・人気・期待値と取得時刻だけを差し替える。
//   ページを読み直さないのは、開いているタブ・スクロール位置・ポップアップを崩さないため。
//   馬の値は site.horses の中身を書き換えるので、後から開く札・ポップアップも新しいオッズで描かれる
const ODDS_WORKER = 'https://ans-odds.ans-odds.workers.dev';
const ODDS_WORKER_WAIT_MS = 15000;   // 返事を待つ上限。Cloudflare から JRA への取得は 0.7秒（2026-10-10 実測）

// 更新ボタンの中身。出馬表の印の一覧と、馬券の表（simulator.js が描く）の見出しの2か所で使う
function oddsRfHtml() {
  return '<button type="button" class="od-rf" aria-label="オッズを更新"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M12.4 1.6v2.9H9.5"/></svg><span class="od-lb">オッズ</span><span class="glow" aria-hidden="true"></span></button>';
}

// ボタンは出馬表と馬券の表の2つ。馬券の表は選ぶたびに描き直されてボタンも作り直されるので、押されたのは .race20 で受ける。
//   どちらを押しても同じ取り方で、両方の表を新しいオッズにする。取っている間はもう片方を押しても何もしない
function setupOddsRefresh(site, oddsAll, id) {
  const root = document.querySelector('.race20');
  if (!root || site.status !== 'prediction') return;
  let busy = false;
  root.addEventListener('click', async (ev) => {
    let btn = ev.target.closest('.od-rf');
    if (!btn || busy) return;
    busy = true;
    // mockup-286 案B（2026-10-10 ユーザー「Bで本番に入れて」）：待つ間はボタンの縁が回り、一覧のオッズの文字の上を光が流れる。
    //   動きを減らす設定の端末では、前と同じく矢印を回すだけにする
    const motion = !ODDS_REDUCE && typeof btn.animate === 'function';
    const list = btn.closest('.mm-list, .sim-list');
    const inSim = !!(list && list.classList.contains('sim-list'));
    const prev = {};
    site.horses.forEach((h) => { prev[h.number] = [h.odds, h.popularity]; });
    if (motion) {
      btn.classList.add('glowing');
      if (list) {
        list.querySelectorAll('.mm-row, .sim-r').forEach((r, i) => r.style.setProperty('--od-i', i));
        list.classList.add('od-wait');
      }
    } else btn.classList.add('spin');
    const before = (site.prediction || {}).odds_fetched_at || '';
    let msg;
    try {
      const live = await oddsFromWorker(id);
      if (live && live.error) {
        msg = live.error;   // 発売前。描き直すものは無い
      } else {
        let closed = '';
        if (live) applyLiveOdds(site, oddsAll, live);
        else closed = await oddsFromSite(site, oddsAll, id);
        if (list) list.classList.remove('od-wait');
        paintOdds(site, motion ? prev : null);
        const simWas = inSim && motion ? simOddsTexts(list) : null;
        if (simRefresh) simRefresh();
        // 馬券の表は描き直しでボタンごと作り直される。字の入れ替えは新しいボタンで行う
        if (inSim) {
          const nb = document.querySelector('#om-panel-body .od-rf');
          if (nb) btn = nb;
          if (simWas) simOddsSweep(simWas);
        }
        const after = (site.prediction || {}).odds_fetched_at || '';
        msg = closed || (after && after !== before ? '更新済' : '最新');
      }
    } catch (e) {
      msg = '失敗';
    }
    btn.classList.remove('spin', 'glowing');
    if (list) list.classList.remove('od-wait');
    if (motion && msg === '失敗') {
      btn.animate([0, -6, 5, -4, 3, -1.5, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 420, easing: 'ease-out' });
    }
    const label = btn.querySelector('.od-lb');
    await oddsLabel(btn, label, msg, motion);
    setTimeout(async () => { await oddsLabel(btn, label, 'オッズ', motion); busy = false; }, 1500);
  });
}

// 馬券の表のオッズと人気の字を、上の行から順に覚える（描き直す前に呼ぶ）
function simOddsTexts(list) {
  return [...list.querySelectorAll('.sim-r .sim-od')].map((od) => {
    const b = od.querySelector('b'), sm = od.querySelector('small');
    return { b: b ? b.textContent : '', hot: !!(b && b.classList.contains('hot')), sm: sm ? sm.textContent : '' };
  });
}

// 描き直した馬券の表に光の帯を通す。変わった行は帯が通るまで前の字を見せ、通った所で新しい数字にピントを合わせる
//   （出馬表の paintOdds と同じ見え方）。行の並びは馬番順で、描き直しの前後で変わらない
function simOddsSweep(was) {
  const list = document.querySelector('#om-panel-body .sim-list');
  const sweep = list ? oddsSweep(list, '.sim-r') : null;
  if (!sweep) return;
  list.querySelectorAll('.sim-r').forEach((row, i) => {
    const od = row.querySelector('.sim-od');
    const b = od && od.querySelector('b');
    const w = was[i];
    if (!b || !w) return;
    const sm = od.querySelector('small');
    const now = { b: b.textContent, hot: b.classList.contains('hot'), sm: sm ? sm.textContent : '' };
    const moved = now.b !== w.b || now.sm !== w.sm;
    const show = (v) => {
      b.textContent = v.b;
      b.classList.toggle('hot', v.hot);
      if (sm) sm.textContent = v.sm;
    };
    if (moved) show(w);
    setTimeout(() => {
      if (!b.isConnected) return;
      if (!moved) {
        b.animate([{ opacity: 1 }, { opacity: 0.55 }, { opacity: 1 }], { duration: 380, easing: 'ease-in-out' });
        return;
      }
      show(now);
      b.animate([{ filter: 'blur(7px)', opacity: 0.1, transform: 'scale(.86)' }, { filter: 'blur(0)', opacity: 1, transform: 'none' }], ODDS_SOFT);
      const a = parseFloat(w.b), z = parseFloat(now.b);
      if (!isNaN(a) && !isNaN(z) && a !== z) {
        const cls = z < a ? 'od-fl-dn' : 'od-fl-up';
        od.classList.add(cls);
        setTimeout(() => od.classList.remove(cls), 1600);
      }
    }, sweep(row));
  });
}

// ---- オッズを更新した時の動き（mockup-286 案B）----
const ODDS_REDUCE = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
// バネの動き。SwiftUI の spring(response:, dampingFraction:) と同じ式を CSS の linear() に写す（linear() が使えない端末は近い曲線）
function oddsSpring(response, damping) {
  const w = 2 * Math.PI / response, z = damping, wd = w * Math.sqrt(1 - z * z);
  const T = Math.min(2.5, Math.log(1000) / (z * w));
  const pts = [];
  for (let k = 0; k <= 50; k++) {
    const t = T * k / 50;
    pts.push(k === 50 ? 1 : +(1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t))).toFixed(4));
  }
  const lin = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('animation-timing-function', 'linear(0, 1)');
  return { easing: lin ? `linear(${pts.join(',')})` : 'cubic-bezier(.2,.9,.3,1)', duration: T * 1000 };
}
const ODDS_SOFT = oddsSpring(0.5, 0.86);
const ODDS_SNAPPY = oddsSpring(0.38, 0.78);
const ODDS_SCAN_MS = 720;   // 光の帯が一覧の上から下まで通る時間

// ボタンの字を、ぼかしながら入れ替える。ボタンの幅もバネで追う
async function oddsLabel(btn, lb, text, motion) {
  if (!motion || lb.textContent === text) { lb.textContent = text; return; }
  const w0 = btn.offsetWidth;
  const out = lb.animate([{ opacity: 1, filter: 'blur(0)', transform: 'none' }, { opacity: 0, filter: 'blur(3px)', transform: 'scale(.86)' }],
    { duration: 110, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
  await out.finished.catch(() => {});
  lb.textContent = text;
  const w1 = btn.offsetWidth;
  if (w0 !== w1) btn.animate([{ width: `${w0}px` }, { width: `${w1}px` }], ODDS_SNAPPY);
  lb.animate([{ opacity: 0, filter: 'blur(3px)', transform: 'scale(.86)' }, { opacity: 1, filter: 'blur(0)', transform: 'none' }], ODDS_SNAPPY);
  out.cancel();
}

// 光の帯を一覧（出馬表の印の一覧か馬券の表）の上から下へ1回通す。
//   戻り値は「その行を帯が通る時刻（ミリ秒）」を返す関数。一覧が見えていなければ null
function oddsSweep(list, rowSel) {
  if (!list || list.classList.contains('off') || !list.offsetParent) return null;
  const rows = list.querySelectorAll(rowSel);
  if (!rows.length) return null;
  let scan = list.querySelector('.od-scan');
  if (!scan) {
    scan = document.createElement('div');
    scan.className = 'od-scan';
    list.appendChild(scan);
  }
  const H = list.offsetHeight, top0 = rows[0].offsetTop - 90;
  scan.animate([
    { transform: `translateY(${top0}px)`, opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.85 },
    { transform: `translateY(${H}px)`, opacity: 0 },
  ], { duration: ODDS_SCAN_MS, easing: 'cubic-bezier(.45,.05,.4,1)' });
  // 帯の曲線（cubic-bezier(.45,.05,.4,1)）で、進み具合 p に届く時刻を逆に解く
  const at = (p) => {
    const bz = (a, b, m) => 3 * a * m * (1 - m) ** 2 + 3 * b * m * m * (1 - m) + m ** 3;
    let lo = 0, hi = 1;
    for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (bz(0.05, 1, m) < p) lo = m; else hi = m; }
    return bz(0.45, 0.4, lo);
  };
  return (row) => {
    const y = row.offsetTop + row.offsetHeight / 2;
    return Math.max(0, at((y - top0) / (H - top0)) * ODDS_SCAN_MS - 30);
  };
}

// Cloudflare に JRA のオッズを取ってもらう。届かない・JRA から取れなかった時は null（公開済みの値へ回る）。
//   「発売前」と断られた時は { error: '発売前' }（公開済みの値にも新しいものは無いので回らない）
async function oddsFromWorker(id) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), ODDS_WORKER_WAIT_MS) : null;
  try {
    const res = await fetch(`${ODDS_WORKER}/odds/${id}`, { cache: 'no-store', signal: ctl ? ctl.signal : undefined });
    const body = await res.json().catch(() => null);
    if (res.ok && body && body.ok && body.odds_all) return body.odds_all;
    if (res.status === 422 && body && /発売前/.test(body.error || '')) return { error: '発売前' };
    return null;
  } catch (e) {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Cloudflare が取った全券種オッズ（odds_all-1.x）を site に写す。人気と期待値は keiba_publish.py の
//   live_odds_one と同じ式（人気＝オッズの低い順・同じなら馬番の小さい順／期待値＝勝率×オッズ−1 を小数2桁）
function applyLiveOdds(site, oddsAll, live) {
  const tan = (live.odds || {}).tansho || {};
  const runners = site.horses.filter((h) => !h.scratched);
  const ranked = runners.filter((h) => tan[h.number] != null)
    .sort((a, b) => (tan[a.number] - tan[b.number]) || (a.number - b.number));
  const pop = {};
  ranked.forEach((h, i) => { pop[h.number] = i + 1; });
  runners.forEach((h) => {
    const o = tan[h.number] != null ? Number(tan[h.number]) : null;
    h.odds = o;
    h.popularity = pop[h.number] ?? null;
    h.ev = (h.estimated_prob && o) ? Math.round((h.estimated_prob * o - 1) * 100) / 100 : null;
  });
  const p = site.prediction;
  if (p) {
    const at = String(live.official_datetime || live.fetched_at || '').replace(' ', 'T').slice(0, 16);
    if (at) p.odds_fetched_at = at;
    if (p.odds_basis === 'オッズ未取得') {
      p.odds_basis = '中間オッズ';
      if ('analysis_state' in p) p.analysis_state = '中間オッズ版';
    }
  }
  replaceOddsAll(oddsAll, live);
}

// 公開済みの最新の予想JSONと全券種オッズを読み直して site に写す。予想中でなくなっていたら '締切'
async function oddsFromSite(site, oddsAll, id) {
  const [fresh, freshOdds] = await Promise.all([
    getData(`data/races/${id}.json`),
    getData(`data/odds/${id}.json`).catch(() => null),
  ]);
  const closed = fresh.status !== 'prediction' ? '締切' : '';
  const fp = fresh.prediction || {};
  // 前に Cloudflare から取ったオッズの方が新しければ、公開済みの古い値で戻さない（時刻は "YYYY-MM-DDTHH:MM" で並ぶ）
  const cur = (site.prediction || {}).odds_fetched_at || '';
  if (cur && fp.odds_fetched_at && String(fp.odds_fetched_at) < String(cur)) return closed;
  const byNum = {};
  (fresh.horses || []).forEach((h) => { byNum[h.number] = h; });
  site.horses.forEach((h) => {
    const n = byNum[h.number];
    if (!n) return;
    h.odds = n.odds; h.popularity = n.popularity; h.ev = n.ev;
  });
  if (site.prediction) {
    ['odds_fetched_at', 'odds_basis', 'analysis_state'].forEach((k) => { if (k in fp) site.prediction[k] = fp[k]; });
  }
  replaceOddsAll(oddsAll, freshOdds);
  return closed;
}

// 全券種オッズは同じ入れ物の中身を入れ替える（シミュレーターがこの入れ物を持っている）
function replaceOddsAll(oddsAll, fresh) {
  if (!oddsAll || !fresh || typeof fresh.schema_version !== 'string'
      || fresh.schema_version.indexOf('odds_all-1.') !== 0) return;
  Object.keys(oddsAll).forEach((k) => { delete oddsAll[k]; });
  Object.assign(oddsAll, fresh);
}

// 画面に出ている馬ごとのオッズ（印の一覧・新聞・札）と取得時刻を、site の値で塗り直す。
//   prev（押す前の {馬番: [オッズ, 人気]}）を渡すと、印の一覧は光の帯が通った行から新しい数字にピントを合わせ、
//   下がった馬に薄い赤・上がった馬に薄い青を一瞬灯す（mockup-286 案B）。新聞・札はその場で書き換えてぼかしから戻すだけ
function paintOdds(site, prev) {
  const sweep = prev ? oddsSweep(document.querySelector('.race20 .mm-list'), '.mm-row') : null;
  site.horses.forEach((h) => {
    if (h.scratched) return;
    const was = prev && prev[h.number];
    const moved = !!was && (was[0] !== h.odds || was[1] !== h.popularity);
    document.querySelectorAll(`.race20 [data-n="${h.number}"] .od, .race20 [data-h="${h.number}"] .od`).forEach((od) => {
      const row = sweep ? od.closest('.mm-list .mm-row') : null;
      const paint = () => {
        od.className = `od${oddsHotClass(h.odds)}`;
        const txt = h.odds != null ? h.odds.toFixed(1) : '—';
        const ov = od.querySelector('.ov');
        if (ov) ov.textContent = txt;
        else if (od.firstChild && od.firstChild.nodeType === 3) od.firstChild.nodeValue = txt;
        const pp = od.querySelector('.pp');
        if (pp) pp.textContent = `${h.popularity ?? '—'}人気`;
        else {
          const is = od.querySelectorAll('i');
          if (is.length >= 2) is[is.length - 1].textContent = `${h.popularity ?? '—'}人`;
        }
        if (!was) return;
        const target = ov || od;
        if (moved) {
          target.animate([{ filter: 'blur(7px)', opacity: 0.1, transform: 'scale(.86)' }, { filter: 'blur(0)', opacity: 1, transform: 'none' }], ODDS_SOFT);
          if (row && was[0] != null && h.odds != null && was[0] !== h.odds) {
            const cls = h.odds < was[0] ? 'od-fl-dn' : 'od-fl-up';
            od.classList.add(cls);
            setTimeout(() => od.classList.remove(cls), 1600);
          }
        } else if (row) {
          target.animate([{ opacity: 1 }, { opacity: 0.55 }, { opacity: 1 }], { duration: 380, easing: 'ease-in-out' });
        }
      };
      const d = row ? sweep(row) : 0;
      if (d) setTimeout(paint, d); else paint();
    });
  });
  // 馬名のポップアップ（予備の表示）は作り直す。1頭だけ見る画面（yoso.js）は自分で読んだ写しを持つので知らせる
  site.horses.forEach((h) => {
    const pop = document.getElementById(`pop-${h.number}`);
    if (pop && !h.scratched) pop.innerHTML = popupBody(h, site);
  });
  window.dispatchEvent(new CustomEvent('ans:odds', { detail: site.horses }));
  const at = (site.prediction || {}).odds_fetched_at;
  const t = at ? String(at).split(/[T ]/)[1] : '';
  const el = document.querySelector('.race20 .r27-oat');
  if (el && t && el.textContent !== t.slice(0, 5)) {
    el.textContent = t.slice(0, 5);
    if (prev) el.animate([{ filter: 'blur(5px)', opacity: 0, transform: 'scale(.9)' }, { filter: 'blur(0)', opacity: 1, transform: 'none' }], ODDS_SOFT);
  }
}

// 既定は「印を付ける」（2026-08-06 ユーザー決定）。従来の札は .shlist 側を off で始める
function mmList(site) {
  const rows = [...site.horses].sort((a, b) => a.number - b.number).map(mmRow).join('');
  // 発走前だけ、見出しの「オッズ」を更新ボタンにする（2026-10-10 ユーザー「netkeibaみたいに更新ボタンを押したら更新される」。
  //   はじめは「オッズ」の下に「↻ 更新」を置いた2行だったが、同日「左のアイコンは残して、更新の部分をオッズにして1行に」）
  const rf = site.status === 'prediction' ? oddsRfHtml() : '';
  // .mf-bar は絞り込みの帯（143-spec）。中身は setupMyMarks の後に mfApply が書く
  return `<div class="mm-list">
      <div class="mf-bar"></div>
      <div class="mm-hd"><span class="h-my">自分</span><span class="h-ai">AI</span>
        <span class="h-c"><span class="h-nm">馬</span>${rvHeadHtml(site)}
          <span class="h-od${rf ? ' has-rf' : ''}">${rf || 'オッズ'}</span></span></div>
      ${rows}
    </div>`;
}

// 印のマスと要約行を、いまの MM.marks に合わせて塗り直す
function mmPaint() {
  document.querySelectorAll('.race20 [data-my]').forEach((b) => {
    const mk = MM.marks[b.dataset.my];
    const v = b.querySelector('.v');
    b.className = 'mm-my' + (mk ? ` set ${MM_CLS[mk]}` : '');
    v.className = mk ? 'v' : 'v e';
    v.textContent = mk || '—';
  });
  // 札の中の1行（.mm-in）も同じ印で塗る。一覧のマスと札は同じ MM.marks を見ている
  document.querySelectorAll('.race20 .mm-in').forEach((row) => {
    const mk = MM.marks[row.dataset.n];
    row.querySelectorAll('button').forEach((b) => b.classList.toggle('on', !!mk && b.dataset.mk === mk));
  });
  // 2026-08-27（155-spec 案2）: **自分の印**で行・札・柱の地を3つに塗り分ける。
  //   消    … 薄い灰。中身の文字を62%に落として沈める
  //   ◎○▲△☆ … 1段濃い青
  //   印なし … 白のまま
  // AIの印（h.ability_mark）とは連動させない。あちらは .pred が別に持っている。
  // 一度付けた印を外すと白へ戻るので、毎回3つとも外してから付け直す。
  document.querySelectorAll('.race20 .acard, .race20 .npcol, .race20 .mm-row').forEach((el) => {
    const n = el.dataset.h || el.dataset.n;
    const mk = MM.marks[n];
    el.classList.remove('my-keshi', 'my-mark');
    if (mk === '消') el.classList.add('my-keshi');
    else if (mk) el.classList.add('my-mark');
  });
  // 2026-09-08: 「自分の印　◎1　消3・7…」の要約行（.mm-sum）は外した（ユーザー指示）。
  // 111-spec §3.5 では、ボトムシートが説明文を出さずに閉じるので、印のマスと
  // この行の2つで「何が起きたか」を示していた。マスの方は残っているので、
  // 付けた印がその場で変わることは今までどおり分かる。
  gekiPaint();
}

// ---------- 自分の激アツ（138-spec・2026-10-07 ユーザー決定・mockup-266 案2） ----------
// 絞り込み（yoso.js のランクの1ページ）で、気に入った馬に長押しで押す判子。✓・消・◎○▲とは別に、1頭ずつ付け外しできる。
// 記録は端末の中だけ（gekiatsu:{race_id} に馬番の一覧）。端末をまたいでは残らない。
// 判子の絵と記録の読み書き（gekiStampSvg・gekiLoad・gekiSave・ensureGekiDefs）は app.js（yoso.js からも呼ぶため）
// 出馬表の一覧：自分の印の丸の右上に、小さな判子
function gekiPaint() {
  const raceId = new URLSearchParams(location.search).get('id');
  if (!raceId) return;
  const set = gekiLoad(raceId);
  document.querySelectorAll('.race20 .mm-list [data-my]').forEach((b) => {
    const old = b.querySelector('.mm-geki');
    const on = set.has(Number(b.dataset.my));
    if (on && !old) {
      ensureGekiDefs();
      b.insertAdjacentHTML('beforeend', `<i class="mm-geki" title="自分の激アツ">${gekiStampSvg(20)}</i>`);
    } else if (!on && old) old.remove();
  });
}
// 絞り込みで押した・外したとき（絞り込みを閉じてもページを読み直さない時があるので、その場で描き直す）
document.addEventListener('gekiatsu-change', gekiPaint);

// ---------- 出馬表の絞り込み（143-spec・2026-10-18 ユーザー決定。2026-10-19 見直し＝mockup-318） ----------
// 一覧の上に「かけている条件の札（✕で外す）＋絞り込みボタン」。シートで条件を選び、合う馬を上に集め、
// 外れた馬は**消さずに薄くして下へ沈める**（沈んだ馬にも印は付けられる）。段どうしは「全部そろう」、脚質の中は「どれか」。
// 並びと濃さを変えるだけで、自分の印・AIの印・買い目シート・馬券の面には触らない（⑨）。
// 条件は端末に1つだけ保存し、次に開いたどのレースにもそのままかける（⑩ ユーザー「残す」）。
// 2026-10-19 見直し（ユーザー「デフォルトの絞り込み条件がいらない／人気もいらない／直近5走とか全て入れて／何ランク以上にして」ほか）：
//   ・ランクのページの札22枚と段5つを、ランクのページと同じ値（yoso.js の YosoRanks）で「〜以上」に絞る。D以上は全部なので置かない
//   ・最初からある「よく使う」5つ・人気・評価を外した。「よく使う」は自分で足した組み合わせだけ
//   ・見た目は iPhone の設定アプリに寄せた（灰色の地に白い角丸の箱・スライダー）
//   ・札と段に、成績の「ランクの見どころ」と同じ S と D の差の点（差25以上＝緑・10未満＝赤）。札の名前（ⓘ）を押すとその札の成績の表
// 2026-10-21（mockup-357・ユーザー「案Aで、はてな押したら棒グラフが見えるようにしたい」）：
//   ・差の点を「+39」の数字の札に替え、段の行の右にも出す。ⓘ で開く所に S〜D の柱（成績のページと同じ物差し）を足し、表はその下に残す
// 2026-10-25（ユーザー「複数選択するとA and Bだけど、A or Bもできるようにしたい」）：
//   ・ランクの札・段どうしを「全部そろう」か「どれか1つ」かで選べるようにした（or）。脚質・印とは今までどおり「全部そろう」
//   ・どれか1つの時、ランクの無い札・「初」の札は当たりにも外れにも数えない。かけた札が全部それなら外さずに残す（⑪と同じ）
const MF_KEY = 'mmfilter';
const MF_QUICK_KEY = 'mmfilter-quick';   // 自分で足した「よく使う」（⑥）
// 予想の「消す馬」の段（yoso.js）で使う条件。出馬表の条件とは別に覚える（2026-10-19 ユーザー決定。
//   出馬表で「調教A以上」をかけたまま開くと、強い馬が消す候補に並ぶため）。「よく使う」は出馬表と同じ一覧
const MF_YOSO_KEY = 'mmfilter-yoso';
const MF_LV = ['S', 'A', 'B', 'C', 'D']; // 条件の値はランクの字の位置 0〜4（0＝S・2＝B）。向き（dir）が以上なら B以上、以下なら B以下
// 以上と以下は全部の札で1つの向き（mockup-321 案B・2026-10-19 ユーザー「A以上で探したい時と、C以下で探したい時がある」）。
//   以上で使えるのは S〜C（0〜3）、以下で使えるのは A〜D（1〜4）。S以下・D以上は全部の馬なので置かない
const MF_PT = { S: 5, A: 4, B: 3, C: 2, D: 1 };
const MF_RC = { S: '#0B5E2E', A: '#1F6B3A', B: '#4E5862', C: '#8E4A36', D: '#A32B1F' };   // yoso.css .m225 .r-S〜.r-D と同じ
const MF_RS = ['逃', '先', '差', '追'];
// 段と札の並び・段の色はランクのページ（yoso.js M225_GROUPS・yoso.css .m225 .g1〜.g5）と同じ
const MF_GROUPS = [
  ['馬の力', '#8E5BC4', ['直近5走', '前走', '2走前', '3走前', '4走前', '5走前']],
  ['条件', '#2F7FD1', ['コース', '場', '距離', '回り', '馬場', '内外', '頭数', '流れ']],
  ['状態', '#D9557A', ['調教']],
  ['人と血統', '#C9961A', ['騎手', '種牡馬', '調教師', '母父']],
  ['コースの傾向', '#34A853', ['枠', '脚質', '前走コース']],
];
const MF_KEYS = MF_GROUPS.flatMap(([g, , cs]) => [`g:${g}`, ...cs.map((c) => `c:${c}`)]);
// 一覧の評価の列（幅38px）に出す札の短い名前
const MF_SHORT = { 直近5走: '直近', '2走前': '2走', '3走前': '3走', '4走前': '4走', '5走前': '5走', 種牡馬: '父', 調教師: '厩舎', 前走コース: '前コ',
  馬の力: '力', 人と血統: '人', コースの傾向: '傾向' };
const MF_GAP_BIG = 25;
const MF_GAP_SMALL = 10;   // 差の点の境目（stats.js の RG_BIG・RG_SMALL と同じ）
const MF_H_MAX = 60;       // ⓘ で開く柱の物差し（0〜60頭）。成績のページ（stats.js RG_H_MAX）と同じ
const MF_STAR = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.6l1.9 4 4.4.5-3.3 3 .9 4.3L8 11.3 4.1 13.4l.9-4.3-3.3-3 4.4-.5z" fill="#fff"/></svg>';
const MF_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h12M4.5 8h7M7 13h2" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>';
const MF = { s: null, quick: [], site: null, sheet: null, shade: null, draft: null, edit: false,
  ranks: null, rec: null, open: {}, dt: {}, menu: false,
  mode: 'list', ys: null, onYs: null };   // mode＝いまシートを開いている先（list＝出馬表・yoso＝予想の消す馬）。ys＝消す馬の段の条件   // 段は最初は全部閉じる（2026-10-19 ユーザー「馬の力はデフォルトで閉じておいて」）

const mfEmpty = () => ({ dir: 'up', or: false, th: {}, rs: [], ai: false, mine: false, nox: false });
const mfOk = (i, dir) => Number.isInteger(i) && (dir === 'dn' ? i >= 1 && i <= 4 : i >= 0 && i <= 3);
const mfClone = (s) => JSON.parse(JSON.stringify(s));
// 保存された値は形をそろえてから使う（古い形・壊れた値は捨てて空にする）。
//   2026-10-18 の形（調教 tr: ['S','A'] など）は、S から続く調教のランクだけ「〜以上」に直す。人気・評価は捨てる
function mfNorm(o) {
  const e = mfEmpty();
  if (!o || typeof o !== 'object') return e;
  e.dir = o.dir === 'dn' ? 'dn' : 'up';   // 向きの無い前の保存は「以上」
  e.or = o.or === true;                    // 前の保存は「全部そろう」
  if (o.th && typeof o.th === 'object') {
    MF_KEYS.forEach((k) => { const i = o.th[k]; if (mfOk(i, e.dir)) e.th[k] = i; });
  } else if (Array.isArray(o.tr) && o.tr.length) {
    let i = -1;
    while (i < 4 && o.tr.includes(['S', 'A', 'B', 'C', 'D'][i + 1])) i += 1;
    if (i >= 0 && i <= 3) e.th['c:調教'] = i;
  }
  e.rs = Array.isArray(o.rs) ? o.rs.filter((x) => MF_RS.includes(x)) : [];
  e.ai = o.ai === true; e.mine = o.mine === true; e.nox = o.nox === true;
  return e;
}
function mfLoad() {
  try { MF.s = mfNorm(JSON.parse(localStorage.getItem(MF_KEY))); } catch (e) { MF.s = mfEmpty(); }
  try { MF.ys = mfNorm(JSON.parse(localStorage.getItem(MF_YOSO_KEY))); } catch (e) { MF.ys = mfEmpty(); }
  try {
    const q = JSON.parse(localStorage.getItem(MF_QUICK_KEY));
    MF.quick = Array.isArray(q) ? q.filter((x) => x && typeof x.label === 'string').map((x) => ({ s: mfNorm(x.s) })).filter((x) => !mfIsEmpty(x.s)) : [];
  } catch (e) { MF.quick = []; }
}
// localStorage が使えない環境でも絞り込みは効く。保存されないだけ（印と同じ）
function mfSave() {
  try {
    localStorage.setItem(MF_KEY, JSON.stringify(MF.s));
    localStorage.setItem(MF_YOSO_KEY, JSON.stringify(MF.ys));
    localStorage.setItem(MF_QUICK_KEY, JSON.stringify(MF.quick.map((q) => ({ label: mfTags(q.s).map((t) => t[1]).join('＋'), s: q.s }))));
  } catch (e) { /* 保存しないだけ */ }
}
const mfIsEmpty = (s) => !Object.keys(s.th).length && !s.rs.length && !s.ai && !s.mine && !s.nox;
const mfKey = (s) => { const n = mfNorm(s); if (!Object.keys(n.th).length) n.dir = 'up'; if (!mfOrOn(n)) n.or = false; return JSON.stringify(n); };
// 「どれか1つ」が効くのはランクの条件が2つ以上ある時だけ
const mfOrOn = (s) => s.or && Object.keys(s.th).length >= 2;
const mfSame = (a, b) => mfKey(a) === mfKey(b);
const mfLv = (i, dir) => (dir === 'dn' ? (i === 4 ? 'D' : `${MF_LV[i]}以下`) : (i === 0 ? 'S' : `${MF_LV[i]}以上`));
// 札の名前はランクのページと同じ言い方（コース＝新潟芝1000m など）
function mfLabel(k) {
  const n = k.slice(2);
  if (k.startsWith('g:')) return n;
  const R = (MF.site && MF.site.race) || {};
  const sf = R.surface || '';
  if (n === 'コース') return `${R.track || ''}${sf}${R.distance || ''}m`;
  if (n === '場') return `${R.track || ''}${sf}`;
  if (n === '距離') return `${sf}${R.distance || ''}m`;
  return n;
}
const mfRank = (h, k) => ((MF.ranks || {})[h.number] || {})[k] || null;

function mfMatch(h, s) {
  if (h.scratched) return false;
  // ランクがまだ届いていない間（yoso.js の読み込み待ち）と、そのランクが無い馬・「初」の馬は外さずに残す（⑪と同じ）
  if (MF.ranks) {
    let known = 0; let hit = false;
    for (const [k, i] of Object.entries(s.th)) {
      const g = mfRank(h, k);
      if (!g || g === '初') continue;
      known += 1;
      const ok = s.dir === 'dn' ? MF_PT[g] <= 5 - i : MF_PT[g] >= 5 - i;
      if (ok) hit = true; else if (!mfOrOn(s)) return false;
    }
    if (mfOrOn(s) && known && !hit) return false;
  }
  if (s.rs.length && !s.rs.includes(String(h.running_style || '').trim().charAt(0))) return false;
  if (s.ai && !h.ability_mark) return false;
  const mk = MM.marks[String(h.number)];
  // 自分の印あり＝◎○▲△☆✓のどれか。消は含めない（⑭）
  if (s.mine && !(mk && mk !== '消')) return false;
  if (s.nox && mk === '消') return false;
  return true;
}
const mfCount = (s) => MF.site.horses.filter((h) => mfMatch(h, s)).length;

function mfTags(s) {
  const t = MF_KEYS.filter((k) => s.th[k] !== undefined).map((k) => [k, `${mfLabel(k)}${k.startsWith('g:') ? '（段）' : ''} ${mfLv(s.th[k], s.dir)}`]);
  if (mfOrOn(s)) t.unshift(['or', 'ランクはどれか1つ']);   // ✕で「全部そろう」に戻す
  if (s.rs.length) t.push(['rs', MF_RS.filter((x) => s.rs.includes(x)).join('・')]);
  if (s.ai) t.push(['ai', 'AIの印あり']);
  if (s.mine) t.push(['mine', '自分の印あり']);
  if (s.nox) t.push(['nox', '自分の消を除く']);
  return t;
}
function mfClearKey(s, k) {
  if (k.startsWith('c:') || k.startsWith('g:')) delete s.th[k];
  else if (Array.isArray(s[k])) s[k] = [];
  else s[k] = false;
}

function mfBarHtml() {
  const t = mfTags(MF.s);
  const nc = t.filter(([k]) => k !== 'or').length;   // 数の札は条件の数（どれか1つの札は数えない）
  const live = MF.site.horses.filter((h) => !h.scratched).length;
  const sum = t.length
    ? t.map(([k, l]) => `<span class="mf-tag">${escapeHtml(l)}<button type="button" data-mfx="${escapeHtml(k)}" aria-label="${escapeHtml(l)}を外す">✕</button></span>`).join('')
    : `<span class="mf-tag none">条件なし（${live}頭）</span>`;
  return `<div class="mf-row"><div class="mf-sum">${sum}</div>
      <button type="button" class="mf-btn" data-mfopen>${MF_ICON}絞り込み${nc ? `<span class="n">${nc}</span>` : ''}</button></div>`
    + (t.length ? `<div class="mf-cnt"><b>${mfCount(MF.s)}頭</b>が条件に合う（上に出しています）</div>` : '');
}

// ---------- 勝率・連対率・複勝率の切り替え（145-spec・2026-10-19 ユーザー決定「並び替える輪で」・mockup-342 案3） ----------
// 評価の列を 評価／勝率／連対率／複勝率 に替える。切り替えは列の見出しのボタン（mockup-343 案A・2026-10-19 ユーザー決定
//   「A（押すたびに次へ）で本番に入れて」）。右隣のオッズの更新ボタンと同じ形で、押すたびに 評価→勝率→連対率→複勝率→評価 と進み、
//   字が下から上へ送られる。ボタンの下の4つの点で今どこかを示す。はじめは一覧の上の4つの切り替え（.rv-seg）だったが、これに替えて外した。
// 率は輪で出し（一周＝100%）、上位3頭の輪だけ紺。
// 率を選ぶとその率の高い順に行が滑って並び替わり、行の左上に順位が出る。評価を選ぶと馬番の順に戻る。
// 率は公開時に作った horses[].model_rates（勝率モデルの p_win と、そこから Harville で作った2着以内・3着以内）。
// 率が1頭も無いレース（2026-10-19 より前の公開分）は、切り替えも輪も出さない（今までと同じ見た目）。
// 開いた時はいつも評価から（2026-10-19 ユーザー「開いたらデフォルトは評価になるようにしてほしい」）。前は端末に覚えて次のレースにもかけていた。
const RV_KEYS = [['sc', '評価'], ['win', '勝率'], ['top2', '連対率'], ['top3', '複勝率']];
const RV_STORE = 'ans:rv';
const RV = { k: 'sc', site: null, prev: {} };
const RV_R = 15;
const RV_C = 2 * Math.PI * RV_R;
const rvHas = (site) => ((site && site.horses) || []).some((h) => !h.scratched && h.model_rates);
// 連対率は70%以上を「70+」と出す（案B・research/rates_shrink_PREREG.md）。Harville の連対率は高い帯で出しすぎで、
//   縮める直し方は win-6 で不合格だった（出しすぎ 8.0→4.3 ポイント・半分に届かず）。複勝率は公開時に縮めてあるのでそのまま
const RV_TOP2_CAP = 70;
const rvCapped = (v, k) => k === 'top2' && Math.round(v * 100) >= RV_TOP2_CAP;
// 1%未満は小数1桁で出す（2026-10-25 ユーザー「<1%って表示を直してほしい」）。0.0 にはせず 0.1 で止める
const rvPct = (v, k) => (v * 100 < 0.95 ? Math.max(0.1, v * 100).toFixed(1) : rvCapped(v, k) ? `${RV_TOP2_CAP}+` : String(Math.round(v * 100)));
function rvRing(h) {
  if (!h.model_rates) return '';
  return `<span class="rv-ring"><svg viewBox="0 0 36 36" aria-hidden="true"><circle class="trk" cx="18" cy="18" r="${RV_R}"/>`
    + `<circle class="arc" cx="18" cy="18" r="${RV_R}" stroke-dasharray="${RV_C.toFixed(2)}" stroke-dashoffset="${RV_C.toFixed(2)}"/></svg>`
    + '<span class="rv-n"></span></span>';
}
// 評価の列の見出し。率の無いレースは今までどおりの字だけ
function rvHeadHtml(site) {
  if (!rvHas(site)) return '<span class="h-tot">評価</span>';
  return '<span class="h-tot has-rv"><button type="button" class="rv-hb" aria-label="評価の列を切り替える">'
    + '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6.5 8 3l3.5 3.5"/><path d="M4.5 9.5 8 13l3.5-3.5"/></svg>'
    + `<span class="lbw"><span>${RV_KEYS[0][1]}</span></span><span class="dots4" aria-hidden="true">${RV_KEYS.map(() => '<i></i>').join('')}</span></button></span>`;
}
// 見出しの字を下から上へ送る（続けて押された時は前の送りを先に終わらせる）。動きを減らす設定の端末では差し替えるだけ
function rvRoll(btn, text, animate) {
  const w = btn.querySelector('.lbw');
  if (w._t) { clearTimeout(w._t); w._t = 0; w.firstElementChild.textContent = w._to; [...w.children].slice(1).forEach((x) => x.remove()); w.style.width = ''; }
  const old = w.firstElementChild;
  if (!animate || ODDS_REDUCE || typeof old.animate !== 'function') { old.textContent = text; return; }
  const nu = document.createElement('span');
  nu.textContent = text;
  nu.className = 'nx';
  w.appendChild(nu);
  w.style.width = `${Math.max(old.offsetWidth, nu.offsetWidth)}px`;   // 右端は列に揃っているので左へ伸びる
  const ease = 'cubic-bezier(.3,.7,.2,1)';
  old.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(-100%)', opacity: 0 }], { duration: 260, easing: ease });
  nu.animate([{ transform: 'translateY(100%)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: ease });
  w._to = text;
  w._t = setTimeout(() => { w._t = 0; old.textContent = text; nu.remove(); w.style.width = ''; }, 270);
}
// その率での順位（取消・率の無い馬は数えない）。同じ率は同じ順位
function rvRanks(site, k) {
  const hs = site.horses.filter((h) => !h.scratched && h.model_rates);
  const out = {};
  hs.forEach((h) => { out[h.number] = 1 + hs.filter((x) => x.model_rates[k] > h.model_rates[k]).length; });
  return out;
}
// 数字を前の値から新しい値へ 0.32 秒で数え上げる（続けて押したら前の数え上げは止める）
function rvCount(el, from, to, k) {
  const tok = (el._rvTok = (el._rvTok || 0) + 1);
  const t0 = performance.now();
  const step = (t) => {
    if (el._rvTok !== tok) return;
    const p = Math.min(1, Math.max(0, (t - t0) / 320));
    el.textContent = rvPct(from + (to - from) * (1 - Math.pow(1 - p, 3)), k);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// 並べ替えた行を、前の位置から今の位置へ滑らせる（前の位置に戻してから、変形を外して動かす）
function rvSlide(before) {
  const moved = [];
  before.forEach((top, r) => {
    const dy = top - r.getBoundingClientRect().top;
    if (!dy) return;
    r.style.transition = 'none';
    r.style.transform = `translateY(${dy}px)`;
    moved.push(r);
  });
  if (!moved.length) return;
  document.body.getBoundingClientRect();
  moved.forEach((r) => {
    r.style.transition = 'transform .5s cubic-bezier(.3,.7,.2,1)';
    r.style.transform = '';
  });
  setTimeout(() => moved.forEach((r) => { r.style.transition = ''; }), 560);
}
function rvPaint(animate) {
  const list = document.querySelector('.race20 .mm-list');
  if (!list || !RV.site) return;
  const k = RV.k;
  const idx = RV_KEYS.findIndex((x) => x[0] === k);
  list.classList.toggle('rv-on', k !== 'sc');
  const hb = list.querySelector('.rv-hb');
  if (hb) {
    rvRoll(hb, RV_KEYS[idx][1], animate);
    hb.querySelectorAll('.dots4 i').forEach((d, j) => d.classList.toggle('on', j === idx));
  }
  if (k === 'sc') return;
  const ranks = rvRanks(RV.site, k);
  RV.site.horses.forEach((h) => {
    const row = list.querySelector(`.mm-row[data-n="${h.number}"]`);
    if (!row) return;
    const rk = row.querySelector('.rv-rk');
    if (rk) rk.textContent = ranks[h.number] || '';
    const ring = row.querySelector('.rv-ring');
    if (!ring || !h.model_rates) return;
    const v = h.model_rates[k];
    const arc = ring.querySelector('.arc');
    arc.style.strokeDashoffset = (RV_C * (1 - Math.min(1, v))).toFixed(2);
    arc.classList.toggle('top3', ranks[h.number] <= 3);
    const n = ring.querySelector('.rv-n');
    n.classList.toggle('s', v * 100 < 1);
    const from = RV.prev[h.number];
    if (animate && from != null) rvCount(n, from, v, k);
    else { n._rvTok = (n._rvTok || 0) + 1; n.textContent = rvPct(v, k); }
    RV.prev[h.number] = v;
  });
}
function rvSet(k, animate) {
  if (!RV_KEYS.some((x) => x[0] === k) || k === RV.k) return;
  RV.k = k;
  rvPaint(animate);
  mfApply({ animate });
}
function rvInit(site) {
  const list = document.querySelector('.race20 .mm-list');
  const hb = list && list.querySelector('.rv-hb');
  if (!hb) { RV.k = 'sc'; return; }
  RV.site = site;
  RV.k = 'sc';
  try { localStorage.removeItem(RV_STORE); } catch (e) { /* 前に覚えた選択の掃除。消せなくても読まないので害は無い */ }
  hb.addEventListener('click', () => {
    const i = RV_KEYS.findIndex((x) => x[0] === RV.k);
    rvSet(RV_KEYS[(i + 1) % RV_KEYS.length][0], true);
  });
  rvPaint(false);
}

// 馬名の詳細（ポップアップ）に出す3つの輪（145-spec）。一覧の切り替えと同じ色の決まり（上位3頭の輪だけ紺）
function rvPopHtml(h, site) {
  if (!h.model_rates || !site || !rvHas(site)) return '';
  const n = site.horses.filter((x) => !x.scratched && x.model_rates).length;
  const R = 21;
  const C = 2 * Math.PI * R;
  return `<div class="rv-pop">${RV_KEYS.slice(1).map(([k, l]) => {
    const v = h.model_rates[k];
    const rk = rvRanks(site, k)[h.number];
    return `<div class="rv-pc"><span class="rv-big"><svg viewBox="0 0 50 50" aria-hidden="true"><circle class="trk" cx="25" cy="25" r="${R}"/>`
      + `<circle class="arc${rk <= 3 ? ' top3' : ''}" cx="25" cy="25" r="${R}" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${(C * (1 - Math.min(1, v))).toFixed(2)}"/></svg>`
      + `<b class="${v * 100 < 1 ? 's' : ''}">${rvCapped(v, k) ? `${RV_TOP2_CAP}<small>%+</small>` : `${rvPct(v, k)}<small>%</small>`}</b></span>`
      + `<span class="rv-pl">${l}</span><span class="rv-pr">${n}頭中${rk}位</span></div>`;
  }).join('')}</div>`;
}

// 一覧の並びを、いまの条件で組み直す。行（.mm-row）は作り直さず並べ替えるだけ
// （印のマス・オッズの塗り・字の縮め具合はそのまま残る）
function mfApply(opt = {}) {
  const list = document.querySelector('.race20 .mm-list');
  if (!list || !MF.site) return;
  // 145-spec: 動かす前の位置（切り替えを押した時だけ。行が前の位置から滑って並び替わる）
  const before = opt.animate ? new Map([...list.querySelectorAll('.mm-row')].map((r) => [r, r.getBoundingClientRect().top])) : null;
  const bar = list.querySelector('.mf-bar');
  if (bar) bar.innerHTML = mfBarHtml();
  const hd = list.querySelector('.mm-hd');
  if (!hd) return;
  list.querySelectorAll('.mf-div').forEach((d) => d.remove());
  const by = {};
  MF.site.horses.forEach((h) => { by[h.number] = h; });
  const num = (r) => Number(r.dataset.n);
  // 145-spec: 勝率・連対率・複勝率を選んでいる間は、その率の高い順（取消・率の無い馬は下）。評価なら馬番の順
  const rv = (r) => (RV.k === 'sc' ? 0 : ((by[num(r)] || {}).model_rates || {})[RV.k] ?? -1);
  const rows = [...list.querySelectorAll('.mm-row')].sort((a, b) => (rv(b) - rv(a)) || (num(a) - num(b)));
  const on = !mfIsEmpty(MF.s);
  const hit = on ? rows.filter((r) => by[num(r)] && mfMatch(by[num(r)], MF.s)) : rows;
  const miss = on ? rows.filter((r) => !hit.includes(r)) : [];
  rows.forEach((r) => r.classList.remove('mf-out', 'mf-last'));
  const frag = document.createDocumentFragment();
  hit.forEach((r) => frag.appendChild(r));
  if (miss.length) {
    if (hit.length) hit[hit.length - 1].classList.add('mf-last');
    const d = document.createElement('div');
    d.className = 'mf-div';
    d.innerHTML = `<span>条件の外 ${miss.length}頭</span><small>印はこのまま付けられます</small>`;
    frag.appendChild(d);
    miss.forEach((r) => { r.classList.add('mf-out'); frag.appendChild(r); });
  }
  hd.after(frag);
  if (before) rvSlide(before);
  // ランクで絞っている間だけ、評価の列（点数・評価の下）にその馬のランクの札を出す（⑧）。ランクが無い馬は灰色の「—」、初は「初」（⑪）。
  //   列の幅が38pxなので、出すのはかけた順に2つまで（短い名前・例「直近A」）
  const ks = Object.keys(MF.s.th).slice(0, 2);
  rows.forEach((r) => {
    const tot = r.querySelector('.mm-c .tot');
    if (!tot) return;
    tot.querySelectorAll('.mf-trk').forEach((x) => x.remove());
    if (!on || !MF.ranks || r.classList.contains('scr')) return;
    ks.forEach((k) => {
      const g = mfRank(by[num(r)], k);
      const n = k.slice(2);
      const nm = MF_SHORT[n] || n;
      tot.insertAdjacentHTML('beforeend', `<span class="mf-trk ${g && g !== '初' ? `t-${g}` : 't-none'}">${escapeHtml(nm)}${g || '—'}</span>`);
    });
  });
}

function mfSetState(s) {
  MF.s = mfNorm(s);
  mfSave();
  mfApply();
}

// シートで決めた条件をかける。予想の消す馬の段から開いた時は、その段の条件に入れて知らせる（出馬表の並びは変えない）
function mfCommit(s) {
  if (MF.mode !== 'yoso') { mfSetState(s); return; }
  MF.ys = mfNorm(s);
  mfSave();
  if (MF.onYs) MF.onYs(MF.ys);
}
const mfCur = () => (MF.mode === 'yoso' ? MF.ys : MF.s);

function mfOpenSheet(mode = 'list') {
  // 予想の画面は自分でページを止めているので、そこから開く時は止め直さない（閉じた時に後ろのページが動かないように）
  if (!MF.sheet.classList.contains('on') && mode !== 'yoso') lockPageScroll();
  MF.mode = mode;
  MF.draft = mfClone(mfCur());
  MF.edit = false;
  MF.menu = false;
  mfDrawSheet();
  MF.sheet.scrollTop = 0;
  MF.sheet.classList.add('on');
  MF.shade.classList.add('on');
}
function mfCloseSheet() {
  if (!MF.sheet.classList.contains('on')) return;
  MF.sheet.style.transform = '';
  MF.sheet.style.transition = '';
  MF.sheet.classList.remove('on');
  MF.shade.classList.remove('on');
  if (MF.mode !== 'yoso') unlockPageScroll();
}

// 成績の「ランクの見どころ」と同じ数字（data/rank_record.json）。差は丸めた後の頭数どうしの引き算（144-spec ⑫）
function mfRecRow(k) {
  if (!MF.rec || !Array.isArray(MF.rec.rows)) return null;
  const kind = k.startsWith('g:') ? '段' : '札';
  const x = MF.rec.rows.find((r) => r.kind === kind && r.name === k.slice(2));
  return x ? x.g : null;
}
// 差の札「+39」：緑＝25以上・赤＝10未満・灰＝その間。S か D の馬がまだいない札は「—」、D の方が多い札は「逆」（stats.js rgDifTxt と同じ）
function mfDif(g) {
  return !g || !g.S || !g.D ? null : Math.round(g.S[3]) - Math.round(g.D[3]);
}
function mfGap(k) {
  const g = mfRecRow(k);
  if (!g) return '';
  const dif = mfDif(g);
  if (dif === null) return '<span class="mf-gp">—</span>';
  const tier = dif >= MF_GAP_BIG ? 'big' : dif < MF_GAP_SMALL ? 'lo' : '';
  return `<span class="mf-gp ${tier}">${dif < 0 ? '逆' : `+${dif}`}</span>`;
}
// ⓘ で開く柱：高さは100頭あたり3着以内。S と D は濃く、A〜C と初は薄く。D の柱の上に S の高さまでの点線の箱（＝差）
function mfChart(g, ks, sel) {
  const h = (v) => Math.min(v, MF_H_MAX) / MF_H_MAX * 100;
  const dif = mfDif(g);
  const cols = ks.map((r) => {
    const v = g[r][3];
    const mid = r !== 'S' && r !== 'D';
    const col = r === '初' ? '#C7C7CC' : MF_RC[r];
    let gap = '';
    if (r === 'D' && dif !== null) {
      const lo = Math.min(h(g.S[3]), h(g.D[3]));
      const hi = Math.max(h(g.S[3]), h(g.D[3]));
      gap = `<i class="gap${dif < 0 ? ' rev' : ''}" style="bottom:${lo.toFixed(1)}%;height:${(hi - lo).toFixed(1)}%">`
        + `${hi - lo >= 16 ? `<span>${dif < 0 ? '逆' : `+${dif}`}</span>` : ''}</i>`;
    }
    return `<span class="c${mid ? ' mid' : ''}">${gap}<em${mid ? '' : ` style="color:${col}"`}>${Math.round(v)}</em>`
      + `<i class="b" style="height:${h(v).toFixed(1)}%;background:${col}"></i></span>`;
  }).join('');
  const labs = ks.map((r) => `<span class="${sel(r) ? 'sel' : ''}"><span class="rk${r === '初' ? ' N' : ''}" style="background:${r === '初' ? '#C7C7CC' : MF_RC[r]}">${r}</span></span>`).join('');
  return `<div class="mf-ch">${cols}</div><div class="mf-chl">${labs}</div>`;
}
function mfDetail(k) {
  const g = mfRecRow(k);
  if (!g) return '<div class="mf-dt"><div class="cap"><span>成績はまだ数えていません</span></div></div>';
  const cur = MF.draft.th[k];
  const sel = (r) => cur !== undefined && r !== '初' && (MF.draft.dir === 'dn' ? 'SABCD'.indexOf(r) >= cur : 'SABCD'.indexOf(r) <= cur);
  const ks = ['S', 'A', 'B', 'C', 'D', '初'].filter((r) => g[r]);
  const rows = ks.map((r) => {
    const [n, w, r2, t3] = g[r];
    const col = r === '初' ? '#C7C7CC' : MF_RC[r];
    return `<tr class="${sel(r) ? 'sel' : ''}"><td><span class="rk${r === '初' ? ' N' : ''}" style="background:${col}">${r}</span></td>`
      + `<td class="n">${n.toLocaleString('ja-JP')}</td><td>${w.toFixed(1)}%</td><td>${r2.toFixed(1)}%</td>`
      + `<td class="t3">${t3.toFixed(1)}%</td></tr>`;
  }).join('');
  // 調教（状態の段）だけ、調教の表を作り直した後のレースで数えている（144-spec 決め残し ア・ウ）
  const tr = MF.rec.train || {};
  const per = (k === 'c:調教' || k === 'g:状態') && tr.from
    ? `${tr.from.slice(5).replace('-', '/')}〜・${(tr.races || 0).toLocaleString('ja-JP')}レース`
    : `${String(MF.rec.from || '').slice(0, 4)}年〜・${(MF.rec.races || 0).toLocaleString('ja-JP')}レース`;
  return `<div class="mf-dt"><div class="cap"><b>100頭あたり3着以内</b><span>${per}</span></div>${mfChart(g, ks, sel)}
    <table><tr><th>ランク</th><th>頭数</th><th>勝率</th><th>連対率</th><th>3着内率</th></tr>${rows}</table></div>`;
}
// スライダー：以上は なし → C以上 → B以上 → A以上 → S、以下は なし → A以下 → B以下 → C以下 → D（どちらも右へ行くほど厳しい）
const MF_TK = { up: ['なし', 'C', 'B', 'A', 'S'], dn: ['なし', 'A', 'B', 'C', 'D'] };
const mfSl = (k) => (MF.draft.th[k] === undefined ? 0 : MF.draft.dir === 'dn' ? MF.draft.th[k] : 4 - MF.draft.th[k]);
const mfFromSl = (v) => (MF.draft.dir === 'dn' ? v : 4 - v);
const mfSlText = (v) => (v ? mfLv(mfFromSl(v), MF.draft.dir) : 'なし');
function mfSlider(k, label) {
  const v = mfSl(k);
  const tk = MF_TK[MF.draft.dir].map((t, j) => `<span class="${j === v && v ? 'on' : ''}">${t}</span>`).join('');
  return `<div class="mf-cell sl3"><button type="button" class="lb${MF.dt[k] ? ' on' : ''}" data-mfdt="${k}">`
    + `<span>${escapeHtml(label)}</span>${mfGap(k)}<span class="info">i</span></button>`
    + `<span class="val${v ? ' on' : ''}" data-mfvl>${mfSlText(v)}</span>`
    + `<div class="sl"><input type="range" min="0" max="4" step="1" value="${v}" data-mfsl="${k}" style="--p:${v * 25}%" aria-label="${escapeHtml(label)}のランク">`
    + `<div class="ticks">${tk}</div></div>${MF.dt[k] ? mfDetail(k) : ''}</div>`;
}

function mfDrawSheet() {
  const d = MF.draft;
  const y = MF.sheet.scrollTop;
  const n = mfCount(d);
  const empty = mfIsEmpty(d);
  const dup = MF.quick.some((q) => mfSame(q.s, d));
  // よく使う（mockup-320 案B・2026-10-19 ユーザー決定）：1行にたたみ、押すと iPhone のメニュー（ぼかしの浮いた箱）で選ぶ。
  //   行の右は、いまかけている条件と同じ「よく使う」があればその中身、無ければ登録の数。メニューの中で足す・編集（✕で消す）もできる
  const qText = (s) => mfTags(s).map((x) => x[1]).join('・');
  const curQ = MF.quick.find((q) => mfSame(q.s, mfCur()));
  const favRow = `<button type="button" class="mf-cell" data-mfmenu><span class="ic">${MF_STAR}</span><span class="lb"><span>よく使う</span></span>`
    + `<span class="cur">${escapeHtml(curQ ? qText(curQ.s) : MF.quick.length ? `${MF.quick.length}つ` : 'なし')}</span><span class="chev">›</span></button>`;
  const menu = MF.menu ? `<div class="mf-menu">${MF.quick.map((q, i) => `<button type="button" class="mi${mfCount(q.s) ? '' : ' zero'}" data-mfq="${i}">`
      + `${MF.edit ? `<i class="del" data-mfqdel="${i}" role="button" aria-label="消す">−</i>` : ''}<span>${escapeHtml(qText(q.s))}</span><em>${mfCount(q.s)}頭</em></button>`).join('')}
      ${MF.quick.length ? '<div class="gap"></div>' : ''}<button type="button" class="mi add" data-mfsave${empty || dup ? ' disabled' : ''}><span>いまの組み合わせを足す</span><b>＋</b></button>
      ${MF.quick.length ? `<button type="button" class="mi" data-mfedit><span>${MF.edit ? '編集を終える' : '編集'}</span></button>` : ''}</div>` : '';
  const favs = `<div class="mf-favrow${MF.menu ? ' on' : ''}"><div class="mf-box">${favRow}</div>${menu}</div>`;
  // 凡例は箱の下の注記1行（案B）
  const legend = MF.rec ? '<div class="mf-ft">数字は S と D の差（100頭あたり3着以内）。<b class="up">緑</b>は差が大きい、<b class="dn">赤</b>は小さい。ⓘ で柱</div>' : '';
  const noRank = MF.ranks ? '' : '<div class="mf-ft">このレースにはランクがありません。ランクで絞っても全部の馬が残ります</div>';
  const groups = MF_GROUPS.map(([g, c, cs]) => {
    const op = MF.open[g];
    const cnt = [`g:${g}`, ...cs.map((x) => `c:${x}`)].filter((k) => d.th[k] !== undefined).length;
    return `<button type="button" class="mf-cell grp${op ? ' op' : ''}" data-mfg="${g}"><span class="lb"><i class="bar" style="background:${c}"></i><span>${g}</span></span>`
      + `<span class="val${cnt ? ' on' : ''}">${cnt ? `${cnt}つ` : ''}</span>${mfGap(`g:${g}`)}<span class="chev">›</span></button>`
      + (op ? `<div class="mf-sub">${mfSlider(`g:${g}`, '段のランク')}${cs.map((x) => mfSlider(`c:${x}`, mfLabel(`c:${x}`))).join('')}</div>` : '');
  }).join('');
  const rs = MF_RS.map((v) => `<button type="button" data-mfrs="${v}" class="${d.rs.includes(v) ? 'on' : ''}">${v}</button>`).join('');
  const fl = [['ai', 'AIの印あり'], ['mine', '自分の印あり'], ['nox', '自分の消を除く']]
    .map(([k, l]) => `<button type="button" class="mf-cell" data-mffl="${k}"><span class="lb"><span>${l}</span></span><span class="mf-sw${d[k] ? ' on' : ''}"></span></button>`).join('');
  MF.sheet.innerHTML = `<div class="mf-top"><div class="grip"></div>
      <div class="mf-nav"><button type="button" data-mfclr${empty ? ' disabled' : ''}>全部外す</button><b>絞り込み</b><button type="button" class="r" data-mfapply>完了</button></div></div>
    <div class="mf-body">${favs}${noRank}
      <div class="mf-hd">ランク</div>
      <div class="mf-dir">${[['up', '以上で探す'], ['dn', '以下で探す']].map(([v, l]) => `<button type="button" data-mfdir="${v}" class="${d.dir === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="mf-dir">${[[false, '全部そろう'], [true, 'どれか1つ']].map(([v, l]) => `<button type="button" data-mfor="${v ? 1 : 0}" class="${d.or === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="mf-box">${groups}</div>${legend}
      <div class="mf-hd">脚質</div><div class="mf-pills">${rs}</div>
      <div class="mf-hd">印</div><div class="mf-box">${fl}</div></div>
    <div class="mf-foot"><button type="button" class="mf-apply" data-mfapply>${empty ? '閉じる' : MF.mode === 'yoso' ? `${n}頭を集める` : `${n}頭を上に出す`}</button>
      <button type="button" class="mf-save" data-mfsave${empty || dup ? ' disabled' : ''}>いまの組み合わせを「よく使う」に足す</button></div>`;
  MF.sheet.scrollTop = y;
}

function mfSheetClick(e) {
  const d = MF.draft;
  const t = (sel) => e.target.closest(sel);
  let b;
  if (t('[data-mfmenu]')) { MF.menu = !MF.menu; if (!MF.menu) MF.edit = false; mfDrawSheet(); return; }
  // メニューが開いている時に外を押したら、閉じるだけ（押した所は動かさない。iPhone のメニューと同じ）
  if (MF.menu && !t('.mf-menu')) { MF.menu = false; MF.edit = false; mfDrawSheet(); return; }
  if ((b = t('[data-mfqdel]'))) {
    MF.quick.splice(Number(b.dataset.mfqdel), 1);
    if (!MF.quick.length) { MF.edit = false; MF.menu = false; }
    mfSave();
    mfDrawSheet();
    return;
  }
  if ((b = t('[data-mfq]'))) {
    if (MF.edit) return;   // 編集中は押しても絞らない（消すのは ✕）
    const q = MF.quick[Number(b.dataset.mfq)];
    if (!q) return;
    MF.menu = false;
    mfCloseSheet();
    mfCommit(mfClone(q.s));
    return;
  }
  if (t('[data-mfedit]')) { MF.edit = !MF.edit; mfDrawSheet(); return; }
  if (t('[data-mfclr]')) { MF.draft = { ...mfEmpty(), dir: d.dir, or: d.or }; mfDrawSheet(); return; }   // 向きと全部／どれかは残す
  if ((b = t('[data-mfor]'))) { const v = b.dataset.mfor === '1'; if (d.or === v) return; d.or = v; mfDrawSheet(); return; }
  if ((b = t('[data-mfdir]'))) {
    const v = b.dataset.mfdir;
    if (d.dir === v) return;
    d.dir = v;
    for (const k of Object.keys(d.th)) if (!mfOk(d.th[k], v)) delete d.th[k];
    mfDrawSheet();
    return;
  }
  if (t('[data-mfapply]')) { mfCloseSheet(); mfCommit(d); return; }
  if (t('[data-mfsave]')) {
    if (mfIsEmpty(d) || MF.quick.some((q) => mfSame(q.s, d))) return;
    MF.quick.push({ s: mfClone(d) });
    mfSave();
    mfDrawSheet();
    return;
  }
  if ((b = t('[data-mfg]'))) { MF.open[b.dataset.mfg] = !MF.open[b.dataset.mfg]; mfDrawSheet(); return; }
  if ((b = t('[data-mfdt]'))) { const k = b.dataset.mfdt; MF.dt[k] = !MF.dt[k]; mfDrawSheet(); return; }
  if ((b = t('[data-mfrs]'))) { const v = b.dataset.mfrs; d.rs = d.rs.includes(v) ? d.rs.filter((x) => x !== v) : d.rs.concat(v); mfDrawSheet(); return; }
  if ((b = t('[data-mffl]'))) { const k = b.dataset.mffl; d[k] = !d[k]; mfDrawSheet(); }
}
// スライダーを動かしている間は字と色だけ変え、指を離したら（change）条件に入れて描き直す
function mfSliderInput(e) {
  const el = e.target.closest('[data-mfsl]');
  if (!el) return;
  const v = Number(el.value);
  el.style.setProperty('--p', `${v * 25}%`);
  const vl = el.closest('.mf-cell').querySelector('[data-mfvl]');
  vl.textContent = mfSlText(v);
  vl.classList.toggle('on', v > 0);
}
function mfSliderChange(e) {
  const el = e.target.closest('[data-mfsl]');
  if (!el) return;
  const v = Number(el.value);
  if (v) MF.draft.th[el.dataset.mfsl] = mfFromSl(v); else delete MF.draft.th[el.dataset.mfsl];
  mfDrawSheet();
}

// 下へスワイプして閉じる（2026-10-19 ユーザー「閉じるは下スワイプで閉じるようにしてほしい」）。閉じるときは「完了」と同じく選んだ条件をかける。
//   シートが一番上までスクロールしている時だけ、下への指の動きでシートごと下げる。スライダーの上では動かさない（つまみを動かすため）。
//   90px 以上下げるか、速く払ったら閉じる。足りなければ元へ戻す
const MF_SWIPE_CLOSE = 90;
function mfSwipeInit() {
  const sh = MF.sheet;
  let y0 = null; let dy = 0; let t0 = 0; let drag = false;
  sh.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || e.target.closest('input[type="range"]')) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0; t0 = Date.now(); drag = false;
  }, { passive: true });
  sh.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    const d = e.touches[0].clientY - y0;
    if (!drag) {
      if (d > 6 && sh.scrollTop <= 0) { drag = true; sh.style.transition = 'none'; } else if (d < -6 || sh.scrollTop > 0) { y0 = null; return; } else return;
    }
    dy = Math.max(0, d);
    sh.style.transform = `translateY(${dy}px)`;
    e.preventDefault();
  }, { passive: false });
  const end = () => {
    if (y0 == null) return;
    y0 = null;
    if (!drag) return;
    sh.style.transition = '';
    const fast = dy > 40 && dy / Math.max(1, Date.now() - t0) > 0.6;
    if (dy >= MF_SWIPE_CLOSE || fast) { mfCloseSheet(); mfCommit(MF.draft); } else sh.style.transform = '';
  };
  sh.addEventListener('touchend', end);
  sh.addEventListener('touchcancel', end);
}

// ランク（yoso.js）は race.js より後に読み込まれ、データを読み終えてから届く。届いたら並べ直す
function mfRanksReady() {
  if (!window.YosoRanks) return;
  MF.ranks = window.YosoRanks.grades();
  if (!MF.site) return;
  mfApply();
  if (MF.sheet && MF.sheet.classList.contains('on')) mfDrawSheet();
}
document.addEventListener('ans:ranks', mfRanksReady);

// 予想の「消す馬」の段（yoso.js）から使う口。シートは出馬表と同じもの。決めた条件は ys に入り、onDone に渡る
window.MmFilter = {
  ready: () => !!(MF.site && MF.sheet),
  get: () => mfClone(MF.ys || mfEmpty()),
  set: (s) => { MF.ys = mfNorm(s); mfSave(); },
  open: (onDone) => { if (!MF.sheet) return; MF.onYs = onDone; mfOpenSheet('yoso'); },
  match: (h, s) => mfMatch(h, s),
  isEmpty: (s) => mfIsEmpty(s),
  tags: (s) => mfTags(s),
  clearKey: (s, k) => { const c = mfClone(s); mfClearKey(c, k); return c; },
  // 行に出す札：かけた順に2つまで（出馬表の評価の列と同じ短い名前）
  chips: (h, s) => Object.keys(s.th).slice(0, 2).map((k) => { const n = k.slice(2); return { name: MF_SHORT[n] || n, grade: mfRank(h, k) }; }),
  hasRanks: () => !!MF.ranks,
};

function mfInit(site) {
  const list = document.querySelector('.race20 .mm-list');
  if (!list || !list.querySelector('.mf-bar')) return;
  MF.site = site;
  mfLoad();
  // シートは印のシートと同じく body 直下に置く（position:fixed を親の影響から切り離すため）
  MF.shade = document.createElement('div');
  MF.shade.className = 'mf-shade';
  MF.sheet = document.createElement('div');
  MF.sheet.className = 'mf-sheet';
  document.body.appendChild(MF.shade);
  document.body.appendChild(MF.sheet);
  MF.shade.addEventListener('click', mfCloseSheet);
  MF.sheet.addEventListener('click', mfSheetClick);
  MF.sheet.addEventListener('input', mfSliderInput);
  MF.sheet.addEventListener('change', mfSliderChange);
  mfSwipeInit();
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') mfCloseSheet(); });
  list.querySelector('.mf-bar').addEventListener('click', (e) => {
    const x = e.target.closest('[data-mfx]');
    if (x) { const s = mfClone(MF.s); mfClearKey(s, x.dataset.mfx); mfSetState(s); return; }
    if (e.target.closest('[data-mfopen]')) mfOpenSheet();
  });
  // 差の点と成績の表の数字（読めなければ点と表を出さないだけ）
  getData('data/rank_record.json').then((r) => {
    MF.rec = r;
    if (MF.sheet.classList.contains('on')) mfDrawSheet();
  }).catch(() => {});
  mfRanksReady();
  rvInit(site);   // 145-spec: 勝率・連対率・複勝率の切り替え（最初の並べ直しの前に、評価へ戻す）
  mfApply();
}

function mmOpenSheet(n) {
  const h = MM.by[n];
  if (!h || h.scratched) return;
  // シートもポップアップと同じ覆いなので、開いている間はページを止める（111-spec §3.8）。
  // 開いているシートをもう一度開くことはない（背景の覆いがマスを塞ぐ）が、
  // 二重に数えないように、いま閉じている時だけ数える
  if (!MM.sheet.classList.contains('on')) lockPageScroll();
  MM.target = String(n);
  const cur = MM.marks[MM.target];
  MM.sheet.querySelector('.sh').innerHTML =
    `${umaBox(h.number, h.gate, 'sm')}<b>${escapeHtml(h.name)}</b>`
    + `<span class="cur">${cur ? `いまの印<i>${cur}</i>` : '印なし'}</span>`;
  MM.sheet.querySelectorAll('.mks button').forEach((b) => {
    b.classList.toggle('on', !!cur && b.dataset.mk === cur);
  });
  MM.sheet.classList.add('on');
  MM.shade.classList.add('on');
}

// シートは .race20 の外（body直下）に置く。position:fixed を親の影響から切り離すため
// 2026-09-08: 印を変えたら、その印を出している所を全部塗り直す。
// mmPaint が塗るのは出馬表の [data-my] のマスだけで、買い目タブ側（シミュレーター・
// アキネーター）は localStorage を自分で読み直さないと古い印のまま残る。
// 戦績のポップアップ（.mm-in の1行）からも印を変えられるので、そこも同じ道を通す。
function mmChanged() {
  mmPaint();
  // シミュレーターは描き直しても選んだ馬（state.cols）が残る
  if (simRefresh) simRefresh();
  // アキネーターは開いている時だけ。隠れている間に描き直すと、
  // 予算の入力欄へフォーカスが飛んで読んでいる位置がずれる
  const ak = document.getElementById('ak-panel-body');
  if (akRefresh && ak && !ak.hidden) akRefresh();
  // 絞り込みが自分の印を見ている時だけ、合う・合わないを数え直す（143-spec）
  if (MF.site && (MF.s.mine || MF.s.nox)) mfApply();
}

// 一覧の2行目が欄に入らない馬（例 牡2 Ｍ．デムーロ 56kg 484(-12)）は、2行に折らずに字を小さくする
//   （2026-10-06 ユーザー「2行にならないように直して」）。0.5px ずつ 8px まで。
//   8px でも入らない時だけ、元の大きさに戻して項目の切れ目で折り返す（切れて読めなくなるよりよい）。
//   一覧が隠れている間は幅0で測れないので、見えた時・幅が変わった時に ResizeObserver で測り直す。
function fitMmSub(list) {
  if (!list.clientWidth) return;
  list.querySelectorAll('.mm-row .mm-sub').forEach((el) => {
    el.classList.remove('wrap');
    el.style.removeProperty('font-size');
    let fs = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth + 0.5 && fs > 8) {
      fs -= 0.5;
      el.style.fontSize = `${fs}px`;
    }
    if (el.scrollWidth > el.clientWidth + 0.5) {
      el.style.removeProperty('font-size');
      el.classList.add('wrap');
    }
  });
}

function setupMyMarks(site) {
  const root = document.querySelector('.race20');
  if (!root || !root.querySelector('.mm-list')) return;
  const mmList = root.querySelector('.mm-list');
  // 測り直すのは幅が変わった時だけ（字を縮めると高さが変わり、また呼ばれるのを防ぐ）
  let mmFitW = -1;
  const refit = () => {
    if (mmList.clientWidth === mmFitW) return;
    mmFitW = mmList.clientWidth;
    fitMmSub(mmList);
  };
  refit();
  if (window.ResizeObserver) new ResizeObserver(refit).observe(mmList);

  site.horses.forEach((h) => { MM.by[String(h.number)] = h; });
  mmLoad(site.race.race_id);
  mfInit(site);   // 143-spec: 絞り込み（自分の印を読むので mmLoad の後）

  const shade = document.createElement('div');
  shade.className = 'mm-shade';
  const sheet = document.createElement('div');
  sheet.className = 'mm-sheet';
  // 2026-08-06 ユーザー決定: 「元に戻す」「閉じる」のボタンは置かない。
  // 閉じ方は 印を押す／背景タップ／Esc の3つ
  sheet.innerHTML = `<div class="grip"></div><div class="sh"></div>
    <div class="mks">${MM_MARKS.map((m) => `<button type="button" class="${MM_CLS[m]}" data-mk="${m}">${m}</button>`).join('')}</div>`;
  document.body.appendChild(shade);
  document.body.appendChild(sheet);
  MM.sheet = sheet;
  MM.shade = shade;

  const close = () => {
    if (!sheet.classList.contains('on')) return;   // 開いていない時の Esc では何もしない
    sheet.classList.remove('on');
    shade.classList.remove('on');
    MM.target = null;
    unlockPageScroll();                            // 111-spec §3.8
  };
  shade.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  // 押した瞬間に閉じる。結果の説明文は出さない（1テンポ遅れて操作感が落ちるため。
  // 何が起きたかは、印のマスと上の要約行が即座に変わることで分かる）
  sheet.querySelectorAll('.mks button').forEach((b) => b.addEventListener('click', () => {
    if (MM.target == null) return;
    mmSet(MM.target, b.dataset.mk);
    mmChanged();
    close();
  }));

  // 印のマスは capture で拾って止める。同じ .race20 に馬名ポップアップの click が
  // 付いているので、拾ったクリックはそこへ流さない
  root.addEventListener('click', (e) => {
    // 札の中の1行はシートを開かず、その場で印が付く（111-spec §3.4）
    const ib = e.target.closest('.mm-in button');
    if (ib) {
      e.preventDefault();
      e.stopPropagation();
      mmSet(ib.closest('.mm-in').dataset.n, ib.dataset.mk);
      mmChanged();
      return;
    }
    const b = e.target.closest('[data-my]');
    if (!b || b.disabled) return;
    e.preventDefault();
    e.stopPropagation();
    // 印が付いているマスも、付いていないマスと同じようにシートを開く。
    // 消すのはシートで「いま付いている印をもう一度押す」（2026-08-07 ユーザー決定で
    // 一押し即消しを取りやめ、付け替えを1回の操作に戻した）
    mmOpenSheet(b.dataset.my);
  }, true);

  // 126-spec §2.1: 「印を付ける／戦績5走／新聞」の3つ。既定は「印を付ける」のまま
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    const v = b.dataset.view;
    if (v === race20View) return;              // 出ている面をもう一度押しただけなら動かさない
    race20SaveY();                             // 離れる面に、いま読んでいた位置を預ける
    root.querySelectorAll('[data-view]').forEach((x) => x.classList.toggle('on', x === b));
    root.querySelector('.shlist').classList.toggle('off', v !== 'runs');
    root.querySelector('.mm-list').classList.toggle('off', v !== 'mark');
    const paper = root.querySelector('.shpaper');
    if (paper) {
      paper.classList.toggle('off', v !== 'paper');
      if (v === 'paper') npSyncRail(root);   // 隠れている間は測れないので、出した直後に測る
    }
    // 2026-09-08: 4つ目の面＝展開（コースの形・馬場・脚質・ペース）。
    // 他の4つは「16頭をどう見るか」だが、これだけはレースの性質なので中身の種類が違う
    // （ユーザー決定。幅は5つで333pxちょうどのため、ボタンの左右を8pxに詰めてある）
    const tenkai = root.querySelector('.tenkaiview');
    if (tenkai) tenkai.classList.toggle('off', v !== 'tenkai');
    // 2026-09-08: 5つ目の面＝馬券（買い目シミュレーター）
    const baken = root.querySelector('.bakenview');
    if (baken) {
      baken.classList.toggle('off', v !== 'baken');
      // 隠れている間に印を変えていることがあるので、出した瞬間に読み直す
      if (v === 'baken' && simRefresh) simRefresh();
    }
    race20View = v;
    // その面を前に読んでいればその位置へ、初めてなら面の先頭へ
    race20RestoreY(race20FaceTop(root));
  });

  mmPaint();
}

// 106-spec §3: 1頭1枚の札
function shutubaCard(h) {
  if (h.scratched) {
    return `<article class="acard scratched" data-h="${h.number}">
      <div class="aspine plain">${umaBox(h.number, h.gate, 'sm')}<span class="vname">${escapeHtml(h.name)}</span></div>
      <div class="abody"><div class="ahead">（取消）</div></div>
    </article>`;
  }
  const kg = h.weight_carried != null ? String(h.weight_carried).replace(/\.0$/, '') : '—';
  const bw = bwDisplay(h);
  const rot = h.rotation ? `<span class="rot">${escapeHtml(h.rotation)}</span>` : '';
  return `<article class="acard${h.ability_mark ? ' pred' : ''}" data-h="${h.number}">
    ${spineHtml(h)}
    <div class="abody">
      <div class="ahead">
        <span class="pa">${escapeHtml(h.sex_age ?? '')}</span><span class="pk">${kg}</span>
        <span class="pj">${escapeHtml(h.jockey && h.jockey !== 'N/A' ? h.jockey : '—')}</span>${legBar(h.running_style)}
        <span class="tot">${fmtNum(dispScore(h), 1)}<i class="grade ${gradeClass(dispGrade(h))}">${gradeDisp(dispGrade(h))}</i></span>
        <span class="od${oddsHotClass(h.odds)}">${h.odds != null ? h.odds.toFixed(1) : '—'}<i>倍</i><i>${h.popularity ?? '—'}人</i></span>
      </div>
      <div class="asub">${bw}${rot}</div>
      ${'' /* 2026-09-03 ユーザー指示:
             ・itemDots（近走×／血統×／斤量○）は戦績の札から外した
             ・自分の印を、コース適性の表より**上**に置いた（順番を入れ替えた） */}
      ${mmInline(h)}
      ${courseBlock(h)}
      ${runsBlock(h)}
    </div>
  </article>`;
}

// ============================================================
// 126-spec §4: 新聞（案A 馬柱）。1頭＝1本の柱を横に並べる。
//
// 札（.acard）が「1頭を縦に読む」ためのものなのに対し、こちらは
// **隣の馬と同じ行を横に見比べる**ためのもの。106-spec §9 の未決#2がこれ。
// 過去走の12項目は札と同じで、1つも減らしていない（並べ替えただけ）。
// ============================================================

// 126-spec §4.4b: 柱では**条件戦の名前を出さない**（2026-08-24 決定）。
// 「3歳未勝利」「4歳以上1勝クラス」は1行目のクラスバッジと同じことを書いており、
// 過去5走13,244走のうち **71.7%** がこれに当たる。そのぶんの幅を回顧メモのタグに回す
// （タグは31.0%が幅に入らず切れていた。「スローの流れを後方から」は11字ある）。
// 名前とタグの取り合いが実際に起きるのは 983走＝7.4% だけで、そこは名前のほうが縮む。
//
// **「障害4歳以上未勝利」は消さない。**クラスバッジは「未勝利」までしか出さないので、
// 消すと障害戦だったことが読めなくなる（過去5走に16走）。
// 地方のクラス（C1 など）も同じ理由で残す。
// 札（.vrun）と馬名ポップアップは今までどおり全部出す。
const RUN_CLASS_ONLY = /^[0-9０-９]*歳?(以上)?(新馬|未勝利|[123]勝クラス)$/;

function npRunName(raceName) {
  const n = stripClassSuffix(raceName);
  if (!n || RUN_CLASS_ONLY.test(n)) return '';
  return `<span class="rnm" title="${escapeHtml(n)}">${escapeHtml(n)}</span>`;
}

// 過去走1走。札の runLine3 を柱の幅174pxに組み替えたもの（札も 2026-09-02 に上下2段になった）。
// 2026-09-02: デザイン部の正本（上段＝見本C／下段＝見本E）どおりに作り直した。
//   上段（.np1）  着順・着差・勝ち馬・相手の最高成績。着順は10.5px→18pxで柱の中でいちばん大きい文字になる
//   下段（.np2）  5行。間隔は4pxの倍数（近い2行4px・遠い2行8px）
// 項目は1つも減らしていない。正本の見本には無かった**レース名（.rnm）だけ足してある**
// ＝正本の見本データは3歳未勝利で過去走の71.7%がクラス名だけの走だったため、
// 名前が出る28.3%の走が見本に1つも現れず、落ちたことが見えなかった。
// 置き場所は回顧メモのタグと同じ行（従来と同じ組み合わせ）。
function npRun(p) {
  const cond = condHtml(p);
  // 単位を書く（57 → 57kg）。単位が無いと斤量57と馬体重432が同じ「ただの数字」に見える。
  // 値が無い走は「—」だけを出す（「—kg」にしない）
  const bw = p.body_weight != null ? `${escapeHtml(String(p.body_weight))}<i class="uu">kg</i>` : '—';
  const kg = p.weight != null ? `${escapeHtml(String(p.weight))}<i class="uu">kg</i>` : '—';
  const rankCls = { 1: 'f1', 2: 'f2', 3: 'f3' }[p.last3f_rank] || '';
  const agTitle = p.last3f_rank ? `このレースの上がり${p.last3f_rank}位` : '上がり3F';
  const timeTitle = p.time_grade
    ? `基準比 ${p.time_resid > 0 ? '+' : ''}${p.time_resid}秒（当日の馬場差を補正後）・着差${marginText(p)}秒`
    : (p.time_note || '');
  // 回顧メモのタグは1本だけ。柱の幅174pxに2本入れると勝ち馬が押し出される。
  // 全部は馬名ポップアップの回顧メモに出ている（126-spec §4.4）
  const notes = runNoteTags((p.note_labels || []).slice(0, 1));
  const noteTitle = notes && p.note_text ? ` title="${escapeHtml(p.note_text)}"` : '';
  return `<div class="nprun${runBandClass(p)}">
    <div class="np1">${shutubaFinBox(p.finish)}<span class="fu">着</span><span class="mg">(${marginText(p)})</span><span class="wn">${escapeHtml(p.winner || '')}</span>${winnerBestSpan(p, true)}</div>
    <div class="np2">
      <div class="r1">${levelBadge(p)}<span class="dt">${shutubaMd(p.date)}</span><span class="tk">${escapeHtml(p.track || '')}</span>${classBadge(p.grade, p.race_name)}</div>
      <div class="r3">${cond}<span class="nm hd">${escapeHtml(p.runners ?? '—')}頭</span>${runWakuText(p)}<span class="nm pp">${escapeHtml(p.popularity ?? '—')}人</span></div>
      <div class="r4">${rankSpan(p.time ?? '—', p.time_grade || '', timeTitle, 'tm')}${cornersHtml(p.corners)}${rankSpan(p.last_3f ?? '—', rankCls, agTitle)}${scenarioHtml(p.scenario)}</div>
      <div class="r3"><span class="jk">${escapeHtml(p.jockey ?? '—')}</span><span class="kg">${kg}</span><span class="bw">${bw}</span></div>
      <div class="r2"${noteTitle}>${npRunName(p.race_name)}${notes}</div>
    </div>
  </div>`;
}

// 5枠ぶん。休養マス・空マスの入れ方は札と同じ（buildRunCells をそのまま使う）
function npRunsCells(h) {
  return buildRunCells(h.past_runs).map((c) => {
    if (c.kind === 'run') return npRun(c.run);
    if (c.kind === 'rest') {
      return `<div class="nprun rest">${escapeHtml(restLabel(c.days))}<br>（${c.days}日）</div>`;
    }
    return '<div class="nprun empty"></div>';
  }).join('');
}

// 柱1本。押しどころは頭（.nphead）で、押すと馬名ポップアップが開く（札の柱と同じ）
function npCol(h) {
  if (h.scratched) {
    return `<article class="npcol scratched" data-h="${h.number}">
      <div class="nphead"><div class="l1">${umaBox(h.number, h.gate, 'sm')}</div>
        <div class="nm">${escapeHtml(h.name)}</div>
        <div class="l3">（取消）</div></div>
    </article>`;
  }
  const kg = h.weight_carried != null ? String(h.weight_carried).replace(/\.0$/, '') : '—';
  // 柱の頭。押せるものが2つある（自分の印のマスと馬名）ので、頭ごとボタンにはできない。
  // 印は1マス（押すと下からシートが上がる）にした。札の7ボタン（mmInline）は
  // 幅174pxだと1つ20pxを切って押しにくいため、一覧と同じシート方式にしている。
  return `<article class="npcol${h.ability_mark ? ' pred' : ''}" data-h="${h.number}">
    <div class="nphead">
      <div class="l1">${mmCell(h)}${markBadge20(h)}${umaBox(h.number, h.gate, 'sm')}</div>
      <button type="button" class="npname" data-pop="${h.number}"><span class="nm">${escapeHtml(h.name)}</span><i class="apop">▸</i></button>
      <div class="l3">${escapeHtml(h.sex_age ?? '')}<span class="kg">${kg}</span>${escapeHtml(h.jockey && h.jockey !== 'N/A' ? h.jockey : '—')}${legBar(h.running_style)}</div>
      <div class="l4"><span class="tot">${fmtNum(dispScore(h), 1)}<i class="grade ${gradeClass(dispGrade(h))}">${gradeDisp(dispGrade(h))}</i></span><span class="od${oddsHotClass(h.odds)}">${h.odds != null ? h.odds.toFixed(1) : '—'}<i>倍</i><i>${h.popularity ?? '—'}人</i></span></div>
    </div>
    <div class="npcr">${courseRecordTable(h, true)}</div>
    ${npRunsCells(h)}
  </article>`;
}

// 目盛り列（左端）。柱を横に送っても「いま何走前を見ているか」が残るよう貼り付ける
function npRail() {
  const labels = ['前走', '2走前', '3走前', '4走前', '5走前']
    .map((t) => `<div class="rlb">${t}</div>`).join('');
  return `<div class="nprail"><div class="rhd"></div><div class="rcr">適性</div>${labels}</div>`;
}

// 目盛り列の「適性」の高さは、実際に描かれたマスに合わせる（設計値を書かない）。
// offsetHeight を使う。getBoundingClientRect はページを拡大表示していると拡大後の値を
// 返すので、それを height に入れるともう一度拡大がかかる。
// 隠れているあいだは高さが0で測れないため、表示に切り替えた直後にもう一度呼ぶ（§4.1）
function npSyncRail(root) {
  const wrap = root.querySelector('.shpaper');
  if (!wrap) return;
  const cell = wrap.querySelector('.npcr');
  const rail = wrap.querySelector('.nprail .rcr');
  if (!cell || !rail) return;
  const h = cell.offsetHeight;
  if (h > 0) rail.style.height = `${h}px`;
}

function renderPaper(site) {
  const cols = [...site.horses].sort((a, b) => a.number - b.number).map(npCol).join('');
  // .npzoom は**拡大したぶんの大きさを持つだけ**の入れ物。
  // transform は見た目を変えるが場所を取らないので、これが無いと拡げた側が
  // スクロールで届かなくなる（横スクロールの幅が増えない）。
  // 帯（.nprail）は**拡大する箱の外**に置く。中に入れたままだと、transform を掛けた
  // 瞬間に position:sticky の基準が「拡大された箱」に変わり、帯が画面の真ん中まで
  // 付いてくる（2026-09-03 実機で発生）。外に出せば sticky がそのまま効く。
  return `<div class="shpaper off">${npRail()}<div class="npzoom"><div class="npgrid">${cols}</div></div></div>`;
}

// ── 新聞のピンチイン・アウト（2026-09-03 ユーザー指示） ─────────
// **106-spec §2.2 で一度やめた拡大縮小を、新聞の面にだけ戻す。**
// 当時やめた理由は「横スクロールが無くなり虫めがねで覗く必要が無くなった」だったが、
// **新聞の面には横スクロールが残っている**ので、その前提は新聞に当てはまらない。
// 印・戦績の面には付けない（横スクロールが無く、当時の判断がそのまま生きている）。
//
// ページ全体の拡大は 2026-12-24 から全ページで止めている（viewport・style.css の touch-action・app.js）。
// 拡大できるのはこの新聞の面だけ。
const NP_ZOOM = { min: 0.6, max: 2.5 };   // 0.6は16頭が1画面に入る側、2.5は文字が読める上限。
                                          // 守りたいのは「拡げても縮めても操作が壊れない」こと

function setupPaperZoom(root) {
  const wrap = root.querySelector('.shpaper');
  const box = wrap && wrap.querySelector('.npzoom');
  const grid = box && box.querySelector('.npgrid');
  const rail = wrap && wrap.querySelector('.nprail');
  if (!wrap || !box || !grid) return;

  // **指を動かしているあいだは絵だけを動かす。**
  // 2026-09-03 の最初の版は、指が動くたびに scrollLeft と window.scrollBy を書き、
  // grid.offsetWidth を測り直していた。画面の中身を毎回組み直すことになるので、
  // ピンチのあいだ画面がガタガタ揺れる。
  // いまは transform（絵の移動と拡大）だけを書き、**指を離したときに一度だけ**
  // スクロール位置へ移し替える。寸法も最初に1回測って使い回す。
  const RAIL_W = 26;
  let W = 0, H = 0;                    // 等倍のときの中身の大きさ（組み直さないので変わらない）
  let z = 1;                           // 確定している倍率
  let tx = 0, ty = 0;                  // 指を動かしているあいだの、絵のずらし量
  let live = false;

  const measure = () => { W = grid.offsetWidth; H = grid.offsetHeight; };
  measure();

  // grow=true（指を動かしている最中）は箱を縮めない。
  // **縮めるとブラウザが横スクロールの位置を勝手に戻し**、こちらが決めた
  // ずらし量と食い違って絵が飛ぶ。縮めるのは指を離したときだけ。
  const paint = (zz, grow) => {
    grid.style.transformOrigin = '0 0';
    grid.style.transform = (zz === 1 && !tx && !ty) ? ''
      : `translate3d(${tx}px, ${ty}px, 0) scale(${zz})`;
    // **等倍でも大きさを書く。**max-content 任せにすると、拡大から戻したときに
    // 前の幅が残る環境があり、最後の馬より右に白が続く原因になる
    if (W && H) {
      const w = W * zz, h = H * zz;
      box.style.width = `${grow ? Math.max(w, box.offsetWidth) : w}px`;
      box.style.height = `${grow ? Math.max(h, box.offsetHeight) : h}px`;
    }
    if (rail) {
      rail.style.transformOrigin = '0 0';
      rail.style.transform = zz === 1 ? '' : `scale(${zz})`;
      rail.style.marginRight = zz === 1 ? '' : `${RAIL_W * (zz - 1)}px`;
    }
  };

  const clamp = (v) => Math.min(NP_ZOOM.max, Math.max(NP_ZOOM.min, v));

  // 指を離したとき、絵のずらし量をスクロール位置へ移し替える（ここでだけ画面が動く）
  const commit = (zz) => {
    z = zz;
    const sl = wrap.scrollLeft - tx;
    tx = 0; ty = 0;                    // 縦はすでにページで合わせてあるので戻す量は無い
    paint(z, false);
    wrap.scrollLeft = Math.max(0, Math.min(sl, wrap.scrollWidth - wrap.clientWidth));
    live = false;
  };

  // つまんだ点の、等倍のときの位置。指を下ろした瞬間に1回だけ測る
  let u = 0, v = 0, px0 = 0, py0 = 0, sl0 = 0, z0 = 1, rl = 0, rt = 0;
  const grab = (px, py) => {
    const r = wrap.getBoundingClientRect();
    rl = r.left; rt = r.top; sl0 = wrap.scrollLeft; z0 = z;
    px0 = px; py0 = py; live = true;
    u = (px - rl + sl0) / z;
    v = (py - rt) / z;
  };
  // つまんだ点が動かないように、絵のずらし量を決める（測り直さない）。
  // **ただし中身が箱からはみ出す量までしか動かさない。**
  // 縛らないと、右端でつまんで縮めたときに中身の右に隙間ができ、そこが白く光る
  // （2026-09-03 ユーザー報告「1番右端でピンチすると一瞬ホワイトアウトする」）。
  const drag = (px, py, zz) => {
    // 横：絵をずらして合わせる。ただし**見かけのスクロール位置を 0〜端 に収める**。
    // はみ出させると右端で中身の右に隙間ができ、そこが白く光る
    tx = px - rl + sl0 - u * zz;
    const total = (RAIL_W + W) * zz;
    const maxX = Math.max(0, total - wrap.clientWidth);
    tx = Math.min(sl0, Math.max(sl0 - maxX, tx));

    // 縦：**絵はずらさず、ページのほうを動かす**（2026-09-03 修正）。
    // 絵を縦にずらすと、箱で切っている都合で上か下に白い帯が出る。かといって
    // ずらさないと、上端を軸に拡がってしまう（ユーザー報告）。
    // 新聞の入れ物は縦に巻き取らない作りで、縦に動くのはページのほうなので、
    // ページを動かすのが筋。**位置は自分で覚えて追う**（毎回測ると重い）。
    ty = 0;
    const want = rt + v * zz;          // つまんだ点が、いま画面のどこに来ているか
    const dy = want - py;              // 元の位置まで戻す量
    if (dy) { window.scrollBy(0, dy); rt -= dy; }

    paint(zz, true);
  };

  // ── iPhone（Safari）のピンチ ───────────────────────────
  // Safari は2本指を touch ではなく **gesture** として扱う。touchmove の
  // preventDefault だけではページ全体の拡大に取られるので、こちらを止める。
  // あわせて CSS の touch-action: pan-x pan-y でこの要素のピンチを browser から外す。
  let gz = 1;
  wrap.addEventListener('gesturestart', (e) => {
    e.preventDefault();
    gz = z;
    grab(e.clientX ?? e.pageX ?? 0, e.clientY ?? e.pageY ?? 0);
  });
  wrap.addEventListener('gesturechange', (e) => {
    e.preventDefault();
    if (!live) return;
    drag(px0, py0, clamp(gz * e.scale));
  });
  wrap.addEventListener('gestureend', (e) => {
    e.preventDefault();
    if (live) commit(clamp(gz * e.scale));
  });

  // ── gesture を持たないブラウザ（Android・PCのタッチ） ────────
  let start = 0, base = 1, cur = 1;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const mid = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
  wrap.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 2) return;
    start = dist(e.touches); base = z; cur = z;
    const [mx, my] = mid(e.touches);
    grab(mx, my);
  }, { passive: true });
  wrap.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 2 || !start || !live) return;
    e.preventDefault();          // 2本指のときだけ止める。1本指の横スクロールは残す
    cur = clamp(base * (dist(e.touches) / start));
    const [mx, my] = mid(e.touches);
    drag(mx, my, cur);
  }, { passive: false });
  wrap.addEventListener('touchend', (e) => {
    if (e.touches.length >= 2 || !start) return;
    start = 0;
    if (live) commit(cur);
  });

  // 指が使えない環境（PC）向け。Ctrl+ホイールはブラウザ標準の拡大と同じ持ち方。
  // 1回ずつ確定するので、そのまま commit まで走らせる
  wrap.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    grab(e.clientX, e.clientY);
    const zz = clamp(z * (e.deltaY < 0 ? 1.1 : 0.9));
    drag(e.clientX, e.clientY, zz);
    commit(zz);
  }, { passive: false });

  // ── ページ自体が拡大されるのを止める ─────────────────────
  // **ピンチのあと右に白が続くのは、iOSがページごと拡大したまま残っているため。**
  // ページが拡大されると、指で動かせる範囲が「組み直したときの紙の大きさ」まで広がり、
  // 中身の右の空白までいくらでも送れる（2026-09-03 ユーザー報告）。
  // 2本指が新聞の上に降りたときは、**書類ぜんぶ**で拡大を断る。
  // .shpaper に付けた touch-action だけでは、指が入れ物の縁の外に降りたときに漏れる。
  const overPaper = (e) => {
    if (!wrap.offsetParent) return false;            // 新聞を見ていない
    const r = wrap.getBoundingClientRect();
    const x = e.clientX ?? e.pageX ?? 0;
    const y = e.clientY ?? e.pageY ?? 0;
    return x >= r.left - 40 && x <= r.right + 40 && y >= r.top - 40 && y <= r.bottom + 40;
  };
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((t) => {
    document.addEventListener(t, (e) => { if (overPaper(e)) e.preventDefault(); },
      { passive: false });
  });

  // 行き過ぎたら戻す。**scrollWidth を超えて送れる環境がある**ので、念のため縛る
  wrap.addEventListener('scroll', () => {
    const max = wrap.scrollWidth - wrap.clientWidth;
    if (wrap.scrollLeft > max) wrap.scrollLeft = max;
  }, { passive: true });

  // 面を切り替えた直後は幅が0で測れない（.shpaper が display:none）。
  // **測れていないと箱の大きさを書けず、横スクロールの範囲がずれる。**
  // 新聞に切り替わったら測り直し、そのとき箱の大きさも書き直す。
  root.addEventListener('click', () => {
    setTimeout(() => {
      if (!wrap.offsetParent) return;         // まだ隠れている
      if (z === 1 && !tx && !ty) { measure(); paint(1, false); }
    }, 0);
  });
}

function renderShutuba20(site) {
  const up = renderUpset20(site.prediction.upset);
  const all = site.horses;

  const cards = [...all].sort((a, b) => a.number - b.number).map(shutubaCard).join('');
  // .shctl は空でも残す。トッピングの操作パネルが setupTopping からここへ差し込まれる
  // 馬名ポップアップは 2026-08-27 にタブの外へ出した（renderPopups20）。
  // タブは display:none で切り替えるので、出馬表タブの中に置くと展開タブから
  // 馬番を押しても中身が組み上がらず、幅も高さも0のまま開いていた。
  // 2026-09-29 ユーザー決定（mockup-230/233）: 上の帯と「印／新聞／展開／馬券」の行は外した。
  // 荒れ度・メンバー・コースは紺の札（renderHead26）の升目へ、印／馬券の切り替えも紺の札の中へ。
  // 新聞・展開・好走条件・材料は出さない（面の中身は他の処理が参照するので DOM には残す）
  void up;
  return `
    <div class="shctl"></div>
    <div class="shlist off">${cards}</div>
    ${renderPaper(site)}
    ${mmList(site)}
    <div class="tenkaiview off">${renderOverview20(site)}</div>
    <div id="om-panel-body" class="om-pane bakenview off"></div>
  `;
}

// 馬名ポップアップと荒れ度の札。**どのタブからも開くのでタブの外に置く**（2026-08-27）。
function renderPopups20(site) {
  const up = renderUpset20(site.prediction.upset);
  // コース（2026-08-27）。中身は開いた時に読む（data/courses/*.json の遅延読み込みは
  // タブだった頃と同じ仕組みのまま）。
  const crs = site.course_entities && window.CourseTab
    ? `<div class="popup wide" id="pop-course">
        <div class="phead"><span class="pname">コースデータ</span></div>
        <div class="pbody">${window.CourseTab.render(site)}</div>
      </div>` : '';
  // 枠順成績の枠を押したときに出す「その枠の馬」（2026-09-03）。
  // **2頭以上の枠だけ作る。**1頭の枠は枠のマスから直接その馬の戦績を開くので、
  // 名前が1つだけ並ぶ札を間にはさまない。
  const byGate = new Map();
  site.horses.filter((h) => !h.scratched).forEach((h) => {
    const g = Number(h.gate);
    if (!byGate.has(g)) byGate.set(g, []);
    byGate.get(g).push(h);
  });
  const gates = [...byGate.entries()].filter(([, hs]) => hs.length >= 2)
    .sort((a, b) => a[0] - b[0])
    .map(([g, hs]) => `<div class="popup" id="pop-gate-${g}">
        <div class="phead"><span class="pname">${g}枠の馬</span></div>
        <div class="pbody"><div class="gzlist">${hs.map((h) =>
          `<button type="button" class="gzn" data-pop="${h.number}">`
          + `${umaBox(h.number, h.gate, 'sm')}<span class="t">${escapeHtml(h.name)}</span>`
          + '<i class="apop">▸</i></button>').join('')}</div></div>
      </div>`).join('');
  return site.horses.filter((h) => !h.scratched)
    .map((h) => `<div class="popup" id="pop-${h.number}">${popupBody(h, site)}</div>`).join('')
    + (up ? up.popup : '') + crs + gates
    + r27TenkaiPopups(site);   // 今日の見立て＋今週の傾向の行を押すと開く札（137-spec §15）
}

function setupShutuba20(site) {
  const root = document.querySelector('.race20');
  if (!root) return;

  // 106-spec §2.2: ズーム操作（表の大きさ ±・ピンチ）は廃止した。横スクロールが
  // 無くなり、虫めがねで覗く必要そのものが無くなったため。
  // **2026-09-03 に新聞の面だけ戻した**（setupPaperZoom）。新聞には横スクロールが
  // 残っているので、当時の前提が当てはまらない。印・戦績の面には付けていない。
  // §5.4: 「買える／消せる」は札に常時出るので、開く／消すボタンも無い。
  setupPaperZoom(root);
  setupPopups20(root, site);
  setupMyMarks(site);   // 111-spec: 自分の印
  setupYosoEmbed();
}

// 2026-09-30 ユーザー指示：WIN5の画面で馬名を押したら、出馬表の馬名と同じ「1頭だけ見る」画面を出す。
//   その画面（yoso.js）はレース画面の部品を借りて組むので、WIN5は race.html?id=…&yf=馬番 を
//   枠（iframe）で読み込み、ここで開く。開けた・閉じた・開けなかったを親（win5.js）へ知らせる。
//   yf の無い普通のレース画面では何もしない。
function setupYosoEmbed() {
  const n = new URLSearchParams(location.search).get('yf');
  if (!/^\d+$/.test(n || '') || window.parent === window) return;
  const tell = (type) => { try { window.parent.postMessage({ type, n }, location.origin); } catch (e) { /* 親が居なければ何もしない */ } };
  document.body.classList.add('yf-embed');
  (async () => {
    // yoso.js はレースの中身を読み終えてから YosoView を出すので、出るまで待つ（最大10秒）
    for (let i = 0; i < 100 && !window.YosoView; i++) await new Promise((r) => setTimeout(r, 100));
    if (!window.YosoView || !window.YosoView.open(n)) { tell('yf-fail'); return; }
    tell('yf-open');
    new MutationObserver((_, ob) => {
      if (document.querySelector('.yf')) return;
      ob.disconnect();
      tell('yf-close');
    }).observe(document.body, { childList: true });
  })();
}

// 105-spec §5.5: 馬名ポップアップ。閉じ方は「閉じる」ボタン・背景クリック・Esc の3つ。
// 2026-10-10 ユーザー指示で「閉じる」ボタンは外し、下に払う（swipeToClose）に替えた。背景クリック・Esc は残す。
// 2026-09-14 に setupShutuba20 から切り出した（WIN5の画面からも同じ札を開くため・中身は変えていない）。
// 戻り値の open(id) で外から開ける。
function setupPopups20(root, site) {
  const bg = document.createElement('div');
  bg.className = 'pbg';
  root.appendChild(bg);
  let openPopup = null;
  // 2026-08-27: 戻り先を1つだけ覚える。コースのポップアップから馬番を押して
  // 馬の戦績へ移ったとき、閉じたらコースへ戻す（開き直す手間をなくす）。
  // 覚えるのは1段だけ。馬 → コース → 馬 と行き来しても積み上がらない。
  let backTo = null;
  const openPopupById = (id) => {
    const p = root.querySelector(`#pop-${id}`);
    if (!p) return;
    p.classList.add('on');
    bg.classList.add('on');
    openPopup = p;
    showPanel(p, '');                 // 開き直したら必ずふだんの面から
    aptResetCards(p);                 // コース適性の山も、押した距離を今日へ戻す
    lockPageScroll();
    // コースは最初に開いた時だけ data/courses/*.json を読む（タブだった頃と同じ仕組み）
    if (id === 'course' && window.CourseTab) window.CourseTab.onShow(site);
  };
  const closePopup = () => {
    if (!openPopup) return;             // 開いていない時の Esc・[data-close] では何もしない
    openPopup.classList.remove('on');
    openPopup = null;
    const back = backTo;
    backTo = null;
    // 戻り先があるなら閉じずに入れ替える。入れ替えでも「1つ閉じて1つ開く」なので、
    // 先に止めを外してから開き直す。外さずに開くと lock だけが1つ余り、
    // そのあと最後の覆いを閉じても body の noscroll が解けない（読み込み直すまで動かせない）
    if (back) { unlockPageScroll(); openPopupById(back); return; }
    bg.classList.remove('on');
    unlockPageScroll();                 // 111-spec §3.8
  };
  root.addEventListener('click', (e) => {
    // 別画面の出し入れ。ポップアップは開いたままで中身だけ入れ替える
    const pb = e.target.closest('[data-panel]');
    if (pb && openPopup) {
      const key = pb.dataset.panel || '';
      const cur = [...openPopup.querySelectorAll('[data-panel-body]')]
        .find((x) => !x.hidden);
      const now = cur ? cur.dataset.panelBody : '';
      showPanel(openPopup, now === key ? '' : key);   // 同じボタンをもう一度押すと戻る
      return;
    }
    const hit = e.target.closest('.ax .ax-hit');
    if (hit) {
      // コース適性の山を押したら、上段の3つ目の輪をその距離に替える（2026-09-24 決定・mockup-176）
      const box = hit.closest('.ax');
      if (box) {
        box.querySelectorAll('.ax-hit').forEach((x) => x.classList.toggle('on', x === hit));
        box.querySelectorAll('.ax-dw').forEach((x) => x.classList.toggle('on', x.dataset.k === hit.dataset.k));
      }
      return;
    }
    const nb = e.target.closest('[data-pop]');
    if (nb) {
      // 2026-09-21 ユーザー指示：馬番のときは、絞り込み（予想をはじめる）と同じ戦績の画面を
      //   1頭だけ開く（払って決める動きは無し・ページ送りと閉じるだけ）。入口はここ1本なので、
      //   出馬表・新聞・コース・枠・買い目・比べる画面の馬名が一度に切り替わる。
      //   yoso.js がまだ動いていない／その馬が居ない（取消など）ときは false が返り、
      //   今までの札（#pop-N）に落ちる。course・upset・gate-* は今までどおり。
      if (/^\d+$/.test(nb.dataset.pop) && window.YosoView) {
        backTo = null;
        closePopup();
        if (window.YosoView.open(nb.dataset.pop, nb)) return;
      }
      // コースの中から馬番を押したときだけ、戻り先としてコースを覚える
      // 2026-09-03: 枠のポップアップからも同じように戻り先を覚える
      const cur = openPopup && openPopup.id.replace(/^pop-/, '');
      const from = cur && cur !== nb.dataset.pop
        && (cur === 'course' || cur.startsWith('gate-')) ? cur : null;
      backTo = null;                    // 閉じる処理に戻り先を拾わせない
      closePopup();
      backTo = from;
      openPopupById(nb.dataset.pop);
      return;
    }
    if (e.target.closest('[data-close]')) closePopup();
  });
  bg.addEventListener('click', closePopup);
  swipeToClose(root, '.popup.on', closePopup, () => bg);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePopup(); });
  return { open: openPopupById, close: closePopup };
}


// 信頼度（bet-1の期間外実績から付いたラベル）。旧EV方式の買い目には無いので、
// 値が無ければ何も描かない＝過去の公開分は見た目が一切変わらない。
const CONF_CLASS = { '高': 'ok', '中': 'fair', '低': 'ng' };

function confChip(b) {
  const c = b && b.confidence;
  if (!c) return '';
  return ` <span class="chip ${CONF_CLASS[c] || 'acc'}">${escapeHtml(c)}</span>`;
}

// 表の下に置く1行。「低」が何を意味するかを数字で示す（ラベルだけでは読めないため）。
function confNote(bets) {
  const seen = new Map();
  for (const b of bets) {
    if (!b.confidence || b.confidence_roi === null || b.confidence_roi === undefined) continue;
    const t = b.type.replace('三連', '3連');
    if (!seen.has(t)) seen.set(t, `${t} ${b.confidence} ${b.confidence_roi.toFixed(2)}`);
  }
  if (!seen.size) return '';
  return `<div class="conf">信頼度＝過去の検証で100円が何円で戻ったか（1.00でトントン）：`
    + `${[...seen.values()].join('／')}</div>`;
}

// 買い目セルの組番整形・合計式は既存renderBetsSectionV11（:164-201）と同一ロジックをコピー（23-spec §3-9）
// ===== 買い目＝五街道5案（2026-09-09 ユーザー決定・SCOREBOARD §2.84） =====
// 現行の買い目（renderBets20）は呼ばなくなったが、過去の公開分（bets_rules が無い
// レース）はそちらに落として今までどおり描く。関数は消さない。
// 2026-09-09: 信頼度の札（高/中/低）を消したので、直近3か月の戻り（BETRULE_FWD）と
// betruleChip() も一緒に落とした。過去の数字は 130-spec §8 と git 履歴に残る。
const BETRULE_ORDER = ['東海', '甲州', '中山', '奥州', '日光'];

// 買い目を「フォーメーション」にまとめる（130-spec §13・2026-09-14 改訂）。
// 1点ずつ並べると日光141点で141行になり、画面が読めないため。
// 列ごとに馬を集めて（例 8→4→3 6 10 16）、その列の組み合わせ全部が買い目に
// そろっている塊だけを1行にする。欠けのある組み合わせは行にしないので、
// 行に書いた組み合わせは必ず全部買っている。点数と払戻の合計は1点ずつ足したときと同じ。
// 2026-09-09版は「1着（軸）を1頭だけ固定」だったので、8→6→4 と 8→4→6 のように
// 2列目と3列目に同じ馬が入る買い目が1点1行に散っていた（ユーザー指摘・2026-09-14）。

function brKey(t, ordered) {
  return (ordered ? t : [...t].sort((a, b) => a - b)).join('-');
}

// 列 cols（各列＝馬番の配列）から作れる買い目のキー全部。同じ馬を2列に置く組は除く
function brGen(cols, ordered) {
  const out = new Set();
  const rec = (i, cur) => {
    if (i === cols.length) { out.add(brKey(cur, ordered)); return; }
    for (const h of cols[i]) {
      if (cur.includes(h)) continue;
      cur.push(h); rec(i + 1, cur); cur.pop();
    }
  };
  rec(0, []);
  return out;
}

function brChoose(n, r) {
  if (r < 0 || r > n) return 0;
  let v = 1;
  for (let i = 1; i <= r; i++) v = (v * (n - r + i)) / i;
  return Math.round(v);
}

// 種（買い目1点）から列を1頭ずつ広げる。広げてできる買い目が全部「残り」にある時だけ受け入れる。
// いちばん多く増える1手を選び、増やせなくなったら止める。
// 1頭足しても増えないとき（例 5→8→1 と 8→5→1 のように2列の馬を入れ替えた買い目）は、
// 2列に同時に足す手も試す。これが無いと三連単のBOX・マルチが1点ずつ散る。
function brGrow(seed, rest, horses, k, ordered) {
  const cols = seed.map((h) => [h]);
  const gen = new Set([brKey(seed, ordered)]);
  // adds＝[[列, 馬], …] を足したとき新しくできる買い目。全部が残りにあれば配列、無ければ null
  const tryAdd = (adds) => {
    const trial = cols.map((c, i) => {
      const extra = adds.filter((x) => x[0] === i).map((x) => x[1]);
      return extra.length ? [...c, ...extra] : c;
    });
    const added = new Set();
    for (const [p, h] of adds) {
      // 新しくできる買い目＝p列を h に固定した残り列の組み合わせ
      for (const key of brGen(trial.map((c, i) => (i === p ? [h] : c)), ordered)) {
        if (gen.has(key) || added.has(key)) continue;
        if (!rest.has(key)) return null;
        added.add(key);
      }
    }
    return added.size ? [...added] : null;
  };
  for (;;) {
    let best = null;
    for (let p = 0; p < k; p++) {
      for (const h of horses) {
        if (cols[p].includes(h)) continue;
        const added = tryAdd([[p, h]]);
        if (added && (!best || added.length > best.added.length)) best = { adds: [[p, h]], added };
      }
    }
    if (!best) {
      for (let p = 0; p < k && !best; p++) {
        for (let q = 0; q < k && !best; q++) {
          if (p === q) continue;
          for (const h of cols[q]) {
            if (cols[p].includes(h)) continue;
            for (const h2 of cols[p]) {
              if (cols[q].includes(h2)) continue;
              const added = tryAdd([[p, h], [q, h2]]);
              if (added && (!best || added.length > best.added.length)) best = { adds: [[p, h], [q, h2]], added };
            }
          }
        }
      }
    }
    if (!best) break;
    for (const [p, h] of best.adds) cols[p].push(h);
    best.added.forEach((key) => gen.add(key));
  }
  return { cols, gen };
}

// ワイド・馬連・三連複（順番なし）は「軸 - 相手」の流し（軸なし＝BOX）だけを塊にする。
// 列ごとの並びだと 4 6 8 - 4 6 10 13 - 4 6 13 16 のような読めない形になるため。
// 種の馬のうちどれを軸にするかを全部試し、相手を1頭ずつ広げて、いちばん大きい塊を返す。
function brCombos(arr, k) {
  const out = [];
  const rec = (start, cur) => {
    if (cur.length === k) { out.push([...cur]); return; }
    for (let i = start; i < arr.length; i++) { cur.push(arr[i]); rec(i + 1, cur); cur.pop(); }
  };
  rec(0, []);
  return out;
}

function brGrowNagashi(seed, rest, horses, k) {
  let best = null;
  const sorted = [...seed].sort((a, b) => a - b);
  for (let m = k - 1; m >= 0; m--) {
    for (const axes of brCombos(sorted, m)) {
      const others = sorted.filter((h) => !axes.includes(h));
      const gen = new Set([brKey(seed, false)]);
      for (;;) {
        let pick = null;
        for (const h of horses) {
          if (axes.includes(h) || others.includes(h)) continue;
          // h を相手に足したとき新しくできる買い目＝軸＋h＋残り相手の組み合わせ
          const added = brCombos(others, k - m - 1).map((c) => brKey([...axes, h, ...c], false));
          if (added.every((key) => rest.has(key) && !gen.has(key))) { pick = { h, added }; break; }
        }
        if (!pick) break;
        others.push(pick.h);
        pick.added.forEach((key) => gen.add(key));
      }
      if (!best || gen.size > best.gen.size) {
        best = { axes, others: others.sort((a, b) => a - b), gen };
      }
    }
  }
  return best;
}

// 残りの買い目から、いちばん大きい塊を順に切り出す。
function brGroups(type, tickets) {
  const ordered = /馬単|三連単/.test(type);
  const k = tickets[0].length;
  const all = new Map();
  for (const t of tickets) all.set(brKey(t, ordered), [...t]);
  const rest = new Map(all);
  const out = [];
  while (rest.size) {
    const horses = [...new Set([...rest.values()].flat())].sort((a, b) => a - b);
    let best = null;
    for (const seed of rest.values()) {
      // すでに見つけた最大の塊に入っている種は、同じ塊にしかならないので飛ばす
      if (best && best.gen.has(brKey(seed, ordered))) continue;
      const g = ordered ? brGrow(seed, rest, horses, k, true) : brGrowNagashi(seed, rest, horses, k);
      if (!best || g.gen.size > best.gen.size) best = g;
    }
    const grp = [...best.gen].map((key) => rest.get(key));
    best.gen.forEach((key) => rest.delete(key));
    if (ordered) {
      out.push({ cols: best.cols.map((c) => [...c].sort((a, b) => a - b)),
                 n: grp.length, tickets: grp, ordered });
    } else {
      out.push({ axes: best.axes, others: best.others, n: grp.length, tickets: grp, ordered });
    }
  }
  return out;
}

// 買い目の馬番を押したら、その馬の戦績の札を開く（2026-09-09 ユーザー決定）。
// 出馬表・新聞の馬名と同じ入口（[data-pop]＝馬番）を通すので、専用の処理は要らない。
function betPopBoxes(type, nums, byNum) {
  const ordered = /馬単|三連単|umatan|sanrentan/.test(String(type));
  const sep = `<span class="cbsep">${ordered ? '→' : '-'}</span>`;
  return nums.map((n) => `<button type="button" class="hnb" data-pop="${n}">`
    + `${umaBox(n, (byNum[n] || {}).gate, 'sm')}</button>`).join(sep);
}

// 買い目: 案ごとの「この案で使う馬」（2026-09-14 ユーザー決定・130-spec §14）。
// 帯を開いたすぐ下、買い目の表より上に、その案の買い目で実際に使った馬だけを出す。
// 候補は5案共通だが、案ごとに使う馬が違う（82レース中40レースで違った）ため案ごとに出す。
// 中身は keiba_betrule_infer.py が買い目と同じ時点で書き出す bets_rules.why（表示専用）。
// why が無いレース（2026-09-14 以前の公開分）は何も出さない。
// 馬番は [data-pop] のボタンにして、出馬表と同じ入口で戦績の札を開く。
function brWhyPct(v) {
  return `${(v * 100).toFixed(1)}%`;
}

// 2026-09-28: win-6 の16券種（handoff_2026-09-28_win6-betrule-ans.md）。
// 「使う馬」は bets_rules_w6.roles（札＝穴の一番・穴・勝率◯位、勝率、穴の3着以内率）から作る。
// 2026-09-29: 案「100万フラグ」が増えたので、案ごとに買い目に入っている馬だけ出す
// 2026-11-12: win-9 の7券種（engine w9ideas・bets_rules_w9）も同じ形（荒れ度ごとの案・roles）なので同じ描き方にする
const IDEA_ENGINES = new Set(['w6ideas', 'w9ideas']);
function w6WhyCards(pl, br, byNum) {
  const roles = br.roles || {};
  const used = new Set();
  for (const t of pl.types || []) for (const tk of t.tickets || []) for (const n of tk) used.add(n);
  const nums = (br.horses || []).filter((n) => roles[String(n)] && used.has(n));
  if (!nums.length) return '';
  const cards = nums.map((n) => {
    const r = roles[String(n)];
    const h = byNum[n] || {};
    const odds = r.odds != null ? `単勝 ${Number(r.odds).toFixed(1)}倍` : '';
    const tags = (r.tags || []).map((t) => `<span class="why ${t.startsWith('穴') ? 'ana' : 'top'}">${escapeHtml(t)}</span>`).join(' ');
    const anaP = r.ana_p != null ? `　穴の3着以内率 <b>${brWhyPct(r.ana_p)}</b>` : '';
    return '<div class="hcard"><div class="hh">'
      + `<button type="button" class="hnb" data-pop="${n}">${umaBox(n, h.gate)}</button>`
      + `<span class="nm">${escapeHtml(h.name || '')}</span><span class="od">${odds}</span></div>`
      + `<div class="hr">${tags} モデルの勝率 <b>${brWhyPct(r.p)}</b>${anaP}</div></div>`;
  }).join('');
  return `<div class="brwhy"><div class="bwh">このレースで使う馬（${nums.length}頭）</div>${cards}</div>`;
}

function brWhyCards(pl, br, byNum) {
  if (IDEA_ENGINES.has(br.engine)) return w6WhyCards(pl, br, byNum);
  const why = br.why;
  if (!why || !Array.isArray(why.horses)) return '';
  const rowOf = {};
  for (const r of why.horses) rowOf[r.number] = r;
  const used = new Set();
  for (const t of pl.types) for (const tk of t.tickets) for (const n of tk) used.add(n);
  const nums = (br.horses || []).filter((n) => used.has(n) && rowOf[n]);
  if (!nums.length) return '';
  const cards = nums.map((n) => {
    const r = rowOf[n];
    const h = byNum[n] || {};
    const odds = r.odds != null ? `単勝 ${Number(r.odds).toFixed(1)}倍` : '';
    const pop = h.popularity != null ? `・${h.popularity}番人気` : '';
    let reason;
    let anaLine = '';
    if (r.pick === 'ana') {
      reason = `<span class="why ana">穴候補</span> モデルの勝率 <b>${brWhyPct(r.p_win)}</b>`
        + `（${r.rank}位・穴で追加）`;
      if (r.ana_market != null && r.ana_p != null) {
        anaLine = `<div class="hr sub">穴　3着以内 人気相応${brWhyPct(r.ana_market)}`
          + `→予想${brWhyPct(r.ana_p)}</div>`;
      }
    } else {
      reason = `<span class="why top">勝率${r.rank}位</span> モデルの勝率 <b>${brWhyPct(r.p_win)}</b>`
        + '（上位5頭が候補）';
    }
    // 地雷は「4着以下の確率がオッズより上がる馬」。読みやすさのため3着以内の確率に言い直して出す
    let jirai = '地雷判定なし';
    if (r.jirai_market != null && r.jirai_p != null) {
      const head = r.jirai ? '<b class="jr">地雷</b>' : '地雷ではない';
      jirai = `${head}　3着以内 人気相応${brWhyPct(1 - r.jirai_market)}`
        + `→予想${brWhyPct(1 - r.jirai_p)}`;
    }
    return '<div class="hcard"><div class="hh">'
      + `<button type="button" class="hnb" data-pop="${n}">${umaBox(n, h.gate)}</button>`
      + `<span class="nm">${escapeHtml(h.name || '')}</span><span class="od">${odds}${pop}</span></div>`
      + `<div class="hr">${reason}</div>${anaLine}<div class="hr sub">${jirai}</div></div>`;
  }).join('');
  return `<div class="brwhy"><div class="bwh">この案で使う馬（${nums.length}頭）</div>${cards}</div>`;
}

// 2026-09-28 ユーザー決定（mockup-227・案A）: win-6 の買い目を一番上に足し、その下は今までどおり
// （win-5 の6案・win-4 の五街道5案）。bets_rules_w6 が無いレース（開始日より前など）は今までと同じ表示。
function renderBetRules(site) {
  // 2026-09-29 ユーザー決定（mockup-235 案C）: win-6・win-5・win-4 を成績表の3行にして、行ごとに折り畳む
  const r26 = renderBetFold26(site);
  if (r26) return r26;
  const w6 = site.bets_rules_w6;
  if (!w6 || (!w6.plans && !w6.skip)) return renderBetRulesW45(site);
  let html = '<div class="grphead">win-6 の買い目<span class="sub">荒れ度ごとに買い方が変わる・答え合わせ中</span></div>';
  // 2026-09-29: 3連単100万超えのフラグが点いたレースは、荒れ度の買い方の下に「100万フラグの買い方」が足される
  if (w6.skip) {
    html += `<div class="conf">${escapeHtml(w6.skip)}</div>`;
  } else {
    // 案はそのレースの荒れ度の1つだけ。しっかり見られるよう、最初から開いておく
    html += renderBetRuleGroup(site, w6, Object.keys(w6.plans), '', true).secs;
  }
  return html + renderBetRulesW45(site);
}

function renderBetRulesW45(site) {
  // 2026-09-15 ユーザー決定（mockup-166 案①）: win-5 の6案（bets_rules_w5）があれば上下2段にする。
  // 上＝win-5 の6案、下＝win-4 の五街道5案（bets_rules）。bets_rules_w5 が無いレース
  // （2026-09-18以前の公開分など）は、今までと1pxも変わらない表示に落とす。
  const w5 = site.bets_rules_w5;
  const br = site.bets_rules;
  // 対象外（w5.skip）も win-5 の段として出す。w5 が無いときだけ今までの1段に落とす（2026-09-15 反例探しで直した）
  if (!w5 || (!w5.plans && !w5.skip)) {
    if (!br || !br.plans) return renderBets20(site);
    if (br.skip) {
      return `<div class="secthead">買い目</div><div class="conf">${escapeHtml(br.skip)}</div>`;
    }
    const g = renderBetRuleGroup(site, br, BETRULE_ORDER, '');
    return g.secs + betRuleSumHtml(site, '5案の合計（重複を除かず単純合計）', g.points, g.ret);
  }
  // 2026-09-15: 9/5〜9/13 は本番化の日に遡って計算した参考値（bets_rules_w5.backfilled）。当日は出していない
  const w5sub = w5.backfilled ? '遡って計算した参考値（当日は出していない）' : 'いまの本番の勝率';
  let html = `<div class="grphead">win-5 の買い目<span class="sub">${w5sub}</span></div>`;
  if (w5.skip) {
    html += `<div class="conf">${escapeHtml(w5.skip)}</div>`;
  } else {
    // 案の並びはデータの順（models.json の betrule.groups の順）。名前をここに書き写さない
    const g5 = renderBetRuleGroup(site, w5, Object.keys(w5.plans), '');
    html += g5.secs + betRuleSumHtml(site, `win-5 ${Object.keys(w5.plans).length}案の合計（重複を除かず）`, g5.points, g5.ret);
  }
  html += '<div class="grphead">win-4 の買い目<span class="sub">五街道5案・前の本番の勝率</span></div>';
  if (!br || !br.plans) {
    html += '<div class="conf">このレースは win-4 の買い目がありません</div>';
  } else if (br.skip) {
    html += `<div class="conf">${escapeHtml(br.skip)}</div>`;
  } else {
    const g4 = renderBetRuleGroup(site, br, BETRULE_ORDER, 'w4');
    html += g4.secs + betRuleSumHtml(site, 'win-4 5案の合計（重複を除かず）', g4.points, g4.ret);
  }
  return html;
}

function betRuleSumHtml(site, label, points, ret) {
  const showResult = site.status === 'final';
  return showResult
    ? `<div class="betrule-sum"><span>${escapeHtml(label)}</span>`
      + `<span>${points}点 ${fmtYen(points * 100)} → ${fmtYen(ret)}</span></div>`
    : `<div class="betrule-sum"><span>${escapeHtml(label)}</span>`
      + `<span>${points}点 ${fmtYen(points * 100)}</span></div>`;
}

// 1つのまとまり（案の並び order）の帯と表を作る。戻り値 {secs, points, ret}
function renderBetRuleGroup(site, br, order, headCls, openAll) {
  const byNum = {};
  for (const h of site.horses) byNum[h.number] = h;
  const showResult = site.status === 'final';
  // result.payouts は「券種名をキーにした辞書」。複勝とワイドだけ配列で、他は単体。
  // 2026-09-09: 配列だと思い込んで for..of を回し、例外でページ全体が白くなった。
  // 2026-09-15: win-5 の6案に単勝が入ったので tansho を足した（同着は配列で来ることがある）
  // 2026-09-28: win-6 の16券種に複勝が入ったので fukusho を足した（複勝は配列で来る）
  const BR_BT = { 単勝: 'tansho', 複勝: 'fukusho', ワイド: 'wide', 馬連: 'umaren', 馬単: 'umatan',
                  三連複: 'sanrenpuku', 三連単: 'sanrentan' };
  const payMap = {};
  const po = (showResult && site.result && site.result.payouts) || null;
  if (po && !Array.isArray(po)) {
    for (const [ja, key] of Object.entries(BR_BT)) {
      const v = po[key];
      if (!v) continue;
      for (const e of (Array.isArray(v) ? v : [v])) {
        if (!e || !e.combination) continue;
        payMap[`${ja}|${e.combination.join('-')}`] = e.payout;
      }
    }
  }
  const hcls = headCls ? ` ${headCls}` : '';
  let gp = 0;
  let gr = 0;
  const secs = order.map((name) => {
    const pl = br.plans[name];
    if (!pl) return '';
    // 2026-09-09 ユーザー決定: 帯の右の材料の説明（例「オッズ帯・頭数… 129ルール」）は出さない。
    // 代わりに点数（確定後は払戻）を出し、帯を押すと表が開く形にする（既定は閉じる）
    // win-6 は0点でも「買わない」行を並べて見せる（決定3）ので、ここでは落とさない
    if (!pl.points && !IDEA_ENGINES.has(br.engine)) {
      return `<div class="secthead${hcls}">${escapeHtml(name)}</div>`
        + `<div class="conf">${oddsPending(site) ? BETS_PENDING_TEXT : '本レースは見送り（買い目なし）'}</div>`;
    }
    // 2026-09-09 ユーザー決定: 券種は行ごとに書かず、券種ごとの見出し行でまとめる
    const header = showResult
      ? '<tr><th class="l">買い目</th><th>金額</th><th>結果</th><th>払戻</th></tr>'
      : '<tr><th class="l">買い目</th><th>金額</th></tr>';
    const ncols = showResult ? 4 : 2;
    let ret = 0;
    const payOf = (type, tk) => {
      const sorted = /馬単|三連単/.test(type) ? tk : [...tk].sort((a, b) => a - b);
      return payMap[`${type}|${sorted.join('-')}`] || 0;
    };
    const rows = pl.types.map((t) => {
      const label = t.type.replace('三連', '3連');
      const ordered = /馬単|三連単/.test(t.type);
      // 2026-09-28: win-6 は券種ごとに決め方（desc）を添え、条件に合う馬がいない券種も「買わない」行を出す（決定3）
      // 2026-09-29: 決め方（desc）の説明は外した（ユーザー「こういうのいらない」）。買わない理由だけ残す
      const desc = '';
      if (t.none) {
        return `<tr class="btyhead"><td class="l" colspan="${ncols}">${label}<span class="bn">買わない</span>`
          + '<span class="bn" style="margin-left:8px">条件に合う馬がいない</span></td></tr>';
      }
      const tyHead = `<tr class="btyhead"><td class="l" colspan="${ncols}">${label}`
        + `<span class="bn">${t.tickets.length}点</span>${desc}</td></tr>`;
      // 単勝・複勝は1頭ずつ1行（まとめる相手がいない）。brGroups は2頭以上の組を前提にしている
      const groups = (t.type === '単勝' || t.type === '複勝')
        ? t.tickets.map((tk) => ({ single: true, others: tk, n: 1, tickets: [tk], ordered: false, axes: [] }))
        : brGroups(t.type, t.tickets);
      return tyHead + groups.map((g) => {
        let gret = 0;
        const hits = [];
        for (const tk of g.tickets) {
          const p = payOf(t.type, tk);
          if (p) { gret += p; hits.push(`${tk.join(ordered ? '→' : '-')} ${fmtYen(p)}`); }
        }
        ret += gret;
        // 買い目のセル。2026-09-09 ユーザー決定で「軸1頭流し（相手 …）」の文言をやめ、
        // 「軸 - 相手の並び」「軸 → 相手の並び」の記号だけにした。相手のあいだの「・」も置かない。
        // 2026-09-14: 列ごとの並び（8→4→3 6 10 16）で出す。列の中は空白、列のあいだは →／-
        const sep = `<span class="cbsep">${ordered ? '→' : '-'}</span>`;
        const relList = (ns) => ns.map((n) => betPopBoxes(t.type, [n], byNum))
          .join('<span class="cbsp"></span>');
        let body;
        if (g.single) {
          body = relList(g.others);                                 // 単勝 例 8
        } else if (g.ordered) {
          body = g.cols.map((c) => relList(c)).join(sep);          // 例 8→4→3 6 10 16
        } else if (g.axes.length) {
          body = relList([...g.axes, ...g.others].slice(0, g.axes.length)).replace(/<span class="cbsp"><\/span>/g, sep)
            + sep + relList(g.others);                              // 例 8-4-3 6 10 16
        } else {
          body = `<span class="cbsep">BOX</span>` + relList(g.others); // 全点に入る馬が無い
        }
        const cell = showResult
          ? `<td class="${gret ? 'o' : 'x'}">${gret ? '✓' : '✕'}</td><td>${fmtYen(gret)}</td>`
          : '';
        return `<tr><td class="l bcombo">${body}</td>`
          + `<td>${fmtYen(g.n * 100)}</td>${cell}</tr>`;
      }).join('');
    }).join('');
    gp += pl.points;
    gr += ret;
    const foot = showResult
      ? `<tr><td class="l">合計 ${pl.points}点</td>`
        + `<td>${fmtYen(pl.stake)}</td><td class="${ret ? 'o' : 'x'}">${ret ? '✓' : '✕'}</td>`
        + `<td>${fmtYen(ret)}</td></tr>`
      : `<tr><td class="l">合計 ${pl.points}点</td>`
        + `<td>${fmtYen(pl.stake)}</td></tr>`;
    // 折りたたみは <details>。開け閉めの処理を書かずに済み、印刷や検索にも素直
    const cap = showResult
      ? `${pl.points}点 ${fmtYen(pl.stake)} → ${fmtYen(ret)}`
      : `${pl.points}点 ${fmtYen(pl.stake)}`;
    const title = IDEA_ENGINES.has(br.engine) ? `${name}の買い方` : name;
    return `<details class="brdet"${openAll ? ' open' : ''}><summary class="secthead${hcls}">${escapeHtml(title)}`
      + `<span class="cnt">${cap}</span></summary>`
      + brWhyCards(pl, br, byNum)
      + `<table class="fixed betstbl"><thead>${header}</thead>`
      + `<tbody>${rows}</tbody><tfoot>${foot}</tfoot></table></details>`;
  }).join('');
  // 2026-09-09: 冒頭の注意書きと「直近3か月＝100円買って…」の行は削除（ユーザー決定）。
  // 検証中であることは 130-spec §8 に残す
  return { secs, points: gp, ret: gr };
}

function renderBets20(site) {
  const bets = sortedBets(site);
  if (site.prediction.stance === 'pass' || !bets.length) {
    return `
      <div class="secthead">買い目</div>
      <div class="conf">${oddsPending(site) ? BETS_PENDING_TEXT : '本レースは見送り（買い目なし）'}</div>
    `;
  }
  const byNumberBets20 = {};
  for (const h of site.horses) byNumberBets20[h.number] = h;
  const totalPoints = bets.reduce((sum, b) => sum + b.tickets.length, 0);
  const totalCost = bets.reduce((sum, b) => sum + (b.stake ?? b.tickets.length * 100), 0);
  const showResult = site.status === 'final';
  const header = showResult
    ? '<tr><th class="l">券種</th><th class="l">買い目</th><th>金額</th><th>結果</th><th>払戻</th></tr>'
    : '<tr><th class="l">券種</th><th class="l">買い目</th><th>金額</th></tr>';
  const rows = bets.map((b) => {
    const resultCell = showResult
      ? `<td class="${b.hit ? 'o' : 'x'}">${b.hit ? '✓' : '✕'}</td><td>${fmtYen(b.payout)}</td>`
      : '';
    return `
      <tr>
        <td class="l">${escapeHtml(b.type.replace('三連', '3連'))}${confChip(b)}</td>
        <td class="l">${comboBoxes(b.type, b.combination, byNumberBets20)}</td>
        <td>${fmtYen(b.stake ?? b.tickets.length * 100)}</td>
        ${resultCell}
      </tr>
    `;
  }).join('');

  // 合計は表の最下段（tfoot）に置く。金額・払戻が上の行と同じ列に縦に並ぶので目で足し算を追える。
  // 表の外に浮いた1行（旧.betsum）だと、上下の1px罫線に挟まれて表とシミュレーターのどちらに
  // 属するのか読めなかった（mockup-28 案1）。セル数はheaderと必ず一致させる。
  let footCells;
  if (showResult && site.verification) {
    const v = site.verification;
    const icon = v.bets_hit ? '✓' : '✕';
    const cls = v.bets_hit ? 'o' : 'x';
    footCells = `<td>${fmtYen(totalCost)}</td><td class="${cls}">${icon}</td><td>${fmtYen(v.bets_return)}</td>`;
  } else if (showResult) {
    // 確定済みだが verification が無い（想定外）→ 結果・払戻は空にして列数だけ合わせる
    footCells = `<td>${fmtYen(totalCost)}</td><td>—</td><td>—</td>`;
  } else {
    footCells = `<td>${fmtYen(totalCost)}</td>`;
  }
  const footRow = `<tr><td class="l">合計</td><td class="l">${totalPoints}点</td>${footCells}</tr>`;

  return `
    <div class="secthead">買い目</div>
    <table class="fixed betstbl">
      <thead>${header}</thead>
      <tbody>${rows}</tbody>
      <tfoot>${footRow}</tfoot>
    </table>
    ${confNote(bets)}
  `;
}

/* ============================================================
   4タブ構成（2026-08-03）
   縦8,000px超の1本を、読む目的ごとに4枚へ分ける。分けるのは表示だけで、
   描画関数は1つも増減させていない（renderOverview20 等をそのまま各パネルへ入れる）。
   タブの並び順と既定タブは mock-tabs.html で確定した形。
   ============================================================ */
const RACE20_TABS = [
  { key: 'shutuba', label: '出馬表' },
  // コースは 2026-08-27 にタブをやめ、出馬表の「印／戦績／新聞」の右のボタンから
  // 開くポップアップ（#pop-course）へ移した。2026-09-08 にそのボタンも帯へ移した。
  // 展開は 2026-09-08 に出馬表の5つ目の面（.tenkaiview）へ移したので、タブは3枚になる。
  { key: 'kaime', label: '買い目' },
  // 回顧タブの見出しは中身に合わせる。レース前は renderVerification20 が
  // 「答え合わせ／結果はレース後に反映されます」を出すので、タブ名も同じ言葉にする
  { key: 'kaiko', label: '回顧', labelPre: '答え合わせ' },
];
const RACE20_TAB_DEFAULT = 'shutuba';

function race20TabFromHash() {
  const m = /(?:^|&)tab=([a-z]+)/.exec(String(location.hash || '').replace(/^#/, ''));
  return m && RACE20_TABS.some((t) => t.key === m[1]) ? m[1] : RACE20_TAB_DEFAULT;
}

// ===== 新馬レースの注記（2026-08-27・2026-08-27_新馬戦専用の勝率モデル.md 決定3） =====
// 新馬は本体の勝率モデル win-1 の材料100項目のうち80項目が死ぬ（全頭が過去走ゼロ）ので、
// 新馬だけで学習した shinba-1 で予想を出している。点数は出さない：7観点のうち
// ③④の20点ぶんが全馬同点になり（実測 13頭とも6.0）、順位を付ける意味が無いため。
// 公開側（keiba_publish.py の mask_shinba）が site.shinba を付けたレースだけこの札を出す。
function renderShinbaNote20(site) {
  const sh = site.shinba;
  if (!sh) return '';
  const lines = [];
  if (sh.scores_hidden) lines.push(escapeHtml(sh.scores_hidden_reason || '新馬のため点数なし'));
  if (sh.marks_available === false && sh.marks_hidden_reason) {
    lines.push(escapeHtml(sh.marks_hidden_reason));
  }
  if (sh.bets_hidden_reason) lines.push(escapeHtml(sh.bets_hidden_reason));
  const model = sh.model ? `<b>${escapeHtml(sh.model)}</b> で予想しています。` : '';
  return `<div class="shinba-note">
      <div class="h">新馬レース</div>
      <p>${model}${lines.join('／')}</p>
    </div>`;
}

// ============================================================
// 2026-09-29 レースページの作り直し（ユーザー決定。試作は Kelpie.Inc 部署/競馬部/仕様/予測サイト/）
//   出馬表 … mockup-230（一覧）＋ mockup-233 案A（紺の札：レース情報・見立ての升目・激アツの絵・印／馬券）
//   買い目 … mockup-235 案C（win-6・win-5・win-4 を成績表の3行にして折り畳む）
//   回顧   … mockup-239 案B（中身は今までの描き方のまま、7枚のカードに分けて全部出す＋レースを再生）
//   タブ   … 画面の一番下に固定（出馬表・買い目・回顧）
// 出馬表の「新聞・展開・好走条件・材料」は入口を外した（ユーザー決定）。
// ============================================================
const R26_ICON = {
  shutuba: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="4" width="17" height="16" rx="2.5"/><path d="M7.5 9h9M7.5 12.5h9M7.5 16h6"/></svg>',
  kaime: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 7.5a2 2 0 0 0 2-2h13a2 2 0 0 0 2 2v2a2.5 2.5 0 0 0 0 5v2a2 2 0 0 0-2 2h-13a2 2 0 0 0-2-2v-2a2.5 2.5 0 0 0 0-5z"/><path d="M14.5 6v12" stroke-dasharray="2 2"/></svg>',
  kaiko: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7"/><path d="M4 4.5v4h4"/><path d="M12 8v4.5l3 2"/></svg>',
};
// 「前と後ろ」の言葉は升目の幅で2行に割れるので縮める（意味は同じ・mockup-230）
const R26_LEGW = { '差しが決まりやすい': '差しが届く', '前が残りやすい': '前が残る' };
const R26_MEMPOS = { S: 'いちばん上', A: '上から2番目', B: '真ん中', C: '下から2番目', D: 'いちばん下' };
const r26Yen = (n) => Number(n || 0).toLocaleString('ja-JP');

// 今週の馬場（本番の「今週の馬場」renderWeekTrend20 と同じ元の値）。内と外はそのレースの馬場だけ
function r26Week(site) {
  const db = (site.prediction || {}).day_bias;
  if (!db) return null;
  const surf = String((site.race || {}).surface || '').startsWith('芝') ? '芝' : 'ダート';
  const io = db.surfaces ? (db.surfaces[surf] || null) : null;
  const legs = db.legs || null;
  if (!io && !legs) return null;
  const n = db.n_races || (io && io.n_races);
  const scope = db.prev_races ? `今週の${surf} ${n}レース（前日まで${db.prev_races}＋本日${db.today_races}）` : `本日の${surf} ${n}レース`;
  return { scope, io, legs };
}

// 激アツの帯（100万超えが6%以上の時だけ。mockup-233 案A の馬券と判子は 2026-10-19 に mockup-325 案J へ替えた）
function r26HotBanner(bp) {
  // 2026-10-19 ユーザー決定（mockup-325 案J 熾火・137-spec §14）。出すのは「激アツ」「3連単 100万円超え」と確率だけ。
  //   前の形（馬券と判子の絵・説明の文・出やすさ／真ん中の配当／10万超えの3つの数）は外した。
  //   黒い札の下の縁から橙の光がにじんで息をする。書体はサイトに合わせる（字は --font、数字は .r27-num の Futura）
  return `<div class="r26-hot" role="img" aria-label="激アツ 3連単100万円超え ${escapeHtml(bp.percent)}%">
    <div class="glow" aria-hidden="true"><i></i><i></i><i></i></div><div class="line" aria-hidden="true"></div>
    <div class="row"><div class="lf"><b class="gk">激アツ</b><span class="lb">3連単 100万円超え</span></div>
    <div class="v"><span class="r27-num">${escapeHtml(bp.percent)}</span><small>%</small></div></div>
  </div>`;
}

// 上の札（137-spec・2026-10-07 ユーザー決定・mockup-253「案B-1a-3 直したもの」）。
// 紺の札（mockup-233）をやめ、絞り込み・印の画面と同じ白い角丸のカード1枚にした。出す中身は紺の札と同じで、
// 注記の文（「前70%（ふだん62%）」「3着内に入った割合」「5段の下から2番目」）は外して絵で読ませる。
// 上から：日付の行と買いレース／レース名／予想時刻／条件の4つの欄／激アツの帯／荒れ度（横いっぱい）／100万超え／
// 今週の傾向／印・馬券。激アツから印・馬券までは出馬表タブの時だけ（.r26-mit・CSS）
const R27_UPKEY = { '堅い': 'kata', '中荒れ': 'naka', '大荒れ': 'dai' };
const R27_UPLV = { kata: 1, naka: 2, dai: 3 };
const R27_NAVY = '#003E70';
const R27_GREY = '#8E8E93';
const R27_MORE = '#5B93D6';   // 前と後ろ：いつもより多い分
// 走る馬（左向き＝ゴールへ）と旗。札の中に1回だけ置いて <use> で呼ぶ
const R27_DEFS = '<svg class="r27-defs" width="0" height="0" aria-hidden="true"><defs>'
  + '<symbol id="r27-hs" viewBox="0 0 24 18"><g stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M7.6 6.6 4.2 2.6 1.4 3.4 1.1 4.9 3.2 5.6 5.2 5.3 7 9.4z" stroke="currentColor" stroke-width="1.1" fill="currentColor"/>'
  + '<ellipse cx="12.6" cy="8.8" rx="6.6" ry="3.3" fill="currentColor"/>'
  + '<path d="M8.6 10.8 6.4 15.6M10.8 11.6 11.8 16M15.6 11.2 13.6 16M18 10.4 21.2 14.6" stroke="currentColor" stroke-width="1.7" fill="none"/>'
  + '<path d="M19 7.2 Q22 6.8 23 10.4" stroke="currentColor" stroke-width="1.5" fill="none"/></g></symbol>'
  + '<symbol id="r27-flag" viewBox="0 0 12 16"><path d="M1.5 1v14" stroke="#3C3C43" stroke-width="1.3" stroke-linecap="round"/>'
  + '<path d="M2 1.5h8.5v6H2z" fill="#fff" stroke="#3C3C43" stroke-width=".8"/>'
  + '<path d="M2 1.5h2.8v3H2zM7.7 1.5h2.8v3H7.7zM4.8 4.5h2.9v3H4.8z" fill="#3C3C43"/></symbol>'
  + '</defs></svg>';

// 内と外：コーナーの内の道・外の道。濃いほうが3着内によく来た道（2026-10-07「柵とか書かなくていい」）
function r27Lanes(io, flat) {
  const vi = Math.round(io.inner_pct);
  const vo = Math.round(io.outer_pct);
  const mx = Math.max(io.inner_pct, io.outer_pct, 1);
  const op = (v) => 0.16 + 0.84 * (v / mx) ** 2;
  const c = flat ? R27_GREY : R27_NAVY;
  return '<svg class="r27-lanes" viewBox="0 0 150 72" role="img"'
    + ` aria-label="3着内に入った割合 内${vi}% 外${vo}%">`
    + `<path d="M17 70 A58 58 0 0 1 133 70" fill="none" stroke="${c}" stroke-opacity="${op(io.outer_pct).toFixed(2)}" stroke-width="15"/>`
    + `<path d="M33 70 A42 42 0 0 1 117 70" fill="none" stroke="${c}" stroke-opacity="${op(io.inner_pct).toFixed(2)}" stroke-width="15"/>`
    + `<text x="75" y="32" text-anchor="middle" class="r27-lt${op(io.inner_pct) > 0.55 ? ' r27-ltw' : ''}">内 <tspan class="n">${vi}</tspan>%</text>`
    + `<text x="75" y="16" text-anchor="middle" class="r27-lt${op(io.outer_pct) > 0.55 ? ' r27-ltw' : ''}">外 <tspan class="n">${vo}</tspan>%</text>`
    + '</svg>';
}

// 前と後ろ：旗（ゴール）から伸びる1本の帯。紺の長さ＝3着内の馬のうち前にいた割合、先頭に馬。
// 黒い刻み＝いつもの割合で、字は「いつも」の3文字だけ（無いと刻みの意味が読めないため）
// 「前 ◯%」は馬の上の札にして馬と一緒に動かす（mockup-289 案B。左上に固定していた時は、前が30%を切ると馬が数字にかぶった）
//   札は帯の幅からはみ出さないよう端で内側へ寄せ、三角だけ馬の位置を指したままにする
function r27Queue(legs, flat) {
  const f = Number(legs.front_pct);
  const base = legs.base_pct != null ? Number(legs.base_pct) : 62.2;
  const c = flat ? R27_GREY : R27_NAVY;
  const L = 14;
  const R = 148;
  const X = (v) => L + (R - L) * Math.max(0, Math.min(100, v)) / 100;
  const hx = X(f);
  const tw = Math.round(f) >= 100 ? 45 : 38;   // 3桁の時だけ広げる
  const th = 15;
  const tx = Math.max(L - 2, Math.min(150 - tw, hx - tw / 2));
  const ax = Math.max(tx + 6, Math.min(tx + tw - 6, hx));
  let s = '<use href="#r27-flag" x="0" y="30" width="11" height="15"/>'
    + `<rect x="${L}" y="37" width="${R - L}" height="9" rx="4.5" fill="#E6E6EB"/>`
    + `<rect x="${L}" y="37" width="${(X(Math.min(f, base)) - L).toFixed(1)}" height="9" rx="4.5" fill="${c}"/>`;
  if (f > base) {
    s += `<rect x="${(X(base) - 4).toFixed(1)}" y="37" width="${(X(f) - X(base) + 4).toFixed(1)}" height="9" rx="4.5" fill="${flat ? '#B5B5BB' : R27_MORE}"/>`
      + `<rect x="${(X(base) - 4).toFixed(1)}" y="37" width="4" height="9" fill="${c}"/>`;
  } else if (f < base) {
    s += `<rect x="${X(f).toFixed(1)}" y="37.6" width="${(X(base) - X(f)).toFixed(1)}" height="7.8" fill="none" stroke="${c}" stroke-width="1" stroke-dasharray="2 1.6"/>`;
  }
  s += `<path d="M${X(base).toFixed(1)} 34 V49" stroke="#1C1C1E" stroke-width="1.2"/>`
    + `<text x="${X(base).toFixed(1)}" y="58" text-anchor="middle" class="r27-ax">いつも</text>`
    + `<use href="#r27-hs" x="${(hx - 11).toFixed(1)}" y="18" width="22" height="16.5" style="color:${c}"/>`
    + `<rect x="${tx.toFixed(1)}" y="0" width="${tw}" height="${th}" rx="${th / 2}" fill="${c}"/>`
    + `<path d="M${(ax - 3.5).toFixed(1)} ${th - 0.5} L${ax.toFixed(1)} ${th + 3.5} L${(ax + 3.5).toFixed(1)} ${th - 0.5}z" fill="${c}"/>`
    + `<text x="${(tx + tw / 2).toFixed(1)}" y="11" text-anchor="middle" class="r27-qv">前 <tspan class="n">${Math.round(f)}</tspan>%</text>`;
  return `<svg class="r27-queue" viewBox="0 0 150 61" role="img" aria-label="3着内の馬のうち前にいた割合 ${Math.round(f)}%（いつも${Math.round(base)}%）">${s}</svg>`;
}

// ---------- 今日の見立て＋今週の傾向（2026-10-19 ユーザー決定・mockup-331 の一覧＋mockup-332 の札・137-spec §15） ----------
// 予想のページの「展開」の上2枚（馬場・ペース・今週の結果）を、今週の傾向の場所に1枚の一覧で出す。
// どの行も「左に見出し・右に答え」の1段。押すと荒れ度と同じ形の札（#pop-tk-*）が開き、外した数字と絵はそこに出す。
// 値はどれも今あるもの（馬場＝baba_detail・display.baba、ペース＝scenario・scenario_grid、今週＝day_bias・time_trend）。
// 言葉は段の切り方を変えずに替えた：いつも通り→ふつう、大きな偏りなし→互角（内と外）／ふつう（前と後ろ）
const R27_LV = {
  芝: { order: ['軟らかい', 'やや軟らかい', 'いつも通り', 'やや硬い', '硬い'], word: ['軟らかい', '軟らかめ', 'ふつう', '硬め', '硬い'] },
  ダート: { order: ['乾いている', 'やや乾いている', 'いつも通り', 'やや湿っている', '湿っている'], word: ['乾いている', '乾きぎみ', 'ふつう', '湿りぎみ', '湿っている'] },
};
const R27_PN = { S: 'スロー', M: '平均', H: 'ハイ' };
const R27_SN = { 前: '前残り', 後: '差し追込' };
const R27_RED = '#C8352C';
const R27_GREEN = '#0F7A3D';
const r27S24 = (t) => `<svg viewBox="0 0 24 24" aria-hidden="true">${t}</svg>`;
const R27_TIC = {
  drop: r27S24('<path d="M12 2.5C12 2.5 5 11 5 15a7 7 0 0 0 14 0c0-4-7-12.5-7-12.5z" fill="#fff"/>'),
  watch: r27S24('<circle cx="12" cy="13.5" r="7.5" fill="none" stroke="#fff" stroke-width="2.2"/><rect x="9.5" y="2.5" width="5" height="2.6" rx="1" fill="#fff"/><path d="M12 13.5V9" stroke="#fff" stroke-width="2" stroke-linecap="round"/>'),
  eq: r27S24('<path d="M6 9.5h12M6 14.5h12" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>'),
  aim: r27S24('<path d="M12 3v18M3 12h18" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="12" r="6" fill="none" stroke="#fff" stroke-width="2.2"/>'),
  pace: '<svg viewBox="0 0 28 28" aria-hidden="true"><path d="M4 20 A10 10 0 0 1 24 20" fill="none" stroke="#fff" stroke-width="3"/><line x1="14" y1="20" x2="20" y2="12" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/><circle cx="14" cy="20" r="2.5" fill="#fff"/></svg>',
  legs: '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 26 C5 18 8 12 14 9 L16 4 L19 8 C23 8 27 12 28 16 C28.5 18 27 19.5 25 19 L21 17.5 C19 19 18 22 18 26 Z" fill="#fff"/></svg>',
  gate: '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="1" y="7" width="14" height="18" rx="3" fill="#fff"/><text x="8" y="20" text-anchor="middle" font-size="11" font-weight="800" fill="#636366">内</text><rect x="17" y="7" width="14" height="18" rx="3" fill="rgba(255,255,255,.35)"/><text x="24" y="20" text-anchor="middle" font-size="11" font-weight="800" fill="#fff">外</text></svg>',
};

// 行と札の元になる値を1か所で組む（一覧と札で同じ値を使うため）
function r27TenkaiData(site) {
  const p = site.prediction || {};
  const turf = String((site.race || {}).surface || '').startsWith('芝');
  const surf = turf ? '芝' : 'ダート';
  const out = { surf, turf };
  // 芝の硬さ／ダートの湿り（今日の馬場の1本バーと同じ値・同じ条件で出す）
  const bd = p.baba_detail || {};
  const src = (turf ? bd.cushion_detail : bd.moisture_detail) || {};
  const delta = turf ? (src.normal || {}).delta : src.normal_delta;
  const lvIdx = src.level ? R27_LV[surf].order.indexOf(src.level.label) : -1;
  if (lvIdx >= 0 && delta != null) out.baba = { src, delta, lvIdx, word: R27_LV[surf].word[lvIdx], rail: bd.rail };
  // 勝ちタイム（babaOutlookCell と同じ ±0.05秒の線）
  const disp = (p.display || {}).baba;
  if (disp && disp.time != null) {
    const v = Number(disp.time);
    out.time = { v, k: Math.abs(v) < 0.05 ? 1 : v < 0 ? 0 : 2, trend: p.time_trend || null };
  }
  // 馬場の影響（babaAim20 の2つの日だけ言葉が出る）
  if (out.baba) {
    const on = turf ? delta < -0.3 : delta >= 3;
    out.aim = on
      ? (turf ? { word: '1番人気が弱い', sub: '勝率 34→30%' } : { word: '逃げが残る', sub: '3着内 29→33%' })
      : { word: 'なし', sub: '' };
  }
  // ペース（本命＝scenario.main。予想のページの「本命」と同じ値）と通過タイム
  const sc = p.scenario || {};
  const m = sc.main || {};
  if (m.code && m.side && m.prob != null) out.pace = { code: m.code, side: m.side, pct: Math.round(m.prob * 100), fav: m.favorites || [] };
  const pass = {};
  [sc.main, sc.sub, sc.other].forEach((s) => { if (s && s.code && s.pass_time && s.pass_time.sec != null && !pass[s.code]) pass[s.code] = s.pass_time; });
  if (out.pace && pass[out.pace.code]) out.pass = { at: pass[out.pace.code].point_m, all: pass };
  out.grid = p.scenario_grid || null;
  // 今週の傾向
  const wk = r26Week(site);
  if (wk) {
    out.db = p.day_bias || {};
    if (wk.legs) {
      const flat = !wk.legs.label || wk.legs.label === '大きな偏りなし';
      out.legs = { ...wk.legs, flat, word: flat ? 'ふつう' : (R26_LEGW[wk.legs.label] || wk.legs.label) };
    }
    if (wk.io) {
      const flat = wk.io.label === '大きな偏りなし';
      out.io = { ...wk.io, flat, word: flat ? '互角' : String(wk.io.label).replace('傾向', '') };
    }
  }
  return out;
}

function r27TenkaiRows(site) {
  const T = r27TenkaiData(site);
  const num = (v) => `<span class="r27-num">${escapeHtml(String(v))}</span>`;
  const ic = (bg, svg) => `<span class="ic" style="background:${bg}">${svg}</span>`;
  const row = (key, icon, t, val, cls, vsub, sub, hot) => `<button type="button" class="r27-tr${hot ? ' hot' : ''}" data-pop="tk-${key}">${icon}`
    + `<span class="lb"><span class="t">${t}</span>${sub || ''}</span>`
    + `<span class="vl"><b class="${cls}">${val}</b>${vsub ? `<span class="s">${vsub}</span>` : ''}</span><i class="cv" aria-hidden="true">›</i></button>`;
  // 芝の硬さ・勝ちタイム・馬場の影響は、いつもと違う日だけ出して行を橙に塗る（2026-10-19 ユーザー決定・mockup-333 案B・137-spec §16）。
  //   ふつう（5段の真ん中）・時計はふつう（±0.05秒未満）・馬場の影響なし の行は出さない。「いつもと違う」の字は出さない（色で分かる）。
  //   押すと開く札（r27TenkaiPopups）はそのまま
  const a = [];
  if (T.baba && T.baba.lvIdx !== 2) {
    const d = Number(T.baba.delta);
    a.push(row('baba', ic('#2F7FC1', R27_TIC.drop), T.turf ? '芝の硬さ' : 'ダートの湿り', T.baba.word, 'em',
      Number.isFinite(d) ? `いつもより ${d > 0 ? '+' : '−'}${num(Math.abs(d).toFixed(1))}${T.turf ? '' : '%'}` : '', '', true));
  }
  if (T.time && T.time.k !== 1) {
    const t = T.time;
    a.push(row('time', ic([R27_GREEN, R27_GREY, R27_RED][t.k], R27_TIC.watch), '勝ちタイム', ['時計が速い', '時計はふつう', '時計がかかる'][t.k],
      ['fast', 'flat', 'slow'][t.k], `${t.v < 0 ? '−' : '+'}${num(Math.abs(t.v).toFixed(2))}秒`, '', true));
  }
  if (T.aim && T.aim.sub) a.push(row('aim', ic(R27_NAVY, R27_TIC.aim), '馬場の影響', T.aim.word, 'em', escapeHtml(T.aim.sub), '', true));
  if (T.pace) a.push(row('pace', ic(R27_NAVY, R27_TIC.pace), 'ペース', `${R27_PN[T.pace.code]}・${R27_SN[T.pace.side]} ${num(T.pace.pct)}<small>%</small>`, 'em'));
  if (T.pass) a.push(row('pass', ic(R27_NAVY, R27_TIC.watch), `${T.pass.at}m通過`, `${num(Number(T.pass.all[T.pace.code].sec).toFixed(1))}<small>秒</small>`, 'flat'));
  const b = [];
  if (T.legs) {
    const L = T.legs;
    const sub = L.total ? `<span class="mini"><i style="flex:${L.front};background:${L.flat ? R27_GREY : R27_NAVY}"></i><i style="flex:${L.rear};background:#D1D1D6"></i></span>`
      + `<span class="s">先行 ${num(L.front)}頭・差し ${num(L.rear)}頭</span>` : '';
    b.push(row('legs', ic('#636366', R27_TIC.legs), '前と後ろ', escapeHtml(L.word), L.flat ? 'flat' : 'em',
      `前 ${num(Math.round(L.front_pct))}%（いつも ${num(Math.round(L.base_pct != null ? L.base_pct : 62.2))}%）`, sub));
  }
  if (T.io) b.push(row('io', ic('#636366', R27_TIC.gate), '内と外', escapeHtml(T.io.word), T.io.flat ? 'flat' : 'em', `内 ${num(Number(T.io.inner_pct).toFixed(1))}%・外 ${num(Number(T.io.outer_pct).toFixed(1))}%`));
  if (!a.length && !b.length) return '';
  const n = T.db ? (T.db.n_races || 0) : 0;
  // 展開ボードに裏返すボタン（2026-10-19 ユーザー決定・mockup-334・137-spec §16）。ボードが組めないレースでは出さない。
  //   今日の見立ての見出しの右（今日の見立てが1行も無い日は今週の傾向の見出しの右）
  const board = r27Board(site);
  const fb = (txt, side) => `<button type="button" class="r27-fb" data-r27flip="${side}">${R27_FLIP_IC}${txt}</button>`;
  const fbFront = board ? fb('展開ボード', 1) : '';
  const front = '<div class="r27-tk">'
    + (a.length ? `<div class="gh${fbFront ? ' wb' : ''}"><span>今日の見立て</span>${fbFront}</div>${a.join('')}` : '')
    + (b.length ? `${a.length ? '<div class="sp"></div>' : ''}<div class="gh"><span>今週の傾向</span>${!a.length && fbFront ? fbFront : `<span class="wsc">${T.surf} ${num(n)}レース</span>`}</div>${b.join('')}` : '')
    + '</div>';
  if (!board) return front;
  return `<div class="r27-fl"><div class="r27-fin"><div class="r27-face fr">${front}</div>`
    + `<div class="r27-face bk" aria-hidden="true">${board.replace('<!--FB-->', fb('見立て', 0))}</div></div></div>`;
}

// 展開ボード（予想のページ yoso.js tkMap の隊列の図＋脚質ごとの成績と同じ置き方・同じ色。2026-10-19 mockup-334）。
//   左が前・上が内。脚質の4つの列（display.leg）に馬を置き、列の中は predicted_position の順に左右へ散らす。右端は枠ごとの成績（inner_outer_bias）。
//   レース画面には「この馬」が無いので強調（.me）は付けない。馬番は data-pop＝出馬表の馬名と同じ入口（YosoView の「1頭だけ見る」）
const R27_FLIP_IC = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M2.5 6.2A5.6 5.6 0 0 1 13 4.6"/><path d="M13.4 1.8v3.1h-3.1"/><path d="M13.5 9.8A5.6 5.6 0 0 1 3 11.4"/><path d="M2.6 14.2v-3.1h3.1"/></svg>';
const R27_BD_GC = { S: '#0B5E2E', A: '#1F6B3A', B: '#4E5862', C: '#8E4A36', D: '#A32B1F' };   // yoso.js TK_GC と同じ
const R27_BD_MK = { '◎': 'hon', '○': 'tai', '▲': 'tan', '△': 'oku' };
function r27Board(site) {
  const p = site.prediction || {};
  const leg = (p.display || {}).leg || [];
  if (leg.length !== 4 || !leg.every((d) => d.grade)) return '';
  const hs = (site.horses || []).filter((h) => !h.scratched && h.number != null && typeof h.predicted_position === 'number')
    .map((h) => ({ n: h.number, g: Number(h.gate) || 1, p: h.predicted_position, mk: h.ability_mark || '',
      z: leg.findIndex((d) => PACE_STYLE_KEY[d.style] === h.running_style) }));
  if (!hs.length) return '';
  hs.forEach((x) => { if (x.z < 0) x.z = 2; });   // 脚質の無い馬は差しの列（yoso.js と同じ）
  [0, 1, 2, 3].forEach((zi) => {
    const m = hs.filter((x) => x.z === zi).sort((a, b) => a.p - b.p);
    const lo = m.length ? m[0].p : 0, hi = m.length ? m[m.length - 1].p : 0;
    m.forEach((x) => { const f = hi > lo ? (x.p - lo) / (hi - lo) : 0.5; x.q = (zi + 0.2 + 0.6 * f) / 4; });
  });
  const TOP = 18, W = 340, x0 = 20, x1 = 298, LH = 23, MH = LH * 8 + 6 + TOP;
  const P = (x) => `${(x / W * 100).toFixed(2)}%`;
  const X = (q) => x0 + 12 + q * (x1 - x0 - 24), Y = (g) => 3 + TOP + (g - 1) * LH + LH / 2;
  const pts = hs.map((x) => ({ h: x, x: X(x.q), y: Y(x.g) })).sort((a, b) => a.x - b.x || a.y - b.y);
  const off = (x) => (x.mk ? 13 : 0);
  const boxes = (pt) => { const b = [[pt.x - 10, pt.y - 10, pt.x + 10, pt.y + 10]], o = off(pt.h); if (o) b.push([pt.x + o - 7, pt.y - o - 7, pt.x + o + 7, pt.y - o + 7]); return b; };
  const hit = (A, B) => A.some((u) => B.some((v) => u[0] < v[2] && v[0] < u[2] && u[1] < v[3] && v[1] < u[3]));
  const placed = [];
  pts.forEach((pt) => { for (let k = 0; k < 16 && placed.some((o) => hit(boxes(o), boxes(pt))); k += 1) pt.x += 7; placed.push(pt); });
  const zx = (zi) => x0 + zi * (x1 - x0) / 4, zw = (x1 - x0) / 4;
  const gch = (g) => (g ? `<i class="tk3-g" style="background:${R27_BD_GC[g] || '#8E8E93'}">${escapeHtml(g)}</i>` : '');
  const gates = ((p.inner_outer_bias || {}).gates || []).slice(0, 8);
  const cnt = (d) => hs.filter((x) => leg[x.z] === d).length;
  const dirt = String((site.race || {}).surface || '').startsWith('ダ');
  return `<div class="tk3 ${dirt ? 'dirt' : 'turf'} r27-bd"><div class="bh"><span>展開ボード</span><!--FB--></div>
    <div class="tk3-map" style="height:${MH}px">
    ${leg.map((d, zi) => `<div class="tk3-zb" style="left:${P(zx(zi))};width:${P(zw)};background:${R27_BD_GC[legAbsGrade(d.fukusho_rate)] || 'transparent'}"></div>`).join('')}
    <div class="tk3-ax" style="width:${P(x0)}"><span>内</span><i></i><span>外</span></div>
    ${gates.map((gt) => `<div class="tk3-gt" style="top:${Y(Number(gt.gate)) - 10}px">${wakuBox(gt.gate, 'sm')}${gch(gateGrade(gt.ratio))}</div>`).join('')}
    ${pts.map((pt) => `<button type="button" class="hn ${frameClass(pt.h.g) || 'plain'} tk3-tk" data-pop="${pt.h.n}" aria-label="${pt.h.n}番" style="left:${P(pt.x)};top:${pt.y}px">${pt.h.n}</button>`
      + (pt.h.mk && R27_BD_MK[pt.h.mk] ? `<b class="tk3-mka k-${R27_BD_MK[pt.h.mk]}" data-pop="${pt.h.n}" style="left:calc(${P(pt.x)} + 13px);top:${pt.y - 13}px">${escapeHtml(pt.h.mk)}</b>` : '')).join('')}
    </div>
    <div class="tk3-zl" style="margin-left:${P(x0)};margin-right:${P(W - x1)}">${leg.map((d, i) => `<button type="button" class="r27-zlb"${d.baseline && d.baseline.fukusho_rate != null ? ` data-pop="tk-leg-${i}"` : ''}><em>${escapeHtml(d.style)}${cnt(d)}</em>`
      + `<span class="gw">${gch(legAbsGrade(d.fukusho_rate))}${legRelArrow(d.grade)}</span><b class="r27-num">${escapeHtml(String(d.fukusho_rate))}%</b></button>`).join('')}</div></div>`;
}

// 展開ボードの裏返し。表と裏で高さが違うので、裏返しながら高さも合わせる（表に戻り切ったら高さの指定を外す）
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-r27flip]');
  if (!b) return;
  const fl = b.closest('.r27-fl');
  if (!fl) return;
  const fin = fl.querySelector('.r27-fin'), on = b.dataset.r27flip === '1';
  const fr = fl.querySelector('.r27-face.fr'), bk = fl.querySelector('.r27-face.bk');
  fin.style.height = `${(on ? fr : bk).offsetHeight}px`;
  void fin.offsetHeight;
  fin.style.height = `${(on ? bk : fr).offsetHeight}px`;
  fl.classList.toggle('on', on);
  fr.setAttribute('aria-hidden', on ? 'true' : 'false');
  bk.setAttribute('aria-hidden', on ? 'false' : 'true');
  clearTimeout(fl._t);
  if (!on) fl._t = setTimeout(() => { fin.style.height = ''; }, 650);
});

// 一覧の行を押すと開く札。荒れ度の札（#pop-upset）と同じ形（白い角丸・大きな見出し・灰のタイル）
function r27TenkaiPopups(site) {
  const T = r27TenkaiData(site);
  const num = (v) => `<span class="r27-num">${escapeHtml(String(v))}</span>`;
  const pop = (key, k, nm, cls, body) => `<div class="popup r27p" id="pop-tk-${key}"><div class="phead"><span class="pname">`
    + `<small>${k}</small><b class="${cls}">${nm}</b></span></div><div class="pbody">${body}</div></div>`;
  const tile = (cap, inner, note) => `<div class="pt">${cap ? `<div class="cap">${cap}</div>` : ''}${inner}${note ? `<div class="note">${note}</div>` : ''}</div>`;
  const line = (l, v) => `<div class="ln"><span>${l}</span><b>${v}</b></div>`;
  const scale = (words, on, cls) => `<div class="scale" style="grid-template-columns:repeat(${words.length},1fr)">`
    + words.map((w, i) => `<i${i === on ? ` class="on ${cls || ''}"` : ''}>${w}</i>`).join('') + '</div>';
  const scope = () => {
    const db = T.db || {};
    const prev = db.prev_races || 0;
    const today = db.prev_races ? (db.today_races || 0) : (db.n_races || 0);
    // 何レースから出したか。灰の四角＝前日まで、紺の四角＝今日（2026-10-07「色ありと色なしの意味が伝わらない」→字を添える）
    const g = (k, c, lab) => (k ? `<span class="r27-sg ${c}"><span class="sq">${'<i></i>'.repeat(Math.min(k, 24))}</span>${lab}<b class="r27-num">${k}</b></span>` : '');
    return `<span class="r27-scd">${g(prev, 'p', '前日まで')}${g(today, 't', '今日')}</span>`;
  };
  const out = [];
  if (T.baba) {
    const B = T.baba;
    const s = B.src;
    const words = R27_LV[T.surf].word;
    let body;
    if (T.turf) {
      const nm = s.normal || {};
      body = `<p class="lead">芝の硬さを、<b>この競馬場のこの時期のいつもの硬さ</b>と比べて5段で出しています。数字はクッション値（大きいほど硬い）。</p>`
        + tile(`今日はここ${s.measured_label ? `<span>${escapeHtml(s.measured_label)}</span>` : ''}`, scale(words, B.lvIdx))
        + tile('', `<div class="kv"><div><i>今日</i><b class="em">${num(s.value)}</b></div><div><i>${escapeHtml(nm.scope || '')}のいつも</i><b>${num(nm.mean)}</b></div>`
          + `<div><i>いつもとの差</i><b class="em">${num(B.delta > 0 ? `+${B.delta}` : B.delta)}</b></div></div>`,
          `いつもは${escapeHtml(nm.scope || '')}の${nm.n || '—'}日の平均。いつもとの差が0.3以上で「軟らかめ」「硬め」、0.8以上で「軟らかい」「硬い」。`)
        + ((s.prev && s.prev.value != null) || (B.rail && B.rail.course)
          ? tile('', (s.prev && s.prev.value != null ? line(`前日（${escapeHtml(s.prev.label || '')}）`, `${num(s.prev.value)} → ${num(s.value)}`) : '')
            + (B.rail && B.rail.course ? line('仮柵', `${escapeHtml(B.rail.course)}${B.rail.weeks ? `・${B.rail.weeks}週目` : ''}`) : '')) : '');
    } else {
      const nm = s.normal || {};
      body = `<p class="lead">ダートの湿り気を、<b>この競馬場の同じ馬場状態の日のいつも</b>と比べて5段で出しています。数字は含水率（%・大きいほど湿っている）。</p>`
        + tile(`今日はここ${s.measured_label ? `<span>${escapeHtml(s.measured_label)}</span>` : ''}`, scale(words, B.lvIdx))
        + tile('', `<div class="kv"><div><i>今日（ゴール前）</i><b class="em">${num(Number(s.goal).toFixed(1))}<small>%</small></b></div><div><i>${escapeHtml(nm.scope || '')}のいつも</i><b>${num(nm.mean)}</b></div>`
          + `<div><i>いつもとの差</i><b class="em">${num(B.delta > 0 ? `+${B.delta}` : B.delta)}</b></div></div>`,
          `いつもは${escapeHtml(nm.scope || '')}の${nm.n || '—'}日の平均。いつもとの差が1以上で「湿りぎみ」「乾きぎみ」、3以上で「湿っている」「乾いている」。`)
        + (s.corner4 != null || (B.rail && B.rail.course)
          ? tile('', (s.corner4 != null ? line('4コーナー', `${num(Number(s.corner4).toFixed(1))}%`) : '')
            + (B.rail && B.rail.course ? line('仮柵', `${escapeHtml(B.rail.course)}${B.rail.weeks ? `・${B.rail.weeks}週目` : ''}`) : '')) : '');
    }
    out.push(pop('baba', T.turf ? '芝の硬さ' : 'ダートの湿り', B.word, B.lvIdx === 2 ? 'flat' : 'em', body));
  }
  if (T.time) {
    const t = T.time;
    const words = ['時計が速い', 'ふつう', '時計がかかる'];
    const cls = ['fast', 'flat', 'slow'][t.k];
    const tr = t.trend;
    const TT = { 高速: '時計が速い', やや速い: 'やや速い', 標準: 'ふつう', やや遅い: 'やや遅い', 時計かかる: '時計がかかる' };
    const trTxt = tr && tr.label ? `${escapeHtml(TT[tr.label] || tr.label)}`
      + `${tr.n_races ? `<small>（${tr.n_races}レース）</small>` : ''}` : '';
    out.push(pop('time', '勝ちタイム', ['時計が速い', '時計はふつう', '時計がかかる'][t.k], cls,
      `<p class="lead">今日の馬場だと、勝ちタイムが<b>いつもより何秒遅く・速くなりやすいか</b>の見込みです。</p>`
      + tile('今日はここ<span>±0.05秒より大きいと速い・かかる</span>', scale(words, t.k, cls))
      + tile('', line('いつもとの差（見込み）', `${t.k === 1 ? '±0.0' : `${t.v < 0 ? '−' : '+'}${num(Math.abs(t.v).toFixed(2))}`}秒`)
        + (trTxt ? line('今週の実際の時計', trTxt) : ''))));
  }
  if (T.aim) {
    const on = !!T.aim.sub;
    const bars = (lab, a, b, col) => `<div class="cmp"><span>いつも</span><span class="bar"><i style="width:${a / 40 * 100}%;background:#B5B5BB"></i></span><b>${num(a)}%</b>`
      + `<span>この馬場</span><span class="bar"><i style="width:${b / 40 * 100}%;background:${col}"></i></span><b class="em">${num(b)}%</b></div>`;
    const top = !on ? `<p class="lead">今日の馬場では、<b>脚質・内外の枠・人気のどれも、いつもと差が1ポイント前後しかありません</b>。馬場で狙う馬は変わりません。</p>`
      : T.turf ? `<p class="lead">芝が<b>いつもより軟らかい日</b>は、1番人気が勝ちにくくなります。芝 7,261 レースで数えた結果です。</p>${tile('1番人気の勝率', bars('', 34, 30, R27_NAVY))}`
        : `<p class="lead">ダートが<b>いつもより湿っている日</b>は、逃げた馬が残りやすくなります。ダート 7,547 レースで数えた結果です。</p>${tile('逃げた馬の3着内率', bars('', 29, 33, R27_NAVY))}`;
    out.push(pop('aim', '馬場の影響', escapeHtml(T.aim.word), on ? 'em' : 'flat', top
      + tile('言葉が出るのは2つの日だけ', line('芝がいつもより軟らかい', '1番人気が弱い') + line('ダートがいつもより湿っている', '逃げが残る'),
        'それ以外の日は「なし」。脚質・内外の枠・人気の差が1ポイント前後しかなく、狙う馬が変わらないため。')));
  }
  if (T.pace) {
    const P = T.pace;
    const cells = (T.grid && T.grid.cells) || [];
    const cell = (c, s) => cells.find((x) => x.code === c && x.side === s);
    const grid = cells.length ? `<div class="g6"><span></span><span class="h">前残り</span><span class="h">差し追込</span>`
      + ['S', 'M', 'H'].map((c) => `<span class="r">${R27_PN[c]}</span>` + ['前', '後'].map((s) => {
        const x = cell(c, s);
        const hon = c === P.code && s === P.side;
        return `<span class="c${hon ? ' on' : ''}">${x ? `${num(Math.round(x.prob * 100))}<small>%</small>` : '—'}</span>`;
      }).join('')).join('') + '</div>' : '';
    const pp = T.grid && T.grid.pace_prob;
    const ppTxt = pp ? ['S', 'M', 'H'].filter((c) => pp[c] != null).map((c) => `${R27_PN[c]} ${Math.round(pp[c] * 100)}%`).join('・') : '';
    const hs = new Map((site.horses || []).map((h) => [String(h.number), h]));
    const fav = P.fav.length ? tile('この形で向く馬', `<div class="hs">${P.fav.map((f) => {
      const h = hs.get(String(f.number)) || {};
      return `<button type="button" class="h1" data-pop="${escapeHtml(String(f.number))}">${umaBox(f.number, h.gate, 'sm')}<span class="t">${escapeHtml(f.name || h.name || '')}</span>`
        + `${f.kick_tier ? `<em>${escapeHtml(f.kick_tier)}</em>` : ''}</button>`;
    }).join('')}</div>`) : '';
    out.push(pop('pace', 'ペース', `${R27_PN[P.code]}・${R27_SN[P.side]} ${num(P.pct)}<small>%</small>`, 'em',
      `<p class="lead">前半の速さ（スロー・平均・ハイ）と、<b>前の馬が残るか・後ろの馬が差すか</b>を組み合わせた6つの形の割合です。いちばん高いのが本命。</p>`
      + (grid ? tile('', grid, ppTxt ? `ペースだけで見ると、${ppTxt}。` : '') : '') + fav));
  }
  if (T.pass) {
    const S = T.pass;
    out.push(pop('pass', `${S.at}m通過`, `約${num(Number(S.all[T.pace.code].sec).toFixed(1))}<small>秒</small>`, 'flat',
      `<p class="lead">先頭が ${S.at}m を通る時間の見込みです。<b>本命のペース（${R27_PN[T.pace.code]}）</b>の値を一覧に出しています。</p>`
      + tile('ペースごと', ['S', 'M', 'H'].map((c) => line(`${R27_PN[c]}${c === T.pace.code ? '（本命）' : ''}`,
        S.all[c] ? `約${num(Number(S.all[c].sec).toFixed(1))}秒` : '—')).join(''), '速いほど前半が厳しく、後ろの馬に向きやすい。')));
  }
  if (T.legs) {
    const L = T.legs;
    out.push(pop('legs', '前と後ろ', escapeHtml(L.word), L.flat ? 'flat' : 'em',
      `<p class="lead">今週この競馬場の${T.surf}で3着以内に入った馬が、<b>最後のコーナーで前にいたか・後ろにいたか</b>の割合です。黒い刻みがいつもの割合。</p>`
      + tile('', r27Queue(L, L.flat))
      + tile('', (L.total ? line('3着以内の馬', `先行 ${num(L.front)}頭・差し ${num(L.rear)}頭`) : '')
        + line('前にいた割合', `${num(Math.round(L.front_pct))}%（いつも ${num(Math.round(L.base_pct != null ? L.base_pct : 62.2))}%）`)
        + line('数えたレース', scope()))));
  }
  if (T.io) {
    const I = T.io;
    out.push(pop('io', '内と外', escapeHtml(I.word), I.flat ? 'flat' : 'em',
      `<p class="lead">今週この競馬場の${T.surf}で、<b>内の枠（1〜4枠）と外の枠（5〜8枠）</b>の馬が3着以内に入った割合です。濃い道ほどよく来ています。</p>`
      + tile('', r27Lanes(I, I.flat))
      + tile('', line('3着以内に入った割合', `内 ${num(Number(I.inner_pct).toFixed(1))}%・外 ${num(Number(I.outer_pct).toFixed(1))}%`) + line('数えたレース', scope()))));
  }
  // 脚質ごとの札（2026-10-19 ユーザー決定・mockup-338 の3「押した時だけ」・137-spec §18）。展開ボードの下の帯と、展開の面の字を押すと開く。
  //   「いつも◯%」の字は帯から外し、ここで「このコース」と「いつも」の2本の帯にする
  const legs = ((site.prediction || {}).display || {}).leg || [];
  legs.forEach((d, i) => {
    const base = d.baseline ? d.baseline.fukusho_rate : null;
    if (!d.grade || base == null || d.fukusho_rate == null) return;
    const g = legAbsGrade(d.fukusho_rate);
    const up = d.grade === 'S' || d.grade === 'A', dn = d.grade === 'C' || d.grade === 'D';
    const word = up ? 'いつもより来ている' : dn ? 'いつもより来ていない' : 'いつもと同じくらい';
    const mx = Math.max(60, Number(d.fukusho_rate), Number(base));
    const cmp = `<div class="cmp"><span>このコース</span><span class="bar"><i style="width:${(d.fukusho_rate / mx * 100).toFixed(1)}%;background:${R27_BD_GC[g] || R27_NAVY}"></i></span><b>${num(d.fukusho_rate)}%</b>`
      + `<span>いつも</span><span class="bar"><i style="width:${(base / mx * 100).toFixed(1)}%;background:#B5B5BB"></i></span><b>${num(base)}%</b></div>`;
    out.push(pop(`leg-${i}`, `${escapeHtml(d.style)}・3着以内に来た割合`, word, up ? 'fast' : dn ? 'slow' : 'flat',
      `<p class="lead">このコースで<b>${escapeHtml(d.style)}</b>の馬が3着以内に来た割合と、全国の${escapeHtml(d.style)}のいつもの割合です。`
      + `字（${g}）は割合の高さ、▲▼はいつもと比べてどうかを表します。</p>` + tile('', cmp)));
  });
  return out.join('');
}

function renderHead26(site) {
  const r = site.race;
  const p = site.prediction || {};
  const num = (v) => `<b class="r27-num">${escapeHtml(String(v))}</b>`;
  const turf = String(r.surface || '').startsWith('芝');
  const buyOn = isBuyRace(r.race_id);
  const buyBtn = `<button type="button" class="brchk r26-buy${buyOn ? ' on' : ''}" data-buyrace`
    + ` aria-pressed="${buyOn ? 'true' : 'false'}"><span class="bx" aria-hidden="true"></span>買いレース</button>`;
  const d = r.date ? new Date(`${r.date}T00:00:00+09:00`) : null;
  const when = d
    ? `${num(`${d.getMonth() + 1}/${d.getDate()}`)}<small>(${'日月火水木金土'[d.getDay()]})</small>`
    : escapeHtml(r.date || '');
  const dot = '<i class="dt"></i>';
  const eye = `<span class="r27-when">${when}${dot}${escapeHtml(r.track || '')} ${num(r.race_number || '')}R`
    + `${r.post_time ? `${dot}${num(r.post_time)} 発走` : ''}</span>`;

  // 条件の4つの欄（コース・馬場・頭数・クラス）。コースが確定できないレースは押せない欄にする
  const baba = (p.baba_detail || {}).going_weather || r.going || '—';
  const bm = String(baba).match(/^(.*?)（(.*)）$/);
  const babaV = bm ? `${escapeHtml(bm[1])}<small>天気 ${escapeHtml(bm[2])}</small>` : escapeHtml(baba);
  const cls = String(r.class || '').normalize('NFKC');
  const crsIn = `<span class="l">コース${site.course_entities ? '<em>›</em>' : ''}</span>`
    + `<span class="v"><span class="r27-sf${turf ? ' tf' : ' dt'}">${escapeHtml(String(r.surface || '').slice(0, 1))}</span>`
    + `${num(r.distance || '—')}<small>m ${escapeHtml(r.direction || '')}</small></span>`;
  const crs = site.course_entities
    ? `<button type="button" class="r27-sc tap" data-pop="course">${crsIn}</button>`
    : `<div class="r27-sc">${crsIn}</div>`;
  const spec = `<div class="r27-spec">${crs}`
    + `<div class="r27-sc"><span class="l">馬場</span><span class="v wr">${babaV}</span></div>`
    + `<div class="r27-sc"><span class="l">頭数</span><span class="v">${num(r.field_size || '—')}<small>頭</small></span></div>`
    + `<div class="r27-sc"><span class="l">クラス</span><span class="v wr cl">${escapeHtml(cls || '—')}`
    + `${r.weight_rule ? `<small>${escapeHtml(r.weight_rule)}</small>` : ''}</span></div></div>`;

  // 荒れ度（横いっぱい）：選ばれた荒れ方とその割合の1行。押すと説明（data-pop="upset"）
  const up = p.upset;
  const upSel = up && Array.isArray(up.classes) ? (up.classes.find((c) => c.selected) || null) : null;
  let upHtml = '';
  if (upSel) {
    const k = R27_UPKEY[up.label_name] || 'naka';
    const bars = [1, 2, 3].map((i) => `<i${i <= R27_UPLV[k] ? ' class="on"' : ''}></i>`).join('');
    // 2026-10-19 ユーザー「大荒れ30%みたいにメインだけだから、メインのみに絞りたい」（137-spec §15）。3つの割合の帯と字は外した。内訳は押すと開く札にある
    upHtml = `<button type="button" class="r27-up one ${k}" data-pop="upset">`
      + `<span class="hd"><span class="l">荒れ度<em>›</em></span><span class="vr"><span class="bars">${bars}</span>`
      + `<span class="nm">${escapeHtml(up.label_name)}</span>${num(upSel.percent)}<small>%</small></span></span></button>`;
  }

  // 100万超え（4〜6%の時だけ升目に出す。6%以上は激アツの帯）。判定は今までと同じ bigpayTier
  //   メンバー（勲章）の欄は 2026-10-19 に外した（ユーザー「ここいらないから消して」）。member_grade はデータに残る
  const bp = p.bigpay && p.bigpay.field_size ? p.bigpay : null;
  const tier = bp ? (bigpayTier(parseFloat(bp.percent)) || 'quiet') : 'off';   // bands が読めないときは升目で出す（今までと同じ）
  const avg = bp ? parseFloat((String(bp.ratio_line || '').match(/全体([\d.]+)%/) || [])[1]) : NaN;
  const hot = tier === 'hot' ? r26HotBanner(bp) : '';
  const row = [];
  if (tier === 'quiet') {
    row.push(`<div class="r27-t"><span class="lf"><span class="l">3連単100万超え</span>`
      + `<span class="sb">${avg ? `平均の${(parseFloat(bp.percent) / avg).toFixed(1)}倍` : escapeHtml(bp.ratio_line || '')}</span></span>`
      + `<span class="vr">${num(bp.percent)}<small>%</small></span></div>`);
  }
  const rowHtml = row.length ? `<div class="r27-row${row.length === 1 ? ' one' : ''}">${row.join('')}</div>` : '';

  // 今日の見立て＋今週の傾向の一覧（2026-10-19 ユーザー決定・mockup-331/332・137-spec §15）。
  //   それまでの「今週の傾向」（内と外の半円・前と後ろの旗と馬）は、押すと開く札（r27TenkaiPopups）の中へ移した
  const wkHtml = r27TenkaiRows(site);

  // 予想を出した時刻は、レース名のすぐ下（2026-10-07 ユーザー「これは上のどこかに入れてほしい」。前はカードの下）
  //   オッズを取った時刻も並べる。発走10〜2分前は1分ごとに変わる（2026-10-10 ユーザー「最新オッズ更新時間も載せて」・139-spec）
  const oddsAt = p.odds_fetched_at ? String(p.odds_fetched_at).split(/[T ]/)[1] : '';
  const oddsAtHtml = oddsAt ? ` ・ オッズ <span class="r27-num r27-oat">${escapeHtml(oddsAt.slice(0, 5))}</span> 更新` : '';
  const pt = p.predicted_at
    ? `<div class="r27-pt">予想 <span class="r27-num">${fmtDateTimeShort(p.predicted_at)}</span>（${escapeHtml(p.odds_basis || '')}基準）${oddsAtHtml}</div>` : '';
  const seg = `<div class="r27-seg" role="tablist"><button type="button" data-view="mark" class="on">印</button>`
    + `${site.shinba ? '' : '<button type="button" data-view="baken">馬券</button>'}</div>`;
  // WIN5の対象なら、レース名の右に一覧と同じ「WIN3」の画像の札、その下に「WIN5のNレース目」（2026-10-13 ユーザー決定・mockup-293 案A）。
  //   何レース目かは race.win5.leg（対象外のレースには無い）。画像が読めないときは alt の「WIN3」が出る
  const w5leg = r.win5 && Number(r.win5.leg);
  const w5 = w5leg >= 1 && w5leg <= 5
    ? `<img class="r27-w5" src="assets/win5-${w5leg}.png" alt="WIN${w5leg}" title="WIN5の${w5leg}レース目" width="188" height="74">`
      + `<span class="r27-w5c">WIN5の${w5leg}レース目</span>` : '';
  return `<section class="r27">${R27_DEFS}
    <div class="r27-card">
      <div class="r27-eye">${eye}${buyBtn}</div>
      <h1 class="r27-ttl">${escapeHtml(r.race_name || '')}${r.grade ? `<span class="r27-gb">${escapeHtml(r.grade)}</span>` : ''}${w5}</h1>
      ${pt}
      ${spec}
      <div class="r26-mit r27-mit">${hot}${upHtml}${rowHtml}${wkHtml}</div>
    </div>
    <div class="r26-mit">${seg}</div>
  </section>`;
}

// 買い目（mockup-235 案C）。win-6・win-5・win-4 を成績表の3行にし、行を押すとその下に今までの案が開く。
// win-5 の段が無い古いレースは null を返し、今までの表示に落とす
function renderBetFold26(site) {
  const has = (g) => !!(g && (g.plans || g.skip));
  // 2026-11-12 ユーザー指示「win-4からwin-6の予想は廃止・win-9の予想がサイトに載るようにして」:
  // win-9 の買い目（bets_rules_w9）があるレースは win-9 の1行だけにする。無いレース（11/13 以前の公開分）は今までどおり
  if (has(site.bets_rules_w9)) return renderBetFoldW9(site);
  const w6 = site.bets_rules_w6;
  const w5 = site.bets_rules_w5;
  const br = site.bets_rules;
  if (!has(w6) && !has(w5)) return null;
  const showResult = site.status === 'final';
  const groups = [];
  const add = (key, name, g, order, headCls, openAll, note) => {
    if (!has(g)) { groups.push({ key, name, body: `<div class="conf">このレースは ${name} の買い目がありません</div>` }); return; }
    if (g.skip) { groups.push({ key, name, body: `<div class="conf">${escapeHtml(g.skip)}</div>` }); return; }
    const keys = order.filter((k) => g.plans[k]);
    const r = renderBetRuleGroup(site, g, keys, headCls, openAll);
    groups.push({ key, name, pts: r.points, ret: r.ret,
      body: (note || '') + r.secs + betRuleSumHtml(site, `${name} ${keys.length}案の合計（重複を除かず）`, r.points, r.ret) });
  };
  // 案はそのレースの荒れ度の1つ（＋100万フラグ）。しっかり見られるよう、win-6 の案は最初から開いておく
  if (has(w6)) add('w6', 'win-6', w6, Object.keys(w6.plans || {}), '', true);
  add('w5', 'win-5', w5, Object.keys((w5 || {}).plans || {}), '', false,
    w5 && w5.backfilled ? '<div class="conf">遡って計算した参考値（当日は出していない）</div>' : '');
  add('w4', 'win-4', br, BETRULE_ORDER, 'w4', false);
  const num = (v) => (v == null ? '—' : v);
  const rows = groups.map((g, i) => `<details class="r26-g"${i === 0 ? ' open' : ''}>
      <summary class="r26-gr"><span class="nm"><i class="k-${g.key}"></i>${g.name}</span>
        <span class="v">${num(g.pts)}</span><span class="v">${g.pts == null ? '—' : r26Yen(g.pts * 100)}</span>
        <span class="v${g.ret ? ' hit' : ''}">${showResult && g.pts != null ? r26Yen(g.ret) : '—'}</span><span class="c" aria-hidden="true">▸</span></summary>
      <div class="r26-gb">${g.body}</div></details>`).join('');
  return `<section class="r26-bf"><div class="r26-bfh"><span>買い目</span><span>点数</span><span>金額</span><span>払戻</span><span></span></div>${rows}</section>`;
}

function renderBetFoldW9(site) {
  const g = site.bets_rules_w9;
  const showResult = site.status === 'final';
  let body;
  let pts = null;
  let ret = 0;
  if (g.skip) {
    body = `<div class="conf">${escapeHtml(g.skip)}</div>`;
  } else {
    const keys = Object.keys(g.plans || {});
    const r = renderBetRuleGroup(site, g, keys, '', true);
    pts = r.points;
    ret = r.ret;
    body = r.secs + betRuleSumHtml(site, 'win-9 の合計', r.points, r.ret);
  }
  const yen = pts == null ? '—' : r26Yen(pts * 100);
  return `<section class="r26-bf"><div class="r26-bfh"><span>買い目</span><span>点数</span><span>金額</span><span>払戻</span><span></span></div>`
    + `<details class="r26-g" open><summary class="r26-gr"><span class="nm"><i class="k-w9"></i>win-9</span>`
    + `<span class="v">${pts == null ? '—' : pts}</span><span class="v">${yen}</span>`
    + `<span class="v${ret ? ' hit' : ''}">${showResult && pts != null ? r26Yen(ret) : '—'}</span><span class="c" aria-hidden="true">▸</span></summary>`
    + `<div class="r26-gb">${body}</div></details></section>`;
}

// ===== 回顧を自分の印の基準にする（mockup-363〜374・2026-10-29 ユーザー決定） =====
// 自分の印（localStorage の mymark:{race_id}）で答え合わせをする。この端末に印が無いレースは
// AIの印で代わりに出す（断りの一言は出さない。列の見出しが「AI」になる）。
// ランクは出馬表のランクのページと同じ値（yoso.js の YosoRanks）。yoso.js は race.js より後に読み終えるので、
// 'ans:ranks' が届いたら着順・読みのずれ・振り返りのランクを描き直す。
const K2_COLS = [['馬の力', '力'], ['条件', '条件'], ['状態', '調教'], ['人と血統', '人・血'], ['コースの傾向', 'コース']];
const K2_CARDS = {
  馬の力: ['直近5走', '前走', '2走前', '3走前', '4走前', '5走前'],
  条件: ['コース', '場', '距離', '回り', '馬場', '内外', '頭数', '流れ'],
  状態: ['調教'],
  人と血統: ['騎手', '種牡馬', '調教師', '母父'],
  コースの傾向: ['枠', '脚質', '前走コース'],
};
const K2_BUY = new Set(['◎', '○', '▲', '△', '☆', '✓']);
const K2_TOP = new Set(['◎', '○', '▲']);
const K2_ORDER = ['◎', '○', '▲', '△', '☆', '✓', '消'];
// 読みのずれで「高かった・低かった札」を並べる順。着順の差に強く出た順（3着以内の馬の平均−4着以下の平均）。
// data/mymark_grades.json の effect（keiba_mymark_grades.py が夜に全レースで出し直す）が読めたらその値で並べ、
// 読めないときはこの並び（2026-10-29 時点の680レースの値の順・札22枚だけ）を使う
const K2_EFFECT_FALLBACK = ['前走', '距離', '流れ', '馬場', '場', '騎手', '頭数', '回り', 'コース', '直近5走', '調教',
  '内外', '2走前', '3走前', '4走前', '調教師', '前走コース', '5走前', '母父', '種牡馬', '枠', '脚質'];
let K2_EFFECT = null;

function k2Marks(site) {
  const live = new Set(site.horses.filter((h) => !h.scratched).map((h) => String(h.number)));
  const id = new URLSearchParams(location.search).get('id');
  let mine = {};
  try { mine = JSON.parse(localStorage.getItem(`mymark:${id}`)) || {}; } catch (e) { mine = {}; }
  const m = {};
  Object.entries(mine).forEach(([n, mk]) => { if (live.has(String(n)) && MM_CLS[mk]) m[n] = mk; });
  if (Object.keys(m).length) return { ai: false, m };
  const a = {};
  site.horses.forEach((h) => { if (!h.scratched && h.ability_mark) a[h.number] = h.ability_mark; });
  return { ai: true, m: a };
}
function k2Mk(mk, cls = '') {
  return mk ? `<i class="k2-mk ${MM_CLS[mk] || ''} ${cls}">${mk}</i>` : '';
}
function k2G(g, attrs = '') {
  if (!g || g === '初') return `<i class="k2-g none"${attrs}>${g === '初' ? '初' : '—'}</i>`;
  return `<i class="k2-g g${g}"${attrs}>${g}</i>`;
}
function k2Tags(r, keys) {
  return keys.map((k) => `<span class="k2-tg">${escapeHtml(k)}${k2G(r[`c:${k}`] || r[`g:${k}`])}</span>`).join('');
}
// 1頭の札を、着順の差に強く出た順に、want（'SA' か 'CD'）のランクだけ3枚
function k2Picks(r, want) {
  const order = K2_EFFECT || K2_EFFECT_FALLBACK;
  return order.filter((k) => !K2_COLS.some(([g]) => g === k))
    .filter((k) => { const g = r[`c:${k}`]; return g && want.includes(g); }).slice(0, 3);
}

// 着順の表。着・馬番・自分（AI）・馬名・ランク5列のあとに、今までの列（性齢〜厩舎）を横に続ける
function k2ChakuHtml(site, K, R) {
  const runners = site.horses.filter((h) => !h.scratched && (h.finish != null || h.finish_text))
    .sort((a, b) => (a.finish ?? 999) - (b.finish ?? 999) || a.number - b.number);
  if (!runners.length) return '';
  const l3 = runners.map((h) => h.last_3f).filter((v) => typeof v === 'number');
  const ctx = { l3Top: [...new Set(l3)].sort((a, b) => a - b).slice(0, 3) };
  const winner = runners.find((h) => h.finish === 1);
  ctx.winSec = winner ? timeToSec(winner.finish_time) : null;
  const rest = FO_COLS.filter((c) => !['着', '馬番', '印', '馬名'].includes(c.label) && (!c.has || runners.some((h) => c.has(h, ctx))));
  const head = `<th>着</th><th>馬番</th><th>${K.ai ? 'AI' : '自分'}</th><th>馬名</th>`
    + (R ? K2_COLS.map(([, l]) => `<th class="k2-gh">${l}</th>`).join('') : '')
    + rest.map((c) => `<th>${c.label}</th>`).join('');
  const tr = (h) => {
    const mk = K.m[h.number];
    const f = h.finish;
    const cls = f && f <= 3 ? (mk === '消' ? 'k2-ng' : (mk ? 'k2-ok' : '')) : '';
    const r = (R && R[h.number]) || {};
    const ranks = R ? K2_COLS.map(([g]) => `<td class="k2-gc">${k2G(r[`g:${g}`], ` data-k2g="${g}" data-k2n="${h.number}" role="button" tabindex="0"`)}</td>`).join('') : '';
    const cells = rest.map((c) => `<td class="${`${c.cls || ''}${c.cellCls ? c.cellCls(h, ctx) : ''}`.trim()}">${c.cell(h, ctx)}</td>`).join('');
    return `<tr class="${cls}${f === 1 ? ' fo-win' : ''}" data-k2row="${h.number}"><td class="fo-c1 num">${f != null ? f : escapeHtml(h.finish_text || '—')}</td>`
      + `<td class="fo-c2 num">${umaBox(h.number, h.gate, 'sm')}</td><td class="fo-mk">${k2Mk(mk)}</td>`
      + `<td class="fo-nm${mk === '消' && f && f <= 3 ? ' k2-ngnm' : ''}">${escapeHtml(h.name)}</td>${ranks}${cells}</tr>`;
  };
  const top = runners.slice(0, FO_TOP_N);
  const more = runners.slice(FO_TOP_N);
  const moreMk = more.filter((h) => K.m[h.number]).map((h) => `${K.m[h.number]}${h.finish ?? '—'}着`).join('　');
  const legend = R ? `<div class="k2-legend">ランク ${['S', 'A', 'B', 'C', 'D'].map((g) => k2G(g)).join('')}<span>濃い緑が強い・濃い赤が弱い。ランクを押すと中の札が開く</span></div>` : '';
  return `<div class="fo-scroll"><table class="fo k2-fo"><thead><tr>${head}</tr></thead><tbody>${top.map(tr).join('')}</tbody></table></div>${legend}
    ${more.length ? `<details class="fold fo-more"><summary><span class="tri"></span>${FO_TOP_N + 1}着以下も見る（${more.length}頭）${moreMk ? `<span class="k2-fm">${K.ai ? 'AI' : '印'} ${moreMk}</span>` : ''}</summary>
      <div class="fold-body"><div class="fo-scroll"><table class="fo k2-fo"><thead><tr>${head}</tr></thead><tbody>${more.map(tr).join('')}</tbody></table></div></div></details>` : ''}`;
}
function k2ChakuSum(site, K) {
  const live = site.horses.filter((h) => !h.scratched && h.finish);
  const buy = live.filter((h) => K2_BUY.has(K.m[h.number]));
  const kill = live.filter((h) => K.m[h.number] === '消' && h.finish <= 3).sort((a, b) => a.finish - b.finish);
  const n3 = buy.filter((h) => h.finish <= 3).length;
  if (!buy.length && !kill.length) return '';
  return `${K.ai ? 'AIの印 ' : ''}3着以内 <b class="${n3 ? 'hit' : ''}">${n3}</b>/${buy.length}頭${kill.length ? `・<b class="ng">消が${kill[0].finish}着</b>` : ''}`;
}

// 読みのずれ：低く見ていたのに来た馬（消・印なしで3着以内）／高く見ていたのに負けた馬（◎○▲で6着以下）
function k2ZureList(site, K) {
  const live = site.horses.filter((h) => !h.scratched && h.finish);
  const up = live.filter((h) => h.finish <= 3 && (!K.m[h.number] || K.m[h.number] === '消')).sort((a, b) => a.finish - b.finish);
  const down = live.filter((h) => K2_TOP.has(K.m[h.number]) && h.finish >= 6).sort((a, b) => a.finish - b.finish);
  return { up, down };
}
function k2ZureHtml(site, K, R) {
  const { up, down } = k2ZureList(site, K);
  if (!up.length && !down.length) return '<div class="k2-none">低く見て来た馬も、高く見て負けた馬もいません</div>';
  const li = (h, want, word) => {
    const r = (R && R[h.number]) || {};
    const picks = R ? k2Picks(r, want) : [];
    const mk = K.m[h.number];
    return `<li><div class="k2-lr">${k2Mk(mk) || '<i class="k2-mk none">—</i>'}${umaBox(h.number, h.gate, 'sm')}<span class="nm">${escapeHtml(h.name)}</span>
      <span class="ls">${mk || '印なし'} → <b>${h.finish}着</b></span></div>
      ${picks.length ? `<div class="k2-cw">${word}</div><div class="k2-tgs">${k2Tags(r, picks)}</div>` : ''}</li>`;
  };
  return (up.length ? `<div class="k2-blk up"><div class="bh">低く見ていたのに来た馬</div><ul>${up.map((h) => li(h, 'SA', '高かったランク')).join('')}</ul></div>` : '')
    + (down.length ? `<div class="k2-blk down"><div class="bh">高く見ていたのに負けた馬</div><ul>${down.map((h) => li(h, 'CD', '低かったランク')).join('')}</ul></div>` : '')
    + (R ? '<div class="rv-fnote">ランクの並びは、全レースで着順の差に強く出た順です</div>' : '');
}

// どんなレース：「〜と読んでいた」（AIの展開の読み）を消し、自分の印の馬の位置取りを足す
function k2Donna(els, site, K) {
  els.forEach((el) => {
    if (!el.querySelectorAll) return;
    el.querySelectorAll('.rv-fact').forEach((f) => {
      f.classList.remove('bad');
      const s = f.querySelector('.rv-fs');
      if (s && /読んでいた|読みと一致/.test(s.textContent)) s.textContent = '';
    });
  });
  const SW = { 逃: '逃げ', 先: '先行', 差: '差し', 追: '追込' };
  const last = (h) => { const p = String(h.passing || '').split('-').map(Number).filter((x) => x > 0); return p.length ? p[p.length - 1] : null; };
  const hs = site.horses.filter((h) => !h.scratched && h.finish && K2_BUY.has(K.m[h.number]) && last(h) != null)
    .sort((a, b) => last(a) - last(b));
  if (!hs.length) return null;
  const field = site.horses.filter((h) => !h.scratched && h.finish).length;
  const front = hs.filter((h) => h.running_style === '逃' || h.running_style === '先').length;
  const back = hs.filter((h) => h.running_style === '差' || h.running_style === '追').length;
  const rt = ((site.review.race || {}).race_type || {}).act_label;
  const zone = (p) => (p <= field / 3 ? '前' : p <= (field * 2) / 3 ? '中' : '後ろ');
  const div = document.createElement('div');
  div.className = 'k2-pos';
  div.innerHTML = `<div class="mh">${K.ai ? 'AIの印' : '自分の印'}の馬は<b>前に${front}頭・後ろに${back}頭</b>。${rt ? `レースは「${escapeHtml(rt)}」` : ''}</div>`
    + hs.map((h) => `<div class="pr${h.finish <= 3 ? ' ok' : ''}">${k2Mk(K.m[h.number])}${umaBox(h.number, h.gate, 'sm')}<span class="nm">${escapeHtml(h.name)}</span>`
      + `<span class="ps">${SW[h.running_style] || ''}・4角${last(h)}番手（${zone(last(h))}）</span><b class="pf">${h.finish}着</b></div>`).join('')
    + '<div class="rv-fnote">緑＝3着以内。4角の番手は通過順から</div>';
  return div;
}

// 自分とAIの印（一番下の小さい1枚）：どちらかが印を付けた馬を着順の順に。地雷・穴の結果も添える
function k2AiHtml(site, K) {
  const AIC = { '◎': 'm1', '○': 'm2', '▲': 'm3', '△': 'm4' };
  const rows = site.horses.filter((h) => !h.scratched && h.finish && (h.ability_mark || (!K.ai && K.m[h.number])))
    .sort((a, b) => a.finish - b.finish).map((h) => {
      const me = K.ai ? null : K.m[h.number];
      return `<tr class="${h.finish <= 3 ? 'k2-ok' : ''}"><td class="fo-c1 num">${h.finish}</td><td>${umaBox(h.number, h.gate, 'sm')}</td>`
        + `<td class="fo-nm">${escapeHtml(h.name)}</td><td>${me ? k2Mk(me) : '—'}</td>`
        + `<td>${h.ability_mark ? `<i class="k2-mk ${AIC[h.ability_mark] || ''}">${h.ability_mark}</i>` : '—'}</td></tr>`;
    }).join('');
  const v = site.verification || {};
  const byN = Object.fromEntries(site.horses.map((h) => [h.number, h]));
  const ex = (word, res, okWord) => Object.keys(res || {}).sort((a, b) => a - b).map((n) => {
    const x = res[n]; const h = byN[n] || {};
    return `<span class="k2-ex${x.ok ? ' ok' : ''}" title="${okWord}">${word}${umaBox(Number(n), h.gate, 'sm')}${x.finish != null ? `${x.finish}着` : '—'}</span>`;
  }).join('');
  const exs = ex('地雷', v.landmine_result, '地雷は4着以下なら読みどおり') + ex('穴', v.ana_result, '穴は3着以内なら読みどおり');
  return `<div class="fo-scroll"><table class="fo k2-ai"><thead><tr><th>着</th><th>馬番</th><th>馬名</th><th>自分</th><th>AI</th></tr></thead><tbody>${rows}</tbody></table></div>`
    + (exs ? `<div class="k2-exs">${exs}</div>` : '')
    + '<div class="rv-fnote">どちらかが印を付けた馬だけ（着順の順）。地雷は4着以下、穴は3着以内なら緑</div>';
}
function k2AiSum(site, K) {
  const live = site.horses.filter((h) => !h.scratched && h.finish);
  const ai3 = live.filter((h) => h.ability_mark && h.finish <= 3).length;
  if (K.ai) return `AI <b>${ai3}</b>頭`;
  const me3 = live.filter((h) => K2_BUY.has(K.m[h.number]) && h.finish <= 3).length;
  return `自分 <b>${me3}</b>・AI <b>${ai3}</b>`;
}

// 振り返り（気になった馬）：選ぶ馬は今のまま。自分の印と5つのランクを添える
function k2Furi(els, site, K, R) {
  const notes = (site.review.horses || []);
  const ncs = [];
  els.forEach((el) => { if (el.classList && el.classList.contains('rv-nc')) ncs.push(el); });
  ncs.forEach((nc, i) => {
    const c = notes[i];
    if (!c) return;
    const nh = nc.querySelector('.rv-nh');
    if (nh && !nh.querySelector('.k2-mk')) nh.insertAdjacentHTML('afterbegin', k2Mk(K.m[c.number]) || '<i class="k2-mk none">—</i>');
    const old = nc.querySelector('.k2-tgs');
    if (old) old.remove();
    const r = R && R[c.number];
    if (r) nc.insertAdjacentHTML('beforeend', `<div class="k2-tgs">${K2_COLS.map(([g, l]) => `<span class="k2-tg">${l}${k2G(r[`g:${g}`])}</span>`).join('')}</div>`);
  });
}

// 回顧（mockup-239 案B）。今までの描き方で組んだ部品を7枚のカードに振り分け、上にレースを再生を置く。
// 回顧データ（site.review）の無い古いレースと結果前のレースは今までのまま
let r26LaneFn = null;
function setupKaiko26(site) {
  if (site.status !== 'final' || !site.review) return;
  const pane = document.querySelector('#race-content #pane-kaiko');
  if (!pane) return;
  // 2026-10-29（mockup-374）: 自分の印の基準に組み替えた。「印と買い目」（AIの印）は「読みのずれ」に替え、
  // AIの印は一番下の「自分とAIの印」にまとめる。振り分けは今までの mark を使い、あとで中身を差し替える
  const SECS = [['chaku', '着順'], ['zure', '読みのずれ'], ['donna', 'どんなレース'], ['lap', 'ラップ'], ['corner', '通過順'], ['pay', '払戻'], ['furi', '振り返り'], ['ai', '自分とAIの印']];
  const parts = Object.fromEntries([...SECS.map(([k]) => [k, []]), ['mark', []]]);
  let cur = 'chaku';
  // 見出し（eyebrow）はカードの見出しが代わりをするので捨てる（「気になった馬」だけ中に残す）
  [...pane.children].forEach((el) => {
    const t = (el.textContent || '').trim();
    let keep = true;
    if (el.classList.contains('secthead')) keep = false;
    else if (el.classList.contains('eyebrow')) {
      if (/^着順/.test(t)) { cur = 'chaku'; keep = false; }
      else if (/どんなレース/.test(t)) { cur = 'donna'; keep = false; }
      else if (/印と買い目/.test(t)) { cur = 'mark'; keep = false; }
      else cur = 'furi';
    } else if (el.classList.contains('rv-lap')) cur = 'lap';
    else if (el.classList.contains('rv-corner')) cur = 'corner';
    else if (el.matches('table.rv-pay')) cur = 'pay';
    else if (el.classList.contains('rv-blk') && cur !== 'furi') cur = 'furi';
    if (keep) parts[cur].push(el);
  });
  const res = site.result || {};
  const pay = res.payouts || {};
  const top = (res.top3 || [])[0];
  const HS = site.horses.filter((h) => !h.scratched);
  const HB = Object.fromEntries(HS.map((h) => [h.number, h]));
  const K = k2Marks(site);
  const ranksNow = () => (window.YosoRanks ? window.YosoRanks.grades() : null);
  let R = ranksNow();
  const mkDiv = (cls, html) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; };
  // 着順：今までの表（renderFinishOrder）を、自分の印とランクの表に替える（今までの列は右へ続ける）
  parts.chaku = [mkDiv('k2-chaku', k2ChakuHtml(site, K, R))];
  parts.zure = [mkDiv('k2-zure', k2ZureHtml(site, K, R))];
  const pos = k2Donna(parts.donna, site, K);
  if (pos) parts.donna.push(pos);
  // 「低く見ていたのに上位に来た馬／高く買っていたのに負けた馬」（AIの評価順）は読みのずれに替わったので外す
  parts.furi = parts.furi.filter((e) => !(e.classList && e.classList.contains('rv-blk')));
  k2Furi(parts.furi, site, K, R);
  // AIの買い目の行（rv-betline）はAIの1枚へ移す。AIの印のバッジ・カード・地雷・穴は表と札に置き換える
  const betline = parts.mark.find((e) => e.classList && e.classList.contains('rv-betline'));
  parts.ai = [mkDiv('k2-aic', k2AiHtml(site, K)), ...(betline ? [betline] : [])];
  const txt = (k, sel) => { const e = parts[k].find((n) => n.matches && n.matches(sel)); return e ? e.textContent.trim().replace(/\s+/g, ' ') : ''; };
  const summary = (k) => {
    if (k === 'chaku') return k2ChakuSum(site, K) || (top ? `1着 <b>${top.number}</b> ${escapeHtml(top.name)}（${top.popularity}番人気）` : '');
    if (k === 'donna') return escapeHtml(txt('donna', '.rv-lead'));
    if (k === 'lap') return escapeHtml(txt('lap', '.rv-note').replace(/（.*$/, ''));
    if (k === 'corner') { const w = top && HB[top.number]; return w && w.passing ? `勝ち馬 <b>${escapeHtml(w.passing)}</b>` : ''; }
    if (k === 'zure') { const z = k2ZureList(site, K); const n = z.up.length + z.down.length; return n ? `<b class="ng">${n}</b>頭` : 'なし'; }
    if (k === 'ai') return k2AiSum(site, K);
    if (k === 'pay') return pay.sanrentan ? `3連単 <b>${r26Yen([].concat(pay.sanrentan)[0].payout)}</b>円` : '';
    if (k === 'furi') { const n = parts.furi.filter((e) => e.classList && e.classList.contains('rv-nc')).length; return n ? `気になった馬 <b>${n}</b>頭` : ''; }
    return '';
  };

  // レースを再生：1角→4角は回顧の通過順（review.race.corners の元の文字列）、ゴールは着順
  const parseCorner = (str) => {
    const out = []; let i = 0; let gap = false;
    while (i < str.length) {
      const c = str[i];
      if (c === '(') { const j = str.indexOf(')', i); out.push({ ns: str.slice(i + 1, j).replace(/\*/g, '').split(',').map(Number), gap }); gap = false; i = j + 1; continue; }
      if (c === '-') { gap = true; i += 1; continue; }
      if (/\d/.test(c)) { let j = i; while (j < str.length && /\d/.test(str[j])) j += 1; out.push({ ns: [Number(str.slice(i, j))], gap }); gap = false; i = j; continue; }
      i += 1;
    }
    return out;
  };
  const corners = (site.review.race || {}).corners || {};
  const CPS = [['1c', '1角'], ['2c', '2角'], ['3c', '3角'], ['4c', '4角']].filter(([k]) => corners[k])
    .map(([k, l]) => ({ l, groups: parseCorner(corners[k]) }))
    .concat([{ l: 'ゴール', groups: HS.filter((h) => h.finish).sort((a, b) => a.finish - b.finish).map((h) => ({ ns: [h.number], gap: false })) }]);
  // 金の枠は自分の印（無ければAIの印）の馬、点線は消、印のない馬は薄く（mockup-368 案B）
  const anyMk = Object.keys(K.m).length > 0;
  const rcls = (h) => { const m = K.m[h.number]; return !anyMk ? '' : !m ? ' dim' : m === '消' ? ' kill' : ' me'; };
  let cp = CPS.length - 1;
  let playing = null;
  const stage = CPS.length > 1 ? `<section class="r26-rp">
      <div class="r26-rp-top"><b>レースを再生</b><span>1角からゴールまで、並びがどう変わったか（左が先頭）</span></div>
      <div class="r26-lane${site.race.surface === '芝' ? '' : ' dirt'}"><div class="rail"></div><span class="dir">← 進む向き</span>
        ${HS.filter((h) => h.finish).map((h) => `<div class="r26-h${rcls(h)}" data-rh="${h.number}">${K.m[h.number] ? `<em class="k2">${k2Mk(K.m[h.number])}</em>` : ''}${umaBox(h.number, h.gate, 'sm')}</div>`).join('')}</div>
      <div class="r26-cps">${CPS.map((c, i) => `<button type="button" data-rcp="${i}" class="${cp === i ? 'on' : ''}">${c.l}</button>`).join('')}</div>
      <div class="r26-play"><button type="button" data-rplay>▶ 1角から再生</button><span>${anyMk ? `金の枠は${K.ai ? 'AIの印' : '自分の印'}・点線は消` : ''}</span></div>
    </section>` : '';

  pane.innerHTML = stage + SECS.filter(([k]) => parts[k].length).map(([k, t]) => `<section class="r26-kc" data-kc="${k}">
      <div class="r26-kch"><span class="t">${t}</span><span class="s">${summary(k)}</span></div><div class="r26-kcb"></div></section>`).join('');
  pane.querySelectorAll('.r26-kc').forEach((c) => { const b = c.querySelector('.r26-kcb'); parts[c.dataset.kc].forEach((n) => b.appendChild(n)); });

  const lane = pane.querySelector('.r26-lane');
  const place = () => {
    if (!lane || !lane.clientWidth) return;   // 回顧タブが隠れている間は幅が0なので、開いた時にもう一度呼ぶ
    const c = CPS[cp];
    const W = lane.clientWidth - 16;
    const gs = c.groups.length + c.groups.filter((g) => g.gap).length;
    const step = Math.min(24, W / Math.max(gs, 1));
    let x = 8;
    c.groups.forEach((g) => {
      if (g.gap) x += step;
      g.ns.forEach((n, k) => { const el = lane.querySelector(`[data-rh="${n}"]`); if (el) el.style.transform = `translate(${x}px, ${26 + k * 24}px)`; });
      x += step;
    });
    pane.querySelectorAll('[data-rcp]').forEach((b) => b.classList.toggle('on', +b.dataset.rcp === cp));
  };
  const stop = () => { clearInterval(playing); playing = null; const b = pane.querySelector('[data-rplay]'); if (b) b.textContent = '▶ 1角から再生'; };
  // ランクを押すと、その行の下に分類の中の札が開く。同じランクをもう一度押すと閉じる
  const k2Open = (el) => {
    const tr = el.closest('tr');
    const key = `${el.dataset.k2n}|${el.dataset.k2g}`;
    const was = pane.querySelector(`tr.k2-dt[data-k="${key}"]`);
    pane.querySelectorAll('tr.k2-dt').forEach((x) => x.remove());
    pane.querySelectorAll('.k2-g.on').forEach((x) => x.classList.remove('on'));
    if (was || !tr) return;
    const r = (R && R[el.dataset.k2n]) || {};
    const g = el.dataset.k2g;
    tr.insertAdjacentHTML('afterend', `<tr class="k2-dt" data-k="${key}"><td colspan="${tr.children.length}"><div class="k2-dbox">`
      + `<div class="k2-dh">${escapeHtml(g)}${k2G(r[`g:${g}`])}<span class="x">閉じる ×</span></div><div class="k2-tgs">${k2Tags(r, K2_CARDS[g] || [])}</div></div></td></tr>`);
    el.classList.add('on');
  };
  const redraw = () => {
    R = ranksNow();
    if (!R) return;
    const c = pane.querySelector('.k2-chaku');
    if (c) c.innerHTML = k2ChakuHtml(site, K, R);
    const z = pane.querySelector('.k2-zure');
    if (z) z.innerHTML = k2ZureHtml(site, K, R);
    k2Furi([...pane.querySelectorAll('.rv-nc')], site, K, R);
    if (typeof setupFinishOrder === 'function') setupFinishOrder();
  };
  if (!R) document.addEventListener('ans:ranks', redraw, { once: true });
  if (!K2_EFFECT) {
    // getData は毎回取り直す（no-store）ので使わない。並びは夜に1回しか変わらないので、ふつうの読み込み（ブラウザの控え）でよい
    fetch('data/mymark_grades.json').then((res) => res.json()).then((d) => {
      const e = (d && d.effect) || {};
      const order = Object.keys(e).filter((k) => e[k] && e[k].n).sort((a, b) => (e[b].top - e[b].oth) - (e[a].top - e[a].oth));
      if (order.length) { K2_EFFECT = order; redraw(); }
    }).catch(() => { /* 読めなければ K2_EFFECT_FALLBACK の並びのまま */ });
  }
  pane.addEventListener('keydown', (e) => {
    const g = e.target.closest && e.target.closest('[data-k2g]');
    if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); k2Open(g); }
  });
  pane.addEventListener('click', (e) => {
    const g = e.target.closest('[data-k2g]');
    if (g) { k2Open(g); return; }
    if (e.target.closest('.k2-dt .x')) { pane.querySelectorAll('tr.k2-dt').forEach((x) => x.remove()); pane.querySelectorAll('.k2-g.on').forEach((x) => x.classList.remove('on')); return; }
    const b = e.target.closest('[data-rcp]');
    if (b) { stop(); cp = +b.dataset.rcp; place(); return; }
    if (e.target.closest('[data-rplay]')) {
      if (playing) { stop(); return; }
      cp = 0; place();
      pane.querySelector('[data-rplay]').textContent = '止める';
      playing = setInterval(() => { if (cp >= CPS.length - 1) { stop(); return; } cp += 1; place(); }, 1100);
    }
  });
  window.addEventListener('resize', place);
  r26LaneFn = place;
}

function buildRace20Html(site, oddsAll) {
  const banner = site.status === 'cancelled' ? '<div class="alert">このレースは中止になりました</div>' : '';
  // 結果が出ているレースだけ「回顧」に赤ドットを出す（renderVerification20 と同じ判定）
  const settled = site.status === 'final';
  // 109-spec §2.2: course_entities（course_idが確定できたレースの人物・血統ぶん）が
  // 無いレースはコースタブ自体を配列から落とす（推測でコースJSONを引かない）
  const tabs = RACE20_TABS
    // 新馬は買い目を出さない（買い目モデル bet-1 は新馬を1レースも学習していない）。
    // 空のタブを残すと「押したのに何も無い」になるので、タブごと落とす
    .filter((t) => t.key !== 'kaime' || !site.shinba);
  // 2026-09-29 ユーザー決定（mockup-230）: タブは画面の一番下に固定し、アイコン＋文字にした
  const bar = tabs.map((t) => `<button type="button" class="t20" role="tab"`
    + ` data-tab="${t.key}" aria-controls="pane-${t.key}" aria-selected="false">`
    + `${R26_ICON[t.key] || ''}<span class="tl">${!settled && t.labelPre ? t.labelPre : t.label}</span>`
    + `${t.key === 'kaiko' && settled ? '<span class="dot" aria-hidden="true"></span>' : ''}`
    + `</button>`).join('');
  const pane = (key, body) => `<div class="tabpane" id="pane-${key}" data-pane="${key}"`
    + ` role="tabpanel">${body}</div>`;
  return `
    <div class="race20 r26">
      ${renderHead26(site)}
      ${banner}
      ${renderShinbaNote20(site)}
      <div class="tabbar" role="tablist">${bar}</div>
      ${pane('shutuba', renderShutuba20(site))}
      ${/* 2026-09-09 ユーザー決定: 買い目シミュレーター（質問で決める）は買い目タブから外す。
            renderOddsMasterSection は古い版のページ（race20 でない方）で使い続けるので残す */''}
      ${pane('kaime', renderBetRules(site))}
      ${pane('kaiko', renderVerification20(site))}
      ${renderPopups20(site)}
    </div>
  `;
}

// 脚質マップ: leg_bias の4行（逃げ/先行/差し/追込）に、その脚質の出走馬を馬番ボックスで並べる。
// 行頭はコース別の実績（勝率・複勝率・走数）と有利不利の判定、行末は頭数。
const PACE_STYLE_KEY = { '逃げ': '逃', '先行': '先', '差し': '差', '追込': '追' };
// 判定は5段階。内外バイアスの帯と同じ発散スケール（緑=有利 / 灰=標準 / 赤=不利）を共有する。
// 色だけに意味を持たせないよう、判定の文字ラベルは必ず併記する。
const PACE_JUDG_CLASS = {
  '有利': 'j-p2', 'やや有利': 'j-p1', 'フラット': 'j-z0', '標準': 'j-z0', 'データ少': 'j-z0',
  'やや不利': 'j-m1', '不利': 'j-m2', '強く不利': 'j-m2',
};

// 脚質傾向の表で数値セルを塗る濃淡（C案）。同じ列の4脚質を比べた順位で決める。
// 行数が4とは限らない（データのある脚質だけ並ぶ）ので、行数に応じて段階を割り当てる。
function heatScale(n) {
  if (n <= 1) return ['h0'];
  if (n === 2) return ['h2', 'hm2'];
  if (n === 3) return ['h2', 'h0', 'hm2'];
  if (n === 4) return ['h2', 'h1', 'hm1', 'hm2'];
  return ['h2', 'h1', ...Array(n - 4).fill('h0'), 'hm1', 'hm2'];
}

// 同値は同じ濃さになる（indexOf が先頭の順位を返すため）
function heatClass(values, v) {
  if (v == null || !values.length) return 'h0';
  const scale = heatScale(values.length);
  const desc = [...values].sort((a, b) => b - a);
  return scale[desc.indexOf(v)] || 'h0';
}

function paceRate(s) {
  const n = parseFloat(String(s).replace('%', ''));
  return Number.isNaN(n) ? null : n;
}

// 2026-08-27: 馬番を押すと馬名ポップアップ（#pop-N）が開くようにした。
// それまでは名前が出るだけの札で、脚質マップから中身を見る手が無かった。
// span → button に変えただけで、見た目は変えていない（.pz の指定をそのまま当てる）。
function paceHorsePiece(h, isMainNige) {
  const cls = `pz${h.bet_mark === '地雷' ? ' jirai' : ''}${isMainNige ? ' nige' : ''}`;
  return `<button type="button" class="${cls}" data-pop="${h.number}" title="${escapeHtml(h.name)}">`
    + `${umaBox(h.number, h.gate, 'sm')}`
    + `<span class="mk ${markNameClass(h.ability_mark)}">${h.ability_mark || ''}</span></button>`;
}

function renderPaceMap20(site) {
  const p = site.prediction;
  const runners = site.horses.filter((h) => !h.scratched);
  // 主逃げは "18レーゼドラマ" のような文字列。先頭の数字を馬番として取り出す
  const mainNige = new Set((p.front_pressure?.main_nige || [])
    .map((s) => Number(String(s).match(/^\d+/)))
    .filter((n) => !Number.isNaN(n)));

  const used = new Set();
  const lanes = p.leg_bias.map((lb) => {
    const key = PACE_STYLE_KEY[lb.style];
    const hs = runners.filter((h) => h.running_style === key);
    hs.forEach((h) => used.add(h.number));
    const j = PACE_JUDG_CLASS[lb.judgment] || '';
    const body = hs.length
      ? hs.map((h) => paceHorsePiece(h, mainNige.has(h.number))).join('')
      : '<span class="none">該当なし</span>';
    return `
      <div class="lane ${j}">
        <div class="lb">
          <div class="nm">${escapeHtml(lb.style)}</div>
          <div class="rt">複勝 ${escapeHtml(lb.fukusho_rate)}</div>
          <span class="jw">${escapeHtml(lb.judgment)}</span>
        </div>
        <div class="horses">${body}</div>
        <div class="num">${hs.length}頭</div>
      </div>
    `;
  }).join('');

  // 脚質データのない馬（running_style が null など）は取りこぼさず最終行にまとめる
  const rest = runners.filter((h) => !used.has(h.number));
  const restLane = rest.length ? `
    <div class="lane">
      <div class="lb"><div class="nm">不明</div><div class="rt">脚質データなし</div></div>
      <div class="horses">${rest.map((h) => paceHorsePiece(h, mainNige.has(h.number))).join('')}</div>
      <div class="num">${rest.length}頭</div>
    </div>
  ` : '';

  return `
    <div class="subh">脚質マップ</div>
    <div class="pacemap">${lanes}${restLane}</div>
    <div class="pmlegend">枠線は
      <span class="sw nige"></span>主逃げ候補 /
      <span class="sw jirai"></span>地雷</div>
  `;
}

// ── 展開シナリオ6マス化（93-pace-scenario-6cell-spec.md §6-0-1・案22採用） ──
//
// 【実装上の注意（仕様どおりに厳密再現できていない点）】93-spec §6-0は「並び順=本番の
// scenario_fit_score（末脚+ペース微傾斜）をそのまま呼ぶ」としているが、その計算に要る
// pace_role・kick_score は s2.json 止まりで analysis.json / 公開JSONまで運ばれておらず
// （§7の触るファイル一覧に keiba_publish.py が無いため本タスクでは配線していない）、
// フロント側では参照できない。そのため「脚質（running_style）でマスに振り分け、
// マス内は 印(◎○▲△) → 推定勝率 → 馬番 の順で並べる」で代替している。
// site.horses[].running_style は単一文字コード（逃/先/差/追。keiba_publish.py の
// normalize_running_style 出力・既存の PACE_STYLE_KEY と同じ表記）。フルラベルではない。
const SCENARIO_STYLE_FULL = { '逃': '逃げ', '先': '先行', '差': '差し', '追': '追込' };
const SCENARIO_BADGE_LABEL = { main: '本命', sub: '対抗', other: '3番手' };

// 93-spec §6-0-1: マスに入る馬と並び順は**バックエンドが決める**（cells[].horses）。
// keiba_score_s2.cell_horses() が pace_role で振り分け、本番の scenario_fit_score
// （末脚基礎点＋ペース微傾斜）降順・同点は馬番昇順で並べたものをそのまま出す。
// JS側で並べ替えない（採点式と表示がズレるため）。
// cells[].horses が無い過去公開分は空配列に縮退する（旧表示は renderScenarioLegacy20 が担当）。
function scenarioHorsesForCell(cell, byNumber) {
  return (cell.horses || [])
    .map((x) => byNumber[x.number])
    .filter((h) => h && !h.scratched);
}

function scenarioMainNigeSet(p) {
  return new Set((p.front_pressure?.main_nige || [])
    .map((s) => Number(String(s).match(/^\d+/)))
    .filter((n) => !Number.isNaN(n)));
}

function scenarioCellBadgeKey(cell, p) {
  for (const key of ['main', 'sub', 'other']) {
    const s = p.scenario && p.scenario[key];
    if (s && s.code === cell.code && s.side === cell.side) return key;
  }
  return null;
}

// 狙い（末脚順）: 旧3ブロック表示（renderScenarioLegacy20）専用。
// 6マス表示は「この展開で伸びる馬」と各マスの馬番で同じ馬を出しており重複するため、
// そちらからは外した（2026-08-01 ユーザー判断）。旧3ブロック表示はここにしか馬名が
// 出ないので残す。scenario.main.favorites 自体は93-spec §5で維持。
function renderScenarioFavorites20(p, byNumberOv) {
  const recoFavs = (p.scenario && p.scenario.main && p.scenario.main.favorites) || [];
  if (!recoFavs.length) return '';
  const recoItems = recoFavs.map((f) => {
    const tier = kickTierLabel(f.kick_tier);
    const kickHtml = tier
      ? `<span class="kick ${kickTierClass(tier)}">末脚 ${escapeHtml(tier)}</span>` : '';
    return `<span class="nm">${umaBox(Number(f.number), (byNumberOv[f.number] || {}).gate, 'sm')} ${escapeHtml(f.name)}${kickHtml}</span>`;
  }).join('');
  const legendHtml = '<div class="kicklegend">末脚＝ゴール前の伸び脚（過去5走の上がり3Fが、同じレースの出走馬の中でどのあたりだったか）。'
    + '<span class="kick k-top">抜群</span><span class="kick k-high">上位</span>'
    + '<span class="kick k-mid">並</span><span class="kick k-low">見劣り</span>の4段。'
    + '<span class="kick k-na">不明</span>は判定に足る過去走が無い馬。'
    + 'ペースが本命でも対抗でも、狙いは末脚の質で決める（展開で入れ替えない）。</div>';
  return `<div class="subh">狙い（末脚順）</div><div class="reco">${recoItems}</div>${legendHtml}`;
}

// 93-spec §6-0-1 案22: 本命マスを大きなカードにして馬名まで出し、残り5通りは1行ずつ。
// §6-1必須条件: 6マス全部に馬番／確率は断定にしない／basisがcourse以外なら注記／
// opacityで行ごと薄くしない（強弱は背景色と文字色だけで付ける）。
function renderScenarioGrid20(site) {
  const p = site.prediction;
  const grid = p.scenario_grid;
  const mainNige = scenarioMainNigeSet(p);
  const byNumberOv = {};
  for (const h of site.horses) byNumberOv[h.number] = h;

  const cells = [...grid.cells].sort((a, b) => a.rank - b.rank);
  const top = cells[0];
  const topHorses = scenarioHorsesForCell(top, byNumberOv).slice(0, 4);

  const passTimePart = (p.scenario?.main?.pass_time?.label)
    ? `${escapeHtml(p.scenario.main.pass_time.label)} ／ ` : '';
  const sidePct = Math.round((top.side_prob || 0) * 100);
  const subLine = `${passTimePart}このペースなら ${escapeHtml(top.side_label)} ${sidePct}%`;

  const bigItemsHtml = topHorses.map((h) => `
    <div class="it">${umaBox(h.number, h.gate)}<span class="mk">${escapeHtml(h.ability_mark || '')}</span>` +
    `<span class="nm">${escapeHtml(h.name)}</span><span class="st">${escapeHtml(SCENARIO_STYLE_FULL[h.running_style] || '')}</span></div>
  `).join('');

  const bigHtml = `
    <div class="c22">
      <div class="top">
        <span class="bdg b1" style="background:#fff;color:${'var(--navy)'}">本命</span>
        <span class="ttl">${escapeHtml(top.title)} × ${escapeHtml(top.side_label)}</span>
        <span class="v">${Math.round(top.prob * 100)}<small>%</small></span>
      </div>
      <div class="sub">${subLine}</div>
      <div class="hl">この展開で伸びる馬</div>
      <div class="list">${bigItemsHtml}</div>
    </div>
  `;

  const rowsHtml = cells.slice(1).map((c) => {
    const badgeKey = scenarioCellBadgeKey(c, p);
    const hs = scenarioHorsesForCell(c, byNumberOv);
    const shown = hs.slice(0, 6);
    const more = hs.length > 6 ? `<span class="more">＋${hs.length - 6}</span>` : '';
    const chipsHtml = shown.map((h) => paceHorsePiece(h, mainNige.has(h.number))).join('');
    const rowCls = `r${badgeKey ? ' on' : ' dim'}`;
    const badgeNum = badgeKey === 'main' ? 1 : badgeKey === 'sub' ? 2 : 3;
    const badgeHtml = badgeKey
      ? `<span class="bdg b${badgeNum}">${SCENARIO_BADGE_LABEL[badgeKey]}</span>` : '';
    return `
      <div class="${rowCls}"><span class="lb">${escapeHtml(c.title)} × ${escapeHtml(c.side_label)}</span>
        <div class="hs">${chipsHtml}${more}</div>${badgeHtml}
        <span class="vv">${Math.round(c.prob * 100)}%</span></div>
    `;
  }).join('');

  const basisNote = grid.basis && grid.basis !== 'course'
    ? '<div class="foldnote">このコースは実績が薄いため、同じ馬場・距離帯の平均で代用しています。</div>'
    : '';

  return `<div class="subh">展開シナリオ</div>${bigHtml}<div class="o22">${rowsHtml}</div>
    <div class="pmlegend">オレンジ枠<span class="sw nige"></span>＝主逃げ候補／馬番の下は印／
    確率は目安で「この展開になります」の断定ではありません</div>${basisNote}`;
}

// 旧3ブロック表示（本命＋対抗＋畳んだ3番手）。scenario_grid の無い過去公開分はこちらのまま
// 併存させる（93-spec §7「過去に公開済みのレースは再生成しない」・14-spec踏襲）。
function renderScenarioLegacy20(site) {
  const p = site.prediction;
  const byNumberOv = {};
  for (const h of site.horses) byNumberOv[h.number] = h;

  const blocks = [
    { key: 'main', cls: '' },
    { key: 'sub', cls: ' sub' },
    { key: 'other', cls: ' etc folded' },
  ];
  const roleBadgeHtml = (displayRole) => {
    if (displayRole === '本命') return '<span class="rolebadge hon">本命</span>';
    if (displayRole === '対抗') return '<span class="rolebadge tai">対抗</span>';
    return '';
  };
  let hasPassTime = false;
  const blocksHtml = blocks.map(({ key, cls }) => {
    const s = p.scenario[key];
    if (!s) return '';
    // 93-spec 以降、シナリオ名（title）はペース区分だけを表し、決着型は side_label に分かれた。
    // titleだけ出すと「ハイ」の前残りマスと差し・追込マスが同じ名前になり、3本中2本が
    // 見分けられなくなる（2026-08-01 修正）。side_label が無い旧公開分は title のみのまま。
    const nameText = s.side_label ? `${s.title} × ${s.side_label}` : s.title;
    const pctHtml = `<span class="p">${Math.round(s.prob * 100)}%</span>`;
    let passTimeHtml = '';
    if (key !== 'other' && s.pass_time && s.pass_time.label) {
      hasPassTime = true;
      passTimeHtml = `<span class="passtime">${escapeHtml(s.pass_time.label)}</span>`;
    }
    return `<div class="scn${cls}"><div class="hd">${roleBadgeHtml(s.display_role)}${escapeHtml(nameText)}${pctHtml}${passTimeHtml}</div></div>`;
  }).join('');
  const passTimeNoteHtml = hasPassTime
    ? '<div class="foldnote">過去の同コースの実績から出した目安。誤差はおおむね±1秒（実測で76%が±1秒以内）。</div>'
    : '';

  return `<div class="subh">展開シナリオ（本命＋対抗）</div>${blocksHtml}${passTimeNoteHtml}${renderScenarioFavorites20(p, byNumberOv)}`;
}

/* ══════════════════════════════════════════════════════════════════
   展開タブ 作り直し（部署/競馬部/仕様/予測サイト/108-tenkai-tab-redesign-spec.md）
   2026-08-05。判定を全場共通のしきい値ではなく **実測の表** から引く形にした。
   表は publish が引いて site.prediction.display に載せている（108-spec §9）。
   display が無い（＝旧データの）レースは、下の各関数が null を返して
   renderOverview20 が旧ブロックへ落ちる。
   ══════════════════════════════════════════════════════════════════ */

const PACE_LABEL_108 = { S: 'スロー', M: '平均', H: 'ハイ' };
const PACE_SUB_108 = { S: '上がり勝負', M: '一定ペース', H: '前半飛ばす消耗戦' };
const TOP_PACE_108 = 2;          // §8.1 上位いくつのペースをマスにするか

// §3 コースの形（C案・mockup-79）─────────────────────────────
// 楕円の中心線は rect(25,26,286,106,rx=53)。下の直線＝ホームストレッチ。
// 直線部は x=78〜258 ／ 上辺 y=26 ／ 下辺 y=132。
//
// **回りで左右が入れ替わる。** 右回り＝ホームストレッチを右→左に走るので4角は右端、
// 左回り＝左→右なので4角は左端。進行順は必ず 4角 → スタート → ゴール → 1角。
// 2026-08-05 まで4角を右端に固定しており、左回り7コース（新潟・東京・中京／33距離）で
// 図が左右反転していた。
const CS_XL = 78, CS_XR = 258;
const CS_CY = 79, CS_R = 53;            // 楕円の中心の高さと、両端の半円の半径
const CS_ARC = Math.PI * CS_R;          // 半円1つぶんの描画長（≒166.5）
const CS_STRAIGHT_U = CS_XR - CS_XL;    // 直線区間1本ぶんの描画長（180）

function courseLayout(g) {
  const right = g.direction === '右';
  const xC4 = right ? CS_XR : CS_XL;      // 最終コーナーの出口
  const xC1 = right ? CS_XL : CS_XR;      // 1コーナーの入口
  const sgn = right ? -1 : 1;             // ホームストレッチの進行方向（xの増減）
  const lap = g.lap_m, straight = g.straight_m;
  // ゴール〜スタートの公開値は無い。走る距離 − 1周 で出す
  const over = g.distance - lap * Math.floor(g.distance / lap);
  const goalToC1 = g.to_c1_m ? Math.max(g.to_c1_m - over, 5) : straight * 0.08;
  const span = straight + goalToC1;       // 直線区間1本ぶん（ゴールの前後を合わせた長さ）
  const ppm = CS_STRAIGHT_U / span;
  const xGoal = xC4 + sgn * straight * ppm;
  return { right, sgn, xC4, xC1, xGoal, ppm, span,
           over, curve: (lap - span * 2) / 2 };
}

// ゴールから **走ってきた方向へ距離 d だけさかのぼった点** を返す。
// スタートはホームストレッチ上にあるとは限らない（105距離のうち78距離は
// コーナーか向正面から出る）。楕円1周のどこにでも置けるようにする。
// 返すのは中心線上の点と、そこでの外向きの法線。
function courseWalkBack(g, L, d) {
  if (!(L.curve > 0) || d < 0) return null;
  // ① ホームストレッチのゴール〜4角
  if (d <= g.straight_m) {
    return { x: L.xGoal - L.sgn * d * L.ppm, y: 132, nx: 0, ny: 1 };
  }
  let r = d - g.straight_m;
  // ② 4角のあるコーナー（半円）。4角の側の端から、上の直線へ向かって回る
  if (r <= L.curve) {
    const t = Math.PI * (r / L.curve);
    const sx = L.right ? 1 : -1;          // 右回りは右の半円、左回りは左の半円
    const nx = sx * Math.sin(t), ny = Math.cos(t);
    return { x: L.xC4 + CS_R * nx, y: CS_CY + CS_R * ny, nx, ny };
  }
  r -= L.curve;
  // ③ 向正面（上の直線）。**上の直線はホームストレッチと逆向きに走る**ので、
  //    さかのぼる向き（x の増減）はホームストレッチと同じ sgn になる
  if (r <= L.span) {
    return { x: L.xC4 + L.sgn * r * L.ppm, y: 26, nx: 0, ny: -1 };
  }
  r -= L.span;
  // ④ 1〜2角のあるコーナー。ここまで戻るのは1周を大きく超える距離だけ
  if (r <= L.curve) {
    const t = Math.PI * (r / L.curve);
    const sx = L.right ? -1 : 1;
    const nx = sx * Math.sin(t), ny = -Math.cos(t);
    return { x: L.xC1 + CS_R * nx, y: CS_CY + CS_R * ny, nx, ny };
  }
  return null;
}

const CS_DEFS = '<defs><marker id="a108" markerWidth="7" markerHeight="7" refX="6"'
  + ' refY="3.5" orient="auto"><path d="M0 0 L7 3.5 L0 7 z" fill="#5C5C5C"/></marker></defs>';

function courseShapeSvg(g, innerTone, outerTone) {
  if (g.straight_only) {
    // 新潟芝1000mのような直線競走。コーナーが無いので楕円では描けない
    return `<svg class="tk2" viewBox="0 0 336 84" role="img"
      aria-label="${escapeHtml(g.distance)}mの直線競走。コーナーなし。">
      <rect x="24" y="40" width="288" height="22" rx="3" fill="#E6E6E2"/>
      <rect x="309.75" y="36" width="2.5" height="30" class="tk gl"/>
      <rect x="23.75" y="36" width="2.5" height="30" class="tk st"/>
      <text x="27" y="31" class="tkl st">スタート</text>
      <text x="309" y="31" class="tkl gl">ゴール</text>
      <path d="M150 51 L186 51" class="arw2" marker-end="url(#a108)"/>
      <text x="168" y="79" class="c2">コーナーなし・${g.distance.toLocaleString()}m 一直線</text>
      ${CS_DEFS}
    </svg>`;
  }
  const L = courseLayout(g);
  // 目盛りはコース上のどこにでも置けるように、点と法線から引く。
  // 線は中心線をまたいで外へ14・内へ14、ラベルはさらに内側（インフィールド側）へ
  const mark = (p, label, cls, lab) => {
    if (!p) return '';
    const len = 14;
    return `<path d="M${(p.x - p.nx * len).toFixed(1)} ${(p.y - p.ny * len).toFixed(1)}`
      + ` L${(p.x + p.nx * len).toFixed(1)} ${(p.y + p.ny * len).toFixed(1)}"`
      + ` class="tkm ${cls}"/>`
      + `<text x="${(p.x - p.nx * lab).toFixed(1)}" y="${(p.y - p.ny * lab + 3.4).toFixed(1)}"`
      + ` class="tkl ${cls}">${label}</text>`;
  };
  const pGoal = { x: L.xGoal, y: 132, nx: 0, ny: 1 };
  const pStart = courseWalkBack(g, L, L.over);
  // 走る距離が1周をわずかに下回る4距離（東京芝2000m など）では、スタートがゴールの
  // すぐ隣に来てラベルが重なる。そのときだけスタートを1段内側へ下げる
  let startLab = 20;
  if (pStart) {
    const dx = (pStart.x - pStart.nx * 20) - pGoal.x;
    const dy = (pStart.y - pStart.ny * 20) - (pGoal.y - 20);
    if (Math.abs(dx) < 40 && Math.abs(dy) < 12) startLab = 36;
  }
  // 回りは上辺と下辺の2本の矢印で示す。1本だけだと読み違える
  const arrows = L.right
    ? '<path d="M150 26 L186 26" class="arw2" marker-end="url(#a108)"/>'
      + '<path d="M186 132 L150 132" class="arw2" marker-end="url(#a108)"/>'
    : '<path d="M186 26 L150 26" class="arw2" marker-end="url(#a108)"/>'
      + '<path d="M150 132 L186 132" class="arw2" marker-end="url(#a108)"/>';
  // 4角のラベルは**コースの外側**（直線の端の真下）に置く。ゴールとスタートのラベルは
  // 内側（インフィールド側）なので、トラックをはさんで反対になり、
  // スタートが4角のすぐ近くのコーナーから出る距離でも重ならない。
  return `<svg class="tk2" viewBox="0 0 336 158" role="img"
      aria-label="${escapeHtml(g.distance)}mの俯瞰図。${escapeHtml(g.direction)}回り。">
      <rect x="18.5" y="19.5" width="299" height="119" rx="59.5" fill="none"
        stroke="${outerTone}" stroke-width="13"/>
      <rect x="31.5" y="32.5" width="273" height="93" rx="46.5" fill="none"
        stroke="${innerTone}" stroke-width="13"/>
      <rect x="25" y="26" width="286" height="106" rx="53" fill="none" stroke="#fff" stroke-width="1"/>
      ${arrows}
      <text x="${L.xC4}" y="155.4" class="tkl cn">4角</text>
      ${mark(pGoal, 'ゴール', 'gl', 20)}
      ${mark(pStart, 'スタート', 'st', startLab)}
      <text x="168" y="86" class="lp">${escapeHtml(g.direction)}回り</text>
      ${CS_DEFS}
    </svg>`;
}

// 帯の色は枠順成績。1.00 が標準で、離れるほど濃い（.strip の色分けと同じ考え）
const GATE_TONE_108 = { b1: '#CBE5D6', b2: '#E3F0E7', b3: '#EDEDEA', b4: '#F7DEDE', b5: '#F0C9C9' };
const CS_NEUTRAL = '#E6E6E2';

// このレースの距離を、分かっている区間の実長比で横に展開する。
// スタート〜1角 と 最後の直線 は実測値。あいだは引き算で出るので、3区間とも本当の長さで置ける。
//
// **帯の中には文字を入れない。** 1区間目は距離の 5.0%（東京芝2000m）まで細くなり、
// そこには「1角まで」も「100m」も入らないため。区間名と距離は下のチップへ回し、
// 色で帯と対応させる。こうすると帯の幅に文字が縛られない。
const CS_SEGS = [['1角まで', 'sa'], ['コーナーと向正面', 'sb'], ['最後の直線', 'sc']];

function courseSegs(g) {
  if (g.straight_only || !g.to_c1_m) return null;
  const mid = g.distance - g.to_c1_m - g.straight_m;
  if (!(mid > 0)) return null;
  return [g.to_c1_m, mid, g.straight_m];
}

// 帯の中に文字を置けるかは幅で決まる。名前(8.5px)と距離(12px太字)を2段で置くには
// 46px ほど要る。375px の端末で帯に使えるのは 331px なので、区間が全体の 13.9% 以上あれば入る。
// 入らない区間は帯の下に色見本つきで出す（全105距離のうち26距離で1区間だけ出る）。
const CS_BAR_PX = 331, CS_FIT_PX = 46;

function courseDistBar(g) {
  const v = courseSegs(g);
  if (!v) return '';
  const tot = v[0] + v[1] + v[2];
  const txt = [`${Math.round(v[0]).toLocaleString()}m`,
               `${Math.round(v[1]).toLocaleString()}m`,
               `${g.straight_m.toFixed(1)}m`];
  const fits = v.map((m) => m / tot * CS_BAR_PX >= CS_FIT_PX);
  const cells = v.map((m, i) => {
    const inner = fits[i]
      ? `<span class="sl">${escapeHtml(CS_SEGS[i][0])}</span><span class="sv">${txt[i]}</span>`
      : '';
    return `<div class="sg ${CS_SEGS[i][1]}" style="flex:${(m / tot).toFixed(4)}">${inner}</div>`;
  }).join('');
  // 帯に入らなかった区間だけ、下に色見本つきで出す。全部入れば行ごと消える
  const rest = CS_SEGS.map(([name, cls], i) => (fits[i] ? '' :
    `<span class="dl ${cls}"><i></i>${escapeHtml(name)}<b>${txt[i]}</b></span>`)).join('');
  return `<div class="dwrap"><div class="dbar" role="img"
    aria-label="${g.distance}mの内訳。1角まで約${Math.round(g.to_c1_m)}m、
    コーナーと向正面 約${Math.round(v[1])}m、最後の直線${g.straight_m.toFixed(1)}m。">${cells}</div>`
    + (rest ? `<div class="dlgd">${rest}</div>` : '') + '</div>';
}

function renderCourseShape20(site) {
  const g = (site.prediction.display || {}).course;
  if (!g) return '';
  // 帯は枠順成績（内=1〜4枠の平均 / 外=5〜8枠の平均）。無ければ無彩色
  const gates = (site.prediction.inner_outer_bias || {}).gates || [];
  const avg = (list) => {
    const v = list.filter((x) => x.ratio != null).map((x) => x.ratio);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const iv = avg(gates.filter((x) => x.gate <= 4));
  const ov = avg(gates.filter((x) => x.gate >= 5));
  const innerTone = iv != null ? GATE_TONE_108[ratioClass(iv)] : CS_NEUTRAL;
  const outerTone = ov != null ? GATE_TONE_108[ratioClass(ov)] : CS_NEUTRAL;

  // 図の上に出していた「平均ペース 1000m通過 約35.2秒」は 2026-08-27 に削除した。
  // 同じ話を下の「脚質と展開」のペース2行が持っている（平均 一定ペース 600m通過 約35.2秒 72%）。
  // あちらは2つのペースと確率まで出すので、こちらは重複していた。

  // 帯のすぐ下に帯の凡例（3区間）が来るように並べる。枠の内外はそのあと
  const chips = [];
  if (g.straight_only) {
    chips.push(['コース', '直線競走・コーナーなし', '']);
    chips.push(['距離', `${g.distance.toLocaleString()}m`, '']);
  } else {
    // 3区間は距離バーの凡例に出ている。帯を出せないときだけチップで補う
    if (!courseSegs(g)) {
      chips.push(['直線', `${g.straight_m.toFixed(1)}m`, '']);
      if (g.to_c1_m) chips.push(['スタート〜1角', `約${Math.round(g.to_c1_m)}m`, '']);
    }
  }
  // 内めの枠・外めの枠・高低差は 2026-08-27 に下の1本バー（renderCourseBabaBar20）へ移した。
  // 「1周」と「回り」は同日に削除した。1周の距離はこのレースの走る距離と
  // 別物で判断に使わず、回りは上のコース図の矢印が既に示している。
  const chipHtml = chips.map(([k, v, cls]) =>
    `<span class="gc ${cls}"><span class="k">${escapeHtml(k)}</span>${escapeHtml(v)}</span>`).join('');
  return `<div class="subh">コースの形</div>`
    + courseShapeSvg(g, innerTone, outerTone)
    + courseDistBar(g)
    + (chipHtml ? `<div class="geochips">${chipHtml}</div>` : '')
    + renderCourseBabaBar20(site, g, iv, ov);
}

// コースの形と馬場を1本にまとめた横バー（144-spec / 2026-08-27）。
//
// それまでは灰色のチップ3つ（内めの枠・外めの枠・高低差）と、
// 左に紺の線が入った青い枠（今日の馬場・勝ちタイム）に分かれていた。
// 地の色も枠の作りも違うので2つのかたまりに見えていた。
//
// 内めの枠0.80・外めの枠1.21という倍率をそのまま出すのはやめ、
// 内と外のどちらへ傾いているかをシーソーで出す（144-spec 案B）。
// すぐ下の発馬機マップが1枠D〜8枠Sの等級を出しているので、
// ここで同じ等級を出すと同じ話が3か所に並ぶため、言い方を変えてある。

// 傾きの段。外めの枠 − 内めの枠 の差で切る。
// ±0.05 は「差と呼べない幅」の線、±0.15 は「はっきり差がある」の線。
// どちらも数字で置いた目安で、守りたいのは**言葉と傾きが食い違わないこと**。
// 公開済み208レースで数えると、この切り方なら食い違いは0件。
// 全レースを5等分する切り方（-0.092/+0.058/+0.145/+0.203）だと段ごとの数はそろうが、
// 差が+0.10あるのに「互角」と出るなど55件が食い違ったので捨てた。
// 段ごとの数のそろいと食い違いが衝突したら、**そろいのほうを捨てる**。
const TILT_CUTS = [-0.15, -0.05, 0.05, 0.15];
const TILT_WORDS = ['内が有利', 'やや内', '互角', 'やや外', '外が有利'];
const TILT_CLS = ['t2', 't1', 't0', 'u1', 'u2'];
// シーソーの傾きは差そのものを写す。0.30以上は端で止める（それ以上傾けても読めない）
const TILT_FULL = 0.30;

// 「今日の馬場」の札の下に出す一言（2026-09-07）。
// **狙う馬が変わる日だけ出す。**全10帯のうち出すのは2つだけで、残り8帯は何も出さない。
//
//   ダート・湿っている（平年より+3以上）… 逃げ馬の3着内 28.8% → 32.7%（+3.9pt）
//     ダート7,547レースの実測。偶然でこうなる確率0.7%
//   芝・軟らかい（平年より-0.3未満）    … 1番人気の勝率 33.8% → 29.9%（-3.9pt）
//     芝7,261レースの実測。偶然でこうなる確率0.5%
//
// 出さない8帯では、脚質も内外の枠も人気も幅1ポイント前後で横並びだった。
// 内枠の3着内率はダートの5帯すべてで20.0〜20.3%、芝でも22.2〜23.3%しか動かない。
// それまでここに出していた「札幌の平年より +3.1」は、読んでも狙う馬が変わらない
// 数字だったので置き換えた（何の+3.1かも画面に書いていなかった）。
//
// 残り8帯には「大きな偏りなし」を出す（2026-09-07 ユーザー決定）。空にすると
// マスの高さが日によって2px変わるのと、読み手が「出ていない」のか「偏りが無い」
// のか判別できないため。こちらは目立たせない（.aim を付けない＝9pxの薄い字）。
//
// 集計は research/baba_aim_scan.py（8頭立て以上・含水率は489日ぶん）。
// 数字を更新するときはあれを走らせてから、この関数の2つの文言を書き替える。
//
// 2026-09-14 文言を「主語＋普段→今日」に変えた（mockup-165 案B・ユーザー決定）。
// 旧「逃げが残る 普段+3.9%」は何の割合かが書かれておらず、差がポイントなのに%と
// 書いていたので「3.9%増えた」とも読めた。2つとも差が3.9なのは偶然で別の数字。
// 数字は上のメモの値を整数に丸めたもの（28.8→29・32.7→33／33.8→34・29.9→30）。
// マス幅107pxに対し、ダート96px・芝96px（mockup-165 で実測）。
const BABA_AIM_FLAT = '大きな偏りなし';
function babaAim20(isTurf, delta) {
  if (isTurf) {
    return delta < -0.3 ? { t: '1人気勝率 34→30%', on: true } : { t: BABA_AIM_FLAT, on: false };
  }
  return delta >= 3 ? { t: '逃げ3着内 29→33%', on: true } : { t: BABA_AIM_FLAT, on: false };
}

function renderCourseBabaBar20(site, g, iv, ov) {
  const cells = [];

  // (1) 枠の有利
  if (iv != null && ov != null) {
    const d = ov - iv;
    let k = 0;
    for (let i = 0; i < TILT_CUTS.length; i += 1) if (d >= TILT_CUTS[i]) k = i + 1;
    const pull = Math.max(-1, Math.min(1, d / TILT_FULL)) * 40;   // 中心からの寄り（%）
    const L = (50 - pull).toFixed(1);
    cells.push(`<div class="cell"><span class="k">枠の有利</span>`
      + `<span class="ss"><span class="bar"><i class="L" style="width:${L}%"></i>`
      + `<i class="R" style="width:${(100 - Number(L)).toFixed(1)}%"></i><u></u></span>`
      + `<span class="ends"><b>内</b><b>外</b></span></span>`
      + `<span class="w ${TILT_CLS[k]}">${TILT_WORDS[k]}</span></div>`);
  }

  // (2) 高低差
  if (!g.straight_only && g.rise_m != null) {
    cells.push(`<div class="cell"><span class="k">高低差</span>`
      + `<span class="v">${g.rise_m}<small>m</small></span>`
      + `<span class="w">${escapeHtml(g.flat_label || '')}</span></div>`);
  }

  // (3) 今日の馬場 ＋ (4)(5) 実測の見込み。元データは prediction.baba_detail。
  const p = site.prediction;
  const bd = p.baba_detail || {};
  const disp = (p.display || {}).baba;
  const isTurf = String(site.race.surface || '').startsWith('芝');
  const src = (isTurf ? bd.cushion_detail : bd.moisture_detail) || {};
  const lv = src.level;
  const norm = isTurf ? src.normal : null;
  const delta = isTurf ? (norm || {}).delta : src.normal_delta;
  if (lv && delta != null) {
    // 仮柵は「今日の馬場」のマスの先頭に入れる（2026-08-27・ユーザー決定）。
    // それまでは下に青い枠を作って1行だけ置いていたが、クッション値を消したことで
    // 枠の中身が1行だけになり浮いていた。マスを6つに増やすと 351px を分け合う関係で
    // 1マスが63px→53pxになり、高低差・今日の馬場・上がり3F・仮柵の4つで
    // 文字が2行に折り返す（実測。バーは69px→82px）。5マスのままにする理由はそれ。
    const rail = bd.rail;
    const railHtml = rail && rail.course
      ? `<span class="rl">${escapeHtml(rail.course)}`
        + (rail.weeks ? `・${rail.weeks}週目` : '') + '</span>'
      : '';
    // 下の一言は 2026-09-07 に「◯◯の平年より +3.1」から狙いへ差し替えた。
    // 平年との差は、読んでも狙う馬が変わらない数字だった（babaAim20 のコメント）。
    const aim = babaAim20(isTurf, delta);
    cells.push(`<div class="cell wide"><span class="k">今日の馬場</span>${railHtml}`
      + `<span class="lv ${lv.cls || 'z0'}">${escapeHtml(lv.label)}</span>`
      + `<span class="w${aim.on ? ' aim' : ''}">${escapeHtml(aim.t)}</span></div>`);
  }
  if (disp) {
    // 上がり3F（勝ち馬のゴール前3ハロン）のマスは 2026-08-27 に削除した。
    // 出るのは公開済み215レース中111レースだけで、出る日と出ない日でマスの数が
    // 5つ・4つと変わっていた。勝ちタイムと同じ display.baba の値で、
    // どちらも「この馬場だと時計がどう出るか」の話。マスは常に4つにする。
    cells.push(babaOutlookCell('勝ちタイム', disp.time));
  }

  if (cells.length < 2) return '';
  return `<div class="cbbar">${cells.join('')}</div>`;
}

// 1本バーの中の「勝ちタイム」。上がり3F用の分岐は 2026-08-27 にマスごと消えた。
// ±0.05秒は「差と呼べない幅」の線。守りたいのは差でないものを差と言わないことで、
// 帯の刻みが変わってここが真ん中でなくなったら、この数字のほうを引き直す。
function babaOutlookCell(title, v) {
  let val = '—', word = '—', cls = 'z0';
  if (v != null) {
    if (Math.abs(v) < 0.05) { val = '±0.0'; word = '基準どおり'; }
    else {
      val = Math.abs(v).toFixed(2);
      const fast = v < 0;
      word = fast ? '速い' : '時計がかかる';
      cls = fast ? 'p1' : 'm1';
    }
  }
  return `<div class="cell ${cls}"><span class="k">${escapeHtml(title)}</span>`
    + `<span class="v">${escapeHtml(val)}<small>秒</small></span>`
    + `<span class="w">${escapeHtml(word)}</span></div>`;
}

// §4 馬場 ────────────────────────────────────────────────
// babaOutlookTile は 2026-08-27 に削除した。「この馬場だと、こうなりやすい」の枠ごと
// 1本バーへ移り、呼ぶ所が無くなったため。文言は babaOutlookCell が引き継いでいる。
// 今週の馬場（3マスの1本バー。2026-08-27 に3枚のカードから差し替え・146-spec 案1）
//
// 上の renderCourseBabaBar20 が「このコースの過去の平均」、こちらが
// 「今週この競馬場で終わったレース」。対になっているので同じ作りで並べる。
// 2026-08-26 までは白い角丸カード3枚で、枠の作りも文字の大きさも上と違っていた。
//
// 元の値の出どころ（変えていない）:
//   内と外  … day_bias.surfaces[馬場] の3着以内率。2026-07-27 に「同じ日の別の競馬場を
//             予測子にするとゼロになる＝競馬場ごとの現象」と確認済み。ただし採点には入れない。
//   前と後ろ… day_bias.legs。3着以内に入った馬を1頭ずつ最終コーナーの位置で振り分けた頭数。
//             2026-08-26 追加で、通過順を集め始めたのが同日のため今週末から出る。
//   時計    … time_trend。勝ちタイムから出す別系統で、内外の偏りより持続がはっきりしている
//             （同じ開催の連続日で相関+0.406 ／ その日の前半→後半で+0.512）。

// 内と外のシーソーが端に届く差（内%−外%）。公開済み46件のうち20ptを超えるのは2件だけ。
// 守りたいのは「ふだんの範囲が真ん中あたりに見えること」。
// 端に張り付く回が増えたらこの数字のほうを広げる。
const WK_IO_FULL = 20;

function seesawHtml(leftPct, tickPct, ends, cls) {
  const L = Math.max(0, Math.min(100, leftPct));
  return `<span class="ss${cls ? ' ' + cls : ''}"><span class="bar">`
    + `<i class="L" style="width:${L.toFixed(1)}%"></i>`
    + `<i class="R" style="width:${(100 - L).toFixed(1)}%"></i>`
    + `<u style="left:${tickPct}%"></u></span>`
    + `<span class="ends"><b>${ends[0]}</b><b>${ends[1]}</b></span></span>`;
}

function renderWeekTrend20(site) {
  const p = site.prediction;
  const db = p.day_bias;
  const tt = p.time_trend;
  if (!db && !tt) return '';
  // そのレースと同じ馬場だけ見る。新しいデータは day_bias.surface が入っており集計時点で
  // 絞ってある。2026-08-26 より前に公開したぶんは芝とダートの両方が入っているので、
  // ここでそのレースの馬場を選ぶ（作り直しはしない）。
  const raceSurf = String((site.race || {}).surface || '').startsWith('芝') ? '芝' : 'ダート';
  const io = db && db.surfaces ? (db.surfaces[raceSurf] || null) : null;
  const legs = (db && db.legs) || null;
  if (!io && !legs && !tt) return '';

  const cells = [];
  if (io) {
    const L = 50 + Math.max(-1, Math.min(1, io.diff / WK_IO_FULL)) * 40;
    const cls = io.label === '大きな偏りなし' ? 't0' : (io.diff >= 0 ? 't1' : 'u1');
    // 見出しに「3着内率」を入れ、数字には%を付ける（2026-09-07）。
    // それまでは見出し「内と外」・数字「内26.7 外19.2」で、何の26.7かが画面のどこにも
    // 書いていなかった。数字の行に「3着内」を足すと102pxを超えて2行に折れるので、
    // 見出しの側に置いた（数字の行は76px・実測）。
    cells.push(`<div class="cell"><span class="k">内と外の3着内率</span>`
      + seesawHtml(L, 50, ['内', '外'])
      + `<span class="w ${cls}">${escapeHtml(io.label)}</span>`
      + `<span class="n">内${io.inner_pct.toFixed(1)}% 外${io.outer_pct.toFixed(1)}%</span></div>`);
  }
  if (legs) {
    // 白い目盛りは50%ではなく平年値（前62.2%）に置く。前と後ろは半々が中立ではないため。
    const base = legs.base_pct != null ? legs.base_pct : 62.2;
    const word = legs.label || `前${legs.front_pct.toFixed(0)}%`;
    const cls = !legs.label || legs.label === '大きな偏りなし'
      ? 't0' : (legs.label === '前が残りやすい' ? 't1' : 'u1');
    const miss = legs.no_data_races ? `・${legs.no_data_races}R除外` : '';
    cells.push(`<div class="cell"><span class="k">前と後ろ</span>`
      + seesawHtml(legs.front_pct, base, ['前', '後ろ'], 'zg')
      + `<span class="w ${cls}">${escapeHtml(word)}</span>`
      + `<span class="n">前${legs.front} 後ろ${legs.rear}頭${miss}</span></div>`);
  }
  if (tt) {
    const cls = tt.value <= 0 ? 'p1' : '';
    const n = (tt.today_races || 0) + (tt.prev_races || 0);
    cells.push(`<div class="cell ${cls}"><span class="k">時計</span>`
      + `<span class="v">${tt.value >= 0 ? '+' : ''}${tt.value.toFixed(2)}<small>秒</small></span>`
      + `<span class="w">${escapeHtml(tt.label)}</span>`
      + `<span class="n">${n}レース</span></div>`);
  }
  if (!cells.length) return '';

  // 見出しの母数。3レースで出た偏りと14レースで出た偏りは重みが違うので必ず添える。
  let scope = '';
  if (db && db.n_races) {
    scope = db.prev_races
      ? `${raceSurf}・${db.n_races}レース（前日まで${db.prev_races}＋本日${db.today_races}）`
      : `${raceSurf}・本日${db.n_races}レース`;
  } else if (io) {
    scope = `${raceSurf}・${io.n_races}レース`;
  }
  return `<div class="wkhead"><b>今週の馬場</b>`
    + (scope ? `<span class="sc">${escapeHtml(scope)}</span>` : '') + '</div>'
    + `<div class="cbbar wk">${cells.join('')}</div>`;
}

// renderBaba20 は 2026-09-02 に削除した。呼ぶ所が無くなったため。中身の行き先は次のとおり。
//   今日の馬場・平年との差・時計の一言 → 1本バー（renderCourseBabaBar20）
//   勝ちタイム・上がり3F             → 同じく1本バー
//   含水率の生の値・クッション値・目盛り → 削除（バーの1行が同じ話を読み下している）
//   仮柵                             → 1本バーの「今日の馬場」のマスの先頭

// §5 脚質 ────────────────────────────────────────────────
// 判定の文言（2026-08-06）。旧「効きにくい／効く」は、そのコースでの複勝率が4脚質のうち
// 上位でも「その脚質がダメ」と読めてしまうので、何と比べて高い・低いのかを文言に入れる。
// 公開済みレースの JSON には旧文言が焼き込まれているため、保存された label ではなく
// cls（m2/m1/z0/p1/p2）から引き直す。過去のレースもこの表示になる。
const LEG_WORD = {
  m2: ['▼', '全コース平均より低い'], m1: ['▼', '全コース平均よりやや低い'],
  z0: ['＝', '全コース平均なみ'],
  p1: ['▲', '全コース平均よりやや高い'], p2: ['▲', '全コース平均より高い'],
};

// 脚質マップ（2026-08-27・案3＋案B）。4枚のカードを縦に積むのをやめ、
// 芝の地面の上に4区画を置く「地図」にした。上のタブの隊列マップと同じ向き（左が前）。
//
// 区画は**白いカードで塗らない**。塗ると芝が隠れて、コース図ではなく白いカードが
// 4枚並んだ表になる。区画の切れ目は白い破線1本だけ。芝の上に置く文字は
// 地の緑（#7FBF7F）に対して4.5以上の濃さにする（CSS側のコメントに実測値）。
//
// 真ん中の数字は「差（pt）」をやめて**等級＋このコースの複勝率**にした。
// ptは差の単位で読み手が持っている単位ではなく、しかも脚質をまたぐと意味が変わる
// （先行の+3ptは上位、追込の+3ptは真ん中）。等級は脚質ごとの境目で切ってあるので、
// 逃げのSと追込のSが同じ「上位2割」を指す。境目の正本は
// 部署/競馬部/leg_bias_baseline.json の grade_bands。
//
// 等級を持たない過去のレース（grade が無い）は、これまでどおり差を出す。
// 脚質の字（2026-10-19 ユーザー決定・mockup-336・137-spec §18）。
//   字＝このコースでその脚質の馬が3着以内に来た割合（display.leg[].fukusho_rate）の高さ。40%以上 S／30%以上 A／20%以上 B／10%以上 C／10%未満 D。
//   公開JSONの grade（同じ脚質の全国のいつもと比べた5段）は ▲▼ に回す：S・A＝▲（いつもより来ている）／C・D＝▼／B＝付けない。
//   前は grade をそのまま字にしていて、「割合が高いのに D」が出て混乱した（ユーザー指摘）。yoso.js の LEG_ABS と同じ（変えるときは両方）
const LEG_ABS_CUTS = [[40, 'S'], [30, 'A'], [20, 'B'], [10, 'C']];
function legAbsGrade(rate) {
  const v = Number(rate);
  if (rate == null || !Number.isFinite(v)) return null;
  const hit = LEG_ABS_CUTS.find(([t]) => v >= t);
  return hit ? hit[1] : 'D';
}
function legRelArrow(rel) {
  if (rel === 'S' || rel === 'A') return '<i class="lar up" title="いつもより来ている">▲</i>';
  if (rel === 'C' || rel === 'D') return '<i class="lar dn" title="いつもより来ていない">▼</i>';
  return '';
}

function renderLeg20(site) {
  const p = site.prediction;
  const disp = (p.display || {}).leg;
  if (!disp || !disp.length || !p.leg_bias) return '';
  const runners = site.horses.filter((h) => !h.scratched);
  const nige = scenarioMainNigeSet(p);
  const zones = disp.map((d) => {
    const key = PACE_STYLE_KEY[d.style];
    const hs = runners.filter((h) => h.running_style === key);
    const chips = hs.map((h) => paceHorsePiece(h, nige.has(h.number))).join('');
    // 等級があれば等級＋複勝率、無ければ従来どおり差を出す（過去の公開分の縮退）
    const abs = d.grade ? legAbsGrade(d.fukusho_rate) : null;
    const base = d.baseline && d.baseline.fukusho_rate != null ? Math.round(d.baseline.fukusho_rate) : null;
    const val = d.grade
      ? `<button type="button" class="lgv"${base != null ? ` data-pop="tk-leg-${disp.indexOf(d)}"` : ''}><span class="gw"><span class="g g-${escapeHtml(abs)}">${escapeHtml(abs)}</span>${legRelArrow(d.grade)}</span>`
        + `<span class="p">複勝 ${d.fukusho_rate}%</span></button>`
      : `<div class="lgd ${d.delta > 0.5 ? 'up' : d.delta < -0.5 ? 'dn' : ''}">`
        + `${d.delta > 0.5 ? '▲' : d.delta < -0.5 ? '▼' : '＝'}`
        + `${d.delta > 0 ? '+' : ''}${d.delta.toFixed(1)}<small>%</small></div>`;
    return `<div class="lz g-${escapeHtml(abs || d.grade || d.cls)}"${d.grade ? ` data-rel="${escapeHtml(d.grade)}"` : ''}${base != null ? ` data-base="${base}"` : ''}>
      <span class="lb">${escapeHtml(d.style)}<span class="c">${hs.length}</span></span>
      ${val}
      <div class="hs">${chips}</div>
    </div>`;
  }).join('');
  // 上の見出し帯（.lhd）と下の説明（.lft）は 2026-08-27 に削除した。
  // コース名は画面の上（レースヘッダの基本情報4項目）に既にあり、
  // 等級の意味は札の色と S〜D の並びが持っている。
  // 先行圧とハイペース率は 2026-08-27 に見出しから消した（同日に入れて同日に外した）。
  //
  // 消した理由は当たらなかったから。公開済み214レース（8/1〜8/23・当日に保存された
  // 値だけ）で、実際にハイペースだったのは65レース（30.4%）。
  //   先行圧の表（ここに出していた47%側）… 外し具合 0.6028
  //   展開シナリオ（ハイ24%側）           … 0.4045
  //   レースを見ずに毎回30%と答えるだけ    … 0.6140
  // 先行圧の表は「毎回30%」とほとんど変わらない。1レースずつ見ても
  // 214レース中165レース（77%）で展開シナリオのほうが実際に近かった。
  // どちらのモデルかを1レースずつ入れ替えて2万回試して、これ以上の差が出たのは0回。
  //
  // ハイペースの見込みは展開シナリオのカードが持っている。ここでは出さない。
  // 元の値（front_pressure / display.front）は公開JSONに残っているので、
  // 出し直したくなったら拾える。

  // 2026-08-27: 下にあった「◀ 先頭 / 後方 ▶」を削除した。逃げ→先行→差し→追込の並び自体が
  // 前から後ろの順で、区画の名前がそれを示しているため。
  return `<div class="subh">脚質と展開</div>
    <div class="lmap">
      <div class="lfield">
        <div class="lrail"></div>
        <div class="lzones">${zones}</div>
      </div>
    </div>${renderPaceRows20(site)}`;
}

// 展開シナリオを2行に畳んだもの（2026-08-27・151-spec 案A ＋ 152-spec）。
//
// それまでは「展開シナリオ」という別ブロックに大きなカードが2枚あった。
// 1枚に ペース名・通過タイム・確率・前残りの帯・前後の馬 が入っていたが、
// **2枚のカードに出る馬は公開済み214レース全部で同じ顔ぶれ**だった
// （並び順まで同じが104レース・並び順だけ違うが110レース）。
// 馬のチップが1枚159pxのうち99pxを占めていて、そこが丸ごと重複していた。
// 馬は上の脚質マップが持っているので、ここでは出さない。
//
// 「前残り 81% ／ 差し・追込 19%」の帯も落とした（2026-08-27 ユーザー決定）。
// あれは「勝ち馬が4コーナーを先頭1/3以内で通過する確率」で、
// scenario_calib.json の実測3,353レースには
// 「実績に合わせて直しても『毎回前と答える』68.9%を大きくは超えない。
//  5段の実測も単調ではない。数字を出すなら直した値を使い、断定はしないこと」
// と書かれている。81%と71%の差10ポイントを判断に使いにくい。
// 空いたところにはペースの説明（一定ペース 等）を入れて行の両端をそろえた。
function renderPaceRows20(site) {
  const p = site.prediction;
  const grid = p.scenario_grid;
  if (!grid || !grid.cells || !grid.cells.length) return '';
  const paceProb = {};
  grid.cells.forEach((c) => { paceProb[c.code] = c.pace_prob; });
  // 先頭（.on）は本命のマス（scenario.main）のペース。残りは確率の高い順（2026-09-27 ユーザー決定・mockup-220 案A）。
  // それまでは確率の高い順だけで並べていたため、ハイ49%・平均48%のように割れると先頭がハイになり、
  // 馬名ポップアップの「本命 平均・前残り」と食い違った（公開済み506レース中20レース）。
  const mainCode = ((p.scenario || {}).main || {}).code;
  const keep = Object.keys(paceProb)
    .sort((a, b) => (b === mainCode) - (a === mainCode) || paceProb[b] - paceProb[a])
    .slice(0, TOP_PACE_108);
  if (!keep.length) return '';
  // 通過タイムはペースごとに違う。main/sub/other が持っているものを符号で引く
  const pts = {};
  ['main', 'sub', 'other'].forEach((key) => {
    const s = (p.scenario || {})[key] || {};
    if (s.code && s.pass_time && s.pass_time.sec != null && !pts[s.code]) pts[s.code] = s.pass_time;
  });
  const rows = keep.map((k, i) => {
    const pt = pts[k];
    return `<div class="prow${i === 0 ? ' on' : ''}">`
      + `<span class="nm">${PACE_LABEL_108[k]}</span>`
      + `<span class="sb">${PACE_SUB_108[k]}</span>`
      + (pt ? `<span class="pt">${pt.point_m}m通過 約${pt.sec}秒</span>` : '')
      + `<span class="pp">${Math.round(paceProb[k] * 100)}<small>%</small></span></div>`;
  }).join('');
  return `<div class="pwrap">${rows}</div>`;
}

// §7 逃げ候補・先行圧 ───────────────────────────────────────
// renderFront20 は 2026-08-27 に削除した。呼ぶ所が無くなったため。
// 先行圧の言葉とハイペース率は renderLeg20（脚質の見出し）が引き継いでいる。

// §8 展開シナリオ ───────────────────────────────────────────
// renderScenarioCards20 は 2026-08-27 に削除した。呼ぶ所が無くなったため。
// 中身の行き先は renderPaceRows20 のコメントを見ること。

function renderOverview20(site) {
  const r = site.race;
  const p = site.prediction;
  const sections = [];

  // (a) 108-spec §2/T3: 基本情報4行（.info1）は renderHeader20 へ移した。ここでは出さない。
  //     代わりに先頭へ「コースの形」を置く（§3）。display が無い旧データでは空文字が返る。
  sections.push(renderCourseShape20(site));

  // (b) 馬場の青い枠は 2026-09-02 に完全に削除した（ユーザー決定）。
  // 2026-08-27 に廃止したはずだったが、平年（その競馬場のいつもの含水率）を出せない
  // レースだけ旧ブロックへ落ちて生き残っていた。実測で 8/1〜8/30 の29レースが該当
  // （札幌・中京のダート稍重など。同じ競馬場・同じ馬場状態の過去測定が20日に満たない日）。
  // 中身の行き先は renderCourseBabaBar20 の (3) を見ること。平年が出ない日は
  // 1本バーの「今日の馬場」のマスも出ないので、その日は馬場の行が1本も出ない。

  // (b-2) 今週の馬場。上の1本バーが「このコースの過去の平均」で、こちらが「今週の実測」。
  // 対になっているので隣に置く（2026-08-27 に枠順マップの下から移動）。
  sections.push(renderWeekTrend20(site));

  // (c) 内外バイアス → 発馬機のマップ（2026-08-27）
  //
  // 2026-08-27 に脚質より前へ移した（ユーザー決定）。上のコースの形にある
  // 「枠の有利」のシーソーと同じ話を8つの枠に割ったものなので、間に脚質をはさまない。
  //
  // 8つの数字を横に並べるだけだったのを、**発馬機（ゲート）の絵**に置き換えた。
  // 「枠」という言葉そのものの絵なので、何の並びかを説明なしで示せる。
  //
  // 脚質マップ（芝の地面・左が前）とは背景を分けている。脚質は走る向きの話、
  // 枠順は幅の話で軸が違うのに、同じ緑を敷くと2つの地図が読み分けられないため。
  //
  // 数字（0.86 など）は出さない。中身は「その枠の複勝率 ÷ コースの全枠平均」の倍率で、
  // 単位が無く読み手の単位ではない。等級（S〜D）に置き換えた。刻みは
  // 全国106コース×8枠のうち走数100以上の603件を5等分して決めてある（GATE_CUTS）。
  // 脚質と違って枠は8つとも同じ「1頭あたりの複勝率」なので、共通の刻み1本で足りる。
  //
  // 馬番は置かない（2026-08-27 ユーザー決定）。どの馬がどの枠かは出馬表そのものが持つ。
  if (p.inner_outer_bias) {
    const cellsHtml = p.inner_outer_bias.gates.map((g) => {
      // ratio が null の枠＝コースの走数不足で比率を出せない枠。セルごと消すと
      // 「枠順が全部出ていない」ように見えるので、'—' のまま並べる
      const grade = gateGrade(g.ratio);
      // 2026-09-03: 枠を押せるようにした。**行き先は頭数で変える。**
      //   2頭以上 … その枠の馬の名前を出す札（#pop-gate-N）
      //   1頭     … その馬の戦績（#pop-N）。名前が1つだけの札を間にはさまない
      //   0頭     … 押せない
      // どちらも [data-pop] なので、出馬表・新聞の馬名と同じ入口を通る
      // （開け閉めの仕組みを二重に持たない）。
      const inGate = (site.horses || [])
        .filter((h) => Number(h.gate) === Number(g.gate) && !h.scratched);
      const to = inGate.length >= 2 ? `gate-${g.gate}`
        : (inGate.length === 1 ? String(inGate[0].number) : '');
      return `<button type="button" class="gz${grade ? ` g-${grade}` : ' nd'}"${
        grade ? '' : ' title="このコースの走数が足りず判定できません"'}${
        to ? ` data-pop="${to}"` : ' disabled'}>
        ${wakuBox(g.gate, 'sm')}
        <div><span class="g">${grade || '—'}</span></div>
      </button>`;
    }).join('');
    // 内回り／外回りが混在するコース（京都芝1600/1400・新潟芝2000）では、どちらの
    // 数字を見ているのかを出す。混在しないコースでは scope が無く、何も足さない。
    const scopeHtml = p.inner_outer_bias.scope
      ? `<span class="scope">${escapeHtml(p.inner_outer_bias.scope)}の成績</span>` : '';
    // 2026-08-27: 見出しの色をコースの形・脚質と展開にそろえた（.biaslabel → .subh）。
    // 同日、下にあった「◀ 内 / 外 ▶」も削除した。1枠から8枠へ並んでいる絵で、
    // 発馬機の形そのものが内から外の順を示しているため。
    // 「外枠有利」の言葉は同日に削除。8つの枠の等級（S〜D）が同じことを示していて、
    // 内外の傾きは上のコースの形の「枠の有利」のシーソーにも出ているため。
    sections.push(`
      <div class="subh">このコースの枠順成績${scopeHtml}</div>
      <div class="gmap">
        <div class="gbar"></div>
        <div class="gzones">${cellsHtml}</div>
      </div>
    `);
  }

  // (d) 脚質傾向（コース別実績の内訳）＋ 脚質マップ（各脚質に出走馬を並べる）
  // 2026-07-27: マップ→傾向 だった並びを逆にした。先にこのコースの傾向を見て、
  // そのあと出走馬がどの脚質に入っているかを見る流れにする。
  // 108-spec §5/T6: 傾向の表と脚質マップを1ブロックに統合し、判定を全コース平均との差に。
  // display が無ければ下の旧2ブロックへ落ちる。
  const leg108 = renderLeg20(site);
  if (leg108) {
    sections.push(leg108);
  } else if (p.leg_bias && p.leg_bias.length) {
    // 数値セルは列ごとに濃淡を付ける（同じ列の脚質どうしの比較。列をまたぐ比較ではない）。
    // 判定ピルは5段階の発散スケールで、マップ側と同じ色。
    const cols = { win_rate: [], rentai_rate: [], fukusho_rate: [] };
    for (const k of Object.keys(cols)) {
      cols[k] = p.leg_bias.map((lb) => paceRate(lb[k])).filter((v) => v !== null);
    }
    const cell = (lb, k) =>
      `<td class="hv ${heatClass(cols[k], paceRate(lb[k]))}">${escapeHtml(lb[k])}</td>`;
    const rows = p.leg_bias.map((lb) => `
      <tr class="${PACE_JUDG_CLASS[lb.judgment] || 'j-z0'}"><td class="l">${escapeHtml(lb.style)}</td>${cell(lb, 'win_rate')}${cell(lb, 'rentai_rate')}${cell(lb, 'fukusho_rate')}<td>${lb.runs}走</td><td class="l sep"><span class="jpill">${escapeHtml(lb.judgment)}</span></td></tr>
    `).join('');
    sections.push(`
      <div class="subh">脚質傾向</div>
      <table class="kg heat">
        <thead><tr><th class="l">脚質</th><th>勝率</th><th>連対</th><th>複勝</th><th>走数</th><th class="l sep">判定</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    `);

    sections.push(renderPaceMap20(site));
  }

  // (d-2) 今週の馬場は 2026-08-27 にコースの形の直後へ移した（renderWeekTrend20）。
  // 上の1本バーが「このコースの過去の平均」、こちらが「今週ここで終わったレース」で
  // 対になっているため、離して置く理由が無かった。

  // (e) 「逃げ候補・先行圧」のブロックは 2026-08-27 に廃止した。
  // 中身の行き先は次のとおり。
  //   先行圧の言葉・ハイペース率 → 脚質の見出しの右（renderLeg20）
  //   10段のゲージ・目盛り       → 削除。先行圧の順位とハイペース率の順位は
  //                               +0.948でほぼ同じ並びで、率だけで足りる
  //   主逃げ・先行の馬番         → 削除。脚質マップの逃げ・先行の区画と75%重なり、
  //                               主逃げはマップでオレンジ枠が付いている
  // 旧データ用の表（馬名・分類・先行率）も一緒に落とした。

  // (f) 「展開シナリオ」の独立ブロックは 2026-08-27 に廃止した。
  // ペース2つの名前・説明・通過タイム・確率は脚質のブロックへ移した（renderPaceRows20）。
  // 前後の馬と前残りの帯は落とした。理由は renderPaceRows20 のコメントに書いてある。
  //
  // 脚質のブロックが出せない旧データ（display.leg が無いぶん）だけ、
  // 従来どおり6マスか旧3ブロックへ落とす。
  if (!renderLeg20(site)) {
    if (p.scenario_grid && p.scenario_grid.cells && p.scenario_grid.cells.length === 6) {
      sections.push(renderScenarioGrid20(site));
    } else if (p.scenario) {
      sections.push(renderScenarioLegacy20(site));
    }
  }

  return `
    <div class="secthead">展開・レース分析</div>
    ${sections.join('')}
  `;
}

// result/verificationの契約は1.1と共通（22-spec T4）。着順表・払戻表ロジックは
// 既存renderVerificationSection（:245-333）をコピー元として参照（23-spec §3-10）
function renderVerification20(site) {
  if (site.status !== 'final') {
    return `<div class="secthead">答え合わせ</div><div class="kv">結果はレース後に反映されます</div>`;
  }
  // 91-race-review-spec.md: 回顧が入っているレースは新しい3ブロックで描く。
  // 未処理の過去レースは従来の答え合わせに落ちる（バックフィルまでの互換）。
  if (site.review) {
    return `<div class="secthead">レース回顧</div>${renderReviewSection(site)}`;
  }
  const result = site.result;
  const verification = site.verification;
  if (!result || !verification) return '';

  const byNumber = {};
  for (const h of site.horses) byNumber[h.number] = h;

  // ---- 成績タイル（買い目・印・ペース）----
  const paceMatch = verification.pace_match;
  const paceExpected = site.prediction.pace_class ?? site.prediction.pace;

  const markOrder = { '◎': 0, '○': 1, '▲': 2, '△': 3 };
  const markClsMap = { '◎': 'm-hon', '○': 'm-tai', '▲': 'm-tan', '△': 'm-oku' };
  const markFinishEntries = Object.entries(verification.mark_finishes || {}).map(([k, finish]) => {
    const m = k.match(/^(.+)\((\d+)\)$/);
    return m ? { mark: m[1], number: m[2], finish } : null;
  }).filter(Boolean).sort((a, b) => {
    const ma = a.mark in markOrder ? markOrder[a.mark] : 9;
    const mb = b.mark in markOrder ? markOrder[b.mark] : 9;
    return ma - mb;
  });
  const markInTop3 = markFinishEntries.filter((e) => e.finish <= 3).length;
  const landmineEntries = Object.entries(verification.landmine_result || {});
  const landmineOk = landmineEntries.filter(([, lr]) => lr.ok).length;
  // 穴は地雷と逆向きで、3着以内に来たら成功（94-spec §3.1）
  const anaEntries = Object.entries(verification.ana_result || {});
  const anaOk = anaEntries.filter(([, ar]) => ar.ok).length;

  const betCost = verification.bets_cost;
  const betReturn = verification.bets_return;
  const hasBets = betCost !== null && betCost !== undefined && betCost > 0;
  const betTile = hasBets
    ? `<div class="vtile wide ${verification.bets_hit ? 'hit' : 'miss'}">
        <div class="cap">買い目</div>
        <div class="val">${verification.bets_hit ? '的中' : '不的中'}　${fmtYen(betCost)} → ${fmtYen(betReturn)}</div>
        <div class="sub">回収率 ${Math.round((betReturn / betCost) * 100)}%</div>
      </div>`
    : `<div class="vtile wide"><div class="cap">買い目</div><div class="val">見送り</div>
        <div class="sub">このレースは買っていません</div></div>`;
  const markTile = markFinishEntries.length
    ? `<div class="vtile ${markInTop3 ? 'hit' : 'miss'}"><div class="cap">印</div>
        <div class="val">${markInTop3} / ${markFinishEntries.length}</div><div class="sub">が馬券圏内</div></div>`
    : `<div class="vtile"><div class="cap">印</div><div class="val">—</div><div class="sub">印なし</div></div>`;
  const paceTile = `
    <div class="vtile ${paceMatch === true ? 'hit' : paceMatch === false ? 'miss' : ''}">
      <div class="cap">ペース</div>
      <div class="val">${paceMatch === true ? '的中' : paceMatch === false ? '外れ' : '—'}</div>
      <div class="sub">${escapeHtml(paceExpected)} → ${escapeHtml(result.pace ?? '—')}</div>
    </div>`;
  const tilesHtml = `<div class="vtiles">${betTile}${markTile}${paceTile}</div>`;

  // ---- 「予想 → 結果」リスト（結果／印／地雷の3グループ。緑は的中の意味だけに使う）----
  const vrow = (left, right, note, inCls, arrow) => `
    <div class="vcr${inCls ? ' in' : ''}">
      <div class="yo">${left}</div>
      ${arrow ? '<span class="arw">→</span>' : ''}
      <span class="re">${right}</span>
      <span class="note">${note}</span>
    </div>`;

  const resultRows = result.top3.map((t) => {
    const h = byNumber[t.number];
    const mark = h && h.ability_mark ? `<span class="mkb ${markClsMap[h.ability_mark] || ''}">${escapeHtml(h.ability_mark)}</span>` : '';
    return vrow(`${mark}${umaBox(t.number, h && h.gate, 'sm')}<span class="nm">${escapeHtml(t.name)}</span>`,
      `${t.finish}着`, `${t.popularity}人気`, false, false);
  }).join('');
  const resultGroup = `<div class="vgh">結果<span class="s">（1〜3着）</span></div><div class="g-res">${resultRows}</div>`;

  const markRows = markFinishEntries.map((e) => {
    const h = byNumber[e.number];
    return vrow(`<span class="mkb ${markClsMap[e.mark] || ''}">${escapeHtml(e.mark)}</span>`
      + `${umaBox(Number(e.number), h && h.gate, 'sm')}<span class="nm">${h ? escapeHtml(h.name) : '—'}</span>`,
      `${e.finish}着`, h && foPop(h) ? `${foPop(h)}人気` : '', e.finish <= 3, true);
  }).join('');
  const markGroup = markFinishEntries.length
    ? `<div class="vgh">印 → 着順<span class="s">（${markInTop3}/${markFinishEntries.length} が馬券圏内）</span></div><div class="g-mark">${markRows}</div>`
    : '';

  const landmineRows = landmineEntries.map(([number, lr]) => {
    const h = byNumber[number];
    return vrow(`<span class="jm ${lr.ok ? 'ok' : 'ng'}">地雷</span>`
      + `${umaBox(Number(number), h && h.gate, 'sm')}<span class="nm">${h ? escapeHtml(h.name) : '—'}</span>`,
      `${lr.finish}着`, lr.ok ? '沈め成功' : '判定ミス', lr.ok, true);
  }).join('');
  const landmineGroup = landmineEntries.length
    ? `<div class="vgh">地雷 → 着順<span class="s">（${landmineOk}/${landmineEntries.length} 成功）</span></div><div class="g-mine">${landmineRows}</div>`
    : '';

  const anaRows = anaEntries.map(([number, ar]) => {
    const h = byNumber[number];
    return vrow(`<span class="jm ${ar.ok ? 'ok' : 'ng'}">穴</span>`
      + `${umaBox(Number(number), h && h.gate, 'sm')}<span class="nm">${h ? escapeHtml(h.name) : '—'}</span>`,
      ar.finish != null ? `${ar.finish}着` : '—', ar.ok ? '激走成功' : '判定ミス', ar.ok, true);
  }).join('');
  const anaGroup = anaEntries.length
    ? `<div class="vgh">穴 → 着順<span class="s">（${anaOk}/${anaEntries.length} 成功）</span></div><div class="g-ana">${anaRows}</div>`
    : '';

  const payoutRows = Object.entries(result.payouts || {})
    .map(([type, val]) => {
      const list = Array.isArray(val) ? val : [val];
      const label = payoutTypeLabel(type);
      const line = list
        .map((pv) => `${comboBoxes(label, pv.combination, byNumber)} ${fmtYen(pv.payout)}${pv.popularity ? `（${pv.popularity}人気）` : ''}`)
        .join(' / ');
      return `<tr><td class="l">${escapeHtml(label)}</td><td class="l">${line}</td></tr>`;
    })
    .join('');

  return `
    <div class="secthead">答え合わせ<span class="cnt">結果確定</span></div>
    ${tilesHtml}
    <div class="vlist">
      ${resultGroup}
      ${markGroup}
      ${landmineGroup}
      ${anaGroup}
    </div>
    <details class="fold"><summary><span class="tri"></span>払戻表</summary>
      <div class="fold-body"><table><tbody>${payoutRows}</tbody></table></div>
    </details>
  `;
}

// 2026-10-08: 上の「← 一覧へ」の代わりに、同じ日・同じ場の前後のレースへの入口を出す。
// 並びは一覧（index.js）と同じレース番号順。公開していない番号は飛ばす。
// manifest は大きい（約700KB）ので、レースを出すのを待たせず後から読む。
// 読めなければ何も出さない（ロゴから一覧へ戻れる）。端のレースは片側を空ける。
async function setupRaceNav(id) {
  const el = document.getElementById('race-nav');
  if (!el) return;
  let races;
  try {
    const res = await fetch('data/manifest.json');
    if (!res.ok) return;
    races = (await res.json()).races || [];
  } catch (e) {
    return;
  }
  const cur = races.find((r) => r.race_id === id);
  if (!cur) return;
  const same = races
    .filter((r) => r.date === cur.date && r.track === cur.track)
    .sort((a, b) => a.race_number - b.race_number);
  const i = same.findIndex((r) => r.race_id === id);
  const link = (r, dir) => {
    if (!r) return `<span class="rn-${dir} rn-none"></span>`;
    // 2026-10-08: 「前のレース／次のレース」の字と場名はやめ、番号だけ（8R なら 7R・9R）
    const label = `${r.race_number}R`;
    return dir === 'prev'
      ? `<a class="rn-prev" href="race.html?id=${r.race_id}"><span class="rn-ar">‹</span><b>${label}</b></a>`
      : `<a class="rn-next" href="race.html?id=${r.race_id}"><b>${label}</b><span class="rn-ar">›</span></a>`;
  };
  el.innerHTML = link(same[i - 1], 'prev') + link(same[i + 1], 'next');
}

async function main() {
  renderHeader('race');
  const id = getQueryId();
  if (!id || !/^\d{12}$/.test(id)) {
    renderError('不正なレースIDです');
    return;
  }
  setupRaceNav(id);
  let site, oddsAll, bands;
  try {
    [site, oddsAll, bands] = await Promise.all([
      getData(`data/races/${id}.json`),
      getData(`data/odds/${id}.json`).catch(() => null),
      // 132-spec: 荒れ度の「その通りに決まった率」と100万超えの段。1KB程度。
      // 取れなくてもレースは出す（率の行だけ消える）
      getData('data/upset_bands.json').catch(() => null),
    ]);
  } catch (e) {
    renderError(`レースデータの読み込みに失敗しました: ${e.message}`);
    return;
  }
  AX_RACE = site.race || null;
  BANDS = (bands && bands.schema_version === 'keiba-log-bands-1.0') ? bands : null;

  // F10: odds_all の schema_version が "odds_all-1." で前方一致しなければ、安全側で
  // オッズ無し（F3）へ全体縮退する（想定外スキーマを誤って読まない）。
  if (oddsAll && !(typeof oddsAll.schema_version === 'string' && oddsAll.schema_version.indexOf('odds_all-1.') === 0)) {
    oddsAll = null;
  }

  const banner = site.status === 'cancelled' ? '<div class="alert">このレースは中止になりました</div>' : '';

  const is20 = site.schema_version === 'keiba-log-2.0';
  const html = is20 ? buildRace20Html(site, oddsAll) : `
    ${renderHeaderBlock(site)}
    ${banner}
    ${renderConclusionCard(site)}
    ${renderBetsSection(site)}
    ${renderVerificationSection(site)}
    <div class="fold-intro">▼ ここから下はデータ・全文解説（タップで開く）</div>
    ${renderAllHorsesTable(site)}
    ${renderEvTable(site)}
    ${renderOddsMasterSection(site, oddsAll)}
    ${renderOverviewFold(site)}
    ${renderHorsesFold(site)}
    ${renderCounterFold(site)}
  `;
  document.getElementById('race-content').innerHTML = html;
  if (is20) setupKaiko26(site);   // 2026-09-29（mockup-239 案B）: 回顧をカード7枚＋レースを再生に
  const simCtl = setupOddsMasterPanel(site, oddsAll);
  setupAkinatorPanel(site, oddsAll, simCtl);
  setupBetSheet(site, oddsAll);   // 128-spec: 下に貼る要約バーとドロワー
  setupBuyRace(site);             // 買いレースのチェック
  if (is20) setupOddsRefresh(site, oddsAll, id);
  if (is20) setupShutuba20(site);
  if (is20) setupTopping(site);   // 102-spec: トッピング（データが無ければ何もしない）
  if (is20) setupUpset20();
  // 109-spec T6: コースタブのクリック配線（読み込み自体はタブが最初に開かれた時・setupTabs20内）
  if (is20 && site.course_entities && window.CourseTab) window.CourseTab.setup(site);
  setupFinishOrder();
  // タブ化は必ず最後。ここまでは全パネルが表示されたまま（.tabs-ready が付くまで
  // CSS が display:none にしない）なので、setupFinishOrder の幅実測が正しい幅で走る。
  if (is20) setupTabs20(site);
}

// 2026-09-14: 出馬表の外（WIN5の画面）から、馬の戦績の札を開く入口。
// 札の中身も開け閉めも出馬表と同じ関数（renderPopups20 / setupPopups20）を使う。
// 札の置き場（.race20）はレースごとに1つだけ持ち、別のレースを開いたら作り直す。
window.RacePopup = {
  open(site, number) {
    const rid = String((site.race || {}).race_id || '');
    let host = document.getElementById('race-pophost');
    if (!host || host.dataset.rid !== rid) {
      if (host) host.remove();
      host = document.createElement('div');
      host.id = 'race-pophost';
      host.className = 'race20 pophost';
      host.dataset.rid = rid;
      host.innerHTML = renderPopups20(site);
      document.body.appendChild(host);
      host.racePop = setupPopups20(host, site);
    }
    host.racePop.open(String(number));
  },
};

// 出馬表のページ（#race-content がある）でだけ組み立てる。WIN5の画面は札の入口だけ使う
if (document.getElementById('race-content')) main();

// yoso.js（予想の1頭だけ見る画面）からも呼ぶ。race.js は丸ごと1つの箱に入っているので、
//   ここで外に出しておかないと見えない（2026-09-24 に見えず、古い表へ落ちた）
window.AptCard = aptCardHtml;
window.RtCard = raceTypeCardHtml;
window.AptReset = aptResetCards;
// 145-spec: 1頭だけ見る画面（yoso.js）の頭のカードに出す勝率・連対率・複勝率の3つの輪
window.RvPop = rvPopHtml;

})();

/* ============================================================
   102-spec: トッピング（19軸の単体 ＋ 掛け合わせ条件）
   既存38関数は1文字も変更しない。ここから下は追加のみ。
   データは horses[].topping（keiba_topping_apply.py が公開時に埋める）。
   ============================================================ */
// cross（掛け合わせ条件）は既定で外す。開いた直後は「なにも乗せていない」＝今までの出馬表と同じ
const TP = { sel: new Set(), cross: false, open: false, site: null };

function tpOn(site) {
  return !!(site && site.topping_meta && (site.horses || []).some((h) => h.topping));
}
function tpJp(key) {
  const a = ((TP.site && TP.site.topping_meta && TP.site.topping_meta.axes) || [])
    .find((x) => x.key === key);
  return a ? a.jp : key;
}
// 実÷期待 を記号にする。％も倍率も画面に出さない。
// 言葉（よく来る 等）だと判定の列が33pxしかなく1文字ずつ縦に割れるため、
// 2026-07-31 に記号へ変更した。読み方は表の下の凡例（tpLegend）に出す。
// しきい値は変更前とまったく同じ（>= と > の違いも含めてそのまま写す）
const TP_MARKS = [
  { hit: (v) => v >= 1.10, sym: '◉', cls: 'up', word: 'よく来る' },
  { hit: (v) => v >= 1.03, sym: '○', cls: 'up', word: 'やや上' },
  { hit: (v) => v > 0.97, sym: 'ー', cls: 'mid', word: '人気どおり' },
  { hit: (v) => v > 0.90, sym: '△', cls: 'dn', word: 'やや下' },
  { hit: () => true, sym: '✕', cls: 'dn', word: '来ない' },
];

function tpVerdict(lift) {
  if (lift == null) return '<span class="tp-mid tpsym">—</span>';
  const m = TP_MARKS.find((x) => x.hit(lift));
  return `<span class="tp-${m.cls} tpsym" title="${m.word}">${m.sym}</span>`;
}

function tpLegend() {
  return `<div class="tplgd">${TP_MARKS.map((m) =>
    `<span><i class="tp-${m.cls} tpsym">${m.sym}</i>${m.word}</span>`).join('')}</div>`;
}
function tpPct(v) { return v == null ? '—' : `${(v * 100).toFixed(1)}%`; }

// 値の配列 → 1位=1.0 〜 最下位=0.0 の位置。同点は同じ値
function tpRankPos(vals) {
  return vals.map((v) => {
    const above = vals.filter((x) => x > v).length;
    const tie = vals.filter((x) => x === v).length;
    const mid = above + (tie - 1) / 2;
    return vals.length > 1 ? 1 - mid / (vals.length - 1) : 0.5;
  });
}

// 選んだ材料それぞれのレース内順位を平均し、10段階に割り当てる
function tpSteps(site) {
  const live = (site.horses || []).filter((h) => !h.scratched && h.topping);
  const out = {};
  if (!live.length) return out;
  const parts = [];
  TP.sel.forEach((key) => {
    parts.push(tpRankPos(live.map((h) => {
      const lv = (h.topping.levels || {})[key];
      return lv && lv.lift != null ? lv.lift : 1.0;
    })));
  });
  if (TP.cross) parts.push(tpRankPos(live.map((h) => h.topping.net || 0)));
  if (!parts.length) return out;
  const sc = live.map((_, i) => parts.reduce((s, p) => s + p[i], 0) / parts.length);
  live.forEach((h, i) => {
    const above = sc.filter((v) => v > sc[i]).length;
    const tie = sc.filter((v) => v === sc[i]).length;
    const mid = above + (tie - 1) / 2;
    out[h.number] = 10 - Math.min(9, Math.floor((mid * 10) / sc.length));
  });
  return out;
}

// 104-spec §6.3: 体3軸（bweight/bwdelta/wratio）は当日体重が発表されるまで使えない。
// 軸ごとに判定する（3軸まとめてではない・新馬戦はbwdeltaだけ'?'のまま残るため）。
const TP_BODY_AXES = ['bweight', 'bwdelta', 'wratio'];
function tpAxisHasData(site, axisKey) {
  const live = (site.horses || []).filter((h) => !h.scratched && h.topping);
  return live.some((h) => {
    const lv = (h.topping.levels || {})[axisKey];
    return lv && lv.level != null && lv.level !== '?';
  });
}

// 「材料」で全部オンにする対象。馬体重の3つは発走の約50分前まで値が無く、
// 混ぜると19分の3が中立値（1.0）で埋まって残りの材料の差が薄まるので、
// 値が来ていない材料は最初から外す（旧デザインでチップを押せなくしていたのと同じ考え）。
function tpUsableAxes(site) {
  const groups = ((site.topping_meta || {}).groups) || [];
  return groups.reduce((acc, g) => acc.concat(g.axes), [])
    .filter((a) => !TP_BODY_AXES.includes(a) || tpAxisHasData(site, a));
}

// 出馬表の帯の下、「印／戦績／新聞」と同じ行の右端に置く2つのボタン（2026-08-27）。
//   好走条件 … このコースだけで見つけた条件をまとめて当てはめる（TP.cross）
//   材料     … 19種類を全部オンにして当てはめる（TP.sel が全部入り／空で往復）
// どちらも押すと色が付き、もう一度押すと消える。
//
// それまでは大きな箱2つ（.tpmain 82px ＋ .tpsum 31px ＝ 118px）が縦に積んでいて、
// 馬が1頭も見えないまま画面を118px使っていた。
// 繋げた1組にしたのは要素の間の隙間を1つ減らすため。離して2つ置くと375pxでも折り返した。
//
// 材料を1つずつ選ぶ札（旧 #pop-topping）は入口が無くなったので外した。
// 選ぶ仕組み自体は TP.sel と [data-tpax] / [data-tpgrp] の処理に残っているので、
// 入口を足せば戻る。
function tpCtl(site) {
  const meta = site.topping_meta || {};
  const first = (site.horses || []).find((h) => h.topping) || {};
  const course = (first.topping || {}).course || '';
  const zero = !(site.horses || []).some((h) => h.topping && h.topping.conds_total);
  const allAxes = tpUsableAxes(site);
  const allSel = allAxes.length > 0 && allAxes.every((a) => TP.sel.has(a));
  return `<span class="tpctl" id="tpctl">
    <span class="tpseg">
      <button type="button" class="tpb${TP.cross ? ' on' : ''}" id="tpx"${zero ? ' disabled' : ''}
        title="${escapeHtml(zero ? 'このコースでは条件が見つかっていません'
          : `${course} だけで見つけた条件を全部まとめて当てはめる`)}">好走条件</button>
      <button type="button" class="tpb${allSel ? ' on' : ''}" id="tpall"
        title="${escapeHtml(`${allAxes.length}種類の材料を全部使って、`
          + '人気より走る条件 − 走らない条件 の数で10段階に分ける')}">材料</button>
    </span>
  </span>`;
}

// 行を開いたときに出す「この馬の色の理由」
function tpWhy(site, h, step, total) {
  if (!h.topping || !step) return '';
  const axRows = [...TP.sel].map((key) => {
    const lv = (h.topping.levels || {})[key];
    if (!lv) return `<tr><td class="l">${escapeHtml(tpJp(key))}</td><td class="l">—</td><td colspan="3">材料なし</td></tr>`;
    if (lv.lift == null) return `<tr><td class="l">${escapeHtml(tpJp(key))}</td><td class="l">${escapeHtml(lv.level)}</td><td colspan="3">このコースではデータ不足</td></tr>`;
    return `<tr><td class="l">${escapeHtml(tpJp(key))}</td><td class="l">${escapeHtml(lv.level)}</td>
      <td><b>${tpPct(lv.rate)}</b></td><td>${tpPct(lv.exp)}</td><td class="vd">${tpVerdict(lv.lift)}</td></tr>`;
  }).join('');
  const cRows = (h.topping.conds || []).map((c) => `<tr>
    <td class="l"><span class="${c.sign > 0 ? 'tp-up' : 'tp-dn'}">${c.sign > 0 ? '＋' : '−'}</span>
      ${c.c.map(([a, v]) => `${escapeHtml(tpJp(a))}:${escapeHtml(v)}`).join(' × ')}</td>
    <td><b>${tpPct(c.rate)}</b></td><td>${tpPct(c.exp)}</td><td class="vd">${tpVerdict(c.lift)}</td>
    <td>${c.n}走</td></tr>`).join('');
  const more = (h.topping.conds_total || 0) - (h.topping.conds || []).length;
  return `<div class="hd"><span class="sw" style="background:var(--tp${step})"></span>
      この馬は <b>${step}段目</b>（${total}頭中）</div>
    ${TP.sel.size ? `<table class="tpt"><thead><tr><th class="l">材料</th><th class="l">この馬</th>
      <th>3着内率</th><th>同じ人気なら</th><th class="vh">判定</th></tr></thead><tbody>${axRows}</tbody></table>` : ''}
    ${TP.cross && h.topping.conds_total ? `<table class="tpt"><thead><tr>
      <th class="l">当てはまった条件</th>
      <th>3着内率</th><th>同じ人気なら</th><th class="vh">判定</th><th>母数</th></tr></thead>
      <tbody>${cRows}${more > 0 ? `<tr><td class="l" colspan="5" style="color:var(--cap)">ほか ${more} 件</td></tr>` : ''}</tbody></table>` : ''}
    ${TP.sel.size || (TP.cross && h.topping.conds_total) ? tpLegend() : ''}`;
}

// 色と説明を貼り直す（チップを押すたびに呼ぶ。表そのものは作り直さない）
function tpRefresh() {
  const site = TP.site;
  if (!site) return;
  const root = document.querySelector('.race20');
  if (!root) return;
  const steps = tpSteps(site);
  const total = (site.horses || []).filter((h) => !h.scratched && h.topping).length;
  // 106-spec §6.1: 表組みをやめたので拾う先は tr.hrow ではなく札（.acard）。
  // data-h は同じ属性名を札にも付けてあるので、読み方は変えていない。
  // 126-spec §6.1: 新聞の柱（.npcol）にも同じ data-h を付けてあるので、まとめて拾う。
  root.querySelectorAll('.acard, .npcol').forEach((card) => {
    for (let i = 1; i <= 10; i += 1) card.classList.remove(`tp${i}`);
    const s = steps[Number(card.dataset.h)];
    if (s) card.classList.add(`tp${s}`);
  });
  // 111-spec §3.7: 「印を付ける」モードの1行にも同じ色を付ける。札は柱（.aspine）が
  // 色を持つが、1行には柱が無いので .mm-c（馬番・馬名・点数・オッズ）を塗る。
  // 拾う先は data-h ではなく data-n（.mm-row 側の属性名）。段（tp1〜tp10）は札と同じ steps。
  root.querySelectorAll('.mm-row').forEach((row) => {
    for (let i = 1; i <= 10; i += 1) row.classList.remove(`tp${i}`);
    const s = steps[Number(row.dataset.n)];
    if (s) row.classList.add(`tp${s}`);
  });
  const byNumber = {};
  (site.horses || []).forEach((h) => { byNumber[h.number] = h; });
  root.querySelectorAll('.tpwhy').forEach((el) => {
    const h = byNumber[Number(el.dataset.w)];
    el.innerHTML = h ? tpWhy(site, h, steps[h.number], total) : '';
  });
  const ctl = document.getElementById('tpctl');
  if (ctl) ctl.outerHTML = tpCtl(site);
}

function setupTopping(site) {
  if (!tpOn(site)) return;
  TP.site = site;
  const root = document.querySelector('.race20');
  if (!root) return;
  // 差し込み先は「印／戦績／新聞」の行の中（2026-08-27）。空の .shctl は残す
  const slot = root.querySelector('.mm-tp');
  if (slot) slot.innerHTML = tpCtl(site);
  root.addEventListener('click', (e) => {
    if (e.target.closest('#tpx')) { TP.cross = !TP.cross; tpRefresh(); return; }
    // 材料は「全部オン ⇄ 全部オフ」の往復。押している材料が1つでもあれば消す側に回る
    if (e.target.closest('#tpall')) {
      const axes = tpUsableAxes(site);
      const full = axes.length > 0 && axes.every((a) => TP.sel.has(a));
      TP.sel.clear();
      if (!full) axes.forEach((a) => TP.sel.add(a));
      tpRefresh(); return;
    }
    const grp = e.target.closest('[data-tpgrp]');
    if (grp) {
      const g = ((site.topping_meta || {}).groups || []).find((x) => x.name === grp.dataset.tpgrp);
      if (g) {
        const full = g.axes.every((a) => TP.sel.has(a));
        g.axes.forEach((a) => (full ? TP.sel.delete(a) : TP.sel.add(a)));
      }
      tpRefresh(); return;
    }
    const chip = e.target.closest('[data-tpax]');
    if (chip) {
      const k = chip.dataset.tpax;
      TP.sel.has(k) ? TP.sel.delete(k) : TP.sel.add(k);
      tpRefresh(); return;
    }
  }, true);
  tpRefresh();
}
