const pptxgen = require("pptxgenjs");
const React = require("react");
const ReactDOMServer = require("react-dom/server");
const sharp = require("sharp");
const fs = require("fs");
const md = require("react-icons/md");
const { applyTheme } = require(process.env.SKILL_DIR + "/scripts/apply_theme.js");

const OUT = process.argv[2];
const LOGO = process.argv[3];

const THEME = {
  name: "RailEase",
  headFontFace: "Arial",
  bodyFontFace: "Calibri",
  colors: {
    dk1: "17171A", lt1: "FFFFFF", dk2: "66645E", lt2: "F2F1EE",
    accent1: "FFD23F", accent2: "C2410C", accent3: "1D4ED8", accent4: "1F8A4C", accent5: "B4232A", accent6: "C98A00",
    hlink: "1D4ED8", folHlink: "6D28D9",
  },
};
const HEX = THEME.colors;

async function icon(Comp, color = "17171A", size = 256) {
  const svg = ReactDOMServer.renderToStaticMarkup(React.createElement(Comp, { color: "#" + color, size }));
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return "image/png;base64," + png.toString("base64");
}

(async () => {
  const pres = new pptxgen();
  pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5
  pres.author = "RailEase";
  pres.title = "RailEase: Mumbai local train crowd predictor";
  pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
  const C = pres.SchemeColor;
  const W = 13.333;

  // ---- layouts ----
  pres.defineSlideMaster({
    title: "Dark",
    background: { color: C.text1 },
    objects: [
      { placeholder: { options: { name: "title", type: "title", x: 0.8, y: 2.2, w: 11.7, h: 1.4, fontSize: 60, bold: true, color: C.background1, fontFace: THEME.headFontFace, valign: "top", align: "left", margin: 0 }, text: "" } },
      { placeholder: { options: { name: "body", type: "body", x: 0.8, y: 3.7, w: 11.7, h: 0.8, fontSize: 26, color: C.accent1, fontFace: THEME.bodyFontFace, valign: "top", align: "left", margin: 0 }, text: "" } },
    ],
  });
  pres.defineSlideMaster({
    title: "Content",
    background: { color: C.background1 },
    margin: [0.5, 0.6, 0.6, 0.6],
    objects: [
      { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.4, w: 12.1, h: 0.85, fontSize: 34, bold: true, color: C.text1, fontFace: THEME.headFontFace, valign: "middle", align: "left", margin: 0 }, text: "" } },
      { text: { text: "RailEase", options: { x: 0.6, y: 7.0, w: 2, h: 0.3, fontSize: 10, color: C.text2, fontFace: THEME.bodyFontFace, margin: 0 } } },
    ],
    slideNumber: { x: 12.2, y: 7.0, w: 0.5, h: 0.3, fontSize: 10, color: C.text2, fontFace: THEME.bodyFontFace, align: "right" },
  });

  const logo = "image/png;base64," + (await sharp(fs.readFileSync(LOGO)).resize(512, 512).png().toBuffer()).toString("base64");
  const I = {};
  const iconSet = {
    search: md.MdSearch, coach: md.MdViewColumn, report: md.MdTouchApp, clock: md.MdSchedule, board: md.MdDepartureBoard,
    swap: md.MdSwapHoriz, seat: md.MdEventSeat, exit: md.MdExitToApp, alert: md.MdWarningAmber, rain: md.MdWaterDrop,
    map: md.MdMap, saved: md.MdBookmark, trophy: md.MdEmojiEvents, lang: md.MdTranslate, arrow: md.MdArrowForward,
    tree: md.MdAccountTree, science: md.MdScience, table: md.MdTableChart, calc: md.MdCalculate, save: md.MdSave,
    people: md.MdGroups, nightly: md.MdNightlight, check: md.MdVerified, data: md.MdDataset, rocket: md.MdRocketLaunch,
  };
  for (const [k, v] of Object.entries(iconSet)) I[k] = await icon(v);
  I.arrowWhite = await icon(md.MdArrowForward, "FFFFFF");

  // icon in a yellow circle: the deck's motif
  function badge(slide, key, x, y, d = 0.62) {
    slide.addShape(pres.shapes.OVAL, { x, y, w: d, h: d, fill: { color: C.accent1 }, line: { type: "none" }, objectName: `${key} circle` });
    const p = d * 0.58;
    slide.addImage({ data: I[key], x: x + (d - p) / 2, y: y + (d - p) / 2, w: p, h: p, altText: key, objectName: `${key} icon` });
  }
  function card(slide, x, y, w, h, name, fill = C.background2) {
    slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.12, fill: { color: fill }, line: { type: "none" }, objectName: name });
  }
  const T = (slide, text, opts) => slide.addText(text, { isTextBox: true, margin: 0, fontFace: THEME.bodyFontFace, color: C.text1, valign: "top", ...opts });

  // ===== 1. Title =====
  pres.addSection({ title: "Introduction" });
  let s = pres.addSlide({ masterName: "Dark", sectionTitle: "Introduction" });
  s.addImage({ data: logo, x: 0.8, y: 0.9, w: 1.15, h: 1.15, altText: "RailEase logo", objectName: "Logo" });
  s.addText("RailEase", { placeholder: "title" });
  s.addText("How packed is your next Mumbai local?", { placeholder: "body" });
  T(s, "Crowd levels for every train, every coach and every stop on Mumbai's suburban network, predicted from the timetable and kept live by commuters' 5-second reports.", { x: 0.8, y: 4.45, w: 8.6, h: 0.9, fontSize: 16, color: "BDBBB5", objectName: "Description" });
  const stats = [["4", "lines: Western, Central, Harbour, Trans-Harbour"], ["3,120", "scheduled train services"], ["1–5", "crowd scale, Empty to Can't board"]];
  stats.forEach(([n, l], i) => {
    const x = 0.8 + i * 3.9;
    T(s, n, { x, y: 5.75, w: 3.6, h: 0.7, fontSize: 40, bold: true, color: C.accent1, fontFace: THEME.headFontFace, objectName: `Stat ${i + 1}` });
    T(s, l, { x, y: 6.45, w: 3.5, h: 0.6, fontSize: 13, color: "BDBBB5", objectName: `Stat ${i + 1} label` });
  });
  s.addNotes("RailEase predicts how crowded each Mumbai local train is, down to the front, middle or back of the train. It starts from the official timetable and a learned baseline, then updates in real time as commuters report.");

  // ===== 2. Problem / answer =====
  pres.addSection({ title: "Features" });
  s = pres.addSlide({ masterName: "Content", sectionTitle: "Features" });
  s.addText("Three minutes can mean two crowd levels", { placeholder: "title" });
  T(s, "Andheri to Churchgate, Monday 8:30 am. Two slow trains leaving Andheri three minutes apart:", { x: 0.6, y: 1.45, w: 12.1, h: 0.5, fontSize: 16, color: C.text2, objectName: "Context" });
  const pair = [["8:31 am slow", "5", "Can't board", "Doors jammed, you'll miss it", "B4232A", "F8DCDC"], ["8:34 am slow", "3", "Standing", "Standing, room to move", "C98A00", "FBF0D4"]];
  pair.forEach(([t, n, lab, hint, col, tint], i) => {
    const x = i === 0 ? 0.6 : 7.13;
    card(s, x, 2.2, 5.6, 2.55, `Train card ${i + 1}`, tint);
    T(s, t, { x: x + 0.4, y: 2.45, w: 4.8, h: 0.5, fontSize: 22, bold: true, fontFace: THEME.headFontFace, objectName: `Train ${i + 1} time` });
    s.addShape(pres.shapes.OVAL, { x: x + 0.4, y: 3.15, w: 1.25, h: 1.25, fill: { color: col }, line: { type: "none" }, objectName: `Level ${i + 1} circle` });
    T(s, n, { x: x + 0.4, y: 3.15, w: 1.25, h: 1.25, fontSize: 48, bold: true, color: C.background1, align: "center", valign: "middle", fontFace: THEME.headFontFace, objectName: `Level ${i + 1}` });
    T(s, lab, { x: x + 1.95, y: 3.25, w: 3.4, h: 0.55, fontSize: 26, bold: true, color: col, fontFace: THEME.headFontFace, objectName: `Level ${i + 1} label` });
    T(s, hint, { x: x + 1.95, y: 3.85, w: 3.4, h: 0.45, fontSize: 15, color: C.text2, objectName: `Level ${i + 1} hint` });
  });
  s.addImage({ data: I.arrow, x: 6.36, y: 3.12, w: 0.6, h: 0.6, altText: "then", objectName: "Arrow" });
  card(s, 0.6, 5.1, 12.13, 1.5, "Suggestion banner", C.text1);
  T(s, "BEST TIME TO LEAVE", { x: 1.0, y: 5.3, w: 6, h: 0.35, fontSize: 13, bold: true, color: C.accent1, charSpacing: 1, objectName: "Banner label" });
  T(s, "Leave 3 min later on the 8:34 slow: about 2 levels less crowded.", { x: 1.0, y: 5.7, w: 11.3, h: 0.6, fontSize: 24, bold: true, color: C.background1, fontFace: THEME.headFontFace, objectName: "Banner text" });
  T(s, "Real output from the app's suggestion engine, using the current baseline.", { x: 0.6, y: 6.68, w: 12, h: 0.3, fontSize: 11, color: C.text2, italic: true, objectName: "Source note" });
  s.addNotes("This is the problem RailEase solves. On paper these two trains are the same journey. In reality one is unboardable and the other has standing room. RailEase shows the difference and suggests the better train.");

  // ===== 3. Core features =====
  s = pres.addSlide({ masterName: "Content", sectionTitle: "Features" });
  s.addText("Core features", { placeholder: "title" });
  const core = [
    ["search", "Trip search with crowd levels", "Every direct train between two stations, with fast/slow, journey time and a 1–5 crowd badge. Journeys with one change are planned too."],
    ["coach", "Coach-section prediction", "Separate levels for the front, middle and back, plus general, ladies and first class, drawn on a coach-by-coach map."],
    ["report", "5-second crowd reports", "Pick your section and tap a level. Location checks, rate limits and trust scores keep spam out; open screens update live."],
    ["clock", "Best time to leave", "Suggests a less crowded train nearby, or the emptiest train that still arrives on time in Arrive-by mode."],
    ["board", "Live station board", "Due, at the platform or just gone, with delays and platforms from RailRadar and a crowd level for each train."],
    ["swap", "Journey profile", "How the crowd changes stop by stop until you get off, and where it peaks."],
  ];
  core.forEach(([k, h, d], i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = 0.6 + col * 4.11, y = 1.5 + row * 2.72;
    card(s, x, y, 3.91, 2.47, `${h} card`);
    badge(s, k, x + 0.3, y + 0.3);
    T(s, h, { x: x + 0.3, y: y + 1.05, w: 3.35, h: 0.4, fontSize: 17, bold: true, fontFace: THEME.headFontFace, objectName: `${h} heading` });
    T(s, d, { x: x + 0.3, y: y + 1.45, w: 3.35, h: 0.95, fontSize: 13, color: C.text2, objectName: `${h} text` });
  });
  s.addNotes("These six features come from the original plan: search, coach-level predictions, quick reports, best-time suggestions, the live board and the journey profile.");

  // ===== 4. More features =====
  s = pres.addSlide({ masterName: "Content", sectionTitle: "Features" });
  s.addText("Built on top", { placeholder: "title" });
  const more = [
    ["seat", "Seat finder", "Where seats usually free up on your trip, and which section to try."],
    ["exit", "Exit and accessibility tips", "Commuter votes on the best exit, lifts, escalators and the disabled-persons coach."],
    ["alert", "Mega-block alerts", "Blocks, cancellations and waterlogging shown on every trip that passes through."],
    ["rain", "Automatic rain mode", "Live Mumbai rainfall from Open-Meteo raises predictions on wet days."],
    ["map", "Live line map", "Every running train on a line, placed from the timetable and known delays."],
    ["saved", "Saved trips and reminders", "One-tap commutes, with a nudge 10 minutes before you leave."],
    ["trophy", "Reporter rewards", "Daily streaks, 'searches you helped' and a monthly leaderboard per line."],
    ["lang", "Marathi and Hindi", "Menus, buttons and crowd levels in three languages."],
  ];
  more.forEach(([k, h, d], i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = 0.6 + col * 6.2, y = 1.5 + row * 1.34;
    badge(s, k, x, y + 0.05);
    T(s, h, { x: x + 0.85, y, w: 5.1, h: 0.4, fontSize: 17, bold: true, fontFace: THEME.headFontFace, objectName: `${h} heading` });
    T(s, d, { x: x + 0.85, y: y + 0.42, w: 5.1, h: 0.7, fontSize: 14, color: C.text2, objectName: `${h} text` });
  });
  s.addNotes("Features added beyond the plan. Exit, lift and accessibility tips are commuter-sourced and start empty: nothing is invented. Fares appear once the official fare table is entered.");

  // ===== 5. The formula =====
  pres.addSection({ title: "Prediction" });
  s = pres.addSlide({ masterName: "Content", sectionTitle: "Prediction" });
  s.addText("The prediction formula", { placeholder: "title" });
  card(s, 0.6, 1.5, 6.6, 2.55, "Formula card", C.text1);
  T(s, "crowd = w × live + (1 − w) × baseline", { x: 0.95, y: 1.85, w: 6.1, h: 0.75, fontSize: 24, bold: true, color: C.background1, fontFace: "Cambria", objectName: "Main formula" });
  T(s, "w = n / (n + K),   K = 3", { x: 0.95, y: 2.8, w: 6.0, h: 0.6, fontSize: 26, bold: true, color: C.accent1, fontFace: "Cambria", objectName: "Weight formula" });
  T(s, "Calculated for each section of each train at each stop.", { x: 0.95, y: 3.5, w: 6.0, h: 0.4, fontSize: 14, color: "BDBBB5", objectName: "Formula note" });
  T(s, "How much the live reports count", { x: 0.6, y: 4.35, w: 6.6, h: 0.4, fontSize: 17, bold: true, fontFace: THEME.headFontFace, objectName: "Examples heading" });
  const ex = [["0 reports", "w = 0", "pure baseline"], ["1 report", "w = 0.25", "a nudge"], ["3 reports", "w = 0.5", "half and half"], ["9 reports", "w = 0.75", "mostly live"]];
  ex.forEach(([a, b, c], i) => {
    const x = 0.6 + i * 1.7;
    card(s, x, 4.85, 1.55, 1.75, `Example ${i + 1}`);
    T(s, a, { x: x + 0.15, y: 5.0, w: 1.3, h: 0.35, fontSize: 13, color: C.text2, objectName: `Example ${i + 1} n` });
    T(s, b, { x: x + 0.15, y: 5.38, w: 1.3, h: 0.45, fontSize: 19, bold: true, fontFace: THEME.headFontFace, objectName: `Example ${i + 1} w` });
    T(s, c, { x: x + 0.15, y: 5.9, w: 1.3, h: 0.5, fontSize: 13, color: C.text2, objectName: `Example ${i + 1} meaning` });
  });
  const ns = [...Array(13).keys()];
  s.addChart(pres.charts.LINE, [{ name: "w (live share)", labels: ns.map(String), values: ns.map((n) => +(n / (n + 3)).toFixed(3)) }], {
    x: 7.6, y: 1.5, w: 5.13, h: 5.1, objectName: "Weight curve chart",
    showTitle: true, title: "Live share w as reports come in", titleFontSize: 14, titleColor: HEX.dk1, titleFontFace: "+mj-lt",
    chartColors: [HEX.accent2], lineSize: 3, lineDataSymbol: "circle", lineDataSymbolSize: 7,
    showValue: false, showLegend: false,
    catAxisTitle: "n, live reports", showCatAxisTitle: true, catAxisTitleFontSize: 12, catAxisTitleColor: HEX.dk2, catAxisTitleFontFace: "+mn-lt",
    valAxisTitle: "w", showValAxisTitle: true, valAxisTitleFontSize: 12, valAxisTitleColor: HEX.dk2, valAxisTitleFontFace: "+mn-lt",
    catAxisLabelColor: HEX.dk2, valAxisLabelColor: HEX.dk2, catAxisLabelFontSize: 11, valAxisLabelFontSize: 11,
    catAxisLabelFontFace: "+mn-lt", valAxisLabelFontFace: "+mn-lt",
    valAxisMinVal: 0, valAxisMaxVal: 1, valAxisMajorUnit: 0.25, valAxisLabelFormatCode: "0.00",
    valGridLine: { color: "E4E2DC", size: 0.75 }, catGridLine: { style: "none" },
  });
  s.addNotes("The core formula. The baseline is what usually happens; live is what commuters are reporting right now. The weight w grows with the number of live reports, so one report nudges the prediction and three reports already count for half. The curve never reaches 1, so the baseline always keeps a little say.");

  // ===== 6. Parameters =====
  s = pres.addSlide({ masterName: "Content", sectionTitle: "Prediction" });
  s.addText("Every parameter, explained", { placeholder: "title" });
  const params = [
    ["crowd", "The prediction", "Expected crowd level from 1 (Empty) to 5 (Can't board) for one section of one train at one stop. The app shows it as a whole number."],
    ["baseline", "What usually happens", "Usual level for this train, station, section and day type (weekday, weekend, holiday). From the nightly ML table, or rules if there is none."],
    ["live", "What riders say now", "Weighted average of reports for this train from the last 20 minutes. Reports from other stations are shifted by the difference in baselines."],
    ["w", "Trust in live data", "A share from 0 to 1. It sets how far the live reports pull the prediction away from the baseline."],
    ["n", "Number of live reports", "Reports in the 20-minute window. A report about a different section of the train counts as 0.35 of a report."],
    ["K = 3", "Blend constant", "How many reports it takes for live data to count as much as the baseline. Lower K trusts reports faster."],
  ];
  params.forEach(([sym, h, d], i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = 0.6 + col * 4.11, y = 1.5 + row * 2.72;
    card(s, x, y, 3.91, 2.47, `${sym} card`);
    T(s, sym, { x: x + 0.3, y: y + 0.25, w: 3.3, h: 0.6, fontSize: 28, bold: true, italic: true, color: C.accent2, fontFace: "Cambria", objectName: `${sym} symbol` });
    T(s, h, { x: x + 0.3, y: y + 0.88, w: 3.3, h: 0.38, fontSize: 16, bold: true, fontFace: THEME.headFontFace, objectName: `${sym} heading` });
    T(s, d, { x: x + 0.3, y: y + 1.3, w: 3.35, h: 1.1, fontSize: 13, color: C.text2, objectName: `${sym} text` });
  });
  s.addNotes("crowd is the output. baseline and live are the two inputs. w decides the mix, and it depends on n, the number of live reports, and the constant K, which is 3.");

  // ===== 7. Inside live and baseline =====
  s = pres.addSlide({ masterName: "Content", sectionTitle: "Prediction" });
  s.addText("Inside live and baseline", { placeholder: "title" });
  const cols = [
    {
      x: 0.6, title: "Each report's weight in live", formula: "weight = trust × recency × section",
      rows: [
        ["trust", "0.1 to 1.0 per reporter. Starts at 0.6, +0.03 when a report agrees with others, −0.08 when it doesn't."],
        ["recency", "0.5 ^ (age ÷ 10 min). Half weight after 10 minutes, ignored after 20."],
        ["section", "1 for the same section, 0.35 for a neighbouring one. Reports without a location count half."],
      ],
    },
    {
      x: 6.87, title: "The nightly baseline", formula: "baseline = (c × avg + 5 × model) ÷ (c + 5)",
      rows: [
        ["model", "LightGBM's prediction for that train, stop, section and day type."],
        ["avg, c", "Average of c past trusted reports for the same slot. More reports pull the baseline towards reality."],
        ["adjust", "+0.35 when raining. Ladies coach −0.35, first class −0.7. Always kept between 1 and 5."],
      ],
    },
  ];
  cols.forEach((c, ci) => {
    T(s, c.title, { x: c.x, y: 1.5, w: 5.86, h: 0.42, fontSize: 19, bold: true, fontFace: THEME.headFontFace, objectName: `Column ${ci + 1} heading` });
    card(s, c.x, 2.05, 5.86, 0.85, `Column ${ci + 1} formula card`, C.text1);
    T(s, c.formula, { x: c.x + 0.3, y: 2.05, w: 5.3, h: 0.85, fontSize: 19, bold: true, color: C.accent1, fontFace: "Cambria", valign: "middle", objectName: `Column ${ci + 1} formula` });
    c.rows.forEach(([k, d], ri) => {
      const y = 3.15 + ri * 1.22;
      card(s, c.x, y, 5.86, 1.07, `Column ${ci + 1} row ${ri + 1}`);
      T(s, k, { x: c.x + 0.25, y: y + 0.15, w: 1.15, h: 0.75, fontSize: 17, bold: true, italic: true, color: C.accent2, fontFace: "Cambria", valign: "middle", objectName: `Column ${ci + 1} term ${ri + 1}` });
      T(s, d, { x: c.x + 1.45, y: y + 0.12, w: 4.2, h: 0.83, fontSize: 13, color: C.text1, valign: "middle", objectName: `Column ${ci + 1} desc ${ri + 1}` });
    });
  });
  s.addNotes("live is a weighted average: each report counts by the reporter's trust, how recent it is, and whether it was about the same section. The baseline is rebuilt every night: the ML model's prediction is pulled towards the real average of past reports wherever there are enough of them.");

  // ===== 8. Data: synthetic now, real later =====
  pres.addSection({ title: "Data and ML" });
  s = pres.addSlide({ masterName: "Content", sectionTitle: "Data and ML" });
  s.addText("Synthetic data today, real reports tomorrow", { placeholder: "title" });
  card(s, 0.6, 1.5, 4.6, 5.1, "Today card", C.background2);
  T(s, "TODAY", { x: 0.95, y: 1.75, w: 3.9, h: 0.35, fontSize: 13, bold: true, color: C.accent2, charSpacing: 1, objectName: "Today label" });
  T(s, "126,000", { x: 0.95, y: 2.15, w: 3.9, h: 0.8, fontSize: 48, bold: true, fontFace: THEME.headFontFace, objectName: "Synthetic count" });
  T(s, "synthetic past reports, generated from the rules, including some spammers", { x: 0.95, y: 2.95, w: 3.9, h: 0.75, fontSize: 14, color: C.text2, objectName: "Synthetic label" });
  T(s, "0.495 vs 0.498", { x: 0.95, y: 3.95, w: 3.9, h: 0.6, fontSize: 30, bold: true, fontFace: THEME.headFontFace, objectName: "MAE stat" });
  T(s, "LightGBM vs rules, mean error on the last 7 days. No real difference yet: the synthetic data is built from those same rules.", { x: 0.95, y: 4.55, w: 3.9, h: 1.3, fontSize: 14, color: C.text2, objectName: "MAE label" });
  const steps = [
    ["people", "Commuters start reporting", "Each report changes that train's prediction within seconds through the live blend."],
    ["nightly", "The model retrains every night", "LightGBM learns real patterns, and baselines move towards the true averages for each slot."],
    ["check", "Accuracy is measured, not assumed", "Each trip shows 'we expected X, commuters reported Y' for the last reported day."],
    ["data", "Real data replaces synthetic", "Once enough real reports exist, they show how crowded each train actually is."],
  ];
  steps.forEach(([k, h, d], i) => {
    const y = 1.5 + i * 1.3;
    badge(s, k, 5.6, y + 0.05);
    T(s, `${i + 1}. ${h}`, { x: 6.45, y, w: 6.3, h: 0.42, fontSize: 17, bold: true, fontFace: THEME.headFontFace, objectName: `Step ${i + 1} heading` });
    T(s, d, { x: 6.45, y: y + 0.44, w: 6.3, h: 0.7, fontSize: 14, color: C.text2, objectName: `Step ${i + 1} text` });
  });
  s.addNotes("Be clear about this: right now the history is synthetic. It lets us train and test the full pipeline, but it can't teach the model anything the rules don't already know. Once real commuters report, the live blend uses each report immediately, and the nightly job retrains on real data, so predictions become accurate for how crowded each train really is.");

  // ===== 9. ML stack =====
  s = pres.addSlide({ masterName: "Content", sectionTitle: "Data and ML" });
  s.addText("ML libraries and what each one does", { placeholder: "title" });
  const libs = [
    ["tree", "LightGBM", "Main model", "Gradient-boosted trees that learn the crowd level from 17 features. Trained on stored reports, weighted by reporter trust."],
    ["science", "scikit-learn", "Fallback model", "HistGradientBoostingRegressor takes over if LightGBM isn't installed, with the same features and output."],
    ["table", "pandas", "Feature table", "Builds the training and prediction tables, with line, station and section as categorical columns."],
    ["calc", "NumPy", "Maths", "Arrays for labels, sample weights and timestamps; the 7-day holdout split and error (MAE) calculation."],
    ["save", "joblib", "Model storage", "Saves the trained model to disk, and the nightly job loads it to write fresh baselines."],
  ];
  libs.forEach(([k, name, role, d], i) => {
    const y = 1.45 + i * 1.07;
    card(s, 0.6, y, 7.75, 0.92, `${name} row`);
    badge(s, k, 0.78, y + 0.15, 0.62);
    T(s, name, { x: 1.6, y: y + 0.12, w: 1.8, h: 0.38, fontSize: 17, bold: true, fontFace: THEME.headFontFace, objectName: `${name} name` });
    T(s, role, { x: 1.6, y: y + 0.5, w: 1.8, h: 0.32, fontSize: 12, color: C.accent2, bold: true, objectName: `${name} role` });
    T(s, d, { x: 3.45, y: y + 0.08, w: 4.75, h: 0.78, fontSize: 13, color: C.text1, valign: "middle", objectName: `${name} use` });
  });
  card(s, 8.7, 1.45, 4.03, 5.2, "Features card", C.text1);
  T(s, "The model's 17 inputs", { x: 9.0, y: 1.7, w: 3.5, h: 0.4, fontSize: 17, bold: true, color: C.accent1, fontFace: THEME.headFontFace, objectName: "Features heading" });
  const feats = ["Line, station, station km", "Hour, weekday", "Weekend, holiday", "Up or down, fast or slow", "Section (front, middle, back)", "AC, number of coaches", "Rain", "Position along the route", "Origin and destination km", "The rules' own estimate"];
  T(s, feats.map((f, i) => ({ text: f, options: { bullet: true, breakLine: i < feats.length - 1 } })), { x: 9.0, y: 2.2, w: 3.5, h: 3.9, fontSize: 14, color: C.background1, paraSpaceAfter: 5, objectName: "Features list" });
  T(s, "The model learns corrections on top of the rules' estimate.", { x: 9.0, y: 6.05, w: 3.5, h: 0.5, fontSize: 12, italic: true, color: "BDBBB5", objectName: "Features note" });
  s.addNotes("LightGBM is the main model. scikit-learn is the fallback. pandas builds the feature tables, NumPy handles the arrays and error maths, and joblib saves the trained model so the nightly job can reuse it. The app itself is served by FastAPI with a Next.js front end.");

  // ===== 10. Close =====
  pres.addSection({ title: "Next steps" });
  s = pres.addSlide({ masterName: "Dark", sectionTitle: "Next steps" });
  s.addText("What's next", { placeholder: "title" });
  s.addText("Put RailEase in commuters' hands and let real reports take over", { placeholder: "body" });
  const next = [["Launch", "Get RailEase to commuters on all four lines and collect real crowd reports."], ["Retrain on real data", "Nightly LightGBM runs on real reports; track accuracy every day."], ["Finish the gaps", "Official fare table, push notifications when the app is closed, more languages."]];
  next.forEach(([h, d], i) => {
    const x = 0.8 + i * 3.95;
    card(s, x, 4.75, 3.7, 1.75, `Next ${i + 1} card`, "2A2A2E");
    T(s, `${i + 1}`, { x: x + 0.3, y: 4.95, w: 0.5, h: 0.5, fontSize: 24, bold: true, color: C.accent1, fontFace: THEME.headFontFace, objectName: `Next ${i + 1} number` });
    T(s, h, { x: x + 0.8, y: 4.98, w: 2.75, h: 0.45, fontSize: 17, bold: true, color: C.background1, fontFace: THEME.headFontFace, objectName: `Next ${i + 1} heading` });
    T(s, d, { x: x + 0.3, y: 5.5, w: 3.2, h: 0.9, fontSize: 13, color: "BDBBB5", objectName: `Next ${i + 1} text` });
  });
  s.addNotes("The pipeline is complete. What it needs now is real riders. Every report improves that train's prediction immediately, and every night the model learns from the day's reports.");

  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  console.log("wrote", OUT);
})();
