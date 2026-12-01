// 앱인토스 SDK 기능을 안전하게 감싸는 모듈.
// 토스 앱 밖(일반 브라우저)이나 구버전 토스 앱에서도 화면이 깨지지 않도록 모든 호출에 대체 동작을 둔다.
import { Storage, TossAds, Notification, User, isMinVersionSupported } from '@apps-in-toss/web-framework';

// ── 설정값 ───────────────────────────────────────────
export const CONFIG = {
  dataUrl: 'https://youjh01.github.io/nongsise/data/prices.json',
  // 개발 중에는 테스트 광고 ID. 출시 전 콘솔에서 만든 광고 그룹 ID로 바꾼다 (자연 유입 500명 이후 생성 가능).
  bannerAdGroupId: 'ait-ad-test-banner-id',
  // 콘솔 푸시알림 > 기능성 캠페인 '가격 변동 알림' 템플릿 코드. 문구 검수 승인 후 입력.
  // 비어 있으면 동의 화면 없이 기기 설정만 저장한다.
  priceAlertTemplateCode: '',
};

const safe = (fn, fallback) => { try { return fn(); } catch (e) { return fallback; } };

// ── 저장소: 앱인토스 Storage → 실패 시 localStorage → 메모리 ──
const MEM = {};
export const store = {
  async get(k) {
    try { const v = await Storage.getItem(k); if (v !== undefined) return v; } catch (e) {}
    try { return localStorage.getItem(k); } catch (e) { return k in MEM ? MEM[k] : null; }
  },
  async set(k, v) {
    try { await Storage.setItem(k, v); return; } catch (e) {}
    try { localStorage.setItem(k, v); } catch (e) { MEM[k] = v; }
  },
};

// ── 배너 광고: 토스 앱 5.241.0 이상 + SDK 지원 시에만 ──
let adsReady = false;
export function initAds() {
  const ok = safe(() => isMinVersionSupported({ android: '5.241.0', ios: '5.241.0' }) && TossAds.initialize.isSupported(), false);
  if (!ok) return;
  try {
    TossAds.initialize({ callbacks: { onInitialized: () => { adsReady = true; }, onInitializationFailed: () => { adsReady = false; } } });
  } catch (e) {}
}
export function attachBanner(el) {
  if (!el) return () => {};
  const ok = safe(() => TossAds.attachBanner.isSupported(), false);
  if (!ok) { el.remove(); return () => {}; }
  try {
    const r = TossAds.attachBanner(CONFIG.bannerAdGroupId, el, {
      theme: 'auto', variant: 'card',
      callbacks: { onNoFill: () => el.remove(), onAdFailedToRender: () => el.remove() },
    });
    return () => safe(() => r.destroy());
  } catch (e) { el.remove(); return () => {}; }
}
export const adsInitialized = () => adsReady;

// ── 가격 변동 알림 동의 + 익명 키 ──
// 반환: 'agreed' | 'rejected' | 'unsupported'
export function requestPriceAlertAgreement() {
  return new Promise((resolve) => {
    const code = CONFIG.priceAlertTemplateCode;
    const supported = code && safe(() => Notification.requestAgreement.isSupported(), false);
    if (!supported) return resolve('unsupported');
    let cleanup = () => {};
    try {
      cleanup = Notification.requestAgreement({
        options: { templateCode: code },
        onEvent: ({ type }) => { cleanup(); resolve(type === 'agreementRejected' ? 'rejected' : 'agreed'); },
        onError: () => { cleanup(); resolve('unsupported'); },
      });
    } catch (e) { resolve('unsupported'); }
  });
}

// 푸시 발송 서버가 사용자를 구분할 익명 키(hash). 로그인 없이 발급된다.
export async function getAnonKey() {
  const ok = safe(() => User.getAnonymousKey.isSupported(), false);
  if (!ok) return null;
  try { const r = await User.getAnonymousKey(); return r && r.type === 'HASH' ? r.hash : null; } catch (e) { return null; }
}

// TODO(푸시 서버): 알림을 켠 사용자의 { anonKey, 품목코드[] } 를 서버에 등록해야 실제 발송이 된다.
//  - 발송: 앱인토스 스마트 발송 API (mTLS 인증서 필요), x-anon-key 헤더 사용
//  - 대상: collector가 만든 prices.json 의 movers(전일 대비 ±5%) 와 사용자 관심 품목의 교집합
export async function registerAlert(/* anonKey, codes */) { return false; }
