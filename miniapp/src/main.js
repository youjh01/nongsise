import './style.css';
import { CONFIG, store, initAds, attachBanner, requestPriceAlertAgreement, getAnonKey, registerAlert } from './platform.js';

const EMOJI = {'211':'🥬','231':'🌱','245':'🧅','246':'🌿','258':'🧄','232':'🥕','212':'🥬','223':'🥒','225':'🍅','242':'🌶️','214':'🥗','152':'🥔','411':'🍎','412':'🍐'};
const DEFAULT = ['211','231','245','246','258','242'];
const BASES = [['prev','전일'],['week','1주 전'],['month','1달 전'],['lastYear','1년 전']];

let DATA = null, byCode = {};
// 설정은 시작 시 한 번 읽어 메모리에 두고, 바뀔 때마다 저장한다.
const S = { picks: null, base: 'prev', alerts: {} };
async function loadSettings() {
  try { const v = JSON.parse(await store.get('picks')); S.picks = Array.isArray(v) && v.length ? v : null; } catch (e) {}
  S.base = (await store.get('base')) || 'prev';
  try { S.alerts = JSON.parse(await store.get('alerts')) || {}; } catch (e) {}
}
const save = (k) => store.set(k, typeof S[k] === 'string' ? S[k] : JSON.stringify(S[k]));

const won = n => n.toLocaleString('ko-KR') + '원';
const md = d => { const dt = new Date(+d.slice(0,4), +d.slice(4,6)-1, +d.slice(6,8)); return `${dt.getMonth()+1}월 ${dt.getDate()}일(${'일월화수목금토'[dt.getDay()]})`; };
const mdShort = d => `${+d.slice(4,6)}/${+d.slice(6,8)}`;
function change(it, base){ const b = it[base]; if(!b) return null; const diff = it.latest.p - b.p; return {diff, pct: diff / b.p * 100, ref: b}; }
function chgText(c, withWon){ if(!c) return '<span class="flat">비교 자료 없음</span>'; const cls = Math.abs(c.pct) < 0.5 ? 'flat' : c.pct > 0 ? 'up' : 'down'; const arrow = cls==='flat' ? '' : c.pct > 0 ? '▲ ' : '▼ '; const w = withWon ? ` (${c.diff>0?'+':''}${c.diff.toLocaleString('ko-KR')}원)` : ''; return `<span class="${cls}">${arrow}${Math.abs(c.pct).toFixed(1)}%${w}</span>`; }
function toast(msg){ const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(()=>t.classList.remove('show'), 2000); }
const app = document.getElementById('app');

// ── 화면 이동 ──
let ROUTE = '#';
let cleanupBanner = () => {};
function go(h){ ROUTE = h; try{ history.pushState({r:h}, ''); }catch(e){} render(); }
window.addEventListener('popstate', e => { ROUTE = (e.state && e.state.r) || '#'; render(); });

// ── 오늘 시세 ──
function home(){
  if(!S.picks) return picker(true);
  const base = S.base, baseLabel = BASES.find(b=>b[0]===base)[1];
  const items = S.picks.map(c=>byCode[c]).filter(Boolean);
  const movers = items.map(it=>({it, c:change(it,'week')})).filter(x=>x.c && Math.abs(x.c.pct)>=10).sort((a,b)=>Math.abs(b.c.pct)-Math.abs(a.c.pct));
  const latest = DATA.items[0].latest.d;
  let h = `<header><h1>오늘 도매시세</h1><button class="icon-btn" data-go="#pick">품목 편집</button></header>
  <div class="sub">${md(latest)} 기준 · 전국 공영도매시장 평균 (상품)</div>
  <div class="seg">${BASES.map(([k,l])=>`<button class="${k===base?'on':''}" data-base="${k}">${l}</button>`).join('')}</div>`;
  if(movers.length){ const m = movers[0]; const up = m.c.pct>0;
    h += `<div class="alert ${up?'':'downbox'}">📢 <b>${m.it.name}</b> 도매가가 1주 전보다 <b class="${up?'up':'down'}">${Math.abs(m.c.pct).toFixed(0)}% ${up?'올랐어요':'내렸어요'}</b>${movers.length>1?` · 외 ${movers.length-1}개 품목도 10% 넘게 움직였어요`:''}</div>`; }
  h += `<div class="list">` + items.map(it=>{ const c = change(it, base); return `<div class="row" data-go="#item/${it.code}">
      <div class="emoji">${EMOJI[it.code]||'🛒'}</div>
      <div><div class="name">${it.name}</div><div class="meta">${it.variety!==it.name?it.variety+' · ':''}${it.unit}</div></div>
      <div class="right"><div class="price">${won(it.latest.p)}</div><div class="chg">${baseLabel} ${chgText(c)}</div></div></div>`; }).join('') + `</div>`;
  h += `<div class="foot">가격은 중도매인 판매가격의 시장 평균이에요. 경매가와 다를 수 있어요.<br>출처: 한국농수산식품유통공사(공공데이터포털)</div>`;
  app.innerHTML = h;
}

