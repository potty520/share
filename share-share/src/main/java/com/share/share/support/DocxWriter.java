package com.share.share.support;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * 生成只含标题、段落、表格和等宽代码块的 Word（.docx）。
 */
public final class DocxWriter {

    private DocxWriter() {
    }

    public sealed interface Block permits Heading, Paragraph, Table, Code {
    }

    public record Heading(int level, String text) implements Block {
    }

    public record Paragraph(String text) implements Block {
    }

    public record Table(List<String> headers, List<List<String>> rows) implements Block {
    }

    public record Code(String text) implements Block {
    }

    public static byte[] build(List<Block> blocks) {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (ZipOutputStream zip = new ZipOutputStream(out, StandardCharsets.UTF_8)) {
                entry(zip, "[Content_Types].xml", contentTypes());
                entry(zip, "_rels/.rels", packageRels());
                entry(zip, "word/_rels/document.xml.rels", documentRels());
                entry(zip, "word/styles.xml", styles());
                entry(zip, "word/document.xml", document(blocks));
            }
            return out.toByteArray();
        } catch (Exception e) {
            throw new IllegalStateException("生成 Word 文档失败: " + e.getMessage(), e);
        }
    }

    private static void entry(ZipOutputStream zip, String name, String xml) throws Exception {
        zip.putNextEntry(new ZipEntry(name));
        zip.write(xml.getBytes(StandardCharsets.UTF_8));
        zip.closeEntry();
    }

    private static String document(List<Block> blocks) {
        StringBuilder body = new StringBuilder();
        if (blocks != null) {
            for (Block block : blocks) {
                if (block instanceof Heading heading) {
                    body.append(heading(heading.level(), heading.text()));
                } else if (block instanceof Paragraph paragraph) {
                    body.append(paragraph(paragraph.text(), false));
                } else if (block instanceof Table table) {
                    body.append(table(table));
                } else if (block instanceof Code code) {
                    body.append(codeBlock(code.text()));
                }
            }
        }
        body.append("""
                <w:sectPr>
                  <w:pgSz w:w="11906" w:h="16838"/>
                  <w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="720" w:footer="720" w:gutter="0"/>
                </w:sectPr>
                """);
        return """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
                  <w:body>
                """ + body + """
                  </w:body>
                </w:document>
                """;
    }

    private static String heading(int level, String text) {
        String style = level <= 1 ? "Heading1" : "Heading2";
        return "<w:p><w:pPr><w:pStyle w:val=\"" + style + "\"/></w:pPr>" + run(text, false) + "</w:p>";
    }

    private static String paragraph(String text, boolean code) {
        return "<w:p>" + (code ? "<w:pPr><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr>" : "")
                + run(text, code) + "</w:p>";
    }

    private static String run(String text, boolean code) {
        String fonts = code
                ? "<w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\" w:eastAsia=\"微软雅黑\"/>"
                : "<w:rFonts w:ascii=\"Calibri\" w:hAnsi=\"Calibri\" w:eastAsia=\"微软雅黑\"/>";
        String size = code ? "<w:sz w:val=\"18\"/><w:szCs w:val=\"18\"/>" : "<w:sz w:val=\"21\"/><w:szCs w:val=\"21\"/>";
        return "<w:r><w:rPr>" + fonts + size + "</w:rPr><w:t xml:space=\"preserve\">" + xml(text) + "</w:t></w:r>";
    }

    private static String table(Table table) {
        StringBuilder sb = new StringBuilder();
        sb.append("<w:tbl><w:tblPr><w:tblW w:w=\"5000\" w:type=\"pct\"/>");
        sb.append(borders("A8B3C7"));
        sb.append("<w:tblLook w:firstRow=\"1\"/></w:tblPr>");
        sb.append("<w:tr>");
        for (String header : table.headers()) {
            sb.append(cell(header, true, "E8EEF7"));
        }
        sb.append("</w:tr>");
        List<List<String>> rows = table.rows() == null ? List.of() : table.rows();
        if (rows.isEmpty()) {
            sb.append("<w:tr>");
            for (int i = 0; i < table.headers().size(); i++) {
                sb.append(cell(i == 0 ? "无" : "", false, "FFFFFF"));
            }
            sb.append("</w:tr>");
        } else {
            for (List<String> row : rows) {
                sb.append("<w:tr>");
                for (int i = 0; i < table.headers().size(); i++) {
                    String value = row != null && i < row.size() ? row.get(i) : "";
                    sb.append(cell(value, false, "FFFFFF"));
                }
                sb.append("</w:tr>");
            }
        }
        sb.append("</w:tbl><w:p/>");
        return sb.toString();
    }

    private static String codeBlock(String text) {
        String[] lines = (text == null ? "" : text).replace("\r\n", "\n").replace('\r', '\n').split("\n", -1);
        StringBuilder inner = new StringBuilder();
        if (lines.length == 0) {
            inner.append(paragraph(" ", true));
        } else {
            for (String line : lines) {
                inner.append(paragraph(line.isEmpty() ? " " : line, true));
            }
        }
        return "<w:tbl><w:tblPr><w:tblW w:w=\"5000\" w:type=\"pct\"/>"
                + borders("CBD5E1")
                + "</w:tblPr><w:tr>"
                + "<w:tc><w:tcPr><w:tcW w:w=\"5000\" w:type=\"pct\"/><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"F8FAFC\"/></w:tcPr>"
                + inner
                + "</w:tc></w:tr></w:tbl><w:p/>";
    }

    private static String cell(String text, boolean header, String fill) {
        String bold = header ? "<w:b/>" : "";
        return "<w:tc><w:tcPr><w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"" + fill + "\"/></w:tcPr>"
                + "<w:p><w:r><w:rPr><w:rFonts w:ascii=\"Calibri\" w:hAnsi=\"Calibri\" w:eastAsia=\"微软雅黑\"/>"
                + bold
                + "<w:sz w:val=\"20\"/><w:szCs w:val=\"20\"/></w:rPr><w:t xml:space=\"preserve\">"
                + xml(text)
                + "</w:t></w:r></w:p></w:tc>";
    }

    private static String borders(String color) {
        String edge = "<w:top w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"" + color + "\"/>"
                + "<w:left w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"" + color + "\"/>"
                + "<w:bottom w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"" + color + "\"/>"
                + "<w:right w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"" + color + "\"/>"
                + "<w:insideH w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"" + color + "\"/>"
                + "<w:insideV w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"" + color + "\"/>";
        return "<w:tblBorders>" + edge + "</w:tblBorders>";
    }

    private static String xml(String value) {
        if (value == null || value.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder(value.length());
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '&' -> sb.append("&amp;");
                case '<' -> sb.append("&lt;");
                case '>' -> sb.append("&gt;");
                case '"' -> sb.append("&quot;");
                case '\t' -> sb.append("    ");
                default -> {
                    if (c == '\n' || c == '\r' || c >= 0x20) {
                        sb.append(c);
                    }
                }
            }
        }
        return sb.toString();
    }

    private static String contentTypes() {
        return """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
                  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
                  <Default Extension="xml" ContentType="application/xml"/>
                  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
                  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
                </Types>
                """;
    }

    private static String packageRels() {
        return """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
                  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
                </Relationships>
                """;
    }

    private static String documentRels() {
        return """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
                  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
                </Relationships>
                """;
    }

    private static String styles() {
        return """
                <?xml version="1.0" encoding="UTF-8" standalone="yes"?>
                <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
                  <w:docDefaults>
                    <w:rPrDefault><w:rPr>
                      <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="微软雅黑"/>
                      <w:sz w:val="21"/><w:szCs w:val="21"/>
                    </w:rPr></w:rPrDefault>
                    <w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault>
                  </w:docDefaults>
                  <w:style w:type="paragraph" w:styleId="Heading1">
                    <w:name w:val="heading 1"/>
                    <w:pPr><w:spacing w:before="0" w:after="200"/></w:pPr>
                    <w:rPr><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/><w:color w:val="1E3A8A"/></w:rPr>
                  </w:style>
                  <w:style w:type="paragraph" w:styleId="Heading2">
                    <w:name w:val="heading 2"/>
                    <w:pPr><w:spacing w:before="280" w:after="80"/></w:pPr>
                    <w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/><w:color w:val="1E293B"/></w:rPr>
                  </w:style>
                </w:styles>
                """;
    }
}
