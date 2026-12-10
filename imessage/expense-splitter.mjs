import { z } from "zod";
import { durableTextIsSafe } from "../durable-memory/check-durable-text.mjs";

const name = limit => z.string().trim().min(1).max(limit).refine(durableTextIsSafe);
const person = z.number().int().min(0).max(11);
const maxExpenses = 40;
const maxMinor = 100_000_000;
const currency = z.string().regex(/^[A-Z]{3}$/u).refine(code => Intl.supportedValuesOf("currency").includes(code));

export const expenseSplitterSchema = z.strictObject({
  title: name(100),
  currency: currency.describe("An ISO currency code. Use only the one currency the owner provided."),
  people: z.array(name(50)).min(2).max(12).refine(labels => new Set(labels.map(label => label.toLowerCase())).size === labels.length),
  expenses: z.array(z.strictObject({
    description: name(100),
    minorUnits: z.number().int().positive().max(maxMinor).describe("Exact whole minor units, such as 1234 for USD 12.34."),
    paidBy: person.describe("Zero-based index in people"),
    splitAmong: z.array(person).min(1).max(12).refine(indices => new Set(indices).size === indices.length)
      .describe("Zero-based indices of exactly the people sharing this expense"),
  })).max(maxExpenses),
}).refine(data => data.expenses.every(expense =>
  expense.paidBy < data.people.length && expense.splitAmong.every(index => index < data.people.length)),
"Every payer and participant must refer to an existing person.");

export function splitExpenses(people, expenses) {
  const balances = people.map(() => 0);
  let total = 0;
  for (const { minorUnits, paidBy, splitAmong } of expenses) {
    total += minorUnits;
    balances[paidBy] += minorUnits;
    const base = Math.floor(minorUnits / splitAmong.length);
    const remainder = minorUnits % splitAmong.length;
    const ordered = [...splitAmong].sort((a, b) => a - b);
    ordered.forEach((index, position) => { balances[index] -= base + Number(position < remainder); });
  }
  const debtors = [];
  const creditors = [];
  balances.forEach((balance, index) => {
    if (balance < 0) debtors.push({ index, amount: -balance });
    if (balance > 0) creditors.push({ index, amount: balance });
  });
  const payments = [];
  let debtor = 0;
  let creditor = 0;
  while (debtor < debtors.length && creditor < creditors.length) {
    const from = debtors[debtor];
    const to = creditors[creditor];
    const amount = Math.min(from.amount, to.amount);
    payments.push({ from: from.index, to: to.index, amount });
    from.amount -= amount;
    to.amount -= amount;
    if (!from.amount) debtor++;
    if (!to.amount) creditor++;
  }
  return { total, balances, payments };
}

