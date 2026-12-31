// EventAI Pro 견적 계산 회귀 테스트 (staff 19종 장비 버킷 오분류 수정 검증)
// 실행: node --test tests/   (work/eventai-pro 에서)
//
// 웹 버전(src/App.jsx)과 피클 미니앱 버전(../../mini-apps/eventai-pro-app/index.html)의
// 순수 계산 구간(EQUIPMENT_DB ~ topEquipment)을 그대로 읽어 VM에서 실행한 뒤 검증한다.
// 미니앱 파일이 없는 클론(GitHub Actions 등)에서는 웹 검증만 수행한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_APP = path.resolve(__dirname, "../src/App.jsx");
const MINI_APP = path.resolve(__dirname, "../../../mini-apps/eventai-pro-app/index.html");

const plain = (x) => JSON.parse(JSON.stringify(x));

function sliceBetween(src, startMarker, endMarker) {
  const a = src.indexOf(startMarker);
  const b = src.indexOf(endMarker, a);
  if (a < 0 || b < 0) throw new Error(`구간을 찾지 못함: ${startMarker} ~ ${endMarker}`);
  return src.slice(a, b).trimEnd();
}

function loadWeb() {
  const src = fs.readFileSync(WEB_APP, "utf8");
  const ctx = vm.createContext({});
  vm.runInContext(
    src.slice(src.indexOf("const EQUIPMENT_DB"), src.indexOf("function StageLayout")),
    ctx
  );
  return { src, ctx };
}

function loadMini() {
  if (!fs.existsSync(MINI_APP)) return null;
  const src = fs.readFileSync(MINI_APP, "utf8");
  const ctx = vm.createContext({});
  vm.runInContext(
    src.slice(src.indexOf("const EQUIPMENT_DB"), src.indexOf("const DEFAULT_FORM")),
    ctx
  );
  return { src, ctx };
}

const web = loadWeb();
const mini = loadMini();

function dbOf(ctx) {
  return plain(
    vm.runInContext(
      "({ db: EQUIPMENT_DB, categories: CATEGORIES, presets: PRESETS })",
      ctx
    )
  );
}
function allItems(ctx) {
  const { db } = dbOf(ctx);
  return Object.values(db).flat();
}
function calc(ctx, items) {
  const fn = vm.runInContext("calcCosts", ctx);
  return plain(fn(items));
}
function autoRecommend(ctx, audience, locationTypes) {
  const fn = vm.runInContext("autoRecommend", ctx);
  return plain(fn(audience, locationTypes));
}
function recommendForPreset(ctx, preset) {
  const fn = vm.runInContext("recommendForPreset", ctx);
  // ctx 안의 PRESETS 원소를 그대로 넘긴다 (estimate 필드가 붙은 상태)
  const p = vm.runInContext(`PRESETS.find(x => x.key === ${JSON.stringify(preset.key)})`, ctx);
  return plain(fn(p));
}

// ── 기준값 (수정 후 실측) ────────────────────────────────────────────────
// 2026-12-31 시세표(BENCHMARK.md) 교정 + 설치 인력 포함 시 설치 12% 면제 반영 실측값
const EXPECTED_AFTER = {
  corp: 8841455,
  school: 24153855,
  public: 9141455,
  festival: 52190255,
  concert: 24715455,
  expo: 24456255,
};
const CARD_MANWON = {
  corp: 884,
  school: 2415,
  public: 914,
  festival: 5219,
  concert: 2472,
  expo: 2446,
};

// legacy logic (tag === "인력" 만 인력)
function legacyCalc(items) {
  const equip = items.filter((e) => e.tag !== "인력").reduce((s, e) => s + e.unitPrice * e.qty, 0);
  const staff = items.filter((e) => e.tag === "인력").reduce((s, e) => s + e.unitPrice * e.qty, 0);
  const transport = Math.round(equip * 0.08);
  const install = Math.round(equip * 0.12);
  const grandTotal = equip + staff + transport + install;
  return { equip, staff, transport, install, grandTotal, vat: Math.round(grandTotal * 0.1) };
}

function staffItems(ctx) {
  return allItems(ctx).filter((i) => vm.runInContext("isStaffItem", ctx)(i));
}
function staffCategoryItems(ctx) {
  return allItems(ctx).filter((i) => i.category === "staff");
}
function tagStaffItems(ctx) {
  return allItems(ctx).filter((i) => i.tag === "인력");
}
function equipmentItems(ctx) {
  return allItems(ctx).filter((i) => !vm.runInContext("isStaffItem", ctx)(i));
}

// ── 요약문 추출 (웹: buildQuoteSummary/buildLocalPlan, 미니앱: buildSummaryText/renderPlanTab) ──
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

