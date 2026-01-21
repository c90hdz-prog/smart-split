// Smart Split V1
// - Single screen
// - Unequal nights
// - Exact rounding to cents so totals always match
// - LocalStorage autosave

const STORAGE_KEY = "smartSplit.v1";

const els = {
  sumCheck: document.getElementById("sumCheck"),
  totalCost: document.getElementById("totalCost"),
  costHint: document.getElementById("costHint"),
  addPerson: document.getElementById("addPerson"),
  peopleList: document.getElementById("peopleList"),
  ratePerNight: document.getElementById("ratePerNight"),
  resultsHint: document.getElementById("resultsHint"),
  copySummary: document.getElementById("copySummary"),
  resetAll: document.getElementById("resetAll"),
};

const defaultState = () => ({
  totalCostStr: "",
  people: [
    { id: crypto.randomUUID(), name: "Person 1", nights: 1 },
    { id: crypto.randomUUID(), name: "Person 2", nights: 1 },
    { id: crypto.randomUUID(), name: "Person 3", nights: 1 },
  ],
});

let state = loadState() ?? defaultState();
let lastComputed = null;

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.people)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function moneyToCents(valueNumber) {
  // valueNumber is a JS number like 850.12
  // rounding here is fine because final cents distribution ensures exact totals
  return Math.round(valueNumber * 100);
}

function centsToMoney(cents) {
  return (cents / 100).toFixed(2);
}

function formatMoney(cents) {
  return `$${centsToMoney(cents)}`;
}

function parseCost(str) {
  // accept "850", "850.0", "850.00"
  const cleaned = (str ?? "").replace(/[^\d.]/g, "");
  if (cleaned.trim() === "") return { ok: false, value: 0 };
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return { ok: false, value: 0 };
  return { ok: true, value: num };
}

function calcSplit(totalCostNumber, people) {
  // returns { totalCents, totalNights, rateCentsPerNight (float), rows: [{id, centsOwed}] }
  const totalNights = people.reduce((sum, p) => sum + (Number(p.nights) || 0), 0);
  const totalCents = moneyToCents(totalCostNumber);

  if (totalNights <= 0) {
    return {
      ok: false,
      reason: "Add at least 1 total night to calculate.",
      totalCents,
      totalNights,
      ratePerNightCents: 0,
      rows: people.map(p => ({ id: p.id, centsOwed: 0 })),
    };
  }

  const ratePerNightCents = totalCents / totalNights; // float cents/night

  // Raw owed in cents (float)
  const raw = people.map(p => {
    const nights = Number(p.nights) || 0;
    const rawCents = ratePerNightCents * nights;
    const floorCents = Math.floor(rawCents);
    const frac = rawCents - floorCents;
    return { id: p.id, nights, rawCents, floorCents, frac };
  });

  const floorSum = raw.reduce((s, r) => s + r.floorCents, 0);
  let remainder = totalCents - floorSum; // distribute +1 cent remainder times

  // Sort descending by fractional part (largest gets the extra cent)
  const byFrac = [...raw].sort((a, b) => b.frac - a.frac);

  const bonus = new Map(); // id -> +cents
  for (const r of byFrac) bonus.set(r.id, 0);

  let i = 0;
  while (remainder > 0 && byFrac.length > 0) {
    const id = byFrac[i % byFrac.length].id;
    bonus.set(id, (bonus.get(id) || 0) + 1);
    remainder -= 1;
    i += 1;
  }

  const rows = raw.map(r => ({
    id: r.id,
    centsOwed: r.floorCents + (bonus.get(r.id) || 0),
  }));

  return {
    ok: true,
    totalCents,
    totalNights,
    ratePerNightCents,
    rows,
  };
}

function getPersonById(id) {
  return state.people.find(p => p.id === id);
}

function render() {

  // Default
  if (els.sumCheck) els.sumCheck.textContent = "—";

  // Total cost input
  els.totalCost.value = state.totalCostStr ?? "";

  // People list
  els.peopleList.innerHTML = "";
  for (const person of state.people) {
    els.peopleList.appendChild(renderPersonRow(person));
  }

  // Compute + render results
  const parsed = parseCost(state.totalCostStr);
  if (!parsed.ok) {
    lastComputed = null;
    els.costHint.textContent = state.totalCostStr?.trim()
      ? "Enter a valid total cost (e.g., 850.00)."
      : "";
    els.ratePerNight.textContent = "—";
    els.resultsHint.textContent = "Enter a total cost and nights to see results.";
    setOwesToZero();
    return;
  }

  const computed = calcSplit(parsed.value, state.people);
  lastComputed = computed;

  els.costHint.textContent = "";
  if (!computed.ok) {
    els.ratePerNight.textContent = "—";
    els.resultsHint.textContent = computed.reason;
    setOwesToZero();
    return;
  }

  const sumOwedCents = computed.rows.reduce((s, r) => s + r.centsOwed, 0);
  if (els.sumCheck) els.sumCheck.textContent = `${formatMoney(sumOwedCents)} ✓`;


  const rateDollars = computed.ratePerNightCents / 100;
  els.ratePerNight.textContent = `$${rateDollars.toFixed(2)}`;
  els.resultsHint.textContent = "";

  // Update owes displays in each row
  for (const row of computed.rows) {
    const oweEl = document.querySelector(`[data-owes-for="${row.id}"]`);
    if (oweEl) oweEl.textContent = formatMoney(row.centsOwed);
  }
}

