// EventAI Pro 신규 기능 테스트 — ⚡ 필요 전력(kW) · 🚚 설치/철수 시간 · ⏱️ 진행표·큐시트 초안
// 실행: node --test tests/   (work/eventai-pro 에서)
// 웹(src/App.jsx)과 피클 미니앱(../../mini-apps/eventai-pro-app/index.html)의 공통 순수 계산 구간을
// 그대로 읽어 VM에서 실행한 뒤 6개 프리셋·빈 견적·스태프 단독을 교차 검증한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_APP = path.resolve(__dirname, "../src/App.jsx");
const MINI_APP = path.resolve(__dirname, "../../../mini-apps/eventai-pro-app/index.html");

const DISCLAIMER = "※ 추정치이며 현장 설비·분전반 여건에 따라 변동됩니다";
const plain = (x) => JSON.parse(JSON.stringify(x));

function loadWeb() {
  const src = fs.readFileSync(WEB_APP, "utf8");
  const ctx = vm.createContext({});
  vm.runInContext(src.slice(src.indexOf("const EQUIPMENT_DB"), src.indexOf("function StageLayout")), ctx);
  return { src, ctx };
}
function loadMini() {
  if (!fs.existsSync(MINI_APP)) return null;
  const src = fs.readFileSync(MINI_APP, "utf8");
  const ctx = vm.createContext({});
  vm.runInContext(src.slice(src.indexOf("const EQUIPMENT_DB"), src.indexOf("const DEFAULT_FORM")), ctx);
  return { src, ctx };
}
const web = loadWeb();
const mini = loadMini();

function sliceBetween(src, startMarker, endMarker) {
  const a = src.indexOf(startMarker);
  const b = src.indexOf(endMarker, a);
  if (a < 0 || b < 0) throw new Error(`구간을 찾지 못함: ${startMarker} ~ ${endMarker}`);
  return src.slice(a, b).trimEnd();
}
const presetsOf = (ctx) => plain(vm.runInContext("({ presets: PRESETS, db: EQUIPMENT_DB })", ctx)).presets;
const itemsFor = (ctx, key) => plain(vm.runInContext(`recommendForPreset(PRESETS.find(x => x.key === ${JSON.stringify(key)}))`, ctx));
const powerOf = (ctx, items, form) => plain(vm.runInContext("calcPower", ctx)(items, form));
const setupOf = (ctx, items, form) => plain(vm.runInContext("calcSetupTimes", ctx)(items, form));
const cueOf = (ctx, items, form) => plain(vm.runInContext("buildCueSheet", ctx)(form, items));

const webFormForPreset = (p) => ({
  eventName: "", eventType: p.eventType, date: "2026-12-29", duration: p.duration, audience: p.audience,
  budget: p.budget, locationTypes: [...p.locationTypes], locationDetail: "", theme: p.theme,
  specialRequests: p.specialNote, contactName: "", contactPhone: "", contactEmail: "",
});
const miniFormForPreset = (p) => ({
  eventName: "", eventType: p.eventType, date: "2026-12-29", duration: p.duration, audience: p.audience,
  budget: p.budget, theme: p.theme, specialNote: p.specialNote, locationTypes: [...p.locationTypes],
  locationName: "", contactName: "", contactPhone: "", contactEmail: "",
});
const EMPTY_FORM = {
  eventName: "", eventType: "기업 행사", date: "2026-12-29", duration: "하루(8시간)", audience: "300",
  budget: "", locationTypes: ["실내 컨벤션·전시장"], locationDetail: "", theme: "", specialRequests: "",
  contactName: "", contactPhone: "", contactEmail: "",
};
const STAFF_ONLY = (ctx) => plain(vm.runInContext("EQUIPMENT_DB.staff", ctx)).map((i) => ({ ...i, qty: 1 }));

// 실측 기준값 (2026-12-27 구현 시점)
const EXPECT_STATS = {
  corp:     { peak: 5.9,  load: 6,  recommended: 9.7,   supply: "기존 분전반",   genIncluded: false, genDetail: "실내 소규모 부하 — 현장 기존 분전반 용량·회로 수 확인 후 연결", installH: 3.5, teardownH: 3,   rehearsalH: 1.5, totalH: 16,   start: "10:00", setupStart: "05:00" },
  school:   { peak: 19.2, load: 19, recommended: 31.2,  supply: "100kW 발전차",  genIncluded: true,  genDetail: "견적에 발전기 포함 (필요 시 100kW 발전차 검토)", installH: 6,   teardownH: 4.5, rehearsalH: 2,   totalH: 20.5, start: "09:00", setupStart: "전일 14:00" },
  public:   { peak: 5.9,  load: 6,  recommended: 9.7,   supply: "기존 분전반",   genIncluded: false, genDetail: "실내 소규모 부하 — 현장 기존 분전반 용량·회로 수 확인 후 연결", installH: 3.5, teardownH: 3,   rehearsalH: 1.5, totalH: 16,   start: "10:00", setupStart: "05:00" },
  festival: { peak: 67.5, load: 68, recommended: 109.8, supply: "500kW 발전차", genIncluded: true,  genDetail: "견적에 발전기 포함 · 용량 부족 (500kW 발전차 검토)", installH: 7,   teardownH: 5,   rehearsalH: 3.5, totalH: 23.5, start: "15:00", setupStart: "전일 13:00" },
  concert:  { peak: 21.3, load: 21, recommended: 34.7,  supply: "100kW 발전차",  genIncluded: true,  genDetail: "견적에 발전기 포함 (필요 시 100kW 발전차 검토)", installH: 6,   teardownH: 4.5, rehearsalH: 3,   totalH: 21.5, start: "18:00", setupStart: "09:00" },
  expo:     { peak: 20.4, load: 20, recommended: 33.2,  supply: "100kW 발전차",  genIncluded: true,  genDetail: "견적에 발전기 포함 (필요 시 100kW 발전차 검토)", installH: 6,   teardownH: 4.5, rehearsalH: 1.5, totalH: 20,   start: "10:00", setupStart: "전일 14:00" },
};

