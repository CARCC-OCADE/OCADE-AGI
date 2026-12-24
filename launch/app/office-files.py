"""Office files with everything people put in them, and what the Office libraries read back.

python3 office-files.py make DIR        writes rich.xlsx, rich.docx, rich.pptx, broken.xlsx and text.xlsx
python3 office-files.py compare A B     prints each difference between two files of the same kind, then a count
"""

import sys


def make(o):
    import datetime as D
    import docx, pptx
    from docx.enum.section import WD_ORIENT
    from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_COLOR_INDEX
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Mm, Pt, RGBColor
    from openpyxl import Workbook
    from openpyxl.cell.rich_text import CellRichText, TextBlock
    from openpyxl.cell.text import InlineFont
    from openpyxl.chart import BarChart, Reference
    from openpyxl.comments import Comment
    from openpyxl.drawing.image import Image as XI
    from openpyxl.formatting.rule import CellIsRule, ColorScaleRule, FormulaRule
    from openpyxl.styles import Alignment, Border, Color, Font, PatternFill, Side
    from openpyxl.workbook.defined_name import DefinedName
    from openpyxl.worksheet.datavalidation import DataValidation
    from openpyxl.worksheet.table import Table, TableStyleInfo
    from PIL import Image
    from pptx.chart.data import CategoryChartData
    from pptx.dml.color import RGBColor as R
    from pptx.enum.chart import XL_CHART_TYPE
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.enum.text import PP_ALIGN
    from pptx.util import Inches
    from pptx.util import Pt as PPt

    Image.new("RGB", (120, 60), (200, 30, 30)).save(o + "/p.png")
    wb = Workbook()
    w = wb.active
    w.title = "Sales 2026"
    w.append(["Item", "Qty", "Price", "Total", "When", "Code", "Status"])
    for i in range(1, 9):
        w.append([f"Item {i}", i, i * 1.5, f"=B{i + 1}*C{i + 1}", D.date(2026, i, 3), f"00{i}", "Open"])
    w["A1"].font = Font(name="Arial", size=14, bold=True, italic=True, underline="single", strike=True, color="FF0000")
    w["B1"].font = Font(color=Color(theme=4))
    w["B1"].fill = PatternFill("solid", fgColor=Color(theme=5, tint=0.4))
    w["C1"].border = Border(left=Side("thick", color="FF0000"), bottom=Side("double"))
    w["D1"].alignment = Alignment(horizontal="right", vertical="top", wrap_text=True, indent=2, text_rotation=45)
    fm = [
        "0.00",
        "#,##0.000",
        "0.0%",
        "[$₹-4009]#,##0.00",
        '_($* #,##0_);_($* (#,##0);_($* "-"_);_(@_)',
        "0.00E+00",
        '"No. "000',
        "[Red]-0.0;0.0",
    ]
    for i, f in enumerate(fm):
        w.cell(i + 2, 3).number_format = f
    df = ["dd/mm/yyyy", "d mmm yy", "mmmm yyyy", "yyyy-mm-dd hh:mm", "h:mm AM/PM", "[h]:mm", "ddd", "mm-dd-yy"]
    for i, f in enumerate(df):
        w.cell(i + 2, 5).number_format = f
    w["A12"] = "Merged"
    w.merge_cells("A12:C13")
    w["A15"] = "Link"
    w["A15"].hyperlink = "https://ocade.in/"
    w["A16"] = "Note"
    w["A16"].comment = Comment("Check this", "Asha")
    w["A17"] = CellRichText("plain ", TextBlock(InlineFont(b=True), "bold"))
    w["A18"] = "=TODAY()-TODAY()"
    w["A19"] = "=SUM(Table1[Amt])"
    w["A20"] = "1,234"
    w["A21"] = True
    w["A22"] = "=1/0"
    w["A23"] = "line1\nline2"
    w["A24"] = "'quoted"
    w["A25"] = "TRUE"
    w["A26"] = "=B99"
    w["A27"] = "=TaxRate*100"
    w.row_dimensions[3].hidden = True
    w.row_dimensions[4].height = 40
    w.column_dimensions["G"].hidden = True
    w.column_dimensions["A"].width = 30
    w.freeze_panes = "B2"
    dv = DataValidation(type="list", formula1="=Lists!$A$1:$A$3")
    dv.add("G2:G9")
    w.add_data_validation(dv)
    dv = DataValidation(
        type="whole", operator="between", formula1="1", formula2="100", showErrorMessage=True, error="1 to 100"
    )
    dv.add("B2:B9")
    w.add_data_validation(dv)
    w.conditional_formatting.add("B2:B9", FormulaRule(formula=["$B2>5"], fill=PatternFill(bgColor="FFFF00")))
    w.conditional_formatting.add(
        "C2:C5 C7:C9", CellIsRule(operator="greaterThan", formula=["3"], font=Font(color="00FF00"))
    )
    w.conditional_formatting.add(
        "D2:D9",
        ColorScaleRule(
            start_type="min",
            start_color="FFFFFF",
            mid_type="percentile",
            mid_value=50,
            mid_color="FFFF00",
            end_type="max",
            end_color="FF0000",
        ),
    )
    c = BarChart()
    c.title = "Totals"
    c.add_data(Reference(w, min_col=2, max_col=3, min_row=1, max_row=9), titles_from_data=True)
    c.set_categories(Reference(w, min_col=1, min_row=2, max_row=9))
    w.add_chart(c, "I2")
    w.add_image(XI(o + "/p.png"), "I20")
    w.auto_filter.ref = "A1:G9"
    w.page_setup.orientation = "landscape"
    w.print_title_rows = "1:1"
    w.print_area = "A1:G9"
    w.oddFooter.center.text = "Page &P"
    w.sheet_properties.tabColor = "00B050"
    t = wb.create_sheet("T")
    t.append(["Name", "Amt"])
    [t.append([n, v]) for n, v in (("a", 1), ("b", 2), ("c", 3))]
    tb = Table(displayName="Table1", ref="A1:B4")
    tb.tableStyleInfo = TableStyleInfo(name="TableStyleMedium9", showRowStripes=True)
    t.add_table(tb)
    l = wb.create_sheet("Lists")
    l["A1"] = "Open"
    l["A2"] = "Closed"
    l["A3"] = "Late"
    l.sheet_state = "hidden"
    wb.defined_names["TaxRate"] = DefinedName("TaxRate", attr_text="0.18")
    wb.save(o + "/rich.xlsx")
    open(o + "/broken.xlsx", "wb").write(open(o + "/rich.xlsx", "rb").read()[:9000])
    open(o + "/text.xlsx", "w").write("hello")
    d = docx.Document()
    s = d.sections[0]
    s.orientation = WD_ORIENT.LANDSCAPE
    s.page_width, s.page_height = Mm(297), Mm(210)
    s.left_margin = Mm(15)
    d.add_heading("Title here", 0)
    d.add_heading("Part one", 1)
    d.add_heading("Sub", 2)
    p = d.add_paragraph("Plain ")

    def r(t, **k):
        x = p.add_run(t)
        for a, v in k.items():
            setattr(x.font, a, v)
        return x

    r("bold", bold=True)
    r(" notbold", bold=False)
    r(" ital", italic=True)
    r(" under", underline=True)
    r(" strike", strike=True)
    r(" sup", superscript=True)
    r(" sub", subscript=True)
    r(" hl", highlight_color=WD_COLOR_INDEX.BRIGHT_GREEN)
    x = r(" font", name="Georgia", size=Pt(18))
    x.font.color.rgb = RGBColor(255, 0, 0)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.line_spacing = 1.5
    p.paragraph_format.space_after = Pt(20)
    q = d.add_paragraph("Indented")
    q.paragraph_format.left_indent = Mm(20)
    q.paragraph_format.first_line_indent = Mm(10)
    for t, st in (
        ("one", "List Bullet"),
        ("one.a", "List Bullet 2"),
        ("two", "List Bullet"),
        ("n1", "List Number"),
        ("n1a", "List Number 2"),
        ("n2", "List Number"),
    ):
        d.add_paragraph(t, style=st)
    t = d.add_table(3, 3)
    t.style = "Table Grid"
    for i in range(3):
        for j in range(3):
            t.cell(i, j).text = f"{i}{j}"
    t.cell(0, 0).merge(t.cell(0, 1))
    t.cell(1, 2).merge(t.cell(2, 2))
    t.columns[0].width = Mm(60)
    sh = OxmlElement("w:shd")
    sh.set(qn("w:val"), "clear")
    sh.set(qn("w:fill"), "FFCC00")
    t.cell(1, 0)._tc.get_or_add_tcPr().append(sh)
    d.add_picture(o + "/p.png", width=Mm(40))
    d.add_paragraph("Quote", style="Intense Quote")
    p = d.add_paragraph("Commented text")
    d.add_comment(p.runs, text="Look here", author="Asha", initials="A")
    d.add_page_break()
    d.add_paragraph("After break")
    s.header.paragraphs[0].text = "Head"
    s.footer.paragraphs[0].text = "Foot"
    d.save(o + "/rich.docx")
    P = pptx.Presentation()
    a = P.slides.add_slide(P.slide_layouts[0])
    a.shapes.title.text = "Hello"
    a.placeholders[1].text = "Sub"
    b = P.slides.add_slide(P.slide_layouts[1])
    b.shapes.title.text = "Points"
    tf = b.placeholders[1].text_frame
    tf.text = "L1"
    z = tf.add_paragraph()
    z.text = "L2"
    z.level = 1
    c = P.slides.add_slide(P.slide_layouts[6])
    tb = c.shapes.add_textbox(Inches(1), Inches(0.3), Inches(5), Inches(1))
    pp = tb.text_frame.paragraphs[0]
    for tx, bo, co, sz in (("big ", True, "FF0000", 32), ("small", False, "0000FF", 12)):
        q = pp.add_run()
        q.text = tx
        q.font.bold = bo
        q.font.size = PPt(sz)
        q.font.color.rgb = R.from_string(co)
        q.font.italic = not bo
    pp2 = tb.text_frame.add_paragraph()
    pp2.text = "right"
    pp2.alignment = PP_ALIGN.RIGHT
    g = c.shapes.add_table(2, 3, Inches(1), Inches(2), Inches(6), Inches(1)).table
    for i in range(2):
        for j in range(3):
            g.cell(i, j).text = f"c{i}{j}"
    cd = CategoryChartData()
    cd.categories = ["a", "b"]
    cd.add_series("S", (1, 2))
    c.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(1), Inches(4), Inches(4), Inches(3), cd)
    gs = c.shapes.add_group_shape()
    u = gs.shapes.add_shape(MSO_SHAPE.PENTAGON, Inches(7), Inches(4), Inches(1), Inches(1))
    u.text = "grp"
    u.fill.solid()
    u.fill.fore_color.rgb = R(0, 128, 0)
    cn = c.shapes.add_connector(1, Inches(6), Inches(6), Inches(8), Inches(7))
    pic = c.shapes.add_picture(o + "/p.png", Inches(7), Inches(1))
    pic.crop_left = 0.25
    c.notes_slide.notes_text_frame.text = "note"
    P.save(o + "/rich.pptx")