function sumLine(text, prefix) {
  const line = text.split("\n").find((l) => l.trim().startsWith(prefix));
  if (!line) throw new Error(`요약문에서 "${prefix}" 줄을 찾지 못함`);
  const m = line.replace(/,/g, "").match(/(\d+)\s*원/);
  if (!m) throw new Error(`요약문 "${prefix}" 줄에서 금액을 찾지 못함: ${line}`);
  return Number(m[1]);
}

function webFormForPreset(p) {
  return {
    eventName: "", eventType: p.eventType, date: "2026-12-29", duration: p.duration, audience: p.audience,
    budget: p.budget, locationTypes: [...p.locationTypes], locationDetail: "", theme: p.theme,
    specialRequests: p.specialNote, contactName: "", contactPhone: "", contactEmail: "",
  };
}
function miniFormForPreset(p) {
  return {
    eventName: "", eventType: p.eventType, date: "2026-12-29", duration: p.duration, audience: p.audience,
    budget: p.budget, theme: p.theme, specialNote: p.specialNote, locationTypes: [...p.locationTypes],
    locationName: "", contactName: "", contactPhone: "", contactEmail: "",
  };
}

// ════════════════════════════════════════════════════════════════════════════
// 1. DB 전수 점검 (151종 · 카테고리 · 인력 경계)
// ════════════════════════════════════════════════════════════════════════════
test("DB: 151종 · 카테고리별 30/22/20/30/30/19 · 중복 id 없음", () => {
  const { db } = dbOf(web.ctx);
  assert.deepEqual(Object.fromEntries(Object.entries(db).map(([k, v]) => [k, v.length])), {
    sound: 30, video: 22, relay: 20, lighting: 30, stage: 30, staff: 19,
  });
  const items = Object.values(db).flat();
  assert.equal(items.length, 151);
  assert.equal(new Set(items.map((i) => i.id)).size, 151);
  for (const it of items) {
    assert.ok(it.id && it.name && it.unit, `필수 필드 누락: ${JSON.stringify(it)}`);
    assert.ok(Number.isInteger(it.unitPrice) && it.unitPrice > 0, `단가 오류: ${it.id}`);
    assert.ok(db[it.category]?.some((x) => x.id === it.id), `카테고리 불일치: ${it.id}`);
  }
});

test("DB: staff 카테고리 19종(sf01~sf19) + tag=인력 18종 = 인력 판정 37종, 나머지 114종은 장비", () => {
  const items = allItems(web.ctx);
  const cat = staffCategoryItems(web.ctx);
  const tag = tagStaffItems(web.ctx);
  const staff = staffItems(web.ctx);
  assert.equal(cat.length, 19);
  assert.deepEqual(cat.map((i) => i.id), Array.from({ length: 19 }, (_, i) => `sf${String(i + 1).padStart(2, "0")}`));
  assert.equal(tag.length, 18);
  assert.ok(tag.every((i) => i.category !== "staff"), "tag=인력 항목은 모두 다른 카테고리(sound/video/relay/lighting/stage)에 있어야 함");
  assert.equal(staff.length, 37);
  assert.equal(items.length - staff.length, 114);
  // 인력 판정은 '단위에 명(名)이 들어가는 항목'과 정확히 일치해야 한다 — 누락·과분류 0
  const personUnit = items.filter((i) => i.unit.includes("명")).map((i) => i.id).sort();
  assert.deepEqual(staff.map((i) => i.id).sort(), personUnit);
  // sf19종의 태그는 모두 "인력"이 아니어서 기존 버그 대상이었음을 확인
  assert.ok(cat.every((i) => i.tag !== "인력"));
});

// ════════════════════════════════════════════════════════════════════════════
// 2. staff 19종 단독/복합 견적 — 운반 8% · 설치 12% = 0원
// ════════════════════════════════════════════════════════════════════════════
test("staff 19종 각각 단독(qty 1, 2, 3): 운반비 0 · 설치비 0 · 전액 인력 버킷", () => {
  for (const item of staffCategoryItems(web.ctx)) {
    for (const qty of [1, 2, 3]) {
      const c = calc(web.ctx, [{ ...item, qty }]);
      const amount = item.unitPrice * qty;
      assert.equal(c.equip, 0, `${item.id} equip`);
      assert.equal(c.staff, amount, `${item.id} staff`);
      assert.equal(c.transport, 0, `${item.id} transport`);
      assert.equal(c.install, 0, `${item.id} install`);
      assert.equal(c.grandTotal, amount, `${item.id} grandTotal`);
      assert.equal(c.vat, Math.round(amount * 0.1), `${item.id} vat`);
    }
  }
});

test("staff 19종 전체 합산 단독 견적: 10,860,000원 · 운반/설치 0원 · VAT 1,086,000원", () => {
  const items = staffCategoryItems(web.ctx).map((i) => ({ ...i, qty: 1 }));
  const c = calc(web.ctx, items);
  assert.equal(c.equip, 0);
  assert.equal(c.staff, 10860000);
  assert.equal(c.transport, 0);
  assert.equal(c.install, 0);
  assert.equal(c.grandTotal, 10860000);
  assert.equal(c.vat, 1086000);
});