// ════════════════════════════════════════════════════════════════════════════
// 1. ⚡ 필요 전력 — 6개 프리셋 실측값 · 산식 · 발전차 규격(기존 분전반/100kW/500kW) 판정
// ════════════════════════════════════════════════════════════════════════════
test("전력: 6개 프리셋 실측값(피크 · 장비 부하 정수 · 설계 부하 · 전원 규격 · 발전기 안내) 일치", () => {
  for (const p of presetsOf(web.ctx)) {
    const items = itemsFor(web.ctx, p.key);
    const pw = powerOf(web.ctx, items, webFormForPreset(p));
    const exp = EXPECT_STATS[p.key];
    assert.equal(pw.peakKw, exp.peak, `${p.key} peakKw`);
    assert.equal(pw.loadKw, exp.load, `${p.key} loadKw`);
    assert.equal(pw.recommendedKw, exp.recommended, `${p.key} recommendedKw`);
    assert.equal(pw.supplyLabel, exp.supply, `${p.key} supplyLabel`);
    assert.equal(pw.generatorIncluded, exp.genIncluded, `${p.key} generatorIncluded`);
    assert.equal(pw.generator.detail, exp.genDetail, `${p.key} generator detail`);
    assert.equal(pw.disclaimer, DISCLAIMER, `${p.key} disclaimer`);
  }
});

test("전력: 산식 = 피크 합계 × 안전 여유율 1.3 ÷ 역률 0.8 (0.1kW 올림) · 장비 부하 정수 · 품목별 추정치 합과 일치", () => {
  const itemPowerKw = vm.runInContext("itemPowerKw", web.ctx);
  const isStaff = vm.runInContext("isStaffItem", web.ctx);
  for (const p of presetsOf(web.ctx)) {
    const items = itemsFor(web.ctx, p.key);
    const raw = items.reduce((s, e) => s + itemPowerKw(e) * e.qty, 0);
    const pw = powerOf(web.ctx, items, webFormForPreset(p));
    assert.ok(Math.abs(pw.peakKw - raw) < 0.051, `${p.key} peak ≈ raw (${pw.peakKw} vs ${raw})`);
    assert.equal(pw.loadKw, Math.round(raw), `${p.key} loadKw = 반올림 정수`);
    assert.equal(pw.recommendedKw, Math.ceil(raw * 1.3 / 0.8 * 10 - 1e-9) / 10, `${p.key} recommendedKw 산식`);
    assert.ok(pw.recommendedKw >= pw.peakKw, `${p.key} 안전 여유`);
    assert.equal(pw.demandKw, undefined, `${p.key} 기존 동시사용률 80% 필드 제거`);
    assert.equal(pw.phase, undefined, `${p.key} 상 표기 제거(전원 규격으로 통일)`);
    // 카테고리 합 = 피크 합
    const catSum = Object.values(pw.catKw).reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(catSum - pw.peakKw) <= 0.11, `${p.key} catKw 합`);
    // 인력 37종은 전력 0kW
    for (const s of items.filter(isStaff)) assert.equal(itemPowerKw(s), 0, `인력 ${s.id} = 0kW`);
  }
});

test("전력: 빈 견적 · 스태프 단독 37종 → 0kW · '전기 장비 없음' · 발전차 검토 대상 없음", () => {
  for (const [name, list] of [["empty", []], ["staffOnly", STAFF_ONLY(web.ctx)]]) {
    const pw = powerOf(web.ctx, list, EMPTY_FORM);
    assert.equal(pw.peakKw, 0, name);
    assert.equal(pw.loadKw, 0, name);
    assert.equal(pw.recommendedKw, 0, name);
    assert.equal(pw.supplyKey, "none", name);
    assert.equal(pw.supplyLabel, "전기 장비 없음", name);
    assert.equal(pw.generator.status, "none", name);
    assert.equal(pw.generator.needed, false, name);
    assert.equal(pw.disclaimer, DISCLAIMER, name);
  }
});

