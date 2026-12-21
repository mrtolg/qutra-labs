import { escapeXml } from "./xml";

/* The few WordprocessingML pieces the report uses, written by hand: runs,
   paragraphs, tables, and the fixed parts of the package (styles, bullet
   numbering, fonts, settings, footer, content types, relationships, core
   properties). Child elements follow the order the schema gives them; Word is
   strict about it and offers to "repair" a file that is not. Every text value
   goes through escapeXml. */

export const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NAMESPACES = `xmlns:w="${W_NS}" xmlns:r="${R_NS}"`;

/** A4 with 2.2 cm margins, in twentieths of a point. */
const PAGE = { width: 11906, height: 16838, margin: 1247 } as const;
export const TEXT_WIDTH = PAGE.width - 2 * PAGE.margin;

const BULLET_NUM_ID = 1;

/* The document's one accent, for headings, links and severity bars; the rest
   is ink and two grays. */
export const ACCENT = "0A4A52";
const INK = "1B1D1F";
const MUTED = "555A5E";
const HAIRLINE = "D0D4D6";
export const BAR_EMPTY = "C9CED1";
const CODE_FILL = "F4F5F5";

/* Cambria and Segoe UI come with Office and Windows; the font table tells
   Word what to put in their place where they are missing. */
const BODY_FONT = "Cambria";
const HEADING_FONT = "Segoe UI";
const MONO_FONT = "Consolas";
/** Has the square the severity bar is drawn with. */
const SYMBOL_FONT = "Segoe UI Symbol";

const fonts = (name: string) =>
  `<w:rFonts w:ascii="${name}" w:hAnsi="${name}" w:eastAsia="${name}" w:cs="${name}"/>`;
const size = (halfPoints: number) => `<w:sz w:val="${halfPoints}"/><w:szCs w:val="${halfPoints}"/>`;

export interface RunStyle {
  bold?: boolean;
  italic?: boolean;
  /** `symbol` draws the severity bar's squares. */
  font?: "mono" | "symbol";
  /** Six hex digits. */
  color?: string;
}

/** A run of text on one line. A tab becomes a Word tab; line breaks are the
    caller's to turn into paragraphs. */
