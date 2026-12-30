"""
Builder-Only Excel (.xlsx) & Tally (.xml) Exports (Phase 4).

Uses openpyxl for multi-sheet Excel workbooks and Python stdlib XML for
TallyPrime / Tally.ERP 9 compatible voucher envelopes.
"""

from io import BytesIO
from xml.etree.ElementTree import Element, SubElement, tostring
from xml.dom import minidom

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill


def build_excel_export(
    project: dict,
    phases: list[dict],
    materials: list[dict],
    labour: list[dict],
    invoices: list[dict],
    budget_summary: dict,
) -> bytes:
    wb = Workbook()
    header_font = Font(bold=True, color="FFFFFF")
    header_fill = PatternFill(start_color="0F172A", end_color="0F172A", fill_type="solid")

    def style_header(ws, headers: list[str]):
        ws.append(headers)
        for col_idx in range(1, len(headers) + 1):
            cell = ws.cell(row=1, column=col_idx)
            cell.font = header_font
            cell.fill = header_fill

    # Sheet 1: Summary
    ws_sum = wb.active
    ws_sum.title = "Summary"
    style_header(ws_sum, ["Metric", "Value"])
    ws_sum.append(["Project", project.get("name", "")])
    ws_sum.append(["Location", project.get("location", "")])
    ws_sum.append(["Budget Cap (INR)", float(budget_summary.get("budget_cap", 0))])
    ws_sum.append(["Material Spent (INR)", float(budget_summary.get("material_spent", 0))])
    ws_sum.append(["Labour Spent (INR)", float(budget_summary.get("labour_spent", 0))])
    ws_sum.append(["Total Spent (INR)", float(budget_summary.get("total_spent", 0))])
    ws_sum.append(["Remaining (INR)", float(budget_summary.get("remaining", 0))])
    ws_sum.append(["Budget Exceeded", "YES" if budget_summary.get("is_exceeded") else "NO"])
    ws_sum.append(["Phases Count", len(phases)])
    ws_sum.append(["Invoices Count", len(invoices)])

    # Sheet 2: Phases
    ws_ph = wb.create_sheet("Phases")
    style_header(ws_ph, ["Phase", "Planned Start", "Planned End", "Progress %", "Status", "Schedule", "Delay Days", "Delay Reason", "Note"])
    for p in phases:
        ws_ph.append([
            p.get("name", ""),
            str(p.get("planned_start") or ""),
            str(p.get("planned_end") or ""),
            int(p.get("progress_pct") or 0),
            p.get("status", ""),
            p.get("schedule_status", ""),
            int(p.get("delay_days") or 0),
            p.get("delay_reason") or "",
            p.get("delay_note") or "",
        ])

    # Sheet 3: Materials
    ws_mat = wb.create_sheet("Materials")
    style_header(ws_mat, ["Material", "Qty", "Unit", "Rate (INR)", "Total Cost (INR)", "Supplier", "Low Stock"])
    for m in materials:
        qty = float(m.get("quantity") or 0)
        rate = float(m.get("rate") or 0)
        ws_mat.append([
            m.get("name", ""),
            qty,
            m.get("unit", ""),
            rate,
            float(m.get("total_cost") if m.get("total_cost") is not None else qty * rate),
            m.get("supplier") or "",
            "YES" if m.get("is_low_stock") else "NO",
        ])

    # Sheet 4: Labour
    ws_lab = wb.create_sheet("Labour")
    style_header(ws_lab, ["Worker", "Trade", "Work Date", "Attendance", "Daily Wage (INR)", "Earned Wage (INR)"])
    for l in labour:
        ws_lab.append([
            l.get("worker", ""),
            l.get("role_trade") or "",
            str(l.get("work_date") or ""),
            l.get("attendance", "present"),
            float(l.get("daily_wage") or 0),
            float(l.get("earned_wage") or 0),
        ])

    # Sheet 5: Invoices
    ws_inv = wb.create_sheet("Invoices")
    style_header(ws_inv, ["Invoice No", "Milestone", "Amount (INR)", "Due Date", "Status", "Paid At"])
    for inv in invoices:
        ws_inv.append([
            inv.get("invoice_number") or "",
            inv.get("milestone", ""),
            float(inv.get("amount") or 0),
            str(inv.get("due_date") or ""),
            inv.get("status", "due"),
            str(inv.get("paid_at") or ""),
        ])

    # Friendly column widths
    for ws in wb.worksheets:
        for col in ws.columns:
            max_len = max((len(str(c.value or "")) for c in col), default=10)
            ws.column_dimensions[col[0].column_letter].width = min(42, max(12, max_len + 3))

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _tally_date(val) -> str:
    if not val:
        return "20261230"
    return str(val).replace("-", "")[:8]


