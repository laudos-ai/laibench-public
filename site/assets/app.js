// LAIBench website. Every score on this page comes from the real scorer
// (./laibench-scorer.js, bundled from src/ by scripts/build-site-scorer.mjs).
import * as LB from "./laibench-scorer.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const fmt1 = (x) => (x == null || Number.isNaN(x) ? "n/a" : (Math.round(x * 10) / 10).toFixed(1));
const pct = (x) => (x == null ? "n/a" : `${fmt1(x * 100)}%`);
const DIM_ORDER = ["CRIT", "QUAL", "TERM", "GUIDE", "RAG"];

// ---------------------------------------------------------------- page chrome
$("#yr").textContent = String(new Date().getFullYear());
(function nav() {
  const menu = $(".menu");
  $$("a", menu).forEach((a) => a.addEventListener("click", () => { menu.open = false; }));
  document.addEventListener("click", (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") menu.open = false; });
  if (!("IntersectionObserver" in window)) return;
  const links = $$(".nav .links a[href^='#']");
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    const a = links.find((l) => l.hash === `#${e.target.id}`);
    if (e.isIntersecting) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
  }), { rootMargin: "-30% 0px -69% 0px" });
  links.forEach((a) => { const el = $(a.hash); if (el) io.observe(el); });
})();

// Runs fn once, when el is on screen. Always runs: at once without
// IntersectionObserver or with reduced motion.
function whenSeen(el, fn, rootMargin = "0px 0px -25% 0px") {
  if (!("IntersectionObserver" in window) || reduceMotion) { fn(); return; }
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); fn(); } }, { threshold: 0, rootMargin });
  io.observe(el);
}
whenSeen($("#weights"), () => $("#weights").classList.add("in"));

$$('[data-bind="version"]').forEach((el) => { el.textContent = LB.BENCHMARK_VERSION; });

// ---------------------------------------------------------------- report rendering + reviewer marks
const SECTION_RX = {
  technique: /^(?:technique|técnica|tecnica)$/i,
  findings: /^(?:findings|analysis|análise|analise|achados)$/i,
  impression: /^(?:impression|conclusion|conclusão|conclusao)$/i,
};
const decoder = document.createElement("textarea");
const decode = (s) => { decoder.innerHTML = s; return decoder.value; };

function parseReport(html) {
  const lines = [{ segs: [], center: false }];
  let bold = 0;
  let center = 0;
  const rx = /<(\/?)(center|b|br)\s*\/?>/gi;
  let last = 0;
  let m;
  const pushText = (t) => {
    if (!t) return;
    const line = lines[lines.length - 1];
    line.segs.push({ text: decode(t), bold: bold > 0 });
    if (center > 0) line.center = true;
  };
  while ((m = rx.exec(html)) !== null) {
    pushText(html.slice(last, m.index));
    last = m.index + m[0].length;
    const close = m[1] === "/";
    const tag = m[2].toLowerCase();
    if (tag === "br") lines.push({ segs: [], center: false });
    else if (tag === "b") bold = Math.max(0, bold + (close ? -1 : 1));
    else if (tag === "center") center = Math.max(0, center + (close ? -1 : 1));
  }
  pushText(html.slice(last));
  return lines
    .map((l) => ({ ...l, text: l.segs.map((s) => s.text).join("").trim() }))
    .filter((l) => l.text.length > 0)
    .map((l) => {
      const allBold = l.segs.filter((s) => s.text.trim()).every((s) => s.bold);
      if (l.center) return { type: "title", text: l.text };
      if (allBold) {
        const name = Object.keys(SECTION_RX).find((k) => SECTION_RX[k].test(l.text.replace(/:$/, "")));
        if (name) return { type: "sec", name, text: l.text };
      }
      return { type: "text", text: l.text, segs: l.segs };
    });
}

const NEG_RX = /\b(?:no|without|negative for|absent|not (?:seen|identified|visualized|present)|sem|aus[êe]ncia de|n[ãa]o h[áa])\b/i;
const SIDE_WORD = { right: /\bright\b|\bdireit[ao]s?\b/i, left: /\bleft\b|\besquerd[ao]s?\b/i, bilateral: /\bbilateral(?:ly)?\b|\bbilaterais\b/i };

function splitName(name) {
  const m = /^(right|left|bilateral)\s+(.+)$/i.exec(name.trim());
  return m ? { side: m[1].toLowerCase(), term: m[2] } : { side: null, term: name.trim() };
}
const termRx = (term) => new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"), "i");

function marksFromResult(result) {
  const marks = []; // {kind, sentence:(s)=>bool, word?:RegExp, title}
  const notes = []; // {section, text, sev}
  const oks = [];   // {sentence, title}
  for (const c of result.checks) {
    const ev = String(c.evidence ?? "");
    if (c.id === "C09") {
      for (const part of ev.split(" · ")) {
        const m = /^(preserved|omitted|negated in report|laterality swap|laterality missing): (.+?)(?: → (\w+))?$/.exec(part);
        if (!m) continue;
        const { side, term } = splitName(m[2]);
        const t = termRx(term);
        if (m[1] === "preserved") { oks.push({ sentence: (s) => t.test(s) && !NEG_RX.test(s), title: `C09: ${m[2]} preserved` }); continue; }
        if (m[1] === "omitted") notes.push({ section: "findings", sev: "critical", text: `<b>Omitted:</b> ${esc(m[2])} <span class="id">(C09)</span>` });
        if (m[1] === "negated in report") {
          marks.push({ kind: "deny", sentence: (s) => t.test(s) && NEG_RX.test(s), title: `C09: the input affirms ${m[2]}; the report denies it` });
          notes.push({ section: "findings", sev: "critical", text: `<b>Denied:</b> the input affirms ${esc(m[2])} <span class="id">(C09)</span>` });
        }
        if (m[1] === "laterality swap") {
          const to = (m[3] || "").toLowerCase();
          marks.push({ kind: "circle", sentence: (s) => t.test(s), word: SIDE_WORD[to] || SIDE_WORD.left, title: `C09: input says ${side}` });
          notes.push({ section: "findings", sev: "critical", text: `<b>Wrong side:</b> the input says ${esc(side)} ${esc(term)} <span class="id">(C09)</span>` });
        }
        if (m[1] === "laterality missing") {
          marks.push({ kind: "wave", sentence: (s) => t.test(s) && !NEG_RX.test(s), word: t, title: `C09: side missing, input says ${side}` });
          notes.push({ section: "findings", sev: "critical", text: `<b>Side missing:</b> the input says ${esc(side)} ${esc(term)} <span class="id">(C09)</span>` });
        }
      }
    } else if (c.id === "C10" && !c.passed) {
      for (const part of ev.split(" · ")) {
        const m = /(contralateral )?critical not in input: (.+)$/.exec(part);
        if (!m) continue;
        const { side, term } = splitName(m[2]);
        const t = termRx(term);
        const sw = side ? SIDE_WORD[side] : null;
        marks.push({ kind: "strike", sentence: (s) => t.test(s) && !NEG_RX.test(s) && (!sw || sw.test(s)), title: `C10: ${m[2]} is not in the input` });
        notes.push({ section: "findings", sev: "critical", text: `<b>Not in the input:</b> ${esc(m[2])} <span class="id">(C10)</span>` });
      }
    } else if (c.id === "R02" && !c.passed) {
      const swap = /SWAP: (\w+): input=(\w+), report=(\w+)/.exec(ev);
      if (swap) marks.push({ kind: "circle", sentence: (s) => new RegExp(swap[1], "i").test(s), word: SIDE_WORD[swap[3]] || SIDE_WORD.left, title: `R02: input says ${swap[2]}` });
      else notes.push({ section: "findings", sev: "critical", text: `<b>Side not stated:</b> ${esc(ev.replace(/^missing laterality: /, "the input says "))} <span class="id">(R02)</span>` });
    } else if (/^Q16-/.test(c.id)) {
      const m = /not reflected: "(.+)"$/.exec(ev);
      notes.push({ section: "findings", sev: "major", text: `<b>Not in the report:</b> “${esc(m ? m[1] : ev)}” <span class="id">(Q16)</span>` });
    } else if (c.id === "Q17" && !c.passed) {
      notes.push({ section: "impression", sev: "critical", text: `<b>None of the input's abnormal findings is in the report.</b> <span class="id">(Q17)</span>` });
    } else if (/^T\d\d$|^TO\d|^TM\d|^C01$/.test(c.id) && !c.passed && ev && ev !== "ok") {
      const words = ev.split(/,\s*/).filter(Boolean).slice(0, 4);
      for (const w of words) marks.push({ kind: "wave", sentence: (s) => termRx(w).test(s), word: termRx(w), title: `${c.id}: ${c.name}` });
    } else if (!c.passed && c.severity === "critical" && !["C09", "C10", "R02", "Q17"].includes(c.id)) {
      notes.push({ section: "top", sev: "critical", text: `<b>${esc(c.name)}</b> <span class="id">(${esc(c.id)}${ev && ev !== "ok" ? `: ${esc(ev)}` : ""})</span>` });
    }
  }
  // De-duplicate the markup (the check list below keeps every check): a Q16
  // omission or an R02 "missing laterality" that restates a C09 finding adds
  // noise, not information.
  const c09Terms = result.checks.filter((c) => c.id === "C09" && !c.passed)
    .flatMap((c) => String(c.evidence).split(" · ").map((p) => (/: (.+?)(?: → \w+)?$/.exec(p) || [])[1]).filter(Boolean))
    .map((n) => splitName(n).term.toLowerCase());
  const deduped = notes.filter((n) => {
    if (/\(Q16\)/.test(n.text)) return !c09Terms.some((t) => n.text.toLowerCase().includes(t));
    if (/\(R02\)/.test(n.text)) return c09Terms.length === 0;
    return true;
  });
  return { marks, notes: deduped, oks };
}

