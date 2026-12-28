(() => {
    "use strict";

    const STORAGE_KEY = "aura_invoice_generator_v1";
    const SCHEMA_VERSION = 1;
    const GST_CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const GSTIN_SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z][A-Z0-9][0-9A-Z]$/;
    const INV_NO_REGEX = /^[A-Za-z0-9/-]{1,16}$/;

    const STATE_CODES = [
        ["01", "Jammu and Kashmir"], ["02", "Himachal Pradesh"], ["03", "Punjab"],
        ["04", "Chandigarh"], ["05", "Uttarakhand"], ["06", "Haryana"],
        ["07", "Delhi"], ["08", "Rajasthan"], ["09", "Uttar Pradesh"],
        ["10", "Bihar"], ["11", "Sikkim"], ["12", "Arunachal Pradesh"],
        ["13", "Nagaland"], ["14", "Manipur"], ["15", "Mizoram"],
        ["16", "Tripura"], ["17", "Meghalaya"], ["18", "Assam"],
        ["19", "West Bengal"], ["20", "Jharkhand"], ["21", "Odisha"],
        ["22", "Chhattisgarh"], ["23", "Madhya Pradesh"], ["24", "Gujarat"],
        ["26", "Dadra and Nagar Haveli and Daman and Diu"], ["27", "Maharashtra"],
        ["29", "Karnataka"], ["30", "Goa"], ["31", "Lakshadweep"],
        ["32", "Kerala"], ["33", "Tamil Nadu"], ["34", "Puducherry"],
        ["35", "Andaman and Nicobar Islands"], ["36", "Telangana"],
        ["37", "Andhra Pradesh"], ["38", "Ladakh"],
        ["97", "Other Territory"], ["99", "Centre Jurisdiction / Export"]
    ];

    const CURRENCY_META = {
        INR: { locale: "en-IN", symbol: "₹", unit: "Rupees", sub: "Paise", system: "indian" },
        USD: { locale: "en-US", symbol: "$", unit: "Dollars", sub: "Cents", system: "western" },
        EUR: { locale: "en-IE", symbol: "€", unit: "Euros", sub: "Cents", system: "western" },
        GBP: { locale: "en-GB", symbol: "£", unit: "Pounds", sub: "Pence", system: "western" }
    };

    const $ = (id) => document.getElementById(id);

    function todayIso(offsetDays = 0) {
        const d = new Date();
        d.setDate(d.getDate() + offsetDays);
        return d.toISOString().slice(0, 10);
    }

    function currentFyPrefix() {
        const d = new Date();
        const yr = d.getFullYear() % 100;
        const start = d.getMonth() >= 3 ? yr : (yr + 99) % 100;
        const end = (start + 1) % 100;
        return `${String(start).padStart(2, "0")}-${String(end).padStart(2, "0")}`;
    }

    function defaultInvoice(seq = 1) {
        return {
            docType: "TAX INVOICE",
            invoiceNo: `INV/${currentFyPrefix()}/${String(seq).padStart(3, "0")}`,
            issueDate: todayIso(0),
            dueDate: todayIso(15),
            pageSize: "A4",
            currency: "INR",
            taxMode: "GST_AUTO",
            reverseCharge: "No",
            lutNumber: "",
            flatTaxRate: "0",
            roundOffEnabled: false,
            client: {
                name: "",
                state: "33",
                address: "",
                country: "India",
                gstin: "",
                email: "",
                shipTo: ""
            },
            items: [
                { desc: "Web Development Services", hsn: "998314", qty: "1", unit: "NOS", rate: "15000.00", disc: "0", tax: "18" }
            ],
            paymentTerms: "Net 15 days from issue date.",
            notes: "Thank you for your business."
        };
    }

    function defaultStore() {
        return {
            schemaVersion: SCHEMA_VERSION,
            theme: "light",
            seq: 1,
            profile: {
                name: "",
                state: "33",
                address: "",
                gstin: "",
                pan: "",
                email: "",
                phone: "",
                logoDataUrl: "",
                upiVpa: "",
                upiPayeeName: "",
                bankName: "",
                bankAccount: "",
                bankIfsc: "",
                bankSwift: "",
                signatoryName: "Authorised Signatory"
            },
            clients: [],
            history: [],
            draft: defaultInvoice(1)
        };
    }

    let store = loadStore();
    let toastTimer = null;

    function showToast(msg) {
        const el = $("storageNotice");
        el.textContent = msg;
        el.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
    }

    function sanitizeStore(raw) {
        const base = defaultStore();
        if (!raw || typeof raw !== "object") return base;
        const next = {
            schemaVersion: SCHEMA_VERSION,
            theme: raw.theme === "dark" ? "dark" : "light",
            seq: Number.isInteger(raw.seq) && raw.seq > 0 ? raw.seq : 1,
            profile: { ...base.profile, ...(raw.profile && typeof raw.profile === "object" ? raw.profile : {}) },
            clients: Array.isArray(raw.clients) ? raw.clients.slice(0, 200) : [],
            history: Array.isArray(raw.history) ? raw.history.slice(0, 100) : [],
            draft: { ...base.draft, ...(raw.draft && typeof raw.draft === "object" ? raw.draft : {}) }
        };
        if (!Array.isArray(next.draft.items) || next.draft.items.length === 0) {
            next.draft.items = defaultInvoice(next.seq).items;
        }
        return next;
    }

    function loadStore() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return defaultStore();
            return sanitizeStore(JSON.parse(raw));
        } catch {
            return defaultStore();
        }
    }

    function saveStore() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
            return true;
        } catch (err) {
            showToast("Storage full (localStorage quota). Export JSON backup or remove large logo.");
            return false;
        }
    }

    // ---- VALIDATION ----
    function gstinCheckChar(first14) {
        let total = 0;
        for (let i = 0; i < 14; i++) {
            const cp = GST_CHARSET.indexOf(first14[i]);
            if (cp < 0) return null;
            const factor = i % 2 === 0 ? 1 : 2;
            const prod = cp * factor;
            total += Math.floor(prod / 36) + (prod % 36);
        }
        return GST_CHARSET[(36 - (total % 36)) % 36];
    }

    function validateGstin(raw) {
        const g = String(raw || "").trim().toUpperCase().replace(/[\s-]/g, "");
        if (!g) return { state: "empty", msg: "" };
        if (!GSTIN_SHAPE.test(g)) return { state: "err", msg: "Invalid 15-char GSTIN structure." };
        const code = g.slice(0, 2);
        const st = STATE_CODES.find((s) => s[0] === code);
        const expected = gstinCheckChar(g.slice(0, 14));
        if (expected !== g[14]) {
            return { state: "err", msg: `Checksum mismatch (expected ${expected}, got ${g[14]}).` };
        }
        const label = st ? `${code} ${st[1]}` : `code ${code}`;
        return { state: "ok", msg: `Valid format & checksum (${label}). Not live-verified.` };
    }

    // ---- DETERMINISTIC MINOR-UNIT INTEGER MATH ----
    function parseScaled(val, decimals) {
        const s = String(val ?? "").trim().replace(/,/g, "");
        if (!s || isNaN(Number(s))) return 0;
        const num = Math.max(0, Number(s));
        return Math.round(num * Math.pow(10, decimals));
    }

    function roundHalfUpDiv(num, den) {
        if (den <= 0) return 0;
        return Math.floor((num + Math.floor(den / 2)) / den);
    }

    function resolveTaxRegime(d) {
        if (d.docType === "BILL OF SUPPLY" || d.taxMode === "NONE") return "NONE";
        if (d.taxMode === "EXPORT_LUT") return "EXPORT_LUT";
        if (d.taxMode === "FLAT") return "FLAT";
        if (d.taxMode === "INTRA") return "INTRA";
        if (d.taxMode === "IGST") return "IGST";
        return (store.profile.state === d.client.state && d.client.state !== "99") ? "INTRA" : "IGST";
    }

    function computeTotals(d) {
        const regime = resolveTaxRegime(d);
        const flatBps = parseScaled(d.flatTaxRate, 2); // 1% = 100 bps
        let subtotalMinor = 0;
        let totalDiscMinor = 0;
        let totalTaxableMinor = 0;
        let totalCgstMinor = 0;
        let totalSgstMinor = 0;
        let totalIgstMinor = 0;
        let totalFlatTaxMinor = 0;

        const rows = d.items.map((item) => {
            const qtyScaled = parseScaled(item.qty, 3);      // 1.000 = 1000
            const rateMinor = parseScaled(item.rate, 2);     // Rs 1.00 = 100 paise
            const discBps = Math.min(10000, parseScaled(item.disc, 2));
            const gstBps = Math.min(10000, parseScaled(item.tax, 2));

            const grossMinor = roundHalfUpDiv(qtyScaled * rateMinor, 1000);
            const discMinor = roundHalfUpDiv(grossMinor * discBps, 10000);
            const taxableMinor = grossMinor - discMinor;

            let cgstMinor = 0, sgstMinor = 0, igstMinor = 0, flatTaxMinor = 0, taxMinor = 0;
            if (regime === "INTRA") {
                taxMinor = roundHalfUpDiv(taxableMinor * gstBps, 10000);
                cgstMinor = Math.floor(taxMinor / 2);
                sgstMinor = taxMinor - cgstMinor; // deterministic remainder assignment
            } else if (regime === "IGST") {
                taxMinor = roundHalfUpDiv(taxableMinor * gstBps, 10000);
                igstMinor = taxMinor;
            } else if (regime === "FLAT") {
                taxMinor = roundHalfUpDiv(taxableMinor * flatBps, 10000);
                flatTaxMinor = taxMinor;
            }

            const lineTotalMinor = taxableMinor + taxMinor;
            subtotalMinor += grossMinor;
            totalDiscMinor += discMinor;
            totalTaxableMinor += taxableMinor;
            totalCgstMinor += cgstMinor;
            totalSgstMinor += sgstMinor;
            totalIgstMinor += igstMinor;
            totalFlatTaxMinor += flatTaxMinor;

            return {
                ...item,
                grossMinor,
                discMinor,
                taxableMinor,
                cgstMinor,
                sgstMinor,
                igstMinor,
                flatTaxMinor,
                taxMinor,
                lineTotalMinor,
                effectiveGstPct: (gstBps / 100).toFixed(gstBps % 100 === 0 ? 0 : 2)
            };
        });

        const totalTaxMinor = totalCgstMinor + totalSgstMinor + totalIgstMinor + totalFlatTaxMinor;
        const rawGrandMinor = totalTaxableMinor + totalTaxMinor;
        let roundOffMinor = 0;
        let grandTotalMinor = rawGrandMinor;

        if (d.roundOffEnabled) {
            grandTotalMinor = roundHalfUpDiv(rawGrandMinor, 100) * 100;
            roundOffMinor = grandTotalMinor - rawGrandMinor;
        }

        return {
            regime,
            rows,
            subtotalMinor,
            totalDiscMinor,
            totalTaxableMinor,
            totalCgstMinor,
            totalSgstMinor,
            totalIgstMinor,
            totalFlatTaxMinor,
            totalTaxMinor,
            roundOffMinor,
            grandTotalMinor
        };
    }

    function formatMoney(minor, currencyCode) {
        const meta = CURRENCY_META[currencyCode] || CURRENCY_META.INR;
        return new Intl.NumberFormat(meta.locale, {
            style: "currency",
            currency: currencyCode,
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }).format(minor / 100);
    }

    // ---- AMOUNT IN WORDS ----
    const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
        "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
    const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

    function twoDigitWords(n) {
        if (n < 20) return ONES[n];
        return TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : "");
    }
    function threeDigitWords(n) {
        const h = Math.floor(n / 100);
        const rem = n % 100;
        return (h ? ONES[h] + " Hundred" + (rem ? " " : "") : "") + (rem ? twoDigitWords(rem) : "");
    }

    function intToWordsIndian(n) {
        if (n === 0) return "Zero";
        const parts = [];
        const crore = Math.floor(n / 10000000); n %= 10000000;
        const lakh = Math.floor(n / 100000); n %= 100000;
        const thousand = Math.floor(n / 1000); n %= 1000;
        if (crore) parts.push(intToWordsIndian(crore) + " Crore");
        if (lakh) parts.push(twoDigitWords(lakh) + " Lakh");
        if (thousand) parts.push(twoDigitWords(thousand) + " Thousand");
        if (n) parts.push(threeDigitWords(n));
        return parts.join(" ");
    }

    function intToWordsWestern(n) {
        if (n === 0) return "Zero";
        const parts = [];
        const billion = Math.floor(n / 1000000000); n %= 1000000000;
        const million = Math.floor(n / 1000000); n %= 1000000;
        const thousand = Math.floor(n / 1000); n %= 1000;
        if (billion) parts.push(threeDigitWords(billion) + " Billion");
        if (million) parts.push(threeDigitWords(million) + " Million");
        if (thousand) parts.push(threeDigitWords(thousand) + " Thousand");
        if (n) parts.push(threeDigitWords(n));
        return parts.join(" ");
    }

    function amountInWords(minor, currencyCode) {
        const meta = CURRENCY_META[currencyCode] || CURRENCY_META.INR;
        const whole = Math.floor(minor / 100);
        const frac = minor % 100;
        const converter = meta.system === "indian" ? intToWordsIndian : intToWordsWestern;
        const wholeStr = `${converter(whole)} ${meta.unit}`;
        if (frac === 0) return `${wholeStr} Only`;
        return `${wholeStr} and ${twoDigitWords(frac)} ${meta.sub} Only`;
    }

    // ---- UPI DEEP LINK (%20 encoding for broad PSP compatibility) ----
    function buildUpiUri(amountMinor) {
        const vpa = store.profile.upiVpa.trim();
        if (!vpa || store.draft.currency !== "INR" || amountMinor <= 0) return null;
        const pn = (store.profile.upiPayeeName || store.profile.name || "Payee").trim().slice(0, 50);
        const am = (amountMinor / 100).toFixed(2);
        const tr = store.draft.invoiceNo.trim().slice(0, 35);
        const tn = `Invoice ${tr}`.slice(0, 80);
        const entries = [
            ["pa", vpa],
            ["pn", pn],
            ["am", am],
            ["cu", "INR"],
            ["tn", tn],
            ["tr", tr]
        ];
        const query = entries.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
        return `upi://pay?${query}`;
    }

    // ---- SAFE DOM HELPERS ----
    function clearEl(el) { while (el.firstChild) el.removeChild(el.firstChild); }
    function td(text, cls = "") {
        const cell = document.createElement("td");
        cell.textContent = text;
        if (cls) cell.className = cls;
        return cell;
    }
    function th(text, cls = "") {
        const cell = document.createElement("th");
        cell.textContent = text;
        if (cls) cell.className = cls;
        return cell;
    }

    function stateLabel(code) {
        const match = STATE_CODES.find((s) => s[0] === code);
        return match ? `${match[0]} — ${match[1]}` : code;
    }

    function populateStates(selectEl) {
        clearEl(selectEl);
        for (const [code, name] of STATE_CODES) {
            const opt = document.createElement("option");
            opt.value = code;
            opt.textContent = `${code} — ${name}`;
            selectEl.appendChild(opt);
        }
    }

    // ---- RENDERING ----
    function renderClientPresets() {
        const sel = $("clientPresetSelect");
        const prev = sel.value;
        clearEl(sel);
        const def = document.createElement("option");
        def.value = "";
        def.textContent = `Load saved client (${store.clients.length})...`;
        sel.appendChild(def);
        store.clients.forEach((c, idx) => {
            const opt = document.createElement("option");
            opt.value = String(idx);
            opt.textContent = c.name || `Client ${idx + 1}`;
            sel.appendChild(opt);
        });
        if (prev && store.clients[Number(prev)]) sel.value = prev;
    }

    function renderHistory() {
        const wrap = $("historyList");
        clearEl(wrap);
        if (store.history.length === 0) {
            const p = document.createElement("p");
            p.className = "hint";
            p.textContent = "No saved snapshots yet. Click 'Save Copy' to archive an invoice.";
            wrap.appendChild(p);
            return;
        }
        store.history.forEach((entry, idx) => {
            const row = document.createElement("div");
            row.className = "history-row";
            const meta = document.createElement("div");
            meta.className = "history-meta";
            const title = document.createElement("strong");
            title.textContent = `${entry.invoiceNo} · ${entry.clientName || "Unnamed Client"}`;
            const sub = document.createElement("span");
            sub.textContent = `${entry.issueDate} · ${formatMoney(entry.grandTotalMinor, entry.currency)}`;
            meta.append(title, sub);

            const btns = document.createElement("div");
            btns.className = "history-btns";
            const loadBtn = document.createElement("button");
            loadBtn.type = "button";
            loadBtn.className = "btn btn-sm btn-ghost";
            loadBtn.textContent = "Load";
            loadBtn.addEventListener("click", () => {
                store.draft = JSON.parse(JSON.stringify(entry.draft));
                syncFormFromStore();
                saveStore();
                renderAll();
                showToast(`Loaded ${entry.invoiceNo}`);
            });
            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "btn btn-sm btn-ghost";
            delBtn.textContent = "Del";
            delBtn.addEventListener("click", () => {
                store.history.splice(idx, 1);
                saveStore();
                renderHistory();
            });
            btns.append(loadBtn, delBtn);
            row.append(meta, btns);
            wrap.appendChild(row);
        });
    }

    function renderEditorItems() {
        const tbody = $("itemsTbody");
        clearEl(tbody);
        store.draft.items.forEach((item, idx) => {
            const tr = document.createElement("tr");
            const fields = [
                ["desc", "text", "Item or service"],
                ["hsn", "text", "998314"],
                ["qty", "number", "1"],
                ["unit", "text", "NOS"],
                ["rate", "number", "0.00"],
                ["disc", "number", "0"],
                ["tax", "number", "18"]
            ];
            for (const [key, type, ph] of fields) {
                const cell = document.createElement("td");
                const input = document.createElement("input");
                input.type = type;
                if (type === "number") { input.step = "any"; input.min = "0"; }
                input.placeholder = ph;
                input.value = item[key] ?? "";
                input.addEventListener("input", (e) => {
                    store.draft.items[idx][key] = e.target.value;
                    saveStore();
                    renderPreview();
                });
                cell.appendChild(input);
                tr.appendChild(cell);
            }
            const act = document.createElement("td");
            const rm = document.createElement("button");
            rm.type = "button";
            rm.className = "btn-icon";
            rm.title = "Remove row";
            rm.textContent = "×";
            rm.addEventListener("click", () => {
                if (store.draft.items.length === 1) {
                    store.draft.items[0] = { desc: "", hsn: "", qty: "1", unit: "NOS", rate: "0", disc: "0", tax: "18" };
                } else {
                    store.draft.items.splice(idx, 1);
                }
                saveStore();
                renderEditorItems();
                renderPreview();
            });
            act.appendChild(rm);
            tr.appendChild(act);
            tbody.appendChild(tr);
        });
    }

    function applyPageSizeCss(size) {
        $("dynamicPageSize").textContent = `@page { size: ${size === "Letter" ? "letter" : "A4"} portrait; margin: 12mm; }`;
    }

    function renderPreview() {
        const d = store.draft;
        const p = store.profile;
        const calc = computeTotals(d);

        applyPageSizeCss(d.pageSize);
        $("flatTaxWrap").hidden = d.taxMode !== "FLAT";
        $("lutWrap").hidden = d.taxMode !== "EXPORT_LUT";

        const badgeMap = {
            INTRA: "CGST + SGST (Intra-State)",
            IGST: "IGST (Inter-State)",
            EXPORT_LUT: "Export LUT (0% Tax)",
            FLAT: "Flat Tax",
            NONE: "No Tax"
        };
        $("taxRegimeBadge").textContent = badgeMap[calc.regime] || calc.regime;

        // Validation hints
        const invOk = INV_NO_REGEX.test(d.invoiceNo.trim());
        $("invoiceNoStatus").textContent = invOk ? "Valid Rule 46 serial (1–16 chars)" : "Max 16 chars: letters, digits, - and /";
        $("invoiceNoStatus").className = `hint ${invOk ? "ok" : "err"}`;

        const supG = validateGstin(p.gstin);
        $("supplierGstinStatus").textContent = supG.msg;
        $("supplierGstinStatus").className = `hint ${supG.state === "ok" ? "ok" : supG.state === "err" ? "err" : ""}`;

        const cliG = validateGstin(d.client.gstin);
        $("clientGstinStatus").textContent = cliG.msg;
        $("clientGstinStatus").className = `hint ${cliG.state === "ok" ? "ok" : cliG.state === "err" ? "err" : ""}`;

        // Header
        const logo = $("pvLogo");
        if (p.logoDataUrl) { logo.src = p.logoDataUrl; logo.hidden = false; } else { logo.hidden = true; logo.removeAttribute("src"); }
        $("pvSupplierName").textContent = p.name || "Your Business Name";
        $("pvSupplierAddress").textContent = p.address || "";
        const supMeta = [];
        if (p.gstin) supMeta.push(`GSTIN: ${p.gstin.toUpperCase()}`);
        if (p.pan) supMeta.push(`PAN: ${p.pan.toUpperCase()}`);
        supMeta.push(`State: ${stateLabel(p.state)}`);
        $("pvSupplierMeta").textContent = supMeta.join("  ·  ");
        $("pvSupplierContact").textContent = [p.email, p.phone].filter(Boolean).join("  ·  ");

        $("pvDocType").textContent = d.docType;
        $("pvCopyMark").textContent = d.docType === "TAX INVOICE" ? "Original for Recipient" : "Client Copy";
        $("pvInvoiceNo").textContent = d.invoiceNo || "—";
        $("pvIssueDate").textContent = d.issueDate || "—";
        $("pvDueDate").textContent = d.dueDate || "—";
        $("pvReverseCharge").textContent = d.reverseCharge;

        // Export LUT endorsement (Rule 46 proviso)
        const endBox = $("pvEndorsement");
        if (calc.regime === "EXPORT_LUT") {
            endBox.hidden = false;
            endBox.textContent = "SUPPLY MEANT FOR EXPORT UNDER BOND OR LETTER OF UNDERTAKING WITHOUT PAYMENT OF INTEGRATED TAX"
                + (d.lutNumber ? ` · LUT Ref: ${d.lutNumber}` : "");
        } else {
            endBox.hidden = true;
            endBox.textContent = "";
        }

        // Parties
        $("pvClientName").textContent = d.client.name || "Client Name";
        $("pvClientAddress").textContent = d.client.address || "";
        const cliMeta = [];
        if (d.client.gstin) cliMeta.push(`GSTIN/UIN: ${d.client.gstin.toUpperCase()}`);
        if (d.client.email) cliMeta.push(d.client.email);
        $("pvClientMeta").textContent = cliMeta.join("  ·  ");
        $("pvPlaceOfSupply").textContent = calc.regime === "EXPORT_LUT"
            ? `Country of Destination: ${d.client.country || "—"}`
            : `Place of Supply: ${stateLabel(d.client.state)}`;

        const shipBox = $("pvShipToBox");
        if (d.client.shipTo.trim()) {
            shipBox.hidden = false;
            $("pvShipToAddress").textContent = d.client.shipTo;
        } else {
            shipBox.hidden = true;
        }

        // Line items table
        const thead = $("pvItemsThead");
        const tbody = $("pvItemsTbody");
        clearEl(thead);
        clearEl(tbody);

        const headRow = document.createElement("tr");
        headRow.append(
            th("#"), th("Description"), th("HSN/SAC"), th("Qty", "num"),
            th("Rate", "num"), th("Disc", "num"), th("Taxable", "num")
        );
        if (calc.regime === "INTRA") { headRow.append(th("CGST", "num"), th("SGST", "num")); }
        else if (calc.regime === "IGST") { headRow.append(th("IGST", "num")); }
        else if (calc.regime === "FLAT") { headRow.append(th("Tax", "num")); }
        headRow.append(th("Total", "num"));
        thead.appendChild(headRow);

        calc.rows.forEach((r, idx) => {
            const tr = document.createElement("tr");
            tr.append(
                td(String(idx + 1)),
                td(r.desc || "—"),
                td(r.hsn || "—"),
                td(`${r.qty || 0} ${r.unit || ""}`.trim(), "num"),
                td(formatMoney(parseScaled(r.rate, 2), d.currency), "num"),
                td(r.discMinor ? formatMoney(r.discMinor, d.currency) : "—", "num"),
                td(formatMoney(r.taxableMinor, d.currency), "num")
            );
            if (calc.regime === "INTRA") {
                tr.append(
                    td(formatMoney(r.cgstMinor, d.currency), "num"),
                    td(formatMoney(r.sgstMinor, d.currency), "num")
                );
            } else if (calc.regime === "IGST") {
                tr.append(td(`${formatMoney(r.igstMinor, d.currency)} (${r.effectiveGstPct}%)`, "num"));
            } else if (calc.regime === "FLAT") {
                tr.append(td(formatMoney(r.flatTaxMinor, d.currency), "num"));
            }
            tr.append(td(formatMoney(r.lineTotalMinor, d.currency), "num"));
            tbody.appendChild(tr);
        });

        // Totals
        const tt = $("pvTotalsTable");
        clearEl(tt);
        const addTot = (label, val, cls = "") => {
            const tr = document.createElement("tr");
            if (cls) tr.className = cls;
            tr.append(td(label), td(val));
            tt.appendChild(tr);
        };
        addTot("Gross Subtotal", formatMoney(calc.subtotalMinor, d.currency));
        if (calc.totalDiscMinor > 0) addTot("Discount", `−${formatMoney(calc.totalDiscMinor, d.currency)}`);
        addTot("Taxable Value", formatMoney(calc.totalTaxableMinor, d.currency));
        if (calc.regime === "INTRA") {
            addTot("CGST", formatMoney(calc.totalCgstMinor, d.currency));
            addTot("SGST", formatMoney(calc.totalSgstMinor, d.currency));
        } else if (calc.regime === "IGST") {
            addTot("IGST", formatMoney(calc.totalIgstMinor, d.currency));
        } else if (calc.regime === "FLAT") {
            addTot(`Tax (${d.flatTaxRate || 0}%)`, formatMoney(calc.totalFlatTaxMinor, d.currency));
        }
        if (calc.roundOffMinor !== 0) {
            const sign = calc.roundOffMinor > 0 ? "+" : "−";
            addTot("Round Off", `${sign}${formatMoney(Math.abs(calc.roundOffMinor), d.currency)}`);
        }
        addTot("Grand Total", formatMoney(calc.grandTotalMinor, d.currency), "grand-row");

        $("pvAmountWords").textContent = amountInWords(calc.grandTotalMinor, d.currency);

        // Payment details
        const payWrap = $("pvPaymentDetails");
        clearEl(payWrap);
        const addPay = (k, v) => {
            if (!v) return;
            const div = document.createElement("div");
            const strong = document.createElement("strong");
            strong.textContent = `${k}: `;
            div.append(strong, document.createTextNode(v));
            payWrap.appendChild(div);
        };
        addPay("Bank", p.bankName);
        addPay("A/C / IBAN", p.bankAccount);
        addPay("IFSC", p.bankIfsc);
        addPay("SWIFT/BIC", p.bankSwift);
        addPay("UPI ID", p.upiVpa);

        const upiUri = buildUpiUri(calc.grandTotalMinor);
        const upiWrap = $("pvUpiWrap");
        if (upiUri) {
            upiWrap.hidden = false;
            const link = $("pvUpiLink");
            link.href = upiUri;
            link.textContent = `Pay ${formatMoney(calc.grandTotalMinor, "INR")} via UPI`;
        } else {
            upiWrap.hidden = true;
        }

        $("pvTerms").textContent = d.paymentTerms || "";
        $("pvNotes").textContent = d.notes || "";
        $("pvSigFor").textContent = `For ${p.name || "Your Business Name"}`;
        $("pvSigLabel").textContent = p.signatoryName || "Authorised Signatory";
    }

    function renderAll() {
        document.documentElement.dataset.theme = store.theme;
        renderEditorItems();
        renderClientPresets();
        renderHistory();
        renderPreview();
    }

    function syncFormFromStore() {
        const d = store.draft;
        const p = store.profile;
        $("docType").value = d.docType;
        $("invoiceNo").value = d.invoiceNo;
        $("issueDate").value = d.issueDate;
        $("dueDate").value = d.dueDate;
        $("pageSize").value = d.pageSize;
        $("currency").value = d.currency;
        $("taxMode").value = d.taxMode;
        $("reverseCharge").value = d.reverseCharge;
        $("lutNumber").value = d.lutNumber || "";
        $("flatTaxRate").value = d.flatTaxRate || "0";
        $("roundOffEnabled").checked = Boolean(d.roundOffEnabled);

        $("supplierName").value = p.name;
        $("supplierState").value = p.state;
        $("supplierAddress").value = p.address;
        $("supplierGstin").value = p.gstin;
        $("supplierPan").value = p.pan;
        $("supplierEmail").value = p.email;
        $("supplierPhone").value = p.phone;
        $("upiVpa").value = p.upiVpa;
        $("upiPayeeName").value = p.upiPayeeName;
        $("bankName").value = p.bankName;
        $("bankAccount").value = p.bankAccount;
        $("bankIfsc").value = p.bankIfsc;
        $("bankSwift").value = p.bankSwift;
        $("signatoryName").value = p.signatoryName;

        $("clientName").value = d.client.name;
        $("clientState").value = d.client.state;
        $("clientAddress").value = d.client.address;
        $("clientCountry").value = d.client.country;
        $("clientGstin").value = d.client.gstin;
        $("clientEmail").value = d.client.email;
        $("shipToAddress").value = d.client.shipTo;

        $("paymentTerms").value = d.paymentTerms;
        $("invoiceNotes").value = d.notes;
    }

    // ---- CANVAS LOGO DOWNSCALING ----
    function handleLogoUpload(file) {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            const img = new Image();
            img.onload = () => {
                const maxDim = 320;
                const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
                const w = Math.max(1, Math.round(img.width * scale));
                const h = Math.max(1, Math.round(img.height * scale));
                const canvas = document.createElement("canvas");
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext("2d");
                ctx.drawImage(img, 0, 0, w, h);
                const dataUrl = canvas.toDataURL("image/png");
                store.profile.logoDataUrl = dataUrl;
                if (saveStore()) showToast(`Logo resized to ${w}×${h}px and saved.`);
                renderPreview();
            };
            img.onerror = () => showToast("Could not decode image file.");
            img.src = String(reader.result);
        };
        reader.readAsDataURL(file);
    }

    // ---- SUMMARY & CLIPBOARD ----
    function buildPlainSummary() {
        const d = store.draft;
        const p = store.profile;
        const calc = computeTotals(d);
        const lines = [
            `*${d.docType}* — ${d.invoiceNo}`,
            `From: ${p.name || "—"}`,
            `To: ${d.client.name || "—"}`,
            `Issued: ${d.issueDate || "—"} | Due: ${d.dueDate || "—"}`,
            "",
            `Taxable: ${formatMoney(calc.totalTaxableMinor, d.currency)}`
        ];
        if (calc.regime === "INTRA") {
            lines.push(`CGST: ${formatMoney(calc.totalCgstMinor, d.currency)} | SGST: ${formatMoney(calc.totalSgstMinor, d.currency)}`);
        } else if (calc.regime === "IGST") {
            lines.push(`IGST: ${formatMoney(calc.totalIgstMinor, d.currency)}`);
        } else if (calc.regime === "FLAT") {
            lines.push(`Tax: ${formatMoney(calc.totalFlatTaxMinor, d.currency)}`);
        }
        lines.push(`*Total Payable: ${formatMoney(calc.grandTotalMinor, d.currency)}*`);
        if (p.upiVpa && d.currency === "INR") lines.push(`UPI: ${p.upiVpa}`);
        if (p.bankAccount) lines.push(`Bank: ${p.bankName || ""} A/C ${p.bankAccount} ${p.bankIfsc ? "IFSC " + p.bankIfsc : ""}`.trim());
        const upi = buildUpiUri(calc.grandTotalMinor);
        if (upi) lines.push(`Pay link: ${upi}`);
        return lines.join("\n");
    }

    async function copyText(text) {
        if (navigator.clipboard && window.isSecureContext) {
            try {
                await navigator.clipboard.writeText(text);
                showToast("Summary copied to clipboard.");
                return;
            } catch { /* fall through */ }
        }
        const ta = $("summaryOutput");
        ta.focus();
        ta.select();
        try {
            document.execCommand("copy");
            showToast("Summary copied to clipboard.");
        } catch {
            showToast("Select the text and press Ctrl+C / Cmd+C.");
        }
    }

    // ---- WIRE EVENTS ----
    function bind(id, getter) {
        const el = $(id);
        const ev = el.type === "checkbox" || el.tagName === "SELECT" || el.type === "date" ? "change" : "input";
        el.addEventListener(ev, () => {
            getter(el);
            saveStore();
            renderPreview();
        });
    }

    function init() {
        populateStates($("supplierState"));
        populateStates($("clientState"));
        syncFormFromStore();
        renderAll();

        bind("docType", (el) => { store.draft.docType = el.value; });
        bind("invoiceNo", (el) => { store.draft.invoiceNo = el.value; });
        bind("issueDate", (el) => { store.draft.issueDate = el.value; });
        bind("dueDate", (el) => { store.draft.dueDate = el.value; });
        bind("pageSize", (el) => { store.draft.pageSize = el.value; });
        bind("currency", (el) => { store.draft.currency = el.value; });
        bind("taxMode", (el) => { store.draft.taxMode = el.value; });
        bind("reverseCharge", (el) => { store.draft.reverseCharge = el.value; });
        bind("lutNumber", (el) => { store.draft.lutNumber = el.value; });
        bind("flatTaxRate", (el) => { store.draft.flatTaxRate = el.value; });
        bind("roundOffEnabled", (el) => { store.draft.roundOffEnabled = el.checked; });

        bind("supplierName", (el) => { store.profile.name = el.value; });
        bind("supplierState", (el) => { store.profile.state = el.value; });
        bind("supplierAddress", (el) => { store.profile.address = el.value; });
        bind("supplierGstin", (el) => { store.profile.gstin = el.value; });
        bind("supplierPan", (el) => { store.profile.pan = el.value; });
        bind("supplierEmail", (el) => { store.profile.email = el.value; });
        bind("supplierPhone", (el) => { store.profile.phone = el.value; });
        bind("upiVpa", (el) => { store.profile.upiVpa = el.value; });
        bind("upiPayeeName", (el) => { store.profile.upiPayeeName = el.value; });
        bind("bankName", (el) => { store.profile.bankName = el.value; });
        bind("bankAccount", (el) => { store.profile.bankAccount = el.value; });
        bind("bankIfsc", (el) => { store.profile.bankIfsc = el.value; });
        bind("bankSwift", (el) => { store.profile.bankSwift = el.value; });
        bind("signatoryName", (el) => { store.profile.signatoryName = el.value; });

        bind("clientName", (el) => { store.draft.client.name = el.value; });
        bind("clientState", (el) => { store.draft.client.state = el.value; });
        bind("clientAddress", (el) => { store.draft.client.address = el.value; });
        bind("clientCountry", (el) => { store.draft.client.country = el.value; });
        bind("clientGstin", (el) => { store.draft.client.gstin = el.value; });
        bind("clientEmail", (el) => { store.draft.client.email = el.value; });
        bind("shipToAddress", (el) => { store.draft.client.shipTo = el.value; });

        bind("paymentTerms", (el) => { store.draft.paymentTerms = el.value; });
        bind("invoiceNotes", (el) => { store.draft.notes = el.value; });

        $("btnAddItem").addEventListener("click", () => {
            store.draft.items.push({ desc: "", hsn: "", qty: "1", unit: "NOS", rate: "0.00", disc: "0", tax: "18" });
            saveStore();
            renderEditorItems();
            renderPreview();
        });

        $("btnSaveProfile").addEventListener("click", () => {
            if (saveStore()) showToast("Supplier profile saved locally.");
        });

        $("logoUpload").addEventListener("change", (e) => {
            handleLogoUpload(e.target.files[0]);
            e.target.value = "";
        });

        $("btnRemoveLogo").addEventListener("click", () => {
            store.profile.logoDataUrl = "";
            saveStore();
            renderPreview();
            showToast("Logo removed.");
        });

        $("btnSaveClient").addEventListener("click", () => {
            const c = store.draft.client;
            if (!c.name.trim()) return showToast("Enter a client name first.");
            const idx = store.clients.findIndex((x) => x.name.toLowerCase() === c.name.trim().toLowerCase());
            const copy = { ...c };
            if (idx >= 0) store.clients[idx] = copy; else store.clients.push(copy);
            saveStore();
            renderClientPresets();
            showToast(`Saved client "${c.name}".`);
        });

        $("clientPresetSelect").addEventListener("change", (e) => {
            if (!e.target.value) return;
            const c = store.clients[Number(e.target.value)];
            if (!c) return;
            store.draft.client = { ...c };
            syncFormFromStore();
            saveStore();
            renderPreview();
            showToast(`Loaded client "${c.name}".`);
        });

        $("btnDeleteClient").addEventListener("click", () => {
            const sel = $("clientPresetSelect");
            if (!sel.value) return showToast("Select a saved client to delete.");
            store.clients.splice(Number(sel.value), 1);
            saveStore();
            renderClientPresets();
            showToast("Client preset deleted.");
        });

        $("btnNewInvoice").addEventListener("click", () => {
            store.seq += 1;
            store.draft = defaultInvoice(store.seq);
            syncFormFromStore();
            saveStore();
            renderAll();
            showToast(`Started ${store.draft.invoiceNo}`);
        });

        $("btnSaveHistory").addEventListener("click", () => {
            const calc = computeTotals(store.draft);
            store.history.unshift({
                invoiceNo: store.draft.invoiceNo,
                clientName: store.draft.client.name,
                issueDate: store.draft.issueDate,
                currency: store.draft.currency,
                grandTotalMinor: calc.grandTotalMinor,
                draft: JSON.parse(JSON.stringify(store.draft))
            });
            store.history = store.history.slice(0, 100);
            saveStore();
            renderHistory();
            showToast(`Archived ${store.draft.invoiceNo}`);
        });

        $("btnExportJson").addEventListener("click", () => {
            const blob = new Blob([JSON.stringify(store, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `aura-invoice-backup-${todayIso(0)}.json`;
            a.click();
            URL.revokeObjectURL(url);
            showToast("Backup JSON downloaded.");
        });

        $("btnImportJson").addEventListener("click", () => $("importJsonFile").click());
        $("importJsonFile").addEventListener("change", (e) => {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
                try {
                    store = sanitizeStore(JSON.parse(String(reader.result)));
                    syncFormFromStore();
                    saveStore();
                    renderAll();
                    showToast("Backup restored successfully.");
                } catch {
                    showToast("Invalid JSON backup file.");
                }
            };
            reader.readAsText(file);
            e.target.value = "";
        });

        $("btnCopySummary").addEventListener("click", () => {
            $("summaryOutput").value = buildPlainSummary();
            $("summaryModal").hidden = false;
        });
        $("btnCloseSummary").addEventListener("click", () => { $("summaryModal").hidden = true; });
        $("btnCopyModalSummary").addEventListener("click", () => copyText($("summaryOutput").value));
        $("btnOpenWhatsapp").addEventListener("click", () => {
            const url = `https://wa.me/?text=${encodeURIComponent($("summaryOutput").value)}`;
            window.open(url, "_blank", "noopener,noreferrer");
        });

        $("btnThemeToggle").addEventListener("click", () => {
            store.theme = store.theme === "dark" ? "light" : "dark";
            document.documentElement.dataset.theme = store.theme;
            saveStore();
        });

        $("btnPrintPdf").addEventListener("click", () => window.print());
    }

    document.addEventListener("DOMContentLoaded", init);
})();