function setOwesToZero() {
  for (const p of state.people) {
    const oweEl = document.querySelector(`[data-owes-for="${p.id}"]`);
    if (oweEl) oweEl.textContent = "$0.00";
  }
}

function renderPersonRow(person) {
  const wrap = document.createElement("div");
  wrap.className = "personRow";

  // Person tag (P1, P2, ...)
  const tag = document.createElement("div");
  tag.className = "personTag";
  const idx = state.people.findIndex(p => p.id === person.id) + 1;
  tag.textContent = `P${idx}`;

  // Stepper
  const stepper = document.createElement("div");
  stepper.className = "stepper";

  const minus = document.createElement("button");
  minus.type = "button";
  minus.textContent = "−";
  minus.addEventListener("click", () => {
    person.nights = Math.max(0, (Number(person.nights) || 0) - 1);
    saveState();
    render();
  });

  const nVal = document.createElement("div");
  nVal.className = "nVal";
  nVal.textContent = String(Number(person.nights) || 0);

  const plus = document.createElement("button");
  plus.type = "button";
  plus.textContent = "+";
  plus.addEventListener("click", () => {
    person.nights = (Number(person.nights) || 0) + 1;
    saveState();
    render();
  });

  stepper.append(minus, nVal, plus);

  // Owes display
  const owesBox = document.createElement("div");
  owesBox.className = "owesBox";
  const owesLabel = document.createElement("div");
  owesLabel.className = "owesLabel";
  owesLabel.textContent = "Owes";
  const owesValue = document.createElement("div");
  owesValue.className = "owesValue";
  owesValue.dataset.owesFor = person.id;
  owesValue.textContent = "$0.00";
  owesBox.append(owesLabel, owesValue);

  // Remove
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "removeBtn";
  remove.textContent = "-";
  remove.addEventListener("click", () => {
    state.people = state.people.filter(p => p.id !== person.id);
    if (state.people.length === 0) {
      state.people.push({ id: crypto.randomUUID(), nights: 1 });
    }
    saveState();
    render();
  });

  wrap.append(tag, stepper, owesBox, remove);
  return wrap;
}


// Events
els.totalCost.addEventListener("input", (e) => {
  state.totalCostStr = e.target.value;
  saveState();
  render();
});

els.addPerson.addEventListener("click", () => {
  const nextNum = state.people.length + 1;
  state.people.push({
    id: crypto.randomUUID(),
    name: `Person ${nextNum}`,
    nights: 1,
  });
  saveState();
  render();

  // Focus newest name field
  requestAnimationFrame(() => {
    const inputs = document.querySelectorAll(".nameInput");
    const last = inputs[inputs.length - 1];
    if (last) last.focus();
  });
});

els.resetAll.addEventListener("click", () => {
  state = defaultState();
  saveState();
  render();
});

els.copySummary.addEventListener("click", async () => {
  const parsed = parseCost(state.totalCostStr);
  if (!parsed.ok || !lastComputed || !lastComputed.ok) {
    els.resultsHint.textContent = "Nothing to copy yet — enter cost + nights.";
    return;
  }

  // Build summary
  const total = formatMoney(lastComputed.totalCents);
  const rate = `$${(lastComputed.ratePerNightCents / 100).toFixed(2)}/night`;
  const lines = [];
  lines.push(`Total: ${total}`);
  lines.push(`Rate: ${rate} (${lastComputed.totalNights} nights)`);
  lines.push("");

  const idToCents = new Map(lastComputed.rows.map(r => [r.id, r.centsOwed]));
  for (const p of state.people) {
    const cents = idToCents.get(p.id) ?? 0;
    const idx = state.people.indexOf(p) + 1;
    lines.push(`P${idx} (${p.nights} night${p.nights === 1 ? "" : "s"}): ${formatMoney(cents)}`);

  }

  const text = lines.join("\n");

  try {
    await navigator.clipboard.writeText(text);
    els.resultsHint.textContent = "Copied summary to clipboard ✅";
  } catch {
    // Fallback prompt
    window.prompt("Copy this summary:", text);
  }
});

// Initial render
render();
