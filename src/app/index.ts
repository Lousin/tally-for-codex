import { mount } from "./board.js";
import { bindViewport } from "./viewport.js";
import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables } from "@modelcontextprotocol/ext-apps";
import { OpenAIExtensions } from "@openai/mcp-extensions/app";
import type { Snapshot } from "../server/index.js";

type View = Snapshot["view"];
type Limits = NonNullable<Snapshot["limits"]>;
type LimitWindow = Limits["windows"][number];
type Day = NonNullable<Snapshot["daily"]>[number];
type ThreadUsage = NonNullable<Snapshot["thread"]>;

const REFRESH_MS = 60_000;
const TICK_MS = 30_000;

const app = new App({ name: "usage", version: "0.2.0" });
new OpenAIExtensions(app);
const root = document.getElementById("usage-app")!;
const viewport = document.getElementById("usage-viewport")!;
const updateViewport = bindViewport(viewport);
let state: Snapshot | null = null;
let loading = false;

// ---------- formatting ----------

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const tokens = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n);

function span(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000));
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  return d ? `${d} 天 ${h} 小时` : h ? `${h} 小时 ${m} 分钟` : `${m} 分钟`;
}

function updatedText(ms: number): string {
  const mins = Math.round((Date.now() - ms) / 60_000);
  return mins < 1 ? "刚刚更新" : `${mins} 分钟前更新`;
}

function ago(ms: number): string {
  const mins = Math.round((Date.now() - ms) / 60_000);
  if (mins < 1) return "刚刚";
  if (mins < 60) return `${mins} 分钟前`;
  const h = Math.round(mins / 60);
  return h < 24 ? `${h} 小时前` : `${Math.round(h / 24)} 天前`;
}

const shortDate = (sec: number) => new Date(sec * 1000).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });

// ---------- pace ----------

type Pace = { text: string; tone: "muted" | "warn" };

// Compares usage with the share of the window that has elapsed and projects
// whether the current rate lasts until reset.
function pace(w: LimitWindow): Pace | null {
  if (w.elapsedPercent == null || w.windowMins == null || w.resetsAt == null) return null;
  const windowMs = w.windowMins * 60_000;
  const elapsedMs = (w.elapsedPercent / 100) * windowMs;
  const leftMs = w.resetsAt * 1000 - Date.now();
  if (elapsedMs < windowMs * 0.02 || leftMs <= 0) return null;
  const delta = Math.round(w.usedPercent - w.elapsedPercent);
  const side = delta <= 0 ? `比时间进度低 ${Math.abs(delta)} 个百分点` : `比时间进度高 ${delta} 个百分点`;
  if (w.usedPercent <= 0) return { text: `用量${side}，预计可用至重置`, tone: "muted" };
  const msToFull = ((100 - w.usedPercent) / w.usedPercent) * elapsedMs;
  return msToFull >= leftMs
    ? { text: `用量${side}，预计可用至重置`, tone: "muted" }
    : { text: `用量${side}，预计 ${span(msToFull)}后用完`, tone: "warn" };
}

function tone(w: LimitWindow): "" | "warn" | "danger" {
  if (w.usedPercent >= 95) return "danger";
  if (w.usedPercent >= 80 || pace(w)?.tone === "warn") return "warn";
  return "";
}

// ---------- sections ----------

function header(s: Snapshot | null): string {
  const plan = s?.limits?.plan ? `<span class="plan">${esc(s.limits.plan[0].toUpperCase() + s.limits.plan.slice(1))}</span>` : "";
  return `
    <header class="head">
      <div class="head-row">
        <div class="head-title"><h1>Tally</h1>${plan}</div>
        <button class="icon-btn ${loading ? "spin" : ""}" type="button" data-action="refresh" title="刷新" aria-label="刷新">
          <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6"/><path d="M16.5 3.5v3.2h-3.2"/></svg>
        </button>
      </div>
      <div class="sub updated">${s ? updatedText(s.generatedAt) : summaryFailed ? "更新失败" : "正在读取用量…"}</div>
    </header>`;
}