test("tag=인력 18종(sound·video·relay·lighting·stage) 각각 단독: 기존처럼 인력 버킷 · 운반/설치 0원", () => {
  const tag = tagStaffItems(web.ctx);
  assert.equal(tag.length, 18);
  for (const item of tag) {
    const c = calc(web.ctx, [{ ...item, qty: 2 }]);
    const amount = item.unitPrice * 2;
    assert.equal(c.equip, 0, item.id);
    assert.equal(c.staff, amount, item.id);
    assert.equal(c.transport, 0, item.id);
    assert.equal(c.install, 0, item.id);
    assert.equal(c.grandTotal, amount, item.id);
  }
});

// ════════════════════════════════════════════════════════════════════════════
// 3. 일반 장비 114종 — 기존 운반 8% · 설치 12% 유지
// ════════════════════════════════════════════════════════════════════════════
test("장비 114종 각각 단독: equip=단가, 운반=round(8%), 설치=round(12%), 인력 0", () => {
  const eq = equipmentItems(web.ctx);
  assert.equal(eq.length, 114);
  for (const item of eq) {
    const c = calc(web.ctx, [{ ...item, qty: 1 }]);
    const expT = Math.round(item.unitPrice * 0.08);
    const expI = Math.round(item.unitPrice * 0.12);
    assert.equal(c.equip, item.unitPrice, item.id);
    assert.equal(c.staff, 0, item.id);
    assert.equal(c.transport, expT, item.id);
    assert.equal(c.install, expI, item.id);
    assert.equal(c.grandTotal, item.unitPrice + expT + expI, item.id);
  }
});

test("대표 장비 단독 견적 — LED P3 18㎡ = 900,000 (50,000/㎡) · 운반 72,000 · 설치 108,000 · 설치 인력 없음", () => {
  const led = allItems(web.ctx).find((i) => i.id === "vi02");
  assert.equal(led.unitPrice, 50000);
  const c = calc(web.ctx, [{ ...led, qty: 18, ledW: "6", ledH: "3" }]);
  assert.equal(c.equip, 900000);
  assert.equal(c.staff, 0);
  assert.equal(c.transport, 72000);
  assert.equal(c.install, 108000);
  assert.equal(c.installWaived, false);
  assert.equal(c.grandTotal, 1080000);
  assert.equal(c.vat, 108000);
});

test("복합 견적(장비 + 스태프 + 인력태그): 장비에만 8%·12% 적용, staff 19종·인력 18종 모두 제외", () => {
  const byId = Object.fromEntries(allItems(web.ctx).map((i) => [i.id, i]));
  const items = [
    { ...byId.so01, qty: 2 }, // 600,000
    { ...byId.vi02, qty: 18 }, // 900,000 (50,000/㎡)
    { ...byId.li01, qty: 4 }, // 1,400,000
    { ...byId.st01, qty: 1 }, // 4,050,000
    { ...byId.sf07, qty: 10 }, // 1,500,000 (staff)
    { ...byId.sf11, qty: 5 }, // 1,000,000 (staff)
    { ...byId.sf05, qty: 1 }, // 5,000,000 (staff)
    { ...byId.so28, qty: 2 }, // 800,000 (tag 인력)
    { ...byId.li27, qty: 1 }, // 500,000 (tag 인력)
  ];
  const c = calc(web.ctx, items);
  assert.equal(c.equip, 600000 + 900000 + 1400000 + 4050000);
  assert.equal(c.staff, 1500000 + 1000000 + 5000000 + 800000 + 500000);
  assert.equal(c.transport, Math.round(6950000 * 0.08)); // 556,000
  assert.equal(c.install, Math.round(6950000 * 0.12)); // 834,000
  assert.equal(c.installWaived, false);
  assert.equal(c.grandTotal, 6950000 + 8800000 + 556000 + 834000); // 17,140,000
  assert.equal(c.vat, 1714000);
});

test("설치 인력 포함 시 설치·철거 작업비 12% 면제(중복 계상 방지) — 운반 8%는 유지", () => {
  const byId = Object.fromEntries(allItems(web.ctx).map((i) => [i.id, i]));
  for (const crewId of ["st28", "li29", "li30", "so30", "vi22"]) {
    const items = [{ ...byId.vi01, qty: 20 }, { ...byId[crewId], qty: 1 }];
    const c = calc(web.ctx, items);
    assert.equal(c.equip, 60000 * 20, crewId);
    assert.equal(c.transport, Math.round(1200000 * 0.08), crewId);
    assert.equal(c.install, 0, crewId);
    assert.equal(c.installWaived, true, crewId);
    assert.equal(c.grandTotal, 1200000 + byId[crewId].unitPrice + 96000, crewId);
  }
  // 설치 인력이 수량 0이면 면제하지 않는다
  const zero = calc(web.ctx, [{ ...byId.vi01, qty: 20 }, { ...byId.st28, qty: 0 }]);
  assert.equal(zero.installWaived, false);
  assert.equal(zero.install, Math.round(1200000 * 0.12));
});

