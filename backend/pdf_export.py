"""
Quotation PDF Generator (Phase 3) using pure-Python fpdf2.
Produces a clean, printable INR quotation showing DRAFT banner until Engineer approves.
"""

from datetime import datetime
from fpdf import FPDF


def _safe(text: object) -> str:
    """Ensure latin-1 compatibility for core Helvetica PDF font."""
    return str(text if text is not None else "").encode("latin-1", "replace").decode("latin-1")


def build_quotation_pdf(project: dict, plan: dict, include_unit_rates: bool = True) -> bytes:
    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()

    # Header bar
    pdf.set_fill_color(15, 23, 42)
    pdf.rect(0, 0, 210, 28, "F")
    pdf.set_text_color(245, 158, 11)
    pdf.set_font("Helvetica", "B", 20)
    pdf.set_xy(14, 7)
    pdf.cell(0, 8, "BuildOS", ln=True)
    pdf.set_text_color(226, 232, 240)
    pdf.set_font("Helvetica", "", 10)
    pdf.set_x(14)
    pdf.cell(0, 6, "Project Quotation & BOQ Estimate", ln=True)

    pdf.ln(14)
    pdf.set_text_color(15, 23, 42)

    # Draft / Approved banner
    status = (plan.get("review_status") or "draft").upper()
    if status != "APPROVED":
        pdf.set_fill_color(254, 243, 199)
        pdf.set_text_color(146, 64, 14)
        pdf.set_font("Helvetica", "B", 11)
        pdf.cell(0, 9, _safe(f"STATUS: {status} - PENDING ENGINEER APPROVAL"), border=1, fill=True, align="C", ln=True)
    else:
        pdf.set_fill_color(209, 250, 229)
        pdf.set_text_color(6, 95, 70)
        pdf.set_font("Helvetica", "B", 11)
        pdf.cell(0, 9, "STATUS: APPROVED BY ENGINEER", border=1, fill=True, align="C", ln=True)

    pdf.ln(5)
    pdf.set_text_color(15, 23, 42)
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 7, _safe(f"Project: {project.get('name', '')}"), ln=True)
    pdf.set_font("Helvetica", "", 10)
    if project.get("location"):
        pdf.cell(0, 6, _safe(f"Location: {project.get('location')}"), ln=True)
    pdf.cell(0, 6, _safe(f"Generated: {datetime.now().strftime('%d %b %Y, %I:%M %p')}"), ln=True)
    pdf.cell(0, 6, _safe(f"Prompt: {plan.get('prompt', '')}"), ln=True)

    # Structured requirements
    req = plan.get("requirements") or {}
    pdf.ln(4)
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 7, "Structured Requirements", ln=True)
    pdf.set_font("Helvetica", "", 10)
    req_line = (
        f"Area: {req.get('area_sqft', '-')} sq ft  |  "
        f"Bedrooms: {req.get('bedrooms', '-')}  |  "
        f"Bathrooms: {req.get('bathrooms', '-')}  |  "
        f"Floors: {req.get('floors', '-')}  |  "
        f"Facing: {str(req.get('facing', '-')).title()}  |  "
        f"Finish: {str(req.get('finish_tier', 'standard')).title()}"
    )
    pdf.cell(0, 6, _safe(req_line), ln=True)

    # BOQ Table
    pdf.ln(5)
    pdf.set_font("Helvetica", "B", 11)
    pdf.cell(0, 7, "Bill of Quantities (BOQ)", ln=True)

    pdf.set_fill_color(241, 245, 249)
    pdf.set_font("Helvetica", "B", 9)
    if include_unit_rates:
        pdf.cell(72, 8, "Item", 1, 0, "L", True)
        pdf.cell(28, 8, "Qty", 1, 0, "R", True)
        pdf.cell(22, 8, "Unit", 1, 0, "C", True)
        pdf.cell(30, 8, "Rate (Rs.)", 1, 0, "R", True)
        pdf.cell(38, 8, "Amount (Rs.)", 1, 1, "R", True)
    else:
        pdf.cell(122, 8, "Work / Item", 1, 0, "L", True)
        pdf.cell(30, 8, "Category", 1, 0, "C", True)
        pdf.cell(38, 8, "Status", 1, 1, "C", True)

    pdf.set_font("Helvetica", "", 9)
    items = plan.get("boq_items") or []
    for item in items:
        if include_unit_rates:
            pdf.cell(72, 7, _safe(item.get("name", ""))[:36], 1, 0, "L")
            pdf.cell(28, 7, _safe(f"{float(item.get('quantity', 0)):,.1f}"), 1, 0, "R")
            pdf.cell(22, 7, _safe(item.get("unit", "")), 1, 0, "C")
            pdf.cell(30, 7, _safe(f"{float(item.get('rate', 0)):,.2f}"), 1, 0, "R")
            pdf.cell(38, 7, _safe(f"{float(item.get('amount', 0)):,.2f}"), 1, 1, "R")
        else:
            pdf.cell(122, 7, _safe(item.get("name", ""))[:60], 1, 0, "L")
            pdf.cell(30, 7, _safe(item.get("category", "")), 1, 0, "C")
            pdf.cell(38, 7, "Included", 1, 1, "C")

    # Total
    total = float(plan.get("estimated_total", 0))
    pdf.set_font("Helvetica", "B", 11)
    pdf.set_fill_color(248, 250, 252)
    pdf.cell(152, 9, "Estimated Project Total (Rs.)", 1, 0, "R", True)
    pdf.cell(38, 9, _safe(f"{total:,.2f}"), 1, 1, "R", True)

    if plan.get("review_note"):
        pdf.ln(5)
        pdf.set_font("Helvetica", "I", 9)
        pdf.multi_cell(0, 5, _safe(f"Engineer Review Note: {plan.get('review_note')}"))

    pdf.ln(8)
    pdf.set_font("Helvetica", "", 8)
    pdf.set_text_color(100, 116, 139)
    pdf.multi_cell(
        0,
        4,
        "Note: This estimate is generated from local baseline rates and thumb-rule quantities. "
        "Final quantities must be verified against approved structural drawings.",
    )

    return bytes(pdf.output())
