"""
Builds the two management deliverables from raw run data in reports/raw/:
  1. MCG_UAT_vs_Prod_Content_Verification.xlsx
  2. MCG_Node_Upgrade_Regression_Report.xlsx
Usage: python3 uat-regression/reporting/build_reports.py
"""
import json, re, difflib, datetime, collections
from pathlib import Path
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.formatting.rule import CellIsRule, FormulaRule
from openpyxl.chart import BarChart, PieChart, Reference
from openpyxl.chart.label import DataLabelList
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.table import Table, TableStyleInfo

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "reports" / "raw"
OUT = ROOT / "reports"
HERE = Path(__file__).resolve().parent
RUN_DATE = datetime.date.today()

# ---------------------------------------------------------------- styling
FONT = "Arial"
NAVY, TEAL, GREY = "1F3864", "0E7490", "F2F2F2"
F_TITLE = Font(name=FONT, size=16, bold=True, color=NAVY)
F_SUB = Font(name=FONT, size=10, italic=True, color="595959")
F_H = Font(name=FONT, size=10, bold=True, color="FFFFFF")
F_B = Font(name=FONT, size=10)
F_BB = Font(name=FONT, size=10, bold=True)
FILL_H = PatternFill("solid", fgColor=NAVY)
FILL_SEC = PatternFill("solid", fgColor="D9E2F3")
FILLS = {"green": PatternFill("solid", fgColor="C6EFCE"), "amber": PatternFill("solid", fgColor="FFEB9C"),
         "red": PatternFill("solid", fgColor="FFC7CE"), "grey": PatternFill("solid", fgColor="EDEDED"),
         "blue": PatternFill("solid", fgColor="DDEBF7")}
FONTS = {"green": Font(name=FONT, size=10, color="006100", bold=True), "amber": Font(name=FONT, size=10, color="9C5700", bold=True),
         "red": Font(name=FONT, size=10, color="9C0006", bold=True), "grey": Font(name=FONT, size=10, color="595959", bold=True),
         "blue": Font(name=FONT, size=10, color="1F4E78", bold=True)}
THIN = Side(style="thin", color="BFBFBF")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
WRAP = Alignment(wrap_text=True, vertical="top")


def title(ws, text, sub=None):
    ws["A1"] = text; ws["A1"].font = F_TITLE
    if sub: ws["A2"] = sub; ws["A2"].font = F_SUB
    ws.sheet_view.showGridLines = False


def table(ws, top, headers, rows, widths=None, name=None, wrap_cols=()):
    for j, h in enumerate(headers, 1):
        c = ws.cell(top, j, h); c.font = F_H; c.fill = FILL_H; c.alignment = Alignment(wrap_text=True, vertical="center"); c.border = BORDER
    for i, r in enumerate(rows, top + 1):
        for j, v in enumerate(r, 1):
            if isinstance(v, str) and len(v) > 32000: v = v[:32000] + "…"
            c = ws.cell(i, j, v); c.font = F_B; c.border = BORDER
            c.alignment = WRAP if (j in wrap_cols or not wrap_cols) else Alignment(vertical="top")
    if widths:
        for j, w in enumerate(widths, 1): ws.column_dimensions[get_column_letter(j)].width = w
    end = top + max(len(rows), 1)
    if name and rows:
        t = Table(displayName=name, ref=f"A{top}:{get_column_letter(len(headers))}{end}")
        t.tableStyleInfo = TableStyleInfo(name="TableStyleLight1", showRowStripes=True)
        ws.add_table(t)
    else:
        ws.auto_filter.ref = f"A{top}:{get_column_letter(len(headers))}{end}"
    ws.freeze_panes = ws.cell(top + 1, 1)
    return end


def status_fmt(ws, rng, mapping):
    for text, color in mapping.items():
        ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=[f'"{text}"'], fill=FILLS[color], font=FONTS[color]))


def load(name, default=None):
    p = RAW / name
    return json.loads(p.read_text()) if p.exists() else default


# ---------------------------------------------------------------- content diff
def norm(s): return re.sub(r"\s+", " ", (s or "")).strip()
def unhash(u): return re.sub(r"_[a-f0-9]{10}(?=\.[a-zA-Z0-9]+$)", "", u or "")  # Strapi upload hash suffix
def loose(s): return re.sub(r"[^a-z0-9]", "", norm(s).lower())


def classify(u, p):
    if u == p: return "Match", 1.0
    if loose(u) == loose(p): return "Minor (format/case)", 0.99
    return "Mismatch", round(difflib.SequenceMatcher(None, u, p).ratio(), 3)