def xlsx(f):
    import openpyxl

    o = {}
    wb = openpyxl.load_workbook(f, rich_text=True)
    o["sheets"] = [
        (s.title, s.sheet_state, s.sheet_properties.tabColor and s.sheet_properties.tabColor.rgb) for s in wb
    ]
    o["names"] = {k: v.attr_text for k, v in wb.defined_names.items()}
    for w in wb:
        p = w.title + "!"
        for r in w.iter_rows():
            for c in r:
                if c.value is None and not c.has_style:
                    continue
                a = p + c.coordinate
                o[a + " v"] = repr(c.value)
                o[a + " fmt"] = c.number_format
                f = c.font
                o[a + " font"] = (
                    f.name,
                    f.sz,
                    f.b,
                    f.i,
                    f.u,
                    f.strike,
                    f.color and (f.color.rgb if f.color.type == "rgb" else ("th", f.color.theme)),
                )
                o[a + " font"] = tuple(
                    None if x in (("th", 1), "FF000000") else x[-6:] if isinstance(x, str) and len(x) == 8 else x
                    for x in o[a + " font"]
                )
                o[a + " fill"] = (c.fill.fill_type, c.fill.fgColor.rgb if c.fill.fgColor.type == "rgb" else "th")
                o[a + " border"] = [
                    getattr(getattr(c.border, s), "style", None) for s in ("left", "right", "top", "bottom")
                ]
                l = c.alignment
                o[a + " align"] = (l.horizontal, l.vertical, l.wrap_text, l.indent, l.text_rotation)
                if c.hyperlink:
                    o[a + " link"] = c.hyperlink.target
                if c.comment:
                    o[a + " note"] = (c.comment.text, c.comment.author)
        o[p + "merges"] = sorted(map(str, w.merged_cells.ranges))
        o[p + "freeze"] = w.freeze_panes
        o[p + "rows"] = {k: (v.height, v.hidden) for k, v in w.row_dimensions.items() if v.height or v.hidden}
        o[p + "cols"] = {k: (round(v.width), v.hidden) for k, v in w.column_dimensions.items()}
        o[p + "valid"] = sorted(
            (d.type, str(d.sqref), d.operator if d.type != "list" else None, d.formula1, d.formula2, d.error)
            for d in w.data_validations.dataValidation
        )
        o[p + "cond"] = sorted(
            (str(k.sqref), r.type, r.formula) for k, v in w.conditional_formatting._cf_rules.items() for r in v
        )
        o[p + "charts"] = len(w._charts)
        o[p + "images"] = len(w._images)
        o[p + "tables"] = dict(w.tables.items())
        o[p + "filter"] = w.auto_filter.ref
        o[p + "print"] = (w.page_setup.orientation, w.print_title_rows, w.print_area, w.oddFooter.center.text)
    return o