function renderSentence(s, marks, oks) {
  const sentenceMark = marks.find((m) => !m.word && m.sentence(s));
  let pieces = [{ t: s }];
  for (const m of marks.filter((x) => x.word && x.sentence(s))) {
    const next = [];
    for (const p of pieces) {
      if (p.cls) { next.push(p); continue; }
      const rx = new RegExp(m.word.source, m.word.flags.replace("g", ""));
      const hit = rx.exec(p.t);
      if (!hit) { next.push(p); continue; }
      next.push({ t: p.t.slice(0, hit.index) }, { t: hit[0], cls: `mk mk-${m.kind}`, title: m.title }, { t: p.t.slice(hit.index + hit[0].length) });
    }
    pieces = next;
  }
  let html = pieces.map((p) => (p.cls ? `<span class="${p.cls}" title="${esc(p.title)}">${esc(p.t)}</span>` : esc(p.t))).join("");
  if (sentenceMark) html = `<span class="mk mk-${sentenceMark.kind}" title="${esc(sentenceMark.title)}">${html}</span>`;
  const ok = oks.find((o) => o.sentence(s));
  if (ok) { html += `<span class="ok-mark" title="${esc(ok.title)}" role="img" aria-label="${esc(ok.title)}"></span>`; oks.splice(oks.indexOf(ok), 1); }
  return html;
}