def _add_voucher(parent: Element, vtype: str, date_str: str, narration: str, debit_ledger: str, credit_ledger: str, amount: float, voucher_no: str = ""):
    if amount <= 0:
        return
    msg = SubElement(parent, "TALLYMESSAGE", {"xmlns:UDF": "TallyUDF"})
    vch = SubElement(msg, "VOUCHER", {"VCHTYPE": vtype, "ACTION": "Create"})
    SubElement(vch, "DATE").text = date_str
    SubElement(vch, "VOUCHERTYPENAME").text = vtype
    if voucher_no:
        SubElement(vch, "VOUCHERNUMBER").text = voucher_no
    SubElement(vch, "NARRATION").text = narration

    # Debit entry
    dr = SubElement(vch, "ALLLEDGERENTRIES.LIST")
    SubElement(dr, "LEDGERNAME").text = debit_ledger
    SubElement(dr, "ISDEEMEDPOSITIVE").text = "Yes"
    SubElement(dr, "AMOUNT").text = f"-{amount:.2f}"

    # Credit entry
    cr = SubElement(vch, "ALLLEDGERENTRIES.LIST")
    SubElement(cr, "LEDGERNAME").text = credit_ledger
    SubElement(cr, "ISDEEMEDPOSITIVE").text = "No"
    SubElement(cr, "AMOUNT").text = f"{amount:.2f}"


def build_tally_xml(
    project: dict,
    materials: list[dict],
    labour: list[dict],
    invoices: list[dict],
) -> bytes:
    """Build a TallyPrime / Tally.ERP 9 compatible XML import envelope."""
    envelope = Element("ENVELOPE")
    header = SubElement(envelope, "HEADER")
    SubElement(header, "TALLYREQUEST").text = "Import Data"

    body = SubElement(envelope, "BODY")
    import_data = SubElement(body, "IMPORTDATA")
    req_desc = SubElement(import_data, "REQUESTDESC")
    SubElement(req_desc, "REPORTNAME").text = "Vouchers"
    static_vars = SubElement(req_desc, "STATICVARIABLES")
    SubElement(static_vars, "SVCURRENTCOMPANY").text = f"BuildOS - {project.get('name', 'Project')}"

    req_data = SubElement(import_data, "REQUESTDATA")

    # 1. Material Purchases
    for m in materials:
        qty = float(m.get("quantity") or 0)
        rate = float(m.get("rate") or 0)
        amt = float(m.get("total_cost") if m.get("total_cost") is not None else qty * rate)
        supplier = (m.get("supplier") or "Sundry Creditors").strip() or "Sundry Creditors"
        _add_voucher(
            req_data,
            "Purchase",
            _tally_date(m.get("created_at")),
            f"{project.get('name', '')}: {m.get('name', '')} ({qty} {m.get('unit', '')} @ {rate})",
            "Material Purchase",
            supplier,
            amt,
            voucher_no=f"MAT-{m.get('id', '')}",
        )

    # 2. Labour Wages Payments
    for l in labour:
        amt = float(l.get("earned_wage") or 0)
        if amt <= 0:
            continue
        _add_voucher(
            req_data,
            "Payment",
            _tally_date(l.get("work_date")),
            f"{project.get('name', '')}: Wages - {l.get('worker', '')} ({l.get('attendance', '')})",
            "Labour Wages",
            "Cash / Bank",
            amt,
            voucher_no=f"LAB-{l.get('id', '')}",
        )

    # 3. Client Milestone Invoices
    for inv in invoices:
        amt = float(inv.get("amount") or 0)
        _add_voucher(
            req_data,
            "Sales",
            _tally_date(inv.get("due_date") or inv.get("created_at")),
            f"{project.get('name', '')}: {inv.get('milestone', '')} [{inv.get('status', '')}]",
            "Client Receivable",
            "Construction Contract Income",
            amt,
            voucher_no=inv.get("invoice_number") or f"INV-{inv.get('id', '')}",
        )

    raw = tostring(envelope, encoding="utf-8")
    pretty = minidom.parseString(raw).toprettyxml(indent="  ", encoding="utf-8")
    return pretty