test("장비 0원(스태프만) 복합: transport/install 0, VAT = round(합계×10%)", () => {
  const byId = Object.fromEntries(allItems(web.ctx).map((i) => [i.id, i]));
  const items = [{ ...byId.sf01, qty: 1 }, { ...byId.sf18, qty: 3 }];
  const c = calc(web.ctx, items);
  assert.equal(c.equip, 0);
  assert.equal(c.staff, 800000 + 90000);
  assert.equal(c.transport, 0);
  assert.equal(c.install, 0);
  assert.equal(c.grandTotal, 890000);
  assert.equal(c.vat, 89000);
});

test("반올림 경계: 합성 장비 단가 12,345원 → 운반 988 · 설치 1,481, 스태프 7,777원은 가산 제외", () => {
  const c = calc(web.ctx, [
    { id: "x1", name: "합성 장비", unit: "개", unitPrice: 12345, category: "sound", tag: "기타", qty: 1 },
    { id: "x2", name: "합성 스태프", unit: "명/일", unitPrice: 7777, category: "staff", tag: "진행요원", qty: 1 },
  ]);
  assert.equal(c.equip, 12345);
  assert.equal(c.staff, 7777);
  assert.equal(c.transport, 988);
  assert.equal(c.install, 1481);
  assert.equal(c.grandTotal, 12345 + 7777 + 988 + 1481);
});

test("빈 견적: 모든 버킷 0", () => {
  assert.deepEqual(calc(web.ctx, []), { equip: 0, staff: 0, transport: 0, install: 0, installWaived: false, grandTotal: 0, vat: 0 });
});

// ════════════════════════════════════════════════════════════════════════════
// 4. 원탭 프리셋 6종 — 수정 전 → 후 금액 · 구성 버킷 정합성
// ════════════════════════════════════════════════════════════════════════════
test("프리셋 6종: 수정 후 합계가 기대값과 일치 (8,841,455 / 24,153,855 / 9,141,455 / 52,190,255 / 24,715,455 / 24,456,255)", () => {
  const { presets } = dbOf(web.ctx);
  for (const p of presets) {
    const items = recommendForPreset(web.ctx, p);
    const c = calc(web.ctx, items);
    assert.equal(c.grandTotal, EXPECTED_AFTER[p.key], `${p.key}`);
    assert.equal(p.estimate, EXPECTED_AFTER[p.key], `${p.key} 카드 estimate`);
    assert.equal(Math.round(p.estimate / 10000), CARD_MANWON[p.key], `${p.key} 카드 만원 표시`);
  }
});

test("프리셋 6종: 장비 버킷에 스태프 카테고리 0원 · 스태프 버킷 = 19종+인력18종 합 · 운반 8% · 설치 인력 포함으로 설치 12% 면제", () => {
  const { presets } = dbOf(web.ctx);
  for (const p of presets) {
    const items = recommendForPreset(web.ctx, p);
    const c = calc(web.ctx, items);
    const isStaff = vm.runInContext("isStaffItem", web.ctx);
    const hasCrew = vm.runInContext("hasSetupCrew", web.ctx);
    const staffSum = items.filter(isStaff).reduce((s, e) => s + e.unitPrice * e.qty, 0);
    const equipSum = items.filter((e) => !isStaff(e)).reduce((s, e) => s + e.unitPrice * e.qty, 0);
    assert.equal(c.staff, staffSum, `${p.key} staff`);
    assert.equal(c.equip, equipSum, `${p.key} equip`);
    assert.equal(c.transport, Math.round(equipSum * 0.08), `${p.key} transport`);
    assert.equal(hasCrew(items), true, `${p.key} 설치 인력 포함`);
    assert.equal(c.installWaived, true, `${p.key} 설치 면제`);
    assert.equal(c.install, 0, `${p.key} install`);
    assert.equal(c.grandTotal, c.equip + c.staff + c.transport + c.install, `${p.key} total`);
    assert.equal(c.vat, Math.round(c.grandTotal * 0.1), `${p.key} vat`);
    // 프리셋에 포함된 staff 카테고리 항목이 전부 staff 버킷에 들어갔는지
    const staffCatSum = items.filter((e) => e.category === "staff").reduce((s, e) => s + e.unitPrice * e.qty, 0);
    assert.ok(staffCatSum > 0, `${p.key} 프리셋에 스태프가 포함돼 있어야 검증 의미가 있음`);
    assert.ok(c.staff >= staffCatSum, `${p.key} staff 버킷이 스태프 카테고리를 포함`);
  }
});