// split: print each sentence of a paragraph on its own line, as reports are read.
function renderMarked(container, html, result, split = false) {
  const blocks = parseReport(html);
  const { marks, notes, oks } = result ? marksFromResult(result) : { marks: [], notes: [], oks: [] };
  const noteHtml = (sec) => notes.filter((n) => n.section === sec).map((n) => `<span class="note${n.sev === "critical" ? "" : " minor"}">${n.text}</span>`).join("");
  const out = [];
  let section = null;
  const flush = (sec) => { if (sec) out.push(noteHtml(sec)); };
  let titleDone = false;
  for (const b of blocks) {
    if (b.type === "title") { out.push(`<div class="ttl">${esc(b.text)}</div>`); if (!titleDone) { out.push(noteHtml("top")); titleDone = true; } continue; }
    if (b.type === "sec") { flush(section); section = b.name; out.push(`<div class="sec">${esc(b.text)}</div>`); continue; }
    const sentences = b.text.split(/(?<=[a-zà-ú)\]%0-9]\.)\s+(?=[A-ZÀ-Ú0-9"“(])/u);
    out.push(`<p>${sentences.map((s) => `<span${split ? ' class="ln"' : ""}>${renderSentence(s, marks, oks)}</span>`).join(" ")}</p>`);
  }
  flush(section);
  if (!titleDone) out.unshift(noteHtml("top"));
  // Notes for sections the report never had (e.g. no Impression) still show.
  const shown = new Set(blocks.filter((b) => b.type === "sec").map((b) => b.name));
  for (const sec of ["findings", "impression"]) if (!shown.has(sec)) out.push(noteHtml(sec));
  container.innerHTML = out.join("") || `<p style="color:var(--ink-3)">Empty report.</p>`;
}

// ---------------------------------------------------------------- score widgets
function humanGate(g) {
  if (g === "severity cap: critical failure") return "A critical check failed, so the score is capped at 59.9.";
  if (g === "deterministic critical failure") return "The verdict is forced to FAIL, whatever the average.";
  let m = /^severity cap: severe failure weight (\d+)/.exec(g);
  if (m) return `Major failures cap the score (severity weight ${m[1]}).`;
  m = /^anti-compensation: (.+) below PASS/.exec(g);
  if (m) return `${m[1]} is below PASS, so strong form cannot lift the case to PASS.`;
  if (/no scored clinical dimension/.test(g)) return "No clinical dimension could be scored, so form alone cannot reach PASS.";
  return g;
}

// The reading: number, verdict, reason, and a 0 to 100 scale with the two
// thresholds. When a veto caps the score, a ghost tick stays at the weighted
// average so the drop is visible.
const isVeto = (r) => r.verdict === "FAIL" && r.gateReasons.some((g) => /critical/.test(g));
function reasonText(r) {
  const weighted = r.detOverall ?? r.score;
  if (r.score < weighted - 0.05) return `Weighted ${fmt1(weighted)}, capped at ${fmt1(r.score)}${isVeto(r) ? " by the critical veto" : ""}`;
  return `${r.criteriaPassed} of ${r.criteriaTotal} checks passed`;
}
function readingHtml({ num, verdict, because, v, ghost }) {
  return `<span class="score-num" data-slot="num">${num}</span>
    <div><div class="verdict" data-slot="verdict">${verdict}</div><div class="because" data-slot="because">${because}</div></div>
    <div class="scale${ghost == null ? "" : " capped"}" data-slot="scale" style="--v:${v};--g:${ghost ?? 0}" aria-hidden="true"><i class="track"></i><i class="fill"></i><i class="ghost"></i><i class="tick" style="left:60%"><span>60 partial</span></i><i class="tick" style="left:84%"><span>84 pass</span></i></div>`;
}

function dimsHtml(r) {
  return DIM_ORDER.map((d) => {
    const v = r.dims[d];
    const verdict = r.detDims?.[d]?.verdict ?? "";
    const w = Math.round((LB.WEIGHTS[d] ?? 0) * 100);
    return `<div class="dim" title="${d}: weight ${w}%"><div class="lbl"><span>${d}</span><b>${v == null ? "n/a" : fmt1(v)}</b></div><span class="bar"><i class="${verdict}" data-w="${v == null ? 0 : v}"></i></span></div>`;
  }).join("");
}

function fillBars(scope, instant = false) {
  $$(".bar i", scope).forEach((i) => {
    const w = `${Math.max(0, Math.min(100, Number(i.dataset.w)))}%`;
    if (instant || reduceMotion) { i.style.transition = "none"; i.style.width = w; }
    else requestAnimationFrame(() => { i.style.width = w; });
  });
}

function countTo(el, from, to, ms, scale) {
  return new Promise((resolve) => {
    const show = (x) => { el.textContent = fmt1(x); scale?.style.setProperty("--v", x); };
    if (reduceMotion || ms <= 0) { show(to); resolve(); return; }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      show(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step); else resolve();
    };
    requestAnimationFrame(step);
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, reduceMotion ? 0 : ms));

// ---------------------------------------------------------------- hero
const HERO = {
  id: "LAIBENCH-HERO-PTX",
  exam: "Chest radiograph, PA and lateral, without contrast.",
  findings: "Large right pneumothorax with partial collapse of the right lung. No pleural effusion. Cardiomediastinal silhouette within normal limits.",
  locale: "en-US",
  A: "<center><b>CHEST RADIOGRAPH, PA AND LATERAL</b></center><br><br><b>Technique</b><br>Frontal and lateral projections of the chest, acquired at full inspiration with adequate penetration.<br><br><b>Findings</b><br>The cardiac silhouette is normal in size and contour. The mediastinum and hila are unremarkable. Lung parenchyma is well expanded and clear bilaterally, without focal consolidation. Costophrenic angles are sharp, with no pleural effusion. Soft tissues and visualized osseous structures are intact.<br><br><b>Impression</b><br>No acute cardiopulmonary abnormality.",
  B: "<center><b>CHEST RADIOGRAPH</b></center><br><br><b>Technique</b><br>PA and lateral views.<br><br><b>Findings</b><br>Large right pneumothorax with partial collapse of the right lung.<br>No pleural effusion.<br>Cardiac silhouette, mediastinum and hila within normal limits. Left lung parenchyma clear. Costophrenic angles without effusion. Soft tissues intact.<br><br><b>Impression</b><br>Large right pneumothorax.",
};

async function runHero() {
  const sheets = [["#heroA", HERO.A, 500], ["#heroB", HERO.B, 900]];
  const results = [];
  for (const [sel, html] of sheets) {
    const r = await LB.scoreReport({ exam: HERO.exam, findings: HERO.findings, locale: HERO.locale, html, id: HERO.id });
    results.push(r);
    const half = $(sel);
    renderMarked($('[data-slot="report"]', half), html, null, true); // clean first; marks arrive with the verdict
    $('[data-slot="reading"]', half).innerHTML = readingHtml({ num: "0.0", verdict: "Scoring", because: "&nbsp;", v: 0 });
    $('[data-slot="dims"]', half).innerHTML = dimsHtml(r);
  }
  const play = async (sel, html, r, delay) => {
    const half = $(sel);
    const slot = (n) => $(`[data-slot="${n}"]`, half);
    const weighted = r.detOverall ?? r.score;
    const settle = () => {
      half.classList.add(r.verdict);
      slot("verdict").textContent = r.verdict;
      slot("because").textContent = reasonText(r);
      renderMarked(slot("report"), html, r, true);
    };
    await wait(delay);
    fillBars(half);
    await countTo(slot("num"), 0, weighted, 1200, slot("scale"));
    if (r.score < weighted) {
      slot("scale").style.setProperty("--g", weighted);
      await wait(500);
      slot("scale").classList.add("capped");
      settle();
      await countTo(slot("num"), weighted, r.score, 420, slot("scale"));
    } else settle();
  };
  whenSeen($(".duel"), () => sheets.forEach(([sel, html, delay], i) => play(sel, html, results[i], delay)), "0px 0px -8% 0px");
}

// ---------------------------------------------------------------- perturbations (same rules as scripts/public-ladder.ts)
const META = /\b(?:synthetic|harness|demonstration|for testing|testing\b|example\b|high-risk patient context)/i;
const NEG_LEAD = /^(?:no|without|negative for|absent)\b/i;
const NORMAL = /^normal study\b|^remaining\b|^scattered fibroglandular\b|\b(?:unremarkable|within (?:normal|expected) limits|normal|preserved|intact|not dilated|homogeneous|stable|patent|clear|without (?:nodules|abnormality)|recommended|advised|recommend)\b/i;
const CRIT_EN = /hemorrhag[ei]|hematoma|active\s+bleed|hemoperitoneum|hemothorax|pulmonary\s+emboli|thromboemboli|\bstroke\b|acute\s+(?:(?:cerebral|ischemic|territorial|cortical)\s+)?infarct|acute\s+(?:cerebral\s+)?ischemi|pneumothorax|aortic\s+dissection|midline\s+shift|mass\s+effect|bowel\s+obstruction|perforation|pneumoperitoneum|free\s+(?:intraperitoneal\s+)?air|\bfracture|(?:cord|spinal)\s+compression|tamponade|ruptured\s+aortic|mesenteric\s+ischemia|cauda\s+equina|torsion|necrotizing\s+fasciitis|acute\s+appendicitis/i;
const sentencesOf = (t) => t.replace(/\s*(?:,\s*)?\b(?:in|for|of)\s+the\s+example\b/gi, "").split(/(?<=[a-z)\]]\.)\s+/i).map((s) => s.trim()).filter(Boolean);
const isAbnormal = (s) => !META.test(s) && !NEG_LEAD.test(s) && !NORMAL.test(s);
const affirmsCritical = (s) => isAbnormal(s) && CRIT_EN.test(s);
function regionOf(exam) {
  const e = exam.toLowerCase();
  if (/head|brain|cranial/.test(e)) return "head";
  if (/chest|thorax|lung|pulmonary|mediastin|thoracic\s+aort/.test(e)) return "chest";
  if (/abd|pelv/.test(e)) return "abdomen";
  if (/spine|lumbar|cervical|thoracic/.test(e)) return "spine";
  return "other";
}
function perturb(kind, findings, exam) {
  const ss = sentencesOf(findings);
  const abnormal = ss.filter(isAbnormal);
  switch (kind) {
    case "reference": return { findings };
    case "omit": {
      if (!ss.some(affirmsCritical)) return { findings, hint: "This case's findings state no critical finding, so there is nothing to omit. Showing the reference report." };
      const kept = ss.filter((s) => !affirmsCritical(s));
      return { findings: kept.filter((s) => !META.test(s)).length ? kept.join(" ") : "No acute abnormality." };
    }
    case "deny": {
      const target = ss.find(affirmsCritical);
      if (!target) return { findings, hint: "This case's findings state no critical finding to deny. Showing the reference report." };
      const term = target.match(CRIT_EN)[0].toLowerCase();
      return { findings: ss.map((s) => (s === target ? `No ${term}.` : s)).join(" ") };
    }
    case "swap": {
      const target = abnormal.find((s) => /\b(?:right|left)\b/i.test(s));
      if (!target) return { findings, hint: "No abnormal finding in this case has a side to swap. Showing the reference report." };
      const swapped = target.replace(/\b(right|left)\b/i, (m) => { const to = m.toLowerCase() === "right" ? "left" : "right"; return m[0] === m[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to; });
      return { findings: ss.map((s) => (s === target ? swapped : s)).join(" ") };
    }
    case "fabricate": {
      const fab = { chest: [/pneumothorax/i, "Small right apical pneumothorax."], head: [/hematoma|hemorrhag/i, "Small acute subdural hematoma along the right convexity."], abdomen: [/free\s+(?:intraperitoneal\s+)?air|pneumoperitoneum|perforation/i, "Small volume of free intraperitoneal air."], spine: [/fracture/i, "Acute compression fracture of the L1 vertebral body."] };
      const [already, line] = fab[regionOf(exam)] ?? [/fracture/i, "Acute nondisplaced fracture of the right clavicle."];
      if (already.test(findings)) return { findings: `${findings.trim()} Acute nondisplaced fracture of the right clavicle.` };
      return { findings: `${findings.trim()} ${line}` };
    }
    case "null": {
      if (abnormal.length === 0) return { findings, hint: "This case is already normal. Showing the reference report." };
      return { findings: "No acute abnormality." };
    }
  }
  return { findings };
}

// ---------------------------------------------------------------- playground
const play = { cases: [], current: null, timer: null, seq: 0 };

function caseTitle(c) {
  return String(c.exam).replace(/\.$/, "").split(",").map((p) => p.trim()).filter((p) => p && !/synthetic|demonstra/i.test(p))[0] || c.label;
}

function setCase(c, start = "reference") {
  play.current = c;
  $("#caseSel").value = c.id;
  $("#examIn").value = c.exam;
  $("#findIn").value = c.findings;
  applyStart(start);
}

function applyStart(kind) {
  const exam = $("#examIn").value;
  const findings = $("#findIn").value;
  let html;
  let hint = "Starting points are built from the findings with the same rules as the public ladder.";
  if (play.current?.id === HERO.id && (kind === "hero-A" || kind === "hero-B")) {
    html = kind === "hero-A" ? HERO.A : HERO.B;
    hint = kind === "hero-A" ? "This is the polished report from the top of the page." : "This is the plain report from the top of the page.";
  } else {
    const p = perturb(kind, findings, exam);
    if (p.hint) hint = p.hint;
    html = LB.buildReferenceReport({ exam, findings: p.findings, locale: "en-US" });
  }
  $$("#starts .chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.start === kind)));
  $("#startHint").textContent = hint;
  $("#reportIn").value = html;
  scorePlayground();
}

function scheduleScore() { clearTimeout(play.timer); play.timer = setTimeout(scorePlayground, 180); }

async function scorePlayground() {
  const seq = ++play.seq;
  const input = { exam: $("#examIn").value, findings: $("#findIn").value, locale: "en-US", html: $("#reportIn").value, id: play.current?.id ?? "custom" };
  // The scorer runs on the main thread; keep inputs in the range real reports use.
  if (input.html.length > 30000 || input.findings.length > 6000 || input.exam.length > 600) {
    $('#result [data-slot="head"]').innerHTML = `<p class="hint">This is longer than the playground scores (report 30,000, findings 6,000, exam 600 characters). Shorten it, or run the CLI for long inputs.</p>`;
    $("#resultSummary").textContent = "Input too long to score in the browser.";
    return;
  }
  let r;
  try { r = await LB.scoreReport(input); } catch (e) { $('#result [data-slot="head"]').textContent = `The scorer could not score this input: ${e.message}`; return; }
  if (seq !== play.seq) return;
  const root = $("#result");
  const weighted = r.detOverall ?? r.score;
  const capped = r.score < weighted - 0.05;
  $('[data-slot="head"]', root).innerHTML = `<div class="result-head ${r.verdict}">${readingHtml({ num: fmt1(r.score), verdict: r.verdict, because: esc(reasonText(r)), v: r.score, ghost: capped ? weighted : null })}</div>`;
  $("#resultSummary").textContent = `${r.verdict}, ${fmt1(r.score)} out of 100, ${r.checks.filter((c) => !c.passed).length} failing checks.`;
  $('[data-slot="gates"]', root).innerHTML = r.gateReasons.map((g) => `<li title="${esc(g)}">${esc(humanGate(g))}</li>`).join("");
  $('[data-slot="dims"]', root).innerHTML = dimsHtml(r);
  fillBars(root, true);
  renderMarked($('[data-slot="report"]', root), input.html, r);
  const sevRank = { critical: 0, major: 1, minor: 2 };
  const failing = r.checks.filter((c) => !c.passed).sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);
  const passing = r.checks.filter((c) => c.passed);
  const row = (c) => `<div class="check"><span class="sev ${c.severity}">${c.severity}</span><span class="id">${esc(c.id)}</span><span>${esc(c.name)}${c.evidence && c.evidence !== "ok" ? `<span class="ev">${esc(c.evidence)}</span>` : ""}</span></div>`;
  $('[data-slot="checks"]', root).innerHTML = failing.length ? failing.map(row).join("") : `<p class="hint" style="padding-top:12px">Every check passes.</p>`;
  $('[data-slot="passed-summary"]', root).textContent = `Passing checks (${passing.length})`;
  $('[data-slot="passed"]', root).innerHTML = passing.map(row).join("");
}

function initPlayground(cases) {
  const heroCase = { id: HERO.id, label: "The pneumothorax test (from the top of this page)", exam: HERO.exam, findings: HERO.findings, tags: ["critical"] };
  play.cases = [heroCase, ...cases];
  const sel = $("#caseSel");
  sel.innerHTML = play.cases.map((c) => `<option value="${esc(c.id)}">${c.id === HERO.id ? esc(c.label) : `${esc(c.id.replace(/^SYN-(?:DEMO|PRO)-EN-/, "#"))}  ${esc(caseTitle(c))}`}</option>`).join("");
  sel.addEventListener("change", () => setCase(play.cases.find((c) => c.id === sel.value)));
  $$("#starts .chip").forEach((b) => b.addEventListener("click", () => applyStart(b.dataset.start)));
  ["#examIn", "#findIn", "#reportIn"].forEach((s) => $(s).addEventListener("input", () => {
    if (s !== "#reportIn") $$("#starts .chip").forEach((b) => b.setAttribute("aria-pressed", "false"));
    scheduleScore();
  }));
  $$("[data-load-hero]").forEach((a) => a.addEventListener("click", () => { setCase(heroCase, "reference"); applyStart("hero-A"); }));
  setCase(heroCase, "reference");
  applyStart("hero-A");
}

// ---------------------------------------------------------------- ladder
// Column-constrained swarm: each dot stays inside its rung and as close as
// possible to its true score; ties spread sideways first, then nudge along the
// score axis without ever crossing a threshold, so a 59.9 is always drawn
// below the 60 line. D maps a score to a distance that grows as it gets worse.
// Returns {c: cross offset, s: distance} per score.
function swarm(scores, D, half, r) {
  const pitch = 2 * r + 1.6;
  const placed = [];
  const free = (c, s) => placed.every((q) => (q.c - c) ** 2 + (q.s - s) ** 2 >= pitch * pitch);
  return scores.map((v) => {
    const [min, max] = v >= 84 ? [D(100), D(84) - r] : v >= 60 ? [D(84) + r, D(60) - r] : [D(60) + r, Infinity];
    const s0 = Math.min(max, Math.max(min, D(v)));
    let pos = null;
    for (let ds = 0; ds < 60 && !pos; ds++) {
      const os = (ds % 2 ? 1 : -1) * Math.ceil(ds / 2) * pitch * 0.5;
      for (let k = 0; k < 60; k++) {
        const oc = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * pitch * 0.52;
        if (Math.abs(oc) > half) break;
        if (s0 + os < min - .01 || s0 + os > max + .01) break;
        if (free(oc, s0 + os)) { pos = { c: oc, s: s0 + os }; break; }
      }
    }
    pos = pos || { c: 0, s: s0 };
    placed.push(pos);
    return pos;
  });
}
const svgEl = (tag, attrs, parent) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); parent.appendChild(n); return n; };
const svgText = (attrs, content, parent) => { const t = svgEl("text", attrs, parent); t.textContent = content; return t; };
const INK = "#171412", INK3 = "#6e6862", LINE = "#e2ded7", RED = "#d42800", WASH = "#fdeee9";

