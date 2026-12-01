import { escapeXml } from "./xml";

/* The few WordprocessingML pieces the report uses, written by hand: runs,
   paragraphs, tables, and the fixed parts of the package (styles, bullet
   numbering, footer, content types, relationships, core properties). Child
   elements follow the order the schema gives them; Word is strict about it
   and offers to "repair" a file that is not. Every text value goes through
   escapeXml. */

export const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NAMESPACES = `xmlns:w="${W_NS}" xmlns:r="${R_NS}"`;

/** A4 with 2 cm margins, in twentieths of a point. */
const PAGE = { width: 11906, height: 16838, margin: 1134 } as const;
export const TEXT_WIDTH = PAGE.width - 2 * PAGE.margin;

const BULLET_NUM_ID = 1;

export interface RunStyle {
  bold?: boolean;
  italic?: boolean;
  mono?: boolean;
}

/** A run of text on one line. A tab becomes a Word tab; line breaks are the
    caller's to turn into paragraphs. */
export function run(text: string, style: RunStyle = {}): string {
  if (!text) return "";
  const props =
    (style.mono ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : "") +
    (style.bold ? "<w:b/>" : "") +
    (style.italic ? "<w:i/>" : "");
  const body = text
    .split("\t")
    .map((part) => (part ? `<w:t xml:space="preserve">${escapeXml(part)}</w:t>` : ""))
    .join("<w:tab/>");
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}${body}</w:r>`;
}

export interface ParagraphOptions {
  style?: "Title" | "Subtitle" | "Heading1" | "Heading2" | "Heading3" | "Meta" | "Code" | "TableText" | "Footer";
  bullet?: boolean;
}

export function paragraph(runs: string, options: ParagraphOptions = {}): string {
  const props =
    (options.style ? `<w:pStyle w:val="${options.style}"/>` : "") +
    (options.bullet ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${BULLET_NUM_ID}"/></w:numPr>` : "");
  return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}${runs}</w:p>`;
}

export const pageBreak = () => '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

export interface Cell {
  /** One or more paragraphs. */
  content: string;
  /** Background, as six hex digits. */
  fill?: string;
}

/** A table with fixed column widths; the first row repeats on each page
    when `header` is set. */
export function table(widths: readonly number[], rows: readonly Cell[][], header = false): string {
  const total = widths.reduce((sum, width) => sum + width, 0);
  const cell = (c: Cell, column: number) =>
    "<w:tc><w:tcPr>" +
    `<w:tcW w:w="${widths[column]}" w:type="dxa"/>` +
    (c.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.fill}"/>` : "") +
    `</w:tcPr>${c.content || paragraph("", { style: "TableText" })}</w:tc>`;
  const row = (cells: readonly Cell[], index: number) =>
    `<w:tr>${header && index === 0 ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${cells.map(cell).join("")}</w:tr>`;
  return (
    "<w:tbl><w:tblPr>" +
    '<w:tblStyle w:val="ReportTable"/>' +
    `<w:tblW w:w="${total}" w:type="dxa"/>` +
    '<w:tblLayout w:type="fixed"/>' +
    `</w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>` +
    rows.map(row).join("") +
    "</w:tbl>"
  );
}

export function documentPart(body: string, footerId: string): string {
  return (
    XML_DECLARATION +
    `<w:document ${NAMESPACES}><w:body>${body}` +
    `<w:sectPr><w:footerReference w:type="default" r:id="${footerId}"/>` +
    `<w:pgSz w:w="${PAGE.width}" w:h="${PAGE.height}"/>` +
    `<w:pgMar w:top="${PAGE.margin}" w:right="${PAGE.margin}" w:bottom="${PAGE.margin}" w:left="${PAGE.margin}" w:header="567" w:footer="567" w:gutter="0"/>` +
    "</w:sectPr></w:body></w:document>"
  );
}

/** "<label> <page number>", the number a field Word fills in. */
export function footerPart(label: string): string {
  return (
    XML_DECLARATION +
    `<w:ftr ${NAMESPACES}><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr>${run(`${label} `)}` +
    '<w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>'
  );
}

export const numberingPart = () =>
  XML_DECLARATION +
  `<w:numbering ${NAMESPACES}>` +
  '<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/>' +
  '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/>' +
  '<w:pPr><w:ind w:left="360" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>' +
  `<w:num w:numId="${BULLET_NUM_ID}"><w:abstractNumId w:val="0"/></w:num>` +
  "</w:numbering>";

const ACCENT = "1F3A5F";
const MUTED = "595959";