test("전력: 미등록 품목은 카테고리 기본값(LED ㎡당 0.4kW · 음향 0.1kW)으로 추정", () => {
  const led = { id: "x-led", name: "합성 LED", unit: "㎡", unitPrice: 1, category: "video", tag: "LED전광판", isLED: true, qty: 10 };
  const spk = { id: "x-spk", name: "합성 스피커", unit: "개", unitPrice: 1, category: "sound", tag: "기타", qty: 10 };
  const pw = powerOf(web.ctx, [led, spk], EMPTY_FORM);
  assert.equal(pw.peakKw, 5); // 4 + 1
  assert.equal(pw.loadKw, 5);
  assert.equal(pw.recommendedKw, 8.2); // 5 × 1.3 ÷ 0.8 = 8.125 → 0.1 올림
  assert.equal(pw.supplyLabel, "기존 분전반");
  const small = powerOf(web.ctx, [spk], EMPTY_FORM);
  assert.equal(small.peakKw, 1);
  assert.equal(small.loadKw, 1);
  assert.equal(small.recommendedKw, 1.7); // 1.625 → 0.1 올림
  assert.equal(small.supplyLabel, "기존 분전반");
});

test("전력: 전원 규격 매핑 — 실내 소규모=기존 분전반 / 중형·야외=100kW 발전차 / 100kW급 초과·대형 야외 3,000명↑=500kW 발전차", () => {
  const bigLight = { id: "li01", name: "Robe BMFL WashBeam", unit: "대", unitPrice: 1, category: "lighting", tag: "프리미엄무빙", qty: 20 }; // 피크 24kW → 설계 39kW
  const out = powerOf(web.ctx, [bigLight], { ...EMPTY_FORM, locationTypes: ["야외 공원·광장"] });
  assert.equal(out.supplyLabel, "100kW 발전차");
  assert.equal(out.generator.needed, true);
  assert.equal(out.generator.detail, "야외 행사 — 100kW 발전차 1대 기준");
  const ind = powerOf(web.ctx, [bigLight], { ...EMPTY_FORM, locationTypes: ["실내 공연장"] });
  assert.equal(ind.supplyLabel, "100kW 발전차");
  assert.equal(ind.generator.detail, "중형 행사 — 100kW 발전차 1대 기준");
  // 같은 소형 부하라도 야외면 100kW 발전차
  const spk = { id: "x-spk", name: "합성 스피커", unit: "개", unitPrice: 1, category: "sound", tag: "기타", qty: 10 };
  assert.equal(powerOf(web.ctx, [spk], EMPTY_FORM).supplyLabel, "기존 분전반");
  assert.equal(powerOf(web.ctx, [spk], { ...EMPTY_FORM, locationTypes: ["야외 공원·광장"] }).supplyLabel, "100kW 발전차");
  // 100kW급 초과: li01 60대 = 72kW → 설계 117kW
  const hugeLight = { ...bigLight, qty: 60 };
  const huge = powerOf(web.ctx, [hugeLight], EMPTY_FORM);
  assert.equal(huge.supplyLabel, "500kW 발전차");
  assert.equal(huge.generator.detail, "초대형 행사 — 500kW 발전차 기준");
  // 대형 야외 3,000명↑ 고부하(설계 50kW↑, 100kW 이하라도) → 500kW 발전차 / 실내면 100kW 발전차
  const midLight = { ...bigLight, qty: 30 }; // 피크 36kW → 설계 58.5kW
  assert.equal(powerOf(web.ctx, [midLight], { ...EMPTY_FORM, audience: "3000", locationTypes: ["야외 공원·광장"] }).supplyLabel, "500kW 발전차");
  assert.equal(powerOf(web.ctx, [midLight], { ...EMPTY_FORM, audience: "3000", locationTypes: ["실내 공연장"] }).supplyLabel, "100kW 발전차");
});

test("전력: 견적에 발전기 포함 시 — 용량 충분이면 '견적에 발전기 포함 (필요 시 OO 발전차 검토)', 부족하면 '용량 부족'", () => {
  const bigLight = { id: "li01", name: "Robe BMFL WashBeam", unit: "대", unitPrice: 1, category: "lighting", tag: "프리미엄무빙", qty: 20 }; // 설계 39kW
  const st15 = { id: "st15", name: "발전기 100kVA", unit: "대", unitPrice: 1, category: "stage", tag: "전원·전기", qty: 1 }; // 80kW
  const st16 = { id: "st16", name: "발전기 60kVA", unit: "대", unitPrice: 1, category: "stage", tag: "전원·전기", qty: 1 }; // 48kW
  const ok = powerOf(web.ctx, [bigLight, st15], { ...EMPTY_FORM, locationTypes: ["야외 공원·광장"] });
  assert.equal(ok.generatorIncluded, true);
  assert.equal(ok.generator.needed, false);
  assert.equal(ok.generator.detail, "견적에 발전기 포함 (필요 시 100kW 발전차 검토)");
  // 60kVA(48kW) + 설계 117kW(li01 60대) → 부족 → 500kW 발전차 검토
  const under = powerOf(web.ctx, [{ ...bigLight, qty: 60 }, st16], EMPTY_FORM);
  assert.equal(under.generatorIncluded, true);
  assert.equal(under.generator.needed, true);
  assert.equal(under.generator.detail, "견적에 발전기 포함 · 용량 부족 (500kW 발전차 검토)");
});