def docx_(f):
    import docx

    d = docx.Document(f)
    o = {}
    s = d.sections[-1]
    o["page"] = (round(s.page_width.mm), round(s.page_height.mm), round(s.left_margin.mm), s.orientation)
    o["head"] = s.header.paragraphs[0].text
    o["foot"] = s.footer.paragraphs[0].text
    o["comments"] = [(c.text, c.author) for c in d.comments]
    ps = [p for p in d.paragraphs if p.text.strip() or p._p.xpath(".//w:drawing")]
    o["n"] = len(ps)
    for i, p in enumerate(ps):
        st = p.style.name
        np = p._p.xpath("./w:pPr/w:numPr/w:ilvl/@w:val")
        st = {
            "List Bullet": "L0",
            "List Bullet 2": "L1",
            "List Number": "L0",
            "List Number 2": "L1",
            "Intense Quote": "Quote",
        }.get(st, "L" + str(np[0]) if np else st)
        o[f"p{i} text"] = p.text
        o[f"p{i} style"] = st
        o[f"p{i} fmt"] = (
            p.alignment,
            p.paragraph_format.line_spacing,
            p.paragraph_format.left_indent and st[0] != "L" and round(p.paragraph_format.left_indent.mm),
            p.paragraph_format.first_line_indent and st[0] != "L" and round(p.paragraph_format.first_line_indent.mm),
        )
        o[f"p{i} runs"] = [
            (
                r.text,
                bool(r.bold),
                bool(r.italic),
                bool(r.underline),
                bool(r.font.strike),
                bool(r.font.superscript),
                bool(r.font.subscript),
                r.font.highlight_color,
                r.font.name,
                r.font.size and r.font.size.pt,
                r.font.color.rgb and str(r.font.color.rgb),
            )
            for r in p.runs
            if r.text
        ]
    o["pics"] = [(round(x.width.mm), round(x.height.mm)) for x in d.inline_shapes]
    for i, t in enumerate(d.tables):
        o[f"t{i}"] = [
            [
                (
                    c.text.strip(),
                    c._tc.top,
                    c._tc.bottom,
                    c._tc.left,
                    c._tc.right,
                    (c._tc.xpath("./w:tcPr/w:shd/@w:fill") or [""])[0],
                )
                for c in r.cells
            ]
            for r in t.rows
        ]
        o[f"t{i} w"] = [c.width and round(c.width.mm) for c in t.columns]
    return o