function paragraphStyle(id: string, name: string, pPr: string, rPr: string, extra = ""): string {
  return (
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>` +
    `<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>${extra}` +
    `${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}</w:style>`
  );
}

const heading = (level: number, size: number, before: number, color: string) =>
  paragraphStyle(
    `Heading${level}`,
    `heading ${level}`,
    `<w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="120"/><w:outlineLvl w:val="${level - 1}"/>`,
    `<w:b/><w:color w:val="${color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`,
    '<w:uiPriority w:val="9"/><w:qFormat/>',
  );

/** One plain style set: Calibri body, navy headings, Consolas evidence. */
export function stylesPart(language: string): string {
  const border = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`;
  return (
    XML_DECLARATION +
    `<w:styles ${NAMESPACES}>` +
    "<w:docDefaults><w:rPrDefault><w:rPr>" +
    '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/>' +
    `<w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="${language}"/>` +
    '</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
    "</w:docDefaults>" +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>' +
    '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/>' +
    '<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
    '<w:style w:type="numbering" w:default="1" w:styleId="NoList"><w:name w:val="No List"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/></w:style>' +
    paragraphStyle(
      "Title",
      "Title",
      '<w:spacing w:before="2400" w:after="240"/>',
      `<w:b/><w:color w:val="${ACCENT}"/><w:sz w:val="52"/><w:szCs w:val="52"/>`,
      '<w:uiPriority w:val="10"/><w:qFormat/>',
    ) +
    paragraphStyle(
      "Subtitle",
      "Subtitle",
      '<w:spacing w:after="480"/>',
      `<w:color w:val="${MUTED}"/><w:sz w:val="32"/><w:szCs w:val="32"/>`,
      '<w:uiPriority w:val="11"/><w:qFormat/>',
    ) +
    heading(1, 32, 360, ACCENT) +
    heading(2, 26, 240, ACCENT) +
    heading(3, 22, 160, MUTED) +
    paragraphStyle("Meta", "Report Meta", '<w:spacing w:after="60"/>', `<w:color w:val="${MUTED}"/><w:sz w:val="20"/><w:szCs w:val="20"/>`) +
    paragraphStyle(
      "Code",
      "Evidence Code",
      '<w:shd w:val="clear" w:color="auto" w:fill="F3F5F7"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>',
      '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="17"/><w:szCs w:val="17"/>',
    ) +
    paragraphStyle("TableText", "Table Text", '<w:spacing w:after="0" w:line="240" w:lineRule="auto"/>', "") +
    paragraphStyle("Footer", "footer", '<w:jc w:val="right"/>', `<w:color w:val="${MUTED}"/><w:sz w:val="16"/><w:szCs w:val="16"/>`) +
    '<w:style w:type="table" w:styleId="ReportTable"><w:name w:val="Report Table"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="59"/>' +
    `<w:tblPr><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map(border).join("")}</w:tblBorders>` +
    '<w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
    "</w:styles>"
  );
}

const CT_PREFIX = "application/vnd.openxmlformats-officedocument.wordprocessingml";
const CONTENT_TYPES: Record<string, string> = {
  "word/document.xml": `${CT_PREFIX}.document.main+xml`,
  "word/styles.xml": `${CT_PREFIX}.styles+xml`,
  "word/numbering.xml": `${CT_PREFIX}.numbering+xml`,
  "word/footer1.xml": `${CT_PREFIX}.footer+xml`,
  "docProps/core.xml": "application/vnd.openxmlformats-package.core-properties+xml",
};

/** `[Content_Types].xml` for the given parts. */
export function contentTypesPart(parts: readonly string[]): string {
  return (
    XML_DECLARATION +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    parts
      .filter((part) => CONTENT_TYPES[part])
      .map((part) => `<Override PartName="/${part}" ContentType="${CONTENT_TYPES[part]}"/>`)
      .join("") +
    "</Types>"
  );
}

const OFFICE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
export const RELATIONSHIP_TYPES = {
  officeDocument: `${OFFICE_REL}/officeDocument`,
  coreProperties: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties",
  styles: `${OFFICE_REL}/styles`,
  numbering: `${OFFICE_REL}/numbering`,
  footer: `${OFFICE_REL}/footer`,
} as const;

export interface Relationship {
  id: string;
  type: string;
  target: string;
}

export function relationshipsPart(relationships: readonly Relationship[]): string {
  return (
    XML_DECLARATION +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    relationships.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`).join("") +
    "</Relationships>"
  );
}

const w3cdtf = (at: number) => new Date(at).toISOString().replace(/\.\d{3}Z$/, "Z");

export function corePropertiesPart(title: string, creator: string, at: number): string {
  return (
    XML_DECLARATION +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${escapeXml(title)}</dc:title><dc:creator>${escapeXml(creator)}</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${w3cdtf(at)}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${w3cdtf(at)}</dcterms:modified>` +
    "</cp:coreProperties>"
  );
}