// ════════════════════════════════════════════════════════════════════════════
// 2. 🚚 설치·철수 예상 시간 · 권장 대관 시간
// ════════════════════════════════════════════════════════════════════════════
test("설치시간: 6개 프리셋 실측값(설치 · 철수 · 리허설 · 총 대관) 일치", () => {
  for (const p of presetsOf(web.ctx)) {
    const items = itemsFor(web.ctx, p.key);
    const st = setupOf(web.ctx, items, webFormForPreset(p));
    const exp = EXPECT_STATS[p.key];
    assert.equal(st.empty, false, p.key);
    assert.equal(st.installH, exp.installH, `${p.key} installH`);
    assert.equal(st.teardownH, exp.teardownH, `${p.key} teardownH`);
    assert.equal(st.rehearsalH, exp.rehearsalH, `${p.key} rehearsalH`);
    assert.equal(st.eventH, 8, `${p.key} eventH`);
    assert.equal(st.totalH, exp.totalH, `${p.key} totalH`);
    assert.equal(st.totalH, Math.round((st.installH + st.rehearsalH + st.eventH + st.teardownH) * 10) / 10, `${p.key} 합 항등식`);
    assert.equal(st.totalH, exp.installH + exp.rehearsalH + 8 + exp.teardownH, `${p.key} total = 합`);
    assert.ok(st.installH >= 1.5 && st.teardownH >= 1, `${p.key} 최소 시간`);
    assert.equal(st.installH * 2, Math.round(st.installH * 2), `${p.key} 설치 0.5h 단위`);
    assert.equal(st.teardownH * 2, Math.round(st.teardownH * 2), `${p.key} 철수 0.5h 단위`);
    assert.ok(st.teardownH <= st.installH, `${p.key} 철수 ≤ 설치`);
  }
});

test("설치시간: 빈 견적 · 스태프 단독(37종) → empty · 설치/철수 0시간 · 안내 문구", () => {
  for (const [name, list] of [["empty", []], ["staffOnly", STAFF_ONLY(web.ctx)]]) {
    const st = setupOf(web.ctx, list, EMPTY_FORM);
    assert.equal(st.empty, true, name);
    assert.equal(st.installH, 0, name);
    assert.equal(st.teardownH, 0, name);
    assert.equal(st.totalH, 0, name);
    assert.ok(st.note.includes("장비가 없어"), `${name} note`);
  }
});

test("설치시간: 기술 인력(태그 인력)이 없으면 기본 2명 기준 · crewMissing 안내 · 행사 기간별 본행사 시간 파싱", () => {
  const items = itemsFor(web.ctx, "corp").filter((e) => e.tag !== "인력");
  const st = setupOf(web.ctx, items, webFormForPreset(presetsOf(web.ctx).find((p) => p.key === "corp")));
  assert.equal(st.crew, 0);
  assert.equal(st.crewMissing, true);
  assert.ok(st.installH >= 1.5);
  const p = vm.runInContext("parseEventHours", web.ctx);
  assert.equal(p("반나절(4시간)"), 4);
  assert.equal(p("하루(8시간)"), 8);
  assert.equal(p("1박2일"), 16);
  assert.equal(p("2박3일"), 24);
  assert.equal(p("3박4일 이상"), 32);
  const half = setupOf(web.ctx, itemsFor(web.ctx, "corp"), { ...webFormForPreset(presetsOf(web.ctx)[0]), duration: "반나절(4시간)" });
  assert.equal(half.eventH, 4);
  assert.equal(half.totalH, Math.round((half.installH + half.rehearsalH + 4 + half.teardownH) * 10) / 10);
});