def diff_sequences(uat, prod, key):
    """Align two ordered lists; returns rows (status, uat_item, prod_item, similarity)."""
    a, b = [key(x) for x in uat], [key(x) for x in prod]
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    out = []
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == "equal":
            out += [("Match", uat[i], prod[j], 1.0) for i, j in zip(range(i1, i2), range(j1, j2))]
            continue
        us, ps = uat[i1:i2], prod[j1:j2]
        used = set()
        for u in us:  # greedy best pairing inside the changed hunk
            best, bj = 0, None
            for jj, p in enumerate(ps):
                if jj in used: continue
                r = difflib.SequenceMatcher(None, key(u), key(p)).ratio()
                if r > best: best, bj = r, jj
            if bj is not None and best >= 0.55:
                used.add(bj); st, sim = classify(key(u), key(ps[bj])); out.append((st, u, ps[bj], sim))
            else:
                out.append(("Missing in Prod", u, None, 0.0))
        out += [("Missing in UAT", None, p, 0.0) for jj, p in enumerate(ps) if jj not in used]
    return out


def flatten(obj, prefix=""):
    SKIP = {"id", "documentId", "createdAt", "updatedAt", "publishedAt", "locale", "hash", "formats", "provider_metadata",
            "url", "previewUrl", "provider", "folderPath", "createdBy", "updatedBy", "localizations", "size", "sizeInBytes"}
    out = {}
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in SKIP: continue
            out.update(flatten(v, f"{prefix}.{k}" if prefix else k))
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            ident = None
            if isinstance(v, dict):
                for f in ("name", "title", "label", "field", "year", "month", "value", "heading"):
                    if isinstance(v.get(f), (str, int)) and str(v.get(f)).strip(): ident = f"{f}={norm(str(v[f]))[:40]}"; break
            out.update(flatten(v, f"{prefix}[{ident or i}]"))
    else:
        out[prefix] = obj if not isinstance(obj, str) else norm(obj)
    return out