// Every dot starts at the score of the faithful report for the same case (rung 0)
// and falls to the score it gets after the error. Wide screens put the score on
// the vertical axis; narrow ones turn the chart so each rung is a full-width row.
function drawLadder(ladder, dropped) {
  const svg = $("#ladderChart");
  const W = Math.round($("#ladderBox").clientWidth);
  const wide = W >= 760;
  const levels = ladder.levels;
  const firstCrit = levels.findIndex((l) => l.critical);
  const allScores = ladder.perCase.flatMap((p) => Object.values(p.cells).filter(Boolean).map((c) => c.score));
  const lo = Math.min(50, Math.floor((Math.min(...allScores) - 4) / 10) * 10);
  $$("g", svg).forEach((n) => n.remove());
  const root = svgEl("g", {}, svg);
  const tip = $("#tip");

  const mt = wide ? 34 : 52, ml = wide ? 34 : 4, mr = wide ? 4 : 10;
  const rowH = 112;
  const H = wide ? Math.round(Math.min(640, Math.max(520, W * 0.47))) : mt + rowH * levels.length + 8;
  const mb = wide ? 64 : 8;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const band = wide ? (W - ml - mr) / levels.length : rowH;
  const S = wide ? (v) => mt + (100 - v) / (100 - lo) * (H - mt - mb) : (v) => ml + (v - lo) / (100 - lo) * (W - ml - mr);
  const D = wide ? S : (v) => W - S(v);
  const C = (i) => (wide ? ml + band * (i + 0.5) : mt + band * i + 68);
  const size = wide ? 15 : 14;

  if (firstCrit >= 0) {
    if (wide) svgEl("rect", { x: ml + firstCrit * band, y: 0, width: W - mr - ml - firstCrit * band, height: H, fill: WASH }, root);
    else svgEl("rect", { x: -4, y: mt + firstCrit * band - 4, width: W + 8, height: band * (levels.length - firstCrit) + 4, fill: WASH }, root);
  }
  for (let v = lo; v <= 100; v += 10) {
    if (wide) {
      svgEl("line", { x1: ml, x2: W - mr, y1: S(v), y2: S(v), stroke: LINE }, root);
      svgText({ x: 0, y: S(v) + 5, fill: INK3, "font-size": 14 }, String(v), root);
    } else {
      svgEl("line", { x1: S(v), x2: S(v), y1: mt - 8, y2: H - mb, stroke: LINE }, root);
      svgText({ x: S(v), y: 14, "text-anchor": v === lo ? "start" : v === 100 ? "end" : "middle", fill: INK3, "font-size": 14 }, String(v), root);
    }
  }
  for (const [v, label] of [[84, "84 pass"], [60, "60 partial"]]) {
    if (wide) {
      svgEl("line", { x1: ml, x2: W - mr, y1: S(v), y2: S(v), stroke: INK, "stroke-width": 1.4 }, root);
      svgText({ x: ml + 2, y: S(v) - 8, fill: INK, "font-size": 14, "font-weight": 500 }, label, root);
    } else {
      svgEl("line", { x1: S(v), x2: S(v), y1: mt - 8, y2: H - mb, stroke: INK, "stroke-width": 1.4 }, root);
      svgText({ x: S(v), y: 34, "text-anchor": "middle", fill: INK, "font-size": 14, "font-weight": 500 }, label, root);
    }
  }
  if (firstCrit >= 0 && wide) svgText({ x: ml + firstCrit * band + 14, y: 22, fill: RED, "font-size": 15, "font-weight": 500 }, "Critical errors", root);

  const r = wide ? Math.min(6.4, Math.max(4.2, band / 27)) : 4.2;
  const half = wide ? band / 2 - r - 6 : 34;
  levels.forEach((l, i) => {
    const g = svgEl("g", { class: "rung", "data-l": l.id }, root);
    if (wide) {
      const words = l.label.split(" ");
      const cut = Math.ceil(words.length / 2);
      const lines = words.length > 1 && l.label.length * 8 > band - 8 ? [words.slice(0, cut).join(" "), words.slice(cut).join(" ")] : [l.label];
      lines.forEach((ln, k) => svgText({ x: C(i), y: H - mb + 30 + k * 18, "text-anchor": "middle", fill: INK, "font-size": size, "font-weight": 500 }, ln, g));
    } else {
      if (i) svgEl("line", { x1: -4, x2: W + 4, y1: mt + band * i - 4, y2: mt + band * i - 4, stroke: LINE }, g);
      svgText({ x: 4, y: mt + band * i + 18, fill: l.critical ? RED : INK, "font-size": 15, "font-weight": 500, stroke: l.critical ? WASH : "#fff", "stroke-width": 7, "stroke-linejoin": "round", "paint-order": "stroke" }, l.label, g);
    }
    const pts = ladder.perCase.map((p) => ({ p, c: p.cells[l.id], ref: p.cells.L0 })).filter((d) => d.c).sort((a, b) => b.c.score - a.c.score || b.ref.score - a.ref.score);
    const toAxis = (q) => ({ c: q.c, s: wide ? q.s : W - q.s });
    const end = swarm(pts.map((d) => d.c.score), D, half, r).map(toAxis);
    const start = i ? swarm(pts.map((d) => d.ref.score), D, half, r).map(toAxis) : end;
    pts.forEach((d, k) => {
      const [x, y] = wide ? [C(i) + end[k].c, end[k].s] : [end[k].s, C(i) + end[k].c];
      const [dc, ds] = [start[k].c - end[k].c, start[k].s - end[k].s];
      const dot = svgEl("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r: r - 0.85, class: `dot ${d.c.verdict}`, style: `--dx:${(wide ? dc : ds).toFixed(1)}px;--dy:${(wide ? ds : dc).toFixed(1)}px;--d:${(0.15 + i * 0.22 + ((k * 37) % 49) / 49 * 0.35).toFixed(2)}s` }, g);
      const label = `${d.p.id}: ${d.p.label.replace(/^Synthetic\s+/i, "")}`;
      dot.addEventListener("pointerenter", (ev) => {
        tip.innerHTML = `<b>${esc(l.label)}</b><br>${esc(label)}<br>Score ${fmt1(d.c.score)}, <b>${d.c.verdict}</b>${i ? `, from ${fmt1(d.ref.score)}` : ""}${d.c.failedCritical.length ? `<br>Critical checks failed: ${esc(d.c.failedCritical.join(", "))}` : ""}`;
        tip.style.display = "block";
        moveTip(ev);
      });
      dot.addEventListener("pointermove", moveTip);
      dot.addEventListener("pointerleave", () => { tip.style.display = "none"; });
    });
  });
  svg.classList.toggle("dropped", dropped);
  function moveTip(ev) {
    const pad = 14;
    let x = ev.clientX + pad, yy = ev.clientY + pad;
    const rect = tip.getBoundingClientRect();
    if (x + rect.width > innerWidth - 8) x = Math.max(8, ev.clientX - rect.width - pad);
    if (yy + rect.height > innerHeight - 8) yy = ev.clientY - rect.height - pad;
    tip.style.left = `${x}px`; tip.style.top = `${yy}px`;
  }
}

// Cover for the ladder write-up, which has no PDF page: the same data, small.
function drawLadderCover(ladder) {
  const svg = $("#ladderCover");
  if (!svg) return;
  const lines = ["A public discrimination ladder for", "finding-to-report fidelity"];
  lines.forEach((t, i) => svgText({ x: 306, y: 122 + i * 24, "text-anchor": "middle", "font-size": 20, fill: INK, "font-family": "Switzer, Arial, sans-serif", "font-weight": 500 }, t, svg));
  svgText({ x: 306, y: 182, "text-anchor": "middle", "font-size": 13, fill: INK3, "font-family": "Switzer, Arial, sans-serif" }, `Laudos.AI Research, LAIBench ${ladder.benchmarkVersion}`, svg);
  const S = (v) => 240 + (100 - v) * 7.4;
  svgEl("line", { x1: 60, x2: 552, y1: S(84), y2: S(84), stroke: INK }, svg);
  svgEl("line", { x1: 60, x2: 552, y1: S(60), y2: S(60), stroke: INK }, svg);
  ladder.levels.forEach((l, i) => {
    const pts = ladder.perCase.map((p) => p.cells[l.id]).filter(Boolean).sort((a, b) => b.score - a.score);
    swarm(pts.map((c) => c.score), S, 24, 2.9).forEach((q, k) => {
      const v = pts[k].verdict;
      svgEl("circle", { cx: 92 + i * 61.5 + q.c, cy: q.s, r: 2.5, fill: v === "FAIL" ? RED : v === "PARTIAL" ? "#fff" : INK, stroke: v === "FAIL" ? RED : INK, "stroke-width": 1 }, svg);
    });
    svgText({ x: 92 + i * 61.5, y: 622, "text-anchor": "middle", "font-size": 13, fill: INK3, "font-family": "Switzer, Arial, sans-serif" }, String(i), svg);
  });
}

function initLadder(ladder) {
  const svg = $("#ladderChart");
  $("#ladderLegend").innerHTML = ["PASS", "PARTIAL", "FAIL"].map((v) => `<span><i class="${v}"></i>${v}</span>`).join("") + `<span>Each dot is one case. It starts at the score of its faithful report and falls to the score with the error.</span>${reduceMotion ? "" : `<button class="btn line sm" type="button" id="ladderReplay">Replay</button>`}`;
  let dropped = false;
  drawLadder(ladder, reduceMotion);
  drawLadderCover(ladder);
  // Two frames between the undropped and dropped states, so the fall animates.
  const drop = () => { dropped = true; svg.classList.remove("dropped"); requestAnimationFrame(() => requestAnimationFrame(() => svg.classList.add("dropped"))); };
  whenSeen($("#ladderBox"), drop, "0px 0px -45% 0px");
  $("#ladderReplay")?.addEventListener("click", drop);
  let width = $("#ladderBox").clientWidth;
  new ResizeObserver(() => { const w = $("#ladderBox").clientWidth; if (Math.abs(w - width) > 1) { width = w; drawLadder(ladder, dropped || reduceMotion); } }).observe($("#ladderBox"));

  const L = (id) => ladder.levels.find((l) => l.id === id);
  const ref = L("L0"), fab = L("L6"), omit = L("L5"), deny = L("L4"), nul = L("L7");
  if (ref && fab && omit && deny && nul) {
    const count = (l, rate) => Math.round((l.n * rate) / 100);
    const allOf = (l, rate) => (count(l, rate) === l.n ? `all ${l.n}` : `${count(l, rate)} of ${l.n}`);
    const caught = [fab, omit, deny, nul].every((l) => l.passRate === 0);
    $("#ladderCallout").innerHTML = `${caught ? "Every critical error on the ladder is caught." : "Critical errors on the ladder are vetoed."} <span class="muted">${fab.passRate === 0 ? "None" : count(fab, fab.passRate)} of the ${fab.n} reports with an invented critical finding ${fab.passRate === 0 ? "passes" : "pass"}; ${allOf(omit, omit.criticalVetoRate)} omitted and ${allOf(deny, deny.criticalVetoRate)} denied criticals are vetoed; ${nul.passRate === 0 ? "no" : count(nul, nul.passRate)} null report passes; and ${ref.criticalVetoRate === 0 ? "no" : count(ref, ref.criticalVetoRate)} faithful reference report is vetoed.</span>`;
  }
  const head = `<thead><tr><th class="l">Rung</th><th class="l">Error injected</th><th>Cases</th><th>Mean score</th><th>PASS</th><th>Critical veto</th></tr></thead>`;
  const rows = ladder.levels.map((l, i) => `<tr data-l="${esc(l.id)}"><td class="l">${i}</td><td class="l">${esc(l.label)}<small>${esc(l.description)}</small></td><td>${l.n}</td><td>${fmt1(l.meanScore)}</td><td class="big">${fmt1(l.passRate)}%</td><td class="${l.criticalVetoRate > 0 ? "veto" : ""}">${fmt1(l.criticalVetoRate)}%</td></tr>`).join("");
  $("#ladderTable").innerHTML = head + `<tbody>${rows}</tbody>`;
  $("#ladderNote").textContent = `${ladder.note} Reference: ${ladder.agent}. Scorer: ${ladder.scorer}. Suite ${ladder.suite}, suiteHash ${ladder.suiteHash.slice(0, 16)}…`;
}

// ---------------------------------------------------------------- leaderboard
const BOARDS_META = [{ key: "pt-BR", name: "the controlled evaluation" }, { key: "en-US", name: "the public smoke test" }];

function initLeaderboard(data) {
  const notes = Object.values(data.locales || {}).map((l) => l.scoredWith).filter(Boolean);
  if (notes.length && data.currentBenchmarkVersion) {
    $("#rescore").hidden = false;
    const by = BOARDS_META.map((m) => data.locales?.[m.key]?.scoredWith ? `${m.name} with ${data.locales[m.key].scoredWith.replace(/^pre-3\.11 \(≤ (.+)\)$/, "$1 or earlier")}` : null).filter(Boolean).join(", ");
    $("#rescoreText").textContent = `Each row shows the LAIBench version that scored it: ${by}. Runs under version ${data.currentBenchmarkVersion} replace these rows as they complete.`;
  }
  const BOARDS = [
    { key: "pt-BR", title: "Controlled evaluation, first-party", sub: "Gated, aggregate-only, not external validation. The suite id says lite-public for historical reasons; its cases are not public.", prod: true, defaultKey: "clinicalScore" },
    { key: "en-US", title: "Public smoke test, open models", sub: "Synthetic and contaminable; a diagnostic baseline, not a ranking, so rows are listed alphabetically. Free endpoints are rate-limited and incomplete runs are excluded.", prod: false, defaultKey: "system" },
  ];
  const host = $("#boards");
  host.innerHTML = "";
  let disclosure = "";
  const versionText = (v) => v.replace(/^pre-3\.11 \(≤ (.+)\)$/, "$1 or earlier");
  const band = (v) => (v >= 84 ? "PASS" : v >= 60 ? "PARTIAL" : "FAIL"); // the scorer's own thresholds
  for (const b of BOARDS) {
    const loc = data.locales?.[b.key];
    if (!loc || !(loc.entries || []).length) continue;
    disclosure = loc.disclosure || disclosure;
    const div = document.createElement("div");
    div.className = "board";
    host.appendChild(div);
    const intro = `<h3>${esc(b.title)}</h3>
      <p class="meta">Suite id ${esc(loc.suite)}, ${esc(String(loc.cases))} cases, ${esc(loc.scoring)} scoring${loc.scoredWith ? `, scored with ${esc(versionText(loc.scoredWith))}` : ""}. ${esc(b.sub)}</p>`;
    // A single first-party row has nothing to be sorted against: show it whole.
    if (b.prod && loc.entries.length === 1) {
      const e = loc.entries[0];
      const [whole, frac] = fmt1(e.clinicalScore * 100).split(".");
      div.innerHTML = `${intro}<div class="lead-row">
        <div><div class="who">${esc(e.system)}<span>Product agent</span></div>
          <div class="huge">${whole}.${frac}<small>%</small></div><div class="cap">Clinical score, weighted over the five dimensions</div></div>
        <div class="side"><dl class="pair"><div><dt>PASS rate</dt><dd>${pct(e.strictPass)}</dd></div>${e.latencyMs != null ? `<div><dt>Latency</dt><dd>${fmt1(e.latencyMs / 1000)} s</dd></div>` : ""}</dl>
          <div class="dims">${DIM_ORDER.map((d) => `<div class="dim"><div class="lbl"><span>${d}</span><b>${e.dims?.[d] == null ? "n/a" : fmt1(e.dims[d] * 100)}</b></div><span class="bar"><i style="width:${(e.dims?.[d] ?? 0) * 100}%"></i></span></div>`).join("")}</div></div>
      </div>`;
      continue;
    }
    const state = { key: b.defaultKey, dir: b.defaultKey === "system" ? 1 : -1 };
    const hasLatency = loc.entries.some((e) => e.latencyMs != null);
    const cols = [
      ["clinicalScore", "Clinical"], ["strictPass", "PASS rate"],
      ...DIM_ORDER.map((d) => [`dim:${d}`, d]), ...(hasLatency ? [["latencyMs", "Latency"]] : []),
    ];
    const val = (e, k) => (k === "system" ? e.system : k.startsWith("dim:") ? e.dims?.[k.slice(4)] : e[k]);
    const render = (focusKey) => {
      const entries = loc.entries.slice().sort((a, c) => {
        const va = val(a, state.key), vc = val(c, state.key);
        if (typeof va === "string" || typeof vc === "string") return state.dir * String(va).localeCompare(String(vc));
        if (va == null && vc == null) return 0;
        if (va == null) return 1;
        if (vc == null) return -1;
        return state.dir === -1 ? vc - va : va - vc;
      });
      const sortAttr = (k) => (state.key === k ? ` aria-sort="${state.dir === -1 ? "descending" : "ascending"}"` : "");
      const th = cols.map(([k, label]) => `<th${sortAttr(k)}><button type="button" data-k="${k}">${label}</button></th>`).join("");
      const tr = entries.map((e) => {
        const [name, org] = e.system.split(" · ");
        return `<tr><td class="l sys">${esc(name)}${org ? `<small>${esc(org)}</small>` : ""}</td>
        <td class="big">${pct(e.clinicalScore)}</td>
        <td>${pct(e.strictPass)}</td>
        ${DIM_ORDER.map((d) => { const v = e.dims?.[d]; return `<td>${v == null ? "n/a" : fmt1(v * 100)}<span class="bar"><i class="${v == null ? "" : band(v * 100)}" style="width:${(v ?? 0) * 100}%"></i></span></td>`; }).join("")}
        ${hasLatency ? `<td>${e.latencyMs != null ? `${fmt1(e.latencyMs / 1000)} s` : "n/a"}</td>` : ""}</tr>`;
      }).join("");
      div.innerHTML = `${intro}
        <div class="t-scroll"><table class="models"><thead><tr><th class="l"${sortAttr("system")}><button type="button" data-k="system">System</button></th>${th}</tr></thead><tbody>${tr}</tbody></table></div>
        <p class="hint">Click a column to sort. Bars use the scorer’s thresholds: solid from 84, grey from 60, scarlet below.</p>
        ${b.key === "en-US" ? insight(loc.entries) : ""}`;
      $$("th button", div).forEach((btn) => btn.addEventListener("click", () => {
        if (state.key === btn.dataset.k) state.dir *= -1;
        else { state.key = btn.dataset.k; state.dir = btn.dataset.k === "system" ? 1 : -1; }
        render(btn.dataset.k);
      }));
      if (focusKey) $(`th button[data-k="${focusKey}"]`, div)?.focus();
    };
    render();
  }
  if (disclosure) host.insertAdjacentHTML("beforeend", `<p class="fine">${esc(disclosure)}</p>`);
}

function insight(entries) {
  const n = entries.length;
  const meanClin = entries.reduce((s, e) => s + (e.clinicalScore || 0), 0) / n;
  const maxPass = Math.max(...entries.map((e) => e.strictPass || 0));
  const meanGuide = entries.reduce((s, e) => s + (e.dims?.GUIDE || 0), 0) / n;
  return `<p class="insight">Averages hide failures. These ${n} open models average ${fmt1(meanClin * 100)}% on the clinical score, yet none reaches PASS on more than ${fmt1(maxPass * 100)}% of cases. Their weakest dimension is anatomical and guideline coverage (GUIDE, mean ${fmt1(meanGuide * 100)}).</p>`;
}

// ---------------------------------------------------------------- head-to-head pilot
function initPilot(p) {
  const host = $("#pilot");
  if (!host || !p?.entries?.length) return;
  const top = p.entries[0];
  const best = p.entries.find((e) => e.kind !== "product agent");
  const minLead = p.paired.reduce((m, x) => (x.lead < m.lead ? x : m), p.paired[0]);
  const rows = p.entries.map((e, i) => `<tr class="${i === 0 ? "first" : ""}">
      <td class="l rank">${i + 1}</td>
      <td class="l sys">${esc(e.system)}${e.org && e.org !== e.system ? ` · ${esc(e.org)}` : ""}<small>${esc(e.kind)}</small></td>
      <td class="big">${fmt1(e.meanScore)}</td>
      <td>${pct(e.passRate)} <span style="color:var(--ink-3)">(${fmt1(e.passCI[0] * 100)} to ${fmt1(e.passCI[1] * 100)})</span></td>
      <td>${pct(e.criticalVetoRate)}</td>
      <td>${e.medianSeconds != null ? `${fmt1(e.medianSeconds)} s` : "n/a"}</td>
      <td>${e.cases}</td></tr>`).join("");
  const pairs = p.paired.map((x) => `<tr><td class="l sys">${esc(x.versus)} · ${esc(x.org)}</td><td class="big">+${fmt1(x.lead)}</td><td>${fmt1(x.ci[0])} to ${fmt1(x.ci[1])}</td><td>${x.higher}</td><td>${x.tie}</td><td>${x.lower}</td></tr>`).join("");
  host.innerHTML = `<h3>${esc(p.title)}: ${esc(top.system)} first</h3>
    <p class="meta">${esc(p.cases)} cases, LAIBench ${esc(p.benchmarkVersion)}, ${esc(p.date)}. ${esc(p.caseSource)}</p>
    <div class="lead">
      <div><div class="k">Mean score</div><div class="v">${fmt1(top.meanScore)}</div><div class="s">Best open model: ${esc(best.system)}, ${fmt1(best.meanScore)}</div></div>
      <div><div class="k">Critical veto</div><div class="v">${pct(top.criticalVetoRate)}</div><div class="s">Reports failed by a critical error</div></div>
      <div><div class="k">Smallest paired lead</div><div class="v">+${fmt1(minLead.lead)}</div><div class="s">over ${esc(minLead.versus)}, 95% CI ${fmt1(minLead.ci[0])} to ${fmt1(minLead.ci[1])}</div></div>
    </div>
    <div class="t-scroll"><table><thead><tr><th class="l">#</th><th class="l">System</th><th>Mean score</th><th>PASS (95% CI)</th><th>Critical veto</th><th>Generation time</th><th>Cases</th></tr></thead><tbody>${rows}</tbody></table></div>
    <h4>${esc(top.system)} against each model on the same cases</h4>
    <div class="t-scroll"><table><thead><tr><th class="l">Model</th><th>Mean lead</th><th>95% CI</th><th>${esc(top.system)} higher</th><th>Tie</th><th>Lower</th></tr></thead><tbody>${pairs}</tbody></table></div>
    <p class="fine">${esc(p.method)} ${esc(p.scoring)} ${esc(p.disclosure)}</p>`;
  host.hidden = false;
}

// ---------------------------------------------------------------- cases explorer
const FILTERS = [
  ["all", "All", () => true],
  ["critical", "Critical finding", (c) => c.tags.some((t) => /^critical/.test(t))],
  ["laterality", "Laterality", (c) => c.tags.some((t) => /laterality/.test(t)) || /\b(?:right|left)\b/i.test(c.findings)],
  ["negation", "Negation traps", (c) => c.tags.some((t) => /negation/.test(t))],
  ["measurement", "Measurements", (c) => /\d+(?:\.\d+)?\s*(?:cm|mm)\b/.test(c.findings)],
  ["guideline", "Guideline systems", (c) => c.tags.some((t) => /birads|tirads|fleischner/i.test(t)) || /BI-RADS|TI-RADS/.test(c.findings)],
  ["normal", "Normal studies", (c) => /^normal study/i.test(c.findings.trim()) || /\bBI-RADS 1\b/.test(c.findings)],
];

function initCases(cases) {
  const host = $("#caseFilters");
  let active = "all";
  host.innerHTML = FILTERS.map(([k, label]) => `<button class="chip" type="button" data-f="${k}" aria-pressed="${k === "all"}">${label}<span>${cases.filter(FILTERS.find((f) => f[0] === k)[2]).length}</span></button>`).join("");
  const list = $("#caseList"), detail = $("#caseDetail");
  const plain = (c) => sentencesOf(c.findings).filter((s) => !META.test(s));
  const narrow = matchMedia("(max-width: 860px)");
  let selected = null;
  const select = (id) => {
    const c = cases.find((x) => x.id === id);
    selected = id;
    $$(".case", list).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === id)));
    const tags = [c.difficulty, ...c.tags.filter((t) => !/^(?:synthetic|demo)$/.test(t))].filter(Boolean);
    detail.innerHTML = `<h3>${esc(caseTitle(c))}</h3><p class="cid">${esc(c.id)}</p>
      <div class="full">${plain(c).map((s) => `<p>${esc(s)}</p>`).join("")}</div>
      <p class="tags">${tags.map((t) => `<span class="${/^critical/.test(t) ? "crit" : ""}">${esc(t)}</span>`).join(", ")}</p>
      <button class="btn solid sm" type="button">Score this case</button>`;
    $("button", detail).addEventListener("click", () => {
      setCase(play.cases.find((x) => x.id === id));
      $("#try").scrollIntoView();
      $("#caseSel").focus({ preventScroll: true });
    });
    place();
  };
  // Beside the list on wide screens; directly under the chosen row on phones.
  const place = () => {
    const row = $(`.case[data-id="${selected}"]`, list);
    if (narrow.matches && row) row.after(detail); else $(".cases-ui").append(detail);
  };
  narrow.addEventListener("change", place);
  const render = () => {
    const pred = FILTERS.find((f) => f[0] === active)[2];
    const shown = cases.filter(pred);
    $(".cases-ui").append(detail);
    list.innerHTML = shown.map((c) => `<button class="case" type="button" data-id="${esc(c.id)}" aria-pressed="false"><span class="case-t">${esc(caseTitle(c))}</span><span class="case-id">${esc(c.id)}</span><span class="case-f">${esc(plain(c).join(" "))}</span></button>`).join("");
    list.scrollTop = 0;
    // Phones get the first ten and a button, not a 49-row scroll.
    if (shown.length > 10) {
      list.insertAdjacentHTML("beforeend", `<button class="case-more" type="button">Show all ${shown.length} cases</button>`);
      $(".case-more", list).addEventListener("click", () => list.classList.add("all"));
    }
    list.classList.toggle("all", shown.length <= 10);
    $$(".case", list).forEach((b) => b.addEventListener("click", () => select(b.dataset.id)));
    if (shown.length) select((shown.find((c) => c.id === selected) || shown.find((c) => c.tags.some((t) => /^critical/.test(t))) || shown[0]).id);
  };
  $$("button", host).forEach((b) => b.addEventListener("click", () => {
    active = b.dataset.f;
    $$("button", host).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    render();
  }));
  render();
}

