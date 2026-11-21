package com.share.share.service;

import com.fasterxml.jackson.databind.SerializationFeature;
import com.share.common.util.JsonUtil;
import com.share.share.constant.ShareConstants;
import com.share.share.entity.ShareApi;
import com.share.share.entity.ShareApiParam;
import com.share.share.support.DocxWriter;
import com.share.share.support.ShareUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 把共享服务定义导出为 Word 接口文档，并在文末嵌入返回 JSON 示例。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class ShareApiWordService {

    private final ShareApiService shareApiService;
    private final DataQueryService dataQueryService;

    public record WordFile(String filename, byte[] bytes) {
    }

    public WordFile export(Long id) {
        ShareApi api = shareApiService.findOrThrow(id);
        List<ShareApiParam> params = dataQueryService.paramsOf(id);
        List<String> returnFields = ShareUtils.split(api.getReturnFields());
        List<String> maskFields = ShareUtils.split(api.getMaskFields());
        String method = api.getHttpMethod() == null || api.getHttpMethod().isBlank()
                ? "GET" : api.getHttpMethod().trim().toUpperCase();
        String path = "/api/open/v1/" + api.getApiCode();
        SampleJson sample = ShareConstants.ACCESS_PROXY.equalsIgnoreCase(api.getAccessMode())
                ? proxySample(api) : sampleJson(api, returnFields, maskFields);

        List<DocxWriter.Block> blocks = new ArrayList<>();
        blocks.add(new DocxWriter.Heading(1, blankTo(api.getApiName(), "共享服务") + " 接口文档"));
        blocks.add(new DocxWriter.Paragraph("本文档由共享交换系统根据服务定义生成。开放调用无需登录令牌，请在请求头携带调用凭据。"));
        blocks.add(new DocxWriter.Heading(2, "基本信息"));
        blocks.add(new DocxWriter.Table(
                List.of("项目", "内容"),
                List.of(
                        row("服务名称", api.getApiName()),
                        row("服务编码", api.getApiCode()),
                        row("版本", api.getApiVersion()),
                        row("状态", statusText(api.getStatus())),
                        row("请求方式", method),
                        row("调用地址", path),
                        row("QPS 限额", api.getQpsLimit() == null ? "-" : String.valueOf(api.getQpsLimit())),
                        row("绑定目录", api.getCatalogName()),
                        row("接入方式", ShareConstants.ACCESS_PROXY.equalsIgnoreCase(api.getAccessMode()) ? "内网接口代理" : "数据表查询"),
                        row("挂接数据表", api.getSourceTable()),
                        row("内网地址", api.getUpstreamUrl()),
                        row("说明", api.getRemark())
                )));
        blocks.add(new DocxWriter.Heading(2, "请求头"));
        blocks.add(new DocxWriter.Table(
                List.of("名称", "必填", "说明"),
                List.of(
                        List.of("X-App-Key", "是", "调用凭据的 AppKey"),
                        List.of("X-App-Secret", "是", "调用凭据的密钥"),
                        List.of("X-Api-Version", "否", "指定服务版本，不传则使用当前已发布版本")
                )));
        blocks.add(new DocxWriter.Heading(2, "请求参数"));
        blocks.add(new DocxWriter.Table(
                List.of("参数名", "类型", "必填", "说明", "示例"),
                paramRows(params)));
        blocks.add(new DocxWriter.Heading(2, "返回字段"));
        blocks.add(new DocxWriter.Table(
                List.of("字段", "脱敏", "说明"),
                fieldRows(returnFields, maskFields)));
        blocks.add(new DocxWriter.Heading(2, "调用示例"));
        blocks.add(new DocxWriter.Code(curl(method, path, params)));
        blocks.add(new DocxWriter.Heading(2, "返回 JSON 示例"));
        blocks.add(new DocxWriter.Paragraph(sample.note()));
        blocks.add(new DocxWriter.Code(sample.json()));

        String filename = safeCode(api.getApiCode()) + "-接口文档.docx";
        return new WordFile(filename, DocxWriter.build(blocks));
    }

    private SampleJson proxySample(ShareApi api) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("apiCode", api.getApiCode());
        data.put("apiName", api.getApiName());
        data.put("accessMode", "HTTP_PROXY");
        data.put("upstreamStatus", 200);
        data.put("upstream", Map.of("示例字段", "对方内网接口返回的 JSON"));
        data.put("list", List.of());
        data.put("total", 0);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("code", 0);
        body.put("message", "success");
        body.put("traceId", "示例");
        body.put("data", data);
        try {
            String json = JsonUtil.mapper().writer(com.fasterxml.jackson.databind.SerializationFeature.INDENT_OUTPUT)
                    .writeValueAsString(body);
            return new SampleJson("该服务把内网接口代理成外网接口。upstream 中是对方接口的响应原文，调用方令牌不会回传。", json);
        } catch (Exception e) {
            return new SampleJson("该服务把内网接口代理成外网接口。", JsonUtil.toJson(body));
        }
    }

    private SampleJson sampleJson(ShareApi api, List<String> returnFields, List<String> maskFields) {
        List<Map<String, Object>> list = new ArrayList<>();
        long total = 0;
        List<String> masked = maskFields;
        String note = "以下示例按返回字段生成，敏感字段在授权密级不足时会返回脱敏值。";
        try {
            DataQueryService.QueryResult result = dataQueryService.query(api, Map.of(), 1, 2, true);
            list.addAll(result.rows());
            total = result.total();
            if (result.maskedFields() != null && !result.maskedFields().isEmpty()) {
                masked = result.maskedFields();
            }
            note = "以下示例取自挂接表，最多 2 条记录，敏感字段已按脱敏规则处理。";
        } catch (RuntimeException e) {
            log.info("接口文档使用结构示例 api={} reason={}", api.getApiCode(), e.getMessage());
            list.add(placeholderRow(returnFields));
            total = list.size();
            note = "挂接表暂不可读，以下为按返回字段生成的结构示例。上线并完成挂接后，文档会嵌入真实返回数据。";
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("apiCode", api.getApiCode());
        data.put("apiName", api.getApiName());
        data.put("apiVersion", api.getApiVersion());
        data.put("pageNum", 1);
        data.put("pageSize", 2);
        data.put("total", total);
        data.put("list", list);
        data.put("masked", !masked.isEmpty());
        data.put("maskedFields", masked);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("code", 0);
        body.put("message", "success");
        body.put("traceId", "示例");
        body.put("data", data);
        try {
            String json = JsonUtil.mapper().writer(SerializationFeature.INDENT_OUTPUT).writeValueAsString(body);
            return new SampleJson(note, json);
        } catch (Exception e) {
            return new SampleJson(note, JsonUtil.toJson(body));
        }
    }

    private Map<String, Object> placeholderRow(List<String> returnFields) {
        Map<String, Object> row = new LinkedHashMap<>();
        if (returnFields.isEmpty()) {
            row.put("field", "示例值");
            return row;
        }
        for (String field : returnFields) {
            row.put(field, "示例值");
        }
        return row;
    }

    private List<List<String>> paramRows(List<ShareApiParam> params) {
        List<List<String>> rows = new ArrayList<>();
        rows.add(List.of("pageNum", "integer", "否", "页码，从 1 开始", "1"));
        rows.add(List.of("pageSize", "integer", "否", "每页条数，最大 200", "10"));
        if (params != null) {
            for (ShareApiParam param : params) {
                rows.add(List.of(
                        blankTo(param.getParamName(), "-"),
                        blankTo(param.getParamType(), "string"),
                        Boolean.TRUE.equals(param.getRequired()) ? "是" : "否",
                        blankTo(param.getParamDesc(), "-"),
                        blankTo(param.getExampleValue(), blankTo(param.getDefaultValue(), "-"))
                ));
            }
        }
        return rows;
    }

    private List<List<String>> fieldRows(List<String> returnFields, List<String> maskFields) {
        List<List<String>> rows = new ArrayList<>();
        if (returnFields.isEmpty()) {
            rows.add(List.of("全部字段", "按脱敏配置", "未单独声明返回字段时返回挂接表可读列"));
            return rows;
        }
        for (String field : returnFields) {
            boolean masked = maskFields.contains(field);
            rows.add(List.of(field, masked ? "是" : "否", masked ? "授权密级不足时返回脱敏值" : "按原值返回"));
        }
        return rows;
    }

    private String curl(String method, String path, List<ShareApiParam> params) {
        StringBuilder query = new StringBuilder("pageNum=1&pageSize=10");
        if (params != null) {
            for (ShareApiParam param : params) {
                if (param.getExampleValue() == null || param.getExampleValue().isBlank()) {
                    continue;
                }
                query.append('&').append(param.getParamName()).append('=').append(param.getExampleValue());
            }
        }
        return "curl -X " + method
                + " -H \"X-App-Key: <appKey>\" -H \"X-App-Secret: <appSecret>\" \""
                + path + "?" + query + "\"";
    }

    private static List<String> row(String name, String value) {
        return List.of(name, blankTo(value, "-"));
    }

    private static String blankTo(String value, String fallback) {
        return value == null || value.isBlank() ? fallback : value.trim();
    }

    private static String statusText(String status) {
        if (status == null) {
            return "-";
        }
        return switch (status.trim().toUpperCase()) {
            case "ONLINE" -> "已上线";
            case "OFFLINE" -> "已下线";
            case "DRAFT" -> "草稿";
            case "DISABLED" -> "已禁用";
            default -> status;
        };
    }

    private static String safeCode(String apiCode) {
        String code = apiCode == null ? "share-api" : apiCode.trim();
        if (code.isEmpty() || !code.matches("[A-Za-z0-9_-]{1,64}")) {
            return "share-api";
        }
        return code;
    }

    private record SampleJson(String note, String json) {
    }
}