def build_content_workbook():
    U, P = load("content-UAT.json", {}), load("content-PROD.json", {})
    CU, CP = load("cms-UAT.json", {}), load("cms-PROD.json", {})
    wb = Workbook()
    ws0 = wb.active; ws0.title = "Executive Summary"

    # ---- Detailed text diff
    wsd = wb.create_sheet("Content Diff")
    rows = []
    for path, u in U.items():
        p = P.get(path, {"blocks": []})
        for st, ub, pb, sim in diff_sequences(u["blocks"], p["blocks"], key=lambda x: f'{x["region"]}|{x["text"]}'):
            ref = ub or pb
            rows.append([u["name"], path, ref["region"], ref["section"], ref["tag"], ub["text"] if ub else "— (not present)", pb["text"] if pb else "— (not present)", st, sim])
    rows.sort(key=lambda r: (r[7] == "Match", r[0]))  # differences first
    end_d = table(wsd, 4, ["Page", "Path", "Region", "Section (nearest heading)", "Element", "UAT content", "PROD content", "Status", "Similarity"],
                  rows, [22, 20, 9, 30, 9, 60, 60, 18, 10], name="ContentDiff")
    title(wsd, "Detailed content comparison – every text element on every page",
          "Rendered DOM text, aligned in reading order (difflib). Differences listed first. Filter column H to drill down.")
    status_fmt(wsd, f"H5:H{end_d}", {"Match": "green", "Minor (format/case)": "blue", "Mismatch": "amber", "Missing in UAT": "red", "Missing in Prod": "red"})
    for r in range(5, end_d + 1): wsd.cell(r, 9).number_format = "0%"

    # ---- Links & media
    wsl = wb.create_sheet("Links & Media")
    lrows = []
    for path, u in U.items():
        p = P.get(path, {"links": [], "images": []})
        for st, ul, pl, sim in diff_sequences(u["links"], p["links"], key=lambda x: f'{x["region"]}|{norm(x["text"])}|{unhash(x["href"])}'):
            ref = ul or pl
            lrows.append([u["name"], "Link", ref["region"], norm(ref["text"])[:80], ul["href"] if ul else "—", pl["href"] if pl else "—", st])
        for st, ui, pi, sim in diff_sequences(u["images"], p["images"], key=lambda x: f'{x["region"]}|{norm(x["alt"])}|{unhash(x["src"].split("/")[-1])}'):
            ref = ui or pi
            lrows.append([u["name"], "Image", ref["region"], norm(ref["alt"]) or "(no alt text)", ui["src"] if ui else "—", pi["src"] if pi else "—", st])
    lrows.sort(key=lambda r: (r[6] == "Match", r[0]))
    end_l = table(wsl, 4, ["Page", "Type", "Region", "Link text / Image alt", "UAT target", "PROD target", "Status"], lrows, [22, 8, 9, 40, 55, 55, 18], name="LinksMedia")
    title(wsl, "Links & images – target URL and alt-text parity", "Hosts normalised (uat/www, cms-uat/cms) so only real differences surface; Strapi upload hash suffixes ignored for images.")
    status_fmt(wsl, f"G5:G{end_l}", {"Match": "green", "Minor (format/case)": "blue", "Mismatch": "amber", "Missing in UAT": "red", "Missing in Prod": "red"})

    # ---- SEO / meta
    wsm = wb.create_sheet("SEO & Meta")
    mrows = []
    for path, u in U.items():
        p = P.get(path, {"meta": {}})
        for k, uv in u["meta"].items():
            pv = p["meta"].get(k, "")
            st = "Match" if norm(uv) == norm(pv) else ("Minor (format/case)" if loose(uv) == loose(pv) else "Mismatch")
            mrows.append([u["name"], path, k, uv or "(empty)", pv or "(empty)", st])
    end_m = table(wsm, 4, ["Page", "Path", "Meta field", "UAT", "PROD", "Status"], mrows, [22, 22, 16, 55, 55, 18], name="SeoMeta")
    title(wsm, "SEO & metadata parity", "title, description, Open Graph, canonical, robots, lang")
    status_fmt(wsm, f"F5:F{end_m}", {"Match": "green", "Minor (format/case)": "blue", "Mismatch": "amber"})

    # ---- CMS data parity
    wsc = wb.create_sheet("CMS Data Parity")
    crows = []
    for ep, cu in CU.items():
        cp = CP.get(ep, {})
        if cu.get("status") != 200 or cp.get("status") != 200:
            crows.append([cu.get("name", ep), f"/api/{ep}", "(endpoint)", f'HTTP {cu.get("status")}', f'HTTP {cp.get("status")}', "Match" if cu.get("status") == cp.get("status") else "Mismatch"])
            continue
        fu, fp = flatten(cu["body"].get("data")), flatten(cp["body"].get("data"))
        for k in sorted(set(fu) | set(fp)):
            a, b = fu.get(k), fp.get(k)
            if k not in fp: st = "Only in UAT"
            elif k not in fu: st = "Only in Prod"
            elif a == b: st = "Match"
            elif loose(str(a)) == loose(str(b)): st = "Minor (format/case)"
            else: st = "Mismatch"
            crows.append([cu.get("name", ep), f"/api/{ep}", k, "" if a is None and k not in fu else str(a), "" if b is None and k not in fp else str(b), st])
    crows.sort(key=lambda r: (r[5] == "Match", r[0], r[2]))
    end_c = table(wsc, 4, ["Content type", "Endpoint", "Field path", "UAT value (cms-uat)", "PROD value (cms)", "Status"], crows, [26, 30, 45, 50, 50, 18], name="CmsParity")
    title(wsc, "CMS data parity – Strapi UAT vs Strapi PROD (source of truth)", "Every public content type, field-by-field. System fields (ids, timestamps, upload hashes) excluded.")
    status_fmt(wsc, f"F5:F{end_c}", {"Match": "green", "Minor (format/case)": "blue", "Mismatch": "amber", "Only in UAT": "red", "Only in Prod": "red"})

    # ---- Page-level (formula driven)
    wsp = wb.create_sheet("Page Summary", 1)
    title(wsp, "Page-level content parity – UAT vs PROD", "All counts are live COUNTIFS formulas over the 'Content Diff' sheet.")
    hdr = ["Page", "Path", "UAT HTTP", "PROD HTTP", "Elements compared", "Match", "Minor (format/case)", "Mismatch", "Missing in UAT", "Missing in Prod", "Match %", "Status", "Link/Image diffs", "Meta diffs"]
    prow = []
    for path, u in U.items():
        prow.append([u["name"], path, u.get("status"), P.get(path, {}).get("status")] + [None] * 10)
    end_p = table(wsp, 4, hdr, prow, [26, 30, 9, 9, 11, 9, 11, 10, 10, 10, 9, 10, 11, 9])
    D = "'Content Diff'"
    for r in range(5, end_p + 1):
        for col, st in zip("FGHIJ", ["Match", "Minor (format/case)", "Mismatch", "Missing in UAT", "Missing in Prod"]):
            wsp[f"{col}{r}"] = f'=COUNTIFS({D}!$A:$A,$A{r},{D}!$H:$H,"{st}")'
        wsp[f"E{r}"] = f"=SUM(F{r}:J{r})"
        wsp[f"K{r}"] = f"=IF(E{r}=0,0,(F{r}+G{r})/E{r})"; wsp[f"K{r}"].number_format = "0.0%"
        wsp[f"L{r}"] = f'=IF(K{r}>=0.98,"GREEN",IF(K{r}>=0.9,"AMBER","RED"))'
        wsp[f"M{r}"] = f"=COUNTIFS('Links & Media'!$A:$A,$A{r},'Links & Media'!$G:$G,\"<>Match\")"
        wsp[f"N{r}"] = f"=COUNTIFS('SEO & Meta'!$A:$A,$A{r},'SEO & Meta'!$F:$F,\"Mismatch\")"
        for c in "ABCDEFGHIJKLMN": wsp[f"{c}{r}"].font = F_B; wsp[f"{c}{r}"].border = BORDER
    status_fmt(wsp, f"L5:L{end_p}", {"GREEN": "green", "AMBER": "amber", "RED": "red"})
    tr = end_p + 1
    wsp[f"A{tr}"] = "TOTAL"; wsp[f"A{tr}"].font = F_BB
    for c in "EFGHIJMN": wsp[f"{c}{tr}"] = f"=SUM({c}5:{c}{end_p})"; wsp[f"{c}{tr}"].font = F_BB
    wsp[f"K{tr}"] = f"=IF(E{tr}=0,0,(F{tr}+G{tr})/E{tr})"; wsp[f"K{tr}"].number_format = "0.0%"; wsp[f"K{tr}"].font = F_BB
    for c in "ABCDEFGHIJKLMN": wsp[f"{c}{tr}"].fill = FILL_SEC; wsp[f"{c}{tr}"].border = BORDER

    # ---- Executive summary
    ws = ws0
    title(ws, "MCG Website – UAT vs PROD Content Verification", f"Run date: {RUN_DATE:%d %b %Y} · UAT: uat.marwadichandaranagroup.com · PROD: www.marwadichandaranagroup.com · Prepared by QA")
    ws.column_dimensions["A"].width = 44; ws.column_dimensions["B"].width = 18; ws.column_dimensions["C"].width = 60
    PS = "'Page Summary'"
    kpis = [
        ("Pages compared", f"=COUNTA({PS}!A5:A{end_p})", "All sitemap + navigation pages (22). Blogs/Projects: not present on either site."),
        ("Text elements compared", f"={PS}!E{tr}", "Every visible text node in header, body and footer"),
        ("Exact matches", f"={PS}!F{tr}", ""),
        ("Minor (format/case only)", f"={PS}!G{tr}", "Whitespace / case / punctuation only – no content change"),
        ("Content mismatches", f"={PS}!H{tr}", "Same element, different wording – review required"),
        ("Present only in PROD (missing in UAT)", f"={PS}!I{tr}", ""),
        ("Present only in UAT (missing in PROD)", f"={PS}!J{tr}", "Typically new UAT changes not yet released"),
        ("Overall content match %", f"={PS}!K{tr}", "(Match + Minor) / compared"),
        ("Pages GREEN (≥98%)", f'=COUNTIF({PS}!L5:L{end_p},"GREEN")', ""),
        ("Pages AMBER (90–98%)", f'=COUNTIF({PS}!L5:L{end_p},"AMBER")', ""),
        ("Pages RED (<90%)", f'=COUNTIF({PS}!L5:L{end_p},"RED")', ""),
        ("Link / image differences", f"={PS}!M{tr}", "See 'Links & Media'"),
        ("SEO/meta differences", f"={PS}!N{tr}", "See 'SEO & Meta'"),
        ("CMS fields compared (Strapi UAT vs PROD)", f"=COUNTA('CMS Data Parity'!A5:A{end_c})", "Field-level comparison of every public content type"),
        ("CMS fields not matching", f"=COUNTIFS('CMS Data Parity'!F5:F{end_c},\"<>Match\")", "See 'CMS Data Parity'"),
    ]
    ws["A4"] = "Key figures"; ws["A4"].font = F_BB; ws["A4"].fill = FILL_SEC; ws["B4"].fill = FILL_SEC; ws["C4"].fill = FILL_SEC
    for i, (k, f, note) in enumerate(kpis, 5):
        ws[f"A{i}"], ws[f"B{i}"], ws[f"C{i}"] = k, f, note
        for c in "ABC": ws[f"{c}{i}"].font = F_B; ws[f"{c}{i}"].border = BORDER
        ws[f"B{i}"].font = F_BB; ws[f"B{i}"].alignment = Alignment(horizontal="right")
    ws["B12"].number_format = "0.0%"
    for r in (5, 6, 7, 8, 9, 10, 11, 18): ws[f"B{r}"].number_format = "#,##0"
    r0 = 5 + len(kpis) + 1
    ws[f"A{r0}"] = "How to read this workbook"; ws[f"A{r0}"].font = F_BB; ws[f"A{r0}"].fill = FILL_SEC
    guide = [("Page Summary", "One row per page with match % and RAG status (formulas)."),
             ("Content Diff", "Every text element, UAT vs PROD side-by-side. Differences sorted to the top."),
             ("Links & Media", "Link targets and image/alt parity."), ("SEO & Meta", "Title, description, OG tags, canonical."),
             ("CMS Data Parity", "Strapi source data compared field-by-field – explains *why* a page differs."),
             ("Methodology", "How the comparison was done, tooling, limitations.")]
    for i, (a, b) in enumerate(guide, r0 + 1):
        ws[f"A{i}"], ws[f"B{i}"] = a, b; ws[f"A{i}"].font = F_BB; ws[f"B{i}"].font = F_B
    ch = BarChart(); ch.type = "bar"; ch.style = 10; ch.title = "Content match % by page"; ch.y_axis.number_format = "0%"
    ch.add_data(Reference(wsp, min_col=11, min_row=4, max_row=end_p), titles_from_data=True)
    ch.set_categories(Reference(wsp, min_col=1, min_row=5, max_row=end_p))
    ch.y_axis.scaling.min = 0; ch.y_axis.scaling.max = 1; ch.legend = None; ch.height = 13; ch.width = 18
    ch.y_axis.delete = False; ch.x_axis.delete = False
    ws.add_chart(ch, "E4")

    # ---- Methodology
    wsx = wb.create_sheet("Methodology")
    title(wsx, "Methodology, tooling & limitations")
    meth = [
        ("Scope", "22 pages: 20 from sitemap.xml + /sebi-details and /investment-adviser (linked in navigation, absent from sitemap). Blogs & Projects: do not exist on UAT or PROD (404) – N/A."),
        ("Rendered content", "Playwright (Chromium, 1440×900) loads each page, scrolls to trigger lazy content, and extracts every DOM element's own text in reading order with region (Header/Body/Footer) and nearest heading. Elements hidden via aria-hidden (marquee clones) are excluded."),
        ("Alignment", "UAT and PROD sequences aligned with Python difflib.SequenceMatcher. Changed hunks are paired by similarity (≥55% → 'Mismatch', else 'Missing'). Whitespace normalised; case/punctuation-only differences → 'Minor'."),
        ("Links & images", "Hosts normalised (uat.↔www., cms-uat.↔cms.) and Next.js /_next/image wrappers unwrapped so only genuine target differences are reported. Strapi upload hash suffixes ignored for images."),
        ("CMS data", "Public REST API of both Strapi instances (populate=*), flattened field-by-field. System fields (ids, timestamps, upload hashes/URLs) excluded. Collection items keyed by name/title/label where available, otherwise by position."),
        ("RAG thresholds", "GREEN ≥ 98% · AMBER 90–98% · RED < 90% (Match + Minor over all compared elements)."),
        ("Limitations", "Content behind interactions that fetch on demand (modals loaded via click) is not captured unless present in the DOM. Live market-data ticker values are time-dependent and expected to differ. Comparison reflects the state at run time."),
        ("Run date", f"{RUN_DATE:%d %b %Y}"),
        ("Re-run", "node uat-regression/content-compare/extract.js && python3 uat-regression/reporting/build_reports.py"),
    ]
    for i, (a, b) in enumerate(meth, 3):
        wsx[f"A{i}"], wsx[f"B{i}"] = a, b; wsx[f"A{i}"].font = F_BB; wsx[f"B{i}"].font = F_B; wsx[f"B{i}"].alignment = WRAP
    wsx.column_dimensions["A"].width = 20; wsx.column_dimensions["B"].width = 120
    out = OUT / "MCG_UAT_vs_Prod_Content_Verification.xlsx"
    wb.calculation.fullCalcOnLoad = True
    wb.save(out); print("wrote", out)


