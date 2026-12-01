// 오늘 도매시세 - 시세 수집 스크립트 (Node.js 18 이상)
// 하는 일: 공공데이터포털 '한국농수산식품유통공사_일별 도,소매 가격정보 조회' API에서
//          품목별 중도매 가격(상품)을 받아 시장 평균, 전일·1주·1달·1년 대비 등락을 계산해
//          prices.json 으로 저장한다. 앱은 이 파일 하나만 읽는다.
// 실행:   DATA_GO_KR_KEY=<인코딩된 일반 인증키> node collect.mjs [출력경로]
// 권장:   평일 오후(데이터 갱신 이후) 하루 1~2회. 품목 14개 기준 호출 약 30회 (하루 한도 10,000회)

import { writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const KEY = process.env.DATA_GO_KR_KEY;            // 포털의 'Encoding' 인증키 (이미 URL 인코딩된 값)
const OUT = process.argv[2] || '../data/prices.json';
if (!KEY) { console.error('DATA_GO_KR_KEY 환경변수가 없습니다.'); process.exit(1); }

// [부류코드, 품목코드, 화면 이름]  - 코드는 API 명세 zip의 코드표 기준
export const ITEMS = [
  ['200','211','배추'], ['200','231','무'], ['200','245','양파'], ['200','246','대파'],
  ['200','258','깐마늘'], ['200','232','당근'], ['200','212','양배추'], ['200','223','오이'],
  ['200','225','토마토'], ['200','242','풋고추'], ['200','214','상추'], ['100','152','감자'],
  ['400','411','사과'], ['400','412','배'],
];
// 품종이 여러 개인 품목은 대표 품종을 고정 (나머지는 최신일 기준 가장 많은 품종 자동 선택)
export const PREF = { '246':'대파', '242':'청양고추', '223':'다다기계통', '214':'적', '411':'후지', '232':'무세척(국산)' };

const BASE = 'https://apis.data.go.kr/B552845/perDay/price';
const DAY = 864e5;
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, '');
const kst = () => new Date(Date.now() + 9 * 3600e3);
const toDate = s => new Date(`${s.slice(0,4)}-${s.slice(4,6)}-${s.slice(6,8)}T00:00:00Z`);
const avg = a => Math.round(a.reduce((s, x) => s + x, 0) / a.length);

async function pull(ctg, item, from, to) {
  let all = [], page = 1;
  for (;;) {
    const url = `${BASE}?serviceKey=${KEY}&pageNo=${page}&numOfRows=1000&returnType=json`
      + `&cond%5Bexmn_ymd%3A%3AGTE%5D=${from}&cond%5Bexmn_ymd%3A%3ALTE%5D=${to}`
      + `&cond%5Bctgry_cd%3A%3AEQ%5D=${ctg}&cond%5Bitem_cd%3A%3AEQ%5D=${item}`
      + `&cond%5Bse_cd%3A%3AEQ%5D=02`;                // 02 = 중도매
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} (${item})`);
    const j = await res.json();
    const head = j.response?.header;
    if (head?.resultCode !== '0') throw new Error(`API 오류 ${head?.resultCode} ${head?.resultMsg} (${item})`);
    const body = j.response.body;
    const rows = body.items?.item || [];
    all = all.concat(rows);
    if (all.length >= body.totalCount || rows.length === 0) break;
    page++;
  }
  return all;
}

export function summarize([ctg, code, name], recentRows, lastYearRows) {
  const rec = recentRows.filter(x => x.se_cd === '02' && x.grd_cd === '04'); // 04 = 상품
  if (!rec.length) return null;
  const latestD = rec.map(x => x.exmn_ymd).sort().pop();
  let vr = PREF[code];
  if (!vr) {
    const cnt = {};
    rec.filter(x => x.exmn_ymd === latestD).forEach(x => { cnt[x.vrty_nm] = (cnt[x.vrty_nm] || 0) + 1; });
    vr = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
  }
  const rows = rec.filter(x => x.vrty_nm === vr);
  const unit = rows[0].unit_sz + (/[a-z가-힣]/.test(rows[0].unit_sz) ? '' : rows[0].unit);
  const byD = {};
  rows.forEach(x => { (byD[x.exmn_ymd] ||= []).push(+x.exmn_dd_prc); });
  const series = Object.keys(byD).sort().map(d => ({ d, p: avg(byD[d]) }));
  const last = series.at(-1);
  const at = days => { const t = toDate(last.d) - days * DAY; const c = series.filter(s => toDate(s.d) <= t); return c.at(-1) || null; };

  const ly = lastYearRows.filter(x => x.se_cd === '02' && x.grd_cd === '04');
  let lyRows = ly.filter(x => x.vrty_nm === vr);
  if (!lyRows.length) {                              // 1년 전엔 품종 이름이 다를 수 있음 (예: 고랭지 → 가을)
    const cnt = {}; ly.forEach(x => { cnt[x.vrty_nm] = (cnt[x.vrty_nm] || 0) + 1; });
    const v2 = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0]?.[0];
    lyRows = ly.filter(x => x.vrty_nm === v2);
  }
  const lyByD = {}; lyRows.forEach(x => { (lyByD[x.exmn_ymd] ||= []).push(+x.exmn_dd_prc); });
  const target = toDate(last.d) - 365 * DAY;
  const lyD = Object.keys(lyByD).sort((a, b) => Math.abs(toDate(a) - target) - Math.abs(toDate(b) - target))[0];

  return {
    code, ctg, name, variety: vr, grade: '상품', unit,
    latest: last, prev: series.at(-2) || null, week: at(7), month: at(30),
    lastYear: lyD ? { d: lyD, p: avg(lyByD[lyD]) } : null,
    series: series.slice(-31),
    markets: rows.filter(x => x.exmn_ymd === last.d).map(x => ({ m: x.mrkt_nm, r: x.sgg_nm, p: +x.exmn_dd_prc })).sort((a, b) => a.p - b.p),
  };
}

// 알림 대상: 전일 대비 ±5% 이상 움직인 품목 (푸시 발송 서버가 이 목록을 사용)
export function movers(items, threshold = 5) {
  return items.filter(i => i.prev).map(i => ({ code: i.code, name: i.name, pct: +((i.latest.p - i.prev.p) / i.prev.p * 100).toFixed(1) }))
    .filter(m => Math.abs(m.pct) >= threshold);
}

async function main() {
  const now = kst();
  const from = ymd(new Date(now - 45 * DAY)), to = ymd(now);
  const fromY = ymd(new Date(now - 372 * DAY)), toY = ymd(new Date(now - 358 * DAY));
  const items = [];
  for (const it of ITEMS) {
    try {
      const s = summarize(it, await pull(it[0], it[1], from, to), await pull(it[0], it[1], fromY, toY));
      if (s) items.push(s); else console.warn(`데이터 없음: ${it[2]}`);
    } catch (e) { console.warn(`실패: ${it[2]} - ${e.message}`); }
  }
  if (!items.length) throw new Error('수집된 품목이 없습니다. 기존 파일을 유지합니다.');
  const data = {
    generatedAt: new Date().toISOString(),
    source: '한국농수산식품유통공사_일별 도,소매 가격정보 (공공데이터포털)',
    basis: '전국 공영도매시장 중도매인 판매가격, 상품 등급, 시장 평균',
    items, movers: movers(items),
  };
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(data));
  console.log(`저장: ${OUT} · ${items.length}개 품목 · 기준일 ${items[0].latest.d} · 급변 ${data.movers.length}개`);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('collect.mjs')) {
  main().catch(e => { console.error(e.message); process.exit(1); });
}