export function run(text: string, style: RunStyle = {}): string {
  if (!text) return "";
  const props =
    (style.font ? fonts(style.font === "mono" ? MONO_FONT : SYMBOL_FONT) : "") +
    (style.bold ? "<w:b/><w:bCs/>" : "") +
    (style.italic ? "<w:i/><w:iCs/>" : "") +
    (style.color ? `<w:color w:val="${style.color}"/>` : "") +
    (style.font ? size(17) : "");
  const body = text
    .split("\t")
    .map((part) => (part ? `<w:t xml:space="preserve">${escapeXml(part)}</w:t>` : ""))
    .join("<w:tab/>");
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}${body}</w:r>`;
}

/** Text that jumps to a bookmark in the same document. */
export function link(text: string, bookmark: string): string {
  return (
    `<w:hyperlink w:anchor="${bookmark}" w:history="1"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr>` +
    `<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:hyperlink>`
  );
}

/** `runs` marked as a place a link can jump to. */
export function bookmark(runs: string, name: string, id: number): string {
  return `<w:bookmarkStart w:id="${id}" w:name="${name}"/>${runs}<w:bookmarkEnd w:id="${id}"/>`;
}

export interface ParagraphOptions {
  style?:
    | "CoverKind"
    | "Title"
    | "Subtitle"
    | "Heading1"
    | "Heading2"
    | "Heading3"
    | "Meta"
    | "Code"
    | "TableText"
    | "TableLabel"
    | "TableGap";
  bullet?: boolean;
  /** Stay on the page of the paragraph that follows. */
  keepNext?: boolean;
  newPage?: boolean;
}

export function paragraph(runs: string, options: ParagraphOptions = {}): string {
  const props =
    (options.style ? `<w:pStyle w:val="${options.style}"/>` : "") +
    (options.keepNext ? "<w:keepNext/>" : "") +
    (options.newPage ? "<w:pageBreakBefore/>" : "") +
    (options.bullet ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${BULLET_NUM_ID}"/></w:numPr>` : "");
  return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}${runs}</w:p>`;
}

/** A table with fixed column widths, each cell one or more paragraphs. With
    `header`, the first row is ruled off and repeats on each page. A narrow
    paragraph follows: two tables in a row would otherwise become one. */
export function table(widths: readonly number[], rows: readonly (readonly string[])[], header = false): string {
  const total = widths.reduce((sum, width) => sum + width, 0);
  const cell = (content: string, column: number, isHeader: boolean) =>
    `<w:tc><w:tcPr><w:tcW w:w="${widths[column]}" w:type="dxa"/>` +
    (isHeader ? `<w:tcBorders><w:bottom w:val="single" w:sz="8" w:space="0" w:color="${ACCENT}"/></w:tcBorders>` : "") +
    `</w:tcPr>${content || paragraph("", { style: "TableText" })}</w:tc>`;
  const row = (cells: readonly string[], index: number) => {
    const isHeader = header && index === 0;
    return (
      `<w:tr><w:trPr><w:cantSplit/>${isHeader ? "<w:tblHeader/>" : ""}</w:trPr>` +
      `${cells.map((content, column) => cell(content, column, isHeader)).join("")}</w:tr>`
    );
  };
  return (
    "<w:tbl><w:tblPr>" +
    '<w:tblStyle w:val="ReportTable"/>' +
    `<w:tblW w:w="${total}" w:type="dxa"/>` +
    '<w:tblLayout w:type="fixed"/>' +
    `</w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>` +
    rows.map(row).join("") +
    "</w:tbl>" +
    paragraph("", { style: "TableGap" })
  );
}

/** The document, with a footer on every page but the cover. */
export function documentPart(body: string, footerId: string): string {
  return (
    XML_DECLARATION +
    `<w:document ${NAMESPACES}><w:body>${body}` +
    `<w:sectPr><w:footerReference w:type="default" r:id="${footerId}"/>` +
    `<w:pgSz w:w="${PAGE.width}" w:h="${PAGE.height}"/>` +
    `<w:pgMar w:top="${PAGE.margin}" w:right="${PAGE.margin}" w:bottom="${PAGE.margin}" w:left="${PAGE.margin}" w:header="567" w:footer="567" w:gutter="0"/>` +
    "<w:titlePg/></w:sectPr></w:body></w:document>"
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

/** Without a compatibility mode Word opens the file as if Word 2007 wrote
    it, and says so in the title bar. */
export const settingsPart = () =>
  XML_DECLARATION +
  `<w:settings ${NAMESPACES}><w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/>` +
  '<w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>' +
  "</w:settings>";

export function fontTablePart(): string {
  const font = (name: string, panose: string, family: string, pitch: string) =>
    `<w:font w:name="${name}"><w:panose1 w:val="${panose}"/><w:charset w:val="00"/>` +
    `<w:family w:val="${family}"/><w:pitch w:val="${pitch}"/></w:font>`;
  return (
    XML_DECLARATION +
    `<w:fonts ${NAMESPACES}>` +
    font(BODY_FONT, "02040503050406030204", "roman", "variable") +
    font(HEADING_FONT, "020B0502040204020203", "swiss", "variable") +
    font(MONO_FONT, "020B0609020204030204", "modern", "fixed") +
    font(SYMBOL_FONT, "020B0502040204020203", "swiss", "variable") +
    "</w:fonts>"
  );
}

export const numberingPart = () =>
  XML_DECLARATION +
  `<w:numbering ${NAMESPACES}>` +
  '<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/>' +
  '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/>' +
  '<w:pPr><w:spacing w:after="60"/><w:ind w:left="340" w:hanging="340"/></w:pPr></w:lvl></w:abstractNum>' +
  `<w:num w:numId="${BULLET_NUM_ID}"><w:abstractNumId w:val="0"/></w:num>` +
  "</w:numbering>";

function paragraphStyle(id: string, name: string, pPr: string, rPr: string, extra = ""): string {
  return (
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>` +
    `<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>${extra}` +
    `${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}</w:style>`
  );
}

const heading = (level: number, halfPoints: number, before: number, after: number, color: string) =>
  paragraphStyle(
    `Heading${level}`,
    `heading ${level}`,
    `<w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="${after}" w:line="240" w:lineRule="auto"/><w:outlineLvl w:val="${level - 1}"/>`,
    `${fonts(HEADING_FONT)}<w:b/><w:bCs/><w:color w:val="${color}"/>${size(halfPoints)}`,
    '<w:uiPriority w:val="9"/><w:qFormat/>',
  );