# ---------------------------------------------------------------- regression report
TRIAGE = [  # (field, regex, verdict) – first match wins; applied to FAIL rows only
    ("tc", r"^SEC-(RBAC-public|WRITE)", "Defect MCG-QA-001"),
    ("actual", r"/uploads/|Failed to load resource: the server responded with a status of 404", "Defect MCG-QA-002 (missing UAT media)"),
    ("tc", r"^SEC-REG", "Defect MCG-QA-005"),
    ("tc", r"careers-page", "Defect MCG-QA-006"),
    ("tc", r"^FRM-UAT-12", "Defect MCG-QA-007"),
    ("tc", r"^FRM-.*-09", "Defect MCG-QA-008"),
    ("tc", r"^SEC-HDR", "Defect MCG-QA-009"),
    ("actual", r"facebook|^400$", "False positive – site blocks bots; opens correctly in real browser (manually verified)"),
    ("actual", r"__Secure-YEC", "Not a defect – Firefox blocks 3rd-party YouTube cookie"),
    ("actual", r"React error #418", "Intermittent hydration warning (Firefox only) – see Observations"),
]
def triage(r):
    if r.get("status") != "FAIL": return ""
    for field, rx, verdict in TRIAGE:
        if re.search(rx, str(r.get(field, "")), re.I): return verdict
    return "UNTRIAGED"