function limitRow(w: LimitWindow, withPace = true): string {
  const used = Math.min(100, Math.max(0, w.usedPercent));
  const p = withPace ? pace(w) : null;
  const tick = w.elapsedPercent != null ? `<i class="tick" style="left:${w.elapsedPercent.toFixed(1)}%" title="本轮已过去 ${Math.round(w.elapsedPercent)}%"></i>` : "";
  const resets = w.resetsAt ? `重置还需 ${span(w.resetsAt * 1000 - Date.now())}` : "";
  return `
    <div class="metric">
      <div class="label">${w.label==="Weekly"?"周限额":w.label==="Session"?"5 小时限额":esc(w.label)}</div>
      <div class="bar ${tone(w)}"><b style="width:${used}%"></b>${tick}</div>
      <div class="row"><span>${Math.round(used)}% 已用</span><span class="sub">${resets}</span></div>
      ${p ? `<div class="pace ${p.tone}">${p.text}</div>` : ""}
    </div>`;
}

function limitsSection(s: Snapshot, compact = false): string {
  if (!s.limits) return `<section class="block"><div class="notice">无法读取额度${s.limitsError ? ` · ${esc(s.limitsError)}` : ""}</div></section>`;
  const l = s.limits;
  const reached = l.limitReached ? `<div class="notice danger">已达到限额 · ${esc(l.limitReached)}</div>` : "";
  return `<section class="block">${reached}${l.windows.map((w) => limitRow(w, !compact)).join("")}</section>`;
}

function creditsSection(l: Limits): string {
  const rows: string[] = [];
  if (l.resetCredits) {
    const next = l.resetCreditList.find((c) => c.expiresAt != null);
    rows.push(`
      <div class="metric">
        <div class="row"><span class="label">重置次数</span><span>${l.resetCredits} 次可用</span></div>
        ${next ? `<div class="row sub"><span>下次到期 ${shortDate(next.expiresAt!)}</span><span>还剩 ${span(next.expiresAt! * 1000 - Date.now())}</span></div>` : ""}
      </div>`);
  }
  if (l.credits?.unlimited) rows.push(`<div class="metric"><div class="row"><span class="label">点数</span><span>不限</span></div></div>`);
  else if (l.credits?.hasCredits) rows.push(`<div class="metric"><div class="row"><span class="label">点数</span><span>${esc(String(l.credits.balance))}</span></div></div>`);
  return rows.length ? `<section class="block">${rows.join("")}</section>` : "";
}

function sum(days: Day[], n: number): number {
  return days.slice(-n).reduce((total, d) => total + d.total, 0);
}

function bars(days: Day[], tall = false): string {
  const max = Math.max(1, ...days.map((d) => d.total));
  const cols = days
    .map((d, i) => {
      const h = d.total ? Math.max(3, (d.total / max) * 100) : 0;
      const label = new Date(d.date + "T12:00:00").toLocaleDateString([], { month: "short", day: "numeric" });
      return `<i class="${i === days.length - 1 ? "today" : ""}" style="height:${h}%" title="${label}: ${tokens(d.total)} tokens · ${tokens(d.output)} output"></i>`;
    })
    .join("");
  return `<div class="bars ${tall ? "tall" : ""}">${cols}</div>`;
}

function tokensSection(s: Snapshot, chart: "mini" | "tall" | "none" = "mini"): string {
  if (!s.daily) return `<section class="block"><div class="label">Tokens</div><div class="row sub"><span>正在读取本机会话…</span></div></section>`;
  const days = s.daily;
  const today = days.at(-1)!;
  const first = new Date(days[0].date + "T12:00:00").toLocaleDateString([], { month: "short", day: "numeric" });
  return `
    <section class="block">
      <div class="label">Tokens</div>
      <div class="kv"><span>今天</span><span>${tokens(today.total)}</span></div>
      <div class="kv"><span>最近 7 天</span><span>${tokens(sum(days, 7))}</span></div>
      <div class="kv"><span>最近 30 天</span><span>${tokens(sum(days, 30))}</span></div>
      ${chart === "none" ? "" : bars(days, chart === "tall")}
      ${chart === "none" ? "" : `<div class="row sub axis"><span>${first}</span><span>今天</span></div>`}
    </section>`;
}

