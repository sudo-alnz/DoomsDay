from pathlib import Path
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile

OUTPUT = Path(__file__).resolve().parent.parent / "DOOMSDAY_Private_Public_Workbook_Model.xlsx"
SHEETS = [
    ("READ ME", [
        ["DOOMSDAY SHEET MODEL — START HERE"],
        ["This Excel file is a visual template. Before use, create TWO Google Sheets workbooks as described below."],
        ["1. PRIVATE OPERATIONS workbook: copy the PRIVATE - Portfolios, PRIVATE - Members, and PRIVATE - Allocation Log tabs into a new restricted Google Sheets file; remove PRIVATE - from each tab name."],
        ["2. Link the registration Google Form to that PRIVATE workbook. Google Forms creates its own Form Responses tab; rename it exactly Form Responses."],
        ["3. PUBLIC CAMPAIGN workbook: copy the PUBLIC - schema tabs into your existing campaign spreadsheet, removing PUBLIC - from each copied tab name. Keep existing Campaign, Targets, Contributions and Missions data."],
        ["4. The public tabs are Teams, Members, Registration Status, and Contributions. Apps Script adds missing registration headers while preserving existing data."],
        ["5. Do not share the private workbook publicly. Keep Form Responses, private Members, and Allocation Log out of the public workbook."],
        ["6. Portfolios: list allowed portfolio names under the header and set active to TRUE."],
        ["7. Teams: the four team IDs and names are provided. Fill leader fields when known; optional leader_photo_url and team_photo_url can be added later."],
        ["Team logo files are supplied by the website from its local img assets; photo URLs should be public HTTPS image URLs."],
        ["8. Leave participant and contribution records empty. Apps Script fills registration data; the website organizer console writes contributions. No sample data is included."],
        ["See PHASE_2_5_SETUP.md in the project for Form fields, script installation, trigger and photo-consent instructions."],
    ]),
    ("PRIVATE - Portfolios", [["portfolio", "active"]]),
    ("PRIVATE - Members", [["source_response_id", "member_id", "full_name", "portfolio", "team_id", "team_name", "profile_photo_reference", "photo_consent", "registration_timestamp", "allocation_status", "allocation_timestamp", "error_detail"]]),
    ("PRIVATE - Allocation Log", [["allocation_id", "member_id", "member_name", "portfolio", "assigned_team", "allocation_method", "allocation_timestamp", "previous_team", "new_team", "reason"]]),
    ("PUBLIC - Teams", [
        ["team_id", "team_name", "leader_name", "leader_portfolio", "team_status", "created_at", "commander", "active", "leader_photo_url", "team_photo_url"],
        ["T01", "Avengers", "", "", "ACTIVE", "", "", "TRUE", "", ""],
        ["T02", "X-Men", "", "", "ACTIVE", "", "", "TRUE", "", ""],
        ["T03", "Fantastic Four", "", "", "ACTIVE", "", "", "TRUE", "", ""],
        ["T04", "Thunderbolts*", "", "", "ACTIVE", "", "", "TRUE", "", ""],
    ]),
    ("PUBLIC - Members", [["member_id", "full_name", "portfolio", "team_id", "team_name", "profile_photo_url", "photo_consent", "registration_timestamp", "allocation_status", "allocation_timestamp", "member_name", "active"]]),
    ("PUBLIC - Registration Status", [["metric", "value", "updated_at"]]),
    ("PUBLIC - Contributions", [["contribution_id", "member_id", "member_name", "team_id", "team_name", "contribution_type", "target_id", "target_name", "value", "verification_status", "timestamp"]]),
]


def column_name(number):
    result = ""
    while number:
        number, remainder = divmod(number - 1, 26)
        result = chr(65 + remainder) + result
    return result


def make_cell(reference, value, style=0):
    style_xml = f' s="{style}"' if style else ""
    if value == "":
        return f'<c r="{reference}"{style_xml}/>'
    return f'<c r="{reference}" t="inlineStr"{style_xml}><is><t xml:space="preserve">{escape(str(value))}</t></is></c>'


def main():
    with ZipFile(OUTPUT, "w", ZIP_DEFLATED) as workbook:
        overrides = ''.join(
            f'<Override PartName="/xl/worksheets/sheet{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            for i in range(1, len(SHEETS) + 1)
        )
        workbook.writestr("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + overrides + '</Types>')
        workbook.writestr("_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        sheets_xml = ''.join(f'<sheet name="{escape(name)}" sheetId="{i}" r:id="rId{i}"/>' for i, (name, _) in enumerate(SHEETS, 1))
        workbook.writestr("xl/workbook.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets>' + sheets_xml + '</sheets></workbook>')
        relations = ''.join(f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i}.xml"/>' for i in range(1, len(SHEETS) + 1))
        workbook.writestr("xl/_rels/workbook.xml.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + relations + f'<Relationship Id="rId{len(SHEETS)+1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
        workbook.writestr("xl/styles.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Aptos"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Aptos"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF153326"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF27333A"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF66736B"/></left><right style="thin"><color rgb="FF66736B"/></right><top style="thin"><color rgb="FF66736B"/></top><bottom style="thin"><color rgb="FF66736B"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>')
        for i, (name, rows) in enumerate(SHEETS, 1):
            max_columns = max(map(len, rows))
            rows_xml = []
            for row_index, row in enumerate(rows, 1):
                cells = []
                for col_index, value in enumerate(row, 1):
                    if name == "READ ME":
                        style = 3
                    elif row_index == 1:
                        style = 1 if name.startswith("PRIVATE") else 2
                    else:
                        style = 2 if name == "PUBLIC - Teams" else 0
                    cells.append(make_cell(f"{column_name(col_index)}{row_index}", value, style))
                height = ' ht="34" customHeight="1"' if row_index == 1 and name != "READ ME" else ""
                rows_xml.append(f'<row r="{row_index}"{height}>' + ''.join(cells) + '</row>')
            widths = ''.join(
                f'<col min="{col}" max="{col}" width="{max(14, min(34, max(len(str(row[col-1])) if col <= len(row) else 0 for row in rows)+3))}" customWidth="1"/>'
                for col in range(1, max_columns + 1)
            )
            filter_xml = f'<autoFilter ref="A1:{column_name(max_columns)}{len(rows)}"/>' if name != "READ ME" else ""
            worksheet = f'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>{widths}</cols><sheetData>{"".join(rows_xml)}</sheetData>{filter_xml}<pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.2" footer="0.2"/></worksheet>'
            workbook.writestr(f"xl/worksheets/sheet{i}.xml", worksheet)
    with ZipFile(OUTPUT) as workbook:
        workbook.testzip()
    print(OUTPUT)
    print(f"Created Excel model with {len(SHEETS)} worksheets.")


if __name__ == "__main__":
    main()