test("프리셋 6종: 이전 산식(설치 인력 포함 시에도 설치 12% 가산) 대비 절감액 = round(장비×12%)", () => {
  const { presets } = dbOf(web.ctx);
  const report = [];
  for (const p of presets) {
    const items = recommendForPreset(web.ctx, p);
    const after = calc(web.ctx, items);
    const oldInstall = Math.round(after.equip * 0.12);
    assert.ok(oldInstall > 0, `${p.key} 이전 설치비`);
    assert.equal(after.install, 0, `${p.key} 설치비 면제`);
    assert.equal(oldInstall - after.install, Math.round(after.equip * 0.12), `${p.key} 절감액`);
    // 숨은 스태프 과다 운반·설치비 해소(운반 8%는 장비에만)
    const hiddenStaff = items.filter((e) => e.category === "staff").reduce((s, e) => s + e.unitPrice * e.qty, 0);
    assert.ok(after.staff >= hiddenStaff, `${p.key} 인력 버킷 포함`);
    report.push(`${p.key}: 설치 12% 면제 -${oldInstall.toLocaleString()}`);
  }
  assert.equal(report.length, 6);
});

// ════════════════════════════════════════════════════════════════════════════
// 5. 견적 복사문 · 기획 요약문 · 합계/VAT 일치 (웹)
// ════════════════════════════════════════════════════════════════════════════
test("웹 견적 요약문(복사·문자 공용): 6개 프리셋 금액 줄이 calcCosts·VAT와 일치", () => {
  const { presets } = dbOf(web.ctx);
  for (const p of presets) {
    const items = recommendForPreset(web.ctx, p);
    const c = calc(web.ctx, items);
    const { summary, plan } = webTexts(webFormForPreset(p), items, "설치·철거 포함 / VAT 별도");
    assert.equal(sumLine(summary, "장비·기자재 렌탈:"), c.equip, `${p.key} summary equip`);
    assert.equal(sumLine(summary, "인력·스태프 비용:"), c.staff, `${p.key} summary staff`);
    assert.equal(sumLine(summary, "운반·물류비 (8%):"), c.transport, `${p.key} summary transport`);
    assert.equal(sumLine(summary, "설치·철거 작업비 (12%):"), c.install, `${p.key} summary install`);
    assert.equal(sumLine(summary, "합계 (VAT 별도):"), c.grandTotal, `${p.key} summary total`);
    assert.equal(sumLine(summary, "VAT 포함 (10%):"), Math.round(c.grandTotal * 1.1), `${p.key} summary VAT 포함`);
    // 카테고리별 소계의 👥 행사 인력 줄 = staff 카테고리 19종 합 (인력 태그 18종은 각 분야 카테고리 소계에 포함)
    const catStaffSum = items.filter((e) => e.category === "staff").reduce((s, e) => s + e.unitPrice * e.qty, 0);
    assert.equal(sumLine(summary, "👥 행사 인력 —"), catStaffSum, `${p.key} summary 인력 카테고리`);
    // 카테고리 소계 합계 = 장비 버킷 + 인력 버킷 (항목 누락·중복 없음)
    let catSumAll = 0;
    for (const cat of dbOf(web.ctx).categories) {
      const line = summary.split("\n").find((l) => l.startsWith(`${cat.icon} ${cat.label} — `));
      if (line) catSumAll += Number(line.replace(/,/g, "").match(/(\d+)원/)[1]);
      else assert.equal(items.filter((e) => e.category === cat.key).length, 0, `${p.key} ${cat.label} 줄 누락`);
    }
    assert.equal(catSumAll, c.equip + c.staff, `${p.key} 카테고리 소계 합 = 장비+인력`);
    // 합계 항등식
    assert.equal(
      sumLine(summary, "장비·기자재 렌탈:") + sumLine(summary, "인력·스태프 비용:") + sumLine(summary, "운반·물류비 (8%):") + sumLine(summary, "설치·철거 작업비 (12%):"),
      sumLine(summary, "합계 (VAT 별도):"),
      `${p.key} 합계 항등식`
    );
    // 기획 요약문도 같은 숫자
    const planEquip = Number(plan.replace(/,/g, "").match(/장비·기자재 렌탈: (\d+)원 \/ 인력·스태프 비용: (\d+)원/)[1]);
    const planStaff = Number(plan.replace(/,/g, "").match(/장비·기자재 렌탈: (\d+)원 \/ 인력·스태프 비용: (\d+)원/)[2]);
    const planLog = Number(plan.replace(/,/g, "").match(/운반·물류비 \(8%\): (\d+)원 \/ 설치·철거 작업비 \(12%\): (\d+)원/)[1]);
    const planSetup = Number(plan.replace(/,/g, "").match(/운반·물류비 \(8%\): (\d+)원 \/ 설치·철거 작업비 \(12%\): (\d+)원/)[2]);
    const planTotal = Number(plan.replace(/,/g, "").match(/합계 \(VAT 별도\): (\d+)원/)[1]);
    const planVatIncl = Number(plan.replace(/,/g, "").match(/VAT 포함: (\d+)원/)[1]);
    assert.deepEqual([planEquip, planStaff, planLog, planSetup, planTotal, planVatIncl],
      [c.equip, c.staff, c.transport, c.install, c.grandTotal, Math.round(c.grandTotal * 1.1)], `${p.key} plan`);
    const catLine = plan.split("\n").find((l) => l.startsWith("- 👥 행사 인력:"));
    assert.ok(catLine && catLine.includes(`${catStaffSum.toLocaleString("ko-KR")}원`), `${p.key} plan 인력 카테고리`);
  }
});