export function stylesPart(language: string): string {
  const rule = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="${HAIRLINE}"/>`;
  // Paragraphs with the same borders are one box; the borders share the
  // fill's color, so they only pad it.
  const pad = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="5" w:color="${CODE_FILL}"/>`;
  return (
    XML_DECLARATION +
    `<w:styles ${NAMESPACES}>` +
    "<w:docDefaults><w:rPrDefault><w:rPr>" +
    `${fonts(BODY_FONT)}<w:color w:val="${INK}"/>${size(22)}<w:lang w:val="${language}"/>` +
    '</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
    "</w:docDefaults>" +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>' +
    '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/>' +
    '<w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
    '<w:style w:type="numbering" w:default="1" w:styleId="NoList"><w:name w:val="No List"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/></w:style>' +
    paragraphStyle("CoverKind", "Report Kind", '<w:spacing w:before="2800" w:after="100"/>', `${fonts(HEADING_FONT)}<w:color w:val="${MUTED}"/>${size(24)}`) +
    paragraphStyle(
      "Title",
      "Title",
      `<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="14" w:color="${ACCENT}"/></w:pBdr><w:spacing w:after="280" w:line="240" w:lineRule="auto"/>`,
      `${fonts(HEADING_FONT)}<w:b/><w:bCs/><w:color w:val="${ACCENT}"/>${size(52)}`,
      '<w:uiPriority w:val="10"/><w:qFormat/>',
    ) +
    paragraphStyle(
      "Subtitle",
      "Subtitle",
      '<w:spacing w:after="480"/>',
      `${fonts(HEADING_FONT)}${size(30)}`,
      '<w:uiPriority w:val="11"/><w:qFormat/>',
    ) +
    heading(1, 34, 480, 160, ACCENT) +
    heading(2, 25, 360, 120, INK) +
    heading(3, 20, 200, 60, MUTED) +
    paragraphStyle("Meta", "Report Meta", '<w:spacing w:after="60"/>', `<w:color w:val="${MUTED}"/>${size(20)}`) +
    paragraphStyle(
      "Code",
      "Evidence Code",
      `<w:pBdr>${["top", "left", "bottom", "right"].map(pad).join("")}</w:pBdr>` +
        `<w:shd w:val="clear" w:color="auto" w:fill="${CODE_FILL}"/><w:spacing w:after="0" w:line="250" w:lineRule="auto"/><w:ind w:left="120" w:right="120"/>`,
      `${fonts(MONO_FONT)}<w:noProof/>${size(17)}`,
    ) +
    paragraphStyle("TableText", "Table Text", '<w:spacing w:after="0" w:line="252" w:lineRule="auto"/>', size(20)) +
    // A label stands in every row of a fact table. Kept with the next row,
    // and the gap with the text after it, a heading, its facts and the first
    // lines of its text stay on one page.
    paragraphStyle(
      "TableLabel",
      "Table Label",
      '<w:keepNext/><w:spacing w:after="0" w:line="252" w:lineRule="auto"/>',
      `${fonts(HEADING_FONT)}<w:color w:val="${MUTED}"/>${size(18)}`,
    ) +
    paragraphStyle("TableGap", "Table Gap", '<w:keepNext/><w:spacing w:after="0" w:line="160" w:lineRule="exact"/>', size(8)) +
    paragraphStyle("Footer", "footer", '<w:jc w:val="right"/>', `${fonts(HEADING_FONT)}<w:color w:val="${MUTED}"/>${size(16)}`) +
    `<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="DefaultParagraphFont"/><w:uiPriority w:val="99"/><w:rPr><w:color w:val="${ACCENT}"/></w:rPr></w:style>` +
    '<w:style w:type="table" w:styleId="ReportTable"><w:name w:val="Report Table"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="59"/>' +
    `<w:tblPr><w:tblBorders>${["top", "bottom", "insideH"].map(rule).join("")}</w:tblBorders>` +
    '<w:tblCellMar><w:top w:w="70" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/><w:right w:w="160" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>' +
    "</w:styles>"
  );
}

const CT_PREFIX = "application/vnd.openxmlformats-officedocument.wordprocessingml";
const CONTENT_TYPES: Record<string, string> = {
  "word/document.xml": `${CT_PREFIX}.document.main+xml`,
  "word/styles.xml": `${CT_PREFIX}.styles+xml`,
  "word/settings.xml": `${CT_PREFIX}.settings+xml`,
  "word/fontTable.xml": `${CT_PREFIX}.fontTable+xml`,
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
  settings: `${OFFICE_REL}/settings`,
  fontTable: `${OFFICE_REL}/fontTable`,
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