// ════════════════════════════════════════════════════════════════════════════
// 3. ⏱️ 진행표·큐시트 초안
// ════════════════════════════════════════════════════════════════════════════
test("큐시트: 6개 프리셋 — 6단계(셋업→리허설→오프닝→본행사→마무리→철수) 순서 · 시간대 · 시작 시각", () => {
  const kinds = ["setup", "rehearsal", "opening", "main", "closing", "teardown"];
  const titles = ["셋업", "리허설", "오프닝", "본행사", "마무리", "철수"];
  for (const p of presetsOf(web.ctx)) {
    const items = itemsFor(web.ctx, p.key);
    const form = webFormForPreset(p);
    const cue = cueOf(web.ctx, items, form);
    const st = setupOf(web.ctx, items, form);
    const exp = EXPECT_STATS[p.key];
    assert.equal(cue.empty, false, p.key);
    assert.deepEqual(cue.blocks.map((b) => b.kind), kinds, `${p.key} kinds`);
    assert.deepEqual(cue.blocks.map((b) => b.title), titles, `${p.key} titles`);
    assert.equal(cue.startLabel, exp.start, `${p.key} startLabel`);
    assert.equal(cue.blocks[0].start, exp.setupStart, `${p.key} 셋업 시작`);
    assert.equal(cue.blocks[1].end, exp.start, `${p.key} 리허설 종료 = 본행사 시작`);
    assert.equal(cue.blocks[2].start, exp.start, `${p.key} 오프닝 시작 = 본행사 시작`);
    const sumH = cue.blocks.reduce((s, b) => s + b.hours, 0);
    assert.equal(sumH, st.totalH, `${p.key} 블록 시간 합 = 총 대관 시간`);
    for (const b of cue.blocks) {
      assert.ok(b.cues.length >= 1, `${p.key} ${b.kind} 큐 항목`);
      assert.ok(b.timeLabel.includes("–") && b.hours > 0, `${p.key} ${b.kind} timeLabel`);
      for (const c of b.cues) assert.ok(c.time && c.text, `${p.key} ${b.kind} cue`);
    }
    assert.ok(cue.text.startsWith("[EventAI Pro 진행표·큐시트 초안]"), `${p.key} text 머리말`);
    for (const t of titles) assert.ok(cue.text.includes(`■ ${t} `), `${p.key} text ${t}`);
    assert.ok(cue.text.includes("※ 자동 생성 초안입니다."), `${p.key} text 안내`);
    assert.ok(cue.text.includes(`총 ${st.totalH}시간`), `${p.key} text 총 시간`);
  }
});

test("큐시트: 빈 견적 · 스태프 단독 → empty(블록 0 · 안내 문구) / 행사 유형별 오프닝·본행사 내용 반영", () => {
  for (const list of [[], STAFF_ONLY(web.ctx)]) {
    const cue = cueOf(web.ctx, list, EMPTY_FORM);
    assert.equal(cue.empty, true);
    assert.equal(cue.blocks.length, 0);
    assert.equal(cue.text, "");
    assert.ok(cue.note.includes("장비 구성이 없어"));
  }
  const corp = cueOf(web.ctx, itemsFor(web.ctx, "corp"), webFormForPreset(presetsOf(web.ctx).find((p) => p.key === "corp")));
  assert.ok(corp.blocks.find((b) => b.kind === "opening").cues.some((c) => c.text.includes("대표 인사말")));
  const festival = cueOf(web.ctx, itemsFor(web.ctx, "festival"), webFormForPreset(presetsOf(web.ctx).find((p) => p.key === "festival")));
  assert.ok(festival.blocks.find((b) => b.kind === "main").cues.some((c) => c.text.includes("초청 가수")));
  assert.ok(festival.blocks.find((b) => b.kind === "setup").cues.some((c) => c.text.includes("LED 전광판")));
  assert.ok(festival.blocks.find((b) => b.kind === "setup").cues.some((c) => c.text.includes("발전기")));
  assert.ok(festival.blocks.find((b) => b.kind === "teardown").cues.some((c) => c.text.includes("역순 분해")));
  // 교차 자정: 콘서트 철수는 익일 표기
  const concert = cueOf(web.ctx, itemsFor(web.ctx, "concert"), webFormForPreset(presetsOf(web.ctx).find((p) => p.key === "concert")));
  assert.ok(concert.blocks.find((b) => b.kind === "teardown").timeLabel.includes("익일"));
});

// ════════════════════════════════════════════════════════════════════════════
// 4. 웹 UI·요약문 반영 (견적 복사 / 기획 요약 / 지표 카드 / 큐시트 카드)
// ════════════════════════════════════════════════════════════════════════════
function webTexts(form, equipment, note = "") {
  const sumSrc = sliceBetween(web.src, "const buildQuoteSummary = () => {", "const copyQuote = async () => {");
  const planSrc = sliceBetween(web.src, "const buildLocalPlan = () => {", "const ctaBar = (");
  const script = `(() => {
    const form = ${JSON.stringify(form)};
    const equipment = ${JSON.stringify(equipment)};
    const quoteNote = ${JSON.stringify(note)};
    const costs = calcCosts(equipment);
    const transport = costs.transport, install = costs.install, grandTotal = costs.grandTotal;
    ${sumSrc}
    ${planSrc}
    return { summary: buildQuoteSummary(), plan: buildLocalPlan() };
  })()`;
  return plain(vm.runInContext(script, web.ctx));
}