test("웹 스태프 단독 견적 요약문: 운반·설치 0원, 합계=인력 합, VAT 포함=round(합계×1.1)", () => {
  const items = staffCategoryItems(web.ctx).map((i) => ({ ...i, qty: 1 }));
  const c = calc(web.ctx, items);
  const form = { ...webFormForPreset(dbOf(web.ctx).presets[0]), eventName: "스태프만 견적", budget: "1000" };
  const { summary, plan } = webTexts(form, items, "");
  assert.equal(sumLine(summary, "장비·기자재 렌탈:"), 0);
  assert.equal(sumLine(summary, "인력·스태프 비용:"), 10860000);
  assert.equal(sumLine(summary, "운반·물류비 (8%):"), 0);
  assert.equal(sumLine(summary, "설치·철거 작업비 (12%):"), 0);
  assert.equal(sumLine(summary, "합계 (VAT 별도):"), 10860000);
  assert.equal(sumLine(summary, "VAT 포함 (10%):"), 11946000);
  assert.match(plan, /운반·물류비 \(8%\): 0원 \/ 설치·철거 작업비 \(12%\): 0원/);
  assert.match(plan, /합계 \(VAT 별도\): 10,860,000원 · VAT 포함: 11,946,000원/);
});

test("웹: 인쇄(PDF) 경로도 같은 결과 DOM·같은 calcCosts 를 쓴다 (별도 계산 경로 없음)", () => {
  // calcCosts 호출은 프리셋 카드 estimate 1곳 + App 컴포넌트 1곳뿐
  const calls = [...web.src.matchAll(/calcCosts\(/g)];
  assert.equal(calls.length, 3, "calcCosts 정의 1 + 호출 2");
  assert.equal((web.src.match(/equip \* 0\.08/g) || []).length, 1, "운반 8% 상수는 calcCosts 한 곳에만");
  assert.equal((web.src.match(/equip \* 0\.12/g) || []).length, 1, "설치 12% 상수는 calcCosts 한 곳에만");
  // 인쇄는 window.print() + @media print 로 같은 DOM을 출력(숫자를 다시 계산하지 않음)
  assert.match(web.src, /onClick=\{\(\)=>window\.print\(\)\}/);
  assert.match(web.src, /@media print\{/);
  const printCss = web.src.slice(web.src.indexOf("const printCSS="));
  assert.ok(!/calcCosts|0\.08|0\.12|1\.1/.test(printCss), "printCSS 에 별도 금액 계산이 없어야 함");
});

// ════════════════════════════════════════════════════════════════════════════
// 6. 피클 미니앱 버전 — 동일 수정 · 동일 결과
// ════════════════════════════════════════════════════════════════════════════
test("미니앱: DB 151종·인력 37종·장비 114종 등 웹과 완전 동일(sha256 일치)", { skip: !mini }, () => {
  const webDb = plain(vm.runInContext("EQUIPMENT_DB", web.ctx));
  const miniDb = plain(vm.runInContext("EQUIPMENT_DB", mini.ctx));
  const h = (o) => crypto.createHash("sha256").update(JSON.stringify(o)).digest("hex");
  assert.equal(h(webDb), h(miniDb));
  assert.equal(staffItems(mini.ctx).length, 37);
  assert.equal(equipmentItems(mini.ctx).length, 114);
  assert.equal(staffItems(mini.ctx).filter((i) => i.category === "staff").length, 19);
});

test("미니앱: staff 19종 각각 단독 + 전체 합산 — 운반·설치 0원 (웹과 동일)", { skip: !mini }, () => {
  const cat = staffCategoryItems(mini.ctx);
  assert.equal(cat.length, 19);
  for (const item of cat) {
    const c = calc(mini.ctx, [{ ...item, qty: 2 }]);
    assert.equal(c.equip, 0, item.id);
    assert.equal(c.transport, 0, item.id);
    assert.equal(c.install, 0, item.id);
    assert.equal(c.staff, item.unitPrice * 2, item.id);
    assert.equal(c.grandTotal, item.unitPrice * 2, item.id);
  }
  const all = calc(mini.ctx, cat.map((i) => ({ ...i, qty: 1 })));
  assert.equal(all.equip, 0);
  assert.equal(all.staff, 10860000);
  assert.equal(all.transport, 0);
  assert.equal(all.install, 0);
  assert.equal(all.grandTotal, 10860000);
});

test("미니앱: 장비 114종 단독 — 운반 8%·설치 12% 정상 적용 · 프리셋 6종 합계 웹과 동일", { skip: !mini }, () => {
  for (const item of equipmentItems(mini.ctx)) {
    const c = calc(mini.ctx, [{ ...item, qty: 1 }]);
    assert.equal(c.equip, item.unitPrice, item.id);
    assert.equal(c.staff, 0, item.id);
    assert.equal(c.transport, Math.round(item.unitPrice * 0.08), item.id);
    assert.equal(c.install, Math.round(item.unitPrice * 0.12), item.id);
  }
  const { presets } = dbOf(mini.ctx);
  for (const p of presets) {
    const items = recommendForPreset(mini.ctx, p);
    const c = calc(mini.ctx, items);
    const webC = calc(web.ctx, recommendForPreset(web.ctx, p));
    assert.equal(c.grandTotal, EXPECTED_AFTER[p.key], p.key);
    assert.deepEqual(c, webC, `${p.key} 웹/미니 동일`);
    assert.equal(p.estimate, EXPECTED_AFTER[p.key], `${p.key} 카드 estimate`);
  }
});

test("미니앱 견적 요약문(buildSummaryText): 6개 프리셋 + 스태프 단독 — 금액 줄이 웹·calcCosts와 일치", { skip: !mini }, () => {
  const { presets } = dbOf(mini.ctx);
  for (const p of presets) {
    const items = recommendForPreset(mini.ctx, p);
    const c = calc(mini.ctx, items);
    const text = miniSummary(miniFormForPreset(p), items, "설치·철거 포함 / VAT 별도");
    assert.equal(sumLine(text, "장비·기자재 렌탈:"), c.equip, `${p.key} equip`);
    assert.equal(sumLine(text, "인력·스태프 비용:"), c.staff, `${p.key} staff`);
    assert.equal(sumLine(text, "운반·물류비 (8%):"), c.transport, `${p.key} transport`);
    assert.equal(sumLine(text, "설치·철거 작업비 (12%):"), c.install, `${p.key} install`);
    assert.equal(sumLine(text, "합계 (VAT 별도):"), c.grandTotal, `${p.key} total`);
    assert.equal(sumLine(text, "VAT 포함 (10%):"), Math.round(c.grandTotal * 1.1), `${p.key} vat incl`);
    const catStaffSum = items.filter((e) => e.category === "staff").reduce((s, e) => s + e.unitPrice * e.qty, 0);
    assert.equal(sumLine(text, "👥 행사 인력 —"), catStaffSum, `${p.key} 인력 카테고리`);
  }
  const staffOnly = staffCategoryItems(mini.ctx).map((i) => ({ ...i, qty: 1 }));
  const text = miniSummary(miniFormForPreset(presets[0]), staffOnly, "");
  assert.equal(sumLine(text, "장비·기자재 렌탈:"), 0);
  assert.equal(sumLine(text, "인력·스태프 비용:"), 10860000);
  assert.equal(sumLine(text, "운반·물류비 (8%):"), 0);
  assert.equal(sumLine(text, "설치·철거 작업비 (12%):"), 0);
  assert.equal(sumLine(text, "합계 (VAT 별도):"), 10860000);
  assert.equal(sumLine(text, "VAT 포함 (10%):"), 11946000);
});

test("미니앱 기획 요약 탭(renderPlanTab) HTML 합계표: 6개 프리셋 + 스태프 단독에서 calcCosts와 일치", { skip: !mini }, () => {
  const { presets } = dbOf(mini.ctx);
  const cases = presets.map((p) => [p.key, recommendForPreset(mini.ctx, p), miniFormForPreset(p)]);
  cases.push(["staff-only", staffCategoryItems(mini.ctx).map((i) => ({ ...i, qty: 1 })), miniFormForPreset(presets[0])]);
  for (const [key, items, form] of cases) {
    const c = calc(mini.ctx, items);
    const html = miniPlanHTML(form, items);
    const row = (label) => {
      const m = html.match(new RegExp(`<tr[^>]*><td>${label}</td><td>([0-9,]+)원</td></tr>`));
      assert.ok(m, `${key} 행 누락: ${label}`);
      return Number(m[1].replace(/,/g, ""));
    };
    assert.equal(row("장비·기자재 렌탈"), c.equip, `${key} equip`);
    assert.equal(row("인력·스태프 비용"), c.staff, `${key} staff`);
    assert.equal(row("운반·물류비 \\(8%\\)"), c.transport, `${key} transport`);
    assert.equal(row("설치·철거 작업비 \\(12%\\)"), c.install, `${key} install`);
    assert.equal(row("합계 \\(VAT 별도\\)"), c.grandTotal, `${key} total`);
    assert.equal(row("VAT 포함 \\(10%\\)"), Math.round(c.grandTotal * 1.1), `${key} vat`);
    // 카테고리별 구성의 👥 행사 인력 행 = staff 카테고리 19종 합
    const catStaffSum = items.filter((e) => e.category === "staff").reduce((s, e) => s + e.unitPrice * e.qty, 0);
    const cat = html.match(/👥 행사 인력<\/span><b>(\d+)종 · ([0-9,]+)원<\/b>/);
    assert.ok(cat, `${key} 인력 카테고리 행 누락`);
    assert.equal(Number(cat[2].replace(/,/g, "")), catStaffSum, `${key} 인력 카테고리 합`);
    // 카테고리별 구성 전 행 합 = 장비 버킷 + 인력 버킷
    let catSumAll = 0;
    for (const m of html.matchAll(/<div class="core-row"><span>[^<]+<\/span><b>\d+종 · ([0-9,]+)원<\/b><\/div>/g)) {
      catSumAll += Number(m[1].replace(/,/g, ""));
    }
    assert.equal(catSumAll, c.equip + c.staff, `${key} 카테고리 소계 합`);
  }
});

test("미니앱: calcCosts 호출 경로 단일(프리셋 estimate + calcTotals) · 8%/12% 상수 1곳씩", { skip: !mini }, () => {
  assert.equal((mini.src.match(/calcCosts\(/g) || []).length, 3, "정의 1 + 호출 2");
  assert.equal((mini.src.match(/equip \* 0\.08/g) || []).length, 1);
  assert.equal((mini.src.match(/equip \* 0\.12/g) || []).length, 1);
});

// ════════════════════════════════════════════════════════════════════════════
// 7. 소스 불변식 · 브랜딩 가드
// ════════════════════════════════════════════════════════════════════════════
test("미니앱 인라인 스크립트 문법 검사(파싱 오류 0) · 외부 호스트 요청 없음", { skip: !mini }, () => {
  const scripts = [...mini.src.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(scripts.length >= 1, "인라인 스크립트가 있어야 함");
  for (const s of scripts) {
    if (!s.trim()) continue;
    assert.doesNotThrow(() => new vm.Script(s), "미니앱 스크립트 문법 오류");
  }
  // 외부 스크립트·스타일·폰트 로드 없음 (무서버 완전체)
  assert.ok(!/<script[^>]+src=["']https?:/i.test(mini.src));
  assert.ok(!/<link[^>]+href=["']https?:/i.test(mini.src));
  assert.ok(!/@import\s+url\(\s*["']?https?:/i.test(mini.src));
});

test("두 파일 모두 isStaffItem = category==='staff' || tag==='인력' 로 판정", () => {
  for (const [name, src] of [["web", web.src], ["mini", mini ? mini.src : ""]].filter(([, s]) => s)) {
    assert.match(src, /function isStaffItem\(e\) \{\s*return e\.category === "staff" \|\| e\.tag === "인력";\s*\}/, name);
  }
});

test("웹: 홈 소제목(secH)에 word-break keep-all 적용 + 스텔스 원칙(펄스·Pulse·실체 정보 0건)", () => {
  assert.match(web.src, /secH:\s*\{[^}]*wordBreak:"keep-all"/);
  assert.ok(!web.src.includes("피클"), "웹에 '피클' 0건 유지");
  assert.ok(web.src.includes("EventAI Pro"), "EventAI Pro 브랜드 유지");
  assert.ok(web.src.includes("행사 표준 견적 계산기"), "중립 표기 유지");
  // 대표님 실체(업체·이름·지역·연락처) 노출 0건 — 사토시 나카모토 원칙
  for (const bad of ["펄스", "Pulse", "pulse", "배영근", "영근", "둔산", "대전", "서구", "010-5248", "0105248", "jabezbae@", "@naver.com", "tel:", "sms:", "mailto:"]) {
    assert.ok(!web.src.includes(bad), `웹 소스에 '${bad}' 0건`);
  }
  assert.equal((web.src.match(/010-?\d{4}-?\d{4}/g) || []).length, 0, "전화번호 0건");
  assert.equal((web.src.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []).length, 0, "이메일 0건");
  if (mini) assert.ok(!mini.src.includes("피클"), "미니앱에 '피클' 0건 유지");
});