const escape = text => text.replace(/[&<>"']/gu, character =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

function renderPage(data, limit, max) {
  const form = document.querySelector("#expenses");
  const template = document.querySelector("#expense-row");
  const total = document.querySelector("#total");
  const summary = document.querySelector("#settlements");
  const error = document.querySelector("#error");
  const add = document.querySelector("#add-expense");
  const formatter = new Intl.NumberFormat(undefined, { style: "currency", currency: data.currency, currencyDisplay: "code" });
  const digits = formatter.resolvedOptions().maximumFractionDigits;
  const scale = 10 ** digits;
  const format = amount => formatter.format(amount / scale);

  function readAmount(value) {
    if (!/^\d{1,9}(?:[.,]\d{1,4})?$/u.test(value)) return 0;
    const [units, fraction = ""] = value.split(/[.,]/u);
    if (fraction.length > digits) return 0;
    const minor = Number(units) * scale + Number(fraction.padEnd(digits, "0"));
    return minor <= max ? minor : 0;
  }

  function refresh() {
    const expenses = [];
    summary.replaceChildren();
    error.textContent = "";
    add.disabled = form.children.length >= limit;
    for (const row of form.children) {
      const minorUnits = readAmount(row.querySelector("[data-amount]").value);
      const splitAmong = [...row.querySelectorAll("input[type=checkbox]:checked")].map(box => Number(box.value));
      if (!minorUnits || !splitAmong.length) {
        total.textContent = "";
        error.textContent = "Enter a positive amount and select at least one person for each expense.";
        return;
      }
      expenses.push({ minorUnits, paidBy: Number(row.querySelector("select").value), splitAmong });
    }
    const result = splitExpenses(data.people, expenses);
    total.textContent = format(result.total);
    if (!result.payments.length) {
      const item = document.createElement("li");
      item.textContent = expenses.length ? "Everyone is settled up." : "Add an expense to get started.";
      summary.append(item);
    }
    for (const { from, to, amount } of result.payments) {
      const item = document.createElement("li");
      item.textContent = data.people[from] + " pays " + data.people[to] + " " + format(amount);
      summary.append(item);
    }
  }

  function append(expense) {
    const row = template.content.firstElementChild.cloneNode(true);
    const amount = row.querySelector("[data-amount]");
    if (expense) {
      row.querySelector("[data-description]").value = expense.description;
      amount.value = (expense.minorUnits / scale).toFixed(digits);
    }
    const payer = row.querySelector("select");
    const shares = row.querySelector("[data-shares]");
    data.people.forEach((person, index) => {
      const option = document.createElement("option");
      option.value = index;
      option.textContent = person;
      payer.append(option);
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = index;
      box.checked = !expense || expense.splitAmong.includes(index);
      label.append(box, person);
      shares.append(label);
    });
    payer.value = expense?.paidBy ?? 0;
    row.querySelector("button").addEventListener("click", () => {
      row.remove();
      add.focus();
      refresh();
    });
    form.append(row);
    return amount;
  }
  data.expenses.forEach(append);
  form.addEventListener("input", refresh);
  add.addEventListener("click", () => {
    if (form.children.length >= limit) return;
    append().focus();
    refresh();
  });
  document.querySelector(".editor").style.display = "block";
  refresh();
}

export function expenseSplitterHtml(values) {
  const data = expenseSplitterSchema.parse(values);
  const payload = JSON.stringify(data).replace(/</gu, "\\u003c");
  const { total, payments } = splitExpenses(data.people, data.expenses);
  const formatter = new Intl.NumberFormat("en", { style: "currency", currency: data.currency, currencyDisplay: "code" });
  const scale = 10 ** formatter.resolvedOptions().maximumFractionDigits;
  const settlements = payments.map(({ from, to, amount }) =>
    `<li>${escape(data.people[from])} pays ${escape(data.people[to])} ${escape(formatter.format(amount / scale))}</li>`).join("");
  const initialResults = settlements || (data.expenses.length ? "<li>Everyone is settled up.</li>" : "<li>No expenses entered.</li>");
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>${escape(data.title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f5ee;color:#222720;font:1rem/1.5 system-ui,sans-serif}
main{max-width:56rem;margin:auto;padding:clamp(1rem,5vw,3rem)}
h1{font-family:Georgia,serif;font-size:clamp(2rem,6vw,3.5rem);line-height:1.12;margin:0 0 1.2rem;overflow-wrap:anywhere}
h2{margin:0 0 .65rem;font-size:1.22rem}p{margin:.5rem 0}section{margin-bottom:1.4rem}
.balance,.expense{background:#fff;border:1px solid #d4d8c9;border-radius:1rem;padding:1rem 1.15rem;margin-bottom:.8rem}
.balance{background:#e8eddf}.total{font-size:1.3rem;font-weight:640;font-variant-numeric:tabular-nums}
ul{padding-left:1.25rem;margin:.5rem 0}li{overflow-wrap:anywhere}
.fields{display:grid;grid-template-columns:2fr 1fr 1fr;gap:.8rem}
label{display:block;min-width:0;font-weight:550}input,select,button{font:inherit}
input:not([type=checkbox]),select{display:block;margin-top:.2rem;width:100%;padding:.42rem;border:1px solid #68705f;border-radius:.35rem;color:inherit;background:white}
fieldset{min-width:0;margin:.8rem 0;padding:0;border:0}legend{margin-bottom:.2rem;font-weight:550}
.shares{display:flex;flex-wrap:wrap;gap:.24rem 1rem}.shares label{display:flex;align-items:center;gap:.3rem;overflow-wrap:anywhere}
button{cursor:pointer;border:1px solid #2d4935;border-radius:.45rem;padding:.4rem .75rem;background:#2d4935;color:#fff;font-weight:630}
button.remove{background:white;color:#2d4935}button:disabled{opacity:.55;cursor:default}
:focus-visible{outline:2px solid #233d77;outline-offset:2px}.note{color:#4f5c4c;font-size:.92rem}.editor{display:none}#error{color:#8c320d}
@media(max-width:35rem){.fields{grid-template-columns:1fr 1fr}.fields label:first-child{grid-column:1/-1}}
</style>
<main><h1>${escape(data.title)}</h1>
<section class="balance" aria-labelledby="settlement-heading"><h2 id="settlement-heading">Who pays whom</h2>
<p class="total" id="total">${escape(formatter.format(total / scale))}</p><ul id="settlements" aria-live="polite">${initialResults}</ul><p id="error" role="status"></p></section>
<noscript><p>Open this file in a browser to edit the expenses.</p></noscript>
<section class="editor" aria-labelledby="expenses-heading"><h2 id="expenses-heading">Expenses</h2>
<div id="expenses"></div><button id="add-expense" type="button">Add expense</button>
<p class="note">Edits are lost when you close or reload this file.</p></section></main>
<template id="expense-row"><div class="expense">
<div class="fields"><label>Expense<input data-description maxlength="100"></label>
<label>Amount<input data-amount inputmode="decimal"></label>
<label>Paid by<select aria-label="Paid by"></select></label></div>
<fieldset><legend>Split among</legend><div class="shares" data-shares></div></fieldset>
<button class="remove" type="button">Remove expense</button></div></template>
<script id="expense-data" type="application/json">${payload}</script>
<script>
${splitExpenses.toString()}
(${renderPage.toString()})(JSON.parse(document.querySelector("#expense-data").textContent), ${maxExpenses}, ${maxMinor});
</script></html>`;
}

export function readExpenseSplitterData(html) {
  const payload = html.match(/<script id="expense-data" type="application\/json">([^<]+)<\/script>/u)?.[1];
  if (!payload) throw new Error("Use an expense HTML file made by this version of iPhone Agent.");
  return expenseSplitterSchema.parse(JSON.parse(payload));
}

export function verifyExpenseSplitterFile(html) {
  const current = expenseSplitterHtml(readExpenseSplitterData(html));
  if (html !== current) throw new Error("The selected file does not match the exact expense renderer output.");
  return current;
}