test("웹 견적 요약문: 6개 프리셋에 ⚡ 전원(발전차 규격)·🚚 설치/철수 한 줄이 calcPower·calcSetupTimes 값과 일치", () => {
  for (const p of presetsOf(web.ctx)) {
    const items = itemsFor(web.ctx, p.key);
    const form = webFormForPreset(p);
    const pw = powerOf(web.ctx, items, form);
    const st = setupOf(web.ctx, items, form);
    const { summary } = webTexts(form, items, "VAT 별도");
    const pLine = summary.split("\n").find((l) => l.startsWith("⚡ 전원:"));
    const sLine = summary.split("\n").find((l) => l.startsWith("🚚 설치 "));
    assert.ok(pLine, `${p.key} 전원 줄`);
    assert.ok(sLine, `${p.key} 설치 줄`);
    const expectPower = `⚡ 전원: ${pw.supplyLabel} (장비 부하 약 ${pw.loadKw} kW)${pw.generatorIncluded ? ` · ${pw.generator.detail}` : ""}`;
    assert.equal(pLine, expectPower, `${p.key} 전원 내용`);
    assert.ok(sLine.includes(`설치 ${st.installH}시간`) && sLine.includes(`철수 ${st.teardownH}시간`) && sLine.includes(`권장 대관 ${st.totalH}시간`) && sLine.includes(st.rentalLabel), `${p.key} 설치 내용: ${sLine}`);
  }
});

test("웹 견적 요약문: 스태프 단독은 '전기 장비 없음' 안내 / 빈 견적은 전원·설치 줄 없음", () => {
  const staff = STAFF_ONLY(web.ctx);
  const { summary } = webTexts(webFormForPreset(presetsOf(web.ctx)[0]), staff, "");
  assert.ok(summary.includes("⚡ 전원: 전기 장비 없음"));
  assert.ok(summary.includes("🚚 설치·철수: 장비 없음"));
  const empty = webTexts(webFormForPreset(presetsOf(web.ctx)[0]), [], "");
  assert.ok(!empty.summary.includes("⚡ 전원:"));
  assert.ok(!empty.summary.includes("🚚 설치"));
});

test("웹 기획 요약문: 7. 전력·설치 시간 / 8. 진행표·큐시트 초안 섹션 + 추정치 안내 문구", () => {
  for (const p of presetsOf(web.ctx)) {
    const items = itemsFor(web.ctx, p.key);
    const form = webFormForPreset(p);
    const pw = powerOf(web.ctx, items, form);
    const st = setupOf(web.ctx, items, form);
    const { plan } = webTexts(form, items, "");
    assert.ok(plan.includes("## 7. 전력·설치 시간 (추정)"), `${p.key} 섹션 7`);
    assert.ok(plan.includes("## 8. 진행표·큐시트 초안"), `${p.key} 섹션 8`);
    assert.ok(plan.includes(`- 전원: ${pw.supplyLabel} (장비 부하 약 ${pw.loadKw} kW)`), `${p.key} 전원`);
    assert.ok(plan.includes(`- 전원 안내: ${pw.generator.detail}`), `${p.key} 전원 안내`);
    assert.ok(!plan.includes("동시 사용률") && !plan.includes("역률") && !plan.includes("암페어"), `${p.key} 계산 설명 비노출`);
    assert.ok(plan.includes(`설치 ${st.installH}시간 / 철수 ${st.teardownH}시간`), `${p.key} 설치`);
    assert.ok(plan.includes(DISCLAIMER), `${p.key} 안내 문구`);
    for (const t of ["셋업", "리허설", "오프닝", "본행사", "마무리", "철수"]) assert.ok(plan.includes(`- ${t} `), `${p.key} 큐시트 ${t}`);
  }
});

test("웹 UI: 견적 결과 상단 2칸 지표 카드(전원 규격·설치/철수)·안내 문구 · 기획 요약 탭 큐시트 카드·복사 버튼", () => {
  assert.ok(web.src.includes('data-kpi="power"'), "전원 지표 카드");
  assert.ok(web.src.includes('data-kpi="setup"'), "설치/철수 지표 카드");
  assert.ok(web.src.includes("gridTemplateColumns:\"repeat(auto-fit,minmax(155px,1fr))\""), "2칸(auto-fit) 지표 그리드");
  assert.ok(web.src.includes("{power.supplyLabel}"), "KPI 큰 글씨 = 발전차 규격/기존 분전반");
  assert.ok(web.src.includes("장비 부하 약 {power.loadKw} kW"), "보조 줄 = 장비 부하 정수 kW");
  assert.ok(web.src.includes("{power.disclaimer}"), "화면에 추정치 안내 문구 표시");
  assert.ok(web.src.includes(`const POWER_DISCLAIMER = "${DISCLAIMER}"`), "안내 문구 상수");
  assert.ok(!web.src.includes("동시 80%") && !web.src.includes("안전 130%") && !web.src.includes("암페어") && !web.src.includes("3상 약"), "계산·암페어 설명 비노출");
  assert.ok(!web.src.includes("power.recommendedKw") && !web.src.includes("power.phase"), "설계 부하·상 표기를 화면에 사용하지 않음");
  assert.ok(web.src.includes("⏱️ 진행표·큐시트 초안"), "큐시트 카드 제목");
  assert.ok(web.src.includes("📋 큐시트 복사") && web.src.includes("const copyCue = async () => {"), "큐시트 복사 버튼·핸들러");
  assert.ok(web.src.includes("CUE_BLOCK_BG[b.kind]"), "큐시트 블록 색");
  // 스텔스 원칙: 화면·견적서에 업체·대표·지역·연락처 노출 0건 (사토시 나카모토 원칙)
  for (const bad of ["펄스", "Pulse", "pulse", "배영근", "영근", "둔산", "대전", "서구", "010-5248", "0105248", "jabezbae@", "@naver.com", "tel:", "sms:", "mailto:"]) {
    assert.ok(!web.src.includes(bad), `웹에 '${bad}' 0건`);
  }
  assert.ok(web.src.includes("EventAI Pro"));
  assert.ok(web.src.includes("행사 표준 견적 계산기"));
  assert.ok(!web.src.includes("피클"));
});