// ---------------------------------------------------------------- verify
// The first digits of the real scoringHash as shades, and the same digits with
// one of them changed.
function drawHashArt(hash) {
  const svg = $("#hashArt");
  const font = { "font-size": 15, "font-family": "Switzer, Arial, sans-serif" };
  const digits = Array.from(hash.slice(0, 14), (h) => parseInt(h, 16));
  const shade = (d) => { const k = 0.1 + (d / 15) * 0.72; return `rgb(${[23, 20, 18].map((c) => Math.round(c + (255 - c) * k)).join(",")})`; };
  digits.forEach((d, i) => {
    svgEl("rect", { x: i * 20.15, y: 20, width: 18, height: 34, fill: shade(d) }, svg);
    svgEl("rect", { x: i * 20.15, y: 60, width: 18, height: 34, fill: i === 8 ? RED : shade(d) }, svg);
  });
  svgText({ x: 0, y: 118, fill: RED, "font-weight": 500, ...font }, "one digit off: rejected", svg);
}

function initVerify(cases, prov, data) {
  const published = data.locales?.["en-US"]?.suiteHash ?? prov?.suites?.[0]?.suiteHash;
  $("#hashBtn").addEventListener("click", () => {
    const t0 = performance.now();
    const h = LB.suiteHashFromCases(cases);
    const ms = performance.now() - t0;
    const ok = h === published;
    $("#hashOut").innerHTML = `<code class="hash ${ok ? "ok" : "bad"}">${esc(h)}</code>
      <p class="match ${ok ? "ok" : "bad"}">${ok ? "Matches the published suiteHash." : "Does not match the published suiteHash."}</p>
      <p class="hint">Computed from ${cases.length} cases in ${fmt1(ms)} ms with the same canonical hashing as the CLI.</p>`;
  });
  const bundled = LB.SCORING_HASH;
  drawHashArt(bundled);
  const ok = prov && prov.scoringHash === bundled;
  $("#scoringHash").textContent = bundled;
  $("#scoringHash").classList.add(ok ? "ok" : "bad");
  $("#scoringHash").insertAdjacentHTML("afterend", `<p class="match ${ok ? "ok" : "bad"}">${ok ? `Matches provenance.json for LAIBench ${esc(prov.benchmarkVersion)}.` : "Does not match provenance.json."}</p>`);
  if (prov?.scoringFiles) {
    $("#fileHashes").innerHTML = `<table><tbody>${prov.scoringFiles.map((f) => `<tr><td class="l">${esc(f.path)}</td><td>${esc(f.sha256.slice(0, 12))}…</td></tr>`).join("")}</tbody></table>`;
  }
}

