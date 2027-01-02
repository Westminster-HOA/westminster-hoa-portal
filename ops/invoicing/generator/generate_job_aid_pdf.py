#!/usr/bin/env python3

from pathlib import Path

import markdown
from reportlab.lib.colors import HexColor
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import ListFlowable, ListItem, PageBreak, Paragraph, SimpleDocTemplate, Spacer


SOURCE = (
    Path(__file__).resolve().parents[1]
    / "apps-script"
    / "TREASURER-JOB-AID.md"
)
OUTPUT = (
    Path(__file__).resolve().parents[1]
    / "apps-script"
    / "Treasurer-Annual-Invoice-Job-Aid.pdf"
)


def inline_text(html):
    return html.replace("&lt;", "<").replace("&gt;", ">")


def build_pdf():
    html = markdown.markdown(SOURCE.read_text(encoding="utf-8"))
    styles = getSampleStyleSheet()
    styles.add(
        ParagraphStyle(
            name="JobAidTitle",
            parent=styles["Title"],
            fontName="Helvetica-Bold",
            fontSize=20,
            leading=24,
            textColor=HexColor("#111111"),
            spaceAfter=16,
        )
    )
    styles.add(
        ParagraphStyle(
            name="JobAidH2",
            parent=styles["Heading2"],
            fontName="Helvetica-Bold",
            fontSize=13,
            leading=16,
            textColor=HexColor("#111111"),
            spaceBefore=14,
            spaceAfter=7,
            keepWithNext=True,
        )
    )
    styles.add(
        ParagraphStyle(
            name="JobAidBody",
            parent=styles["BodyText"],
            fontName="Helvetica",
            fontSize=9.5,
            leading=14,
            alignment=TA_LEFT,
            textColor=HexColor("#222222"),
            spaceAfter=6,
        )
    )

    document = SimpleDocTemplate(
        str(OUTPUT),
        pagesize=letter,
        rightMargin=0.65 * inch,
        leftMargin=0.65 * inch,
        topMargin=0.65 * inch,
        bottomMargin=0.65 * inch,
        title="Treasurer Job Aid: Annual Assessment Invoices",
        author="Westminster at Crabapple Homeowners Association",
    )
    story = []
    for line in html.splitlines():
        text = line.strip()
        if text.startswith("<h1>"):
            story.append(Paragraph(text[4:-5], styles["JobAidTitle"]))
        elif text.startswith("<h2>"):
            story.append(Paragraph(text[4:-5], styles["JobAidH2"]))
        elif text.startswith("<p>"):
            story.append(Paragraph(inline_text(text[3:-4]), styles["JobAidBody"]))
        elif text.startswith("<li>"):
            story.append(ListItem(Paragraph(inline_text(text[4:-5]), styles["JobAidBody"])))
        elif text.startswith("<ul>") or text.startswith("</ul>") or text.startswith("<ol>") or text.startswith("</ol>"):
            continue
        elif text:
            story.append(Paragraph(inline_text(text), styles["JobAidBody"]))

    compact_story = []
    list_items = []
    for item in story:
        if isinstance(item, ListItem):
            list_items.append(item)
        else:
            if list_items:
                compact_story.append(
                    ListFlowable(
                        list_items,
                        bulletType="bullet",
                        start="circle",
                        leftIndent=18,
                        bulletFontName="Helvetica",
                    )
                )
                list_items = []
            compact_story.append(item)
    if list_items:
        compact_story.append(ListFlowable(list_items, bulletType="bullet", leftIndent=18))

    document.build(compact_story)
    return OUTPUT


if __name__ == "__main__":
    print(build_pdf())