// ════════════════════════════════════════════════════════════════════════════
// 5. 피클 미니앱 버전 — 동일 계산 · 요약문 · 기획 요약 탭 큐시트 · 개인정보 0건
// ════════════════════════════════════════════════════════════════════════════
function miniSummary(form, items, note = "") {
  const sumSrc = sliceBetween(mini.src, "function buildSummaryText() {", "function copyQuoteText() {");
  const script = `(() => {
    function fmt(n) { return (Number(n) || 0).toLocaleString("ko-KR"); }
    const state = { form: ${JSON.stringify(form)}, items: ${JSON.stringify(items)}, note: ${JSON.stringify(note)} };
    function calcTotals() { const c = calcCosts(state.items); const grand = Math.round(c.grandTotal * 1.1); return { equipCost: c.equip, staffCost: c.staff, logCost: c.transport, setupCost: c.install, subtotal: c.grandTotal, vat: grand - c.grandTotal, grand }; }
    ${sumSrc}
    return buildSummaryText();
  })()`;
  return String(vm.runInContext(script, mini.ctx));
}
function miniPlanHTML(form, items) {
  const planSrc = sliceBetween(mini.src, "function renderPlanTab() {", "function renderQuoteTab(totals) {");
  const script = `(() => {
    function fmt(n) { return (Number(n) || 0).toLocaleString("ko-KR"); }
    function esc(s) { return String(s || "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }
    const state = { form: ${JSON.stringify(form)}, items: ${JSON.stringify(items)}, note: "" };
    function calcTotals() { const c = calcCosts(state.items); const grand = Math.round(c.grandTotal * 1.1); return { equipCost: c.equip, staffCost: c.staff, logCost: c.transport, setupCost: c.install, subtotal: c.grandTotal, vat: grand - c.grandTotal, grand }; }
    ${planSrc}
    return renderPlanTab();
  })()`;
  return String(vm.runInContext(script, mini.ctx));
}

test("미니앱: 전력·설치시간·큐시트 계산이 6개 프리셋 + 스태프 단독 + 빈 견적에서 웹과 완전 동일", { skip: !mini }, () => {
  const cases = presetsOf(mini.ctx).map((p) => [p.key, itemsFor(mini.ctx, p.key), webFormForPreset(p)]);
  cases.push(["staffOnly", STAFF_ONLY(mini.ctx), EMPTY_FORM]);
  cases.push(["empty", [], EMPTY_FORM]);
  for (const [key, items, form] of cases) {
    assert.deepEqual(powerOf(mini.ctx, items, form), powerOf(web.ctx, items, form), `${key} 전력 웹/미니 동일`);
    assert.deepEqual(setupOf(mini.ctx, items, form), setupOf(web.ctx, items, form), `${key} 설치시간 웹/미니 동일`);
    assert.deepEqual(cueOf(mini.ctx, items, form), cueOf(web.ctx, items, form), `${key} 큐시트 웹/미니 동일`);
  }
});

test("미니앱 견적 요약문(buildSummaryText): 6개 프리셋에 전원(발전차 규격)·설치 줄 반영 · 스태프 단독 '전기 장비 없음'", { skip: !mini }, () => {
  for (const p of presetsOf(mini.ctx)) {
    const items = itemsFor(mini.ctx, p.key);
    const form = miniFormForPreset(p);
    const pw = powerOf(mini.ctx, items, form);
    const st = setupOf(mini.ctx, items, form);
    const text = miniSummary(form, items, "VAT 별도");
    const expectPower = `⚡ 전원: ${pw.supplyLabel} (장비 부하 약 ${pw.loadKw} kW)${pw.generatorIncluded ? ` · ${pw.generator.detail}` : ""}`;
    assert.ok(text.includes(expectPower), `${p.key} 전원 줄: ${expectPower}`);
    assert.ok(text.includes(`🚚 설치 ${st.installH}시간 / 철수 ${st.teardownH}시간 · 리허설 포함 권장 대관 ${st.totalH}시간 (${st.rentalLabel})`), `${p.key} 설치 줄`);
  }
  const staffText = miniSummary(miniFormForPreset(presetsOf(mini.ctx)[0]), STAFF_ONLY(mini.ctx), "");
  assert.ok(staffText.includes("⚡ 전원: 전기 장비 없음"));
  assert.ok(staffText.includes("🚚 설치·철수: 장비 없음"));
});