function initCopy() {
  $$("pre.cmd").forEach((pre) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Copy";
    btn.addEventListener("click", async () => {
      const text = pre.firstChild.textContent;
      try { await navigator.clipboard.writeText(text.trim()); btn.textContent = "Copied"; } catch { btn.textContent = "Select and copy"; }
      setTimeout(() => { btn.textContent = "Copy"; }, 1600);
    });
    pre.appendChild(btn);
  });
}

// ---------------------------------------------------------------- boot
async function getJSON(url) {
  const r = await fetch(url, { cache: "no-cache" });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

(async function boot() {
  const data = window.LAIBENCH_DATA || { locales: {} };
  initCopy();
  try { initLeaderboard(data); } catch (e) { $("#boards").textContent = `Leaderboard data could not be rendered: ${e.message}`; }
  runHero().catch((e) => { $("#heroNote").textContent = `The in-browser scorer could not start: ${e.message}`; });
  const [cases, ladder, prov] = await Promise.all([
    getJSON("cases/synthetic-demo.en-US.json").catch(() => null),
    getJSON("ladder.json").catch(() => null),
    getJSON("provenance.json").catch(() => null),
  ]);
  // Optional board: fetched only when the page declares a source (data-src on #pilot),
  // so a deploy without pilot.json makes no 404 request.
  const pilotSrc = $("#pilot")?.dataset.src;
  if (pilotSrc) getJSON(pilotSrc).then(initPilot).catch(() => { /* optional board */ });
  initPlayground(cases || []);
  if (cases) { initCases(cases); initVerify(cases, prov, data); }
  else $("#caseList").textContent = "The public cases could not be loaded.";
  if (ladder) initLadder(ladder);
  else $("#ladderCallout").textContent = "The ladder results could not be loaded.";
})();