function threadRow(t: ThreadUsage, current: boolean): string {
  const pct = t.contextWindow && t.contextUsed != null ? Math.min(100, (t.contextUsed / t.contextWindow) * 100) : null;
  const context = pct == null ? "" : `<div class="bar thin"><b style="width:${pct}%"></b></div>`;
  const meta = [current ? "当前会话" : ago(t.updatedAt), pct == null ? null : `上下文 ${Math.round(pct)}%`].filter(Boolean).join(" · ");
  return `
    <li class="thread ${current ? "current" : ""}" data-action="thread" data-id="${esc(t.id)}" title="${esc(t.title)}${t.model ? ` · ${esc(t.model)}` : ""}">
      <div class="row"><span class="title">${esc(t.title)}</span><span>${tokens(t.tokens)}</span></div>
      ${context}
      <div class="row sub"><span>${meta}</span>${pct == null ? "" : `<span>${tokens(t.contextUsed!)} / ${tokens(t.contextWindow!)}</span>`}</div>
    </li>`;
}

function threadsSection(s: Snapshot): string {
  const rows = [
    ...(s.thread ? [threadRow(s.thread, s.threadIsCurrent)] : []),
    ...(s.recent ?? []).map((t) => threadRow(t, false)),
  ];
  if (!rows.length) return "";
  const label = s.project ? `会话 · ${esc(s.project)}` : "会话";
  return `<section class="block"><div class="label">${label}</div><ol class="threads">${rows.join("")}</ol></section>`;
}

function topSection(s: Snapshot): string {
  if (!s.top?.length) return "";
  const rows = s.top
    .map(
      (t) => `
      <li class="kv">
        <span class="title" title="${esc(t.title)}">${esc(t.title)}</span>
        <span class="nowrap"><span class="sub">${esc(ago(t.updatedAt))}</span>&nbsp;&nbsp;${tokens(t.tokens)}</span>
      </li>`,
    )
    .join("");
  return `<section class="block"><div class="label">Heaviest threads · 7 days</div><ol class="list">${rows}</ol></section>`;
}

function statusSection(s: Snapshot): string {
  const st = s.status;
  if (!st) return "";
  const ok = st.indicator === "none" && !st.incidents.length;
  const more = st.incidents.length > 1 ? ` +${st.incidents.length - 1}` : "";
  const text = ok ? "服务正常" : st.incidents.length ? `${st.incidents[0]}${more}` : st.description;
  return `
    <section class="block status">
      <a class="status-link" href="${esc(st.url)}" data-action="status">
        <i class="dot ${ok ? "ok" : st.indicator === "minor" ? "warn" : "danger"}"></i>
        <span class="title">${esc(text)}</span>
        <span class="sub">服务状态 ↗</span>
      </a>
    </section>`;
}

// ---------- render ----------

const entry=document.body.dataset.entry;
let initialThreadId:string|undefined;
let openedPanel=entry==="panel";
let ready:Promise<void>;
let summaryFailed=false;
let closeBoard: (() => void) | null = null;
function showBoard(panel = false) {
  if(closeBoard) return;
  viewport.scrollTop = 0;
  document.body.dataset.view = "dashboard";
  document.title = 'Tally';
  closeBoard = mount(root, async (args: Record<string, unknown>) => {
    await ready;
    const res=await app.callServerTool(args.prices ?
      {name:"usage.prices",arguments:{}} : {name:"usage.metrics",arguments:args});
    if(res.isError || !res.structuredContent)throw Error("metrics");
    return res.structuredContent;
  }, panel ? () => {
    closeBoard?.();
    closeBoard = null;
    viewport.scrollTop = 0;
    document.title="用量摘要";
    render();
    if(!state)void refresh();
  } : null,
    (url:string) => app.openLink({url}).catch(()=>{}));
}