test("미니앱 기획 요약 탭(renderPlanTab): 6개 프리셋에 큐시트 카드(6단계·복사 버튼)·스태프 단독은 안내 문구", { skip: !mini }, () => {
  for (const p of presetsOf(mini.ctx)) {
    const items = itemsFor(mini.ctx, p.key);
    const form = miniFormForPreset(p);
    const cue = cueOf(mini.ctx, items, webFormForPreset(p));
    const st = setupOf(mini.ctx, items, webFormForPreset(p));
    const html = miniPlanHTML(form, items);
    assert.ok(html.includes('id="cue-card"'), `${p.key} cue-card`);
    assert.ok(html.includes('id="btn-copy-cue"') && html.includes("📋 큐시트 복사"), `${p.key} 복사 버튼`);
    assert.ok(html.includes(`본행사 시작 <b>${cue.startLabel}</b> 가정`), `${p.key} 시작 시각 안내`);
    for (const b of cue.blocks) {
      assert.ok(html.includes(`>${b.icon} ${b.title}</span>`), `${p.key} ${b.title} 헤더`);
      assert.ok(html.includes(`${b.timeLabel} · ${b.hours}h`), `${p.key} ${b.title} 시간대`);
    }
    assert.ok(html.includes(`설치 ${st.installH}h + 리허설 ${st.rehearsalH}h + 본행사 ${st.eventH}h + 철수 ${st.teardownH}h = 총 ${st.totalH}h`), `${p.key} 시간 요약`);
    assert.ok(html.includes("※ 자동 생성 초안입니다."), `${p.key} 안내`);
  }
  const staffHtml = miniPlanHTML(miniFormForPreset(presetsOf(mini.ctx)[0]), STAFF_ONLY(mini.ctx));
  assert.ok(staffHtml.includes("장비 구성이 없어 진행표·큐시트 초안을 만들 수 없습니다."));
  assert.ok(!staffHtml.includes('id="btn-copy-cue"'));
});

test("미니앱 UI: 2칸 지표 카드(전원 규격·설치/철수)·추정치 안내 문구 · renderKpiCards · 큐시트 복사 핸들러", { skip: !mini }, () => {
  assert.ok(mini.src.includes('data-kpi="power"') && mini.src.includes('data-kpi="setup"'));
  assert.ok(mini.src.includes("function renderKpiCards() {"));
  assert.ok(mini.src.includes("${renderKpiCards()}"));
  assert.ok(mini.src.includes("${esc(pw.supplyLabel)}"), "KPI 큰 글씨 = 발전차 규격/기존 분전반");
  assert.ok(mini.src.includes("장비 부하 약 ${pw.loadKw} kW"), "보조 줄 = 장비 부하 정수 kW");
  assert.ok(mini.src.includes("${esc(pw.disclaimer)}") && mini.src.includes(`const POWER_DISCLAIMER = "${DISCLAIMER}"`));
  assert.ok(!mini.src.includes("동시 80%") && !mini.src.includes("안전 130%") && !mini.src.includes("암페어") && !mini.src.includes("3상 약"), "계산·암페어 설명 비노출");
  assert.ok(!mini.src.includes("pw.recommendedKw") && !mini.src.includes("pw.phase"), "설계 부하·상 표기를 화면에 사용하지 않음");
  assert.ok(mini.src.includes('const cueBtn = document.getElementById("btn-copy-cue");'));
  assert.ok(mini.src.includes('id="cue-text-box"') && mini.src.includes('user-select:text'), "복사 실패 시 길게 눌러 복사할 수 있는 선택 가능 텍스트 상자");
  assert.ok(!mini.src.includes("navigator.clipboard"), "미니앱 화면에서 동작하지 않는 navigator.clipboard 미사용(clipboard_blocked 방지)");
  assert.ok(mini.src.includes("calcPower(state.items, state.form)"));
  assert.ok(mini.src.includes("calcSetupTimes(state.items, state.form)"));
  assert.ok(mini.src.includes("buildCueSheet(state.form, state.items)"));
});

test("미니앱 개인정보 가드: 전화번호·이메일·tel:·sms:·mailto:·펄스/Pulse·피클 0건 (신규 기능 포함)", { skip: !mini }, () => {
  assert.equal((mini.src.match(/010-?\d{4}-?\d{4}/g) || []).length, 0, "전화번호 0건");
  assert.equal((mini.src.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []).length, 0, "이메일 0건");
  for (const bad of ["tel:", "sms:", "mailto:", "펄스", "Pulse", "피클"]) {
    assert.ok(!mini.src.includes(bad), `미니앱에 '${bad}' 0건`);
  }
});