function chartSVG(series){
  const W=340,H=170,pl=6,pr=6,pt=14,pb=24; const ps = series.map(s=>s.p); const mn=Math.min(...ps), mx=Math.max(...ps); const rng = (mx-mn)||1;
  const x = i => pl + i*(W-pl-pr)/Math.max(1,series.length-1); const y = p => pt + (mx-p)/rng*(H-pt-pb);
  const pts = series.map((s,i)=>`${x(i).toFixed(1)},${y(s.p).toFixed(1)}`).join(' ');
  const up = ps[ps.length-1] >= ps[0]; const col = up ? '#f04452' : '#3182f6';
  const iMax = ps.indexOf(mx), iMin = ps.indexOf(mn);
  const lab = (i,p) => `<text x="${Math.min(Math.max(x(i),30),W-30)}" y="${y(p)-6}" font-size="11" text-anchor="middle" fill="#6b7684">${p.toLocaleString('ko-KR')}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="최근 가격 추이"><defs><linearGradient id="gf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".18"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
  <polygon points="${pl},${H-pb} ${pts} ${x(series.length-1)},${H-pb}" fill="url(#gf)"/>
  <polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
  <circle cx="${x(series.length-1)}" cy="${y(ps[ps.length-1])}" r="4" fill="${col}"/>
  ${lab(iMax,mx)}${iMin!==iMax?lab(iMin,mn):''}
  <text x="${pl}" y="${H-6}" font-size="11" fill="#8b95a1">${mdShort(series[0].d)}</text>
  <text x="${W-pr}" y="${H-6}" font-size="11" fill="#8b95a1" text-anchor="end">${mdShort(series[series.length-1].d)}</text></svg>`;
}

// ── 품목 상세 ──
function detail(code){
  const it = byCode[code]; if(!it) return go('#');
  const c0 = change(it,'prev');
  app.innerHTML = `<header><button class="icon-btn back" data-go="#" aria-label="뒤로">‹</button><h1>${it.name}</h1></header>
  <div class="big"><div class="meta">${it.variety!==it.name?it.variety+' · ':''}${it.unit} · 상품 · ${md(it.latest.d)}</div><div class="p">${won(it.latest.p)}</div><div class="c">${it.prev?`전일(${mdShort(it.prev.d)})보다 `:''}${chgText(c0,true)}</div></div>
  <div class="chart">${chartSVG(it.series)}</div>
  <div class="card"><h3>얼마나 변했나요</h3>${BASES.map(([k,l])=>{ const c=change(it,k); return `<div class="kv"><span>${l}${c?` (${mdShort(c.ref.d)}) ${won(c.ref.p)}`:''}</span><span>${chgText(c)}</span></div>`; }).join('')}</div>
  <div class="card"><h3>시장별 가격 (${mdShort(it.latest.d)})</h3>${it.markets.map((m,i)=>`<div class="kv"><span>${m.r} ${m.m}${i===0?' · 최저':i===it.markets.length-1?' · 최고':''}</span><span>${won(m.p)}</span></div>`).join('')}</div>
  <div class="card"><div class="toggle"><div><div style="font-weight:600">크게 움직이면 알려주기</div><div class="meta">하루에 5% 넘게 오르거나 내리면 알림</div></div><div class="sw ${S.alerts[code]?'on':''}" role="switch" aria-checked="${!!S.alerts[code]}" data-alert="${code}"></div></div></div>
  <div id="ad-banner" class="ad-slot"></div>`;
  window.scrollTo(0,0);
  cleanupBanner = attachBanner(document.getElementById('ad-banner'));
}