def flat(shapes, f=lambda x, y, w, h: (x, y, w, h)):
    for s in shapes:
        if s.shape_type == 6:
            x = s._element.grpSpPr.xfrm
            o, e, co, ce = x.off, x.ext, x.chOff, x.chExt
            g = lambda a, b, w, h, f=f, o=o, e=e, co=co, ce=ce: f(
                o.x + (a - co.x) * e.cx / ce.cx, o.y + (b - co.y) * e.cy / ce.cy, w * e.cx / ce.cx, h * e.cy / ce.cy
            )
            yield from flat(s.shapes, g)
        else:
            yield s, f(s.left, s.top, s.width, s.height)


def pptx_(p):
    import pptx

    P = pptx.Presentation(p)
    W = P.slide_width
    o = {"ratio": round(P.slide_height / W, 3), "slides": len(P.slides)}
    for i, s in enumerate(P.slides):
        k = f"s{i} "
        L = list(flat(s.shapes))
        o[k + "n"] = len(L)
        o[k + "notes"] = s.has_notes_slide and s.notes_slide.notes_text_frame.text
        for j, (x, b) in enumerate(L):
            q = k + str(j) + " "
            if not (hasattr(x, "begin_x")):
                o[q + "box"] = tuple(round(v / W, 2) for v in b)
            o[q + "kind"] = (
                "table"
                if x.has_table
                else "chart"
                if x.has_chart
                else "pic"
                if hasattr(x, "image")
                else "line"
                if hasattr(x, "begin_x") or 'prst="line"' in x._element.xml
                else "text"
            )
            if x.has_text_frame:
                o[q + "text"] = [
                    (p.text, p.level, {None: "L"}.get(p.alignment, str(p.alignment)[:4]) if p.alignment != 1 else "L")
                    for p in x.text_frame.paragraphs
                ]
                o[q + "runs"] = [
                    (
                        r.text,
                        bool(r.font.bold),
                        bool(r.font.italic),
                        r.font.size and r.font.size.pt / (W / 12192000),
                        str(r.font.color.rgb) if r.font.color and r.font.color.type == 1 else None,
                    )
                    for p in x.text_frame.paragraphs
                    for r in p.runs
                ]
            if x.has_table:
                o[q + "cells"] = [[c.text for c in r.cells] for r in x.table.rows]
            if x.has_chart:
                c = x.chart
                o[q + "chart"] = (
                    str(c.chart_type),
                    list(c.plots[0].categories),
                    [(z.name, list(z.values)) for z in c.plots[0].series],
                )
            if hasattr(x, "crop_left"):
                o[q + "crop"] = round(x.crop_left, 2)
    return o


if __name__ == "__main__":
    if sys.argv[1] == "make":
        make(sys.argv[2])
    else:
        read = {"xlsx": xlsx, "docx": docx_, "pptx": pptx_}[sys.argv[2].rsplit(".", 1)[1]]
        a, b = read(sys.argv[2]), read(sys.argv[3])
        for k in a:
            if a[k] != b.get(k):
                print(k, "|", a[k], "->", b.get(k))
        print("same", sum(a[k] == b.get(k) for k in a), "of", len(a))