def build_regression_workbook():
    logs = [json.loads(l) for l in (RAW / "execution-log.jsonl").read_text().splitlines() if l.strip()] if (RAW / "execution-log.jsonl").exists() else []
    # keep the LAST record per (tc, browser, env) so retries don't double count
    last = collections.OrderedDict()
    for r in logs: last[(r.get("tc"), r.get("browser", "chromium"), r.get("env", "UAT"), r.get("scenario"))] = r
    logs = list(last.values())
    bugs = json.loads((HERE / "bugs.json").read_text())
    meta = json.loads((HERE / "report_meta.json").read_text())
    wb = Workbook(); ws = wb.active; ws.title = "Summary"

    # Execution log
    wse = wb.create_sheet("Test Execution Log")
    erows = []
    for i, r in enumerate(sorted(logs, key=lambda r: (r.get("module", ""), r.get("tc", ""), r.get("browser", ""))), 1):
        erows.append([i, r.get("tc"), r.get("module"), str(r.get("pmItem", "")), r.get("scenario"), r.get("expected", ""), r.get("actual", ""),
                      r.get("status"), triage(r), r.get("severity", ""), r.get("env", "UAT"), r.get("browser", "chromium"), r.get("evidence", ""), r.get("observation", ""), r.get("ts", "")[:19].replace("T", " ")])
    end_e = table(wse, 4, ["#", "TC ID", "Module", "PM item", "Scenario", "Expected", "Actual", "Status", "QA triage", "Severity (if fail)", "Env", "Browser / Device", "Evidence", "Observation", "Executed at"],
                  erows, [6, 26, 24, 8, 48, 30, 55, 9, 30, 10, 7, 15, 34, 30, 17], name="ExecLog")
    title(wse, "Test execution log – every automated check", "Generated from automation run. Every FAIL is triaged by QA (column I) to a defect ID or a documented non-defect. Evidence paths relative to the reports/ folder.")
    status_fmt(wse, f"H5:H{end_e}", {"PASS": "green", "FAIL": "red", "INFO": "grey"})

    # Bug log
    wsb = wb.create_sheet("Bug Log")
    brows = [[b["id"], b["title"], b["module"], b["severity"], b["priority"], b["env"], b["steps"], b["expected"], b["actual"], b.get("evidence", ""), b.get("tc", ""), b.get("recommendation", ""), b.get("status", "Open")] for b in bugs]
    end_b = table(wsb, 4, ["Bug ID", "Title", "Module", "Severity", "Priority", "Environment", "Steps to reproduce", "Expected", "Actual", "Evidence", "Linked TC", "Recommendation", "Status"],
                  brows, [11, 42, 18, 10, 9, 14, 50, 32, 40, 30, 18, 40, 10], name="BugLog")
    title(wsb, "Defect log – verified defects", "Each defect re-verified manually / by re-run before logging. Severity: Critical > High > Medium > Low.")
    status_fmt(wsb, f"D5:D{end_b}", {"Critical": "red", "High": "amber", "Medium": "blue", "Low": "grey"})

    # Observations
    wso = wb.create_sheet("Observations & Risks")
    end_o = table(wso, 4, ["#", "Area", "Observation", "Impact / Risk", "Action / Owner"], [[i, *o] for i, o in enumerate(meta["observations"], 1)], [5, 22, 70, 45, 35], name="Obs")
    title(wso, "Observations, risks, blocked & N/A items")

    # Performance
    perf = load("performance.json", [])
    wsp = wb.create_sheet("Performance")
    prow = [[p["page"], p["path"], p["UAT_ttfb"], p["PROD_ttfb"], p["UAT_lcp"], p["PROD_lcp"], p["UAT_load"], p["PROD_load"], p["UAT_cls"], p["PROD_cls"], p["UAT_kb"], p["PROD_kb"], p["UAT_requests"], None] for p in perf]
    end_pf = table(wsp, 4, ["Page", "Path", "UAT TTFB (ms)", "PROD TTFB (ms)", "UAT LCP (ms)", "PROD LCP (ms)", "UAT Load (ms)", "PROD Load (ms)", "UAT CLS", "PROD CLS", "UAT weight (KB)", "PROD weight (KB)", "UAT requests", "UAT vs PROD load Δ%"],
                   prow, [26, 30, 10, 10, 10, 10, 10, 10, 8, 8, 10, 10, 9, 12])
    for r in range(5, end_pf + 1):
        wsp[f"N{r}"] = f"=IF(H{r}=0,0,(G{r}-H{r})/H{r})"; wsp[f"N{r}"].number_format = "0%"; wsp[f"N{r}"].font = F_B; wsp[f"N{r}"].border = BORDER
    wsp.conditional_formatting.add(f"E5:E{end_pf}", CellIsRule(operator="greaterThan", formula=["2500"], fill=FILLS["red"], font=FONTS["red"]))
    wsp.conditional_formatting.add(f"I5:I{end_pf}", CellIsRule(operator="greaterThan", formula=["0.1"], fill=FILLS["red"], font=FONTS["red"]))
    wsp.conditional_formatting.add(f"N5:N{end_pf}", CellIsRule(operator="greaterThan", formula=["0.25"], fill=FILLS["amber"], font=FONTS["amber"]))
    title(wsp, "Performance – UAT vs PROD (median of 3 cold loads, Chromium desktop)", "Thresholds (Core Web Vitals 'good'): LCP ≤ 2500 ms, CLS ≤ 0.1. Red = breach; amber Δ = UAT >25% slower than PROD.")
    if perf:
        tr = end_pf + 1
        wsp[f"A{tr}"] = "AVERAGE"; wsp[f"A{tr}"].font = F_BB
        for c in "CDEFGHIJKLM": wsp[f"{c}{tr}"] = f"=ROUND(AVERAGE({c}5:{c}{end_pf}),{3 if c in 'IJ' else 0})"; wsp[f"{c}{tr}"].font = F_BB; wsp[f"{c}{tr}"].fill = FILL_SEC

    # Effort & timeline
    wst = wb.create_sheet("Effort & Timeline")
    title(wst, "Estimated effort, timeline & QA sign-off", meta["timeline_note"])
    end_t = table(wst, 4, ["#", "Activity", "Owner", "Effort (person-days)", "Planned start", "Planned end", "Status", "Dependency / note"],
                  [[i, *[datetime.date.fromisoformat(v) if isinstance(v, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", v) else v for v in t]] for i, t in enumerate(meta["timeline"], 1)], [5, 50, 16, 12, 14, 14, 14, 50])
    for r in range(5, end_t + 1):
        for c in "EF": wst[f"{c}{r}"].number_format = "DD-MMM-YYYY"
    wst[f"C{end_t + 1}"] = "Total QA effort"; wst[f"C{end_t + 1}"].font = F_BB
    wst[f"D{end_t + 1}"] = f'=SUMIFS(D5:D{end_t},C5:C{end_t},"QA*")'; wst[f"D{end_t + 1}"].font = F_BB
    wst[f"C{end_t + 2}"] = "Expected QA sign-off"; wst[f"C{end_t + 2}"].font = F_BB
    wst[f"D{end_t + 2}"] = f"=MAX(F5:F{end_t})"; wst[f"D{end_t + 2}"].number_format = "DD-MMM-YYYY"; wst[f"D{end_t + 2}"].font = Font(name=FONT, size=11, bold=True, color="C00000")
    status_fmt(wst, f"G5:G{end_t}", {"Done": "green", "In progress": "amber", "Pending": "grey", "Blocked": "red"})

    # Summary (formula-driven)
    title(ws, "MCG – Node.js Upgrade Regression: QA Test Summary", f"Run date: {RUN_DATE:%d %b %Y} · Env: UAT (Website + Strapi CMS); PROD used as read-only baseline · Prepared by QA")
    for c, w in zip("ABCDEFGH", [46, 11, 11, 11, 11, 12, 40, 14]): ws.column_dimensions[c].width = w
    ws["A4"] = "Overall verdict"; ws["A4"].font = F_BB; ws["B4"] = meta["verdict"]; ws["B4"].font = Font(name=FONT, size=12, bold=True, color="C00000"); ws.merge_cells("B4:G4")
    ws["A5"] = "Verdict basis"; ws["A5"].font = F_BB; ws["B5"] = meta["verdict_basis"]; ws["B5"].alignment = WRAP; ws["B5"].font = F_B; ws.merge_cells("B5:G5"); ws.row_dimensions[5].height = 48
    E = "'Test Execution Log'"
    hdr_row = 7
    for j, h in enumerate(["PM requirement", "Checks", "Passed", "Failed", "Info", "Pass %", "Result / key failures", ""], 1):
        if h: c = ws.cell(hdr_row, j, h); c.font = F_H; c.fill = FILL_H; c.border = BORDER
    items = meta["pm_items"]
    for i, it in enumerate(items, hdr_row + 1):
        ws[f"A{i}"] = it["label"]
        pat = it["pattern"]
        ws[f"B{i}"] = f'=COUNTIFS({E}!$D:$D,"{pat}",{E}!$H:$H,"<>INFO")'
        ws[f"C{i}"] = f'=COUNTIFS({E}!$D:$D,"{pat}",{E}!$H:$H,"PASS")'
        ws[f"D{i}"] = f'=COUNTIFS({E}!$D:$D,"{pat}",{E}!$H:$H,"FAIL")'
        ws[f"E{i}"] = f'=COUNTIFS({E}!$D:$D,"{pat}",{E}!$H:$H,"INFO")'
        ws[f"F{i}"] = f'=IF(B{i}=0,"N/A",C{i}/B{i})'; ws[f"F{i}"].number_format = "0.0%"
        ws[f"G{i}"] = it["result"]
        for c in "ABCDEFG": ws[f"{c}{i}"].font = F_B; ws[f"{c}{i}"].border = BORDER; ws[f"{c}{i}"].alignment = WRAP
        ws.row_dimensions[i].height = 42
    tr = hdr_row + len(items) + 1
    ws[f"A{tr}"] = "All automated checks (incl. browsers/devices)"; ws[f"A{tr}"].font = F_BB
    ws[f"B{tr}"] = f'=COUNTIFS({E}!$H$5:$H${end_e},"<>INFO")'; ws[f"C{tr}"] = f'=COUNTIF({E}!$H$5:$H${end_e},"PASS")'
    ws[f"D{tr}"] = f'=COUNTIF({E}!$H$5:$H${end_e},"FAIL")'; ws[f"E{tr}"] = f'=COUNTIF({E}!$H$5:$H${end_e},"INFO")'
    ws[f"F{tr}"] = f"=IF(B{tr}=0,0,C{tr}/B{tr})"; ws[f"F{tr}"].number_format = "0.0%"
    for c in "ABCDEFG": ws[f"{c}{tr}"].fill = FILL_SEC; ws[f"{c}{tr}"].border = BORDER; ws[f"{c}{tr}"].font = F_BB
    ws[f"A{tr + 1}"] = "Failed checks explained as non-defects (false positive / 3rd-party / intermittent)"; ws[f"A{tr + 1}"].font = F_B
    ws[f"D{tr + 1}"] = f'=COUNTIFS({E}!$H$5:$H${end_e},"FAIL",{E}!$I$5:$I${end_e},"<>Defect*")'; ws[f"D{tr + 1}"].font = F_BB
    # defects by severity
    s0 = tr + 3
    ws[f"A{s0}"] = "Verified defects by severity"; ws[f"A{s0}"].font = F_BB; ws[f"A{s0}"].fill = FILL_SEC
    ws[f"B{s0}"] = "Count"; ws[f"B{s0}"].font = F_BB; ws[f"B{s0}"].fill = FILL_SEC
    for i, sev in enumerate(["Critical", "High", "Medium", "Low"], s0 + 1):
        ws[f"A{i}"] = sev; ws[f"B{i}"] = f"=COUNTIF('Bug Log'!$D$5:$D${end_b},A{i})"
        ws[f"A{i}"].fill = FILLS[{"Critical": "red", "High": "amber", "Medium": "blue", "Low": "grey"}[sev]]
        for c in "AB": ws[f"{c}{i}"].font = F_BB; ws[f"{c}{i}"].border = BORDER
    ws[f"A{s0 + 5}"] = "Total defects"; ws[f"B{s0 + 5}"] = f"=SUM(B{s0 + 1}:B{s0 + 4})"
    for c in "AB": ws[f"{c}{s0 + 5}"].font = F_BB; ws[f"{c}{s0 + 5}"].border = BORDER
    pie = PieChart(); pie.title = "Defects by severity"; pie.height = 7.5; pie.width = 11
    pie.add_data(Reference(ws, min_col=2, min_row=s0 + 1, max_row=s0 + 4)); pie.set_categories(Reference(ws, min_col=1, min_row=s0 + 1, max_row=s0 + 4))
    pie.dataLabels = DataLabelList(); pie.dataLabels.showVal = True
    ws.add_chart(pie, f"D{s0}")
    e0 = s0 + 17
    ws[f"A{e0}"] = "Environment & versions under test"; ws[f"A{e0}"].font = F_BB; ws[f"A{e0}"].fill = FILL_SEC
    for i, (k, v) in enumerate(meta["environment"], e0 + 1):
        ws[f"A{i}"], ws[f"B{i}"] = k, v; ws[f"A{i}"].font = F_BB; ws[f"B{i}"].font = F_B; ws.merge_cells(f"B{i}:G{i}")
    out = OUT / "MCG_Node_Upgrade_Regression_Report.xlsx"
    wb.calculation.fullCalcOnLoad = True
    wb.save(out); print("wrote", out)


if __name__ == "__main__":
    import sys
    which = sys.argv[1] if len(sys.argv) > 1 else "all"
    if which in ("all", "content"): build_content_workbook()
    if which in ("all", "regression"): build_regression_workbook()