async function toggleAlert(code){
  const turningOn = !S.alerts[code];
  if (turningOn) {
    const r = await requestPriceAlertAgreement();
    if (r === 'rejected') { toast('알림 동의가 필요해요'); return; }
    const key = await getAnonKey();
    if (key) await registerAlert(key, Object.keys(S.alerts).filter(c=>S.alerts[c]).concat(code));
  }
  S.alerts[code] = turningOn; await save('alerts');
  render();
  toast(turningOn ? `${byCode[code].name} 시세가 크게 움직이면 알려드릴게요` : '알림을 껐어요');
}

// ── 품목 선택 ──
let draft = null;
function picker(first){
  if(!draft) draft = new Set(S.picks || DEFAULT);
  app.innerHTML = `<header>${first?'':`<button class="icon-btn back" data-cancel aria-label="뒤로">‹</button>`}<h1>${first?'어떤 품목을 자주 보세요?':'품목 편집'}</h1></header>
  <div class="sub">고른 품목의 도매시세를 첫 화면에 보여드려요. 로그인은 필요 없어요.</div><div class="list">` +
  DATA.items.map(it=>`<div class="pick" data-pick="${it.code}"><div class="emoji">${EMOJI[it.code]||'🛒'}</div><div><div class="name">${it.name}</div><div class="meta">${it.variety!==it.name?it.variety+' · ':''}${it.unit}</div></div><div class="ck ${draft.has(it.code)?'on':''}">✓</div></div>`).join('') +
  `</div><div class="sticky-bottom"><button class="btn" data-save ${draft.size?'':'disabled style="opacity:.4"'}>${draft.size}개 품목 보기</button></div>`;
}

// ── 오류 화면 ──
function errorView(){
  app.innerHTML = `<header><h1>오늘 도매시세</h1></header><div class="empty">시세를 불러오지 못했어요.<br>잠시 후 다시 시도해 주세요.</div><button class="btn" data-retry>다시 시도</button>`;
}

function render(){
  cleanupBanner(); cleanupBanner = () => {};
  if(!DATA) return errorView();
  if(ROUTE.startsWith('#item/')) return detail(ROUTE.slice(6));
  if(ROUTE === '#pick') return picker(false);
  draft = null; return home();
}

// ── 클릭 처리 (인라인 onclick 없이 위임) ──
app.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-go],[data-base],[data-pick],[data-save],[data-cancel],[data-alert],[data-retry]');
  if(!t) return;
  if(t.dataset.go) return go(t.dataset.go);
  if(t.dataset.base){ S.base = t.dataset.base; await save('base'); return render(); }
  if(t.dataset.pick){ const c = t.dataset.pick; draft.has(c) ? draft.delete(c) : draft.add(c); return picker(!S.picks); }
  if(t.hasAttribute('data-save')){ if(!draft.size) return; S.picks = DATA.items.map(i=>i.code).filter(c=>draft.has(c)); draft = null; await save('picks'); return go('#'); }
  if(t.hasAttribute('data-cancel')){ draft = null; return go('#'); }
  if(t.dataset.alert) return toggleAlert(t.dataset.alert);
  if(t.hasAttribute('data-retry')){ app.innerHTML = '<div class="empty">시세를 불러오고 있어요…</div>'; return start(); }
});

async function loadData(){
  const ctrl = new AbortController(); const tm = setTimeout(()=>ctrl.abort(), 10000);
  try {
    const r = await fetch(CONFIG.dataUrl + '?t=' + Math.floor(Date.now()/600000), { signal: ctrl.signal, cache: 'no-cache' });
    if(!r.ok) throw new Error(r.status);
    const d = await r.json(); if(!d.items || !d.items.length) throw new Error('empty');
    return d;
  } finally { clearTimeout(tm); }
}

async function start(){
  try { DATA = await loadData(); byCode = Object.fromEntries(DATA.items.map(i=>[i.code,i])); }
  catch(e){ DATA = null; }
  render();
}

initAds();
loadSettings().then(start);
