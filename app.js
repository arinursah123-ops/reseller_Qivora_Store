/* QIVORA STORE — secure static leaderboard client.
   Data is read from same-origin data.json. Never put secrets in this public file. */
(() => {
  "use strict";

  const MAX_JSON_CHARS = 750_000;
  const MAX_MONTHS = 120;
  const MAX_RESELLERS_PER_MONTH = 1000;
  const MAX_NAME_LENGTH = 50;
  const MAX_LABEL_LENGTH = 60;
  const MAX_TRANSACTIONS = 1_000_000_000;
  const TOP_LIMIT_MAX = 10;
  const GOAT_STREAK = 5;
  const VISITOR_STATE_KEY = "qivora_store_leaderboard_seen_v2";
  const SVG_NS = "http://www.w3.org/2000/svg";

  const $ = (selector) => document.querySelector(selector);
  const nf = new Intl.NumberFormat("id-ID");
  const monthSerial = (id) => {
    const [year, month] = id.split("-").map(Number);
    return year * 12 + month - 1;
  };
  const normaliseName = (name) => name.normalize("NFKC").trim().toLocaleLowerCase("id-ID");
  const formatNumber = (value) => nf.format(value);
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  };
  const svgElement = (tag, attrs = {}) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  };
  const setLoadMessage = (message, isError = false) => {
    const status = $("#loadStatus");
    status.textContent = message;
    status.hidden = !message;
    status.classList.toggle("is-error", isError);
  };
  const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const cleanText = (value, field, maxLength, allowEmpty = false) => {
    if (typeof value !== "string") throw new Error(`${field} harus berupa teks.`);
    const text = value.normalize("NFC").trim().replace(/\s+/gu, " ");
    if ((!allowEmpty && !text) || text.length > maxLength || /[\u0000-\u001F\u007F]/u.test(text)) {
      throw new Error(`${field} kosong, terlalu panjang, atau berisi karakter yang tidak diizinkan.`);
    }
    return text;
  };
  const validatePeriodId = (id) => {
    if (typeof id !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(id)) {
      throw new Error("ID periode harus memakai format YYYY-MM, misalnya 2026-12.");
    }
    const year = Number(id.slice(0, 4));
    if (year < 2000 || year > 2200) throw new Error("Tahun periode berada di luar rentang yang didukung.");
    return id;
  };

  function validateData(raw) {
    if (!isPlainObject(raw)) throw new Error("Isi data.json harus berupa objek JSON.");
    if (raw.schemaVersion !== 1) throw new Error("Versi data.json tidak didukung. Pastikan schemaVersion bernilai 1.");

    const storeName = cleanText(raw.storeName, "storeName", 50);
    const currentPeriod = validatePeriodId(raw.currentPeriod);
    const topLimit = raw.topLimit === undefined ? TOP_LIMIT_MAX : raw.topLimit;
    if (!Number.isInteger(topLimit) || topLimit < 1 || topLimit > TOP_LIMIT_MAX) {
      throw new Error(`topLimit harus berupa angka bulat antara 1 dan ${TOP_LIMIT_MAX}.`);
    }
    const goatConsecutiveMonths = raw.goatConsecutiveMonths === undefined ? GOAT_STREAK : raw.goatConsecutiveMonths;
    if (goatConsecutiveMonths !== GOAT_STREAK) {
      throw new Error(`Syarat GOAT ditetapkan ${GOAT_STREAK} bulan berturut-turut.`);
    }
    if (!Array.isArray(raw.months) || raw.months.length < 1 || raw.months.length > MAX_MONTHS) {
      throw new Error(`months harus berisi 1 sampai ${MAX_MONTHS} periode.`);
    }

    const seenPeriods = new Set();
    const months = raw.months.map((month, monthIndex) => {
      if (!isPlainObject(month)) throw new Error(`Data periode ke-${monthIndex + 1} tidak valid.`);
      const id = validatePeriodId(month.id);
      if (seenPeriods.has(id)) throw new Error(`Periode ${id} tercatat lebih dari satu kali.`);
      seenPeriods.add(id);
      const label = cleanText(month.label, `Label periode ${id}`, MAX_LABEL_LENGTH);
      if (!Array.isArray(month.resellers) || month.resellers.length > MAX_RESELLERS_PER_MONTH) {
        throw new Error(`Daftar reseller ${id} tidak valid atau melebihi batas.`);
      }
      const seenNames = new Set();
      const resellers = month.resellers.map((reseller, resellerIndex) => {
        if (!isPlainObject(reseller)) throw new Error(`Data reseller ${resellerIndex + 1} pada ${id} tidak valid.`);
        const name = cleanText(reseller.name, `Nama reseller ${resellerIndex + 1}`, MAX_NAME_LENGTH);
        const key = normaliseName(name);
        if (seenNames.has(key)) throw new Error(`Nama reseller "${name}" muncul lebih dari sekali pada ${id}.`);
        seenNames.add(key);
        if (!Number.isSafeInteger(reseller.transactions) || reseller.transactions < 0 || reseller.transactions > MAX_TRANSACTIONS) {
          throw new Error(`Jumlah transaksi untuk ${name} harus berupa angka bulat 0–${formatNumber(MAX_TRANSACTIONS)}.`);
        }
        return Object.freeze({ name, transactions: reseller.transactions });
      });
      return Object.freeze({ id, label, resellers: Object.freeze(resellers) });
    });

    months.sort((a, b) => monthSerial(a.id) - monthSerial(b.id));
    const latest = months[months.length - 1];
    if (currentPeriod !== latest.id) {
      throw new Error(`currentPeriod harus sama dengan periode terbaru (${latest.id}).`);
    }

    let announcement = { enabled: false, id: "", type: "champion", winner: "", previousWinner: "", transactions: 0 };
    if (raw.announcement !== undefined) {
      if (!isPlainObject(raw.announcement)) throw new Error("announcement harus berupa objek.");
      const a = raw.announcement;
      const enabled = a.enabled === undefined ? false : a.enabled;
      if (typeof enabled !== "boolean") throw new Error("announcement.enabled harus true atau false.");
      const type = a.type === undefined ? "champion" : a.type;
      if (!['champion', 'record', 'goat'].includes(type)) throw new Error("Jenis announcement tidak dikenali.");
      const id = a.id === undefined ? "" : cleanText(a.id, "announcement.id", 80, true);
      const winner = a.winner === undefined ? "" : cleanText(a.winner, "announcement.winner", MAX_NAME_LENGTH, true);
      const previousWinner = a.previousWinner === undefined ? "" : cleanText(a.previousWinner, "announcement.previousWinner", MAX_NAME_LENGTH, true);
      const transactions = a.transactions === undefined ? 0 : a.transactions;
      if (!Number.isSafeInteger(transactions) || transactions < 0 || transactions > MAX_TRANSACTIONS) {
        throw new Error("announcement.transactions harus berupa angka bulat yang valid.");
      }
      announcement = { enabled, id, type, winner, previousWinner, transactions };
    }

    return Object.freeze({ schemaVersion: 1, storeName, currentPeriod, topLimit, goatConsecutiveMonths, announcement, months: Object.freeze(months) });
  }

  async function fetchData() {
    const url = new URL("data.json", document.baseURI);
    if (url.origin !== window.location.origin) throw new Error("Sumber data harus berada pada domain website yang sama.");
    const response = await fetch(url.href, {
      method: "GET",
      mode: "same-origin",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "Accept": "application/json" }
    });
    if (!response.ok || response.redirected) throw new Error(`Gagal membaca data.json (HTTP ${response.status}).`);
    const declaredLength = Number(response.headers.get("content-length") || 0);
    if (declaredLength > MAX_JSON_CHARS) throw new Error("Ukuran data.json melebihi batas aman.");
    const text = await response.text();
    if (text.length > MAX_JSON_CHARS) throw new Error("Ukuran data.json melebihi batas aman.");
    let parsed;
    try { parsed = JSON.parse(text); }
    catch { throw new Error("Format data.json rusak. Periksa tanda kutip, koma, kurung, dan struktur JSON."); }
    return validateData(parsed);
  }

  function crownSvg(className = "crown-icon") {
    const svg = svgElement("svg", { class: className, viewBox: "0 0 32 28", fill: "none", role: "img", "aria-label": "Mahkota Top 1" });
    svg.append(
      svgElement("path", { d: "M3 8.2 9.4 14l6.6-9 6.6 9L29 8.2l-3 15.1H6L3 8.2Z", stroke: "currentColor", "stroke-width": 1.8, "stroke-linejoin": "round" }),
      svgElement("path", { d: "M6.2 26h19.6M7 19.5h18", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round" }),
      svgElement("circle", { cx: 3, cy: 6, r: 1.8, fill: "currentColor" }),
      svgElement("circle", { cx: 16, cy: 3, r: 1.8, fill: "currentColor" }),
      svgElement("circle", { cx: 29, cy: 6, r: 1.8, fill: "currentColor" })
    );
    return svg;
  }

  function goatSvg(className = "goat-emblem") {
    const svg = svgElement("svg", { class: className, viewBox: "0 0 180 190", fill: "none", role: "img", "aria-label": "Emblem GOAT dengan lima bintang" });
    const stars = [
      "m24 20 3.8 8.1 8.9 1.3-6.4 6.2 1.5 8.8-7.8-4.2-7.9 4.2 1.5-8.8-6.4-6.2 8.9-1.3L24 20Z",
      "m57 7 3.8 8.1 8.9 1.3-6.4 6.2 1.5 8.8-7.8-4.2-7.9 4.2 1.5-8.8-6.4-6.2 8.9-1.3L57 7Z",
      "m90 2 3.8 8.1 8.9 1.3-6.4 6.2 1.5 8.8-7.8-4.2-7.9 4.2 1.5-8.8-6.4-6.2 8.9-1.3L90 2Z",
      "m123 7 3.8 8.1 8.9 1.3-6.4 6.2 1.5 8.8-7.8-4.2-7.9 4.2 1.5-8.8-6.4-6.2 8.9-1.3L123 7Z",
      "m156 20 3.8 8.1 8.9 1.3-6.4 6.2 1.5 8.8-7.8-4.2-7.9 4.2 1.5-8.8-6.4-6.2 8.9-1.3L156 20Z"
    ];
    const starGroup = svgElement("g", { fill: "#EAEAEA", stroke: "#EAEAEA", "stroke-linejoin": "round" });
    stars.forEach(d => starGroup.appendChild(svgElement("path", { d })));
    svg.appendChild(starGroup);
    const horns = svgElement("g", { stroke: "#F1F1F1", "stroke-width": 5, "stroke-linecap": "round", "stroke-linejoin": "round" });
    horns.append(
      svgElement("path", { d: "M58 65C37 56 26 39 28 28c2-10 14-14 21-8-5 11 1 25 17 32" }),
      svgElement("path", { d: "M122 65c21-9 32-26 30-37-2-10-14-14-21-8 5 11-1 25-17 32" }),
      svgElement("path", { d: "M42 76 19 62 30 91l18 8M138 76l23-14-11 29-18 8" })
    );
    svg.appendChild(horns);
    svg.append(
      svgElement("path", { d: "M57 53c9-10 20-15 33-15s24 5 33 15l-5 56c-2 24-15 44-28 53-13-9-26-29-28-53l-5-56Z", fill: "#171717", stroke: "#F1F1F1", "stroke-width": 3, "stroke-linejoin": "round" }),
      svgElement("path", { d: "M60 62 48 82l13 9M120 62l12 20-13 9", fill: "#D9D9D9", stroke: "#F1F1F1", "stroke-width": 2, "stroke-linejoin": "round" }),
      svgElement("path", { d: "M74 79c4-4 9-4 13 0M103 79c4-4 9-4 13 0", stroke: "#F7F7F7", "stroke-width": 3, "stroke-linecap": "round" }),
      svgElement("path", { d: "M88 88 83 111l7 5 7-5-5-23", fill: "#BDBDBD", stroke: "#F1F1F1", "stroke-width": 2, "stroke-linejoin": "round" }),
      svgElement("path", { d: "M82 123c5 4 11 4 16 0M90 116v7", stroke: "#F1F1F1", "stroke-width": 2.4, "stroke-linecap": "round" }),
      svgElement("path", { d: "M68 142c7 8 14 12 22 15 8-3 15-7 22-15M75 151 68 166M105 151l7 15", stroke: "#BDBDBD", "stroke-width": 2, "stroke-linecap": "round" })
    );
    return svg;
  }

  let config;
  let sortedMonths;
  let latestMonth;
  let monthById;
  let sortedData;
  let goatData;
  let goatNames;
  let selectedMonthId;
  let priorRecord;
  let allTimeRecord;
  let pendingCelebrations = [];

  const sortResellers = (list) => [...list].sort((a, b) => {
    const diff = b.transactions - a.transactions;
    return diff || a.name.localeCompare(b.name, "id", { sensitivity: "base" });
  });

  function calculateGoatAchievements() {
    const chronological = [...sortedMonths].sort((a, b) => monthSerial(a.id) - monthSerial(b.id));
    const goats = new Map();
    const streakByMonth = new Map();
    let previousWinnerKey = null;
    let previousSerial = null;
    let streak = 0;
    let streakStart = null;
    for (const month of chronological) {
      const winner = sortResellers(month.resellers)[0] || null;
      const serial = monthSerial(month.id);
      if (!winner) {
        previousWinnerKey = null;
        previousSerial = serial;
        streak = 0;
        streakStart = null;
        continue;
      }
      const winnerKey = normaliseName(winner.name);
      if (winnerKey === previousWinnerKey && serial === previousSerial + 1) streak += 1;
      else { streak = 1; streakStart = month.id; }
      previousWinnerKey = winnerKey;
      previousSerial = serial;
      streakByMonth.set(month.id, { name: winner.name, key: winnerKey, count: streak, start: streakStart });
      if (streak >= config.goatConsecutiveMonths && !goats.has(winnerKey)) {
        goats.set(winnerKey, { name: winner.name, key: winnerKey, unlockedAt: month.id, streakStart });
      }
    }
    return { goats, streakByMonth };
  }

  function isGoatByMonth(name, monthId) {
    const achievement = goatData.goats.get(normaliseName(name));
    return Boolean(achievement && monthSerial(achievement.unlockedAt) <= monthSerial(monthId));
  }
  function getWinner(id) { return sortedData.get(id)?.[0] || null; }
  function getAllTimeRecord() {
    return sortedMonths.reduce((best, month) => {
      const winner = getWinner(month.id);
      if (!winner || winner.transactions <= best.transactions) return best;
      return { name: winner.name, transactions: winner.transactions, month: month.id };
    }, { name: "—", transactions: 0, month: "" });
  }

  function appendText(parent, tag, className, text) {
    const node = element(tag, className, text);
    parent.appendChild(node);
    return node;
  }

  function renderTicker(rows, selectedId) {
    const wrap = document.querySelector(".ticker-wrap");
    const track = $("#tickerTrack");
    const tickerWindow = track.parentElement;
    track.replaceChildren();
    const topRows = rows.slice(0, config.topLimit);
    if (!topRows.length) {
      wrap.hidden = true;
      tickerWindow.removeAttribute("aria-label");
      return;
    }
    wrap.hidden = false;
    const group = element("div", "ticker-group");
    for (const [index, person] of topRows.entries()) {
      const item = element("span", `ticker-item${isGoatByMonth(person.name, selectedId) ? " is-goat" : ""}`);
      if (index === 0) item.appendChild(crownSvg("ticker-mini-goat"));
      if (isGoatByMonth(person.name, selectedId)) item.appendChild(goatSvg("ticker-mini-goat"));
      appendText(item, "span", "", person.name);
      appendText(item, "span", "sep", "/");
      group.appendChild(item);
    }
    track.append(group, group.cloneNode(true));
    tickerWindow.setAttribute("aria-label", `Top reseller: ${topRows.map(person => person.name).join(", ")}`);
  }

  function renderPodium(rows, selectedId) {
    const podium = $("#podium");
    podium.replaceChildren();
    const top = rows.slice(0, 3);
    const positions = [top[1], top[0], top[2]].filter(Boolean);
    if (!positions.length) {
      podium.appendChild(element("div", "empty-state", "Belum ada data reseller. Daftar Top 10 akan muncul setelah data asli ditambahkan."));
      return;
    }
    for (const person of positions) {
      const rank = rows.indexOf(person) + 1;
      const first = rank === 1;
      const isGoat = isGoatByMonth(person.name, selectedId);
      const card = element("article", `podium-card${first ? " first" : ""}`);
      const topline = element("div", "podium-topline");
      appendText(topline, "span", "rank-number", `RANK ${String(rank).padStart(2, "0")}`);
      const marks = element("span", "podium-marks");
      if (first) marks.appendChild(crownSvg());
      if (isGoat) marks.appendChild(goatSvg("goat-inline"));
      topline.appendChild(marks);
      const detail = element("div", "");
      appendText(detail, "div", "podium-name", person.name);
      appendText(detail, "div", "podium-count", formatNumber(person.transactions));
      appendText(detail, "div", "podium-caption", "JUMLAH TRANSAKSI");
      card.append(topline, detail);
      if (first || isGoat) {
        const state = element("div", "top1-state");
        if (first) state.appendChild(crownSvg("mini-crown"));
        if (isGoat) state.appendChild(goatSvg("goat-inline"));
        state.appendChild(document.createTextNode(first ? (isGoat ? "TOP RESELLER BULAN INI · GOAT" : "TOP RESELLER BULAN INI") : "PEMEGANG GELAR GOAT"));
        card.appendChild(state);
      }
      podium.appendChild(card);
    }
  }

  function renderRankRows(rows, selectedId) {
    const container = $("#rankRows");
    container.replaceChildren();
    if (!rows.length) {
      container.appendChild(element("div", "empty-state", "Belum ada data reseller. Daftar Top 10 akan muncul setelah data asli ditambahkan."));
      return;
    }
    for (const [index, person] of rows.entries()) {
      const rank = index + 1;
      const isGoat = isGoatByMonth(person.name, selectedId);
      const row = element("div", "rank-row");
      appendText(row, "div", "rank-cell", String(rank).padStart(2, "0"));
      const nameCell = element("div", "name-cell");
      if (rank === 1) nameCell.appendChild(crownSvg("mini-crown"));
      appendText(nameCell, "strong", "", person.name);
      row.appendChild(nameCell);
      const transactions = element("div", "transactions-cell");
      transactions.appendChild(document.createTextNode(formatNumber(person.transactions) + " "));
      appendText(transactions, "span", "trx-label", "TRX");
      row.appendChild(transactions);
      const status = element("div", "status-cell");
      if (isGoat) {
        const tag = element("span", "goat-tag");
        tag.append(goatSvg("goat-inline"), document.createTextNode(" GOAT"));
        status.appendChild(tag);
      } else if (rank === 1) {
        status.appendChild(element("span", "top1-tag", "TOP 1"));
      } else {
        status.appendChild(element("span", "empty-tag", "—"));
      }
      row.append(status);
      container.appendChild(row);
    }
  }

  function renderArchive() {
    const container = $("#archiveList");
    container.replaceChildren();
    for (const month of [...sortedMonths].reverse()) {
      const winner = getWinner(month.id);
      const row = element("div", "archive-row");
      appendText(row, "strong", "", month.label);
      appendText(row, "span", "", winner ? `Top 1: ${winner.name} · ${formatNumber(winner.transactions)} trx` : "Data periode ini belum diisi");
      const button = element("button", "", month.id === latestMonth.id ? "Lihat periode" : "Lihat arsip");
      button.type = "button";
      button.addEventListener("click", () => {
        selectedMonthId = month.id;
        $("#periodSelect").value = selectedMonthId;
        renderSelectedMonth();
        window.location.hash = "beranda";
      });
      row.appendChild(button);
      container.appendChild(row);
    }
  }

  function renderGoatHall() {
    $("#goatEmblemMain").replaceChildren(goatSvg());
    const container = $("#goatList");
    container.replaceChildren();
    const goats = [...goatData.goats.values()].sort((a, b) => monthSerial(a.unlockedAt) - monthSerial(b.unlockedAt));
    if (!goats.length) {
      container.appendChild(element("div", "empty-state", "Belum ada pemegang gelar GOAT. Nama reseller akan tercatat di sini setelah mencapai lima bulan berturut-turut sebagai Top 1."));
      return;
    }
    for (const goat of goats) {
      const month = monthById.get(goat.unlockedAt);
      const row = element("div", "goat-list-row");
      row.appendChild(goatSvg("emblem-small"));
      const identity = element("div", "");
      appendText(identity, "strong", "", goat.name);
      appendText(identity, "small", "", "Gelar GOAT permanen · 5× Top 1 berturut-turut");
      row.append(identity, element("div", "since", `Diraih ${month ? month.label : goat.unlockedAt}`));
      container.appendChild(row);
    }
  }

  function renderSelectedMonth() {
    const month = monthById.get(selectedMonthId);
    if (!month) return;
    const rows = sortedData.get(selectedMonthId) || [];
    const total = month.resellers.reduce((sum, person) => sum + person.transactions, 0);
    $("#headerPeriod").textContent = month.label.toLocaleUpperCase("id-ID");
    $("#listPeriod").textContent = month.label.toLocaleUpperCase("id-ID");
    $("#totalTransactions").textContent = formatNumber(total);
    $("#activeResellers").textContent = formatNumber(month.resellers.length);
    renderTicker(rows, selectedMonthId);
    renderPodium(rows, selectedMonthId);
    renderRankRows(rows.slice(0, config.topLimit), selectedMonthId);

    const flag = $("#recordFlag");
    const winner = rows[0];
    const isRecordMonth = selectedMonthId === latestMonth.id && winner && winner.transactions > priorRecord && priorRecord > 0;
    flag.hidden = !isRecordMonth;
    flag.textContent = isRecordMonth ? "✦ REKOR TRANSAKSI TERTINGGI" : "";
    const selectedStreak = goatData.streakByMonth.get(selectedMonthId);
    $("#podiumTitle").textContent = selectedStreak && selectedStreak.count > 1
      ? `Top 1 · ${selectedStreak.count} bulan beruntun.`
      : "Tiga posisi teratas.";
  }

  function populatePeriodSelect() {
    const select = $("#periodSelect");
    select.replaceChildren();
    for (const month of [...sortedMonths].reverse()) {
      const option = element("option", "", month.label);
      option.value = month.id;
      select.appendChild(option);
    }
    select.value = selectedMonthId;
    select.addEventListener("change", () => {
      selectedMonthId = select.value;
      renderSelectedMonth();
    });
  }

  function readVisitorSnapshot() {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(VISITOR_STATE_KEY) || "null");
      if (!isPlainObject(parsed)) return null;
      if (typeof parsed.month !== "string" || typeof parsed.champion !== "string") return null;
      if (!Number.isSafeInteger(parsed.record) || !Array.isArray(parsed.goats)) return null;
      return parsed;
    } catch { return null; }
  }

  function buildCurrentSnapshot() {
    const latestWinner = getWinner(latestMonth.id);
    return {
      month: latestMonth.id,
      champion: latestWinner ? latestWinner.name : "",
      topTransactions: latestWinner ? latestWinner.transactions : 0,
      record: allTimeRecord.transactions,
      goats: [...goatNames]
    };
  }

  function storeVisitorSnapshot(snapshot) {
    try { window.localStorage.setItem(VISITOR_STATE_KEY, JSON.stringify(snapshot)); }
    catch { /* LocalStorage dapat dimatikan atau dibatasi browser; website tetap berjalan. */ }
  }

  function detectAnnouncements() {
    const current = buildCurrentSnapshot();
    const previous = readVisitorSnapshot();
    const manual = config.announcement;
    const events = [];

    if (manual.enabled) {
      let alreadySeen = false;
      if (manual.id) {
        try { alreadySeen = window.localStorage.getItem("qivora_announcement_seen_" + manual.id) === "1"; }
        catch { alreadySeen = false; }
      }
      if (!alreadySeen) {
        const winner = manual.winner || current.champion || "Reseller Qivora";
        const previousWinner = manual.previousWinner || "pemegang posisi sebelumnya";
        if (manual.type === "goat") events.push({ type: "goat", title: "YOU ARE THE GOAT!", copy: `${winner} berhasil menjadi Top 1 selama lima bulan berturut-turut dan resmi masuk GOAT Hall of Fame.`, stat: "5× CONSECUTIVE TOP 1" });
        else if (manual.type === "record") events.push({ type: "record", title: "REKOR BARU!", copy: `${winner} berhasil memecahkan rekor transaksi tertinggi Qivora Store.`, stat: `REKOR BARU · ${formatNumber(manual.transactions || current.topTransactions)} TRANSAKSI` });
        else events.push({ type: "champion", title: "TAHTA BERPINDAH.", copy: `${winner} berhasil mengambil posisi Top 1 dari ${previousWinner}. Selamat atas pencapaian barunya!`, stat: `TOP 1 BULAN INI · ${formatNumber(manual.transactions || current.topTransactions)} TRANSAKSI` });
        if (manual.id) {
          try { window.localStorage.setItem("qivora_announcement_seen_" + manual.id, "1"); } catch { /* optional */ }
        }
      }
    }

    if (previous && previous.champion && current.champion && normaliseName(previous.champion) !== normaliseName(current.champion)) {
      events.push({ type: "champion", title: "TAHTA BERPINDAH.", copy: `${current.champion} kini menempati posisi Top 1, menggantikan ${previous.champion}.`, stat: `TOP 1 · ${formatNumber(current.topTransactions)} TRANSAKSI` });
    }
    if (previous && current.record > previous.record) {
      events.push({ type: "record", title: "REKOR BARU!", copy: `${allTimeRecord.name} mencatat jumlah transaksi Top 1 tertinggi dalam arsip Qivora Store.`, stat: `REKOR · ${formatNumber(allTimeRecord.transactions)} TRANSAKSI` });
    }
    if (previous) {
      const oldGoats = new Set(previous.goats.filter(value => typeof value === "string").map(normaliseName));
      const newlyUnlocked = [...goatNames].filter(name => !oldGoats.has(name));
      if (newlyUnlocked.length) {
        const names = newlyUnlocked.map(key => goatData.goats.get(key).name);
        events.push({ type: "goat", title: "YOU ARE THE GOAT!", copy: `${names.join(" dan ")} berhasil menjadi Top 1 selama lima bulan berturut-turut dan resmi masuk GOAT Hall of Fame.`, stat: "5× CONSECUTIVE TOP 1" });
      }
    }

    storeVisitorSnapshot(current);
    const priority = { goat: 3, record: 2, champion: 1 };
    return events.sort((a, b) => priority[b.type] - priority[a.type]);
  }

  function addConfetti(layer) {
    layer.replaceChildren();
    for (let index = 0; index < 36; index += 1) {
      const piece = element("span", "confetti-piece");
      layer.appendChild(piece);
    }
  }

  function showCelebration(event) {
    const modal = $("#celebrationModal");
    $("#modalEyebrow").textContent = event.type === "goat" ? "QIVORA STORE · PENGHARGAAN TERTINGGI" : event.type === "record" ? "QIVORA STORE · RECORD BREAKER" : "QIVORA STORE · PERGANTIAN JUARA";
    $("#modalTitle").textContent = event.title;
    $("#modalCopy").textContent = event.copy;
    $("#modalStat").textContent = event.stat;
    const symbol = $("#modalSymbol");
    symbol.replaceChildren(event.type === "goat" ? goatSvg("modal-symbol") : event.type === "record" ? crownSvg("modal-symbol") : crownSvg("modal-symbol"));
    addConfetti($("#confettiLayer"));
    modal.classList.add("show");
    $("#modalOkay").focus();
  }

  function closeCelebration() {
    $("#celebrationModal").classList.remove("show");
    if (pendingCelebrations.length) window.setTimeout(() => showCelebration(pendingCelebrations.shift()), 350);
  }

  function attachInteractions() {
    $("#modalClose").addEventListener("click", closeCelebration);
    $("#modalOkay").addEventListener("click", closeCelebration);
    $("#celebrationModal").addEventListener("click", (event) => { if (event.target.id === "celebrationModal") closeCelebration(); });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeCelebration(); });
    $("#menuToggle").addEventListener("click", () => {
      const nav = $("#mobileNav");
      const open = nav.classList.toggle("open");
      $("#menuToggle").setAttribute("aria-expanded", String(open));
      $("#menuToggle").setAttribute("aria-label", open ? "Tutup menu" : "Buka menu");
    });
    $("#mobileNav").querySelectorAll("a").forEach(link => link.addEventListener("click", () => {
      $("#mobileNav").classList.remove("open");
      $("#menuToggle").setAttribute("aria-expanded", "false");
    }));
  }

  function initApp(data) {
    config = data;
    sortedMonths = [...config.months].sort((a, b) => monthSerial(b.id) - monthSerial(a.id));
    monthById = new Map(config.months.map(month => [month.id, month]));
    latestMonth = monthById.get(config.currentPeriod);
    sortedData = new Map(config.months.map(month => [month.id, sortResellers(month.resellers)]));
    goatData = calculateGoatAchievements();
    goatNames = new Set(goatData.goats.keys());
    selectedMonthId = config.currentPeriod;
    allTimeRecord = getAllTimeRecord();
    priorRecord = sortedMonths.filter(month => month.id !== latestMonth.id).reduce((max, month) => Math.max(max, getWinner(month.id)?.transactions || 0), 0);

    document.title = `${config.storeName} — Reseller Leaderboard`;
    document.querySelectorAll(".brand-main, .footer-brand").forEach((node, index) => {
      if (index === 0) node.textContent = config.storeName + ".";
      else {
        const suffix = node.querySelector(".footer-brand-suffix");
        node.textContent = config.storeName + ". ";
        if (suffix) { suffix.textContent = "/ RESELLER"; node.appendChild(suffix); }
      }
    });
    $("#demoNotice").hidden = true;
    populatePeriodSelect();
    renderSelectedMonth();
    renderArchive();
    renderGoatHall();
    pendingCelebrations = detectAnnouncements();
    if (pendingCelebrations.length) window.setTimeout(() => showCelebration(pendingCelebrations.shift()), 650);
    setLoadMessage("", false);
  }

  async function boot() {
    attachInteractions();
    try {
      const data = await fetchData();
      initApp(data);
    } catch (error) {
      console.error("Qivora data load failed:", error);
      setLoadMessage(`Leaderboard belum dapat dimuat: ${error.message} Pastikan data.json valid dan berada satu folder dengan index.html.`, true);
      $("#tickerTrack").replaceChildren();
      $(".ticker-wrap").hidden = true;
      $("#podium").replaceChildren(element("div", "empty-state", "Data leaderboard belum tersedia."));
      $("#rankRows").replaceChildren(element("div", "empty-state", "Periksa file data.json di repository."));
      $("#archiveList").replaceChildren();
      $("#goatList").replaceChildren(element("div", "empty-state", "Data GOAT belum tersedia."));
      $("#periodSelect").disabled = true;
    }
  }

  boot();
})();