function render(): void {
  if(closeBoard) return;
  if(state?.view==="panel" && !openedPanel){ openedPanel=true; showBoard(true);return; }
  if(state?.view === "dashboard" || (state && document.body.dataset.entry==="global")){ showBoard(); return; }
  const s = state;
  const view: View = s?.view ?? guessView();
  document.body.dataset.view = view;
  if (!s) {
    root.innerHTML = header(null) + (openedPanel ? `<button class="openboard" data-action="board">打开完整看板 ↗</button>${summaryFailed ? '<div class="notice">暂时无法读取摘要，请稍后刷新。</div>' : ''}` : "");
  } else if (view === "inline") {
    const today = s.daily?.at(-1);
    root.innerHTML = `
      ${header(s)}
      ${s.week?`<div class="pt-brief"><span>本轮周限额 · ${s.week.count} 次请求</span><strong>${s.week.rated?"$"+s.week.cost.toFixed(2):"—"} <small>API 等价费用</small></strong></div>`:""}
      <button class="openboard" data-action="board">Tally　·　打开完整看板　↗</button><div class="inline-grid">${limitsSection(s)}${s.limits ? creditsSection(s.limits) : ""}</div>
      ${today ? `<div class="row sub foot"><span>今天 ${tokens(today.total)} tokens</span>${s.thread ? `<span>当前会话 ${tokens(s.thread.tokens)}</span>` : ""}</div>` : ""}`;
  } else {
    root.innerHTML = `
      ${header(s)}
      ${s.week?`<div class="pt-brief"><span>本轮周限额 · ${s.week.count} 次请求</span><strong>${s.week.rated?"$"+s.week.cost.toFixed(2):"—"} <small>API 等价费用</small></strong></div>`:""}
      <button class="openboard" data-action="board">Tally　·　打开完整看板　↗</button>
      ${limitsSection(s)}
      ${s.limits ? creditsSection(s.limits) : ""}
      ${threadsSection(s)}
      ${tokensSection(s)}
      ${statusSection(s)}`;
  }
}

root.addEventListener("click", (event) => {
  const target = (event.target as HTMLElement).closest<HTMLElement>("[data-action]");
  if (!target) return;
  event.preventDefault();
  if (target.dataset.action === "board") {
    showBoard(true);
    const ctx=app.getHostContext();
    if(ctx?.displayMode==="inline" && ctx.availableDisplayModes?.includes("fullscreen"))void app.requestDisplayMode({mode:"fullscreen"}).catch(()=>{});
  }
  if (target.dataset.action === "refresh") refresh(true);
  if (target.dataset.action === "status") app.openLink({ url: (target as HTMLAnchorElement).href }).catch(() => {});
  if (target.dataset.action === "thread" && !target.classList.contains("current")) {
    app.openLink({ url: `codex://threads/${encodeURIComponent(target.dataset.id!)}` }).catch(() => {});
  }
});

function guessView(): View {
  const name = app.getHostContext()?.toolInfo?.tool?.name;
  return name === "usage.dashboard" ? "dashboard" : name === "usage.show" ? "inline" : "panel";
}

async function refresh(force = false): Promise<void> {
  if (loading || closeBoard) return;
  loading = true;
  render();
  try {
    await ready;
    const result = await app.callServerTool({
      name: "usage.refresh",
      arguments: {
        view: state?.view ?? guessView(),
        force,
        ...(initialThreadId ? {threadId:initialThreadId} : state?.threadIsCurrent && state.thread ? { threadId: state.thread.id } : {}),
      },
    });
    if (!result.isError && result.structuredContent) state = result.structuredContent as unknown as Snapshot;
  } catch {
    // Keep the last snapshot; the next tick retries.
  } finally {
    loading = false;
    summaryFailed=!state;
    render();
  }
}

function applyContext(ctx: ReturnType<App["getHostContext"]>): void {
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx?.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
  updateViewport(ctx);
}

app.ontoolresult = (result) => {
  const payload=result.structuredContent;
  if (!payload) return;
  if (payload.view==="panel" && !("limits" in payload)) {
    if(typeof payload.initialThreadId==="string")initialThreadId=payload.initialThreadId;
    if(!openedPanel){openedPanel=true;showBoard(true)}
    return;
  }
  state = payload as unknown as Snapshot;
  render();
};
app.addEventListener("hostcontextchanged", applyContext);
ready=app.connect().then(() => {
  applyContext(app.getHostContext());
  if(!entry && !state && guessView()==="dashboard")showBoard();
  render();
});
// The dedicated panel and global resources know their view before the MCP handshake.
if(entry==="panel" || entry==="global")showBoard(entry==="panel");
else render();

// Inline cards stay a snapshot of when they were posted; tabs keep themselves current.
setInterval(() => {
  if (state?.view === "inline" || document.visibilityState !== "visible") return;
  refresh();
}, REFRESH_MS);
setInterval(() => {
  if (state && !loading) render();
}, TICK_MS);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state && state.view !== "inline" && Date.now() - state.generatedAt > REFRESH_MS) refresh();
});
